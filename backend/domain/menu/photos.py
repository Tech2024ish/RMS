"""Uploaded dish photos (see common/images.py for how photos are checked)."""

from common.images import CONTENT_TYPE, prepare_photo
from django.db import transaction
from django.utils import timezone

from .models import MenuItem, MenuItemPhoto
from .stock import ingredient_with_photo

MAX_SIDE = 1200


def photo_url_for(item: MenuItem) -> str:
    """Where the dish photo is served, or "" without one. ``v`` changes with every upload.

    A dish without its own photo borrows one from a linked stock item (menu/stock.py);
    ``v`` then names that stock item, so the URL changes when the borrowed photo does.
    """
    if item.photo_updated_at:
        version = int(item.photo_updated_at.timestamp())
        return f"/api/v1/public/menu-items/{item.pk}/photo/?v={version}"
    ingredient = ingredient_with_photo(item)
    if ingredient is None:
        return ""
    version = int(ingredient.photo_updated_at.timestamp())
    return f"/api/v1/public/menu-items/{item.pk}/photo/?v=i{ingredient.pk}-{version}"


@transaction.atomic
def set_item_photo(*, item: MenuItem, upload) -> MenuItem:
    data, width, height = prepare_photo(upload, max_side=MAX_SIDE)
    MenuItemPhoto.objects.update_or_create(
        item=item,
        defaults={"data": data, "content_type": CONTENT_TYPE, "width": width, "height": height},
    )
    item.photo_updated_at = timezone.now()
    item.save(update_fields=["photo_updated_at", "updated_at"])
    return item


@transaction.atomic
def remove_item_photo(*, item: MenuItem) -> MenuItem:
    MenuItemPhoto.objects.filter(item=item).delete()
    if item.photo_updated_at:
        item.photo_updated_at = None
        item.save(update_fields=["photo_updated_at", "updated_at"])
    return item
