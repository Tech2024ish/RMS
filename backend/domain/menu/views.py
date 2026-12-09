from rest_framework import viewsets

from .permissions import IsMenuOwner
from .selectors import categories_for_owner, items_for_owner
from .serializers import MenuCategorySerializer, MenuItemSerializer
from .services import create_category, create_menu_item


class MenuCategoryViewSet(viewsets.ModelViewSet):
    serializer_class = MenuCategorySerializer
    permission_classes = [IsMenuOwner]

    def get_queryset(self):
        active = self.request.query_params.get("active")
        return categories_for_owner(
            owner=self.request.user,
            restaurant_id=self.request.query_params.get("restaurant"),
            active=None if active is None else active.lower() == "true",
            search=self.request.query_params.get("search"),
        )

    def perform_create(self, serializer):
        serializer.instance = create_category(**serializer.validated_data)


class MenuItemViewSet(viewsets.ModelViewSet):
    serializer_class = MenuItemSerializer
    permission_classes = [IsMenuOwner]

    def get_queryset(self):
        available = self.request.query_params.get("available")
        return items_for_owner(
            owner=self.request.user,
            category_id=self.request.query_params.get("category"),
            restaurant_id=self.request.query_params.get("restaurant"),
            available=None if available is None else available.lower() == "true",
            search=self.request.query_params.get("search"),
        )

    def perform_create(self, serializer):
        serializer.instance = create_menu_item(**serializer.validated_data)
