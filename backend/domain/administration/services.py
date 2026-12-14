from django.db import transaction
from django.utils import timezone
from infrastructure.authentication.tokens import revoke_user_refresh_tokens
from rest_framework.exceptions import ValidationError

from domain.audit.models import AuditEvent
from domain.audit.services import record_audit_event
from domain.notifications.services import send_email
from domain.platform.services import record_role_escalation


@transaction.atomic
def update_user(*, actor, user, is_active=None, is_platform_admin=None):
    """Activate/deactivate an account or change platform-admin access. Never your own."""
    if user.pk == actor.pk:
        raise ValidationError({"detail": "Ask another administrator to change your own account."})
    if is_active is not None and is_active != user.is_active:
        user.is_active = is_active
        user.save(update_fields=["is_active", "updated_at"])
        if not is_active:
            # A deactivated account is signed out everywhere at once.
            revoke_user_refresh_tokens(user)
        record_audit_event(
            actor=actor,
            action=AuditEvent.Action.USER_ACTIVATED
            if is_active
            else AuditEvent.Action.USER_DEACTIVATED,
            resource_type=AuditEvent.ResourceType.USER,
            resource_id=user.pk,
        )
    if is_platform_admin is not None and is_platform_admin != user.is_staff:
        user.is_staff = is_platform_admin
        user.save(update_fields=["is_staff", "updated_at"])
        record_audit_event(
            actor=actor,
            action=AuditEvent.Action.ADMIN_GRANTED
            if is_platform_admin
            else AuditEvent.Action.ADMIN_REVOKED,
            resource_type=AuditEvent.ResourceType.USER,
            resource_id=user.pk,
        )
        if is_platform_admin:
            record_role_escalation(actor=actor, user=user, role="admin", platform_admin=True)
    return user


@transaction.atomic
def delete_user(*, actor, user):
    """Permanently deletes an account: personal data is erased and sign-in is impossible.

    The row is kept, anonymised, because orders, payments, stock movements and the audit
    log refer to it and must stay intact. The email address is freed for a new account.
    Restaurant owners must hand over or close their restaurants first.
    """
    from domain.restaurants.models import Restaurant

    if user.pk == actor.pk:
        raise ValidationError({"detail": "You cannot delete your own account."})
    owned = list(Restaurant.objects.filter(owner=user).values_list("name", flat=True))
    if owned:
        raise ValidationError(
            {
                "detail": "This person owns "
                + ", ".join(owned)
                + ". Transfer or close those restaurants before deleting the account."
            }
        )
    revoke_user_refresh_tokens(user)
    # Personal data tied to the account: memberships, favourites, reviews, known devices.
    user.restaurant_memberships.all().delete()
    user.favorite_restaurants.all().delete()
    user.reviews.all().delete()
    user.known_devices.all().delete()
    user.email = f"deleted-user-{user.pk}@deleted.invalid"
    user.first_name = ""
    user.last_name = ""
    user.phone = ""
    user.preferences = {}
    user.set_unusable_password()
    user.google_subject = None
    user.totp_secret = ""
    user.two_factor_enabled = False
    user.email_verified_at = None
    user.is_active = False
    user.is_staff = False
    user.is_superuser = False
    user.deleted_at = timezone.now()
    user.save()
    user.groups.clear()
    user.user_permissions.clear()
    # The event names only the account number, so the log keeps no deleted personal data.
    record_audit_event(
        actor=actor,
        action=AuditEvent.Action.USER_DELETED,
        resource_type=AuditEvent.ResourceType.USER,
        resource_id=user.pk,
    )


REVIEW_MESSAGES = {
    "approved": "is approved and now visible to guests on RMS",
    "suspended": "has been suspended: guests can no longer find, book or order",
    "pending_review": "is back in review",
}


@transaction.atomic
def set_review_state(*, actor, restaurant, review_state, reason=""):
    previous = restaurant.review_state
    if previous == review_state:
        return restaurant
    restaurant.review_state = review_state
    restaurant.save(update_fields=["review_state", "updated_at"])
    record_audit_event(
        actor=actor,
        restaurant=restaurant,
        action=AuditEvent.Action.RESTAURANT_REVIEW_CHANGED,
        resource_type=AuditEvent.ResourceType.RESTAURANT,
        resource_id=restaurant.pk,
        metadata={"from": previous, "to": review_state, **({"reason": reason} if reason else {})},
    )
    lines = [f"{restaurant.name} {REVIEW_MESSAGES[review_state]}."]
    if reason:
        lines.append(f"Reason: {reason}")
    owner_email = restaurant.owner.email
    transaction.on_commit(lambda: send_email(f"RMS: {restaurant.name}", lines, [owner_email]))
    return restaurant


