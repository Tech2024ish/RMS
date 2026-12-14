from django.urls import path

from . import views

urlpatterns = [
    path("users/", views.UsersView.as_view(), name="admin-users"),
    path("users/<int:user_id>/", views.UserDetailView.as_view(), name="admin-user-detail"),
    path("restaurants/", views.RestaurantsView.as_view(), name="admin-restaurants"),
    path(
        "restaurants/<int:restaurant_id>/",
        views.RestaurantDetailView.as_view(),
        name="admin-restaurant-detail",
    ),
    path(
        "restaurants/<int:restaurant_id>/menu/",
        views.RestaurantMenuView.as_view(),
        name="admin-restaurant-menu",
    ),
    path(
        "menu-categories/<int:category_id>/",
        views.MenuCategoryDetailView.as_view(),
        name="admin-menu-category-detail",
    ),
    path("menu-items/<int:item_id>/", views.MenuItemDetailView.as_view(), name="admin-menu-item"),
    path("reviews/", views.ReviewsView.as_view(), name="admin-reviews"),
    path("reviews/<int:review_id>/", views.ReviewDetailView.as_view(), name="admin-review-detail"),
    path("memberships/", views.MembershipsView.as_view(), name="admin-memberships"),
    path(
        "memberships/<int:membership_id>/",
        views.MembershipDetailView.as_view(),
        name="admin-membership-detail",
    ),
    path("orders/", views.OrdersView.as_view(), name="admin-orders"),
    path("payments/", views.PaymentsView.as_view(), name="admin-payments"),
    path("refunds/", views.RefundsView.as_view(), name="admin-refunds"),
    path("reservations/", views.ReservationsView.as_view(), name="admin-reservations"),
    path("audit-events/", views.AuditEventsView.as_view(), name="admin-audit-events"),
    path("security-events/", views.SecurityEventsView.as_view(), name="admin-security-events"),
    path(
        "security-events/<int:event_id>/",
        views.SecurityEventDetailView.as_view(),
        name="admin-security-event-detail",
    ),
    path("messages/", views.ContactMessagesView.as_view(), name="admin-messages"),
    path(
        "messages/<int:message_id>/",
        views.ContactMessageDetailView.as_view(),
        name="admin-message-detail",
    ),
    path("settings/", views.PlatformSettingsView.as_view(), name="admin-settings"),
    path("health/", views.HealthView.as_view(), name="admin-health"),
]
