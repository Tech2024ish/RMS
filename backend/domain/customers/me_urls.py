from django.urls import path

from .views import (
    MyFavoriteDetailView,
    MyFavoriteDishView,
    MyFavoritesView,
    MyOrderDetailView,
    MyOrderMomoView,
    MyOrdersView,
    MyPaymentsView,
    MyReservationAvailabilityView,
    MyReservationDetailView,
    MyReservationsView,
    MyReviewDetailView,
    MyReviewsView,
)

urlpatterns = [
    path("reservations/", MyReservationsView.as_view(), name="my-reservations"),
    path(
        "reservations/<int:reservation_id>/",
        MyReservationDetailView.as_view(),
        name="my-reservation-detail",
    ),
    path(
        "reservations/<int:reservation_id>/availability/",
        MyReservationAvailabilityView.as_view(),
        name="my-reservation-availability",
    ),
    path("orders/", MyOrdersView.as_view(), name="my-orders"),
    path("orders/<int:order_id>/", MyOrderDetailView.as_view(), name="my-order-detail"),
    path("orders/<int:order_id>/momo/", MyOrderMomoView.as_view(), name="my-order-momo"),
    path("payments/", MyPaymentsView.as_view(), name="my-payments"),
    path("favorites/", MyFavoritesView.as_view(), name="my-favorites"),
    path(
        "favorites/<int:restaurant_id>/",
        MyFavoriteDetailView.as_view(),
        name="my-favorite-detail",
    ),
    path(
        "favorite-dishes/<int:menu_item_id>/",
        MyFavoriteDishView.as_view(),
        name="my-favorite-dish",
    ),
    path("reviews/", MyReviewsView.as_view(), name="my-reviews"),
    path("reviews/<int:review_id>/", MyReviewDetailView.as_view(), name="my-review-detail"),
]
