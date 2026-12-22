from django.urls import path

from .consumers import StaffEventsConsumer

websocket_urlpatterns = [
    path("ws/crm/", StaffEventsConsumer.as_asgi()),
]
