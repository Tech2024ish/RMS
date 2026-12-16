from common.remote_images import photo_from_request
from django.http import Http404, HttpResponse
from django.views.decorators.http import require_GET
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from domain.inventory.models import InventoryItemPhoto

from .models import MenuItem, MenuItemPhoto
from .permissions import IsMenuOwner
from .photos import remove_item_photo, set_item_photo
from .selectors import categories_for_owner, items_for_owner
from .serializers import MenuCategorySerializer, MenuItemSerializer, TrackInStockSerializer
from .services import create_category, create_menu_item, track_in_stock
from .stock import ingredient_with_photo


class MenuCategoryViewSet(viewsets.ModelViewSet):
    serializer_class = MenuCategorySerializer
    permission_classes = [IsMenuOwner]

    def get_queryset(self):
        active = self.request.query_params.get("active")
        return categories_for_owner(
            owner=self.request.user,
            restaurant_id=self.request.query_params.get("restaurant"),
            active=None if active is None else active.lower() == "true",
            search=self.request.query_params.get("search"),
        )

    def perform_create(self, serializer):
        serializer.instance = create_category(**serializer.validated_data)


class MenuItemViewSet(viewsets.ModelViewSet):
    serializer_class = MenuItemSerializer
    permission_classes = [IsMenuOwner]

    def get_queryset(self):
        available = self.request.query_params.get("available")
        return items_for_owner(
            owner=self.request.user,
            category_id=self.request.query_params.get("category"),
            restaurant_id=self.request.query_params.get("restaurant"),
            available=None if available is None else available.lower() == "true",
            search=self.request.query_params.get("search"),
        )

    def perform_create(self, serializer):
        serializer.instance = create_menu_item(**serializer.validated_data)

    @action(
        detail=True,
        methods=["post", "delete"],
        url_path="photo",
        parser_classes=[MultiPartParser, FormParser, JSONParser],
    )
    def photo(self, request, pk=None):
        """POST a multipart ``image``, or a ``url`` to download it from, to set the dish
        photo (owner); DELETE removes it."""
        item = self.get_object()
        if request.method == "DELETE":
            remove_item_photo(item=item)
        else:
            set_item_photo(item=item, upload=photo_from_request(request))
        return Response(MenuItemSerializer(item, context={"request": request}).data)

    @action(detail=True, methods=["post"], url_path="track-stock")
    def track_stock(self, request, pk=None):
        """Track the dish in Inventory as a stock item of the same name, linked one per serving
        (for drinks and other products sold as they are bought). Body: ``unit``, optional
        opening ``quantity`` and ``reorder_level``."""
        item = self.get_object()
        body = TrackInStockSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        track_in_stock(item=item, actor=request.user, **body.validated_data)
        item = self.get_queryset().get(pk=item.pk)
        return Response(MenuItemSerializer(item, context={"request": request}).data)


@require_GET
def menu_item_photo(request, item_id):
    """The dish photo. Public, like the menu it illustrates; the URL carries a version,
    so browsers may cache it for good."""
    photo = MenuItemPhoto.objects.filter(item_id=item_id).first()
    if photo is None:
        # No photo of its own: the photo of a linked stock item, if the owner linked one.
        item = MenuItem.objects.filter(pk=item_id).first()
        ingredient = item and ingredient_with_photo(item)
        photo = ingredient and InventoryItemPhoto.objects.filter(item=ingredient).first()
    if photo is None:
        raise Http404()
    response = HttpResponse(bytes(photo.data), content_type=photo.content_type)
    response["Cache-Control"] = "public, max-age=31536000, immutable"
    response["Content-Disposition"] = "inline"
    return response
