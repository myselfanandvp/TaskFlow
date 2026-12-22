# TaskFlow CRM frontend

React 19 + TypeScript + Vite + Redux Toolkit + Tailwind CSS single-page application for the TaskFlow CRM. It talks to the Django REST API and uses the Twilio Voice JavaScript SDK for browser calling.

## Prerequisites

- Node.js (with npm)
- Running backend at `http://localhost:8000` (see `../backend/README.md`)

## Local setup

```sh
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

`.env.local`:

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:8000/api` | Base URL of the Django API |

Never place Twilio secrets or other credentials in `VITE_*` variables; everything prefixed with `VITE_` is shipped to the browser.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite development server (default `http://localhost:5173`) |
| `npm run build` | Run TypeScript checks and produce the production bundle in `dist/` |
| `npm run lint` | Run Oxlint |
| `npm run preview` | Preview the production build |

## Architecture

- `src/main.tsx` — app entry and Redux `Provider`.
- `src/store.tsx` — Redux Toolkit store and async thunks for API calls.
- `src/App.tsx` — layout, navigation, and main pages.
- `src/IncomingCallPanel.tsx` — inbound call popup with caller context and register/attach actions.
- `src/NotificationCenter.tsx` — calls / WebSocket notification handling.
- `src/types.ts` — shared TypeScript types matching API payloads.
- `src/index.css` — Tailwind styles.

Authentication uses HttpOnly cookies plus CSRF protection. The notification center connects to the backend WebSocket at `/ws/crm/` and restores persisted notifications from `/api/notifications/` after reconnecting.

## Pages

- **Dashboard:** live backend counts, pipelines, sources, recent calls and leads.
- **Leads:** customer/source/campaign attribution, pipeline filters, and stage moves constrained to the selected pipeline.
- **Pipelines:** pipeline stages and source mappings; managers can create pipelines/stages and assign sources.
- **Customers:** create/edit customer fields and primary/alternate phone contacts.
- **Call logs:** role-scoped records with direction/status/date/search filters and pagination.
- **Follow-ups:** assigned work and status updates.
- **Campaigns:** campaign attribution records.
- **Staff:** Django superusers manage user roles, account access, superuser access, and team membership.

Incoming calls show the caller match, customer profile, related leads, prior calls, notes, and follow-ups. Unknown callers can be registered and attached to the existing call record. Calls are received and answered in the browser; Django superusers have unrestricted CRM access and are the only users shown the Staff page.

## Checks

```sh
npm run build
npm run lint
```

There is no configured test runner for the frontend.
