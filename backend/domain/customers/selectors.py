from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.db.models import Avg, Count, DecimalField, Exists, F, OuterRef, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from domain.menu.models import MenuItem
from domain.menu.stock import in_stock, prefetch_ingredients
from domain.orders.models import Order
from domain.payments.models import Payment
from domain.reservations.models import Reservation
from domain.reservations.services import BLOCKING_STATUSES
from domain.restaurants.models import Restaurant, RestaurantTable

from .models import FavoriteDish, FavoriteRestaurant, Review

# Bookable start times when a restaurant has not set opening hours.
SLOT_TIMES = tuple(time(hour, minute) for hour in range(11, 22) for minute in (0, 30))
SLOT_STEP = timedelta(minutes=30)
# Guests can be seated until this long before closing.
LAST_SEATING_BEFORE_CLOSE = timedelta(hours=1)
# Orders and bookings that make a guest eligible to review a restaurant.
REVIEWABLE_ORDER_STATUSES = (Order.Status.SERVED, Order.Status.COMPLETED)


def public_restaurants(*, search=None, cuisine=None):
    """Active, approved restaurants with their rating; no owner or team data."""
    queryset = (
        Restaurant.objects.filter(is_active=True, review_state=Restaurant.ReviewState.APPROVED)
        .annotate(
            # Reviews hidden by a platform admin do not count.
            rating=Avg("reviews__rating", filter=Q(reviews__hidden_at__isnull=True)),
            review_count=Count("reviews", filter=Q(reviews__hidden_at__isnull=True), distinct=True),
        )
        .prefetch_related("opening_hours")
    )
    if search:
        queryset = queryset.filter(
            Q(name__icontains=search)
            | Q(cuisine__icontains=search)
            | Q(neighborhood__icontains=search)
        )
    if cuisine:
        queryset = queryset.filter(cuisine__iexact=cuisine)
    return queryset


def public_restaurant(*, restaurant_id):
    return public_restaurants().filter(pk=restaurant_id).first()


def booking_length(restaurant) -> timedelta:
    return timedelta(minutes=restaurant.booking_duration_minutes)


def booking_end(start_time: time, restaurant=None) -> time | None:
    """End of a booking starting at ``start_time``; None when it would cross midnight."""
    length = booking_length(restaurant) if restaurant else timedelta(hours=2)
    end = datetime.combine(date.min, start_time) + length
    return end.time() if end.date() == date.min else None


def _minutes(value: time) -> int:
    return value.hour * 60 + value.minute


