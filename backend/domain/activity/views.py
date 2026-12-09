from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from domain.orders.selectors import restaurant_for_order_access

from .selectors import activity_for_restaurant


class RestaurantActivityView(APIView):
    """GET a fingerprint of orders, reservations and payments for live dashboards."""

    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "head", "options"]

    def get(self, request, restaurant_id):
        restaurant = restaurant_for_order_access(
            restaurant_id=restaurant_id, user=request.user, access="view"
        )
        if restaurant is None:
            raise NotFound()
        return Response(activity_for_restaurant(restaurant=restaurant, user=request.user))
