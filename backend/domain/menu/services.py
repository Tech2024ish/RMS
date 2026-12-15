from .models import MenuCategory, MenuItem


def create_category(**data):
    return MenuCategory.objects.create(**data)


def create_menu_item(*, ingredients=(), **data):
    item = MenuItem.objects.create(**data)
    if ingredients:
        item.ingredients.set(ingredients)
    return item
