from django.test import TestCase

from apps.customers.models import Customer, CustomerContact
from apps.customers.serializers import CustomerSerializer


class CustomerSerializerTests(TestCase):
    def test_customer_create_saves_primary_and_alternate_phone_contacts(self):
        serializer = CustomerSerializer(data={
            "full_name": "Ada Customer",
            "email": "ada@example.test",
            "location": "Pune",
            "father_name": "Parent One",
            "mother_name": "Parent Two",
            "college": "Example College",
            "contacts": [
                {"contact_type": "PHONE", "value": "+14155552671", "label": "Primary", "is_primary": True},
                {"contact_type": "PHONE", "value": "+14155552672", "label": "Alternate", "is_primary": False},
            ],
        })
        self.assertTrue(serializer.is_valid(), serializer.errors)
        customer = serializer.save()
        self.assertEqual(customer.contacts.count(), 2)
        self.assertTrue(customer.contacts.get(is_primary=True).normalized_value.startswith("+1"))

    def test_customer_update_replaces_contacts_only_when_submitted(self):
        customer = Customer.objects.create(full_name="Existing Customer")
        original = CustomerContact.objects.create(
            customer=customer,
            contact_type=CustomerContact.Type.PHONE,
            value="+14155552671",
            normalized_value="+14155552671",
            is_primary=True,
        )
        serializer = CustomerSerializer(instance=customer, data={"location": "New location"}, partial=True)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        serializer.save()
        self.assertTrue(customer.contacts.filter(pk=original.pk).exists())

        serializer = CustomerSerializer(instance=customer, data={"contacts": []}, partial=True)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        serializer.save()
        self.assertFalse(customer.contacts.exists())