# -- restaurants ---------------------------------------------------------------------------


@transaction.atomic
def set_restaurant_active(*, actor, restaurant, is_active, reason=""):
    """Deactivate or reactivate a restaurant. Only an admin can undo an admin deactivation.

    A deactivated restaurant is hidden from guests and takes no new orders or bookings;
    its team can still sign in and see its history.
    """
    if is_active == restaurant.is_active and (is_active or restaurant.deactivated_by_admin_at):
        return restaurant
    restaurant.is_active = is_active
    restaurant.deactivated_by_admin_at = None if is_active else timezone.now()
    restaurant.save(update_fields=["is_active", "deactivated_by_admin_at", "updated_at"])
    record_audit_event(
        actor=actor,
        restaurant=restaurant,
        action=AuditEvent.Action.RESTAURANT_REACTIVATED
        if is_active
        else AuditEvent.Action.RESTAURANT_DEACTIVATED,
        resource_type=AuditEvent.ResourceType.RESTAURANT,
        resource_id=restaurant.pk,
        metadata={"reason": reason} if reason else {},
    )
    lines = [
        f"{restaurant.name} "
        + (
            "has been reactivated by RMS. Guests can find, book and order again."
            if is_active
            else "has been deactivated by RMS. Guests can no longer find, book or order."
        )
    ]
    if reason:
        lines.append(f"Reason: {reason}")
    owner_email = restaurant.owner.email
    transaction.on_commit(lambda: send_email(f"RMS: {restaurant.name}", lines, [owner_email]))
    return restaurant


OPEN_ORDER_STATUSES = ("pending", "confirmed", "preparing", "ready", "served")


@transaction.atomic
def delete_restaurant(*, actor, restaurant, reason=""):
    """Permanently removes a restaurant from the platform.

    Its team loses access, and its menu, tables (unless booked before), reviews,
    favourites, cover and opening hours are erased. Upcoming bookings are cancelled
    and the guests told. The row stays, anonymised and hidden everywhere, because
    orders, payments, stock movements and the audit log refer to it.
    Refused while orders are still open: those must be finished or cancelled first.
    """
    from domain.customers.models import FavoriteRestaurant
    from domain.orders.models import Order
    from domain.reservations.models import Reservation
    from domain.restaurants.models import RestaurantCover

    open_orders = Order.objects.filter(restaurant=restaurant, status__in=OPEN_ORDER_STATUSES)
    if open_orders.exists():
        raise ValidationError(
            {
                "detail": f"{restaurant.name} has {open_orders.count()} open order(s). "
                "Deactivate it so no new orders arrive, and delete it once those orders "
                "are finished or cancelled."
            }
        )
    name = restaurant.name
    upcoming = list(
        Reservation.objects.filter(
            restaurant=restaurant,
            status__in=[Reservation.Status.PENDING, Reservation.Status.CONFIRMED],
            reservation_date__gte=timezone.localdate(),
        ).select_related("customer")
    )
    for booking in upcoming:
        booking.status = Reservation.Status.CANCELLED
        booking.save(update_fields=["status", "updated_at"])
    guests = sorted({b.customer.email for b in upcoming if b.customer and b.customer.email})

    restaurant.memberships.all().delete()
    restaurant.menu_categories.all().delete()  # items and photos go with them
    restaurant.reviews.all().delete()
    restaurant.opening_hours.all().delete()
    restaurant.tables.filter(reservations__isnull=True).delete()
    FavoriteRestaurant.objects.filter(restaurant=restaurant).delete()
    RestaurantCover.objects.filter(restaurant=restaurant).delete()

    restaurant.name = f"Deleted restaurant #{restaurant.pk}"
    for field in ("description", "address", "phone", "cuisine", "neighborhood", "image_url"):
        setattr(restaurant, field, "")
    restaurant.tags = []
    restaurant.cover_updated_at = None
    restaurant.is_active = False
    restaurant.accepts_reservations = False
    restaurant.accepts_online_orders = False
    restaurant.deactivated_by_admin_at = restaurant.deactivated_by_admin_at or timezone.now()
    restaurant.deleted_at = timezone.now()
    restaurant.save()
    record_audit_event(
        actor=actor,
        restaurant=restaurant,
        action=AuditEvent.Action.RESTAURANT_DELETED,
        resource_type=AuditEvent.ResourceType.RESTAURANT,
        resource_id=restaurant.pk,
        metadata={
            "cancelled_reservations": len(upcoming),
            **({"reason": reason} if reason else {}),
        },
    )
    owner_email = restaurant.owner.email
    transaction.on_commit(
        lambda: send_email(
            f"RMS: {name}",
            [f"{name} has been removed from RMS by an administrator."],
            [owner_email],
        )
    )
    lines = [
        f"{name} is no longer on RMS, so your upcoming booking there is cancelled.",
        "We are sorry for the trouble.",
    ]
    for guest in guests:
        # One email per guest, so nobody sees the other guests' addresses.
        transaction.on_commit(
            lambda guest=guest: send_email(f"Your booking at {name} is cancelled", lines, [guest])
        )


