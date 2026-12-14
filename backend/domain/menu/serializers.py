from rest_framework import serializers

from domain.restaurants.models import Restaurant

from .models import MenuCategory, MenuItem
from .photos import photo_url_for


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


class MenuItemSerializer(serializers.ModelSerializer):
    category = serializers.PrimaryKeyRelatedField(
        queryset=MenuCategory.objects.select_related("restaurant")
    )
    image_url = serializers.SerializerMethodField()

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
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    hidden_by_admin = serializers.SerializerMethodField()

    def get_image_url(self, item):
        return photo_url_for(item)

    def get_hidden_by_admin(self, item):
        return item.hidden_by_admin_at is not None

    def validate_category(self, category):
        request = self.context["request"]
        if category.restaurant.owner_id != request.user.id:
            raise serializers.ValidationError("You do not own this category's restaurant.")
        return category


class PublicMenuItemSerializer(serializers.ModelSerializer):
    image_url = serializers.SerializerMethodField()

    class Meta:
        model = MenuItem
        fields = ("id", "name", "description", "price", "is_available", "image_url")

    def get_image_url(self, item):
        return photo_url_for(item)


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