def slot_times(*, restaurant, on_date: date) -> list[time]:
    """Start times offered on one day: inside opening hours, every 30 minutes."""
    hours = list(restaurant.opening_hours.all())
    if not hours:
        return list(SLOT_TIMES)
    today = next((h for h in hours if h.weekday == on_date.weekday()), None)
    if today is None:
        return []
    opens = _minutes(today.opens_at)
    closes = _minutes(today.closes_at) or 24 * 60
    last = closes - int(LAST_SEATING_BEFORE_CLOSE.total_seconds() // 60)
    first = -(-opens // 30) * 30  # round up to the next half hour
    return [time(m // 60, m % 60) for m in range(first, last + 1, 30) if m < 24 * 60]


def bookable_tables(*, restaurant, party_size):
    return (
        RestaurantTable.objects.filter(restaurant=restaurant, capacity__gte=party_size)
        .exclude(status=RestaurantTable.Status.INACTIVE)
        .order_by("capacity", "table_number", "pk")
    )


def availability(*, restaurant, reservation_date: date, party_size: int, exclude_id=None):
    """Which start times have at least one suitable free table.

    Table identities are not exposed: the table is chosen when the booking is made.
    """
    if not restaurant.accepts_reservations:
        return []
    tables = list(bookable_tables(restaurant=restaurant, party_size=party_size))
    taken = Reservation.objects.filter(
        restaurant=restaurant,
        reservation_date=reservation_date,
        status__in=BLOCKING_STATUSES,
        table__in=tables,
    )
    if exclude_id is not None:
        taken = taken.exclude(pk=exclude_id)
    booked = list(taken.values_list("table_id", "start_time", "end_time"))
    now = timezone.localtime()
    slots = []
    for start in slot_times(restaurant=restaurant, on_date=reservation_date):
        end = booking_end(start, restaurant)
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


def payments_for_customer(*, customer):
    return (
        Payment.objects.filter(order__customer=customer)
        .select_related("restaurant", "order")
        .annotate(
            refunded_amount=Coalesce(
                Sum("refunds__amount"),
                Value(Decimal("0.00")),
                output_field=DecimalField(max_digits=10, decimal_places=2),
            )
        )
        .order_by("-created_at", "-pk")
    )


def favorites_for_customer(*, customer):
    return FavoriteRestaurant.objects.filter(customer=customer).select_related("restaurant")


def favorite_dishes_for_customer(*, customer):
    """Saved dishes guests can still see on a public menu, newest first (sold-out ones included)."""
    return (
        FavoriteDish.objects.filter(
            customer=customer,
            menu_item__hidden_by_admin_at__isnull=True,
            menu_item__category__is_active=True,
            menu_item__category__restaurant__is_active=True,
            menu_item__category__restaurant__review_state=Restaurant.ReviewState.APPROVED,
        )
        .select_related("menu_item__category__restaurant")
        .prefetch_related(prefetch_ingredients("menu_item__ingredients"))
        .order_by("-created_at", "-id")
    )


# Featured dishes: first at most this many from one restaurant, so one menu cannot fill the
# list; when that leaves room, the most-ordered remaining dishes fill it.
FEATURED_PER_RESTAURANT = 2


def featured_dishes(*, limit=12):
    """Dishes guests can order now, from every public restaurant: most ordered first.

    Ties go to dishes with their own photo, then by name. Cancelled orders do not count, and
    sold-out dishes (including those with a linked stock item at zero) are left out.
    """
    candidates = (
        MenuItem.objects.filter(
            is_available=True,
            hidden_by_admin_at__isnull=True,
            category__is_active=True,
            category__restaurant__is_active=True,
            category__restaurant__review_state=Restaurant.ReviewState.APPROVED,
        )
        .annotate(
            times_ordered=Coalesce(
                Sum(
                    "order_items__quantity",
                    filter=~Q(order_items__order__status=Order.Status.CANCELLED),
                ),
                Value(0),
            )
        )
        .select_related("category__restaurant")
        .prefetch_related(prefetch_ingredients())
        .order_by("-times_ordered", F("photo_updated_at").desc(nulls_last=True), "name", "pk")
    )
    orderable = [dish for dish in candidates[: limit * 8] if in_stock(dish)]
    # Spread across restaurants first, then fill any room left with the next most-ordered.
    spread, rest, per_restaurant = [], [], {}
    for dish in orderable:
        rid = dish.category.restaurant_id
        if per_restaurant.get(rid, 0) < FEATURED_PER_RESTAURANT:
            per_restaurant[rid] = per_restaurant.get(rid, 0) + 1
            spread.append(dish)
        else:
            rest.append(dish)
    return (spread + rest)[:limit]


def reviews_for_restaurant(*, restaurant):
    return Review.objects.filter(restaurant=restaurant, hidden_at__isnull=True).select_related(
        "customer"
    )


def can_review(*, customer, restaurant) -> bool:
    """Guests review places they actually ordered from or dined at."""
    return (
        Order.objects.filter(
            customer=customer, restaurant=restaurant, status__in=REVIEWABLE_ORDER_STATUSES
        ).exists()
        or Reservation.objects.filter(
            customer=customer, restaurant=restaurant, status=Reservation.Status.COMPLETED
        ).exists()
    )


def reviewable_restaurant_ids(*, customer) -> list[int]:
    orders = Order.objects.filter(
        customer=customer, restaurant=OuterRef("pk"), status__in=REVIEWABLE_ORDER_STATUSES
    )
    visits = Reservation.objects.filter(
        customer=customer, restaurant=OuterRef("pk"), status=Reservation.Status.COMPLETED
    )
    return list(
        Restaurant.objects.filter(Exists(orders) | Exists(visits)).values_list("pk", flat=True)
    )
