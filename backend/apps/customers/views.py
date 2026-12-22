from django.db.models import Q
from rest_framework import viewsets
from rest_framework.filters import SearchFilter

from .models import Customer, CustomerContact, CustomerNote
from .serializers import (
    CustomerContactSerializer,
    CustomerNoteSerializer,
    CustomerSerializer,
)


class CustomerViewSet(viewsets.ModelViewSet):
    queryset = Customer.objects.all().prefetch_related("contacts")
    serializer_class = CustomerSerializer
    filter_backends = (SearchFilter,)
    search_fields = ("full_name", "email", "college", "location")

    def get_queryset(self):
        queryset = super().get_queryset()
        user = self.request.user
        if user.is_superuser or user.role in {"ADMIN", "MANAGER"}:
            return queryset
        scoped = queryset.filter(
            Q(created_by=user)
            | Q(leads__assigned_to=user)
            | Q(leads__team__members=user)
            | Q(call_logs__handled_by=user)
        ).distinct()
        return scoped

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    def perform_destroy(self, instance):
        from rest_framework.exceptions import PermissionDenied
        user = self.request.user
        if not (user.is_superuser or user.role in {"ADMIN", "MANAGER"}):
            raise PermissionDenied("Only managers can delete customer records.")
        instance.delete()


class CustomerContactViewSet(viewsets.ModelViewSet):
    queryset = CustomerContact.objects.select_related("customer").all()
    serializer_class = CustomerContactSerializer
    filter_backends = (SearchFilter,)
    search_fields = ("value", "normalized_value", "customer__full_name")

    def get_queryset(self):
        queryset = super().get_queryset()
        user = self.request.user
        if user.is_superuser or user.role in {"ADMIN", "MANAGER"}:
            return queryset
        scoped = queryset.filter(
            Q(customer__created_by=user)
            | Q(customer__leads__assigned_to=user)
            | Q(customer__leads__team__members=user)
            | Q(customer__call_logs__handled_by=user)
        ).distinct()
        customer = self.request.query_params.get("customer")
        return scoped.filter(customer_id=customer) if customer else scoped

    def perform_create(self, serializer):
        customer = serializer.validated_data.get("customer")
        if customer is None:
            from rest_framework.exceptions import ValidationError
            raise ValidationError({"customer": "Select a customer."})
        if self.request.user.role == "SALES_REP" and not self.request.user.is_superuser and not (
            customer.created_by_id == self.request.user.pk
            or customer.leads.filter(assigned_to=self.request.user).exists()
            or customer.leads.filter(team__members=self.request.user).exists()
            or customer.call_logs.filter(handled_by=self.request.user).exists()
        ):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("You cannot edit contacts for this customer.")
        serializer.save()

    def perform_update(self, serializer):
        customer = serializer.validated_data.get("customer", serializer.instance.customer)
        user = self.request.user
        if user.role == "SALES_REP" and not user.is_superuser and not (
            customer.created_by_id == user.pk
            or customer.leads.filter(assigned_to=user).exists()
            or customer.leads.filter(team__members=user).exists()
            or customer.call_logs.filter(handled_by=user).exists()
        ):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("You cannot edit contacts for this customer.")
        serializer.save()


class CustomerNoteViewSet(viewsets.ModelViewSet):
    queryset = CustomerNote.objects.select_related("customer", "created_by").all()
    serializer_class = CustomerNoteSerializer
    filter_backends = (SearchFilter,)
    search_fields = ("content", "customer__full_name")

    def get_queryset(self):
        queryset = super().get_queryset()
        user = self.request.user
        if user.is_superuser or user.role in {"ADMIN", "MANAGER"}:
            return queryset
        scoped = queryset.filter(
            Q(customer__created_by=user)
            | Q(customer__leads__assigned_to=user)
            | Q(customer__leads__team__members=user)
            | Q(customer__call_logs__handled_by=user)
        ).distinct()
        customer = self.request.query_params.get("customer")
        return scoped.filter(customer_id=customer) if customer else scoped

    def _can_edit_customer(self, customer):
        user = self.request.user
        return user.is_superuser or user.role in {"ADMIN", "MANAGER"} or (
            customer.created_by_id == user.pk
            or customer.leads.filter(assigned_to=user).exists()
            or customer.leads.filter(team__members=user).exists()
            or customer.call_logs.filter(handled_by=user).exists()
        )

    def perform_create(self, serializer):
        if not self._can_edit_customer(serializer.validated_data["customer"]):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("You cannot add notes to this customer.")
        serializer.save(created_by=self.request.user)

    def perform_update(self, serializer):
        customer = serializer.validated_data.get("customer", serializer.instance.customer)
        if not self._can_edit_customer(customer):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("You cannot edit notes for this customer.")
        serializer.save()
