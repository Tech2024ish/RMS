from functools import partial

from django.db import transaction
from rest_framework.exceptions import NotFound, ValidationError

from domain.audit.models import AuditEvent
from domain.audit.services import record_audit_event
from domain.notifications.services import notify_new_booking, notify_new_order
from domain.orders.models import Order
from domain.orders.services import cancel_order, create_order
from domain.reservations.exceptions import ReservationConflict
from domain.reservations.models import Reservation
from domain.reservations.services import (
    cancel_reservation,
    create_reservation,
    update_reservation,
)
from domain.restaurants.models import Restaurant

from .exceptions import NoTableAvailable
from .models import FavoriteDish, FavoriteRestaurant, Review
from .selectors import (
    bookable_tables,
    booking_end,
    can_review,
    public_restaurant,
    slot_times,
)


def _restaurant(restaurant_id):
    restaurant = public_restaurant(restaurant_id=restaurant_id)
    if restaurant is None:
        raise ValidationError({"restaurant_id": "This restaurant is not accepting guests."})
    return restaurant


def _check_slot(*, restaurant, reservation_date, start_time):
    if not restaurant.accepts_reservations:
        raise ValidationError({"restaurant_id": "This restaurant is not taking online bookings."})
    if start_time not in slot_times(restaurant=restaurant, on_date=reservation_date):
        raise ValidationError(
            {"start_time": "Choose one of the times offered for that day (inside opening hours)."}
        )
    end_time = booking_end(start_time, restaurant)
    if end_time is None:
        raise ValidationError({"start_time": "Bookings must finish before midnight."})
    return end_time


