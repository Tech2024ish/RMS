"""
Platform administration API (``/api/v1/admin/``), for accounts with ``is_staff``.

Lists accept ``?since=YYYY-MM-DD`` where the history can be long (orders,
payments, reservations, audit), so the console loads a bounded window.
"""

import time

from django.conf import settings
from django.core.mail import get_connection
from django.db import connection
from django.db.models import Exists, OuterRef, Q
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.generics import ListAPIView
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import AccessToken

from domain.audit.models import AuditEvent
from domain.customers.models import Review
from domain.identity.models import User
from domain.menu.models import MenuCategory, MenuItem
from domain.orders.models import Order
from domain.orders.serializers import OrderSerializer
from domain.payments.models import Payment, Refund
from domain.payments.serializers import PaymentSerializer, RefundSerializer
from domain.platform.models import ContactMessage, PlatformSettings, SecurityEvent
from domain.platform.serializers import ContactMessageSerializer, ContactMessageUpdateSerializer
from domain.platform.services import resolve_security_event, update_platform_settings
from domain.reservations.models import Reservation
from domain.reservations.serializers import ReservationSerializer
from domain.restaurants.models import Restaurant, RestaurantMembership

from .permissions import IsPlatformAdmin
from .serializers import (
    ActiveSerializer,
    AdminAuditEventSerializer,
    AdminMembershipSerializer,
    AdminMenuCategorySerializer,
    AdminRestaurantSerializer,
    AdminRestaurantUpdateSerializer,
    AdminReviewSerializer,
    AdminReviewUpdateSerializer,
    AdminUserSerializer,
    AdminUserUpdateSerializer,
    HiddenSerializer,
    PlatformSettingsSerializer,
    ReasonSerializer,
    SecurityEventSerializer,
    SecurityEventUpdateSerializer,
)
from .services import (
    delete_menu_category,
    delete_menu_item,
    delete_restaurant,
    delete_review,
    delete_user,
    remove_membership,
    set_menu_category_active,
    set_menu_item_hidden,
    set_restaurant_active,
    set_review_hidden,
    set_review_state,
    update_user,
)


class AdminListView(ListAPIView):
    permission_classes = [IsPlatformAdmin]
    since_field: str | None = None

    def since(self, queryset):
        raw = self.request.query_params.get("since")
        if not raw or not self.since_field:
            return queryset
        day = parse_date(raw)
        if day is None:
            raise ValidationError({"since": "Use a date such as 2026-01-31."})
        return queryset.filter(**{f"{self.since_field}__gte": day})


def users_with_kind():
    member = RestaurantMembership.objects.filter(user=OuterRef("pk"))
    owner = Restaurant.objects.filter(owner=OuterRef("pk"))
    # Deleted accounts are anonymised placeholders, not people: never listed.
    return (
        User.objects.filter(deleted_at__isnull=True)
        .annotate(is_business=Exists(member) | Exists(owner))
        .order_by("-date_joined")
    )


class UsersView(AdminListView):
    serializer_class = AdminUserSerializer

    def get_queryset(self):
        queryset = users_with_kind()
        search = self.request.query_params.get("search")
        if search:
            queryset = queryset.filter(
                Q(email__icontains=search)
                | Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
            )
        return queryset


class UserDetailView(APIView):
    permission_classes = [IsPlatformAdmin]
    http_method_names = ["get", "patch", "delete", "options"]

    def _user(self, user_id):
        user = users_with_kind().filter(pk=user_id).first()
        if user is None:
            raise NotFound()
        return user

    def get(self, request, user_id):
        return Response(AdminUserSerializer(self._user(user_id)).data)

    def patch(self, request, user_id):
        serializer = AdminUserUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        update_user(actor=request.user, user=self._user(user_id), **serializer.validated_data)
        return Response(AdminUserSerializer(self._user(user_id)).data)

    def delete(self, request, user_id):
        delete_user(actor=request.user, user=self._user(user_id))
        return Response(status=204)


class RestaurantsView(AdminListView):
    serializer_class = AdminRestaurantSerializer

    def get_queryset(self):
        queryset = Restaurant.objects.select_related("owner").prefetch_related("opening_hours")
        state = self.request.query_params.get("review_state")
        return queryset.filter(review_state=state) if state else queryset


class RestaurantDetailView(APIView):
    """GET; PATCH {review_state} or {is_active} (+reason); DELETE (+reason) removes it."""

    permission_classes = [IsPlatformAdmin]
    http_method_names = ["get", "patch", "delete", "options"]

    def _restaurant(self, restaurant_id):
        restaurant = Restaurant.objects.select_related("owner").filter(pk=restaurant_id).first()
        if restaurant is None:
            raise NotFound()
        return restaurant

    def get(self, request, restaurant_id):
        return Response(AdminRestaurantSerializer(self._restaurant(restaurant_id)).data)

    def patch(self, request, restaurant_id):
        serializer = AdminRestaurantUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        restaurant = self._restaurant(restaurant_id)
        if "is_active" in data:
            restaurant = set_restaurant_active(actor=request.user, restaurant=restaurant, **data)
        else:
            restaurant = set_review_state(actor=request.user, restaurant=restaurant, **data)
        return Response(AdminRestaurantSerializer(restaurant).data)

    def delete(self, request, restaurant_id):
        serializer = ReasonSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        delete_restaurant(
            actor=request.user,
            restaurant=self._restaurant(restaurant_id),
            **serializer.validated_data,
        )
        return Response(status=204)


