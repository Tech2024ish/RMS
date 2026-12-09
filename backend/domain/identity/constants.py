DOMAIN_NAME = "identity"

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
    return {
        "cuisines": list(stored.get("cuisines", [])),
        "notifications": {**NOTIFICATION_DEFAULTS, **stored.get("notifications", {})},
    }


def wants_notification(user, key):
    return bool(preferences_for(user)["notifications"].get(key, False))
