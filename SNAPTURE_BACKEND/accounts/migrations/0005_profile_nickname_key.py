from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("accounts", "0004_profile_overview_pending")]

    operations = [
        migrations.AddField(
            model_name="profile",
            name="nickname_key",
            field=models.CharField(max_length=64, null=True, editable=False, unique=True),
        ),
    ]
