"""Accounts created before email codes became required keep signing in as before.

From here on, new accounts must confirm their email with a 6-digit code before signing in
(EMAIL_VERIFICATION_REQUIRED). Existing accounts were never asked to, so they are treated
as confirmed rather than locked out on their next sign-in.
"""

from django.db import migrations
from django.db.models.functions import Now


def confirm_existing(apps, schema_editor):
    User = apps.get_model("identity", "User")
    User.objects.filter(email_verified_at__isnull=True, deleted_at__isnull=True).update(
        email_verified_at=Now()
    )


class Migration(migrations.Migration):
    dependencies = [("identity", "0005_email_codes")]

    operations = [migrations.RunPython(confirm_existing, migrations.RunPython.noop)]
