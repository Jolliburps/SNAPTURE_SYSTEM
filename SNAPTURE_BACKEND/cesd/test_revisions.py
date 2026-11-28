import io
import zipfile
import tempfile
from unittest.mock import patch
from PIL import Image
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.utils import timezone
from accounts.models import Profile
from core.auth import issue_token
from .models import Activity, Announcement, Material, Policy, Schedule, StaffAccess


def docx_bytes():
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, 'w') as archive:
        archive.writestr('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        archive.writestr('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>')
        archive.writestr('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>')
    return stream.getvalue()


class RevisionTests(TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='snapture-resource-revisions-')
        self.addCleanup(temporary.cleanup)
        media = self.settings(MEDIA_ROOT=temporary.name)
        media.enable()
        self.addCleanup(media.disable)
        self.staff = User.objects.create_user('revision-staff')
        Profile.objects.create(user=self.staff, role='admin', display_name='Revision Staff')
        StaffAccess.objects.create(user=self.staff)
        self.client.force_login(self.staff)

    def image(self, extension):
        stream = io.BytesIO()
        Image.new('RGB', (8, 8), '#31744f').save(stream, 'PNG' if extension == 'png' else 'JPEG')
        return stream.getvalue()

    def test_document_image_uploads_optional_description_and_real_formats(self):
        for kind in ['policies', 'materials']:
            for extension, body in [('pdf', b'%PDF-1.4\n%%EOF'), ('docx', docx_bytes()), ('png', self.image('png')), ('jpg', self.image('jpg')), ('jpeg', self.image('jpeg'))]:
                with self.subTest(kind=kind, extension=extension):
                    response = self.client.post(f'/api/cesd/{kind}/', dict(title=f'{kind}-{extension}', category='Policy' if kind == 'policies' else 'Learning Material', status='Published', attachment=SimpleUploadedFile(f'resource.{extension}', body)))
                    self.assertEqual(response.status_code, 201, response.content)
                    row = response.json()['record']
                    self.assertEqual(row['format'], extension.upper() if extension != 'jpeg' else 'JPG')
                    self.assertEqual(row['description'], '')
                    file = Client().get(row['file_url'])
                    self.assertEqual(file.status_code, 200)
                    if extension == 'docx':
                        self.assertIn('attachment;', file['Content-Disposition'])
                    file.close()
        rows = self.client.get('/api/cesd/resources/?format=DOCX').json()
        self.assertEqual(rows['count'], 2)
        self.assertEqual(rows['counts']['all'], 10)

    def test_unsupported_and_disguised_uploads_are_rejected(self):
        for filename, body in [('movie.mp4', b'\x00\x00\x00\x18ftypmp42'), ('movie.webm', b'\x1a\x45\xdf\xa3'), ('image.webp', b'RIFF'), ('script.svg', b'<svg/>'), ('fake.docx', b'not-a-docx'), ('fake.jpg', self.image('png'))]:
            response = self.client.post('/api/cesd/materials/', dict(title='Invalid', category='Learning Material', status='Draft', attachment=SimpleUploadedFile(filename, body)))
            self.assertEqual(response.status_code, 400, filename)
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, 'w') as document:
            document.writestr('unrelated.txt', 'A ZIP is not a DOCX')
        self.assertEqual(self.client.post('/api/cesd/policies/', dict(title='Invalid DOCX', category='Policy', status='Draft', attachment=SimpleUploadedFile('fake.docx', archive.getvalue()))).status_code, 400)
        self.assertFalse(Material.objects.exists())
        self.assertFalse(Policy.objects.exists())

    def test_legacy_guidelines_and_videos_preserved_and_editable(self):
        policy = Policy.objects.create(title='Existing guideline', category='Guidelines', description='Old description', content='Existing content', updated_by=self.staff)
        video = Material.objects.create(title='Existing movie', category='Reuse', description='Legacy', material_type='Video', attachment='legacy.mp4', updated_by=self.staff)
        data = self.client.get('/api/cesd/resources/').json()
        self.assertEqual(data['counts']['policies'], 1)
        self.assertNotIn('guidelines', data['counts'])
        response = self.client.post(f'/api/cesd/materials/{video.pk}/', dict(title='Edited movie', category=video.category, description='', status='Draft'))
        self.assertEqual(response.status_code, 200, response.content)
        video.refresh_from_db()
        self.assertEqual(video.material_type, 'Video')
        self.assertEqual(video.attachment.name, 'legacy.mp4')
        self.assertTrue(response.json()['record']['legacy_file'])
        self.assertEqual(self.client.post(f'/api/cesd/policies/{policy.pk}/', dict(title=policy.title, category='Guidelines', content=policy.content, status='Draft')).status_code, 200)
        policy.refresh_from_db()
        self.assertEqual(policy.category, 'Guidelines')
        self.assertEqual(self.client.post(f'/api/cesd/materials/{video.pk}/', dict(title='Replaced', category='Reuse', status='Published', attachment=SimpleUploadedFile('guide.pdf', b'%PDF-1.4\n%%EOF'))).status_code, 200)
        video.refresh_from_db()
        self.assertEqual(video.material_type, 'PDF Guide')

    def test_general_collection_without_waste_type_and_legacy_records_kept(self):
        data = dict(barangay='Molino 1', collection_date='2026-11-25', start_time='08:00', end_time='12:00', status='Scheduled', notes='General pickup')
        response = self.client.post('/api/cesd/schedules/', data)
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()['record']['collection'], 'General Collection')
        self.assertEqual(Schedule.objects.get().waste_type, 'General Collection')
        for waste in ['Recyclable', 'Biodegradable', 'Residual']:
            old = Schedule.objects.create(**data, waste_type=waste, updated_by=self.staff)
            self.assertEqual(self.client.post(f'/api/cesd/schedules/{old.pk}/', {**data, 'notes': 'Edited'}).status_code, 200)
            old.refresh_from_db()
            self.assertEqual(old.waste_type, waste)
        self.assertEqual(Schedule.objects.count(), 4)
        self.assertEqual(self.client.get('/api/cesd/schedules/?search=General Collection').json()['count'], 4)
        resident = User.objects.create_user('schedule-resident')
        Profile.objects.create(user=resident, barangay='Molino 1')
        entries = Client().get('/api/collection/?month=2026-11', HTTP_AUTHORIZATION=f'Bearer {issue_token(resident)}').json()['entries']
        self.assertEqual(len(entries), 4)
        self.assertTrue(all(row['title'] == 'General Collection' for row in entries))
        self.assertEqual(self.client.post('/api/cesd/schedules/', {**data, 'end_time': '07:00'}).status_code, 400)

    def test_authorized_deletion_lists_publication_and_audit(self):
        records = [('policies', Policy.objects.create(title='Delete policy', category='Policy', content='Content', status='Published', updated_by=self.staff)),
                   ('materials', Material.objects.create(title='Delete material', category='Reuse', material_type='PDF Guide', attachment='preserved.pdf', status='Published', updated_by=self.staff)),
                   ('announcements', Announcement.objects.create(title='Delete announcement', category='Announcement', description='Message', status='Published', updated_by=self.staff)),
                   ('schedules', Schedule.objects.create(barangay='Molino 1', collection_date=timezone.localdate(), start_time='08:00', end_time='12:00', updated_by=self.staff))]
        for kind, row in records:
            path = f'/api/cesd/{kind}/{row.pk}/'
            self.assertEqual(Client().delete(path).status_code, 401)
            response = self.client.delete(path)
            self.assertEqual(response.status_code, 200, response.content)
            self.assertFalse(type(row).objects.filter(pk=row.pk).exists())
            self.assertEqual(self.client.delete(path).status_code, 404)
        self.assertEqual(Activity.objects.filter(action__startswith='Deleted').count(), 4)
        self.assertEqual(self.client.get('/api/cesd/resources/').json()['count'], 0)
        self.assertFalse(Client().get('/api/announcements/').json()['entries'])

    def test_delete_failure_keeps_record_and_rolls_back_audit(self):
        row = Announcement.objects.create(title='Keep me', category='Announcement', description='Message', updated_by=self.staff)
        with patch.object(Announcement, 'delete', side_effect=RuntimeError('Deletion failed')):
            with self.assertRaises(RuntimeError):
                self.client.delete(f'/api/cesd/announcements/{row.pk}/')
        self.assertTrue(Announcement.objects.filter(pk=row.pk).exists())
        self.assertFalse(Activity.objects.filter(action__startswith='Deleted').exists())

    def test_deletion_requires_staff_and_csrf(self):
        row = Announcement.objects.create(title='Protected', category='Announcement', description='Keep', updated_by=self.staff)
        path = f'/api/cesd/announcements/{row.pk}/'
        resident = User.objects.create_user('cannot-delete')
        Profile.objects.create(user=resident)
        resident_client = Client()
        resident_client.force_login(resident)
        self.assertEqual(resident_client.delete(path).status_code, 403)
        strict = Client(enforce_csrf_checks=True)
        strict.force_login(self.staff)
        self.assertEqual(strict.delete(path).status_code, 403)
        self.assertTrue(Announcement.objects.filter(pk=row.pk).exists())
