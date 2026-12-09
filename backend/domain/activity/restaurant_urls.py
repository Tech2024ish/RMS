from django.urls import path

from .views import RestaurantActivityView

urlpatterns = [
    path(
        "<int:restaurant_id>/activity/",
        RestaurantActivityView.as_view(),
        name="restaurant-activity",
    ),
]
