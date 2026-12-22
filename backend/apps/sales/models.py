from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Sum


class Pipeline(models.Model):
    name = models.CharField(max_length=100, unique=True)
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class LeadSource(models.Model):
    name = models.CharField(max_length=100, unique=True)
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    pipeline = models.ForeignKey(
        Pipeline, null=True, blank=True, on_delete=models.SET_NULL, related_name="sources"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        verbose_name = "Lead Source"
        verbose_name_plural = "Lead Sources"

    def __str__(self):
        return self.name


class PipelineStage(models.Model):
    name = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    pipeline = models.ForeignKey(Pipeline, on_delete=models.CASCADE, related_name="stages")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["order", "name"]
        constraints = [
            models.UniqueConstraint(fields=["pipeline", "name"], name="pipeline_stage_name_uniq")
        ]

    def __str__(self):
        return self.name


class MarketingCampaign(models.Model):
    name = models.CharField(max_length=150)
    source = models.ForeignKey(
        LeadSource,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="campaigns",
    )
    external_id = models.CharField(max_length=150, blank=True)
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["source", "external_id"],
                condition=~models.Q(external_id=""),
                name="campaign_source_external_uniq",
            )
        ]
        indexes = [models.Index(fields=["name"], name="campaign_name_idx")]

    def __str__(self):
        return self.name


class Lead(models.Model):
    customer = models.ForeignKey(
        "customers.Customer", on_delete=models.PROTECT, related_name="leads"
    )
    source = models.ForeignKey(
        LeadSource,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="leads",
    )
    campaign = models.ForeignKey(
        MarketingCampaign,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="leads",
    )
    stage = models.ForeignKey(
        PipelineStage, on_delete=models.PROTECT, related_name="leads"
    )
    pipeline = models.ForeignKey(Pipeline, on_delete=models.PROTECT, related_name="leads")
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assigned_leads",
    )
    team = models.ForeignKey(
        "sales.Team",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="leads",
    )
    title = models.CharField(max_length=200, blank=True)
    requirement = models.TextField(blank=True)
    first_contact_at = models.DateTimeField()
    acquisition_metadata = models.JSONField(default=dict, blank=True)
    landing_page = models.URLField(max_length=1000, blank=True)
    referral_details = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-first_contact_at"]
        indexes = [
            models.Index(
                fields=["stage", "-first_contact_at"], name="lead_stage_recent_idx"
            ),
            models.Index(fields=["assigned_to", "stage"], name="lead_owner_stage_idx"),
            models.Index(
                fields=["customer", "-first_contact_at"],
                name="lead_customer_recent_idx",
            ),
        ]

    def __str__(self):
        return self.title or f"Lead {self.pk} — {self.customer}"

    def clean(self):
        super().clean()
        errors = {}
        if self.stage_id and self.pipeline_id and self.stage.pipeline_id != self.pipeline_id:
            errors["stage"] = "The stage must belong to the selected pipeline."
        if self.source_id and self.source.pipeline_id and self.pipeline_id != self.source.pipeline_id:
            errors["source"] = "The source is assigned to a different pipeline."
        if self.campaign_id:
            campaign_source_id = self.campaign.source_id
            if campaign_source_id and campaign_source_id != self.source_id:
                errors["campaign"] = "The campaign must belong to the selected lead source."
        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        self.clean()
        return super().save(*args, **kwargs)


class AssignmentHistory(models.Model):
    lead = models.ForeignKey(
        Lead, on_delete=models.PROTECT, related_name="assignment_history"
    )
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="lead_assignment_events",
    )
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="lead_assignments_made",
    )
    assigned_at = models.DateTimeField()
    reason = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ["-assigned_at", "-pk"]
        indexes = [
            models.Index(fields=["lead", "-assigned_at"], name="assign_lead_time_idx")
        ]


