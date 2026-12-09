from django.urls import path

from .views import (
    OrderPaymentSummaryView,
    OrderPaymentsView,
    OrderRefundsView,
    RestaurantPaymentsView,
    RestaurantRefundsView,
)

urlpatterns = [
    path(
        "<int:restaurant_id>/payments/",
        RestaurantPaymentsView.as_view(),
        name="restaurant-payments",
    ),
    path(
        "<int:restaurant_id>/refunds/", RestaurantRefundsView.as_view(), name="restaurant-refunds"
    ),
    path(
        "<int:restaurant_id>/orders/<int:order_id>/refunds/",
        OrderRefundsView.as_view(),
        name="order-refunds",
    ),
    path(
        "<int:restaurant_id>/orders/<int:order_id>/payments/",
        OrderPaymentsView.as_view(),
        name="order-payments",
    ),
    path(
        "<int:restaurant_id>/orders/<int:order_id>/payment-summary/",
        OrderPaymentSummaryView.as_view(),
        name="order-payment-summary",
    ),
]
