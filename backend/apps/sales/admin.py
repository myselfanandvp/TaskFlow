from django.contrib import admin

from .models import (
    AssignmentHistory,
    CallLog,
    CustomerMergeHistory,
    FollowUp,
    Interaction,
    Lead,
    LeadSource,
    MarketingCampaign,
    PipelineStage,
    Team,
)


@admin.register(LeadSource)
class LeadSourceAdmin(admin.ModelAdmin):
    list_display = ("name", "is_active", "created_at")
    search_fields = ("name",)
    list_filter = ("is_active",)


@admin.register(PipelineStage)
class PipelineStageAdmin(admin.ModelAdmin):
    list_display = ("name", "order", "is_active")
    search_fields = ("name",)
    list_filter = ("is_active",)
    ordering = ("order",)


@admin.register(MarketingCampaign)
class MarketingCampaignAdmin(admin.ModelAdmin):
    list_display = ("name", "source", "external_id", "is_active")
    search_fields = ("name", "external_id")
    list_filter = ("source", "is_active")
    autocomplete_fields = ("source",)


@admin.register(Lead)
class LeadAdmin(admin.ModelAdmin):
    list_display = ("id", "customer", "stage", "source", "assigned_to", "first_contact_at")
    search_fields = ("customer__full_name", "title", "requirement")
    list_filter = ("stage", "source", "campaign")
    autocomplete_fields = ("customer", "source", "campaign", "stage", "assigned_to")
    date_hierarchy = "first_contact_at"


@admin.register(AssignmentHistory)
class AssignmentHistoryAdmin(admin.ModelAdmin):
    list_display = ("lead", "assigned_to", "assigned_by", "assigned_at")
    autocomplete_fields = ("lead", "assigned_to", "assigned_by")


@admin.register(CallLog)
class CallLogAdmin(admin.ModelAdmin):
    list_display = ("phone_number", "customer", "direction", "status", "handled_by", "started_at")
    list_filter = ("direction", "status", "provider")
    search_fields = ("phone_number", "normalized_phone", "customer__full_name")
    autocomplete_fields = ("customer", "handled_by")
    date_hierarchy = "started_at"


@admin.register(Interaction)
class InteractionAdmin(admin.ModelAdmin):
    list_display = ("customer", "lead", "interaction_type", "direction", "created_by", "occurred_at")
    list_filter = ("interaction_type", "direction")
    search_fields = ("customer__full_name", "summary", "external_reference_id")
    autocomplete_fields = ("customer", "lead", "call_log", "created_by")
    date_hierarchy = "occurred_at"


@admin.register(FollowUp)
class FollowUpAdmin(admin.ModelAdmin):
    list_display = ("title", "customer", "lead", "assigned_to", "due_at", "priority", "status")
    list_filter = ("status", "priority")
    search_fields = ("title", "customer__full_name")
    autocomplete_fields = ("customer", "lead", "related_interaction", "assigned_to", "created_by")
    date_hierarchy = "due_at"


@admin.register(CustomerMergeHistory)
class CustomerMergeHistoryAdmin(admin.ModelAdmin):
    list_display = ("source_customer", "target_customer", "merged_by", "merged_at")
    autocomplete_fields = ("source_customer", "target_customer", "merged_by")


@admin.register(Team)
class TeamAdmin(admin.ModelAdmin):
    search_fields = ("name",)
    filter_horizontal = ("members",)
