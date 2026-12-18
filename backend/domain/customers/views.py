from rest_framework import status
from rest_framework.exceptions import NotFound
from rest_framework.generics import ListAPIView
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from domain.payments.models import MobileMoneyRequest
from domain.payments.momo import refresh_momo_request, start_momo_payment

from .models import Review
from .selectors import (
    availability,
    favorite_dishes_for_customer,
    favorites_for_customer,
    featured_dishes,
    orders_for_customer,
    payments_for_customer,
    public_restaurant,
    public_restaurants,
    reservations_for_customer,
    reviewable_restaurant_ids,
    reviews_for_restaurant,
)
from .serializers import (
    AvailabilityQuerySerializer,
    BookingSerializer,
    CustomerOrderCreateSerializer,
    CustomerOrderSerializer,
    CustomerPaymentSerializer,
    CustomerReservationSerializer,
    FavoriteDishSerializer,
    MomoPaymentStartSerializer,
    MomoRequestSerializer,
    MyReviewSerializer,
    PublicRestaurantSerializer,
    PublicReviewSerializer,
    RescheduleSerializer,
    ReviewInputSerializer,
)
from .services import (
    add_favorite,
    add_favorite_dish,
    book_table,
    cancel_customer_order,
    cancel_customer_reservation,
    delete_review,
    place_order,
    post_review,
    remove_favorite,
    remove_favorite_dish,
    reschedule_reservation,
)


def _availability_response(*, restaurant, request, exclude_id=None):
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
                exclude_id=exclude_id,
            ),
        }
    )


class PublicRestaurantsView(ListAPIView):
    """Active, approved restaurants for guests to browse. No owner or team data is exposed."""

    permission_classes = [AllowAny]
    authentication_classes: list = []
    serializer_class = PublicRestaurantSerializer

    def get_queryset(self):
        params = self.request.query_params
        return public_restaurants(search=params.get("search"), cuisine=params.get("cuisine"))


class PublicRestaurantDetailView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    def get(self, request, restaurant_id):
        restaurant = public_restaurant(restaurant_id=restaurant_id)
        if restaurant is None:
            raise NotFound()
        return Response(PublicRestaurantSerializer(restaurant).data)


class PublicFeaturedDishesView(APIView):
    """Popular dishes across all public restaurants, for the guest home page."""

    permission_classes = [AllowAny]
    authentication_classes: list = []
    MAX_LIMIT = 24

    def get(self, request):
        try:
            limit = int(request.query_params.get("limit", 12))
        except ValueError:
            limit = 12
        limit = max(1, min(limit, self.MAX_LIMIT))
        return Response(FavoriteDishSerializer(featured_dishes(limit=limit), many=True).data)


class PublicAvailabilityView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    def get(self, request, restaurant_id):
        restaurant = public_restaurant(restaurant_id=restaurant_id)
        if restaurant is None:
            raise NotFound()
        return _availability_response(restaurant=restaurant, request=request)