# -- staff access --------------------------------------------------------------------------


def remove_membership(*, actor, membership):
    """Takes a person's access to one restaurant away. Owners are not memberships."""
    from domain.restaurants.services import remove_member

    if membership.user_id == membership.restaurant.owner_id:
        raise ValidationError(
            {"detail": "This person owns the restaurant. Ownership cannot be removed here."}
        )
    remove_member(membership=membership, actor=actor)


# -- reviews -------------------------------------------------------------------------------


@transaction.atomic
def set_review_hidden(*, actor, review, hidden):
    if hidden == (review.hidden_at is not None):
        return review
    review.hidden_at = timezone.now() if hidden else None
    review.save(update_fields=["hidden_at", "updated_at"])
    record_audit_event(
        actor=actor,
        restaurant=review.restaurant,
        action=AuditEvent.Action.REVIEW_HIDDEN if hidden else AuditEvent.Action.REVIEW_SHOWN,
        resource_type=AuditEvent.ResourceType.REVIEW,
        resource_id=review.pk,
    )
    return review


@transaction.atomic
def delete_review(*, actor, review):
    record_audit_event(
        actor=actor,
        restaurant=review.restaurant,
        action=AuditEvent.Action.REVIEW_REMOVED,
        resource_type=AuditEvent.ResourceType.REVIEW,
        resource_id=review.pk,
        metadata={"by": "platform_admin", "rating": review.rating},
    )
    review.delete()


# -- menus ---------------------------------------------------------------------------------


def _menu_audit(*, actor, restaurant, kind, target, change):
    record_audit_event(
        actor=actor,
        restaurant=restaurant,
        action=AuditEvent.Action.MENU_MODERATED,
        resource_type=AuditEvent.ResourceType.MENU_ITEM
        if kind == "item"
        else AuditEvent.ResourceType.MENU_CATEGORY,
        resource_id=target.pk,
        metadata={"kind": kind, "name": target.name, "change": change},
    )


@transaction.atomic
def set_menu_category_active(*, actor, category, is_active):
    if category.is_active != is_active:
        category.is_active = is_active
        category.save(update_fields=["is_active", "updated_at"])
        _menu_audit(
            actor=actor,
            restaurant=category.restaurant,
            kind="category",
            target=category,
            change="shown" if is_active else "hidden",
        )
    return category


@transaction.atomic
def set_menu_item_hidden(*, actor, item, hidden):
    """Hides a dish from guests (a separate flag from the owner's 'available' switch, so
    the owner cannot undo it) or shows it again."""
    if (item.hidden_by_admin_at is not None) != hidden:
        item.hidden_by_admin_at = timezone.now() if hidden else None
        item.save(update_fields=["hidden_by_admin_at", "updated_at"])
        _menu_audit(
            actor=actor,
            restaurant=item.category.restaurant,
            kind="item",
            target=item,
            change="hidden" if hidden else "shown",
        )
    return item


@transaction.atomic
def delete_menu_category(*, actor, category):
    """Deletes a category and its dishes. Past orders keep their item names and prices."""
    _menu_audit(
        actor=actor,
        restaurant=category.restaurant,
        kind="category",
        target=category,
        change="deleted",
    )
    category.delete()


@transaction.atomic
def delete_menu_item(*, actor, item):
    _menu_audit(
        actor=actor, restaurant=item.category.restaurant, kind="item", target=item, change="deleted"
    )
    item.delete()
