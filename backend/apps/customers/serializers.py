from rest_framework import serializers
from django.db import transaction

from .phone import normalize_phone
from .models import Customer, CustomerContact, CustomerNote


class CustomerContactSerializer(serializers.ModelSerializer):
    customer = serializers.PrimaryKeyRelatedField(queryset=Customer.objects.all(), required=False)

    class Meta:
        model = CustomerContact
        fields = "__all__"
        read_only_fields = ("id", "normalized_value", "created_at")

    def validate(self, attrs):
        value = attrs.get("value", getattr(self.instance, "value", ""))
        kind = attrs.get("contact_type", getattr(self.instance, "contact_type", ""))
        attrs["normalized_value"] = normalize_phone(value) if kind == CustomerContact.Type.PHONE else value.strip().lower()
        return attrs


class CustomerContactInputSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerContact
        fields = ("contact_type", "value", "label", "is_primary", "is_verified")

    def validate(self, attrs):
        value = attrs.get("value", "")
        kind = attrs.get("contact_type", "")
        attrs["normalized_value"] = normalize_phone(value) if kind == CustomerContact.Type.PHONE else value.strip().lower()
        return attrs


class CustomerNoteSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerNote
        fields = "__all__"
        read_only_fields = ("id", "created_by", "created_at", "updated_at")


class CustomerSerializer(serializers.ModelSerializer):
    contacts = CustomerContactInputSerializer(many=True, required=False)

    class Meta:
        model = Customer
        fields = "__all__"
        read_only_fields = ("id", "merged_into", "created_by", "created_at", "updated_at")

    def validate_contacts(self, contacts):
        primary_types = [item.get("contact_type") for item in contacts if item.get("is_primary")]
        if len(primary_types) != len(set(primary_types)):
            raise serializers.ValidationError("Only one contact of each type can be primary.")
        return contacts

    @transaction.atomic
    def create(self, validated_data):
        contacts = validated_data.pop("contacts", [])
        customer = Customer.objects.create(**validated_data)
        for contact in contacts:
            contact.pop("customer", None)
            CustomerContact.objects.create(customer=customer, **contact)
        return customer

    @transaction.atomic
    def update(self, instance, validated_data):
        contacts = validated_data.pop("contacts", None)
        instance = super().update(instance, validated_data)
        if contacts is not None:
            instance.contacts.all().delete()
            for contact in contacts:
                contact.pop("customer", None)
                CustomerContact.objects.create(customer=instance, **contact)
        return instance
