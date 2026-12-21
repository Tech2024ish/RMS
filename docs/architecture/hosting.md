# Hosting on Neon, Render and Vercel

| Part | Host | Configuration |
|---|---|---|
| PostgreSQL | Neon | Dashboard |
| Django API | Render (Docker) | [`render.yaml`](../../render.yaml), [`backend/start-server.sh`](../../backend/start-server.sh) |
| React frontend | Vercel | [`frontend/vercel.json`](../../frontend/vercel.json) |

RMS does not use Redis. Request limits and the MoMo access token are kept in the API process's
memory, which is exact while the API runs as one process on one instance (what `start-server.sh`
does). Add Redis as Django's shared cache only when running several instances.

Photos are stored in PostgreSQL, so no file storage is needed either. They count towards Neon's storage.

## 1. Neon

1. Create a project in **Frankfurt (eu-central-1)**, PostgreSQL 16.
2. Under **Connect**, turn **connection pooling off** and note the host, database, user and
   password. The host must not contain `-pooler`: the API keeps its own few connections open, and
   CSV exports use server-side cursors, which Neon's pooler does not support.

## 2. Brevo (email)

Sign-up and password-reset codes are emailed, and Render's free plan blocks the SMTP ports, so
RMS uses Brevo's HTTPS API there. Create an account, verify a **sender** address, and create an
**API key** (not an SMTP key). If Brevo restricts API keys to known IP addresses, turn that off:
Render's outgoing addresses are shared and can change.

## 3. Render

**New → Blueprint**, choose the repository, and fill in the values it asks for:

| Variable | Value |
|---|---|
| `DJANGO_SECRET_KEY` | At least 50 characters: `python -c "import secrets; print(secrets.token_urlsafe(64))"` |
| `POSTGRES_HOST`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | From Neon |
| `DJANGO_CORS_ALLOWED_ORIGINS`, `RMS_FRONTEND_URL` | The Vercel address, without a slash at the end. Until step 4, use the address you expect, then correct it |
| `BREVO_API_KEY`, `DEFAULT_FROM_EMAIL` | From Brevo, such as `RMS <you@example.com>` |
| `GOOGLE_OAUTH_CLIENT_IDS`, `MOMO_*` | Same as local, or empty to turn the feature off |

Migrations run on each start. Check `https://<service>.onrender.com/health/ready`: it answers
`{"status":"ok"}` when the API reaches Neon.

## 4. Vercel

Import the repository with **Root Directory** `frontend`, and set `VITE_API_BASE_URL` to
`https://<service>.onrender.com/api/v1`. It is compiled into the build, so redeploy after changing it.

Then set the real Vercel address in Render's `DJANGO_CORS_ALLOWED_ORIGINS` and `RMS_FRONTEND_URL`,
and add it to the Google OAuth client's **Authorised JavaScript origins**. Vercel preview
addresses are not allowed to call the API unless they are listed too.

## 5. First data

Render's free plan has no shell, so run these from your computer. Put the same variables as on
Render in `.env.neon` (ignored by Git), including the fixed ones from `render.yaml` and
`DJANGO_ALLOWED_HOSTS=<service>.onrender.com`. Write values without quotes. Then:

```bash
docker compose build web
docker run --rm -it --env-file .env.neon rms-web python backend/manage.py createsuperuser
# Optional: demo restaurants, with RMS_DEMO_PASSWORD=<a strong password> also in .env.neon
docker run --rm --env-file .env.neon rms-web python backend/manage.py seed_demo_data --allow-production
```

## Limits of the free plans

- Render stops a free service after 15 minutes without visitors; the next visit waits about a
  minute. Open the site a few minutes before a demonstration.
- Neon also sleeps when unused, and wakes in well under a second.
- `send_weekly_digest` needs a scheduler, which this setup does not include.
- The MoMo keys are for MTN's sandbox: payments are tests, not real money.
