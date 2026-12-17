from rest_framework import serializers

from domain.menu.serializers import PublicMenuItemSerializer
from domain.orders.models import Order
from domain.orders.serializers import OrderItemInputSerializer, OrderSerializer
from domain.payments.models import MobileMoneyRequest, Payment
from domain.reservations.models import Reservation
from domain.restaurants.models import Restaurant
from domain.restaurants.serializers import CoverImageMixin, OpeningHoursSerializer

from .models import Review

PUBLIC_RESTAURANT_FIELDS = (
    "id",
    "name",
    "description",
    "address",
    "phone",
    "cuisine",
    "price_level",
    "neighborhood",
    "image_url",
    "tags",
    "accepts_reservations",
    "accepts_online_orders",
    "booking_duration_minutes",
    "currency",
    "opening_hours",
    "rating",
    "review_count",
)


class PublicRestaurantSerializer(CoverImageMixin, serializers.ModelSerializer):
    opening_hours = OpeningHoursSerializer(many=True, read_only=True)
    rating = serializers.SerializerMethodField()
    review_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Restaurant
        fields = PUBLIC_RESTAURANT_FIELDS
        read_only_fields = PUBLIC_RESTAURANT_FIELDS

    def get_rating(self, restaurant) -> float | None:
        rating = getattr(restaurant, "rating", None)
        return round(float(rating), 1) if rating is not None else None


class PublicReviewSerializer(serializers.ModelSerializer):
    """A review as anyone sees it: the guest is shown by first name and initial only."""

    author = serializers.SerializerMethodField()
    restaurant_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = Review
        fields: tuple[str, ...] = (
            "id",
            "restaurant_id",
            "author",
            "rating",
            "comment",
            "created_at",
            "updated_at",
        )
        read_only_fields: tuple[str, ...] = fields

    def get_author(self, review) -> str:
        first = (review.customer.first_name or "").strip()
        last = (review.customer.last_name or "").strip()
        if not first:
            return "Guest"
        return f"{first} {last[0]}." if last else first


class MyReviewSerializer(PublicReviewSerializer):
    restaurant_name = serializers.CharField(source="restaurant.name", read_only=True)

    class Meta(PublicReviewSerializer.Meta):
        fields = (
            "id",
            "restaurant_id",
            "restaurant_name",
            "author",
            "rating",
            "comment",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class ReviewInputSerializer(serializers.Serializer):
    restaurant_id = serializers.IntegerField(min_value=1)
    rating = serializers.IntegerField(min_value=1, max_value=5)
    comment = serializers.CharField(required=False, allow_blank=True, max_length=2000)


class RescheduleSerializer(serializers.Serializer):
    reservation_date = serializers.DateField(required=False)
    start_time = serializers.TimeField(required=False)
    party_size = serializers.IntegerField(required=False, min_value=1, max_value=50)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=500)


class MomoPaymentStartSerializer(serializers.Serializer):
    phone = serializers.CharField(max_length=32)


class MomoRequestSerializer(serializers.ModelSerializer):
    order_id = serializers.IntegerField(read_only=True)
    payment_id = serializers.IntegerField(read_only=True, allow_null=True)

    class Meta:
        model = MobileMoneyRequest
        fields = [
            "reference_id",
            "order_id",
            "status",
            "phone",
            "amount",
            "currency",
            "reason",
            "payment_id",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class CustomerPaymentSerializer(serializers.ModelSerializer):
    order_id = serializers.IntegerField(read_only=True)
    restaurant_id = serializers.IntegerField(read_only=True)
    restaurant_name = serializers.CharField(source="restaurant.name", read_only=True)
    currency = serializers.CharField(source="restaurant.currency", read_only=True)
    refunded_amount = serializers.DecimalField(max_digits=10, decimal_places=2, read_only=True)

    class Meta:
        model = Payment
        fields = (
            "id",
            "order_id",
            "restaurant_id",
            "restaurant_name",
            "currency",
            "amount",
            "refunded_amount",
            "payment_method",
            "reference",
            "created_at",
        )
        read_only_fields = fields


class AvailabilityQuerySerializer(serializers.Serializer):
    date = serializers.DateField()
    party_size = serializers.IntegerField(min_value=1, max_value=50)


class BookingSerializer(serializers.Serializer):
    restaurant_id = serializers.IntegerField(min_value=1)
    reservation_date = serializers.DateField()
    start_time = serializers.TimeField()
    party_size = serializers.IntegerField(min_value=1, max_value=50)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=500)


class CustomerReservationSerializer(serializers.ModelSerializer):
    restaurant_id = serializers.IntegerField(read_only=True)
    restaurant_name = serializers.CharField(source="restaurant.name", read_only=True)
    table_number = serializers.IntegerField(source="table.table_number", read_only=True)

    class Meta:
        model = Reservation
        fields = (
            "id",
            "restaurant_id",
            "restaurant_name",
            "table_number",
            "reservation_date",
            "start_time",
            "end_time",
            "party_size",
            "status",
            "notes",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class CustomerOrderCreateSerializer(serializers.Serializer):
    restaurant_id = serializers.IntegerField(min_value=1)
    reservation_id = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=500)
    items = OrderItemInputSerializer(many=True, allow_empty=False)


CUSTOMER_ORDER_FIELDS: tuple[str, ...] = (*OrderSerializer.Meta.fields, "restaurant_name")


class CustomerOrderSerializer(OrderSerializer):
    restaurant_name = serializers.CharField(source="restaurant.name", read_only=True)

    class Meta:
        model = Order
        fields = CUSTOMER_ORDER_FIELDS
        read_only_fields = CUSTOMER_ORDER_FIELDS


class FavoriteDishSerializer(PublicMenuItemSerializer):
    """A dish with the restaurant it comes from: saved dishes and featured dishes."""

    restaurant_id = serializers.IntegerField(source="category.restaurant_id")
    restaurant_name = serializers.CharField(source="category.restaurant.name")
    currency = serializers.CharField(source="category.restaurant.currency")

    class Meta(PublicMenuItemSerializer.Meta):
        fields = (
            *PublicMenuItemSerializer.Meta.fields,
            "restaurant_id",
            "restaurant_name",
            "currency",
        )
