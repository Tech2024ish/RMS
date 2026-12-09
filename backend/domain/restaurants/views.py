from django.http import Http404, HttpResponse
from django.views.decorators.http import require_GET
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from domain.menu.serializers import PublicMenuSerializer

from .covers import remove_cover, set_cover
from .models import Restaurant, RestaurantCover
from .permissions import HasRestaurantAccess
from .selectors import (
    active_restaurant_with_menu,
    membership_for_restaurant,
    memberships_for_restaurant,
    restaurant_for_member_visibility,
    restaurant_for_owner,
    restaurant_for_table_access,
    restaurants_for_owner,
    restaurants_for_workspace,
    table_for_restaurant,
    tables_for_restaurant,
)
from .serializers import (
    AddRestaurantMemberSerializer,
    OpeningHoursSerializer,
    OpeningHoursWeekSerializer,
    RestaurantMembershipSerializer,
    RestaurantSerializer,
    RestaurantTableSerializer,
    UpdateRestaurantMemberSerializer,
    WorkspaceRestaurantSerializer,
)
from .services import (
    add_member,
    change_member_role,
    create_restaurant,
    create_table,
    delete_restaurant,
    delete_table,
    remove_member,
    set_opening_hours,
    update_restaurant,
    update_table,
)


class RestaurantViewSet(viewsets.ModelViewSet):
    queryset = Restaurant.objects.all()
    serializer_class = RestaurantSerializer
    permission_classes = [HasRestaurantAccess]

    def get_queryset(self):
        return restaurants_for_owner(owner=self.request.user)

    def perform_create(self, serializer):
        serializer.instance = create_restaurant(
            owner=self.request.user, **serializer.validated_data
        )

    def perform_update(self, serializer):
        serializer.instance = update_restaurant(
            restaurant=serializer.instance, actor=self.request.user, **serializer.validated_data
        )

    def perform_destroy(self, instance):
        delete_restaurant(restaurant=instance)

    @action(
        detail=True,
        methods=["post", "delete"],
        url_path="cover",
        parser_classes=[MultiPartParser, FormParser],
    )
    def cover(self, request, pk=None):
        """POST a photo as multipart ``image`` to upload the cover (owner); DELETE removes it."""
        restaurant = self.get_object()
        if request.method == "DELETE":
            remove_cover(restaurant=restaurant, actor=request.user)
        else:
            upload = request.FILES.get("image")
            if upload is None:
                raise ValidationError({"image": "Choose a photo to upload."})
            set_cover(restaurant=restaurant, upload=upload, actor=request.user)
        return Response(RestaurantSerializer(restaurant).data)

    @action(detail=True, methods=["get", "put"], url_path="opening-hours")
    def opening_hours(self, request, pk=None):
        """GET the weekly schedule, or PUT ``{"days": [...]}`` to replace it (owner)."""
        restaurant = self.get_object()
        if request.method == "PUT":
            week = OpeningHoursWeekSerializer(data=request.data)
            week.is_valid(raise_exception=True)
            set_opening_hours(
                restaurant=restaurant, actor=request.user, days=week.validated_data["days"]
            )
        return Response(OpeningHoursSerializer(restaurant.opening_hours.all(), many=True).data)

    @action(detail=False, methods=["get"], url_path="workspaces")
    def workspaces(self, request):
        """Read-only list of restaurants the caller owns or is a member of, with their role.

        The owner-scoped CRUD routes above are unchanged; managers and staff use this list to
        find the restaurants whose role-checked operational endpoints they may call.
        """
        queryset = restaurants_for_workspace(user=request.user)
        page = self.paginate_queryset(queryset)
        if page is not None:
            return self.get_paginated_response(WorkspaceRestaurantSerializer(page, many=True).data)
        return Response(WorkspaceRestaurantSerializer(queryset, many=True).data)

    @action(detail=True, methods=["get"], permission_classes=[AllowAny], url_path="menu")
    def public_menu(self, request, pk=None):
        restaurant = active_restaurant_with_menu(restaurant_id=pk)
        if restaurant is None:
            from rest_framework.exceptions import NotFound

            raise NotFound()
        return Response(PublicMenuSerializer(restaurant).data)


