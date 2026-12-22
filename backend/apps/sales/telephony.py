import logging

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Sum
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
)
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from twilio.jwt.access_token import AccessToken
from twilio.jwt.access_token.grants import VoiceGrant
from twilio.request_validator import RequestValidator
from twilio.twiml.voice_response import VoiceResponse

from apps.customers.models import Customer, CustomerContact
from apps.customers.phone import normalize_phone
from apps.customers.serializers import CustomerSerializer

from .models import CallLog
from .serializers import CallLogSerializer
from .services import (
    create_missed_call_notifications,
    match_customers_by_normalized_phone,
    recipients_for_call,
    send_user_event,
)

logger = logging.getLogger(__name__)


def normalized_phone(value):
    return normalize_phone(value)


def public_url(request, path=None):
    base = (
        settings.TWILIO_WEBHOOK_BASE_URL.rstrip("/")
        or request.build_absolute_uri("/").rstrip("/")
    )
    target = path if path is not None else request.get_full_path()
    if not target.startswith("/"):
        target = f"/{target}"
    return f"{base}{target}"


def valid_twilio_request(request):
    if settings.DEBUG and settings.TWILIO_SKIP_SIGNATURE_CHECK:
        logger.warning("Bypassing Twilio signature check (DEBUG/dev only)")
        return True

    auth_token = settings.TWILIO_AUTH_TOKEN
    signature = (
        request.headers.get("X-Twilio-Signature")
        or request.META.get("HTTP_X_TWILIO_SIGNATURE")
        or ""
    )
    url = public_url(request)
    logger.info("Twilio signature header present: %s", bool(signature))
    if not auth_token:
        logger.error("Twilio Auth Token is missing")
        return False
    if not signature:
        logger.error("Twilio signature header is missing")
        return False
    validator = RequestValidator(auth_token)
    is_valid = validator.validate(
        url,
        request.POST,
        signature,
    )
    if not is_valid:
        logger.error(
            "Twilio signature validation failed: url=%s method=%s content_type=%s post_keys=%s",
            url,
            request.method,
            request.content_type,
            sorted(request.POST.keys()),
        )
    return is_valid


def twilio_not_configured():
    return not all(
        (
            settings.TWILIO_ACCOUNT_SID,
            settings.TWILIO_API_KEY_SID,
            settings.TWILIO_API_KEY_SECRET,
            settings.TWILIO_AUTH_TOKEN,
            settings.TWILIO_PHONE_NUMBER,
        )
    )


@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def incoming_call(request):
    if twilio_not_configured():
        return HttpResponse("Twilio is not configured.", status=503)
    if not valid_twilio_request(request):
        return HttpResponse("Invalid Twilio signature.", status=403)

    caller = request.POST.get("From", "")
    call_sid = request.POST.get("CallSid", "")
    phone = normalized_phone(caller)
    matches = match_customers_by_normalized_phone(phone)
    customer = matches["customers"][0] if matches["status"] == "matched" else None
    call, created = CallLog.objects.get_or_create(
        provider_call_id=call_sid,
        defaults={
            "customer": customer,
            "phone_number": caller,
            "normalized_phone": phone,
            "direction": CallLog.Direction.INCOMING,
            "status": CallLog.Status.RINGING,
            "started_at": timezone.now(),
            "provider": "twilio",
        },
    )

    recipient_ids = list(recipients_for_call(call))
    if created:
        for user_id in recipient_ids:
            send_user_event(
                user_id,
                {
                    "type": "incoming_call",
                    "call_id": call.pk,
                    "call_sid": call_sid,
                    "phone_number": caller,
                    "customer_id": call.customer_id,
                    "customer_name": call.customer.full_name
                    if call.customer_id
                    else "New Customer",
                },
            )

    status_url = public_url(request, "/api/telephony/status/")
    response = VoiceResponse()
    dial = response.dial(
        action=status_url,
        method="POST",
        answer_on_bridge=True,
        timeout=30,
    )
    staff = get_user_model().objects.filter(pk__in=recipient_ids, is_active=True)
    for user in staff:
        client = dial.client(
            f"sales-user-{user.pk}",
            status_callback=status_url,
            status_callback_event="initiated ringing answered completed",
            status_callback_method="POST",
        )
        client.parameter(name="parentCallSid", value=call.provider_call_id)
    return HttpResponse(str(response), content_type="application/xml")


