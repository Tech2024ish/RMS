from decimal import Decimal

from django.db import transaction
from rest_framework.exceptions import ValidationError

from domain.inventory.models import InventoryItem, InventoryMovement
from domain.inventory.services import create_item, create_movement

from .models import MenuCategory, MenuItem, MenuItemIngredient

ONE_SERVING = Decimal("1")


def create_category(**data):
    return MenuCategory.objects.create(**data)


def set_ingredients(item, amounts):
    """Link the dish to exactly these stock items: ``amounts`` is [(InventoryItem, quantity)]."""
    wanted = {stock.pk: quantity for stock, quantity in amounts}
    item.ingredient_links.exclude(inventory_item_id__in=wanted).delete()
    for stock_id, quantity in wanted.items():
        MenuItemIngredient.objects.update_or_create(
            menu_item=item, inventory_item_id=stock_id, defaults={"quantity": quantity}
        )


def apply_ingredients(item, *, ingredients=None, ingredient_links=None):
    """Save the links sent with a dish: amounts when given, else ids (amounts kept, new ones 1)."""
    if ingredient_links is not None:
        set_ingredients(item, [(link["id"], link["quantity"]) for link in ingredient_links])
    elif ingredients is not None:
        current = dict(item.ingredient_links.values_list("inventory_item_id", "quantity"))
        set_ingredients(
            item, [(stock, current.get(stock.pk, ONE_SERVING)) for stock in ingredients]
        )


@transaction.atomic
def create_menu_item(*, ingredients=None, ingredient_links=None, **data):
    item = MenuItem.objects.create(**data)
    apply_ingredients(item, ingredients=ingredients, ingredient_links=ingredient_links)
    return item


@transaction.atomic
def track_in_stock(*, item, actor, unit, quantity=None, reorder_level=None):
    """Track a dish sold as it is bought (a bottle, a can) as a stock item of the same name.

    Creates the stock item with its opening quantity, or reuses an active one of that name,
    and links it to the dish at one per serving.
    """
    restaurant = item.category.restaurant
    stock = InventoryItem.objects.filter(restaurant=restaurant, name=item.name).first()
    if stock is None:
        stock = create_item(
            restaurant=restaurant,
            actor=actor,
            name=item.name,
            unit=unit,
            reorder_level=reorder_level,
        )
        if quantity:
            create_movement(
                restaurant=restaurant,
                item_id=stock.pk,
                recorded_by=actor,
                movement_type=InventoryMovement.Type.RECEIPT,
                quantity_delta=quantity,
                reference="Opening stock",
            )
    elif not stock.is_active:
        raise ValidationError(
            {"name": "A stock item with this name is archived. Restore it in Inventory first."}
        )
    MenuItemIngredient.objects.get_or_create(
        menu_item=item, inventory_item=stock, defaults={"quantity": ONE_SERVING}
    )
    return stock
