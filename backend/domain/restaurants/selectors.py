from .models import Restaurant, RestaurantMembership, RestaurantTable
from .permissions import RestaurantRolePolicy


def restaurants_for_owner(*, owner):
    return Restaurant.objects.filter(owner=owner).prefetch_related("opening_hours")


def restaurants_for_workspace(*, user):
    """Restaurants the user owns or belongs to, annotated with the user's ``role``."""
    from django.db.models import Case, CharField, OuterRef, Q, Subquery, Value, When

    member_role = RestaurantMembership.objects.filter(restaurant=OuterRef("pk"), user=user).values(
        "role"
    )[:1]
    return (
        Restaurant.objects.filter(Q(owner=user) | Q(memberships__user=user))
        .distinct()
        .prefetch_related("opening_hours")
        .annotate(
            role=Case(
                When(owner=user, then=Value(RestaurantMembership.Role.OWNER)),
                default=Subquery(member_role),
                output_field=CharField(),
            )
        )
    )


def active_restaurant_with_menu(*, restaurant_id):
    from django.db.models import Prefetch

    from domain.menu.models import MenuCategory, MenuItem
    from domain.menu.stock import prefetch_ingredients

    categories = MenuCategory.objects.filter(is_active=True).prefetch_related(
        Prefetch(
            # Sold-out dishes are listed (marked unavailable); dishes hidden by an admin are not.
            "items",
            queryset=MenuItem.objects.filter(hidden_by_admin_at__isnull=True).prefetch_related(
                prefetch_ingredients()
            ),
            to_attr="public_items",
        )
    )
    return (
        Restaurant.objects.filter(id=restaurant_id, is_active=True)
        .prefetch_related(
            Prefetch("menu_categories", queryset=categories, to_attr="public_categories")
        )
        .first()
    )


def restaurant_for_member_visibility(*, restaurant_id, user):
    restaurant = Restaurant.objects.filter(id=restaurant_id).first()
    if restaurant is not None and RestaurantRolePolicy.can_view_members(
        user=user, restaurant=restaurant
    ):
        return restaurant
    return None


def restaurant_for_owner(*, restaurant_id, owner):
    return Restaurant.objects.filter(id=restaurant_id, owner=owner).first()


def memberships_for_restaurant(*, restaurant):
    return RestaurantMembership.objects.filter(restaurant=restaurant).select_related("user")


def membership_for_restaurant(*, restaurant, membership_id):
    return memberships_for_restaurant(restaurant=restaurant).filter(id=membership_id).first()


def restaurant_for_table_access(*, restaurant_id, user, write=False):
    restaurant = Restaurant.objects.filter(id=restaurant_id).first()
    if restaurant is None:
        return None
    allowed = (
        RestaurantRolePolicy.can_manage_tables(user=user, restaurant=restaurant)
        if write
        else RestaurantRolePolicy.can_view_tables(user=user, restaurant=restaurant)
    )
    return restaurant if allowed else None


def tables_for_restaurant(*, restaurant, status=None):
    queryset = RestaurantTable.objects.filter(restaurant=restaurant).select_related("restaurant")
    return queryset.filter(status=status) if status else queryset


def table_for_restaurant(*, restaurant, table_id):
    return tables_for_restaurant(restaurant=restaurant).filter(id=table_id).first()