@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def call_status(request):
    if not settings.TWILIO_AUTH_TOKEN:
        return HttpResponse("Twilio is not configured.", status=503)
    if not valid_twilio_request(request):
        return HttpResponse("Invalid Twilio signature.", status=403)

    call_sid = (
        request.POST.get("ParentCallSid")
        or request.POST.get("CallSid", "")
        or request.POST.get("DialCallSid", "")
    )
    try:
        call = CallLog.objects.get(provider_call_id=call_sid)
    except CallLog.DoesNotExist:
        return HttpResponse(status=204)

    state = (
        request.POST.get("DialCallStatus") or request.POST.get("CallStatus", "")
    ).lower()
    now = timezone.now()
    missed_notification = False
    if state in ("answered", "in-progress"):
        call.status = CallLog.Status.ANSWERED
        call.answered_at = call.answered_at or now
    elif state == "completed":
        duration = request.POST.get("DialCallDuration") or request.POST.get(
            "CallDuration"
        )
        if duration and duration.isdigit():
            call.duration_seconds = int(duration)
        if call.answered_at or call.direction == CallLog.Direction.OUTGOING:
            call.status = CallLog.Status.COMPLETED
        else:
            call.status = CallLog.Status.MISSED
            missed_notification = True
        call.ended_at = now
    elif state == "busy":
        call.status = CallLog.Status.BUSY
        call.ended_at = now
        missed_notification = call.direction == CallLog.Direction.INCOMING
    elif state == "canceled":
        call.status = CallLog.Status.REJECTED
        call.ended_at = now
        missed_notification = call.direction == CallLog.Direction.INCOMING
    elif state == "no-answer":
        call.status = CallLog.Status.NO_ANSWER
        call.ended_at = now
        missed_notification = call.direction == CallLog.Direction.INCOMING
    elif state == "failed":
        call.status = CallLog.Status.FAILED
        call.ended_at = now
    call.save(update_fields=["status", "answered_at", "ended_at", "duration_seconds"])
    if missed_notification:
        create_missed_call_notifications(call)
    for user_id in recipients_for_call(call):
        send_user_event(
            user_id,
            {
                "type": "call_status",
                "call_id": call.pk,
                "status": call.status,
                "direction": call.direction,
                "duration_seconds": call.duration_seconds,
            },
        )
    return HttpResponse(status=204)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def voice_token(request):
    if twilio_not_configured():
        return Response(
            {"detail": "Twilio voice credentials are not configured."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    token = AccessToken(
        settings.TWILIO_ACCOUNT_SID,
        settings.TWILIO_API_KEY_SID,
        settings.TWILIO_API_KEY_SECRET,
        identity=f"sales-user-{request.user.pk}",
        ttl=3600,
    )
    token.add_grant(VoiceGrant(incoming_allow=True))
    encoded = token.to_jwt()
    return Response(
        {"token": encoded.decode("utf-8") if isinstance(encoded, bytes) else encoded}
    )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def call_context(request, call_sid):
    try:
        call = CallLog.objects.select_related("customer", "handled_by").get(
            provider_call_id=call_sid
        )
    except CallLog.DoesNotExist:
        return Response({"detail": "Call not found."}, status=status.HTTP_404_NOT_FOUND)
    recipient_ids = set(recipients_for_call(call))
    if (
        not (request.user.is_superuser or request.user.role in {"ADMIN", "MANAGER"})
        and request.user.pk not in recipient_ids
    ):
        return Response(
            {"detail": "You do not have access to this call."},
            status=status.HTTP_403_FORBIDDEN,
        )

    customer = call.customer
    if customer:
        notes = customer.notes.select_related("created_by").order_by(
            "-is_pinned", "-created_at"
        )[:5]
        leads = customer.leads.select_related(
            "stage", "pipeline", "source", "assigned_to"
        ).order_by("-updated_at")[:10]
        previous_calls = CallLog.objects.for_customer(customer).exclude(pk=call.pk)
        totals = previous_calls.aggregate(
            call_count=Count("pk"),
            total_duration_seconds=Sum("duration_seconds"),
        )
        recent_calls = list(previous_calls[:5])
        latest_previous_call = recent_calls[0] if recent_calls else None
        calls = [CallLogSerializer(row).data for row in recent_calls]
        latest_interaction = customer.interactions.order_by("-occurred_at").first()
        return Response(
            {
                "is_existing": True,
                "customer": CustomerSerializer(customer).data,
                "call": CallLogSerializer(call).data,
                "summary": {
                    "call_count": totals["call_count"],
                    "total_duration_seconds": totals["total_duration_seconds"] or 0,
                    "latest_call": CallLogSerializer(latest_previous_call).data
                    if latest_previous_call
                    else None,
                },
                "recent_calls": calls,
                "notes": [
                    {
                        "content": note.content,
                        "created_at": note.created_at,
                        "is_pinned": note.is_pinned,
                        "created_by": note.created_by.get_full_name()
                        or note.created_by.username
                        if note.created_by
                        else "Former staff member",
                    }
                    for note in notes
                ],
                "leads": [
                    {
                        "title": lead.title or "Untitled lead",
                        "stage": lead.stage.name,
                        "pipeline": lead.pipeline.name,
                        "source": lead.source.name if lead.source_id else "",
                        "owner": lead.assigned_to.get_full_name()
                        or lead.assigned_to.username
                        if lead.assigned_to
                        else "Unassigned",
                        "updated_at": lead.updated_at,
                    }
                    for lead in leads
                ],
                "follow_ups": [
                    {"title": item.title, "due_at": item.due_at, "status": item.status}
                    for item in customer.follow_ups.filter(status="PENDING").order_by(
                        "due_at"
                    )[:5]
                ],
                "last_interaction": (
                    {
                        "type": latest_interaction.interaction_type,
                        "summary": latest_interaction.summary,
                        "occurred_at": latest_interaction.occurred_at,
                    }
                    if latest_interaction
                    else None
                ),
            }
        )
    ambiguity = match_customers_by_normalized_phone(call.normalized_phone)
    return Response(
        {
            "is_existing": False,
            "ambiguous": ambiguity["status"] == "ambiguous",
            "possible_customers": CustomerSerializer(
                ambiguity["customers"], many=True
            ).data,
            "call": CallLogSerializer(call).data,
            "summary": {
                "call_count": 0,
                "total_duration_seconds": 0,
                "latest_call": None,
            },
            "recent_calls": [],
        }
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def claim_call(request, call_sid):
    with transaction.atomic():
        try:
            call = CallLog.objects.select_for_update().get(provider_call_id=call_sid)
        except CallLog.DoesNotExist:
            return Response(
                {"detail": "Call not found."}, status=status.HTTP_404_NOT_FOUND
            )
        recipient_ids = set(recipients_for_call(call))
        if (
            not (request.user.is_superuser or request.user.role in {"ADMIN", "MANAGER"})
            and request.user.pk not in recipient_ids
        ):
            return Response(
                {"detail": "You are not assigned to this call."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if (
            call.handled_by_id
            and call.handled_by_id != request.user.pk
            and not request.user.is_superuser
        ):
            return Response(
                {"detail": "Another staff member already picked up this call."},
                status=status.HTTP_409_CONFLICT,
            )
        call.handled_by = request.user
        call.status = CallLog.Status.ANSWERED
        call.answered_at = call.answered_at or timezone.now()
        call.save(update_fields=["handled_by", "status", "answered_at"])
    return Response(CallLogSerializer(call).data)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def attach_call_customer(request, call_sid):
    with transaction.atomic():
        try:
            call = CallLog.objects.select_for_update().get(provider_call_id=call_sid)
        except CallLog.DoesNotExist:
            return Response(
                {"detail": "Call not found."}, status=status.HTTP_404_NOT_FOUND
            )
        recipient_ids = set(recipients_for_call(call))
        if (
            not (request.user.is_superuser or request.user.role in {"ADMIN", "MANAGER"})
            and request.user.pk not in recipient_ids
        ):
            return Response(
                {"detail": "You are not assigned to this call."},
                status=status.HTTP_403_FORBIDDEN,
            )

        customer_id = request.data.get("customer")
        if customer_id:
            customer = get_object_or_404(Customer, pk=customer_id)
        else:
            data = request.data.get("customer_data") or {}
            name = str(data.get("full_name", "")).strip()
            if not name:
                return Response(
                    {"full_name": "Customer name is required."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            matches = match_customers_by_normalized_phone(call.normalized_phone)
            if matches["status"] == "ambiguous":
                return Response(
                    {
                        "detail": "Several customers already use this number; choose one."
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            customer = (
                matches["customers"][0]
                if matches["status"] == "matched"
                else Customer.objects.create(
                    full_name=name,
                    email=data.get("email", ""),
                    location=data.get("location", ""),
                    father_name=data.get("father_name", ""),
                    mother_name=data.get("mother_name", ""),
                    college=data.get("college", ""),
                    created_by=request.user,
                )
            )
            if matches["status"] == "no_match" and call.normalized_phone:
                CustomerContact.objects.create(
                    customer=customer,
                    contact_type=CustomerContact.Type.PHONE,
                    value=call.phone_number,
                    normalized_value=call.normalized_phone,
                    label="Incoming caller",
                    is_primary=True,
                )
        if (
            request.user.role == "SALES_REP"
            and not request.user.is_superuser
            and not (
                customer.contacts.filter(
                    contact_type=CustomerContact.Type.PHONE,
                    normalized_value=call.normalized_phone,
                ).exists()
                or customer.leads.filter(assigned_to=request.user).exists()
                or customer.leads.filter(team__members=request.user).exists()
            )
        ):
            return Response(
                {"detail": "You cannot attach this call to that customer."},
                status=status.HTTP_403_FORBIDDEN,
            )
        call.customer = customer
        if (
            request.user.role == "SALES_REP"
            and not request.user.is_superuser
            and not call.handled_by_id
        ):
            call.handled_by = request.user
            call.save(update_fields=["customer", "handled_by"])
        else:
            call.save(update_fields=["customer"])
    return Response(
        {
            "customer": CustomerSerializer(customer).data,
            "call": CallLogSerializer(call).data,
        }
    )
