from http.cookies import SimpleCookie

from channels.db import database_sync_to_async
from channels.middleware import BaseMiddleware
from rest_framework_simplejwt.authentication import JWTAuthentication


class CookieJWTWebSocketMiddleware(BaseMiddleware):
    """Authenticate browser sockets with the same HttpOnly JWT access cookie."""

    async def __call__(self, scope, receive, send):
        cookies = SimpleCookie()
        for header, value in scope.get("headers", []):
            if header == b"cookie":
                cookies.load(value.decode("latin1"))
        token = cookies.get("access_token")
        scope["user"] = await self._get_user(token.value if token else None)
        return await super().__call__(scope, receive, send)

    @database_sync_to_async
    def _get_user(self, raw_token):
        if not raw_token:
            from django.contrib.auth.models import AnonymousUser
            return AnonymousUser()
        try:
            auth = JWTAuthentication()
            return auth.get_user(auth.get_validated_token(raw_token.encode("utf-8")))
        except Exception:
            from django.contrib.auth.models import AnonymousUser
            return AnonymousUser()
