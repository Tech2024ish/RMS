#!/bin/sh
# Starts RMS on a host that runs one container and has no separate release step, such as
# Render's free plan (see render.yaml): applies migrations, then serves on $PORT.
#
# One process with threads on purpose: request limits and the MoMo token are kept in the
# process's memory, so one process keeps them exact without Redis. Run a single instance.
set -e
cd "$(dirname "$0")"
# Render provides the service's hostname; set DJANGO_ALLOWED_HOSTS to use other names.
export DJANGO_ALLOWED_HOSTS="${DJANGO_ALLOWED_HOSTS:-${RENDER_EXTERNAL_HOSTNAME:-}}"
python manage.py migrate --noinput
exec gunicorn config.wsgi:application --bind "0.0.0.0:${PORT:-8000}" \
  --workers 1 --threads 8 --timeout 60 --access-logfile - --error-logfile -
