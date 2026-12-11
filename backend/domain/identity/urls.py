from django.urls import path

from .views import (
    ChangePasswordView,
    EmailTokenObtainPairView,
    EmailVerificationCodeView,
    EmailVerificationConfirmView,
    EmailVerificationRequestView,
    EmailVerificationResendView,
    GoogleSignInView,
    LogoutView,
    MeView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    PreferencesView,
    RegisterView,
    RevokeSessionsView,
    SecureTokenRefreshView,
    TwoFactorDisableView,
    TwoFactorEnableView,
    TwoFactorSetupView,
)

urlpatterns = [
    path("register/", RegisterView.as_view(), name="register"),
    path("token/", EmailTokenObtainPairView.as_view(), name="token-obtain-pair"),
    path("google/", GoogleSignInView.as_view(), name="google-sign-in"),
    path("token/refresh/", SecureTokenRefreshView.as_view(), name="token-refresh"),
    path("me/", MeView.as_view(), name="me"),
    path("me/preferences/", PreferencesView.as_view(), name="me-preferences"),
    path("logout/", LogoutView.as_view(), name="logout"),
    path("change-password/", ChangePasswordView.as_view(), name="change-password"),
    path("sessions/revoke/", RevokeSessionsView.as_view(), name="sessions-revoke"),
    path(
        "verify-email/request/",
        EmailVerificationRequestView.as_view(),
        name="verify-email-request",
    ),
    path("verify-email/code/", EmailVerificationCodeView.as_view(), name="verify-email-code"),
    path("verify-email/resend/", EmailVerificationResendView.as_view(), name="verify-email-resend"),
    path(
        "verify-email/confirm/",
        EmailVerificationConfirmView.as_view(),
        name="verify-email-confirm",
    ),
    path("2fa/setup/", TwoFactorSetupView.as_view(), name="two-factor-setup"),
    path("2fa/enable/", TwoFactorEnableView.as_view(), name="two-factor-enable"),
    path("2fa/disable/", TwoFactorDisableView.as_view(), name="two-factor-disable"),
    path(
        "password-reset/request/", PasswordResetRequestView.as_view(), name="password-reset-request"
    ),
    path(
        "password-reset/confirm/", PasswordResetConfirmView.as_view(), name="password-reset-confirm"
    ),
]
