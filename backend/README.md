# TaskFlow CRM backend

Django 6 + Django REST Framework backend for customers, leads, sales pipelines, follow-ups, calls, notifications, and staff accounts. Realtime events and browser telephony are served over ASGI with Django Channels and Twilio Voice.

## Requirements

- Python 3.14+
- [uv](https://docs.astral.sh/uv/) for dependency management
- Redis (optional locally; required when `DJANGO_DEBUG=false` or for multi-worker deployments)
- Twilio account with a Voice-enabled number (optional for non-voice development)

## Project structure

```
config/             Django settings, URL routing, ASGI/WSGI apps
apps/users/         Custom User model (ADMIN/MANAGER/SALES_REP), cookie JWT auth, permissions, WS auth
apps/customers/     Customer, CustomerContact, CustomerNote, phone normalization
apps/sales/         Pipeline, PipelineStage, LeadSource, MarketingCampaign, Lead, Team,
                    AssignmentHistory, CallLog, CallNotification, Interaction, FollowUp,
                    CustomerMergeHistory, telephony webhooks, Channels consumer
scripts/            Mock Twilio call simulator
```

## Local setup

```sh
cd backend
cp .env.example .env
uv sync
```

Set values in `.env`; Django loads it automatically when settings start. Variables already present in the process environment take precedence. Then run:

```sh
.venv/bin/python manage.py migrate
.venv/bin/daphne -b 0.0.0.0 -p 8000 config.asgi:application
```

Local development uses SQLite and an in-memory Channels layer. Run Daphne so HTTP requests and `/ws/crm/` WebSocket connections both reach the ASGI application. Use Redis for Channels when running multiple workers or deploying.

## Environment settings

| Variable | Required use |
| --- | --- |
| `DJANGO_DEBUG` | `true` locally; set `false` in production |
| `DJANGO_SECRET_KEY` | Required when debug is false; keep private |
| `DJANGO_ALLOWED_HOSTS` | Comma-separated backend hostnames |
| `DATABASE_URL` | Optional PostgreSQL URL; absent means local SQLite |
| `CORS_ALLOWED_ORIGINS` | Comma-separated browser origins |
| `CSRF_TRUSTED_ORIGINS` | Comma-separated trusted browser origins |
| `REDIS_URL` | Required with debug false; Channels Redis backend |
| `PHONE_DEFAULT_REGION` | Region used to normalize national-format phone input; default `US` |
| `TWILIO_ACCOUNT_SID` | Twilio account SID |
| `TWILIO_API_KEY_SID` | API key SID for Voice access tokens |
| `TWILIO_API_KEY_SECRET` | Voice API key secret |
| `TWILIO_AUTH_TOKEN` | Used only on the server to validate Twilio signatures |
| `TWILIO_PHONE_NUMBER` | Business number in E.164 format; also outbound caller ID |
| `TWILIO_WEBHOOK_BASE_URL` | Public HTTPS origin, with no endpoint path or trailing slash |

Use environment variables or a local secret manager. Never put Twilio values in React `VITE_*` variables. The previous settings file had hard-coded credential defaults; they were removed. Rotate the old Twilio credentials and Django secret before any public demo or deployment.

## Pipelines and sources

`Pipeline` owns its stages. `LeadSource.pipeline` maps an acquisition source to its default pipeline. Existing data migrates into a `General` pipeline. Existing sources stay unmapped until a manager assigns them in the Pipelines page; no source names or IDs are guessed. Leads must use a stage from their pipeline, and a mapped source must match that pipeline. An incoming call never changes an existing lead's pipeline.

## API

All routes below use `/api/`. JWTs stay in HttpOnly cookies; unsafe requests need the CSRF cookie and `X-CSRFToken` header.

| Feature | Routes |
| --- | --- |
| Authentication | `/auth/csrf/`, `/auth/login/`, `/auth/me/`, `/auth/refresh/`, `/auth/logout/` |
| Customers and contacts | `/customers/`, `/customer-contacts/`, `/customer-notes/` |
| Leads and pipeline data | `/leads/`, `/pipelines/`, `/pipeline-stages/`, `/lead-sources/`, `/campaigns/` |
| Sales work | `/follow-ups/`, `/interactions/`, `/assignment-history/`, `/teams/` |
| Calls and notifications | `/calls/`, `/notifications/`, `/notifications/<id>/read/`, `/notifications/<id>/dismiss/` |
| Dashboard | `/dashboard/`, `/call-summary/?customer=<id>` |
| Browser Voice | `/telephony/token/`, `/telephony/calls/<sid>/context/`, `/telephony/calls/<sid>/claim/`, `/telephony/calls/<sid>/attach-customer/` |

Lists use page-number pagination with 25 rows per page. Call logs support `search`, `customer`, `direction`, `status`, `since`, and `until` query parameters. Sales reps see assigned/team customer and lead data, their calls, and their missed-call notifications. Managers and admins can see broader CRM data. User account writes and pipeline/reference-data writes are manager/admin only.

## Simulating a Twilio call locally (mocked incoming call)

Use the provided script to send a signed Twilio webhook request to your local backend without a real phone call. This lets you test the incoming call popup, caller identification, notifications, and call lifecycle.

Prerequisites:
- Backend running via Daphne on `http://127.0.0.1:8000` (default `--target`).
- `TWILIO_AUTH_TOKEN` set in `backend/.env` (used to sign the webhook).
- A browser session logged in to the CRM so the incoming call can be delivered to the right user.

From the `backend/` directory, simulate an incoming call from `+918848075232`:

```sh
cd /home/anand/Projects/TaskFlow/backend
.venv/bin/python scripts/simulate_twilio_call.py --from +918848075232
```

The script prints the generated `CallSid` and the next command. To complete that call and trigger the status callback / missed-call flow:

```sh
.venv/bin/python scripts/simulate_twilio_call.py --event status --call-sid CA-demo-... --status completed --duration 45
```

Other useful options:

```sh
# Simulate a missed/answered/busy call instead
.venv/bin/python scripts/simulate_twilio_call.py --event status --call-sid CA-demo-... --status no-answer

# Send to a different host or explicit signature base
.venv/bin/python scripts/simulate_twilio_call.py --from +918848075232 --target http://127.0.0.1:8000 --signature-base http://127.0.0.1:8000
```

Available `--event` values: `incoming` (default) and `status`. Available `--status` values: `answered`, `in-progress`, `completed`, `busy`, `canceled`, `no-answer`, `failed`. The signature base defaults to `TWILIO_WEBHOOK_BASE_URL` if set, otherwise `--target`. Ensure the value matches the URL Twilio would call so signature validation succeeds (or set `TWILIO_SKIP_SIGNATURE_CHECK=true` for local debugging only).

## Twilio incoming and outgoing calls

1. Expose port 8000 with an HTTPS tunnel. Set `TWILIO_WEBHOOK_BASE_URL` to the tunnel's exact public origin (for example, `https://example.ngrok-free.app`, with no path or trailing slash), and add its hostname to `DJANGO_ALLOWED_HOSTS`.
2. In Twilio, set the business number's incoming Voice webhook to `https://<public-origin>/api/telephony/incoming/` with HTTP POST.
3. Set the required Twilio credentials in the backend environment and restart Django.
4. Sign in to the CRM in a browser with microphone access, then call the business number from a phone to test inbound ringing and caller identification.

Incoming Twilio webhooks identify callers server-side and update `CallLog` idempotently by Twilio Call SID. Browser clients receive calls through user-specific Twilio identities using an incoming-only Voice token. No-answer/busy outcomes create per-user persisted notifications; the authenticated WebSocket at `/ws/crm/` pushes events, and `/api/notifications/` restores them after reconnect. Server credentials never reach the browser.

If Twilio reports that the webhook URL is unreachable and Django logs `Invalid Twilio signature.` with status 403, check that the business number's webhook is exactly `https://<current-tunnel-host>/api/telephony/incoming/` (POST) and `TWILIO_WEBHOOK_BASE_URL` is exactly `https://<current-tunnel-host>`. Update both after the tunnel hostname changes, then restart Daphne. Keep signature validation enabled. If Django logs `GET /ws/crm/` as a 404, the server was started with WSGI `runserver`; stop it and start `config.asgi:application` with the Daphne command above.

The project has no call-recording model or recording endpoint, so recording availability is not displayed. Real PSTN calling cannot be verified without valid Twilio account setup and a reachable public webhook.

## Checks

```sh
.venv/bin/python manage.py check
.venv/bin/python manage.py makemigrations --check --dry-run
.venv/bin/python manage.py test
```
