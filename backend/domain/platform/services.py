"""
Platform settings and security-event detection.

Detectors are called from the places where the risky thing happens (sign-in,
token refresh, role changes, exports). Each one records at most one open event
per subject and time window, so a burst does not flood the administrators.
"""

import hashlib
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from domain.audit.models import AuditEvent
from domain.audit.services import record_audit_event

from .models import FailedLogin, KnownDevice, PlatformSettings, SecurityEvent

FAILED_LOGIN_WINDOW = timedelta(minutes=15)
FAILED_LOGIN_THRESHOLD = 5


def client_ip(request):
    return request.META.get("REMOTE_ADDR") or None


def _recent_event(*, kind, since, **filters):
    return SecurityEvent.objects.filter(kind=kind, created_at__gte=since, **filters).exists()


def record_failed_login(*, email, ip_address):
    email = (email or "").strip().lower()[:254]
    if not email:
        return None
    FailedLogin.objects.create(email=email, ip_address=ip_address)
    since = timezone.now() - FAILED_LOGIN_WINDOW
    failures = FailedLogin.objects.filter(email=email, created_at__gte=since).count()
    if failures < FAILED_LOGIN_THRESHOLD or _recent_event(
        kind=SecurityEvent.Kind.FAILED_LOGIN_BURST, since=since, email=email
    ):
        return None
    from domain.identity.models import User

    return SecurityEvent.objects.create(
        kind=SecurityEvent.Kind.FAILED_LOGIN_BURST,
        severity=SecurityEvent.Severity.HIGH
        if failures >= FAILED_LOGIN_THRESHOLD * 2
        else SecurityEvent.Severity.MEDIUM,
        summary=f"{failures} failed sign-ins for {email} in 15 minutes",
        user=User.objects.filter(email=email).first(),
        email=email,
        ip_address=ip_address,
        metadata={"failures": failures},
    )


def check_admin_device(*, user, ip_address, user_agent):
    """Flags the first sign-in of a platform administrator from an unseen browser."""
    if not user.is_staff:
        return None
    fingerprint = hashlib.sha256(f"{ip_address}|{user_agent}".encode()).hexdigest()
    seen_before = KnownDevice.objects.filter(user=user).exists()
    _, created = KnownDevice.objects.get_or_create(user=user, fingerprint=fingerprint)
    if not created or not seen_before:
        return None
    return SecurityEvent.objects.create(
        kind=SecurityEvent.Kind.NEW_ADMIN_DEVICE,
        severity=SecurityEvent.Severity.LOW,
        summary=f"Administrator {user.email} signed in from a new browser",
        user=user,
        email=user.email,
        ip_address=ip_address,
        metadata={"user_agent": (user_agent or "")[:200]},
    )


def record_role_escalation(*, actor, user, role, restaurant=None, platform_admin=False):
    where = "platform administrator" if platform_admin else f"{role} at {restaurant.name}"
    return SecurityEvent.objects.create(
        kind=SecurityEvent.Kind.ROLE_ESCALATION,
        severity=SecurityEvent.Severity.HIGH if platform_admin else SecurityEvent.Severity.MEDIUM,
        summary=f"{user.email} became {where} (by {actor.email})",
        user=user,
        email=user.email,
        metadata={
            "actor_id": actor.pk,
            "role": role,
            "restaurant_id": restaurant.pk if restaurant else None,
        },
    )


def record_token_reuse(*, user_id, ip_address):
    from domain.identity.models import User

    user = User.objects.filter(pk=user_id).first()
    since = timezone.now() - timedelta(minutes=5)
    if _recent_event(kind=SecurityEvent.Kind.TOKEN_REUSE, since=since, user=user):
        return None
    return SecurityEvent.objects.create(
        kind=SecurityEvent.Kind.TOKEN_REUSE,
        severity=SecurityEvent.Severity.HIGH,
        summary=f"A revoked sign-in token was presented for {user.email if user else 'a user'}",
        user=user,
        email=user.email if user else "",
        ip_address=ip_address,
    )


def record_export(*, user, restaurant, report):
    """Audit one CSV export and flag accounts that export unusually often in a day."""
    record_audit_event(
        actor=user,
        restaurant=restaurant,
        action=AuditEvent.Action.REPORT_EXPORTED,
        resource_type=AuditEvent.ResourceType.REPORT,
        resource_id=report,
    )
    today = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
    exports = AuditEvent.objects.filter(
        actor=user, action=AuditEvent.Action.REPORT_EXPORTED, created_at__gte=today
    ).count()
    threshold = PlatformSettings.load().export_alert_threshold
    if exports <= threshold or _recent_event(
        kind=SecurityEvent.Kind.EXPORT_VOLUME, since=today, user=user
    ):
        return None
    return SecurityEvent.objects.create(
        kind=SecurityEvent.Kind.EXPORT_VOLUME,
        severity=SecurityEvent.Severity.MEDIUM,
        summary=f"{user.email} exported {exports} reports today (limit {threshold})",
        user=user,
        email=user.email,
        metadata={"exports": exports, "threshold": threshold},
    )


@transaction.atomic
def resolve_security_event(*, event, actor, resolved, note=""):
    event.resolved = resolved
    event.resolved_by = actor if resolved else None
    event.resolved_at = timezone.now() if resolved else None
    event.resolution_note = note if resolved else ""
    event.save(update_fields=["resolved", "resolved_by", "resolved_at", "resolution_note"])
    record_audit_event(
        actor=actor,
        action=AuditEvent.Action.SECURITY_EVENT_RESOLVED
        if resolved
        else AuditEvent.Action.SECURITY_EVENT_REOPENED,
        resource_type=AuditEvent.ResourceType.SECURITY_EVENT,
        resource_id=event.pk,
        metadata={"note": note} if note else None,
    )
    return event


@transaction.atomic
def update_platform_settings(*, actor, **changes):
    current = PlatformSettings.load()
    changed = {}
    for field, value in changes.items():
        if getattr(current, field) != value:
            changed[field] = value
            setattr(current, field, value)
    if changed:
        current.save()
        record_audit_event(
            actor=actor,
            action=AuditEvent.Action.PLATFORM_SETTINGS_UPDATED,
            resource_type=AuditEvent.ResourceType.PLATFORM_SETTINGS,
            resource_id=1,
            metadata={"changed": sorted(changed)},
        )
    return current
