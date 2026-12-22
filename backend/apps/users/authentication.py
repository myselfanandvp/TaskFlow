from rest_framework.authentication import CSRFCheck
from rest_framework.exceptions import PermissionDenied
from rest_framework_simplejwt.authentication import JWTAuthentication


def enforce_csrf(request):
    check = CSRFCheck(lambda request: None)
    check.process_request(request)
    reason = check.process_view(request, None, (), {})
    if reason:
        raise PermissionDenied(f"CSRF Failed: {reason}")


class CookieJWTAuthentication(JWTAuthentication):
    """Authenticate access tokens from HttpOnly cookies and require CSRF on writes."""

    cookie_name = "access_token"

    def authenticate(self, request):
        raw_token = request.COOKIES.get(self.cookie_name)
        if raw_token is None:
            return super().authenticate(request)

        validated_token = self.get_validated_token(raw_token.encode("utf-8"))
        user = self.get_user(validated_token)
        if request.method not in ("GET", "HEAD", "OPTIONS", "TRACE"):
            enforce_csrf(request)
        return user, validated_token
