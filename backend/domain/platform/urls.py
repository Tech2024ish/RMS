from django.urls import path

from .views import PlatformStatusView

urlpatterns = [path("status/", PlatformStatusView.as_view(), name="platform-status")]
