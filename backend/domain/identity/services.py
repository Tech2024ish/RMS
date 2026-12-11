from urllib.parse import urlencode

from django.conf import settings
from django.contrib.auth.models import update_last_login
from django.contrib.auth.tokens import PasswordResetTokenGenerator, default_token_generator
from django.db import IntegrityError, transaction
from django.utils import timezone
from infrastructure.authentication import totp
from infrastructure.authentication.tokens import revoke_user_refresh_tokens, token_pair_for_user
from rest_framework_simplejwt.tokens import RefreshToken

from domain.audit.models import AuditEvent
from domain.audit.services import record_audit_event

from . import email_codes
from .constants import preferences_for
from .exceptions import (
    AlreadyVerifiedError,
    GoogleSignInRefused,
    InvalidCredentialsError,
    InvalidOneTimeCodeError,
    InvalidResetTokenError,
    InvalidVerificationTokenError,
    OneTimeCodeRequired,
    TwoFactorStateError,
)
from .models import User


@transaction.atomic
def register_user(*, email, password, first_name="", last_name=""):
    user = User.objects.create_user(
        email=email, password=password, first_name=first_name, last_name=last_name
    )
    send_verification_email(user=user)
    return user


def _active_user(email):
    """The live account for an address, or None (deleted and deactivated accounts excluded)."""
    return User.objects.filter(
        email=User.objects.normalize_email(str(email or "")).lower(),
        is_active=True,
        deleted_at__isnull=True,
    ).first()


def email_verification_required(user) -> bool:
    """New accounts must confirm their email before signing in (EMAIL_VERIFICATION_REQUIRED).

    Platform administrators are issued internally and are exempt.
    """
    return (
        getattr(settings, "EMAIL_VERIFICATION_REQUIRED", True)
        and user.email_verified_at is None
        and not user.is_staff
    )


@transaction.atomic
def logout(*, refresh_token, actor):
    RefreshToken(refresh_token).blacklist()
    record_audit_event(
        actor=actor,
        action=AuditEvent.Action.LOGOUT,
        resource_type=AuditEvent.ResourceType.USER,
        resource_id=actor.pk,
    )


@transaction.atomic
def change_password(*, user, current_password, new_password):
    if not user.check_password(current_password):
        raise InvalidCredentialsError("Current password is incorrect.")
    user.set_password(new_password)
    user.save(update_fields=["password", "updated_at"])
    revoke_user_refresh_tokens(user)
    record_audit_event(
        actor=user,
        action=AuditEvent.Action.PASSWORD_CHANGED,
        resource_type=AuditEvent.ResourceType.USER,
        resource_id=user.pk,
    )


def request_password_reset(*, email):
    """Emails a 6-digit reset code. Silent for unknown addresses, so it reveals nothing."""
    user = _active_user(email)
    if user is not None:
        email_codes.issue(user=user, purpose=email_codes.Purpose.RESET_PASSWORD)


def reset_password_with_code(*, email, code, new_password):
    user = _active_user(email)
    if user is None:
        # Same answer as a wrong code, so the form does not reveal which emails exist.
        raise InvalidResetTokenError("That code is not right. Check the email and try again.")
    email_codes.consume(user=user, purpose=email_codes.Purpose.RESET_PASSWORD, code=code)
    _set_new_password(user=user, new_password=new_password)


@transaction.atomic
def confirm_password_reset(*, user, token, new_password):
    """Older emailed reset links (uid + token) keep working until they expire."""
    if not default_token_generator.check_token(user, token):
        raise InvalidResetTokenError("Invalid or expired password reset link.")
    _set_new_password(user=user, new_password=new_password)


@transaction.atomic
def _set_new_password(*, user, new_password):
    user.set_password(new_password)
    fields = ["password", "updated_at"]
    if user.email_verified_at is None:
        # Receiving the reset email proves the person controls the address.
        user.email_verified_at = timezone.now()
        fields.append("email_verified_at")
    user.save(update_fields=fields)
    revoke_user_refresh_tokens(user)
    record_audit_event(
        actor=user,
        action=AuditEvent.Action.PASSWORD_RESET,
        resource_type=AuditEvent.ResourceType.USER,
        resource_id=user.pk,
    )


def _frontend_link(path, **params):
    return f"{settings.FRONTEND_URL.rstrip('/')}{path}?{urlencode(params)}"


# -- profile -------------------------------------------------------------------


