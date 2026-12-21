# Deployment

This document describes the production-like deployment contract for the Django modular monolith. Docker Compose is the local development environment, not a production orchestrator: it loads `.env`, waits for PostgreSQL health, applies migrations, and starts Django's development server. The built image runs as a non-root user, includes an HTTP liveness check, and defaults to Gunicorn.

## Prerequisites and configuration

Production requires a reachable PostgreSQL server and an externally managed environment configuration. Set:

- `DJANGO_SETTINGS_MODULE=config.settings.production`
- `DJANGO_SECRET_KEY`: unique, high-entropy value of at least 50 characters
- `DJANGO_DEBUG=false`
- `DJANGO_ALLOWED_HOSTS`: comma-separated real hostnames; no wildcard, localhost, or loopback hosts
- `DB_ENGINE=django.db.backends.postgresql`
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, and `POSTGRES_PORT`; use non-default credentials and a remotely reachable database hostname
- `POSTGRES_SSLMODE` (defaults to `require`)
- `DB_CONN_MAX_AGE` (defaults to 60 seconds)

Optional settings are `DJANGO_CSRF_TRUSTED_ORIGINS` (comma-separated HTTPS origins), `DJANGO_TRUST_PROXY_SSL_HEADER` (default `false`), `DJANGO_SECURE_HSTS_SECONDS` (default 31536000), `DJANGO_SECURE_HSTS_INCLUDE_SUBDOMAINS`, `DJANGO_SECURE_HSTS_PRELOAD`, `JWT_ACCESS_TOKEN_LIFETIME_MINUTES`, `JWT_REFRESH_TOKEN_LIFETIME_DAYS`, and `DJANGO_LOG_LEVEL`. Boolean variables accept only `true` or `false`; numeric values are validated at startup. HSTS preload requires subdomain coverage. Enable proxy SSL detection only behind a trusted proxy that overwrites and sanitizes `X-Forwarded-Proto`.

Production settings fail during startup for missing or unsafe required values. Never use `.env.example` values in production. Do not commit `.env` files, credentials, private certificates, or secret keys. Inject configuration through the deployment environment/secret manager; do not pass secrets as Docker build arguments or bake them into an image. Cross-origin browser access is off by default: list the frontend origins in `DJANGO_CORS_ALLOWED_ORIGINS`. For a concrete setup, see [hosting on Neon, Render and Vercel](hosting.md).

## Image and runtime

Build the existing application image from the repository root:

```sh
docker build -t rms:<release> .
```

The image's default command starts `config.wsgi:application` with Gunicorn on port `8000`. It runs as UID 100, exposes port 8000, and checks `/health/live`. No development server, test suite, `.env`, or Git metadata is copied into the image. The application currently has no user-upload/media serving requirement; do not treat Gunicorn as a static/media server.

The Compose file intentionally remains development-oriented. For a production release, supply the same production environment to a one-off migration task and to the application container. For example, in an environment where `release.env` is injected securely and points to the production database:

```sh
docker run --rm --env-file release.env \
  rms:<release> \
  python backend/manage.py migrate --noinput
```

After that task succeeds, start the same image with the same production settings/environment and its default Gunicorn command, publishing port 8000 behind the deployment's HTTPS-terminating ingress/proxy. Do not run migrations independently from multiple web replicas. Migration errors must stop the release; do not mark the deployment healthy or continue with the prior rollout step as if they succeeded.

## Release sequence

1. Build and tag an immutable image from the reviewed commit.
2. Validate the production environment and database connectivity before rollout. Keep a recoverable PostgreSQL backup according to the database operator's policy.
3. Run the one-off migration command above and require a successful exit.
4. Start the new image with production settings and health checks enabled. Allow HTTPS redirects only with the trusted ingress/proxy configuration in place.
5. Wait for `/health/ready` to return HTTP 200 before sending traffic. `/health/live` is a process-only probe and does not prove database readiness.
6. Run the post-deployment smoke checks below and inspect structured logs by request ID. Do not include bearer tokens, passwords, or credentials in diagnostic requests.

## Health and smoke checks

- `GET /health/live` returns HTTP 200 when the Django process can respond.
- `GET /health/ready` returns HTTP 200 only when PostgreSQL is reachable; otherwise it returns a generic HTTP 503 without connection details.
- Confirm the JWT endpoint responds to an invalid-credential request with an authentication failure, not a server error.
- With a dedicated smoke-test account, verify restaurant-scoped authorization and one read-only request for orders, payment summary, reports, analytics, CSV export, inventory, and audit events. Verify that a user outside the restaurant cannot access its resources.
- Check that API responses include `X-Request-ID` and that logs contain request IDs but no credentials or tokens.

Use the project's release checklist at [release-checklist.md](release-checklist.md) and its route/role guide at [the API guide](../api/README.md).

## Rollback considerations

Keep the previous image tag available. If application startup, readiness, or smoke checks fail, stop routing traffic to the new image and redeploy the previous image. Database migrations should be reviewed for backward compatibility before release; do not assume every migration is reversible. If a migration has changed persisted data or cannot safely be reversed, restore using the established database backup/recovery procedure and a compatible application image rather than improvising a schema rollback. No schema migration is part of the current release-readiness work.
