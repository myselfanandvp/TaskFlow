from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncMonth
from django.utils import timezone
from rest_framework.decorators import action
from rest_framework import status, viewsets
from rest_framework.filters import SearchFilter
from rest_framework.response import Response
from rest_framework.views import APIView
from apps.users.permissions import ManagersCanWrite

from apps.customers.models import Customer
from .models import (
    AssignmentHistory,
    CallLog,
    CallNotification,
    CustomerMergeHistory,
    FollowUp,
    Interaction,
    Lead,
    LeadSource,
    MarketingCampaign,
    Pipeline,
    PipelineStage,
    Team,
)
from .serializers import (
    AssignmentHistorySerializer,
    CallLogSerializer,
    CallNotificationSerializer,
    CustomerMergeHistorySerializer,
    FollowUpSerializer,
    InteractionSerializer,
    LeadSerializer,
    LeadSourceSerializer,
    MarketingCampaignSerializer,
    PipelineSerializer,
    PipelineStageSerializer,
    TeamSerializer,
)


class LeadSourceViewSet(viewsets.ModelViewSet):
    queryset = LeadSource.objects.all()
    serializer_class = LeadSourceSerializer
    filter_backends = (SearchFilter,)
    search_fields = ("name", "description")
    permission_classes = (ManagersCanWrite,)


class PipelineStageViewSet(viewsets.ModelViewSet):
    queryset = PipelineStage.objects.all()
    serializer_class = PipelineStageSerializer
    filter_backends = (SearchFilter,)
    search_fields = ("name", "description")
    permission_classes = (ManagersCanWrite,)


class MarketingCampaignViewSet(viewsets.ModelViewSet):
    queryset = MarketingCampaign.objects.select_related("source").all()
    serializer_class = MarketingCampaignSerializer
    filter_backends = (SearchFilter,)
    search_fields = ("name", "external_id")
    permission_classes = (ManagersCanWrite,)


class PipelineViewSet(viewsets.ModelViewSet):
    queryset = Pipeline.objects.all()
    serializer_class = PipelineSerializer
    permission_classes = (ManagersCanWrite,)

    def get_queryset(self):
        return Pipeline.objects.annotate(
            stage_count=Count("stages", distinct=True),
            lead_count=Count("leads", distinct=True),
        )


class LeadViewSet(viewsets.ModelViewSet):
    queryset = Lead.objects.select_related(
        "customer", "source", "campaign", "stage", "assigned_to", "team"
    ).all()
    serializer_class = LeadSerializer
    filter_backends = (SearchFilter,)
    search_fields = (
        "title",
        "requirement",
        "customer__full_name",
        "customer__email",
        "customer__college",
    )

    def get_queryset(self):
        queryset = super().get_queryset()
        user = self.request.user
        if user.is_superuser or user.role in {"ADMIN", "MANAGER"}:
            scoped = queryset
        else:
            scoped = queryset.filter(Q(assigned_to=user) | Q(team__members=user)).distinct()
        pipeline = self.request.query_params.get("pipeline")
        source = self.request.query_params.get("source")
        stage = self.request.query_params.get("stage")
        customer = self.request.query_params.get("customer")
        if pipeline:
            scoped = scoped.filter(pipeline_id=pipeline)
        if source:
            scoped = scoped.filter(source_id=source)
        if stage:
            scoped = scoped.filter(stage_id=stage)
        if customer:
            scoped = scoped.filter(customer_id=customer)
        return scoped

    def perform_create(self, serializer):
        user = self.request.user
        if user.role == "SALES_REP" and not user.is_superuser:
            customer = serializer.validated_data.get("customer")
            if customer and not (
                customer.created_by_id == user.pk
                or customer.leads.filter(assigned_to=user).exists()
                or customer.leads.filter(team__members=user).exists()
                or customer.call_logs.filter(handled_by=user).exists()
            ):
                from rest_framework.exceptions import PermissionDenied
                raise PermissionDenied("You cannot create a lead for that customer.")
            serializer.save(assigned_to=user)
        else:
            serializer.save()

    def perform_update(self, serializer):
        user = self.request.user
        if user.role == "SALES_REP" and not user.is_superuser:
            serializer.save(assigned_to=serializer.instance.assigned_to)
        else:
            serializer.save()


class AssignmentHistoryViewSet(viewsets.ModelViewSet):
    queryset = AssignmentHistory.objects.select_related(
        "lead", "assigned_to", "assigned_by"
    ).all()
    serializer_class = AssignmentHistorySerializer
    permission_classes = (ManagersCanWrite,)


