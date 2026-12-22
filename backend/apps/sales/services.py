"""Transactional operations that keep CRM ownership and identity consistent."""

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.customers.models import Customer, CustomerContact

from .models import (
    AssignmentHistory,
    CallLog,
    CallNotification,
    CustomerMergeHistory,
    FollowUp,
    Interaction,
    Lead,
)


def match_customers_by_normalized_phone(normalized_phone):
    """Return exact phone matches without assuming that a number identifies one person."""
    if not normalized_phone:
        return {"status": "no_match", "customers": []}

    customers = list(
        Customer.objects.filter(
            contacts__contact_type=CustomerContact.Type.PHONE,
            contacts__normalized_value=normalized_phone,
        )
        .distinct()
        .order_by("full_name", "pk")
    )
    if not customers:
        status = "no_match"
    elif len(customers) == 1:
        status = "matched"
    else:
        status = "ambiguous"
    return {"status": status, "customers": customers}


def sales_rep_queryset(queryset, user, relation_prefix=""):
    """Limit records to a sales rep's assigned leads/team without trusting UI filters."""
    if user.is_superuser or user.role in {"ADMIN", "MANAGER"}:
        return queryset
    key = f"{relation_prefix}__" if relation_prefix else ""
    return queryset.filter(
        Q(**{f"{key}leads__assigned_to": user})
        | Q(**{f"{key}leads__team__members": user})
        | Q(**{f"{key}call_logs__handled_by": user})
    ).distinct()


def recipients_for_call(call):
    from django.contrib.auth import get_user_model

    if call.handled_by_id:
        recipients = {call.handled_by_id}
    else:
        recipients = set()
    recipients.update(
        get_user_model().objects.filter(is_active=True, is_superuser=True)
        .values_list("pk", flat=True)
    )
    recipients.update(
        get_user_model().objects.filter(
            is_active=True, role__in={"ADMIN", "MANAGER"}
        ).values_list("pk", flat=True)
    )
    if call.customer_id:
        if call.customer.created_by_id:
            recipients.add(call.customer.created_by_id)
        related_leads = call.customer.leads.select_related("team").prefetch_related("team__members")
        for lead in related_leads:
            if lead.assigned_to_id:
                recipients.add(lead.assigned_to_id)
            if lead.team_id:
                recipients.update(lead.team.members.values_list("pk", flat=True))
        if recipients:
            return recipients
    return set(get_user_model().objects.filter(is_active=True, role="SALES_REP").values_list("pk", flat=True))


def send_user_event(user_id, payload):
    """Best-effort realtime event; REST remains source of truth on reconnect."""
    from asgiref.sync import async_to_sync
    from channels.layers import get_channel_layer

    layer = get_channel_layer()
    if layer:
        async_to_sync(layer.group_send)(
            f"staff_user_{user_id}", {"type": "crm.event", "payload": payload}
        )


def create_missed_call_notifications(call):
    notifications = []
    for user_id in recipients_for_call(call):
        notification, created = CallNotification.objects.get_or_create(
            call=call, recipient_id=user_id
        )
        if created:
            notifications.append(notification)
    for notification in notifications:
        send_user_event(notification.recipient_id, {
            "type": "missed_call",
            "notification_id": notification.pk,
            "call_id": call.pk,
            "phone_number": call.phone_number,
            "customer_id": call.customer_id,
            "customer_name": call.customer.full_name if call.customer_id else "New Customer",
            "status": call.status,
            "started_at": call.started_at.isoformat(),
        })
    return notifications


@transaction.atomic
def reassign_lead(*, lead_id, assigned_to, assigned_by=None, reason=""):
    """Change the current owner and append the corresponding history atomically."""
    lead = Lead.objects.select_for_update().get(pk=lead_id)
    if lead.assigned_to_id == getattr(assigned_to, "pk", None):
        return lead

    lead.assigned_to = assigned_to
    lead.save(update_fields=["assigned_to", "updated_at"])
    AssignmentHistory.objects.create(
        lead=lead,
        assigned_to=assigned_to,
        assigned_by=assigned_by,
        assigned_at=timezone.now(),
        reason=reason,
    )
    return lead


@transaction.atomic
def merge_customers(*, source_id, target_id, merged_by=None, reason=""):
    """Move CRM records to the target identity and retain an auditable source record."""
    if source_id == target_id:
        raise ValidationError("A customer cannot be merged into itself.")

    locked = {
        customer.pk: customer
        for customer in Customer.objects.select_for_update()
        .filter(pk__in=(source_id, target_id))
        .order_by("pk")
    }
    if source_id not in locked or target_id not in locked:
        raise Customer.DoesNotExist

    source = locked[source_id]
    target = locked[target_id]
    if source.merged_into_id:
        raise ValidationError("The source customer has already been merged.")
    if target.merged_into_id:
        raise ValidationError("The target customer is already merged elsewhere.")

    # Retain non-contact profile data on the surviving identity where it is
    # missing; conflicting values remain on the source customer for audit.
    profile_fields = (
        "email",
        "location",
        "father_name",
        "mother_name",
        "college",
    )
    changed_profile_fields = []
    for field in profile_fields:
        if not getattr(target, field) and getattr(source, field):
            setattr(target, field, getattr(source, field))
            changed_profile_fields.append(field)
    if changed_profile_fields:
        target.save(update_fields=[*changed_profile_fields, "updated_at"])

    # Older records may have an email on Customer without a corresponding
    # CustomerContact (the migration normally copies it, but retain it safely
    # when importing or merging data created through older code).
    if source.email:
        source_email = source.email.strip().lower()
        has_source_email_contact = CustomerContact.objects.filter(
            customer=source,
            contact_type=CustomerContact.Type.EMAIL,
            normalized_value=source_email,
        ).exists()
        if not has_source_email_contact:
            target_has_primary_email = CustomerContact.objects.filter(
                customer=target,
                contact_type=CustomerContact.Type.EMAIL,
                is_primary=True,
            ).exists()
            CustomerContact.objects.create(
                customer=source,
                contact_type=CustomerContact.Type.EMAIL,
                value=source.email,
                normalized_value=source_email,
                label="Merged customer email",
                is_primary=not target_has_primary_email,
            )

    # Keep both sets of contacts. If the target has a primary contact of the
    # same type, demote the source contact before moving it to satisfy the
    # per-customer primary-contact constraint.
    target_primary_types = set(
        CustomerContact.objects.filter(customer=target, is_primary=True)
        .values_list("contact_type", flat=True)
    )
    CustomerContact.objects.filter(
        customer=source,
        is_primary=True,
        contact_type__in=target_primary_types,
    ).update(is_primary=False)
    CustomerContact.objects.filter(customer=source).update(customer=target)

    # Update leads before their customer-level activity so every record points
    # at one consistent surviving identity when the transaction commits.
    Lead.objects.filter(customer=source).update(customer=target)
    CallLog.objects.filter(customer=source).update(customer=target)
    Interaction.objects.filter(customer=source).update(customer=target)
    FollowUp.objects.filter(customer=source).update(customer=target)
    source.notes.update(customer=target)

    # Preserve prior merge references while flattening the active pointer.
    Customer.objects.filter(merged_into=source).update(merged_into=target)
    source.merged_into = target
    source.save(update_fields=["merged_into", "updated_at"])

    CustomerMergeHistory.objects.create(
        source_customer=source,
        target_customer=target,
        merged_by=merged_by,
        reason=reason,
    )
    return target
