from django.conf import settings
from django.db import models


class Customer(models.Model):
    full_name = models.CharField(max_length=150)
    email = models.EmailField(blank=True)
    location = models.CharField(max_length=255, blank=True)
    father_name = models.CharField(max_length=150, blank=True)
    mother_name = models.CharField(max_length=150, blank=True)
    college = models.CharField(max_length=255, blank=True)
    merged_into = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.PROTECT,
        related_name="merged_customers",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="created_customers",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["full_name"], name="customer_name_idx")]

    def __str__(self):
        return self.full_name


class CustomerContact(models.Model):
    class Type(models.TextChoices):
        PHONE = "PHONE", "Phone"
        EMAIL = "EMAIL", "Email"
        WHATSAPP = "WHATSAPP", "WhatsApp"
        OTHER = "OTHER", "Other"

    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="contacts")
    contact_type = models.CharField(max_length=12, choices=Type.choices)
    value = models.CharField(max_length=254)
    normalized_value = models.CharField(max_length=254, blank=True)
    label = models.CharField(max_length=50, blank=True)
    is_primary = models.BooleanField(default=False)
    is_verified = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=["contact_type", "normalized_value"], name="contact_lookup_idx"),
            models.Index(fields=["customer", "contact_type"], name="contact_customer_type_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["customer", "contact_type"],
                condition=models.Q(is_primary=True),
                name="customer_primary_contact_type_uniq",
            ),
        ]

    def __str__(self):
        return f"{self.contact_type}: {self.value}"


class CustomerNote(models.Model):
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="notes")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True,
        related_name="customer_notes",
    )
    content = models.TextField()
    is_pinned = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-is_pinned", "-created_at"]

    def __str__(self):
        return f"Note: {self.customer.full_name}"
