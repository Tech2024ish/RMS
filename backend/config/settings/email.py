"""
Outgoing email, configured from the environment.

When EMAIL_HOST is set, RMS sends real email over SMTP (any provider: Gmail
with an app password, Brevo, SendGrid, Mailgun, Amazon SES, Resend, ...).
With BREVO_API_KEY it sends over Brevo's HTTPS API instead, for hosts that block
SMTP. Without either, development prints messages to the server log instead, so nothing
is sent by accident.
"""

from collections.abc import Mapping
from email.utils import parseaddr

from django.core.exceptions import ImproperlyConfigured, ValidationError
from django.core.validators import validate_email

from .production_validation import read_environment_boolean, read_environment_integer

SMTP_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
BREVO_BACKEND = "infrastructure.notifications.brevo.EmailBackend"
CONSOLE_BACKEND = "django.core.mail.backends.console.EmailBackend"


def email_settings(environment: Mapping[str, str], *, fallback_backend: str) -> dict:
    """Django email settings for this environment (see .env.example)."""
    host = environment.get("EMAIL_HOST", "").strip()
    from_email = environment.get("DEFAULT_FROM_EMAIL", "").strip() or "RMS <no-reply@localhost>"
    brevo_api_key = environment.get("BREVO_API_KEY", "").strip()
    if brevo_api_key:
        if host:
            raise ImproperlyConfigured("Set only one of BREVO_API_KEY and EMAIL_HOST.")
        if not environment.get("DEFAULT_FROM_EMAIL", "").strip():
            raise ImproperlyConfigured(
                "Set DEFAULT_FROM_EMAIL to a sender verified in Brevo when BREVO_API_KEY is set."
            )
        _check_sender(from_email)
        return {
            "EMAIL_BACKEND": BREVO_BACKEND,
            "BREVO_API_KEY": brevo_api_key,
            "EMAIL_TIMEOUT": read_environment_integer(environment, "EMAIL_TIMEOUT", 10, minimum=1),
            "DEFAULT_FROM_EMAIL": from_email,
            "SERVER_EMAIL": from_email,
        }
    if not host:
        return {
            "EMAIL_BACKEND": fallback_backend,
            "DEFAULT_FROM_EMAIL": from_email,
            "SERVER_EMAIL": from_email,
        }

    use_ssl = read_environment_boolean(environment, "EMAIL_USE_SSL", False)
    use_tls = read_environment_boolean(environment, "EMAIL_USE_TLS", not use_ssl)
    if use_ssl and use_tls:
        raise ImproperlyConfigured("Set only one of EMAIL_USE_TLS and EMAIL_USE_SSL to true.")
    user = environment.get("EMAIL_HOST_USER", "").strip()
    password = environment.get("EMAIL_HOST_PASSWORD", "")
    if bool(user) != bool(password):
        raise ImproperlyConfigured("Set both EMAIL_HOST_USER and EMAIL_HOST_PASSWORD, or neither.")
    if "DEFAULT_FROM_EMAIL" not in environment or not environment["DEFAULT_FROM_EMAIL"].strip():
        raise ImproperlyConfigured(
            "Set DEFAULT_FROM_EMAIL (for example: RMS <no-reply@your-domain>) when EMAIL_HOST is set."
        )
    _check_sender(from_email)
    return {
        "EMAIL_BACKEND": SMTP_BACKEND,
        "EMAIL_HOST": host,
        "EMAIL_PORT": read_environment_integer(
            environment, "EMAIL_PORT", 465 if use_ssl else 587, minimum=1
        ),
        "EMAIL_HOST_USER": user,
        "EMAIL_HOST_PASSWORD": password,
        "EMAIL_USE_TLS": use_tls,
        "EMAIL_USE_SSL": use_ssl,
        "EMAIL_TIMEOUT": read_environment_integer(environment, "EMAIL_TIMEOUT", 10, minimum=1),
        "DEFAULT_FROM_EMAIL": from_email,
        "SERVER_EMAIL": from_email,
    }


def _check_sender(value: str) -> None:
    """Refuse a sender mail servers would reject, such as "RMS no-reply@site" without <>."""
    _, address = parseaddr(value)
    try:
        validate_email(address)
    except ValidationError:
        raise ImproperlyConfigured(
            f"DEFAULT_FROM_EMAIL {value!r} is not a valid sender. Use an address, or a name "
            "and an address in angle brackets: RMS <no-reply@your-domain>."
        ) from None
