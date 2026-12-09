from django.urls import path

from .views import PublicAvailabilityView, PublicRestaurantsView

urlpatterns = [
    path("restaurants/", PublicRestaurantsView.as_view(), name="public-restaurants"),
    path(
        "restaurants/<int:restaurant_id>/availability/",
        PublicAvailabilityView.as_view(),
        name="public-restaurant-availability",
    ),
]
