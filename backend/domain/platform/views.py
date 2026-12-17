from infrastructure.authentication import google
from infrastructure.payments import momo
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .models import PlatformSettings
from .serializers import ContactMessageCreateSerializer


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
                # Public by design: Google client IDs are visible in every sign-in page.
                "google_client_id": google.client_ids()[0] if google.is_enabled() else "",
                # Whether guests may pay with MTN MoMo at checkout.
                "momo_enabled": momo.is_enabled(),
            }
        )


class ContactMessageView(APIView):
    """POST /platform/contact/: the public "Contact us" form. Rate-limited per address."""

    permission_classes = [AllowAny]
    authentication_classes: list = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "contact"
    http_method_names = ["post", "options"]

    def post(self, request):
        serializer = ContactMessageCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message = serializer.save()
        return Response({"id": message.pk}, status=status.HTTP_201_CREATED)
