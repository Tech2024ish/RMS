# RMS (Restaurant Management System)

A Django modular monolith for restaurant operations. It uses Django REST Framework, JWT authentication, PostgreSQL, and explicit domain boundaries. The API covers restaurant/menu management, membership-based access, tables, reservations, orders, internal payments, inventory, audit history, reporting, analytics, and CSV exports.

## Quick start

Copy `.env.example` to `.env`, choose a strong `DJANGO_SECRET_KEY` and `POSTGRES_PASSWORD`, then run:

```bash
docker compose up --build
```

The API is served at `http://localhost:8000/api/v1/`. Health probes are available at `/health/live` and `/health/ready`. Identity endpoints provide email registration, JWT login/refresh, logout revocation, current-user lookup, password changes, and password reset.

For local development, install the `dev` extras and run `python backend/manage.py migrate` followed by `python backend/manage.py runserver`. PostgreSQL connection values are supplied exclusively by environment variables. The Compose setup is for development; use the production settings and Gunicorn image runtime for a deployment.

### Sample data

`docker compose up` fills a new, empty database with three restaurants, their menus, tables, opening hours and stock. The demo accounts get the password in `RMS_DEMO_PASSWORD` (in `.env`); leave it empty to start without demo data. A database that already has an account or a restaurant is never touched by this.

To add the demo data to an existing database, run:

```bash
docker compose exec web python backend/manage.py seed_demo_data --password <password>
```

This creates `owner@rms.demo` (who owns the restaurants), `manager@rms.demo`, `staff@rms.demo` and `customer@rms.demo`, all with that password and already verified. To own the restaurants with your own account instead, pass `--owner-email you@example.com`, and add `--no-team` to skip the extra accounts. You can run the command again safely: it only adds what is missing and never changes your edits, unless you pass `--reset-menus`, which puts the seeded dishes' prices and descriptions back.

Photos are stored in the database, so each environment has its own. To give every contributor the same demo pictures, approved photos are kept in Git under [`backend/domain/restaurants/management/seed_photos/`](backend/domain/restaurants/management/seed_photos/README.md) and the seed command loads them (dishes without one get a generated placeholder). It reports which photos it imported, kept or could not use, never replaces a photo uploaded in the app (unless you pass `--replace-photos`), and runs only with the development or test settings, never in an environment that holds a production configuration.

## Verification

```bash
python backend/manage.py check
python backend/manage.py test
ruff check .
mypy backend
```

## CI/CD

GitHub Actions (`.github/workflows/`):

- **CI** (`ci.yml`) runs on every pull request into `main`:
  - backend: ruff lint and format, migrations match the models, domain tests on Postgres, release tests;
  - frontend: ESLint, unit and translation tests, production build;
  - integration: the frontend data layer against a running backend and Postgres;
  - Docker: builds the image and starts it with production settings (`.github/scripts/smoke-test-image.sh`).
- **CD** (`cd.yml`) runs on every merge to `main`: the same checks, then
  - publishes the backend image to `ghcr.io/<owner>/rms-web` with tags `latest` and `sha-<commit>`;
  - uploads the built frontend (`frontend/dist`) as a workflow artifact, kept 30 days.
    Set the repository variable `VITE_API_BASE_URL` if the API is not served at `/api/v1` on the same domain.

Run the image smoke test locally with `docker build -t rms-web:ci . && bash .github/scripts/smoke-test-image.sh rms-web:ci`.

## Design

Each domain owns its HTTP boundary, application services, read selectors, and domain-specific policies. Cross-domain infrastructure belongs in `backend/infrastructure`; generic utilities belong in `backend/common`.

See [architecture documentation](docs/architecture/system-overview.md), the [API guide](docs/api/README.md), the [deployment guide](docs/architecture/deployment.md), and [hosting on Neon, Render and Vercel](docs/architecture/hosting.md). Use the [production release checklist](docs/architecture/release-checklist.md) before each release.
