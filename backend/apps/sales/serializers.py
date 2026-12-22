from django.db import transaction
from rest_framework import serializers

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


class LeadSourceSerializer(serializers.ModelSerializer):
    class Meta:
        model = LeadSource
        fields = "__all__"


class PipelineSerializer(serializers.ModelSerializer):
    stage_count = serializers.IntegerField(read_only=True)
    lead_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Pipeline
        fields = "__all__"
        read_only_fields = ("created_at",)


class PipelineStageSerializer(serializers.ModelSerializer):
    class Meta:
        model = PipelineStage
        fields = "__all__"


class MarketingCampaignSerializer(serializers.ModelSerializer):
    class Meta:
        model = MarketingCampaign
        fields = "__all__"


class LeadCustomerInputSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150)
    email = serializers.EmailField(required=False, allow_blank=True)
    college = serializers.CharField(max_length=255, required=False, allow_blank=True)


class LeadSerializer(serializers.ModelSerializer):
    customer = serializers.PrimaryKeyRelatedField(
        queryset=Customer.objects.all(), required=False
    )
    customer_data = LeadCustomerInputSerializer(write_only=True, required=False)
    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    customer_email = serializers.EmailField(source="customer.email", read_only=True)
    customer_college = serializers.CharField(source="customer.college", read_only=True)
    stage_name = serializers.CharField(source="stage.name", read_only=True)
    source_name = serializers.CharField(source="source.name", read_only=True, default="")
    assigned_to_name = serializers.SerializerMethodField()
    pipeline_name = serializers.CharField(source="pipeline.name", read_only=True)

    class Meta:
        model = Lead
        fields = "__all__"

    def validate(self, attrs):
        if not self.instance and not attrs.get("customer") and not attrs.get("customer_data"):
            raise serializers.ValidationError(
                {"customer_data": "Provide a customer ID or customer details."}
            )
        if attrs.get("customer") and attrs.get("customer_data"):
            raise serializers.ValidationError(
                {"customer_data": "Use either customer ID or customer details."}
            )
        stage = attrs.get("stage", getattr(self.instance, "stage", None))
        source = attrs.get("source", getattr(self.instance, "source", None))
        pipeline = attrs.get("pipeline", getattr(self.instance, "pipeline", None))
        if pipeline is None and stage is not None:
            pipeline = stage.pipeline
        if source and source.pipeline_id:
            if pipeline and pipeline.pk != source.pipeline_id:
                raise serializers.ValidationError({"pipeline": "Pipeline does not match this lead source."})
            pipeline = source.pipeline
        if stage and pipeline and stage.pipeline_id != pipeline.pk:
            raise serializers.ValidationError({"stage": "Stage must belong to the selected pipeline."})
        if pipeline is None:
            raise serializers.ValidationError({"pipeline": "Select a pipeline through its stage or lead source."})
        attrs["pipeline"] = pipeline
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        customer_data = validated_data.pop("customer_data", None)
        if customer_data:
            user = getattr(self.context.get("request"), "user", None)
            validated_data["customer"] = Customer.objects.create(created_by=user, **customer_data)
        return super().create(validated_data)

    def get_assigned_to_name(self, obj):
        if not obj.assigned_to_id:
            return "Unassigned"
        return obj.assigned_to.get_full_name() or obj.assigned_to.username


class AssignmentHistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = AssignmentHistory
        fields = "__all__"


class CallLogSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="customer.full_name", read_only=True, default="")
    handler_name = serializers.SerializerMethodField()

    class Meta:
        model = CallLog
        fields = (
            "id", "customer", "lead", "handled_by", "phone_number", "normalized_phone",
            "direction", "status", "started_at", "answered_at", "ended_at",
            "duration_seconds", "provider", "provider_call_id", "created_at",
            "customer_name", "handler_name",
        )
        read_only_fields = fields

    def get_handler_name(self, obj):
        if not obj.handled_by_id:
            return ""
        return obj.handled_by.get_full_name() or obj.handled_by.username


class CallNotificationSerializer(serializers.ModelSerializer):
    phone_number = serializers.CharField(source="call.phone_number", read_only=True)
    customer_id = serializers.IntegerField(source="call.customer_id", read_only=True)
    customer_name = serializers.SerializerMethodField()
    call_status = serializers.CharField(source="call.status", read_only=True)
    started_at = serializers.DateTimeField(source="call.started_at", read_only=True)

    class Meta:
        model = CallNotification
        fields = ("id", "call", "phone_number", "customer_id", "customer_name", "call_status", "started_at", "read_at", "dismissed_at", "created_at")
        read_only_fields = fields

    def get_customer_name(self, obj):
        return obj.call.customer.full_name if obj.call.customer_id else "New Customer"


class InteractionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Interaction
        fields = "__all__"


class FollowUpSerializer(serializers.ModelSerializer):
    class Meta:
        model = FollowUp
        fields = "__all__"
        read_only_fields = ("id", "created_by", "created_at", "updated_at", "completed_at")


class CustomerMergeHistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerMergeHistory
        fields = "__all__"


class TeamSerializer(serializers.ModelSerializer):
    class Meta:
        model = Team
        fields = "__all__"
