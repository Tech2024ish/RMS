from decimal import Decimal

from rest_framework import serializers

from .models import InventoryItem, InventoryMovement
from .photos import photo_url_for


class InventoryItemSerializer(serializers.ModelSerializer):
    balance = serializers.DecimalField(
        max_digits=14, decimal_places=3, read_only=True, default=Decimal("0.000")
    )
    restaurant_id = serializers.IntegerField(read_only=True)
    image_url = serializers.SerializerMethodField()

    class Meta:
        model = InventoryItem
        fields = (
            "id",
            "restaurant_id",
            "name",
            "unit",
            "reorder_level",
            "is_active",
            "balance",
            "image_url",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "restaurant_id", "balance", "created_at", "updated_at")

    def get_image_url(self, item):
        return photo_url_for(item)

    def validate_name(self, value):
        restaurant = self.context["restaurant"]
        items = InventoryItem.objects.filter(restaurant=restaurant, name=value)
        if self.instance is not None:
            items = items.exclude(pk=self.instance.pk)
        if items.exists():
            raise serializers.ValidationError("An inventory item with this name already exists.")
        return value

    def validate_unit(self, value):
        if (
            self.instance is not None
            and self.instance.unit != value
            and self.instance.movements.exists()
        ):
            raise serializers.ValidationError(
                "The measurement unit cannot change after stock movements exist."
            )
        return value


class InventoryMovementInputSerializer(serializers.Serializer):
    movement_type = serializers.ChoiceField(choices=InventoryMovement.Type.choices)
    quantity_delta = serializers.DecimalField(max_digits=14, decimal_places=3)
    reference = serializers.CharField(required=False, allow_blank=True, max_length=120)
    notes = serializers.CharField(required=False, allow_blank=True)

    def validate_quantity_delta(self, value):
        if value == 0:
            raise serializers.ValidationError("Movement quantity must be non-zero.")
        return value


class InventoryMovementSerializer(serializers.ModelSerializer):
    item_id = serializers.IntegerField(read_only=True)
    restaurant_id = serializers.IntegerField(source="item.restaurant_id", read_only=True)
    recorded_by_id = serializers.IntegerField(read_only=True)
    item_name = serializers.CharField(source="item.name", read_only=True)
    unit = serializers.CharField(source="item.unit", read_only=True)

    class Meta:
        model = InventoryMovement
        fields = (
            "id",
            "item_id",
            "item_name",
            "restaurant_id",
            "movement_type",
            "quantity_delta",
            "unit",
            "reference",
            "notes",
            "recorded_by_id",
            "created_at",
        )
        read_only_fields = fields
