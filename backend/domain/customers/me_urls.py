from django.urls import path

from .views import MyOrderDetailView, MyOrdersView, MyReservationDetailView, MyReservationsView

urlpatterns = [
    path("reservations/", MyReservationsView.as_view(), name="my-reservations"),
    path(
        "reservations/<int:reservation_id>/",
        MyReservationDetailView.as_view(),
        name="my-reservation-detail",
    ),
    path("orders/", MyOrdersView.as_view(), name="my-orders"),
    path("orders/<int:order_id>/", MyOrderDetailView.as_view(), name="my-order-detail"),
]
