from datetime import date, datetime, time

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, ValidationError

from domain.audit.models import AuditEvent
from domain.audit.services import record_audit_event
from domain.restaurants.models import Restaurant, RestaurantTable

from .exceptions import ReservationConflict
from .models import Reservation

BLOCKING_STATUSES = (Reservation.Status.PENDING, Reservation.Status.CONFIRMED)


def _validate_reservation(
    *,
    table,
    reservation_date: date,
    start_time: time,
    end_time: time,
    party_size: int,
    check_future: bool = True,
    check_active: bool = True,
    check_capacity: bool = True,
):
    if end_time <= start_time:
        raise ValidationError({"end_time": "End time must be later than start time."})
    if party_size <= 0:
        raise ValidationError({"party_size": "Party size must be greater than zero."})
    if check_capacity and party_size > table.capacity:
        raise ValidationError({"party_size": "Party size exceeds the table capacity."})
    if check_active and table.status == RestaurantTable.Status.INACTIVE:
        raise ValidationError({"table_id": "Reservations cannot be made for an inactive table."})
    if check_future:
        start = timezone.make_aware(
            datetime.combine(reservation_date, start_time), timezone.get_current_timezone()
        )
        if start <= timezone.now():
            raise ValidationError({"start_time": "Reservation must be in the future."})


def _assert_no_conflict(*, table, reservation_date, start_time, end_time, exclude_id=None):
    overlaps = Reservation.objects.filter(
        table=table,
        reservation_date=reservation_date,
        status__in=BLOCKING_STATUSES,
        start_time__lt=end_time,
        end_time__gt=start_time,
    )
    if exclude_id is not None:
        overlaps = overlaps.exclude(pk=exclude_id)
    if overlaps.exists():
        raise ReservationConflict()


@transaction.atomic
def create_reservation(*, restaurant: Restaurant, customer, actor, **data):
    table_id = data.pop("table_id")
    table = (
        RestaurantTable.objects.select_for_update()
        .filter(pk=table_id, restaurant=restaurant)
        .first()
    )
    if table is None:
        raise ValidationError({"table_id": "Invalid table for this restaurant."})
    _validate_reservation(
        table=table,
        reservation_date=data["reservation_date"],
        start_time=data["start_time"],
        end_time=data["end_time"],
        party_size=data["party_size"],
    )
    _assert_no_conflict(
        table=table,
        reservation_date=data["reservation_date"],
        start_time=data["start_time"],
        end_time=data["end_time"],
    )
    reservation = Reservation.objects.create(
        restaurant=restaurant, table=table, customer=customer, **data
    )
    record_audit_event(
        actor=actor,
        restaurant=restaurant,
        action=AuditEvent.Action.RESERVATION_CREATED,
        resource_type=AuditEvent.ResourceType.RESERVATION,
        resource_id=reservation.pk,
        metadata={
            "table_id": table.pk,
            "reservation_date": reservation.reservation_date.isoformat(),
            "start_time": reservation.start_time.isoformat(),
            "end_time": reservation.end_time.isoformat(),
            "party_size": reservation.party_size,
            "status": reservation.status,
        },
    )
    return reservation


@transaction.atomic
def update_reservation(*, restaurant: Restaurant, reservation_id: int, data: dict, actor):
    reservation = (
        Reservation.objects.select_for_update()
        .filter(pk=reservation_id, restaurant=restaurant)
        .first()
    )
    if reservation is None:
        raise NotFound()

    current_table_id = reservation.table.pk
    target_table_id = data.get("table_id", current_table_id)
    table_ids = sorted({current_table_id, target_table_id})
    locked_tables = list(
        RestaurantTable.objects.select_for_update()
        .filter(pk__in=table_ids, restaurant=restaurant)
        .order_by("pk")
    )
    table_map = {table.pk: table for table in locked_tables}
    table = table_map.get(target_table_id)
    if table is None:
        raise ValidationError({"table_id": "Invalid table for this restaurant."})

    values = {
        "reservation_date": data.get("reservation_date", reservation.reservation_date),
        "start_time": data.get("start_time", reservation.start_time),
        "end_time": data.get("end_time", reservation.end_time),
        "party_size": data.get("party_size", reservation.party_size),
    }
    changed_schedule = any(
        key in data
        for key in ("table_id", "reservation_date", "start_time", "end_time", "party_size")
    )
    status = data.get("status", reservation.status)
    _validate_reservation(
        table=table,
        **values,
        check_future=changed_schedule,
        check_active=changed_schedule or status in BLOCKING_STATUSES,
        check_capacity=changed_schedule or status in BLOCKING_STATUSES,
    )
    if status in BLOCKING_STATUSES:
        _assert_no_conflict(
            table=table,
            reservation_date=values["reservation_date"],
            start_time=values["start_time"],
            end_time=values["end_time"],
            exclude_id=reservation.pk,
        )

    before = {
        "table_id": current_table_id,
        "reservation_date": reservation.reservation_date.isoformat(),
        "start_time": reservation.start_time.isoformat(),
        "end_time": reservation.end_time.isoformat(),
        "party_size": reservation.party_size,
        "status": reservation.status,
    }
    fields = []
    for field, value in data.items():
        if field == "table_id":
            reservation.table = table
            fields.append("table")
        else:
            setattr(reservation, field, value)
            fields.append(field)
    reservation.save(update_fields=[*fields, "updated_at"])
    after = {
        "table_id": table.pk,
        "reservation_date": reservation.reservation_date.isoformat(),
        "start_time": reservation.start_time.isoformat(),
        "end_time": reservation.end_time.isoformat(),
        "party_size": reservation.party_size,
        "status": reservation.status,
    }
    if before != after:
        cancelled = reservation.status == Reservation.Status.CANCELLED
        record_audit_event(
            actor=actor,
            restaurant=restaurant,
            action=(
                AuditEvent.Action.RESERVATION_CANCELLED
                if cancelled
                else AuditEvent.Action.RESERVATION_UPDATED
            ),
            resource_type=AuditEvent.ResourceType.RESERVATION,
            resource_id=reservation.pk,
            metadata={"before": before, "after": after},
        )
        if before["status"] != after["status"] and reservation.customer is not None:
            from domain.notifications import services as notifications

            if reservation.customer.pk != actor.pk:
                transaction.on_commit(
                    lambda: notifications.notify_booking_status(reservation=reservation)
                )
            elif cancelled:
                transaction.on_commit(
                    lambda: notifications.notify_guest_cancelled_booking(reservation=reservation)
                )
    return reservation


def cancel_reservation(*, restaurant: Restaurant, reservation_id: int, actor):
    return update_reservation(
        restaurant=restaurant,
        reservation_id=reservation_id,
        data={"status": Reservation.Status.CANCELLED},
        actor=actor,
    )
