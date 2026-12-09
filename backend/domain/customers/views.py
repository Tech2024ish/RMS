from rest_framework import status
from rest_framework.exceptions import NotFound
from rest_framework.generics import ListAPIView
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .selectors import (
    availability,
    orders_for_customer,
    public_restaurant,
    public_restaurants,
    reservations_for_customer,
)
from .serializers import (
    AvailabilityQuerySerializer,
    BookingSerializer,
    CustomerOrderCreateSerializer,
    CustomerOrderSerializer,
    CustomerReservationSerializer,
    PublicRestaurantSerializer,
)
from .services import book_table, cancel_customer_reservation, place_order


class PublicRestaurantsView(ListAPIView):
    """Active restaurants for guests to browse. No owner or team information is exposed."""

    permission_classes = [AllowAny]
    authentication_classes: list = []
    serializer_class = PublicRestaurantSerializer

    def get_queryset(self):
        return public_restaurants(search=self.request.query_params.get("search"))


class PublicAvailabilityView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    def get(self, request, restaurant_id):
        restaurant = public_restaurant(restaurant_id=restaurant_id)
        if restaurant is None:
            raise NotFound()
        query = AvailabilityQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        return Response(
            {
                "restaurant_id": restaurant.pk,
                "date": query.validated_data["date"],
                "party_size": query.validated_data["party_size"],
                "slots": availability(
                    restaurant=restaurant,
                    reservation_date=query.validated_data["date"],
                    party_size=query.validated_data["party_size"],
                ),
            }
        )


class MyReservationsView(ListAPIView):
    """The signed-in customer's own bookings; any authenticated account may book."""

    permission_classes = [IsAuthenticated]
    serializer_class = CustomerReservationSerializer

    def get_queryset(self):
        return reservations_for_customer(customer=self.request.user)

    def post(self, request):
        serializer = BookingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reservation = book_table(customer=request.user, **serializer.validated_data)
        return Response(
            CustomerReservationSerializer(reservation).data, status=status.HTTP_201_CREATED
        )


class MyReservationDetailView(APIView):
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "delete", "head", "options"]

    def get(self, request, reservation_id):
        reservation = reservations_for_customer(customer=request.user).filter(pk=reservation_id)
        if not reservation.exists():
            raise NotFound()
        return Response(CustomerReservationSerializer(reservation.get()).data)

    def delete(self, request, reservation_id):
        cancel_customer_reservation(customer=request.user, reservation_id=reservation_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MyOrdersView(ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = CustomerOrderSerializer

    def get_queryset(self):
        return orders_for_customer(customer=self.request.user)

    def post(self, request):
        serializer = CustomerOrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order = place_order(customer=request.user, **serializer.validated_data)
        order = orders_for_customer(customer=request.user).get(pk=order.pk)
        return Response(CustomerOrderSerializer(order).data, status=status.HTTP_201_CREATED)


class MyOrderDetailView(APIView):
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "head", "options"]

    def get(self, request, order_id):
        order = orders_for_customer(customer=request.user).filter(pk=order_id).first()
        if order is None:
            raise NotFound()
        return Response(CustomerOrderSerializer(order).data)
