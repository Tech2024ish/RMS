"""Stock item photos (see common/images.py for how photos are checked)."""

from common.images import CONTENT_TYPE, prepare_photo
from django.db import transaction
from django.utils import timezone

from domain.audit.models import AuditEvent
from domain.audit.services import record_audit_event

from .models import InventoryItem, InventoryItemPhoto

MAX_SIDE = 1200


def photo_url_for(item: InventoryItem) -> str:
    """Where the item photo is served to the team, or "" without one."""
    if not item.photo_updated_at:
        return ""
    version = int(item.photo_updated_at.timestamp())
    return f"/api/v1/restaurants/{item.restaurant_id}/inventory/items/{item.pk}/photo/?v={version}"


def _audit(item, actor, had_photo, has_photo):
    record_audit_event(
        actor=actor,
        restaurant=item.restaurant,
        action=AuditEvent.Action.INVENTORY_ITEM_UPDATED,
        resource_type=AuditEvent.ResourceType.INVENTORY_ITEM,
        resource_id=item.pk,
        metadata={"changes": {"photo": {"from": had_photo, "to": has_photo}}},
    )


@transaction.atomic
def set_inventory_photo(*, item: InventoryItem, upload, actor) -> InventoryItem:
    data, width, height = prepare_photo(upload, max_side=MAX_SIDE)
    had_photo = bool(item.photo_updated_at)
    InventoryItemPhoto.objects.update_or_create(
        item=item,
        defaults={"data": data, "content_type": CONTENT_TYPE, "width": width, "height": height},
    )
    item.photo_updated_at = timezone.now()
    item.save(update_fields=["photo_updated_at", "updated_at"])
    _audit(item, actor, had_photo, True)
    return item


@transaction.atomic
def remove_inventory_photo(*, item: InventoryItem, actor) -> InventoryItem:
    deleted, _ = InventoryItemPhoto.objects.filter(item=item).delete()
    if item.photo_updated_at:
        item.photo_updated_at = None
        item.save(update_fields=["photo_updated_at", "updated_at"])
    if deleted:
        _audit(item, actor, True, False)
    return item
