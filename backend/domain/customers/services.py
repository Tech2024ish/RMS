from django.db import transaction
from rest_framework.exceptions import NotFound, ValidationError

from domain.orders.services import create_order
from domain.reservations.exceptions import ReservationConflict
from domain.reservations.models import Reservation
from domain.reservations.services import cancel_reservation, create_reservation

from .exceptions import NoTableAvailable
from .selectors import bookable_tables, booking_end, public_restaurant


def _restaurant(restaurant_id):
    restaurant = public_restaurant(restaurant_id=restaurant_id)
    if restaurant is None:
        raise ValidationError({"restaurant_id": "This restaurant is not accepting bookings."})
    return restaurant


@transaction.atomic
def book_table(*, customer, restaurant_id, reservation_date, start_time, party_size, notes=""):
    """Book the smallest suitable free table; the customer never chooses a table.

    Each attempt goes through ``create_reservation``, which locks the table and re-checks
    overlaps, so two customers racing for the last table cannot both get it.
    """
    restaurant = _restaurant(restaurant_id)
    end_time = booking_end(start_time)
    if end_time is None:
        raise ValidationError({"start_time": "Bookings must finish before midnight."})
    for table in bookable_tables(restaurant=restaurant, party_size=party_size):
        try:
            with transaction.atomic():
                return create_reservation(
                    restaurant=restaurant,
                    customer=customer,
                    actor=customer,
                    table_id=table.pk,
                    reservation_date=reservation_date,
                    start_time=start_time,
                    end_time=end_time,
                    party_size=party_size,
                    notes=notes,
                )
        except ReservationConflict:
            continue
    raise NoTableAvailable()


def cancel_customer_reservation(*, customer, reservation_id):
    reservation = Reservation.objects.filter(pk=reservation_id, customer=customer).first()
    if reservation is None:
        raise NotFound()
    if reservation.status not in (Reservation.Status.PENDING, Reservation.Status.CONFIRMED):
        raise ValidationError({"status": "Only pending or confirmed bookings can be cancelled."})
    return cancel_reservation(
        restaurant=reservation.restaurant, reservation_id=reservation.pk, actor=customer
    )


def place_order(*, customer, restaurant_id, items, notes="", reservation_id=None):
    """Customer pre-order: prices and totals come from the menu, not from the client."""
    restaurant = _restaurant(restaurant_id)
    if (
        reservation_id is not None
        and not Reservation.objects.filter(
            pk=reservation_id, customer=customer, restaurant=restaurant
        ).exists()
    ):
        raise ValidationError({"reservation_id": "Choose one of your bookings at this restaurant."})
    return create_order(
        restaurant=restaurant,
        actor=customer,
        customer=customer,
        reservation_id=reservation_id,
        notes=notes,
        items=items,
    )