class CallLogQuerySet(models.QuerySet):
    def for_customer(self, customer):
        """Return one customer's calls with handler data, newest first."""
        return (
            self.filter(customer=customer)
            .select_related("handled_by")
            .order_by("-started_at", "-pk")
        )

    def customer_summary(self, customer):
        """Return call count, total duration, and latest call for one customer."""
        calls = self.for_customer(customer)
        totals = calls.aggregate(
            call_count=models.Count("pk"),
            total_duration_seconds=Sum("duration_seconds"),
        )
        return {
            "call_count": totals["call_count"],
            "total_duration_seconds": totals["total_duration_seconds"] or 0,
            "latest_call": calls.first(),
        }


class CallLog(models.Model):
    class Direction(models.TextChoices):
        INCOMING = "INCOMING", "Incoming"
        OUTGOING = "OUTGOING", "Outgoing"

    class Status(models.TextChoices):
        RINGING = "RINGING", "Ringing"
        ANSWERED = "ANSWERED", "Answered"
        MISSED = "MISSED", "Missed"
        REJECTED = "REJECTED", "Rejected"
        FAILED = "FAILED", "Failed"
        COMPLETED = "COMPLETED", "Completed"
        BUSY = "BUSY", "Busy"
        NO_ANSWER = "NO_ANSWER", "No answer"

    customer = models.ForeignKey(
        "customers.Customer",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="call_logs",
    )
    lead = models.ForeignKey(
        "sales.Lead", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="call_logs",
    )
    handled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="handled_calls",
    )
    phone_number = models.CharField(max_length=32)
    normalized_phone = models.CharField(max_length=32, db_index=True)
    direction = models.CharField(
        max_length=10, choices=Direction.choices, default=Direction.INCOMING
    )
    status = models.CharField(
        max_length=10, choices=Status.choices, default=Status.RINGING
    )
    started_at = models.DateTimeField()
    answered_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    duration_seconds = models.PositiveIntegerField(default=0)
    provider = models.CharField(max_length=50, blank=True)
    provider_call_id = models.CharField(
        max_length=150, null=True, blank=True, unique=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    objects = CallLogQuerySet.as_manager()

    class Meta:
        ordering = ["-started_at"]
        indexes = [
            models.Index(
                fields=["normalized_phone", "-started_at"], name="call_phone_time_idx"
            ),
            models.Index(
                fields=["customer", "-started_at"], name="call_customer_time_idx"
            ),
        ]

    def __str__(self):
        return f"{self.phone_number} - {self.status}"


class Interaction(models.Model):
    class InteractionType(models.TextChoices):
        CALL = "CALL", "Phone Call"
        WHATSAPP = "WHATSAPP", "WhatsApp"
        FACEBOOK = "FACEBOOK", "Facebook"
        WEBSITE = "WEBSITE", "Website"
        EMAIL = "EMAIL", "Email"
        MEETING = "MEETING", "Meeting"
        SMS = "SMS", "SMS"
        OTHER = "OTHER", "Other"

    class Direction(models.TextChoices):
        INBOUND = "INBOUND", "Inbound"
        OUTBOUND = "OUTBOUND", "Outbound"
        INTERNAL = "INTERNAL", "Internal"

    customer = models.ForeignKey(
        "customers.Customer", on_delete=models.PROTECT, related_name="interactions"
    )
    lead = models.ForeignKey(
        Lead,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="interactions",
    )
    call_log = models.ForeignKey(
        CallLog,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="interactions",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="recorded_interactions",
    )
    interaction_type = models.CharField(max_length=20, choices=InteractionType.choices)
    direction = models.CharField(
        max_length=10, choices=Direction.choices, default=Direction.INTERNAL
    )
    subject = models.CharField(max_length=200, blank=True)
    summary = models.TextField(blank=True)
    outcome = models.CharField(max_length=255, blank=True)
    external_reference_id = models.CharField(max_length=200, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    occurred_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-occurred_at", "-pk"]
        indexes = [
            models.Index(
                fields=["customer", "-occurred_at"], name="interaction_customer_idx"
            ),
            models.Index(
                fields=["lead", "-occurred_at"], name="interaction_lead_time_idx"
            ),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["interaction_type", "external_reference_id"],
                condition=~models.Q(external_reference_id=""),
                name="interaction_external_ref_uniq",
            )
        ]

    def __str__(self):
        return f"{self.customer} - {self.interaction_type}"

    def clean(self):
        super().clean()
        errors = {}
        if self.lead_id and self.customer_id != self.lead.customer_id:
            errors["lead"] = "The lead must belong to the selected customer."
        if (
            self.call_log_id
            and self.call_log.customer_id
            and self.customer_id != self.call_log.customer_id
        ):
            errors["call_log"] = "The call must belong to the selected customer."
        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        self.clean()
        return super().save(*args, **kwargs)


class FollowUp(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        COMPLETED = "COMPLETED", "Completed"
        CANCELLED = "CANCELLED", "Cancelled"

    class Priority(models.TextChoices):
        LOW = "LOW", "Low"
        NORMAL = "NORMAL", "Normal"
        HIGH = "HIGH", "High"

    customer = models.ForeignKey(
        "customers.Customer", on_delete=models.PROTECT, related_name="follow_ups"
    )
    lead = models.ForeignKey(
        Lead,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="follow_ups",
    )
    related_interaction = models.ForeignKey(
        Interaction,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="follow_ups",
    )
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assigned_follow_ups",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_follow_ups",
    )
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    due_at = models.DateTimeField()
    status = models.CharField(
        max_length=15, choices=Status.choices, default=Status.PENDING
    )
    priority = models.CharField(
        max_length=10, choices=Priority.choices, default=Priority.NORMAL
    )
    completed_at = models.DateTimeField(null=True, blank=True)
    outcome = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["due_at"]
        indexes = [
            models.Index(fields=["status", "due_at"], name="followup_status_due_idx"),
            models.Index(
                fields=["assigned_to", "status"], name="followup_user_status_idx"
            ),
        ]

    def __str__(self):
        return f"{self.title} - {self.customer}"

    def clean(self):
        super().clean()
        errors = {}
        if self.lead_id and self.customer_id != self.lead.customer_id:
            errors["lead"] = "The lead must belong to the selected customer."
        if (
            self.related_interaction_id
            and self.customer_id != self.related_interaction.customer_id
        ):
            errors["related_interaction"] = (
                "The interaction must belong to the selected customer."
            )
        if (
            self.lead_id
            and self.related_interaction_id
            and self.related_interaction.lead_id
            and self.lead_id != self.related_interaction.lead_id
        ):
            errors["related_interaction"] = (
                "The interaction must belong to the selected lead."
            )
        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        self.clean()
        return super().save(*args, **kwargs)


class CustomerMergeHistory(models.Model):
    source_customer = models.ForeignKey(
        "customers.Customer", on_delete=models.PROTECT, related_name="merge_sources"
    )
    target_customer = models.ForeignKey(
        "customers.Customer", on_delete=models.PROTECT, related_name="merge_targets"
    )
    merged_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL
    )
    merged_at = models.DateTimeField(auto_now_add=True)
    reason = models.TextField(blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(source_customer=models.F("target_customer")),
                name="customer_merge_distinct",
            )
        ]


class Team(models.Model):
    name = models.CharField(max_length=100, unique=True)
    members = models.ManyToManyField(
        settings.AUTH_USER_MODEL, related_name="sales_teams", blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class CallNotification(models.Model):
    call = models.ForeignKey(CallLog, on_delete=models.CASCADE, related_name="notifications")
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="call_notifications"
    )
    read_at = models.DateTimeField(null=True, blank=True)
    dismissed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-pk"]
        constraints = [
            models.UniqueConstraint(fields=["call", "recipient"], name="call_notification_user_uniq")
        ]
