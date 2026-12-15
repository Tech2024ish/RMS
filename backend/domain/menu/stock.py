"""Dishes linked to the stock items they are made from (``MenuItem.ingredients``).

A dish is in stock while the owner offers it and every *active* linked stock item has more
than zero on hand. A dish without its own photo shows the photo of its first linked stock
item that has one (by name).

Lists should load ingredients with ``prefetch_ingredients()`` so each dish costs no extra
query; without it, each check reads that dish's ingredients once.
"""

from django.db.models import Prefetch, Sum
from django.db.models.functions import Coalesce

from domain.inventory.models import InventoryItem
from domain.inventory.selectors import BALANCE_FIELD, ZERO_QUANTITY


def ingredients_with_balance():
    return InventoryItem.objects.annotate(
        balance=Coalesce(
            Sum("movements__quantity_delta"), ZERO_QUANTITY, output_field=BALANCE_FIELD
        )
    ).order_by("name", "pk")


def prefetch_ingredients(path="ingredients"):
    """For ``prefetch_related``: ``path`` ends at a dish's ``ingredients``."""
    return Prefetch(path, queryset=ingredients_with_balance())


def ingredients_of(item):
    cache = getattr(item, "_prefetched_objects_cache", {})
    if "ingredients" in cache:
        return list(cache["ingredients"])
    if item.pk is None:
        return []
    return list(ingredients_with_balance().filter(dishes=item))


def missing_ingredients(item):
    """Active linked stock items with nothing on hand."""
    return [i for i in ingredients_of(item) if i.is_active and i.balance <= 0]


def in_stock(item) -> bool:
    return bool(item.is_available) and not missing_ingredients(item)


def ingredient_with_photo(item):
    return next((i for i in ingredients_of(item) if i.is_active and i.photo_updated_at), None)
