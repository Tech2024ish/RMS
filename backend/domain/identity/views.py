from infrastructure.authentication import google
from rest_framework import status
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from domain.platform.services import (
    check_admin_device,
    client_ip,
    record_failed_login,
    record_token_reuse,
)

from .constants import preferences_for
from .exceptions import GoogleSignInRefused, InvalidOneTimeCodeError, OneTimeCodeRequired
from .models import User
from .serializers import (
    ChangePasswordSerializer,
    DisableTwoFactorSerializer,
    EmailTokenObtainPairSerializer,
    EmailVerificationConfirmSerializer,
    GoogleSignInSerializer,
    LogoutSerializer,
    OneTimeCodeSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    PreferencesSerializer,
    ProfileUpdateSerializer,
    RegistrationSerializer,
    UserSerializer,
)
from .services import (
    change_password,
    confirm_email_verification,
    confirm_password_reset,
    disable_two_factor,
    enable_two_factor,
    logout,
    register_user,
    request_email_verification,
    request_password_reset,
    revoke_other_sessions,
    sign_in_with_google,
    start_two_factor_setup,
    update_preferences,
    update_profile,
)


class EmailTokenObtainPairView(TokenObtainPairView):
    serializer_class = EmailTokenObtainPairSerializer

    def post(self, request, *args, **kwargs):
        try:
            response = super().post(request, *args, **kwargs)
        except AuthenticationFailed:
            # Outside the sign-in transaction, so the record survives the refusal.
            record_failed_login(email=request.data.get("email"), ip_address=client_ip(request))
            raise
        user = User.objects.filter(email=str(request.data.get("email", "")).strip().lower()).first()
        if user is not None:
            check_admin_device(
                user=user,
                ip_address=client_ip(request),
                user_agent=request.META.get("HTTP_USER_AGENT", ""),
            )
        return response


class GoogleSignInView(APIView):
    """POST /auth/google/: "Continue with Google" for sign-in and sign-up alike.

    Body: {credential, otp?}. Returns the same token pair as /auth/token/, plus the user
    and `created` (true when this call opened the account).
    """

    permission_classes = [AllowAny]
    authentication_classes: list = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "google_sign_in"

    def post(self, request):
        serializer = GoogleSignInSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            identity = google.verify_id_token(serializer.validated_data["credential"])
        except google.GoogleSignInUnavailable as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        except google.GoogleSignInError as exc:
            return Response({"credential": [str(exc)]}, status=status.HTTP_400_BAD_REQUEST)
        try:
            user, created, tokens = sign_in_with_google(
                identity=identity, otp=serializer.validated_data.get("otp", "").strip()
            )
        except (OneTimeCodeRequired, InvalidOneTimeCodeError) as exc:
            return Response({"otp": [str(exc)]}, status=status.HTTP_400_BAD_REQUEST)
        except GoogleSignInRefused as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        return Response(
            {**tokens, "created": created, "user": UserSerializer(user).data},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class SecureTokenRefreshView(TokenRefreshView):
    """Token refresh that reports a revoked (blacklisted) token being presented again."""

    def post(self, request, *args, **kwargs):
        try:
            return super().post(request, *args, **kwargs)
        except InvalidToken:
            try:
                token = RefreshToken(str(request.data.get("refresh", "")), verify=False)
                revoked = BlacklistedToken.objects.filter(token__jti=token["jti"]).exists()
            except (TokenError, KeyError):
                revoked = False
            if revoked:
                record_token_reuse(user_id=token.get("user_id"), ip_address=client_ip(request))
            raise


class RegisterView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = RegistrationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = register_user(**serializer.validated_data)
        return Response(UserSerializer(user).data, status=status.HTTP_201_CREATED)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user).data)

    def patch(self, request):
        serializer = ProfileUpdateSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = update_profile(user=request.user, **serializer.validated_data)
        return Response(UserSerializer(user).data)


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = LogoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            refresh = serializer.validated_data["refresh"]
            if str(RefreshToken(refresh)["user_id"]) != str(request.user.pk):
                return Response(
                    {"detail": "Invalid or expired refresh token."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            logout(refresh_token=refresh, actor=request.user)
        except TokenError:
            return Response(
                {"detail": "Invalid or expired refresh token."}, status=status.HTTP_400_BAD_REQUEST
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        change_password(user=request.user, **serializer.validated_data)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PasswordResetRequestView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        request_password_reset(**serializer.validated_data)
        return Response({"detail": "If the account exists, reset instructions have been sent."})


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        confirm_password_reset(
            user=serializer.validated_data["user"],
            token=serializer.validated_data["token"],
            new_password=serializer.validated_data["new_password"],
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class RevokeSessionsView(APIView):
    """Signs out every other browser and device; this one gets fresh tokens."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        return Response(revoke_other_sessions(user=request.user))


class EmailVerificationRequestView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        request_email_verification(user=request.user)
        return Response({"detail": "We sent a new confirmation link to your email."})


class EmailVerificationConfirmView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = EmailVerificationConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = confirm_email_verification(
            user=serializer.validated_data["user"], token=serializer.validated_data["token"]
        )
        return Response(UserSerializer(user).data)


class TwoFactorSetupView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        return Response(start_two_factor_setup(user=request.user))


class TwoFactorEnableView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = OneTimeCodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        enable_two_factor(user=request.user, code=serializer.validated_data["code"])
        return Response(UserSerializer(request.user).data)


class TwoFactorDisableView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = DisableTwoFactorSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        disable_two_factor(user=request.user, **serializer.validated_data)
        return Response(UserSerializer(request.user).data)


class PreferencesView(APIView):
    """GET or PATCH the interface language, favourite cuisines and notification choices."""

    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "patch", "head", "options"]

    def get(self, request):
        return Response(preferences_for(request.user))

    def patch(self, request):
        serializer = PreferencesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(update_preferences(user=request.user, **serializer.validated_data))
