from django.urls import path

from .views import ContactMessageView, PlatformStatusView

urlpatterns = [
    path("status/", PlatformStatusView.as_view(), name="platform-status"),
    path("contact/", ContactMessageView.as_view(), name="platform-contact"),
]
