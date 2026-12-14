from common.pagination import StandardResultsSetPagination
from common.remote_images import photo_from_request
from django.http import HttpResponse
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import InventoryItemPhoto, InventoryMovement
from .permissions import InventoryPermission
from .photos import remove_inventory_photo, set_inventory_photo
from .selectors import (
    item_for_restaurant,
    items_for_restaurant,
    movements_for_item,
    restaurant_for_inventory_access,
)
from .serializers import (
    InventoryItemSerializer,
    InventoryMovementInputSerializer,
    InventoryMovementSerializer,
)
from .services import create_item, create_movement, update_item


class RestaurantInventoryItemsView(APIView):
    permission_classes = [InventoryPermission]

    def get(self, request, restaurant_id):
        restaurant = self._restaurant(request, restaurant_id)
        active = _active_filter(request.query_params.get("active"))
        queryset = items_for_restaurant(
            restaurant=restaurant,
            active=active,
            search=request.query_params.get("search"),
        )
        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response(InventoryItemSerializer(page, many=True).data)

    def post(self, request, restaurant_id):
        restaurant = self._restaurant(request, restaurant_id, write=True)
        serializer = InventoryItemSerializer(data=request.data, context={"restaurant": restaurant})
        serializer.is_valid(raise_exception=True)
        item = create_item(restaurant=restaurant, actor=request.user, **serializer.validated_data)
        item = item_for_restaurant(restaurant=restaurant, item_id=item.pk)
        return Response(InventoryItemSerializer(item).data, status=status.HTTP_201_CREATED)

    @staticmethod
    def _restaurant(request, restaurant_id, write=False):
        restaurant = restaurant_for_inventory_access(
            restaurant_id=restaurant_id, user=request.user, write=write
        )
        if restaurant is None:
            raise NotFound()
        return restaurant


class RestaurantInventoryItemDetailView(RestaurantInventoryItemsView):
    # Only the detail handlers below accept item_id; inherited list handlers must not be routed.
    http_method_names = ["get", "patch", "head", "options"]

    def get(self, request, restaurant_id, item_id):
        restaurant = self._restaurant(request, restaurant_id)
        item = item_for_restaurant(restaurant=restaurant, item_id=item_id)
        if item is None:
            raise NotFound()
        return Response(InventoryItemSerializer(item).data)

    def patch(self, request, restaurant_id, item_id):
        restaurant = self._restaurant(request, restaurant_id, write=True)
        item = item_for_restaurant(restaurant=restaurant, item_id=item_id)
        if item is None:
            raise NotFound()
        serializer = InventoryItemSerializer(
            item,
            data=request.data,
            partial=True,
            context={"restaurant": restaurant},
        )
        serializer.is_valid(raise_exception=True)
        item = update_item(item=item, actor=request.user, **serializer.validated_data)
        item = item_for_restaurant(restaurant=restaurant, item_id=item.pk)
        return Response(InventoryItemSerializer(item).data)


class InventoryItemMovementsView(RestaurantInventoryItemsView):
    def get(self, request, restaurant_id, item_id):
        restaurant = self._restaurant(request, restaurant_id)
        item = item_for_restaurant(restaurant=restaurant, item_id=item_id)
        if item is None:
            raise NotFound()
        movement_type = request.query_params.get("movement_type")
        if movement_type and movement_type not in InventoryMovement.Type.values:
            raise ValidationError({"movement_type": "Invalid movement type."})
        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(
            movements_for_item(item=item, movement_type=movement_type), request, view=self
        )
        return paginator.get_paginated_response(InventoryMovementSerializer(page, many=True).data)

    def post(self, request, restaurant_id, item_id):
        restaurant = self._restaurant(request, restaurant_id, write=True)
        serializer = InventoryMovementInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        movement = create_movement(
            restaurant=restaurant,
            item_id=item_id,
            recorded_by=request.user,
            **serializer.validated_data,
        )
        return Response(InventoryMovementSerializer(movement).data, status=status.HTTP_201_CREATED)


class InventoryItemPhotoView(RestaurantInventoryItemsView):
    """GET the item photo (whole team); POST a multipart ``image`` or a ``url`` to download
    it from, or DELETE it (owners and managers)."""

    http_method_names = ["get", "post", "delete", "head", "options"]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def _item(self, request, restaurant_id, item_id, write=False):
        restaurant = self._restaurant(request, restaurant_id, write=write)
        item = item_for_restaurant(restaurant=restaurant, item_id=item_id)
        if item is None:
            raise NotFound()
        return restaurant, item

    def get(self, request, restaurant_id, item_id):
        _, item = self._item(request, restaurant_id, item_id)
        photo = InventoryItemPhoto.objects.filter(item=item).first()
        if photo is None:
            raise NotFound()
        response = HttpResponse(bytes(photo.data), content_type=photo.content_type)
        response["Cache-Control"] = "private, max-age=86400"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    def post(self, request, restaurant_id, item_id):
        restaurant, item = self._item(request, restaurant_id, item_id, write=True)
        set_inventory_photo(item=item, upload=photo_from_request(request), actor=request.user)
        item = item_for_restaurant(restaurant=restaurant, item_id=item.pk)
        return Response(InventoryItemSerializer(item).data)

    def delete(self, request, restaurant_id, item_id):
        restaurant, item = self._item(request, restaurant_id, item_id, write=True)
        remove_inventory_photo(item=item, actor=request.user)
        item = item_for_restaurant(restaurant=restaurant, item_id=item.pk)
        return Response(InventoryItemSerializer(item).data)


def _active_filter(value):
    if value is None:
        return None
    if value.lower() not in {"true", "false"}:
        raise ValidationError({"active": "Use true or false."})
    return value.lower() == "true"