@transaction.atomic
def update_profile(
    *, user, first_name=None, last_name=None, phone=None, email=None, current_password=None
):
    """Names and phone change freely; a new email needs the password and is verified again."""
    changed = []
    if phone is not None and phone != user.phone:
        user.phone = phone
        changed.append("phone")
    if first_name is not None and first_name != user.first_name:
        user.first_name = first_name
        changed.append("first_name")
    if last_name is not None and last_name != user.last_name:
        user.last_name = last_name
        changed.append("last_name")
    if email is not None and email != user.email:
        if not current_password or not user.check_password(current_password):
            raise InvalidCredentialsError("Enter your current password to change your email.")
        user.email = email
        user.email_verified_at = None
        changed += ["email", "email_verified_at"]
    if not changed:
        return user
    user.save(update_fields=[*changed, "updated_at"])
    record_audit_event(
        actor=user,
        action=AuditEvent.Action.PROFILE_UPDATED,
        resource_type=AuditEvent.ResourceType.USER,
        resource_id=user.pk,
        metadata={"fields": sorted(f for f in changed if f != "email_verified_at")},
    )
    if "email" in changed:
        transaction.on_commit(lambda: send_verification_email(user=user), robust=True)
    return user


@transaction.atomic
def revoke_other_sessions(*, user):
    """Signs out every browser and device, then returns fresh tokens for this one."""
    revoke_user_refresh_tokens(user)
    record_audit_event(
        actor=user,
        action=AuditEvent.Action.SESSIONS_REVOKED,
        resource_type=AuditEvent.ResourceType.USER,
        resource_id=user.pk,
    )
    return token_pair_for_user(user)


# -- email verification ----------------------------------------------------------


class EmailVerificationTokenGenerator(PasswordResetTokenGenerator):
    key_salt = "domain.identity.EmailVerificationTokenGenerator"

    def _make_hash_value(self, user, timestamp):
        # Changing the email or verifying it invalidates earlier links.
        return f"{user.pk}{user.email}{user.email_verified_at}{timestamp}"


email_verification_token = EmailVerificationTokenGenerator()


def send_verification_email(*, user):
    """Emails a 6-digit code to confirm the account's address (no-op once confirmed)."""
    if user.email_verified_at:
        return False
    return email_codes.issue(user=user, purpose=email_codes.Purpose.VERIFY_EMAIL)


def request_email_verification(*, user):
    if user.email_verified_at:
        raise AlreadyVerifiedError("Your email address is already confirmed.")
    send_verification_email(user=user)


def resend_verification_code(*, email):
    """Signed-out resend from the code screen. Silent for unknown or confirmed addresses."""
    user = _active_user(email)
    if user is not None:
        send_verification_email(user=user)


def verify_email_with_code(*, email, code):
    """Confirms the address with the emailed code and signs the person in.

    Returns (user, tokens). The code proves control of the inbox, which is all a
    password reset needs too, so signing in here adds no new risk.
    """
    user = _active_user(email)
    if user is None:
        raise InvalidVerificationTokenError(
            "That code is not right. Check the email and try again."
        )
    email_codes.consume(user=user, purpose=email_codes.Purpose.VERIFY_EMAIL, code=code)
    _mark_verified(user)
    if user.two_factor_enabled:
        # Accounts with two-step verification still sign in with password and code.
        return user, None
    update_last_login(None, user)
    return user, token_pair_for_user(user)


@transaction.atomic
def _mark_verified(user):
    if user.email_verified_at:
        return
    user.email_verified_at = timezone.now()
    user.save(update_fields=["email_verified_at", "updated_at"])
    record_audit_event(
        actor=user,
        action=AuditEvent.Action.EMAIL_VERIFIED,
        resource_type=AuditEvent.ResourceType.USER,
        resource_id=user.pk,
    )


def confirm_email_verification(*, user, token):
    """Older emailed confirmation links (uid + token) keep working until they expire."""
    if user.email_verified_at:
        return user
    if not email_verification_token.check_token(user, token):
        raise InvalidVerificationTokenError("This confirmation link is invalid or has expired.")
    _mark_verified(user)
    return user


# -- continue with Google ---------------------------------------------------------------


