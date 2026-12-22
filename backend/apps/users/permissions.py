from rest_framework.permissions import SAFE_METHODS, BasePermission


class ManagersCanWrite(BasePermission):
    """Reference data is readable by authenticated staff and writable by managers."""

    def has_permission(self, request, view):
        user = request.user
        return bool(
            user and user.is_authenticated and (
                request.method in SAFE_METHODS
                or user.is_superuser
                or user.role in {"ADMIN", "MANAGER"}
            )
        )
