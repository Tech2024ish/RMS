from rest_framework.permissions import BasePermission


class IsPlatformAdmin(BasePermission):
    """Platform administrators: active accounts with ``is_staff``."""

    message = "Platform administrators only."

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.is_staff)
