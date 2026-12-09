"""
A small fingerprint of what changed at a restaurant, for screens that poll.

Clients call it every few seconds and reload the full collections only when a
fingerprint differs, so a busy dashboard costs a handful of cheap queries.
"""

from django.db.models import Count, Max

from domain.orders.models import Order
from domain.payments.models import Payment
from domain.reservations.models import Reservation
from domain.restaurants.permissions import RestaurantRolePolicy


def _stamp(queryset, field="updated_at"):
    row = queryset.aggregate(count=Count("id"), latest=Max(field))
    latest = row["latest"]
    return {"count": row["count"], "latest": latest.isoformat() if latest else None}


def activity_for_restaurant(*, restaurant, user):
    orders = Order.objects.filter(restaurant=restaurant)
    reservations = Reservation.objects.filter(restaurant=restaurant)
    leader = RestaurantRolePolicy.can_manage_orders(user=user, restaurant=restaurant)
    return {
        "restaurant_id": restaurant.pk,
        "orders": _stamp(orders),
        "reservations": _stamp(reservations),
        # Payment records are visible to owners and managers only.
        "payments": _stamp(Payment.objects.filter(restaurant=restaurant), "created_at")
        if leader
        else None,
        "pending_orders": orders.filter(status=Order.Status.PENDING).count(),
        "pending_reservations": reservations.filter(status=Reservation.Status.PENDING).count(),
    }
