from .models import MenuCategory, MenuItem
from .stock import prefetch_ingredients


def categories_for_owner(*, owner, restaurant_id=None, active=None, search=None):
    queryset = MenuCategory.objects.select_related("restaurant").filter(restaurant__owner=owner)
    if restaurant_id:
        queryset = queryset.filter(restaurant_id=restaurant_id)
    if active is not None:
        queryset = queryset.filter(is_active=active)
    if search:
        queryset = queryset.filter(name__icontains=search)
    return queryset


def items_for_owner(*, owner, category_id=None, restaurant_id=None, available=None, search=None):
    queryset = (
        MenuItem.objects.select_related("category", "category__restaurant")
        .prefetch_related(prefetch_ingredients(), "ingredient_links")
        .filter(category__restaurant__owner=owner)
    )
    if category_id:
        queryset = queryset.filter(category_id=category_id)
    if restaurant_id:
        queryset = queryset.filter(category__restaurant_id=restaurant_id)
    if available is not None:
        queryset = queryset.filter(is_available=available)
    if search:
        queryset = queryset.filter(name__icontains=search)
    return queryset
