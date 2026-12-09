from datetime import date, datetime, time, timedelta

from django.utils import timezone

from domain.orders.models import Order
from domain.reservations.models import Reservation
from domain.reservations.services import BLOCKING_STATUSES
from domain.restaurants.models import Restaurant, RestaurantTable

# Bookable start times and the length of a customer booking.
SLOT_TIMES = tuple(time(hour, minute) for hour in range(11, 22) for minute in (0, 30))
BOOKING_DURATION = timedelta(hours=2)


def public_restaurants(*, search=None):
    queryset = Restaurant.objects.filter(is_active=True)
    if search:
        queryset = queryset.filter(name__icontains=search)
    return queryset


def public_restaurant(*, restaurant_id):
    return Restaurant.objects.filter(pk=restaurant_id, is_active=True).first()


def booking_end(start_time: time) -> time | None:
    """End of a booking starting at ``start_time``; None when it would cross midnight."""
    end = datetime.combine(date.min, start_time) + BOOKING_DURATION
    return end.time() if end.date() == date.min else None


def bookable_tables(*, restaurant, party_size):
    return (
        RestaurantTable.objects.filter(restaurant=restaurant, capacity__gte=party_size)
        .exclude(status=RestaurantTable.Status.INACTIVE)
        .order_by("capacity", "table_number", "pk")
    )


def availability(*, restaurant, reservation_date: date, party_size: int):
    """Which slot start times have at least one suitable free table.

    Table identities are not exposed: the table is chosen when the booking is made.
    """
    tables = list(bookable_tables(restaurant=restaurant, party_size=party_size))
    booked = list(
        Reservation.objects.filter(
            restaurant=restaurant,
            reservation_date=reservation_date,
            status__in=BLOCKING_STATUSES,
            table__in=tables,
        ).values_list("table_id", "start_time", "end_time")
    )
    now = timezone.localtime()
    slots = []
    for start in SLOT_TIMES:
        end = booking_end(start)
        starts_at = timezone.make_aware(
            datetime.combine(reservation_date, start), timezone.get_current_timezone()
        )
        free = (
            end is not None
            and starts_at > now
            and any(
                not any(t == table.pk and s < end and e > start for t, s, e in booked)
                for table in tables
            )
        )
        slots.append({"time": start.strftime("%H:%M"), "available": bool(free)})
    return slots


def reservations_for_customer(*, customer):
    return (
        Reservation.objects.filter(customer=customer)
        .select_related("restaurant", "table")
        .order_by("-reservation_date", "-start_time", "-pk")
    )


def orders_for_customer(*, customer):
    return (
        Order.objects.filter(customer=customer)
        .select_related("restaurant")
        .prefetch_related("order_items")
        .order_by("-created_at", "-pk")
    )
