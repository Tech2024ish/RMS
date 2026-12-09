from django.http import JsonResponse

# Always reachable in maintenance: health checks, sign-in, the status banner and the admin API.
MAINTENANCE_OPEN_PREFIXES = (
    "/health/",
    "/api/v1/auth/",
    "/api/v1/platform/status/",
    "/api/v1/admin/",
)


class MaintenanceModeMiddleware:
    """Answers 503 for API calls while maintenance mode is on.

    Platform administrators keep full access; the check reads one cached row.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path
        if path.startswith("/api/") and not path.startswith(MAINTENANCE_OPEN_PREFIXES):
            from .models import PlatformSettings

            current = PlatformSettings.load()
            if current.maintenance_mode and not self._is_admin(request):
                return JsonResponse(
                    {"detail": current.maintenance_message, "maintenance": True}, status=503
                )
        return self.get_response(request)

    @staticmethod
    def _is_admin(request):
        from rest_framework_simplejwt.authentication import JWTAuthentication

        try:
            result = JWTAuthentication().authenticate(request)
        except Exception:  # noqa: BLE001 - an invalid token is simply not an admin
            return False
        return bool(result and result[0].is_staff)