class RestaurantMenuView(APIView):
    """GET /admin/restaurants/<id>/menu/: every category and dish, hidden ones included."""

    permission_classes = [IsPlatformAdmin]

    def get(self, request, restaurant_id):
        if not Restaurant.objects.filter(pk=restaurant_id).exists():
            raise NotFound()
        categories = (
            MenuCategory.objects.filter(restaurant_id=restaurant_id)
            .prefetch_related("items")
            .order_by("position", "id")
        )
        return Response(AdminMenuCategorySerializer(categories, many=True).data)


def _live(queryset, path):
    """Rows whose restaurant still exists (deleted restaurants are out of reach)."""
    return queryset.filter(**{f"{path}__deleted_at__isnull": True})


class MenuCategoryDetailView(APIView):
    """PATCH {is_active} hides or shows a category; DELETE removes it with its dishes."""

    permission_classes = [IsPlatformAdmin]
    http_method_names = ["patch", "delete", "options"]

    def _category(self, category_id):
        category = (
            _live(MenuCategory.objects, "restaurant")
            .select_related("restaurant")
            .filter(pk=category_id)
            .first()
        )
        if category is None:
            raise NotFound()
        return category

    def patch(self, request, category_id):
        serializer = ActiveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        category = set_menu_category_active(
            actor=request.user, category=self._category(category_id), **serializer.validated_data
        )
        return Response(AdminMenuCategorySerializer(category).data)

    def delete(self, request, category_id):
        delete_menu_category(actor=request.user, category=self._category(category_id))
        return Response(status=204)


class MenuItemDetailView(APIView):
    """PATCH {hidden} hides or shows a dish for guests; DELETE removes it."""

    permission_classes = [IsPlatformAdmin]
    http_method_names = ["patch", "delete", "options"]

    def _item(self, item_id):
        item = (
            _live(MenuItem.objects, "category__restaurant")
            .select_related("category__restaurant")
            .filter(pk=item_id)
            .first()
        )
        if item is None:
            raise NotFound()
        return item

    def patch(self, request, item_id):
        serializer = HiddenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        item = set_menu_item_hidden(
            actor=request.user, item=self._item(item_id), **serializer.validated_data
        )
        return Response({"id": item.pk, "hidden": item.hidden_by_admin_at is not None})

    def delete(self, request, item_id):
        delete_menu_item(actor=request.user, item=self._item(item_id))
        return Response(status=204)


class ReviewsView(AdminListView):
    """Every guest review on the platform, hidden ones included."""

    serializer_class = AdminReviewSerializer

    def get_queryset(self):
        return _live(Review.objects, "restaurant").select_related("restaurant", "customer")


class ReviewDetailView(APIView):
    """PATCH {hidden} hides or shows a review; DELETE removes it."""

    permission_classes = [IsPlatformAdmin]
    http_method_names = ["patch", "delete", "options"]

    def _review(self, review_id):
        review = self.queryset().filter(pk=review_id).first()
        if review is None:
            raise NotFound()
        return review

    @staticmethod
    def queryset():
        return _live(Review.objects, "restaurant").select_related("restaurant", "customer")

    def patch(self, request, review_id):
        serializer = AdminReviewUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        review = set_review_hidden(
            actor=request.user, review=self._review(review_id), **serializer.validated_data
        )
        return Response(AdminReviewSerializer(review).data)

    def delete(self, request, review_id):
        delete_review(actor=request.user, review=self._review(review_id))
        return Response(status=204)


class MembershipsView(AdminListView):
    serializer_class = AdminMembershipSerializer
    queryset = (
        _live(RestaurantMembership.objects, "restaurant")
        .select_related("user")
        .order_by("-created_at")
    )


class MembershipDetailView(APIView):
    """DELETE removes a person's access to the restaurant (owners excluded)."""

    permission_classes = [IsPlatformAdmin]
    http_method_names = ["delete", "options"]

    def delete(self, request, membership_id):
        membership = (
            _live(RestaurantMembership.objects, "restaurant")
            .select_related("restaurant")
            .filter(pk=membership_id)
            .first()
        )
        if membership is None:
            raise NotFound()
        remove_membership(actor=request.user, membership=membership)
        return Response(status=204)


class OrdersView(AdminListView):
    serializer_class = OrderSerializer
    since_field = "created_at__date"

    def get_queryset(self):
        return self.since(
            Order.objects.select_related("customer").prefetch_related("order_items")
        ).order_by("-created_at", "-pk")


class PaymentsView(AdminListView):
    serializer_class = PaymentSerializer
    since_field = "created_at__date"

    def get_queryset(self):
        return self.since(Payment.objects.all()).order_by("-created_at", "-pk")


