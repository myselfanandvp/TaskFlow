# Repository Guidelines

## Project Structure

This repository contains two apps. `backend/` is the Django project: configuration lives in `backend/config/`, and domain apps (`users`, `customers`, `sales`) live in `backend/apps/`. Models, serializers, views, and API routes belong in their matching app or in `config/urls.py`. Backend tests live beside app code in `tests.py`. `frontend/` is a Vite React app: place UI and Redux Toolkit code in `frontend/src/`; static assets live in `frontend/public/` and `frontend/src/assets/`.

## Development and Build Commands

- `cd backend && .venv/bin/python manage.py runserver` starts Django locally.
- `cd backend && .venv/bin/python manage.py check` checks Django configuration.
- `cd backend && .venv/bin/python manage.py test` runs Django tests.
- `cd frontend && npm run dev` starts Vite.
- `cd frontend && npm run build` runs TypeScript checks and creates the production bundle.
- `cd frontend && npm run lint` runs Oxlint.

Run `cd backend && .venv/bin/python manage.py migrate` after adding migrations or enabling database-backed features such as the JWT token blacklist.

## Coding Style

Use four spaces in Python and the existing two-space style in TSX and TypeScript. Keep Django serializers and viewsets with their app. Use PascalCase for React components and Python classes; use camelCase for TypeScript values and snake_case for Python functions and fields. Use Tailwind utility classes for frontend styling, Redux Toolkit async thunks for API calls, and DRF serializers for API payloads. Keep API base URLs configurable through `VITE_API_URL`.

## Testing Guidelines

Use Django `TestCase` in app `tests.py` files for backend behavior. Name test methods `test_<behavior>`. Run `manage.py test` before submitting backend changes. Frontend has no configured test runner; at minimum run `npm run build` and `npm run lint` for frontend changes.

## Commits and Pull Requests

The available history uses a `feat:` prefix. Use concise conventional prefixes such as `feat:`, `fix:`, or `docs:`. PRs should explain the change, list commands run, link related work when applicable, and include screenshots for visible UI changes.

## Security and Configuration

Keep access and refresh tokens in HttpOnly cookies. Preserve CSRF checks on unsafe requests. Configure CORS and CSRF trusted origins for the deployed frontend, use HTTPS so cookies are Secure, and never commit credentials or production secrets.
