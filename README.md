# TaskFlow CRM

TaskFlow is a full-stack customer relationship management (CRM) application for managing customers, leads, sales pipelines, follow-ups, campaigns, and inbound/outbound browser-based phone calls.

- **Backend:** Django 6 + Django REST Framework + Django Channels (ASGI), with SQLite/PostgreSQL storage and Twilio Voice integration.
- **Frontend:** React 19 + TypeScript + Vite + Redux Toolkit + Tailwind CSS.

## Repository layout

```
backend/            Django project and REST/WebSocket API
  config/           Django settings, URLs, ASGI/WSGI entry points
  apps/users/       Custom user model, cookie JWT auth, roles, permissions
  apps/customers/   Customers, contacts, notes
  apps/sales/       Pipelines, leads, calls, follow-ups, telephony, notifications
  scripts/          Twilio call simulation helper
frontend/           React SPA
  src/              App, Redux store, API calls, call panel, notifications
docs/               Architecture and implementation notes
README.md           This file
```

## Features

- Cookie-based JWT authentication (HttpOnly cookies + CSRF protection) with roles: Administrator, Sales Manager, Sales Representative.
- Role-scoped access to customers, leads, calls, follow-ups, and notifications; Django superusers bypass CRM scoping.
- Customers with multiple phone/email/WhatsApp contacts, notes, and merge history.
- Leads with configurable pipelines, pipeline stages, acquisition sources, marketing campaigns, teams, and assignment history.
- Call logging with filtering, pagination, and a customer call summary endpoint.
- Inbound Twilio Voice calls delivered to browsers, with caller identification, caller context popup, claim/attach actions, and missed-call notifications pushed over WebSockets.
- Outbound browser calling via short-lived Twilio Voice access tokens.
- Dashboard with live aggregate metrics.

## Quick start

### Backend

```sh
cd backend
cp .env.example .env
uv sync
.venv/bin/python manage.py migrate
.venv/bin/daphne -b 0.0.0.0 -p 8000 config.asgi:application
```

Use Daphne (not `runserver`) so HTTP and `/ws/crm/` WebSocket traffic both work. See [`backend/README.md`](backend/README.md) for environment variables, Twilio webhook setup, and API details.

### Frontend

```sh
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

The app runs at `http://localhost:5173` and calls the API at `VITE_API_URL` (default `http://localhost:8000/api`). See [`frontend/README.md`](frontend/README.md) for pages and checks.

### Create an admin user

```sh
cd backend
.venv/bin/python manage.py createsuperuser
```

## Configuration and security

- Never commit secrets or `.env` files; use the provided `.env.example` templates.
- Keep Twilio credentials only in backend environment variables, never in `VITE_*` variables.
- Tokens are stored in HttpOnly cookies; unsafe requests require the CSRF cookie and `X-CSRFToken` header.
- Production requires `DJANGO_DEBUG=false`, a strong `DJANGO_SECRET_KEY`, `DATABASE_URL`, `REDIS_URL`, HTTPS-secured cookies, and configured allowed hosts/origins.

## Mocking an incoming call

With the backend running and `TWILIO_AUTH_TOKEN` configured in `backend/.env`, simulate a signed Twilio incoming call from the `backend/` directory:

```sh
cd backend
.venv/bin/python scripts/simulate_twilio_call.py --from +918848075232
```

Use the printed `CallSid` to send a follow-up status event (for example `--event status --call-sid CA-demo-... --status completed`). See [`backend/README.md`](backend/README.md#simulating-a-twilio-call-locally-mocked-incoming-call) for all options.

## Checks

```sh
cd backend && .venv/bin/python manage.py check && .venv/bin/python manage.py test
cd frontend && npm run build && npm run lint
```

## License

MIT — see [LICENSE](LICENSE).