@transaction.atomic
def book_table(*, customer, restaurant_id, reservation_date, start_time, party_size, notes=""):
    """Book the smallest suitable free table; the customer never chooses a table.

    Each attempt goes through ``create_reservation``, which locks the table and re-checks
    overlaps, so two customers racing for the last table cannot both get it.
    """
    restaurant = _restaurant(restaurant_id)
    end_time = _check_slot(
        restaurant=restaurant, reservation_date=reservation_date, start_time=start_time
    )
    for table in bookable_tables(restaurant=restaurant, party_size=party_size):
        try:
            with transaction.atomic():
                reservation = create_reservation(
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
        if restaurant.auto_confirm_reservations:
            reservation = update_reservation(
                restaurant=restaurant,
                reservation_id=reservation.pk,
                data={"status": Reservation.Status.CONFIRMED},
                actor=customer,
            )
        transaction.on_commit(partial(notify_new_booking, reservation=reservation))
        return reservation
    raise NoTableAvailable()


def _own_reservation(*, customer, reservation_id):
    reservation = Reservation.objects.filter(pk=reservation_id, customer=customer).first()
    if reservation is None:
        raise NotFound()
    if reservation.status not in (Reservation.Status.PENDING, Reservation.Status.CONFIRMED):
        raise ValidationError({"status": "Only pending or confirmed bookings can be changed."})
    return reservation


@transaction.atomic
def reschedule_reservation(*, customer, reservation_id, **changes):
    """Move a booking to another day, time or party size.

    A table is chosen again; a confirmed booking goes back to pending unless the
    restaurant confirms bookings automatically.
    """
    reservation = _own_reservation(customer=customer, reservation_id=reservation_id)
    restaurant = _restaurant(reservation.restaurant_id)
    reservation_date = changes.get("reservation_date", reservation.reservation_date)
    start_time = changes.get("start_time", reservation.start_time)
    party_size = changes.get("party_size", reservation.party_size)
    schedule_changed = (
        reservation_date != reservation.reservation_date
        or start_time != reservation.start_time
        or party_size != reservation.party_size
    )
    if not schedule_changed:
        if "notes" in changes and changes["notes"] != reservation.notes:
            return update_reservation(
                restaurant=restaurant,
                reservation_id=reservation.pk,
                data={"notes": changes["notes"]},
                actor=customer,
            )
        return reservation
    end_time = _check_slot(
        restaurant=restaurant, reservation_date=reservation_date, start_time=start_time
    )
    status = (
        Reservation.Status.CONFIRMED
        if restaurant.auto_confirm_reservations
        else Reservation.Status.PENDING
    )
    data = {
        "reservation_date": reservation_date,
        "start_time": start_time,
        "end_time": end_time,
        "party_size": party_size,
        "status": status,
    }
    if "notes" in changes:
        data["notes"] = changes["notes"]
    for table in bookable_tables(restaurant=restaurant, party_size=party_size):
        try:
            with transaction.atomic():
                return update_reservation(
                    restaurant=restaurant,
                    reservation_id=reservation.pk,
                    data={**data, "table_id": table.pk},
                    actor=customer,
                )
        except ReservationConflict:
            continue
    raise NoTableAvailable()


def cancel_customer_reservation(*, customer, reservation_id):
    reservation = _own_reservation(customer=customer, reservation_id=reservation_id)
    return cancel_reservation(
        restaurant=reservation.restaurant, reservation_id=reservation.pk, actor=customer
    )


@transaction.atomic
def place_order(*, customer, restaurant_id, items, notes="", reservation_id=None):
    """Customer pre-order: prices and totals come from the menu, not from the client."""
    restaurant = _restaurant(restaurant_id)
    if not restaurant.accepts_online_orders:
        raise ValidationError({"restaurant_id": "This restaurant is not taking online orders."})
    if (
        reservation_id is not None
        and not Reservation.objects.filter(
            pk=reservation_id, customer=customer, restaurant=restaurant
        ).exists()
    ):
        raise ValidationError({"reservation_id": "Choose one of your bookings at this restaurant."})
    order = create_order(
        restaurant=restaurant,
        actor=customer,
        customer=customer,
        reservation_id=reservation_id,
        notes=notes,
        items=items,
    )
    transaction.on_commit(lambda: notify_new_order(order=order))
    return order


def cancel_customer_order(*, customer, order_id):
    """Guests may withdraw an order only until the restaurant accepts it."""
    order = (
        Order.objects.filter(pk=order_id, customer=customer).select_related("restaurant").first()
    )
    if order is None:
        raise NotFound()
    if order.status != Order.Status.PENDING:
        raise ValidationError(
            {"status": "The restaurant has already accepted this order. Contact them to change it."}
        )
    return cancel_order(restaurant=order.restaurant, order_id=order.pk, actor=customer)


# -- favourites ----------------------------------------------------------------------------


def add_favorite(*, customer, restaurant_id):
    restaurant = _restaurant(restaurant_id)
    FavoriteRestaurant.objects.get_or_create(customer=customer, restaurant=restaurant)
    return restaurant


def remove_favorite(*, customer, restaurant_id):
    FavoriteRestaurant.objects.filter(customer=customer, restaurant_id=restaurant_id).delete()


def add_favorite_dish(*, customer, menu_item_id):
    """Saves a dish guests can see on a public menu (sold-out dishes included)."""
    from domain.menu.models import MenuItem

    item = (
        MenuItem.objects.filter(
            pk=menu_item_id,
            hidden_by_admin_at__isnull=True,
            category__is_active=True,
            category__restaurant__is_active=True,
            category__restaurant__review_state=Restaurant.ReviewState.APPROVED,
        )
        .select_related("category")
        .first()
    )
    if item is None:
        raise NotFound()
    FavoriteDish.objects.get_or_create(customer=customer, menu_item=item)
    return item


def remove_favorite_dish(*, customer, menu_item_id):
    FavoriteDish.objects.filter(customer=customer, menu_item_id=menu_item_id).delete()


# -- reviews -------------------------------------------------------------------------------


@transaction.atomic
def post_review(*, customer, restaurant_id, rating, comment=""):
    """Create or replace the guest's review of a restaurant they ordered from or visited."""
    restaurant = _restaurant(restaurant_id)
    if not can_review(customer=customer, restaurant=restaurant):
        raise ValidationError(
            {"restaurant_id": "You can review a restaurant after an order or visit there."}
        )
    review, created = Review.objects.update_or_create(
        restaurant=restaurant,
        customer=customer,
        defaults={"rating": rating, "comment": comment},
    )
    record_audit_event(
        actor=customer,
        restaurant=restaurant,
        action=AuditEvent.Action.REVIEW_POSTED,
        resource_type=AuditEvent.ResourceType.REVIEW,
        resource_id=review.pk,
        metadata={"rating": rating, "edited": not created},
    )
    return review


@transaction.atomic
def delete_review(*, customer, review_id):
    review = Review.objects.filter(pk=review_id, customer=customer).first()
    if review is None:
        raise NotFound()
    record_audit_event(
        actor=customer,
        restaurant=review.restaurant,
        action=AuditEvent.Action.REVIEW_REMOVED,
        resource_type=AuditEvent.ResourceType.REVIEW,
        resource_id=review.pk,
    )
    review.delete()
