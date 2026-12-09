from common.pagination import StandardResultsSetPagination
from rest_framework import status
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from domain.orders.permissions import OrderPermission
from domain.orders.selectors import order_for_restaurant, restaurant_for_order_access

from .selectors import (
    payments_for_order,
    payments_for_restaurant,
    refunds_for_order,
    refunds_for_restaurant,
)
from .serializers import (
    PaymentCreateSerializer,
    PaymentSerializer,
    PaymentSummarySerializer,
    RefundCreateSerializer,
    RefundSerializer,
)
from .services import create_payment, create_refund, payment_summary


class OrderPaymentsView(APIView):
    permission_classes = [OrderPermission]

    def get(self, request, restaurant_id, order_id):
        restaurant = self._restaurant(request, restaurant_id, access="manage")
        order = self._order(restaurant=restaurant, order_id=order_id)
        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(payments_for_order(order=order), request, view=self)
        return paginator.get_paginated_response(PaymentSerializer(page, many=True).data)

    def post(self, request, restaurant_id, order_id):
        restaurant = self._restaurant(request, restaurant_id, access="operate")
        serializer = PaymentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment, created = create_payment(
            restaurant=restaurant,
            order_id=order_id,
            recorded_by=request.user,
            **serializer.validated_data,
        )
        return Response(
            PaymentSerializer(payment).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    @staticmethod
    def _restaurant(request, restaurant_id, access):
        restaurant = restaurant_for_order_access(
            restaurant_id=restaurant_id, user=request.user, access=access
        )
        if restaurant is None:
            raise NotFound()
        return restaurant

    @staticmethod
    def _order(*, restaurant, order_id):
        order = order_for_restaurant(restaurant=restaurant, order_id=order_id)
        if order is None:
            raise NotFound()
        return order


class OrderPaymentSummaryView(OrderPaymentsView):
    http_method_names = ["get", "options"]

    def get(self, request, restaurant_id, order_id):
        restaurant = self._restaurant(request, restaurant_id, access="manage")
        order = self._order(restaurant=restaurant, order_id=order_id)
        summary = payment_summary(order=order)
        return Response(PaymentSummarySerializer(summary).data)


class RestaurantPaymentsView(OrderPaymentsView):
    """All payments at one restaurant in a single list (owners and managers)."""

    http_method_names = ["get", "options"]

    def get(self, request, restaurant_id):
        restaurant = self._restaurant(request, restaurant_id, access="manage")
        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(
            payments_for_restaurant(restaurant=restaurant), request, view=self
        )
        return paginator.get_paginated_response(PaymentSerializer(page, many=True).data)


class OrderRefundsView(OrderPaymentsView):
    """Refunds on one order: owners and managers list and record them."""

    def get(self, request, restaurant_id, order_id):
        restaurant = self._restaurant(request, restaurant_id, access="manage")
        order = self._order(restaurant=restaurant, order_id=order_id)
        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(refunds_for_order(order=order), request, view=self)
        return paginator.get_paginated_response(RefundSerializer(page, many=True).data)

    def post(self, request, restaurant_id, order_id):
        restaurant = self._restaurant(request, restaurant_id, access="manage")
        serializer = RefundCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        refund, created = create_refund(
            restaurant=restaurant,
            order_id=order_id,
            recorded_by=request.user,
            **serializer.validated_data,
        )
        return Response(
            RefundSerializer(refund).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class RestaurantRefundsView(OrderPaymentsView):
    http_method_names = ["get", "options"]

    def get(self, request, restaurant_id):
        restaurant = self._restaurant(request, restaurant_id, access="manage")
        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(
            refunds_for_restaurant(restaurant=restaurant), request, view=self
        )
        return paginator.get_paginated_response(RefundSerializer(page, many=True).data)
