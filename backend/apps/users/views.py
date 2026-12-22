from django.contrib.auth import get_user_model
from rest_framework import viewsets
from rest_framework.filters import SearchFilter
from rest_framework.exceptions import PermissionDenied

from .serializers import UserSerializer


class UserViewSet(viewsets.ModelViewSet):
    queryset = get_user_model().objects.all()
    serializer_class = UserSerializer
    filter_backends = (SearchFilter,)
    search_fields = ("username", "first_name", "last_name", "email", "role")

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.request.user.is_superuser or self.request.user.role in {"ADMIN", "MANAGER"}:
            return queryset
        return queryset.filter(pk=self.request.user.pk)

    def _require_manager(self):
        user = self.request.user
        if not (user.is_superuser or user.role in {"ADMIN", "MANAGER"}):
            raise PermissionDenied("Only managers can manage staff accounts.")

    def perform_create(self, serializer):
        self._require_manager()
        serializer.save()

    def perform_update(self, serializer):
        self._require_manager()
        serializer.save()

    def perform_destroy(self, instance):
        self._require_manager()
        instance.delete()
