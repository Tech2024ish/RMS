DOMAIN_NAME = "identity"

# Interface languages the frontend ships (see frontend/src/i18n). English is the default.
LANGUAGES = ("en", "fr", "rw")
DEFAULT_LANGUAGE = "en"

# Notification switches every account has; screens show the ones that apply to them.
NOTIFICATION_KEYS = ("orders", "bookings", "offers", "reservations", "stock", "digest")
NOTIFICATION_DEFAULTS = {
    "orders": True,
    "bookings": True,
    "offers": False,
    "reservations": True,
    "stock": True,
    "digest": False,
}


def preferences_for(user):
    """The stored preferences merged over the defaults."""
    stored = user.preferences or {}
    language = stored.get("language")
    return {
        # None until the person picks one, so a new account follows its browser.
        "language": language if language in LANGUAGES else None,
        "cuisines": list(stored.get("cuisines", [])),
        "notifications": {**NOTIFICATION_DEFAULTS, **stored.get("notifications", {})},
    }


def wants_notification(user, key):
    return bool(preferences_for(user)["notifications"].get(key, False))
