from rest_framework import serializers

from domain.orders.models import Order
from domain.orders.serializers import OrderItemInputSerializer, OrderSerializer
from domain.reservations.models import Reservation
from domain.restaurants.models import Restaurant


class PublicRestaurantSerializer(serializers.ModelSerializer):
    class Meta:
        model = Restaurant
        fields = ("id", "name", "description", "address", "phone")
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
