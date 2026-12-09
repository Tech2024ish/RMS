from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import PlatformSettings


class PlatformStatusView(APIView):
    """Public: whether the platform is in maintenance and open to new restaurants."""

    permission_classes = [AllowAny]
    authentication_classes: list = []

    def get(self, request):
        current = PlatformSettings.load()
        return Response(
            {
                "maintenance": current.maintenance_mode,
                "message": current.maintenance_message if current.maintenance_mode else "",
                "registrations_open": current.allow_business_registrations,
                "default_currency": current.default_currency,
            }
        )
