from django.urls import path

from .views import (
    PublicAvailabilityView,
    PublicRestaurantDetailView,
    PublicRestaurantsView,
    PublicReviewsView,
)

urlpatterns = [
    path("restaurants/", PublicRestaurantsView.as_view(), name="public-restaurants"),
    path(
        "restaurants/<int:restaurant_id>/",
        PublicRestaurantDetailView.as_view(),
        name="public-restaurant-detail",
    ),
    path(
        "restaurants/<int:restaurant_id>/availability/",
        PublicAvailabilityView.as_view(),
        name="public-restaurant-availability",
    ),
    path(
        "restaurants/<int:restaurant_id>/reviews/",
        PublicReviewsView.as_view(),
        name="public-restaurant-reviews",
    ),
]