class CallLogViewSet(viewsets.ModelViewSet):
    queryset = CallLog.objects.select_related("customer", "handled_by").all()
    serializer_class = CallLogSerializer
    filter_backends = (SearchFilter,)
    search_fields = ("phone_number", "normalized_phone", "customer__full_name")
    http_method_names = ("get", "head", "options")

    def get_queryset(self):
        queryset = super().get_queryset()
        user = self.request.user
        if user.is_superuser or user.role in {"ADMIN", "MANAGER"}:
            scoped = queryset
        else:
            scoped = queryset.filter(
                Q(handled_by=user)
                | Q(customer__created_by=user)
                | Q(customer__leads__assigned_to=user)
                | Q(customer__leads__team__members=user)
            ).distinct()
        for key in ("direction", "status", "customer"):
            value = self.request.query_params.get(key)
            if value:
                scoped = scoped.filter(**{f"{key}_id" if key == "customer" else key: value})
        since = self.request.query_params.get("since")
        until = self.request.query_params.get("until")
        if since:
            scoped = scoped.filter(started_at__date__gte=since)
        if until:
            scoped = scoped.filter(started_at__date__lte=until)
        return scoped


class CallNotificationViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = CallNotificationSerializer

    def get_queryset(self):
        notifications = CallNotification.objects.filter(dismissed_at__isnull=True)
        if not self.request.user.is_superuser:
            notifications = notifications.filter(recipient=self.request.user)
        return notifications.select_related("call", "call__customer", "recipient")

    @action(detail=True, methods=["post"])
    def read(self, request, pk=None):
        notification = self.get_object()
        if notification.read_at is None:
            notification.read_at = timezone.now()
            notification.save(update_fields=["read_at"])
        return Response(self.get_serializer(notification).data)

    @action(detail=True, methods=["post"])
    def dismiss(self, request, pk=None):
        notification = self.get_object()
        if notification.dismissed_at is None:
            notification.dismissed_at = timezone.now()
            notification.save(update_fields=["dismissed_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class InteractionViewSet(viewsets.ModelViewSet):
    queryset = Interaction.objects.select_related(
        "customer", "lead", "call_log", "created_by"
    ).all()
    serializer_class = InteractionSerializer
    filter_backends = (SearchFilter,)
    search_fields = ("subject", "summary", "outcome", "customer__full_name")

    def get_queryset(self):
        queryset = super().get_queryset()
        user = self.request.user
        if user.is_superuser or user.role in {"ADMIN", "MANAGER"}:
            return queryset
        scoped = queryset.filter(Q(created_by=user) | Q(lead__assigned_to=user) | Q(lead__team__members=user)).distinct()
        customer = self.request.query_params.get("customer")
        return scoped.filter(customer_id=customer) if customer else scoped

    def perform_create(self, serializer):
        user = self.request.user
        customer = serializer.validated_data["customer"]
        if user.role == "SALES_REP" and not user.is_superuser and not (
            customer.created_by_id == user.pk
            or customer.leads.filter(assigned_to=user).exists()
            or customer.leads.filter(team__members=user).exists()
            or customer.call_logs.filter(handled_by=user).exists()
        ):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("You cannot record activity for this customer.")
        serializer.save(created_by=user)


class FollowUpViewSet(viewsets.ModelViewSet):
    queryset = FollowUp.objects.select_related(
        "customer", "lead", "related_interaction", "assigned_to", "created_by"
    ).all()
    serializer_class = FollowUpSerializer
    filter_backends = (SearchFilter,)
    search_fields = ("title", "description", "customer__full_name")

    def get_queryset(self):
        queryset = super().get_queryset()
        user = self.request.user
        if user.is_superuser or user.role in {"ADMIN", "MANAGER"}:
            return queryset
        scoped = queryset.filter(
            Q(assigned_to=user) | Q(lead__assigned_to=user) | Q(lead__team__members=user)
        ).distinct()
        customer = self.request.query_params.get("customer")
        return scoped.filter(customer_id=customer) if customer else scoped

    def perform_create(self, serializer):
        user = self.request.user
        if user.role == "SALES_REP" and not user.is_superuser:
            customer = serializer.validated_data["customer"]
            lead = serializer.validated_data.get("lead")
            related = bool(
                customer.leads.filter(assigned_to=user).exists()
                or customer.leads.filter(team__members=user).exists()
                or customer.call_logs.filter(handled_by=user).exists()
            )
            if lead and lead.customer_id != customer.pk:
                from rest_framework.exceptions import ValidationError
                raise ValidationError({"lead": "Lead does not belong to the selected customer."})
            if not related:
                from rest_framework.exceptions import PermissionDenied
                raise PermissionDenied("You cannot create a follow-up for that customer.")
            serializer.save(created_by=user, assigned_to=user)
        else:
            serializer.save(created_by=user)

    def perform_update(self, serializer):
        if self.request.user.role == "SALES_REP" and not self.request.user.is_superuser:
            serializer.save(assigned_to=self.request.user)
        else:
            serializer.save()


class CustomerMergeHistoryViewSet(viewsets.ModelViewSet):
    queryset = CustomerMergeHistory.objects.select_related(
        "source_customer", "target_customer", "merged_by"
    ).all()
    serializer_class = CustomerMergeHistorySerializer
    permission_classes = (ManagersCanWrite,)


class TeamViewSet(viewsets.ModelViewSet):
    queryset = Team.objects.prefetch_related("members").all()
    serializer_class = TeamSerializer
    filter_backends = (SearchFilter,)
    search_fields = ("name",)
    permission_classes = (ManagersCanWrite,)


class DashboardView(APIView):
    def get(self, request):
        leads = Lead.objects.select_related("customer", "stage", "source")
        calls = CallLog.objects.all()
        followups = FollowUp.objects.all()
        customers = Customer.objects.all()
        if request.user.role == "SALES_REP" and not request.user.is_superuser:
            leads = leads.filter(Q(assigned_to=request.user) | Q(team__members=request.user)).distinct()
            calls = calls.filter(
                Q(handled_by=request.user)
                | Q(customer__created_by=request.user)
                | Q(customer__leads__assigned_to=request.user)
                | Q(customer__leads__team__members=request.user)
            ).distinct()
            followups = followups.filter(
                Q(assigned_to=request.user)
                | Q(lead__assigned_to=request.user)
                | Q(lead__team__members=request.user)
            ).distinct()
            customers = customers.filter(
                Q(created_by=request.user)
                |
                Q(leads__assigned_to=request.user)
                | Q(leads__team__members=request.user)
                | Q(call_logs__handled_by=request.user)
            ).distinct()
        total_leads = leads.count()
        won_leads = leads.filter(stage__name__iexact="won").count()
        today = timezone.localdate()
        start = timezone.now() - timedelta(days=183)
        monthly_leads = (
            leads.filter(first_contact_at__gte=start)
            .annotate(month=TruncMonth("first_contact_at"))
            .values("month")
            .annotate(count=Count("id"))
            .order_by("month")
        )
        return Response(
            {
                "total_leads": total_leads,
                "total_customers": customers.count(),
                "pending_followups": followups.filter(status="PENDING").count(),
                "followups_due": followups.filter(status="PENDING", due_at__date__lte=today).count(),
                "calls_today": calls.filter(started_at__date=today).count(),
                "incoming_calls": calls.filter(direction=CallLog.Direction.INCOMING, started_at__date=today).count(),
                "missed_calls": calls.filter(direction=CallLog.Direction.INCOMING, status__in=[CallLog.Status.MISSED, CallLog.Status.BUSY, CallLog.Status.NO_ANSWER], started_at__date=today).count(),
                "new_leads": leads.filter(first_contact_at__date=today).count(),
                "active_leads": leads.exclude(stage__name__iexact="won").count(),
                "pipelines": list(Pipeline.objects.annotate(
                    lead_count=Count("leads", filter=Q(leads__in=leads), distinct=True),
                    stage_count=Count("stages", distinct=True),
                ).values("id", "name", "lead_count", "stage_count").order_by("name")),
                "conversion_rate": round(won_leads / total_leads * 100, 1)
                if total_leads
                else 0,
                "won_leads": won_leads,
                "lead_sources": list(
                    LeadSource.objects.annotate(lead_count=Count("leads", filter=Q(leads__in=leads)))
                    .values("id", "name", "lead_count")
                    .order_by("name")
                ),
                "pipeline": list(
                    PipelineStage.objects.annotate(lead_count=Count("leads", filter=Q(leads__in=leads)))
                    .values("id", "name", "order", "lead_count")
                    .order_by("order", "name")
                ),
                "monthly_leads": [
                    {"month": row["month"].strftime("%Y-%m"), "count": row["count"]}
                    for row in monthly_leads
                ],
            }
        )


class CustomerCallSummaryView(APIView):
    def get(self, request):
        customer_id = request.query_params.get("customer")
        if not customer_id:
            return Response(
                {"detail": "The customer query parameter is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            customer = int(customer_id)
        except ValueError:
            return Response(
                {"detail": "The customer query parameter must be an integer."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if request.user.role == "SALES_REP" and not request.user.is_superuser:
            allowed = Customer.objects.filter(pk=customer).filter(
                Q(created_by=request.user)
                |
                Q(leads__assigned_to=request.user)
                | Q(leads__team__members=request.user)
                | Q(call_logs__handled_by=request.user)
            ).exists()
            if not allowed:
                return Response({"detail": "Customer not found."}, status=status.HTTP_404_NOT_FOUND)
            visible_calls = CallLog.objects.filter(customer_id=customer).filter(
                Q(handled_by=request.user)
                | Q(customer__created_by=request.user)
                | Q(customer__leads__assigned_to=request.user)
                | Q(customer__leads__team__members=request.user)
            ).distinct().select_related("handled_by")
            count = visible_calls.count()
            total_duration = visible_calls.aggregate(total=Sum("duration_seconds"))["total"] or 0
            latest_call = visible_calls.order_by("-started_at", "-pk").first()
            summary = {"call_count": count, "total_duration_seconds": total_duration, "latest_call": latest_call}
        else:
            summary = CallLog.objects.customer_summary(customer)
        return Response(
            {
                "call_count": summary["call_count"],
                "total_duration_seconds": summary["total_duration_seconds"],
                "latest_call": CallLogSerializer(summary["latest_call"]).data
                if summary["latest_call"]
                else None,
            }
        )
