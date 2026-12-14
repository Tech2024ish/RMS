from django.db import transaction
from django.db.models.deletion import ProtectedError
from rest_framework.exceptions import ValidationError

from domain.audit.models import AuditEvent
from domain.audit.services import record_audit_event

from .covers import is_cover_url
from .exceptions import RegistrationsClosed, RestaurantHasProtectedHistory
from .models import (
    OpeningHours,
    Restaurant,
    RestaurantCover,
    RestaurantMembership,
    RestaurantTable,
)


def create_restaurant(*, owner, **data):
    from domain.platform.models import PlatformSettings

    platform = PlatformSettings.load()
    if not platform.allow_business_registrations and not owner.restaurants.exists():
        raise RegistrationsClosed()
    review_state = (
        Restaurant.ReviewState.PENDING_REVIEW
        if platform.require_restaurant_review
        else Restaurant.ReviewState.APPROVED
    )
    return Restaurant.objects.create(owner=owner, review_state=review_state, **data)


@transaction.atomic
def update_restaurant(*, restaurant, actor, **data):
    if data.get("is_active") and not restaurant.is_active and restaurant.deactivated_by_admin_at:
        raise ValidationError(
            {
                "is_active": [
                    "A platform administrator deactivated this restaurant. "
                    "Contact RMS support to reactivate it."
                ]
            }
        )
    if "image_url" in data and restaurant.cover_updated_at:
        if is_cover_url(data["image_url"], restaurant):
            del data["image_url"]  # the uploaded cover sent back unchanged
        else:
            # A new link (or an empty one) replaces the uploaded cover.
            RestaurantCover.objects.filter(restaurant=restaurant).delete()
            data["cover_updated_at"] = None
    changed = sorted(field for field, value in data.items() if getattr(restaurant, field) != value)
    for field in changed:
        setattr(restaurant, field, data[field])
    if changed:
        restaurant.save(update_fields=[*changed, "updated_at"])
        record_audit_event(
            actor=actor,
            restaurant=restaurant,
            action=AuditEvent.Action.RESTAURANT_UPDATED,
            resource_type=AuditEvent.ResourceType.RESTAURANT,
            resource_id=restaurant.pk,
            metadata={"fields": changed},
        )
    return restaurant


@transaction.atomic
def set_opening_hours(*, restaurant, actor, days):
    """Replaces the weekly schedule; days left out are closed."""
    OpeningHours.objects.filter(restaurant=restaurant).delete()
    OpeningHours.objects.bulk_create(
        [
            OpeningHours(restaurant=restaurant, **day)
            for day in sorted(days, key=lambda d: d["weekday"])
        ]
    )
    record_audit_event(
        actor=actor,
        restaurant=restaurant,
        action=AuditEvent.Action.OPENING_HOURS_UPDATED,
        resource_type=AuditEvent.ResourceType.RESTAURANT,
        resource_id=restaurant.pk,
        metadata={"open_days": sorted(day["weekday"] for day in days)},
    )
    return restaurant.opening_hours.all()


@transaction.atomic
def delete_restaurant(*, restaurant):
    """Hard-delete a restaurant only when no retained history references it.

    Payments, inventory movements, reservations, and audit events are protected by
    PROTECT foreign keys so that financial and accountability records survive. Django's
    deletion collector raises ProtectedError before deleting anything; that refusal is
    surfaced as HTTP 409 and the caller should deactivate the restaurant instead.
    """
    try:
        restaurant.delete()
    except ProtectedError as exc:
        raise RestaurantHasProtectedHistory() from exc


@transaction.atomic
def add_member(*, restaurant, user, role, actor):
    membership = RestaurantMembership.objects.create(restaurant=restaurant, user=user, role=role)
    record_audit_event(
        actor=actor,
        restaurant=restaurant,
        action=AuditEvent.Action.MEMBERSHIP_CREATED,
        resource_type=AuditEvent.ResourceType.MEMBERSHIP,
        resource_id=membership.pk,
        metadata={"member_user_id": user.pk, "role": role},
    )
    return membership


@transaction.atomic
def change_member_role(*, membership, role, actor):
    previous_role = membership.role
    membership.role = role
    membership.save(update_fields=["role", "updated_at"])
    if previous_role != role:
        record_audit_event(
            actor=actor,
            restaurant=membership.restaurant,
            action=AuditEvent.Action.MEMBERSHIP_ROLE_CHANGED,
            resource_type=AuditEvent.ResourceType.MEMBERSHIP,
            resource_id=membership.pk,
            metadata={
                "member_user_id": membership.user_id,
                "from_role": previous_role,
                "to_role": role,
            },
        )
        if role == RestaurantMembership.Role.MANAGER:
            from domain.platform.services import record_role_escalation

            record_role_escalation(
                actor=actor, user=membership.user, role=role, restaurant=membership.restaurant
            )
    return membership


@transaction.atomic
def remove_member(*, membership, actor):
    restaurant = membership.restaurant
    membership_id = membership.pk
    member_user_id = membership.user_id
    role = membership.role
    membership.delete()
    record_audit_event(
        actor=actor,
        restaurant=restaurant,
        action=AuditEvent.Action.MEMBERSHIP_REMOVED,
        resource_type=AuditEvent.ResourceType.MEMBERSHIP,
        resource_id=membership_id,
        metadata={"member_user_id": member_user_id, "role": role},
    )


def create_table(*, restaurant, **data):
    return RestaurantTable.objects.create(restaurant=restaurant, **data)


def update_table(*, table, **data):
    for field, value in data.items():
        setattr(table, field, value)
    table.save(update_fields=[*data.keys(), "updated_at"])
    return table


def delete_table(*, table):
    try:
        table.delete()
    except ProtectedError as exc:
        raise ValidationError("A table with reservations cannot be deleted.") from exc