class RefundsView(AdminListView):
    serializer_class = RefundSerializer
    since_field = "created_at__date"

    def get_queryset(self):
        return self.since(Refund.objects.all()).order_by("-created_at", "-pk")


class ReservationsView(AdminListView):
    serializer_class = ReservationSerializer
    since_field = "reservation_date"

    def get_queryset(self):
        return self.since(Reservation.objects.select_related("table", "customer")).order_by(
            "-reservation_date", "-start_time", "-pk"
        )


class AuditEventsView(AdminListView):
    serializer_class = AdminAuditEventSerializer
    since_field = "created_at__date"

    def get_queryset(self):
        queryset = self.since(AuditEvent.objects.select_related("actor"))
        action = self.request.query_params.get("action")
        return queryset.filter(action=action) if action else queryset


class SecurityEventsView(AdminListView):
    serializer_class = SecurityEventSerializer
    since_field = "created_at__date"

    def get_queryset(self):
        return self.since(SecurityEvent.objects.select_related("resolved_by"))


class SecurityEventDetailView(APIView):
    permission_classes = [IsPlatformAdmin]
    http_method_names = ["patch", "options"]

    def patch(self, request, event_id):
        event = SecurityEvent.objects.filter(pk=event_id).first()
        if event is None:
            raise NotFound()
        serializer = SecurityEventUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        event = resolve_security_event(
            event=event,
            actor=request.user,
            resolved=serializer.validated_data["resolved"],
            note=serializer.validated_data.get("note", ""),
        )
        return Response(SecurityEventSerializer(event).data)


class PlatformSettingsView(APIView):
    permission_classes = [IsPlatformAdmin]
    http_method_names = ["get", "patch", "options"]

    def get(self, request):
        return Response(PlatformSettingsSerializer(PlatformSettings.load()).data)

    def patch(self, request):
        serializer = PlatformSettingsSerializer(
            PlatformSettings.load(), data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        current = update_platform_settings(actor=request.user, **serializer.validated_data)
        return Response(PlatformSettingsSerializer(current).data)


def _timed(check):
    started = time.perf_counter()
    try:
        detail = check()
        status = "operational"
    except Exception as exc:  # noqa: BLE001 - a failing check is reported, not raised
        detail = f"{type(exc).__name__}: {exc}"[:200]
        status = "down"
    return {
        "status": status,
        "latency_ms": round((time.perf_counter() - started) * 1000, 1),
        "detail": detail,
    }


class HealthView(APIView):
    """Measured checks of each platform service, run on request."""

    permission_classes = [IsPlatformAdmin]

    def get(self, request):
        def database():
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
            return connection.vendor

        def authentication():
            token = AccessToken.for_user(request.user)
            AccessToken(str(token))
            return "JWT signing and verification"

        def reports():
            Order.objects.filter(status=Order.Status.COMPLETED).values("restaurant_id").count()
            return "Report query"

        def email():
            backend = settings.EMAIL_BACKEND.rsplit(".", 2)[-2]
            if backend in ("console", "locmem", "dummy"):
                raise RuntimeError(f"{backend} backend: emails are not delivered")
            if backend == "smtp":
                # Connect and sign in to the mail server without sending anything.
                connection = get_connection(fail_silently=False)
                connection.open()
                connection.close()
                return f"SMTP {settings.EMAIL_HOST}:{settings.EMAIL_PORT}, signed in"
            return f"{backend} backend"

        email_check = _timed(email)
        if email_check["status"] == "down" and settings.DEBUG:
            # Development prints emails to the log on purpose.
            email_check["status"] = "development"
        return Response(
            {
                "components": {
                    "api": {"status": "operational", "latency_ms": 0, "detail": "Responding"},
                    "database": _timed(database),
                    "authentication": _timed(authentication),
                    "reports": _timed(reports),
                    "email": email_check,
                },
                "counts": {
                    "users": User.objects.count(),
                    "restaurants": Restaurant.objects.count(),
                    "open_security_events": SecurityEvent.objects.filter(resolved=False).count(),
                },
            }
        )


class ContactMessagesView(AdminListView):
    """Messages from the public contact form, newest first; ``?status=`` filters."""

    serializer_class = ContactMessageSerializer
    since_field = "created_at__date"

    def get_queryset(self):
        queryset = self.since(ContactMessage.objects.all())
        wanted = self.request.query_params.get("status")
        return queryset.filter(status=wanted) if wanted else queryset


class ContactMessageDetailView(APIView):
    permission_classes = [IsPlatformAdmin]
    http_method_names = ["patch", "delete", "options"]

    def _message(self, message_id):
        message = ContactMessage.objects.filter(pk=message_id).first()
        if message is None:
            raise NotFound()
        return message

    def patch(self, request, message_id):
        message = self._message(message_id)
        serializer = ContactMessageUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message.status = serializer.validated_data["status"]
        if message.status == ContactMessage.Status.NEW:
            message.read_at = None
        elif message.read_at is None:
            message.read_at = timezone.now()
        message.save(update_fields=["status", "read_at"])
        return Response(ContactMessageSerializer(message).data)

    def delete(self, request, message_id):
        self._message(message_id).delete()
        return Response(status=204)
