"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.1/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.customers.views import (
    CustomerContactViewSet,
    CustomerNoteViewSet,
    CustomerViewSet,
)
from apps.sales.views import (
    AssignmentHistoryViewSet,
    CallLogViewSet,
    CallNotificationViewSet,
    CustomerCallSummaryView,
    CustomerMergeHistoryViewSet,
    DashboardView,
    FollowUpViewSet,
    InteractionViewSet,
    LeadSourceViewSet,
    LeadViewSet,
    MarketingCampaignViewSet,
    PipelineStageViewSet,
    PipelineViewSet,
    TeamViewSet,
)
from apps.users.views import UserViewSet
from apps.users.auth_views import CurrentUserView, csrf_token, login, logout, refresh
from apps.sales.telephony import attach_call_customer, call_context, call_status, claim_call, incoming_call, voice_token

router = DefaultRouter()
router.register("customers", CustomerViewSet)
router.register("customer-contacts", CustomerContactViewSet)
router.register("customer-notes", CustomerNoteViewSet)
router.register("leads", LeadViewSet)
router.register("lead-sources", LeadSourceViewSet)
router.register("pipeline-stages", PipelineStageViewSet)
router.register("pipelines", PipelineViewSet)
router.register("campaigns", MarketingCampaignViewSet)
router.register("assignment-history", AssignmentHistoryViewSet)
router.register("calls", CallLogViewSet)
router.register("notifications", CallNotificationViewSet, basename="notification")
router.register("interactions", InteractionViewSet)
router.register("follow-ups", FollowUpViewSet)
router.register("customer-merges", CustomerMergeHistoryViewSet)
router.register("teams", TeamViewSet)
router.register("users", UserViewSet)

urlpatterns = [
    path('admin/', admin.site.urls),
    path("api/auth/csrf/", csrf_token, name="api-auth-csrf"),
    path("api/auth/login/", login, name="api-auth-login"),
    path("api/auth/refresh/", refresh, name="api-auth-refresh"),
    path("api/auth/logout/", logout, name="api-auth-logout"),
    path("api/auth/me/", CurrentUserView.as_view(), name="api-auth-me"),
    path("api/telephony/incoming/", incoming_call, name="api-telephony-incoming"),
    path("api/telephony/status/", call_status, name="api-telephony-status"),
    path("api/telephony/token/", voice_token, name="api-telephony-token"),
    path("api/telephony/calls/<str:call_sid>/context/", call_context, name="api-telephony-call-context"),
    path("api/telephony/calls/<str:call_sid>/claim/", claim_call, name="api-telephony-call-claim"),
    path("api/telephony/calls/<str:call_sid>/attach-customer/", attach_call_customer, name="api-telephony-call-attach-customer"),
    path("api/", include(router.urls)),
    path("api/dashboard/", DashboardView.as_view(), name="api-dashboard"),
    path(
        "api/call-summary/",
        CustomerCallSummaryView.as_view(),
        name="api-customer-call-summary",
    ),
]
