"""One-time 6-digit codes sent by email: confirming an address and resetting a password.

Codes are random (secrets), stored only as an HMAC keyed with SECRET_KEY, valid for
EMAIL_CODE_TTL_MINUTES, single use, and locked after EMAIL_CODE_MAX_ATTEMPTS wrong
guesses. A new code is not sent again within EMAIL_CODE_RESEND_SECONDS, which also
limits how much email one address can trigger.
"""

import hashlib
import hmac
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from infrastructure.notifications.email import send_notification

from .exceptions import InvalidEmailCodeError
from .models import EmailCode

CODE_DIGITS = 6
Purpose = EmailCode.Purpose


def _setting(name, default):
    return getattr(settings, name, default)


def ttl_minutes() -> int:
    return int(_setting("EMAIL_CODE_TTL_MINUTES", 15))


def _hash(code: str, *, user_id: int, purpose: str) -> str:
    message = f"{user_id}:{purpose}:{code}".encode()
    return hmac.new(settings.SECRET_KEY.encode(), message, hashlib.sha256).hexdigest()


EMAILS = {
    Purpose.VERIFY_EMAIL: (
        "Your RMS confirmation code: {code}",
        "Welcome to RMS.\n\nEnter this code to confirm your email address:\n\n    {code}\n\n"
        "It expires in {minutes} minutes. If you did not create an RMS account, ignore this email.",
    ),
    Purpose.RESET_PASSWORD: (
        "Your RMS password reset code: {code}",
        "We received a request to reset your RMS password.\n\nEnter this code to choose a new "
        "password:\n\n    {code}\n\nIt expires in {minutes} minutes. If you did not ask for this, "
        "ignore this email; your password stays the same.",
    ),
}


def issue(*, user, purpose) -> bool:
    """Sends a fresh code, replacing any earlier one. False if one was sent moments ago."""
    now = timezone.now()
    cooldown = timedelta(seconds=int(_setting("EMAIL_CODE_RESEND_SECONDS", 60)))
    recent = EmailCode.objects.filter(
        user=user,
        purpose=purpose,
        email=user.email,
        used_at__isnull=True,
        created_at__gt=now - cooldown,
    )
    if recent.exists():
        return False
    code = f"{secrets.randbelow(10**CODE_DIGITS):0{CODE_DIGITS}d}"
    with transaction.atomic():
        EmailCode.objects.filter(user=user, purpose=purpose, used_at__isnull=True).delete()
        EmailCode.objects.create(
            user=user,
            purpose=purpose,
            email=user.email,
            code_hash=_hash(code, user_id=user.pk, purpose=purpose),
            expires_at=now + timedelta(minutes=ttl_minutes()),
        )
    subject, body = EMAILS[purpose]
    address = user.email
    # Sent once the code is saved, so a failed save never mails a code that cannot work.
    transaction.on_commit(
        lambda: send_notification(
            subject.format(code=code), body.format(code=code, minutes=ttl_minutes()), [address]
        ),
        # A mail server problem is logged, not raised: the person can ask for a new code.
        robust=True,
    )
    return True


def consume(*, user, purpose, code) -> None:
    """Accepts the current code once; raises InvalidEmailCodeError otherwise.

    Call outside an atomic block that would roll back: a wrong guess must be counted.
    """
    code = "".join(ch for ch in str(code or "") if ch.isdigit())
    record = (
        EmailCode.objects.filter(user=user, purpose=purpose, email=user.email, used_at__isnull=True)
        .order_by("-created_at")
        .first()
    )
    if record is None or record.expires_at <= timezone.now():
        raise InvalidEmailCodeError("This code has expired. Ask for a new one.")
    if record.attempts >= int(_setting("EMAIL_CODE_MAX_ATTEMPTS", 5)):
        raise InvalidEmailCodeError("Too many wrong codes. Ask for a new one.")
    expected = _hash(code, user_id=user.pk, purpose=purpose)
    if len(code) != CODE_DIGITS or not hmac.compare_digest(expected, record.code_hash):
        EmailCode.objects.filter(pk=record.pk).update(attempts=F("attempts") + 1)
        raise InvalidEmailCodeError("That code is not right. Check the email and try again.")
    # Mark used only if still unused, so two requests with the same code cannot both pass.
    if not EmailCode.objects.filter(pk=record.pk, used_at__isnull=True).update(
        used_at=timezone.now()
    ):
        raise InvalidEmailCodeError("This code has already been used. Ask for a new one.")
