from django.urls import path

from domain.menu.views import menu_item_photo
from domain.restaurants.views import restaurant_cover_image

from .views import (
    PublicAvailabilityView,
    PublicFeaturedDishesView,
    PublicRestaurantDetailView,
    PublicRestaurantsView,
    PublicReviewsView,
)

urlpatterns = [
    path("menu-items/<int:item_id>/photo/", menu_item_photo, name="public-menu-item-photo"),
    path("dishes/featured/", PublicFeaturedDishesView.as_view(), name="public-featured-dishes"),
    path("restaurants/", PublicRestaurantsView.as_view(), name="public-restaurants"),
    path(
        "restaurants/<int:restaurant_id>/",
        PublicRestaurantDetailView.as_view(),
        name="public-restaurant-detail",
    ),
    path(
        "restaurants/<int:restaurant_id>/cover/",
        restaurant_cover_image,
        name="public-restaurant-cover",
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
