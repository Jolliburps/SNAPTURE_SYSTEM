"""Synthetic browser-test fixtures; never runs against the normal dev database."""
import json
import os
import secrets
import sys
from pathlib import Path

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent / 'SNAPTURE_BACKEND'))
os.environ['DJANGO_SETTINGS_MODULE'] = 'admin_config.e2e_settings'
import django
django.setup()
from django.conf import settings
from django.contrib.auth.models import User
from django.core.management import call_command
from accounts.models import Profile
from cesd.models import Activity, Announcement, AwardAssessment, CESDEvent, CESDRecognition, CommunityAssessment, EventAward, EventEntry, EventRating, Material, Policy, Schedule, StaffAccess
from predictions.models import UserProject
from upcycling.models import CommunityPost, CompletedProject, Submission, MaterialUsage

assert str(settings.DATABASES['default']['NAME']) == str(ROOT / '.local' / 'e2e.sqlite3')
call_command('migrate', verbosity=0)
Activity.objects.all().delete()
Announcement.objects.all().delete()
AwardAssessment.objects.all().delete()
CommunityAssessment.objects.all().delete()
EventRating.objects.all().delete()
EventAward.objects.all().delete()
EventEntry.objects.all().delete()
CESDRecognition.objects.all().delete()
CESDEvent.objects.all().delete()
Material.objects.all().delete()
Policy.objects.all().delete()
Schedule.objects.all().delete()
StaffAccess.objects.all().delete()
Submission.objects.all().delete()
MaterialUsage.objects.all().delete()
CompletedProject.objects.all().delete()
UserProject.objects.all().delete()
User.objects.all().delete()
password = secrets.token_urlsafe(24)
for access, name in [('owner', 'Andrea Reyes'), ('staff', 'Maria Santos')]:
    user = User.objects.create_user(f'{access}@example.test', email=f'{access}@example.test', password=password, is_staff=True)
    Profile.objects.create(user=user, display_name=name, role='admin')
    StaffAccess.objects.create(user=user, access=access)

# Synthetic project evidence exists only in the isolated browser-test database.
from datetime import timedelta
from io import BytesIO
from PIL import Image, ImageDraw
from django.core.files.base import ContentFile
from django.utils import timezone
for index in range(12):
    resident = User.objects.create_user(f'resident-{index}@example.test')
    Profile.objects.create(user=resident, display_name=f'Test Resident {index + 1:02}', barangay='Molino 1')
    if index >= 8:
        continue
    project = UserProject.objects.create(user=resident, recommendation_id='test-guide', title='Synthetic bottle planter guide',
        material='pete_bottles', steps=['Prepare the container', 'Plant the herb'], materials=['Bottle', 'Soil'], reference={'material_label': 'pete_bottles'}, completed_steps=[0, 1])
    image = Image.new('RGB', (640, 300), '#deeadf')
    draw = ImageDraw.Draw(image)
    draw.rectangle((240, 140, 400, 270), fill='#93b7a0')
    draw.ellipse((210, 45, 330, 165), fill='#2c7e46')
    draw.ellipse((310, 30, 440, 170), fill='#43994f')
    draw.text((20, 20), 'Synthetic test project', fill='#173826')
    buffer = BytesIO(); image.save(buffer, 'JPEG')
    completion = CompletedProject(project=project, user=resident, name=f'Synthetic Planter {index + 1}',
        completed_at=timezone.now() - timedelta(hours=index), materials=[{'name': 'Bottle', 'quantity': 1}])
    completion.image.save(f'fixture-{index}.jpg', ContentFile(buffer.getvalue()), save=False)
    completion.save()
    if index < 7:
        CommunityPost.objects.create(completion=completion, creator_name=resident.profile.display_name)

# A closed event with real database entries lets the browser exercise reviews,
# grading and publication without changing the server clock or production data.
from cesd.community_workflows import EVENT_RUBRIC, RATING_RULES
now = timezone.now()
staff = User.objects.get(username='owner@example.test')
event = CESDEvent.objects.create(title='Browser workflow exhibit', description='Isolated workflow fixture',
    location='Test venue', event_date=now.date(), status='Published', updated_by=staff,
    entries_open=now-timedelta(days=8), entry_deadline=now-timedelta(days=5),
    voting_open=now-timedelta(days=4), voting_close=now-timedelta(days=1),
    entry_requirements='Completed project and finished photo', rating_rules=RATING_RULES,
    claiming_instructions='Collect the certificate at the test CESD counter.')
EventAward.objects.create(event=event, name='Best Design', method='judged', reward='Certificate', rubric=EVENT_RUBRIC, updated_by=staff)
EventAward.objects.create(event=event, name='People’s Choice', method='ratings', reward='Certificate', rubric=[], updated_by=staff)
voter = User.objects.get(username='resident-10@example.test')
for index, completion in enumerate(CompletedProject.objects.order_by('pk')[:3]):
    # Explicit historical timestamps are test fixtures, independent of live submission rules.
    CompletedProject.objects.filter(pk=completion.pk).update(completed_at=now-timedelta(days=9))
    entry = EventEntry.objects.create(event=event, completion=completion, resident=completion.user,
        status='Pending review' if index == 2 else 'Eligible')
    EventEntry.objects.filter(pk=entry.pk).update(submitted_at=now-timedelta(days=6))
    rating = EventRating.objects.create(entry=entry, resident=voter, score=5-index)
    EventRating.objects.filter(pk=rating.pk).update(updated_at=now-timedelta(days=2))
(settings.LOCAL / 'e2e-credentials.json').write_text(json.dumps({'owner': 'owner@example.test', 'staff': 'staff@example.test', 'password': password}), encoding='utf-8')
print('Isolated browser-test database ready. Credentials are random and local only.')

# Allowed upload examples for browser validation; no production records are seeded.
import zipfile
uploads = settings.LOCAL / 'upload-fixtures'
uploads.mkdir(exist_ok=True)
with zipfile.ZipFile(uploads / 'sample.docx', 'w') as archive:
    archive.writestr('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    archive.writestr('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>')
    archive.writestr('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>')
for extension, image_format in [('png', 'PNG'), ('jpg', 'JPEG')]:
    Image.new('RGB', (40, 40), '#2c7e46').save(uploads / f'sample.{extension}', image_format)
