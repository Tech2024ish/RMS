from django.urls import include, path
from infrastructure.database.health import database_is_available
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response


@api_view(["GET"])
@permission_classes([AllowAny])
def live(_: object) -> Response:
    return Response({"status": "ok"})


@api_view(["GET"])
@permission_classes([AllowAny])
def ready(_: object) -> Response:
    if not database_is_available():
        return Response({"status": "unavailable"}, status=503)
    return Response({"status": "ok"})


urlpatterns = [
    path("health/live", live, name="health-live"),
    path("health/ready", ready, name="health-ready"),
    path("api/v1/auth/", include("domain.identity.urls")),
    path("api/v1/restaurants/", include("domain.restaurants.urls")),
    path("api/v1/restaurants/", include("domain.reservations.restaurant_urls")),
    path("api/v1/restaurants/", include("domain.payments.restaurant_urls")),
    path("api/v1/restaurants/", include("domain.orders.restaurant_urls")),
    path("api/v1/restaurants/", include("domain.analytics.restaurant_urls")),
    path("api/v1/restaurants/", include("domain.inventory.restaurant_urls")),
    path("api/v1/restaurants/", include("domain.audit.restaurant_urls")),
    path("api/v1/restaurants/", include("domain.activity.restaurant_urls")),
    path("api/v1/menu/", include("domain.menu.urls")),
    path("api/v1/tables/", include("domain.tables.urls")),
    path("api/v1/reservations/", include("domain.reservations.urls")),
    path("api/v1/orders/", include("domain.orders.urls")),
    path("api/v1/inventory/", include("domain.inventory.urls")),
    path("api/v1/reports/", include("domain.analytics.urls")),
    path("api/v1/public/", include("domain.customers.public_urls")),
    path("api/v1/me/", include("domain.customers.me_urls")),
    path("api/v1/platform/", include("domain.platform.urls")),
    path("api/v1/admin/", include("domain.administration.urls")),
]
