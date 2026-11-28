from django.db import migrations


def copy_local_ratings(apps, schema_editor):
    local = apps.get_model('upcycling', 'CommunityPostRating')
    shared = apps.get_model('upcycling', 'CommunityRating')
    db = schema_editor.connection.alias
    for row in local.objects.using(db).iterator():
        shared.objects.using(db).get_or_create(
            post_id=row.post_id, resident_id=row.user_id, defaults={'score': row.stars},
        )


def restore_local_ratings(apps, schema_editor):
    local = apps.get_model('upcycling', 'CommunityPostRating')
    shared = apps.get_model('upcycling', 'CommunityRating')
    db = schema_editor.connection.alias
    for row in shared.objects.using(db).iterator():
        local.objects.using(db).get_or_create(
            post_id=row.post_id, user_id=row.resident_id, defaults={'stars': row.score},
        )


class Migration(migrations.Migration):
    dependencies = [
        ('upcycling', '0007_community_post_rating'),
        ('upcycling', '0007_communityrating'),
    ]

    operations = [
        migrations.RunPython(copy_local_ratings, restore_local_ratings),
        migrations.DeleteModel(name='CommunityPostRating'),
    ]