def _google_account(identity):
    """The RMS account for a verified Google identity: linked, matched by email, or new.

    Returns (user, created). Matching by email is safe only because Google has verified
    that the person controls that address.
    """
    user = User.objects.filter(google_subject=identity.subject).first()
    if user is not None:
        return user, False
    if not identity.email_verified:
        raise GoogleSignInRefused("Verify your email address with Google first, then try again.")
    user = User.objects.filter(email=identity.email).first()
    if user is not None:
        if user.google_subject:
            # The address belongs to an account already linked to another Google account.
            raise GoogleSignInRefused("This email is linked to a different Google account.")
        user.google_subject = identity.subject
        fields = ["google_subject", "updated_at"]
        if user.email_verified_at is None:
            user.email_verified_at = timezone.now()
            fields.append("email_verified_at")
        user.save(update_fields=fields)
        return user, False
    try:
        with transaction.atomic():
            # No password: the person signs in with Google, or sets one via "Forgot password".
            user = User.objects.create_user(
                email=identity.email,
                password=None,
                first_name=identity.first_name,
                last_name=identity.last_name,
                google_subject=identity.subject,
                email_verified_at=timezone.now(),
            )
    except IntegrityError:
        # The same person signed in twice at once and the other request created the account.
        return User.objects.get(google_subject=identity.subject), False
    return user, True


@transaction.atomic
def sign_in_with_google(*, identity, otp=""):
    """Signs a person in from a verified Google identity; returns (user, created, tokens)."""
    user, created = _google_account(identity)
    if not user.is_active:
        raise GoogleSignInRefused("This account has been deactivated.")
    if user.is_staff:
        # Platform administrators sign in with their password (and authenticator code).
        raise GoogleSignInRefused("Administrator accounts cannot use Google sign-in.")
    if user.two_factor_enabled:
        if not otp:
            raise OneTimeCodeRequired("Enter the 6-digit code from your authenticator app.")
        verify_one_time_code(user=user, code=otp)
    update_last_login(None, user)
    record_audit_event(
        actor=user,
        action=AuditEvent.Action.LOGIN,
        resource_type=AuditEvent.ResourceType.USER,
        resource_id=user.pk,
        metadata={"method": "google", "new_account": created},
    )
    return user, created, token_pair_for_user(user)


# -- two-step verification ------------------------------------------------------------


def verify_one_time_code(*, user, code):
    """Accepts a current authenticator code once; raises InvalidOneTimeCodeError otherwise."""
    step = totp.matching_step(user.totp_secret, code)
    if step is None or step <= user.totp_last_step:
        raise InvalidOneTimeCodeError("That code is not valid. Enter the current 6-digit code.")
    user.totp_last_step = step
    user.save(update_fields=["totp_last_step"])


@transaction.atomic
def start_two_factor_setup(*, user):
    if user.two_factor_enabled:
        raise TwoFactorStateError("Two-step verification is already on.")
    user.totp_secret = totp.new_secret()
    user.totp_last_step = 0
    user.save(update_fields=["totp_secret", "totp_last_step", "updated_at"])
    return {
        "secret": user.totp_secret,
        "otpauth_url": totp.provisioning_uri(secret=user.totp_secret, account=user.email),
    }


@transaction.atomic
def enable_two_factor(*, user, code):
    if user.two_factor_enabled:
        raise TwoFactorStateError("Two-step verification is already on.")
    if not user.totp_secret:
        raise TwoFactorStateError("Start the setup first to get a key for your authenticator app.")
    verify_one_time_code(user=user, code=code)
    user.two_factor_enabled = True
    user.save(update_fields=["two_factor_enabled", "updated_at"])
    record_audit_event(
        actor=user,
        action=AuditEvent.Action.TWO_FACTOR_ENABLED,
        resource_type=AuditEvent.ResourceType.USER,
        resource_id=user.pk,
    )


@transaction.atomic
def disable_two_factor(*, user, password, code):
    if not user.two_factor_enabled:
        raise TwoFactorStateError("Two-step verification is already off.")
    if not user.check_password(password):
        raise InvalidCredentialsError("Current password is incorrect.")
    verify_one_time_code(user=user, code=code)
    user.two_factor_enabled = False
    user.totp_secret = ""
    user.save(update_fields=["two_factor_enabled", "totp_secret", "updated_at"])
    record_audit_event(
        actor=user,
        action=AuditEvent.Action.TWO_FACTOR_DISABLED,
        resource_type=AuditEvent.ResourceType.USER,
        resource_id=user.pk,
    )


@transaction.atomic
def update_preferences(*, user, language=None, cuisines=None, notifications=None):
    current = preferences_for(user)
    if language is not None:
        current["language"] = language
    if cuisines is not None:
        current["cuisines"] = sorted({c.strip() for c in cuisines if c.strip()})
    if notifications is not None:
        current["notifications"].update(notifications)
    user.preferences = current
    user.save(update_fields=["preferences", "updated_at"])
    return current