class RestaurantMembersView(APIView):
    def get(self, request, restaurant_id):
        restaurant = restaurant_for_member_visibility(
            restaurant_id=restaurant_id, user=request.user
        )
        if restaurant is None:
            from rest_framework.exceptions import NotFound

            raise NotFound()
        return Response(
            RestaurantMembershipSerializer(
                memberships_for_restaurant(restaurant=restaurant), many=True
            ).data
        )

    def post(self, request, restaurant_id):
        restaurant = restaurant_for_owner(restaurant_id=restaurant_id, owner=request.user)
        if restaurant is None:
            from rest_framework.exceptions import NotFound

            raise NotFound()
        serializer = AddRestaurantMemberSerializer(
            data=request.data, context={"restaurant": restaurant}
        )
        serializer.is_valid(raise_exception=True)
        membership = add_member(
            restaurant=restaurant, actor=request.user, **serializer.validated_data
        )
        return Response(
            RestaurantMembershipSerializer(membership).data, status=status.HTTP_201_CREATED
        )


class RestaurantMemberDetailView(APIView):
    def get(self, request, restaurant_id, member_id):
        restaurant = restaurant_for_member_visibility(
            restaurant_id=restaurant_id, user=request.user
        )
        membership = (
            None
            if restaurant is None
            else membership_for_restaurant(restaurant=restaurant, membership_id=member_id)
        )
        if membership is None:
            from rest_framework.exceptions import NotFound

            raise NotFound()
        return Response(RestaurantMembershipSerializer(membership).data)

    def patch(self, request, restaurant_id, member_id):
        membership = self._owner_membership(request, restaurant_id, member_id)
        serializer = UpdateRestaurantMemberSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(
            RestaurantMembershipSerializer(
                change_member_role(
                    membership=membership, actor=request.user, **serializer.validated_data
                )
            ).data
        )

    def delete(self, request, restaurant_id, member_id):
        remove_member(
            membership=self._owner_membership(request, restaurant_id, member_id), actor=request.user
        )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @staticmethod
    def _owner_membership(request, restaurant_id, member_id):
        restaurant = restaurant_for_owner(restaurant_id=restaurant_id, owner=request.user)
        membership = (
            None
            if restaurant is None
            else membership_for_restaurant(restaurant=restaurant, membership_id=member_id)
        )
        if membership is None:
            from rest_framework.exceptions import NotFound

            raise NotFound()
        return membership


class RestaurantTablesView(APIView):
    def get(self, request, restaurant_id):
        restaurant = self._restaurant(request, restaurant_id)
        return Response(
            RestaurantTableSerializer(
                tables_for_restaurant(
                    restaurant=restaurant, status=request.query_params.get("status")
                ),
                many=True,
            ).data
        )

    def post(self, request, restaurant_id):
        restaurant = self._restaurant(request, restaurant_id, write=True)
        serializer = RestaurantTableSerializer(
            data=request.data, context={"restaurant": restaurant}
        )
        serializer.is_valid(raise_exception=True)
        table = create_table(restaurant=restaurant, **serializer.validated_data)
        return Response(RestaurantTableSerializer(table).data, status=status.HTTP_201_CREATED)

    @staticmethod
    def _restaurant(request, restaurant_id, write=False):
        restaurant = restaurant_for_table_access(
            restaurant_id=restaurant_id, user=request.user, write=write
        )
        if restaurant is None:
            from rest_framework.exceptions import NotFound

            raise NotFound()
        return restaurant


class RestaurantTableDetailView(RestaurantTablesView):
    # Only the detail handlers below accept table_id; inherited list handlers must not be routed.
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get(self, request, restaurant_id, table_id):
        return Response(
            RestaurantTableSerializer(self._table(request, restaurant_id, table_id)).data
        )

    def patch(self, request, restaurant_id, table_id):
        table = self._table(request, restaurant_id, table_id, write=True)
        serializer = RestaurantTableSerializer(
            table, data=request.data, partial=True, context={"restaurant": table.restaurant}
        )
        serializer.is_valid(raise_exception=True)
        return Response(
            RestaurantTableSerializer(update_table(table=table, **serializer.validated_data)).data
        )

    def delete(self, request, restaurant_id, table_id):
        delete_table(table=self._table(request, restaurant_id, table_id, write=True))
        return Response(status=status.HTTP_204_NO_CONTENT)

    def _table(self, request, restaurant_id, table_id, write=False):
        restaurant = self._restaurant(request, restaurant_id, write=write)
        table = table_for_restaurant(restaurant=restaurant, table_id=table_id)
        if table is None:
            from rest_framework.exceptions import NotFound

            raise NotFound()
        return table


@require_GET
def restaurant_cover_image(request, restaurant_id):
    """The uploaded cover photo. Public, like the listing it illustrates; the URL carries a
    version, so browsers may cache it for good."""
    cover = RestaurantCover.objects.filter(restaurant_id=restaurant_id).first()
    if cover is None:
        raise Http404()
    response = HttpResponse(bytes(cover.data), content_type=cover.content_type)
    response["Cache-Control"] = "public, max-age=31536000, immutable"
    response["Content-Disposition"] = "inline"
    return response
