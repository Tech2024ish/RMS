"""Uploaded restaurant cover photos (see common/images.py for how photos are checked)."""

import re

from common.images import CONTENT_TYPE, prepare_photo
from django.db import transaction
from django.utils import timezone

from domain.audit.models import AuditEvent
from domain.audit.services import record_audit_event

from .models import Restaurant, RestaurantCover

MAX_SIDE = 1600

_COVER_PATH = re.compile(r"/api/v1/public/restaurants/(\d+)/cover/")


def cover_path(restaurant: Restaurant) -> str:
    """Where the uploaded cover is served; ``v`` changes with every upload so caches refresh."""
    version = int(restaurant.cover_updated_at.timestamp())
    return f"/api/v1/public/restaurants/{restaurant.pk}/cover/?v={version}"


def image_url_for(restaurant: Restaurant) -> str:
    """The photo guests see: the uploaded cover when there is one, else the linked image."""
    return cover_path(restaurant) if restaurant.cover_updated_at else restaurant.image_url


def is_cover_url(url: str, restaurant: Restaurant) -> bool:
    """True when ``url`` is this restaurant's uploaded-cover address (any host or version)."""
    match = _COVER_PATH.search(url or "")
    return bool(match) and int(match.group(1)) == restaurant.pk


@transaction.atomic
def set_cover(*, restaurant: Restaurant, upload, actor) -> Restaurant:
    data, width, height = prepare_photo(upload, max_side=MAX_SIDE)
    RestaurantCover.objects.update_or_create(
        restaurant=restaurant,
        defaults={"data": data, "content_type": CONTENT_TYPE, "width": width, "height": height},
    )
    restaurant.cover_updated_at = timezone.now()
    restaurant.image_url = ""
    restaurant.save(update_fields=["cover_updated_at", "image_url", "updated_at"])
    _audit(restaurant, actor, "cover_uploaded")
    return restaurant


@transaction.atomic
def remove_cover(*, restaurant: Restaurant, actor, audit: bool = True) -> Restaurant:
    """Remove the uploaded cover (and any linked photo), leaving no cover."""
    RestaurantCover.objects.filter(restaurant=restaurant).delete()
    had_photo = bool(restaurant.cover_updated_at or restaurant.image_url)
    restaurant.cover_updated_at = None
    restaurant.image_url = ""
    restaurant.save(update_fields=["cover_updated_at", "image_url", "updated_at"])
    if audit and had_photo:
        _audit(restaurant, actor, "cover_removed")
    return restaurant


def _audit(restaurant, actor, change):
    record_audit_event(
        actor=actor,
        restaurant=restaurant,
        action=AuditEvent.Action.RESTAURANT_UPDATED,
        resource_type=AuditEvent.ResourceType.RESTAURANT,
        resource_id=restaurant.pk,
        metadata={"fields": ["image"], "change": change},
    )