class PublicReviewsView(ListAPIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []
    serializer_class = PublicReviewSerializer

    def get_queryset(self):
        restaurant = public_restaurant(restaurant_id=self.kwargs["restaurant_id"])
        if restaurant is None:
            raise NotFound()
        return reviews_for_restaurant(restaurant=restaurant)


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
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def _reservation(self, request, reservation_id):
        reservation = (
            reservations_for_customer(customer=request.user).filter(pk=reservation_id).first()
        )
        if reservation is None:
            raise NotFound()
        return reservation

    def get(self, request, reservation_id):
        return Response(
            CustomerReservationSerializer(self._reservation(request, reservation_id)).data
        )

    def patch(self, request, reservation_id):
        serializer = RescheduleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reschedule_reservation(
            customer=request.user, reservation_id=reservation_id, **serializer.validated_data
        )
        return Response(
            CustomerReservationSerializer(self._reservation(request, reservation_id)).data
        )

    def delete(self, request, reservation_id):
        cancel_customer_reservation(customer=request.user, reservation_id=reservation_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MyReservationAvailabilityView(APIView):
    """Free times for moving one of my bookings: its own table time counts as free."""

    permission_classes = [IsAuthenticated]

    def get(self, request, reservation_id):
        reservation = (
            reservations_for_customer(customer=request.user).filter(pk=reservation_id).first()
        )
        restaurant = reservation and public_restaurant(restaurant_id=reservation.restaurant_id)
        if restaurant is None:
            raise NotFound()
        return _availability_response(
            restaurant=restaurant, request=request, exclude_id=reservation.pk
        )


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
    http_method_names = ["get", "delete", "head", "options"]

    def get(self, request, order_id):
        order = orders_for_customer(customer=request.user).filter(pk=order_id).first()
        if order is None:
            raise NotFound()
        return Response(CustomerOrderSerializer(order).data)

    def delete(self, request, order_id):
        """Withdraw an order the restaurant has not accepted yet."""
        cancel_customer_order(customer=request.user, order_id=order_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MyOrderMomoView(APIView):
    """Pay my order with MTN MoMo.

    POST {phone} sends an approval prompt to that phone for what is still owed.
    GET lists this order's MoMo requests, newest first; pending ones are checked with MTN
    first, and a successful one is recorded as a mobile-money payment.
    """

    permission_classes = [IsAuthenticated]
    throttle_scope = "momo_request"
    http_method_names = ["get", "post", "head", "options"]

    def get_throttles(self):
        return [ScopedRateThrottle()] if self.request.method == "POST" else []

    def get(self, request, order_id):
        if not orders_for_customer(customer=request.user).filter(pk=order_id).exists():
            raise NotFound()
        requests = list(
            MobileMoneyRequest.objects.filter(order_id=order_id, requested_by=request.user)[:10]
        )
        requests = [refresh_momo_request(r) for r in requests]
        return Response(MomoRequestSerializer(requests, many=True).data)

    def post(self, request, order_id):
        serializer = MomoPaymentStartSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        momo_request = start_momo_payment(
            customer=request.user, order_id=order_id, phone=serializer.validated_data["phone"]
        )
        return Response(MomoRequestSerializer(momo_request).data, status=status.HTTP_201_CREATED)


class MyPaymentsView(ListAPIView):
    """Payments restaurants recorded against my orders."""

    permission_classes = [IsAuthenticated]
    serializer_class = CustomerPaymentSerializer

    def get_queryset(self):
        return payments_for_customer(customer=self.request.user)


class MyFavoritesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        ids = list(
            favorites_for_customer(customer=request.user).values_list("restaurant_id", flat=True)
        )
        dishes = [f.menu_item for f in favorite_dishes_for_customer(customer=request.user)]
        return Response(
            {
                "restaurant_ids": ids,
                "dish_ids": [dish.pk for dish in dishes],
                "dishes": FavoriteDishSerializer(dishes, many=True).data,
            }
        )


class MyFavoriteDetailView(APIView):
    permission_classes = [IsAuthenticated]
    http_method_names = ["put", "delete", "options"]

    def put(self, request, restaurant_id):
        add_favorite(customer=request.user, restaurant_id=restaurant_id)
        return Response(status=status.HTTP_204_NO_CONTENT)

    def delete(self, request, restaurant_id):
        remove_favorite(customer=request.user, restaurant_id=restaurant_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MyReviewsView(ListAPIView):
    """My reviews; POST creates or replaces my review of one restaurant."""

    permission_classes = [IsAuthenticated]
    serializer_class = MyReviewSerializer

    def get_queryset(self):
        return Review.objects.filter(customer=self.request.user).select_related(
            "restaurant", "customer"
        )

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        # Where the guest may leave a review: places they ordered from or visited.
        response.data["reviewable_restaurant_ids"] = reviewable_restaurant_ids(
            customer=request.user
        )
        return response

    def post(self, request):
        serializer = ReviewInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        review = post_review(customer=request.user, **serializer.validated_data)
        return Response(MyReviewSerializer(review).data, status=status.HTTP_201_CREATED)


class MyReviewDetailView(APIView):
    permission_classes = [IsAuthenticated]
    http_method_names = ["delete", "options"]

    def delete(self, request, review_id):
        delete_review(customer=request.user, review_id=review_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MyFavoriteDishView(APIView):
    """PUT saves a dish with the heart on the menu; DELETE removes it."""

    permission_classes = [IsAuthenticated]
    http_method_names = ["put", "delete", "options"]

    def put(self, request, menu_item_id):
        add_favorite_dish(customer=request.user, menu_item_id=menu_item_id)
        return Response(status=status.HTTP_204_NO_CONTENT)

    def delete(self, request, menu_item_id):
        remove_favorite_dish(customer=request.user, menu_item_id=menu_item_id)
        return Response(status=status.HTTP_204_NO_CONTENT)
