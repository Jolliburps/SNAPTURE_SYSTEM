from datetime import timedelta
from io import BytesIO
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo

from PIL import Image
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from accounts.models import ApiToken, Profile
from predictions.models import UserProject
from upcycling.models import CommunityComment, CommunityPost, CompletedProject

from .models import CESDRecognition, StaffAccess


class RecognitionTests(TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        settings = override_settings(MEDIA_ROOT=directory.name)
        settings.enable()
        self.addCleanup(settings.disable)
        staff = User.objects.create_user('recognition-staff')
        Profile.objects.create(user=staff, role='admin')
        StaffAccess.objects.create(user=staff)
        self.client.force_login(staff)
        self.resident = User.objects.create_user('recognition-resident')
        Profile.objects.create(user=self.resident)
        self.today = timezone.localdate(timezone=ZoneInfo('Asia/Manila'))

    def add_event(self, title, date, status):
        response = self.client.post('/api/cesd/events/', {
            'title': title, 'event_date': date.isoformat(), 'event_time': '10:30',
            'location': 'Bacoor City Hall', 'description': 'An upcycling exhibit.',
            'participation_instructions': 'Bring your finished project.', 'status': status,
        })
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()['record']['id']

    def test_events_and_recognition_visibility_and_permissions(self):
        previous = self.today - timedelta(days=1)
        past = self.add_event('Past exhibit', previous, 'Published')
        upcoming = self.add_event('Upcoming exhibit', self.today + timedelta(days=1), 'Published')
        draft = self.add_event('Unpublished exhibit', previous, 'Draft')
        public = Client()
        events = public.get('/api/cesd-events/').json()
        self.assertEqual([row['id'] for row in events['upcoming']], [upcoming])
        self.assertEqual([row['id'] for row in events['past']], [past])
        self.assertEqual(events['past'][0]['event_time'], '10:30')
        self.assertEqual(events['past'][0]['participation_instructions'], 'Bring your finished project.')
        self.assertEqual(public.get(f'/api/rewarded-projects/{draft}/').status_code, 404)
        fields = {'event': draft, 'creator': 'Local resident', 'title': 'Pen holder',
                  'recognition_date': previous.isoformat(), 'description': 'Selected by CESD.', 'status': 'Published'}
        self.assertEqual(self.client.post('/api/cesd/recognitions/', fields).status_code, 400)
        fields['event'] = past
        public.force_login(self.resident)
        self.assertEqual(public.post('/api/cesd/recognitions/', fields).status_code, 403)
        fields['status'] = 'Draft'
        response = self.client.post('/api/cesd/recognitions/', fields)
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(public.get('/api/rewarded-projects/').json()['events'], [])
        self.assertEqual(public.get(f'/api/rewarded-projects/{past}/').json()['projects'], [])
        self.assertEqual(self.client.delete(f'/api/cesd/events/{past}/').status_code, 409)

    def test_rating_is_separate_and_recognition_keeps_shared_details_after_unsharing(self):
        maker = User.objects.create_user('recognition-maker')
        project = UserProject.objects.create(user=maker, material='paper', title='Paper guide',
                                             recommendation_id='paper-guide', steps=['Fold paper.'], completed_steps=[0])
        photo = BytesIO()
        Image.new('RGB', (4, 4)).save(photo, format='JPEG')
        completion = CompletedProject.objects.create(project=project, user=maker, name='Envelope',
            image=SimpleUploadedFile('finished.jpg', photo.getvalue(), content_type='image/jpeg'), completed_at=timezone.now())
        post = CommunityPost.objects.create(completion=completion, creator_name='Local maker')
        ApiToken.objects.create(user=self.resident, token_hash=ApiToken.hash_token('recognition-rating-test'))
        public = Client()
        rating = public.post(f'/api/upcycling/community-feed/{post.pk}/rating/', {'score': 5},
                             content_type='application/json', HTTP_AUTHORIZATION='Bearer recognition-rating-test')
        self.assertEqual(rating.status_code, 200, rating.content)
        self.assertFalse(CESDRecognition.objects.exists())
        CommunityComment.objects.create(post=post, author=self.resident, message='Clear instructions.', request_id='comment-test')
        details = self.client.get(f'/api/cesd/community/{post.pk}/').json()['project']
        self.assertEqual(details['comments'][0]['message'], 'Clear instructions.')
        event_id = self.add_event('CESD exhibit', self.today, 'Published')
        response = self.client.post('/api/cesd/recognitions/', {
            'event': event_id, 'shared_project': post.pk, 'description': 'Recognized for creative reuse.',
            'recognition_date': self.today.isoformat(), 'status': 'Published',
        })
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(post.ratings.count(), 1)
        post.delete()
        self.assertEqual(CESDRecognition.objects.get().completion_id, completion.pk)
        completion.delete()
        project.delete()
        event = public.get('/api/rewarded-projects/').json()['events'][0]
        self.assertEqual(event['id'], event_id)
        self.assertEqual(event['rewarded_count'], 1)
        awarded = public.get(f'/api/rewarded-projects/{event_id}/').json()['projects'][0]
        self.assertEqual((awarded['title'], awarded['creator'], awarded['instructions']),
                         ('Envelope', 'Local maker', ['Fold paper.']))
        self.assertIsNone(CESDRecognition.objects.get(pk=awarded['id']).completion_id)
        image = public.get(awarded['image_url'])
        self.assertEqual(image.status_code, 200)
        self.assertEqual(b''.join(image.streaming_content), photo.getvalue())
