"""Uploaded dish photos (see common/images.py for how photos are checked)."""

from common.images import CONTENT_TYPE, prepare_photo
from django.db import transaction
from django.utils import timezone

from .models import MenuItem, MenuItemPhoto

MAX_SIDE = 1200


def photo_url_for(item: MenuItem) -> str:
    """Where the dish photo is served, or "" without one. ``v`` changes with every upload."""
    if not item.photo_updated_at:
        return ""
    version = int(item.photo_updated_at.timestamp())
    return f"/api/v1/public/menu-items/{item.pk}/photo/?v={version}"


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
