from decimal import Decimal

from rest_framework import serializers

from domain.inventory.models import InventoryItem
from domain.restaurants.models import Restaurant

from .models import MenuCategory, MenuItem
from .photos import photo_url_for
from .services import apply_ingredients
from .stock import in_stock, missing_ingredients


class MenuCategorySerializer(serializers.ModelSerializer):
    restaurant = serializers.PrimaryKeyRelatedField(queryset=Restaurant.objects.all())

    class Meta:
        model = MenuCategory
        fields = (
            "id",
            "restaurant",
            "name",
            "description",
            "position",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_restaurant(self, restaurant):
        request = self.context["request"]
        if restaurant.owner_id != request.user.id:
            raise serializers.ValidationError("You do not own this restaurant.")
        return restaurant


class IngredientAmountSerializer(serializers.Serializer):
    """One stock item a dish uses and how much of it one serving takes, in the item's unit."""

    id = serializers.PrimaryKeyRelatedField(queryset=InventoryItem.objects.all())
    quantity = serializers.DecimalField(
        max_digits=14, decimal_places=3, min_value=Decimal("0.001"), default=Decimal("1")
    )

    def to_representation(self, link):
        return {"id": link.inventory_item_id, "quantity": str(link.quantity)}


class TrackInStockSerializer(serializers.Serializer):
    unit = serializers.ChoiceField(choices=InventoryItem.Unit.choices, default="each")
    quantity = serializers.DecimalField(
        max_digits=14, decimal_places=3, min_value=Decimal("0"), required=False, allow_null=True
    )
    reorder_level = serializers.DecimalField(
        max_digits=14, decimal_places=3, min_value=Decimal("0"), required=False, allow_null=True
    )


class MenuItemSerializer(serializers.ModelSerializer):
    category = serializers.PrimaryKeyRelatedField(
        queryset=MenuCategory.objects.select_related("restaurant")
    )
    image_url = serializers.SerializerMethodField()
    # Stock items the dish is made from; they must belong to the dish's restaurant.
    ingredients = serializers.PrimaryKeyRelatedField(
        many=True, queryset=InventoryItem.objects.all(), required=False
    )
    # The same links with the amount one serving uses; send this or ``ingredients``.
    ingredient_amounts = IngredientAmountSerializer(
        many=True, required=False, source="ingredient_links"
    )
    out_of_stock_ingredients = serializers.SerializerMethodField()

    class Meta:
        model = MenuItem
        fields = (
            "id",
            "category",
            "name",
            "description",
            "price",
            "is_available",
            "hidden_by_admin",
            "image_url",
            "ingredients",
            "ingredient_amounts",
            "out_of_stock_ingredients",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    hidden_by_admin = serializers.SerializerMethodField()

    def get_image_url(self, item):
        return photo_url_for(item)

    def get_out_of_stock_ingredients(self, item):
        """Names of linked stock items with nothing on hand (the dish shows as sold out)."""
        return [i.name for i in missing_ingredients(item)]

    def validate(self, attrs):
        category = attrs.get("category") or getattr(self.instance, "category", None)
        if "ingredient_links" in attrs:
            ingredients = [link["id"] for link in attrs["ingredient_links"]]
            if len({i.pk for i in ingredients}) != len(ingredients):
                raise serializers.ValidationError(
                    {"ingredient_amounts": "Each stock item can be listed once."}
                )
        elif "ingredients" in attrs:
            ingredients = attrs["ingredients"]
        elif self.instance is not None:
            ingredients = list(self.instance.ingredients.all())
        else:
            ingredients = []
        if category and any(i.restaurant_id != category.restaurant_id for i in ingredients):
            raise serializers.ValidationError(
                {"ingredients": "Ingredients must be stock items of the dish's restaurant."}
            )
        return attrs

    def update(self, instance, validated_data):
        links = validated_data.pop("ingredient_links", None)
        ingredients = validated_data.pop("ingredients", None)
        instance = super().update(instance, validated_data)
        apply_ingredients(instance, ingredients=ingredients, ingredient_links=links)
        return instance

    def get_hidden_by_admin(self, item):
        return item.hidden_by_admin_at is not None

    def validate_category(self, category):
        request = self.context["request"]
        if category.restaurant.owner_id != request.user.id:
            raise serializers.ValidationError("You do not own this category's restaurant.")
        return category


class PublicMenuItemSerializer(serializers.ModelSerializer):
    image_url = serializers.SerializerMethodField()
    # Offered by the owner and every linked stock item in stock.
    is_available = serializers.SerializerMethodField()

    class Meta:
        model = MenuItem
        fields = ("id", "name", "description", "price", "is_available", "image_url")

    def get_image_url(self, item):
        return photo_url_for(item)

    def get_is_available(self, item):
        return in_stock(item)


class PublicMenuCategorySerializer(serializers.ModelSerializer):
    items = serializers.SerializerMethodField()

    class Meta:
        model = MenuCategory
        fields = ("id", "name", "description", "position", "items")

    def get_items(self, category):
        return PublicMenuItemSerializer(category.public_items, many=True).data


class PublicMenuSerializer(serializers.ModelSerializer):
    categories = serializers.SerializerMethodField()

    class Meta:
        model = Restaurant
        fields = ("id", "name", "description", "address", "phone", "categories")

    def get_categories(self, restaurant):
        return PublicMenuCategorySerializer(restaurant.public_categories, many=True).data
