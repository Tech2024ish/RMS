"""
Email notifications, sent after the change is committed.

Each person chooses what they receive (Settings → Notifications, stored in
``User.preferences``); these functions respect that choice. Delivery uses the
configured email backend: in development the messages are printed to the log.
"""

import logging

from django.conf import settings
from infrastructure.notifications.email import send_notification

from domain.identity.constants import wants_notification
from domain.restaurants.models import RestaurantMembership

logger = logging.getLogger(__name__)

ORDER_STATUS_WORDS = {
    "confirmed": "was accepted",
    "preparing": "is being prepared",
    "ready": "is ready for pickup",
    "cancelled": "was cancelled",
}
BOOKING_STATUS_WORDS = {"confirmed": "is confirmed", "cancelled": "was cancelled"}


def _link(path):
    return f"{settings.FRONTEND_URL.rstrip('/')}{path}"


def send_email(subject, lines, recipients):
    recipients = sorted({r for r in recipients if r})
    if not recipients:
        return
    try:
        send_notification(subject, "\n\n".join(lines), recipients)
    except Exception:  # noqa: BLE001 - a mail outage must never undo the business change
        logger.exception("Notification email failed: %s", subject)


def _leaders(restaurant, preference):
    """The owner and managers who asked for this kind of alert."""
    people = [restaurant.owner] + [
        m.user
        for m in RestaurantMembership.objects.filter(
            restaurant=restaurant, role=RestaurantMembership.Role.MANAGER
        ).select_related("user")
    ]
    return [p.email for p in people if p.is_active and wants_notification(p, preference)]


def _when(reservation):
    return (
        f"{reservation.reservation_date:%a %d %b} at {reservation.start_time:%H:%M}, "
        f"{reservation.party_size} {'guest' if reservation.party_size == 1 else 'guests'}"
    )


def notify_new_order(*, order):
    send_email(
        f"New order #{order.pk} at {order.restaurant.name}",
        [
            f"A guest placed order #{order.pk} for {order.total} {order.restaurant.currency}.",
            f"Confirm it here: {_link(f'/app/orders/{order.pk}')}",
        ],
        _leaders(order.restaurant, "orders"),
    )


def notify_new_booking(*, reservation):
    send_email(
        f"New booking at {reservation.restaurant.name}",
        [
            f"A guest booked a table for {_when(reservation)}.",
            f"Confirm it here: {_link('/app/reservations')}",
        ],
        _leaders(reservation.restaurant, "reservations"),
    )


def notify_order_status(*, order):
    words = ORDER_STATUS_WORDS.get(order.status)
    customer = order.customer
    if not words or customer is None or not wants_notification(customer, "orders"):
        return
    send_email(
        f"Your order at {order.restaurant.name} {words}",
        [
            f"Order #{order.pk} {words}.",
            f"Follow it here: {_link(f'/eat/orders/{order.pk}')}",
        ],
        [customer.email],
    )


def notify_booking_status(*, reservation):
    words = BOOKING_STATUS_WORDS.get(reservation.status)
    customer = reservation.customer
    if not words or customer is None or not wants_notification(customer, "bookings"):
        return
    send_email(
        f"Your booking at {reservation.restaurant.name} {words}",
        [f"Your table for {_when(reservation)} {words}.", _link("/eat/reservations")],
        [customer.email],
    )


def notify_guest_cancelled_booking(*, reservation):
    send_email(
        f"Booking cancelled at {reservation.restaurant.name}",
        [f"A guest cancelled their table for {_when(reservation)}."],
        _leaders(reservation.restaurant, "reservations"),
    )


def notify_low_stock(*, item, balance):
    send_email(
        f"Low stock: {item.name} at {item.restaurant.name}",
        [
            f"{item.name} is down to {balance} {item.unit} (reorder level {item.reorder_level}).",
            _link(f"/app/inventory/{item.pk}"),
        ],
        _leaders(item.restaurant, "stock"),
    )
