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
