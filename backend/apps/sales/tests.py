from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import RequestFactory, TestCase, override_settings
from django.utils import timezone
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from rest_framework.test import APIClient
from twilio.request_validator import RequestValidator

from apps.customers.models import Customer, CustomerContact
from apps.customers.phone import normalize_phone
from apps.sales.models import (
    AssignmentHistory,
    CallLog,
    CallNotification,
    Interaction,
    Lead,
    LeadSource,
    Pipeline,
    PipelineStage,
)
from apps.sales.serializers import LeadSerializer
from apps.sales.services import create_missed_call_notifications
from apps.sales.telephony import valid_twilio_request


class CRMModelTests(TestCase):
    def setUp(self):
        self.officer_a = get_user_model().objects.create_user(
            username="officer-a", email="officer-a@example.test"
        )
        self.officer_b = get_user_model().objects.create_user(
            username="officer-b", email="officer-b@example.test"
        )
        self.pipeline = Pipeline.objects.get(name="General")
        self.stage_new = PipelineStage.objects.create(name="New", pipeline=self.pipeline, order=1)
        self.stage_followup = PipelineStage.objects.create(name="Follow-up", pipeline=self.pipeline, order=2)
        self.source = LeadSource.objects.create(name="Meta Ads")
        self.customer = Customer.objects.create(full_name="A Customer")

    def test_customer_can_have_multiple_independent_leads(self):
        first = Lead.objects.create(
            customer=self.customer,
            source=self.source,
            pipeline=self.pipeline,
            stage=self.stage_new,
            assigned_to=self.officer_a,
            title="Course enquiry",
            first_contact_at=timezone.now(),
        )
        second = Lead.objects.create(
            customer=self.customer,
            pipeline=self.pipeline,
            stage=self.stage_followup,
            assigned_to=self.officer_b,
            title="Accommodation enquiry",
            first_contact_at=timezone.now(),
        )

        self.assertEqual(self.customer.leads.count(), 2)
        self.assertNotEqual(first.stage_id, second.stage_id)
        self.assertEqual(first.source, self.source)
        self.assertIsNone(second.source)

    def test_shared_phone_number_does_not_force_customer_merge(self):
        other = Customer.objects.create(full_name="Another Customer")
        for customer in (self.customer, other):
            CustomerContact.objects.create(
                customer=customer,
                contact_type=CustomerContact.Type.PHONE,
                value="+15551234567",
                normalized_value="+15551234567",
            )

        matches = CustomerContact.objects.filter(
            contact_type=CustomerContact.Type.PHONE,
            normalized_value="+15551234567",
        )
        self.assertEqual(matches.count(), 2)

    def test_reassignment_keeps_interaction_and_assignment_history(self):
        lead = Lead.objects.create(
            customer=self.customer,
            source=self.source,
            pipeline=self.pipeline,
            stage=self.stage_new,
            assigned_to=self.officer_b,
            first_contact_at=timezone.now(),
        )
        interaction = Interaction.objects.create(
            customer=self.customer,
            lead=lead,
            created_by=self.officer_a,
            interaction_type=Interaction.InteractionType.CALL,
            direction=Interaction.Direction.INBOUND,
            summary="Customer returned the call",
            occurred_at=timezone.now(),
        )
        AssignmentHistory.objects.create(
            lead=lead,
            assigned_to=self.officer_a,
            assigned_at=timezone.now(),
            reason="Initial assignment",
        )
        AssignmentHistory.objects.create(
            lead=lead,
            assigned_to=self.officer_b,
            assigned_by=self.officer_a,
            assigned_at=timezone.now(),
            reason="Reassigned",
        )

        self.assertEqual(lead.interactions.get(pk=interaction.pk), interaction)
        self.assertEqual(lead.assignment_history.count(), 2)
        self.assertEqual(lead.assigned_to, self.officer_b)

    def test_call_summary_counts_duration_and_returns_latest_handler(self):
        older_call = CallLog.objects.create(
            customer=self.customer,
            handled_by=self.officer_a,
            phone_number="+15551234567",
            normalized_phone="+15551234567",
            status=CallLog.Status.ANSWERED,
            started_at=timezone.now() - timedelta(days=1),
            duration_seconds=90,
        )
        latest_call = CallLog.objects.create(
            customer=self.customer,
            handled_by=self.officer_b,
            phone_number="+15551234567",
            normalized_phone="+15551234567",
            status=CallLog.Status.ANSWERED,
            started_at=timezone.now(),
            duration_seconds=120,
        )

        summary = CallLog.objects.customer_summary(self.customer)

        self.assertEqual(summary["call_count"], 2)
        self.assertEqual(summary["total_duration_seconds"], 210)
        self.assertEqual(summary["latest_call"], latest_call)
        self.assertEqual(summary["latest_call"].handled_by, self.officer_b)
        self.assertEqual(
            list(CallLog.objects.for_customer(self.customer)),
            [latest_call, older_call],
        )

    def test_phone_normalization_outputs_e164(self):
        self.assertEqual(normalize_phone("(415) 555-2671"), "+14155552671")

    def test_django_superuser_has_full_crm_access_even_with_sales_rep_role(self):
        lead = Lead.objects.create(
            customer=self.customer,
            pipeline=self.pipeline,
            stage=self.stage_new,
            assigned_to=self.officer_a,
            first_contact_at=timezone.now(),
        )
        superuser = get_user_model().objects.create_superuser(
            username="root-operator",
            email="root-operator@example.test",
            password="safe-test-password",
            role="SALES_REP",
        )
        client = APIClient()
        client.force_authenticate(superuser)

        leads = client.get("/api/leads/")
        pipeline = client.post("/api/pipelines/", {"name": "Managed by superuser"})
        current_user = client.get("/api/auth/me/")

        self.assertEqual(leads.status_code, 200)
        self.assertIn(lead.pk, [row["id"] for row in leads.data["results"]])
        self.assertEqual(pipeline.status_code, 201)
        self.assertTrue(current_user.data["user"]["is_superuser"])

        second_pipeline = Pipeline.objects.create(name="Second pipeline")
        second_stage = PipelineStage.objects.create(name="New", pipeline=second_pipeline)
        response = client.post("/api/leads/", {
            "customer": self.customer.pk,
            "pipeline": second_pipeline.pk,
            "stage": second_stage.pk,
            "first_contact_at": timezone.now().isoformat(),
        })
        self.assertEqual(response.status_code, 201)

    def test_django_superuser_can_take_over_a_claimed_call(self):
        call = CallLog.objects.create(
            handled_by=self.officer_a,
            phone_number="+15551234567",
            normalized_phone="+15551234567",
            direction=CallLog.Direction.INCOMING,
            status=CallLog.Status.RINGING,
            started_at=timezone.now(),
            provider_call_id="CA-superuser-takeover",
        )
        superuser = get_user_model().objects.create_superuser(
            username="root-call-operator",
            email="root-call-operator@example.test",
            password="safe-test-password",
            role="SALES_REP",
        )
        client = APIClient()
        client.force_authenticate(superuser)

        response = client.post(
            f"/api/telephony/calls/{call.provider_call_id}/claim/"
        )

        self.assertEqual(response.status_code, 200)
        call.refresh_from_db()
        self.assertEqual(call.handled_by, superuser)

    def test_lead_stage_must_belong_to_selected_pipeline(self):
        other_pipeline = Pipeline.objects.create(name="YouTube Ads")
        other_stage = PipelineStage.objects.create(name="New", pipeline=other_pipeline)
        serializer = LeadSerializer(data={
            "customer": self.customer.pk,
            "pipeline": self.pipeline.pk,
            "stage": other_stage.pk,
            "first_contact_at": timezone.now().isoformat(),
        })
        self.assertFalse(serializer.is_valid())
        self.assertIn("stage", serializer.errors)

    def test_missed_notification_creation_is_idempotent(self):
        call = CallLog.objects.create(
            phone_number="+15551234567",
            normalized_phone="+15551234567",
            direction=CallLog.Direction.INCOMING,
            status=CallLog.Status.NO_ANSWER,
            started_at=timezone.now(),
            provider_call_id="CA-idempotent",
        )
        create_missed_call_notifications(call)
        create_missed_call_notifications(call)
        self.assertEqual(CallNotification.objects.filter(call=call).count(), 2)

    def test_sales_rep_call_log_api_only_returns_their_calls(self):
        own_call = CallLog.objects.create(
            handled_by=self.officer_a,
            phone_number="+15550000001",
            normalized_phone="+15550000001",
            started_at=timezone.now(),
            provider_call_id="CA-own",
        )
        CallLog.objects.create(
            handled_by=self.officer_b,
            phone_number="+15550000002",
            normalized_phone="+15550000002",
            started_at=timezone.now(),
            provider_call_id="CA-other",
        )
        client = APIClient()
        client.force_authenticate(self.officer_a)
        response = client.get("/api/calls/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["id"] for row in response.data["results"]], [own_call.pk])

    @override_settings(
        TWILIO_AUTH_TOKEN="test-token",
        TWILIO_ACCOUNT_SID="test-account",
        TWILIO_API_KEY_SID="test-key",
        TWILIO_API_KEY_SECRET="test-secret",
        TWILIO_PHONE_NUMBER="+15550000000",
        TWILIO_WEBHOOK_BASE_URL="",
    )
    def test_incoming_and_missed_webhooks_are_idempotent(self):
        client = APIClient()
        validator = RequestValidator("test-token")
        incoming_url = "http://testserver/api/telephony/incoming/"
        incoming_data = {"From": "+15551234567", "CallSid": "CA-webhook-test"}
        incoming_signature = validator.compute_signature(incoming_url, incoming_data)
        first = client.post(incoming_url, incoming_data, HTTP_X_TWILIO_SIGNATURE=incoming_signature)
        repeated = client.post(incoming_url, incoming_data, HTTP_X_TWILIO_SIGNATURE=incoming_signature)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(repeated.status_code, 200)
        self.assertEqual(CallLog.objects.filter(provider_call_id="CA-webhook-test").count(), 1)

        status_url = "http://testserver/api/telephony/status/"
        status_data = {"CallSid": "CA-webhook-test", "DialCallStatus": "no-answer"}
        status_signature = validator.compute_signature(status_url, status_data)
        client.post(status_url, status_data, HTTP_X_TWILIO_SIGNATURE=status_signature)
        client.post(status_url, status_data, HTTP_X_TWILIO_SIGNATURE=status_signature)
        call = CallLog.objects.get(provider_call_id="CA-webhook-test")
        self.assertEqual(call.status, CallLog.Status.NO_ANSWER)
        self.assertEqual(call.notifications.count(), 2)

    def test_twilio_signature_bypass_is_debug_only(self):
        request = RequestFactory().post("/api/telephony/incoming/", {})
        with override_settings(
            DEBUG=True,
            TWILIO_SKIP_SIGNATURE_CHECK=True,
            TWILIO_AUTH_TOKEN="test-token",
        ):
            with self.assertLogs("apps.sales.telephony", level="WARNING") as logs:
                self.assertTrue(valid_twilio_request(request))
            self.assertIn(
                "Bypassing Twilio signature check (DEBUG/dev only)",
                logs.output[0],
            )

        with override_settings(
            DEBUG=False,
            TWILIO_SKIP_SIGNATURE_CHECK=True,
            TWILIO_AUTH_TOKEN="test-token",
        ):
            self.assertFalse(valid_twilio_request(request))

    def test_notification_rest_is_recipient_scoped_and_supports_read_dismiss(self):
        call = CallLog.objects.create(
            phone_number="+15551234567",
            normalized_phone="+15551234567",
            started_at=timezone.now(),
            provider_call_id="CA-notification-api",
        )
        own = CallNotification.objects.create(call=call, recipient=self.officer_a)
        CallNotification.objects.create(call=call, recipient=self.officer_b)
        client = APIClient()
        client.force_authenticate(self.officer_a)
        response = client.get("/api/notifications/")
        self.assertEqual([row["id"] for row in response.data["results"]], [own.pk])
        read = client.post(f"/api/notifications/{own.pk}/read/")
        self.assertEqual(read.status_code, 200)
        dismissed = client.post(f"/api/notifications/{own.pk}/dismiss/")
        self.assertEqual(dismissed.status_code, 204)
        self.assertFalse(client.get("/api/notifications/").data["results"])

    def test_channel_event_is_sent_only_to_the_target_user_group(self):
        from apps.sales.services import send_user_event

        layer = get_channel_layer()
        channel = async_to_sync(layer.new_channel)()
        group = f"staff_user_{self.officer_a.pk}"
        async_to_sync(layer.group_add)(group, channel)
        send_user_event(self.officer_a.pk, {"type": "missed_call", "call_id": 123})
        event = async_to_sync(layer.receive)(channel)
        self.assertEqual(event["payload"]["type"], "missed_call")
        self.assertEqual(event["payload"]["call_id"], 123)
        async_to_sync(layer.group_discard)(group, channel)
