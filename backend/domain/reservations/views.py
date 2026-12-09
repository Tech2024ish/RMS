from common.pagination import StandardResultsSetPagination
from django.utils.dateparse import parse_date
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Reservation
from .permissions import ReservationPermission
from .selectors import (
    reservation_for_restaurant,
    reservations_for_restaurant,
    restaurant_for_reservation_access,
)
from .serializers import ReservationMutationSerializer, ReservationSerializer
from .services import cancel_reservation, create_reservation, update_reservation


class RestaurantReservationsView(APIView):
    permission_classes = [ReservationPermission]

    def get(self, request, restaurant_id):
        restaurant = self._restaurant(request, restaurant_id)
        status_value = request.query_params.get("status")
        if status_value and status_value not in Reservation.Status.values:
            raise ValidationError({"status": "Invalid reservation status."})
        date_value = request.query_params.get("date")
        reservation_date = parse_date(date_value) if date_value else None
        if date_value and reservation_date is None:
            raise ValidationError({"date": "Use a valid ISO date (YYYY-MM-DD)."})
        table_id = request.query_params.get("table")
        if table_id:
            try:
                table_id = int(table_id)
            except ValueError as exc:
                raise ValidationError({"table": "A valid table ID is required."}) from exc
        queryset = reservations_for_restaurant(
            restaurant=restaurant,
            status=status_value,
            reservation_date=reservation_date,
            table_id=table_id,
        )
        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response(ReservationSerializer(page, many=True).data)

    def post(self, request, restaurant_id):
        restaurant = self._restaurant(request, restaurant_id, access="create")
        serializer = ReservationMutationSerializer(
            data=request.data, context={"restaurant": restaurant}
        )
        serializer.is_valid(raise_exception=True)
        reservation = create_reservation(
            restaurant=restaurant,
            customer=request.user,
            actor=request.user,
            **serializer.validated_data,
        )
        return Response(ReservationSerializer(reservation).data, status=status.HTTP_201_CREATED)

    @staticmethod
    def _restaurant(request, restaurant_id, access="view"):
        restaurant = restaurant_for_reservation_access(
            restaurant_id=restaurant_id, user=request.user, access=access
        )
        if restaurant is None:
            raise NotFound()
        return restaurant


class RestaurantReservationDetailView(RestaurantReservationsView):
    # Only the detail handlers below accept reservation_id; inherited list handlers must not be routed.
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get(self, request, restaurant_id, reservation_id):
        restaurant = self._restaurant(request, restaurant_id)
        reservation = reservation_for_restaurant(
            restaurant=restaurant, reservation_id=reservation_id
        )
        if reservation is None:
            raise NotFound()
        return Response(ReservationSerializer(reservation).data)

    def patch(self, request, restaurant_id, reservation_id):
        restaurant = self._restaurant(request, restaurant_id, access="manage")
        reservation = reservation_for_restaurant(
            restaurant=restaurant, reservation_id=reservation_id
        )
        if reservation is None:
            raise NotFound()
        serializer = ReservationMutationSerializer(
            reservation, data=request.data, partial=True, context={"restaurant": restaurant}
        )
        serializer.is_valid(raise_exception=True)
        updated = update_reservation(
            restaurant=restaurant,
            reservation_id=reservation_id,
            data=serializer.validated_data,
            actor=request.user,
        )
        return Response(ReservationSerializer(updated).data)

    def delete(self, request, restaurant_id, reservation_id):
        restaurant = self._restaurant(request, restaurant_id, access="manage")
        cancel_reservation(restaurant=restaurant, reservation_id=reservation_id, actor=request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)
