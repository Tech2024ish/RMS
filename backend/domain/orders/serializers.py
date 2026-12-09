from rest_framework import serializers

from .models import Order, OrderItem


def _customer_identity(obj):
    customer = obj.customer
    if customer is None:
        return None
    name = f"{customer.first_name} {customer.last_name}".strip()
    return {"email": customer.email, "name": name}


class OrderItemInputSerializer(serializers.Serializer):
    menu_item_id = serializers.IntegerField(min_value=1)
    quantity = serializers.IntegerField(min_value=1)


class OrderCreateSerializer(serializers.Serializer):
    table_id = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    reservation_id = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    notes = serializers.CharField(required=False, allow_blank=True)
    items = OrderItemInputSerializer(many=True, allow_empty=False)


class OrderMutationSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=Order.Status.choices, required=False)
    notes = serializers.CharField(required=False, allow_blank=True)


class OrderItemAddSerializer(serializers.Serializer):
    menu_item_id = serializers.IntegerField(min_value=1)
    quantity = serializers.IntegerField(min_value=1)


class OrderItemQuantitySerializer(serializers.Serializer):
    quantity = serializers.IntegerField(min_value=1)


class OrderItemSerializer(serializers.ModelSerializer):
    menu_item_id = serializers.IntegerField(read_only=True, allow_null=True)

    class Meta:
        model = OrderItem
        fields = (
            "id",
            "menu_item_id",
            "item_name",
            "unit_price",
            "quantity",
            "line_total",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class OrderSerializer(serializers.ModelSerializer):
    restaurant_id = serializers.IntegerField(read_only=True)
    table_id = serializers.IntegerField(read_only=True, allow_null=True)
    reservation_id = serializers.IntegerField(read_only=True, allow_null=True)
    customer_id = serializers.IntegerField(read_only=True, allow_null=True)
    customer = serializers.SerializerMethodField()
    items = OrderItemSerializer(source="order_items", many=True, read_only=True)

    class Meta:
        model = Order
        fields = (
            "id",
            "restaurant_id",
            "table_id",
            "reservation_id",
            "customer_id",
            "customer",
            "status",
            "notes",
            "subtotal",
            "total",
            "items",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_customer(self, obj):
        """Who placed it (null for walk-in guests), so the team can contact them."""
        return _customer_identity(obj)
