from django.contrib import admin

from apps.sales.models import Lead

from .models import Customer, CustomerContact, CustomerNote


class LeadInline(admin.StackedInline):
    model = Lead
    extra = 1
    fields = (
        "title",
        "source",
        "campaign",
        "stage",
        "first_contact_at",
        "assigned_to",
        "team",
        "requirement",
        "landing_page",
        "referral_details",
    )
    autocomplete_fields = ("source", "campaign", "stage", "assigned_to", "team")


@admin.register(Customer)
class CustomerAdmin(admin.ModelAdmin):
    list_display = ("full_name", "email", "created_at")

    search_fields = (
        "full_name",
        "email",
        "college",
        "contacts__normalized_value",
    )
    inlines = (LeadInline,)
@admin.register(CustomerContact)
class CustomerContactAdmin(admin.ModelAdmin):
    list_display = ("customer", "contact_type", "value", "is_primary", "is_verified")
    search_fields = ("value", "normalized_value", "customer__full_name")
    list_filter = ("contact_type", "is_primary", "is_verified")
    autocomplete_fields = ("customer",)


@admin.register(CustomerNote)
class CustomerNoteAdmin(admin.ModelAdmin):
    list_display = (
        "customer",
        "created_by",
        "is_pinned",
        "created_at",
    )

    list_filter = ("is_pinned",)
    search_fields = ("customer__full_name", "content")
    autocomplete_fields = ("customer", "created_by")
