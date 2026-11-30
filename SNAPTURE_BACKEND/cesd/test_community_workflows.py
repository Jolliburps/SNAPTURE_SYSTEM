from copy import deepcopy
from datetime import timedelta
from io import BytesIO
from tempfile import TemporaryDirectory
from unittest.mock import patch

from PIL import Image
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from accounts.models import ApiToken, Profile
from predictions.models import UserProject
from upcycling.models import CommunityPost, CommunityRating, CompletedProject, StepPhoto
from .community_workflows import EVENT_RUBRIC
from .models import AwardAssessment, CESDEvent, CESDRecognition, CommunityAssessment, EventEntry, EventRating, StaffAccess


class CommunityWorkflowTests(TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        settings = override_settings(MEDIA_ROOT=directory.name, SESSION_COOKIE_AGE=60 * 60 * 24 * 30)
        settings.enable()
        self.addCleanup(settings.disable)
        self.now = timezone.now()
        self.staff = User.objects.create_user('community-staff')
        Profile.objects.create(user=self.staff, role='admin')
        StaffAccess.objects.create(user=self.staff)
        self.client.force_login(self.staff)
        self.maker = self.resident('maker')
        self.voter = self.resident('voter')
        self.project = UserProject.objects.create(user=self.maker, title='Paper guide', recommendation_id='paper-guide',
            material='paper', steps=['Fold', 'Assemble'], completed_steps=[0, 1])
        image = BytesIO()
        Image.new('RGB', (8, 8), '#176b45').save(image, 'JPEG')
        self.photo = image.getvalue()
        self.completion = CompletedProject.objects.create(project=self.project, user=self.maker, name='Paper organizer',
            image=SimpleUploadedFile('finished.jpg', self.photo, content_type='image/jpeg'),
            materials=['Recovered paper'], completed_at=self.now - timedelta(days=10))
        self.post = CommunityPost.objects.create(completion=self.completion, creator_name='Maker')

    def resident(self, name):
        user = User.objects.create_user(name)
        Profile.objects.create(user=user, role='regular', display_name=name.title(), barangay='Molino 1')
        ApiToken.objects.create(user=user, token_hash=ApiToken.hash_token(name))
        return user

    def post_json(self, url, data, client=None, token=None):
        return (client or self.client).post(url, data, content_type='application/json',
                    **({'HTTP_AUTHORIZATION': f'Bearer {token}'} if token else {}))

    def event_data(self, key='workflow-event'):
        return dict(request_key=key, title='Resident reuse exhibit', description='Show completed reuse projects.',
            location='City Hall', event_date=(self.now + timedelta(days=5)).date().isoformat(), audience=['Molino 1'],
            entries_open=(self.now - timedelta(days=1)).isoformat(), entry_deadline=(self.now + timedelta(days=1)).isoformat(),
            voting_open=(self.now + timedelta(days=2)).isoformat(), voting_close=(self.now + timedelta(days=3)).isoformat(),
            entry_requirements='Completed project and finished photo', require_progress=False,
            claiming_instructions='Bring an ID to the CESD counter.', rating_rules={'minimum_ratings': 1},
            awards=[dict(name='Best Design', method='judged', reward='Certificate and kit', rubric=deepcopy(EVENT_RUBRIC)),
                    dict(name='People’s Choice', method='ratings', reward='Certificate', rubric=[])])

    def publish_event(self, key='workflow-event'):
        data = self.event_data(key)
        response = self.post_json('/api/cesd/community-events/', dict(data, action='publish'))
        self.assertEqual(response.status_code, 201, response.content)
        return CESDEvent.objects.get(pk=response.json()['event']['id'])

    def submit(self, event):
        response = self.post_json(f'/api/cesd-events/{event.pk}/',
            {'completion_id': self.completion.pk, 'requirements_confirmed': True}, client=Client(), token='maker')
        self.assertEqual(response.status_code, 200, response.content)
        return EventEntry.objects.get(pk=response.json()['entry']['id'])

    def eligible(self, entry):
        response = self.post_json(f'/api/cesd/community-events/{entry.event_id}/entries/{entry.pk}/',
                                 {'action': 'eligible', 'requirements_reviewed': True})
        self.assertEqual(response.status_code, 200, response.content)

    def test_unrated_community_recognition_save_approve_retry_and_history(self):
        url = f'/api/cesd/community/{self.post.pk}/assessment/'
        data = dict(scores=[5, 4, 4], reason='Practical reuse of recovered paper', reward='Certificate', evidence_reviewed=True)
        draft = self.post_json(url, dict(data, action='save'))
        self.assertEqual(draft.status_code, 200, draft.content)
        self.assertEqual(draft.json()['assessment']['weighted_score'], 88)
        self.assertFalse(CESDRecognition.objects.exists())
        self.assertEqual(self.client.get('/api/cesd/community/?recognition=In+progress').json()['count'], 1)
        approved = self.post_json(url, dict(data, action='approve'))
        self.assertEqual(approved.status_code, 200, approved.content)
        self.assertEqual(self.post_json(url, dict(data, action='approve')).status_code, 200)
        self.assertEqual(CESDRecognition.objects.count(), 1)
        self.assertEqual(self.post.ratings.count(), 0)
        self.assertEqual(self.client.get('/api/cesd/community/?recognition=Recognized').json()['count'], 1)
        detail = self.client.get(f'/api/cesd/community/{self.post.pk}/').json()['project']
        self.assertEqual(detail['recognitions'][0]['reward'], 'Certificate')
        self.assertEqual(detail['assessment']['scores'], [5, 4, 4])
        record = CESDRecognition.objects.get()
        self.assertEqual(self.client.post(f'/api/cesd/recognitions/{record.pk}/', {'description': 'Bypass'}).status_code, 400)
        self.post.delete()
        record = CESDRecognition.objects.get()
        self.assertEqual(record.completion, self.completion)
        response = Client().get(f'/api/cesd/files/recognitions/{record.pk}/')
        self.assertEqual(response.status_code, 200)
        response.close()

    def test_recognition_validates_permission_evidence_and_scores(self):
        url = f'/api/cesd/community/{self.post.pk}/assessment/'
        data = dict(action='approve', scores=[5, 4, 4], reason='Useful', reward='')
        self.assertEqual(self.post_json(url, data).status_code, 400)
        for scores in ([6, 4, 4], [True, 4, 4], [5, 4], [None, 4, 4]):
            self.assertEqual(self.post_json(url, dict(data, scores=scores, evidence_reviewed=True)).status_code, 400)
        resident = Client()
        resident.force_login(self.maker)
        self.assertEqual(self.post_json(url, data, client=resident).status_code, 403)
        self.assertEqual(Client().get(url).status_code, 401)
        self.assertFalse(CommunityAssessment.objects.exists())

    def test_draft_rules_validation_visibility_and_publication_retry(self):
        data = self.event_data()
        data['awards'][0]['rubric'][0]['weight'] = 10
        response = self.post_json('/api/cesd/community-events/', dict(data, action='draft'))
        self.assertEqual(response.status_code, 201, response.content)
        event_id = response.json()['event']['id']
        url = f'/api/cesd/community-events/{event_id}/'
        self.assertEqual(Client().get('/api/cesd-events/').json()['upcoming'], [])
        self.assertEqual(Client().get(f'/api/cesd-events/{event_id}/', HTTP_AUTHORIZATION='Bearer maker').status_code, 404)
        self.assertEqual(self.post_json(url, dict(data, action='publish')).status_code, 400)
        data['awards'][0]['rubric'][0]['weight'] = 40
        published = self.post_json(url, dict(data, action='publish'))
        self.assertEqual(published.status_code, 200, published.content)
        self.assertEqual(self.post_json(url, dict(data, action='publish')).status_code, 200)
        self.assertEqual(self.post_json('/api/cesd/community-events/', dict(data, action='publish')).status_code, 200)
        self.assertEqual(CESDEvent.objects.count(), 1)
        self.assertEqual(self.post_json(url, dict(data, action='draft')).status_code, 400)
        self.assertEqual(self.client.post(f'/api/cesd/events/{event_id}/', {'title': 'Bypass'}).status_code, 400)
        published_data = Client().get('/api/cesd-events/').json()['upcoming'][0]
        self.assertEqual(published_data['awards'][0]['rubric'], data['awards'][0]['rubric'])
        self.assertFalse(published_data['awards'][0]['confirmed'])

    def test_event_lifecycle_separate_ratings_confirmation_results_and_retries(self):
        event = self.publish_event()
        entry = self.submit(event)
        self.assertEqual(self.submit(event).pk, entry.pk)
        self.assertEqual(self.post_json(f'/api/cesd-events/{event.pk}/', {'completion_id': self.completion.pk, 'requirements_confirmed': True}, client=Client(), token='voter').status_code, 404)
        review = f'/api/cesd/community-events/{event.pk}/entries/{entry.pk}/'
        self.assertEqual(self.post_json(review, {'action': 'correction'}).status_code, 400)
        self.assertEqual(self.post_json(review, {'action': 'correction', 'review_note': 'Show the completed base.'}).status_code, 200)
        mine = Client().get('/api/my-event-entries/', HTTP_AUTHORIZATION='Bearer maker').json()['entries'][0]
        self.assertEqual((mine['status'], mine['review_note']), ('Correction requested', 'Show the completed base.'))
        # The correction reuses the entry and returns it to staff review.
        self.assertEqual(self.submit(event).pk, entry.pk)
        entry.refresh_from_db()
        self.assertEqual(entry.status, 'Pending review')
        self.eligible(entry)
        rating = f'/api/cesd-events/{event.pk}/entries/{entry.pk}/rating/'
        self.assertEqual(self.post_json(rating, {'score': 5}, client=Client(), token='voter').status_code, 409)
        with patch('cesd.community_workflows.timezone.now', return_value=self.now + timedelta(days=2, hours=1)):
            self.assertEqual(self.post_json(rating, {'score': 5}, client=Client(), token='maker').status_code, 403)
            self.assertEqual(self.post_json(rating, {'score': 4}, client=Client(), token='voter').status_code, 200)
            self.assertEqual(self.post_json(rating, {'score': 5}, client=Client(), token='voter').status_code, 200)
        self.assertEqual(EventRating.objects.count(), 1)
        self.assertEqual(CommunityRating.objects.count(), 0)
        judged, people = list(event.awards.order_by('pk'))
        url = f'/api/cesd/community-events/{event.pk}/awards/{judged.pk}/assessment/'
        score = dict(scores={str(entry.pk): [5, 4, 4]}, winner_id=entry.pk, decision_note='Creative and useful.')
        self.assertEqual(self.post_json(url, dict(score, action='save')).status_code, 200)
        self.assertEqual(AwardAssessment.objects.get(award=judged).rubric, EVENT_RUBRIC)
        self.assertEqual(self.post_json(url, dict(score, action='confirm')).status_code, 400)
        with patch('cesd.community_workflows.timezone.now', return_value=self.now + timedelta(days=4)):
            result = self.post_json(url, dict(score, action='confirm'))
            self.assertEqual(result.status_code, 200, result.content)
            self.assertEqual(result.json()['award']['basis'], '88 / 100 · CESD rubric')
            self.assertEqual(self.post_json(url, dict(score, action='confirm')).status_code, 200)
            public = Client().get('/api/cesd-events/').json()['upcoming'][0]
            self.assertFalse(public['awards'][0]['confirmed'])
            self.assertIsNone(public['awards'][0]['winner'])
            self.assertEqual(self.post_json(f'/api/cesd/community-events/{event.pk}/publish-results/', {}).status_code, 400)
            people_url = f'/api/cesd/community-events/{event.pk}/awards/{people.pk}/assessment/'
            confirmed = self.post_json(people_url, dict(action='confirm', winner_id=entry.pk, decision_note='Highest valid event average'))
            self.assertEqual(confirmed.status_code, 200, confirmed.content)
            for _ in range(2):
                published = self.post_json(f'/api/cesd/community-events/{event.pk}/publish-results/', {})
                self.assertEqual(published.status_code, 200, published.content)
        self.assertEqual(CESDRecognition.objects.count(), 2)
        community = self.client.get(f'/api/cesd/community/{self.post.pk}/').json()['project']
        self.assertEqual(community['recognition_status'], 'To review')
        self.assertEqual(community['recognitions'], [])
        mine = Client().get('/api/my-event-entries/', HTTP_AUTHORIZATION='Bearer maker').json()['entries'][0]
        self.assertTrue(mine['event']['results_published_at'])
        self.assertEqual(mine['event']['claiming_instructions'], event.claiming_instructions)
        self.assertEqual(len(Client().get(f'/api/rewarded-projects/{event.pk}/').json()['projects']), 2)
        self.assertEqual(self.post_json(review, {'action': 'correction', 'review_note': 'Changed'}).status_code, 400)

    def test_staff_workflows_reject_residents_anonymous_and_missing_csrf(self):
        event = self.publish_event()
        entry = self.submit(event)
        award = event.awards.first()
        urls = [f'/api/cesd/community/{self.post.pk}/assessment/',
                '/api/cesd/community-events/', f'/api/cesd/community-events/{event.pk}/',
                f'/api/cesd/community-events/{event.pk}/entries/{entry.pk}/',
                f'/api/cesd/community-events/{event.pk}/awards/{award.pk}/assessment/',
                f'/api/cesd/community-events/{event.pk}/publish-results/']
        resident = Client()
        resident.force_login(self.maker)
        csrf = Client(enforce_csrf_checks=True)
        csrf.force_login(self.staff)
        for url in urls:
            self.assertEqual(self.post_json(url, {}, client=Client()).status_code, 401)
            self.assertEqual(self.post_json(url, {}, client=resident).status_code, 403)
            self.assertEqual(self.post_json(url, {}, client=csrf).status_code, 403)
        photo = f'/api/cesd-events/{event.pk}/entries/{entry.pk}/photos/finished/{self.completion.pk}/'
        self.assertEqual(Client().get(photo).status_code, 404)
        # A pending entry's media remains visible only to its resident and staff.
        response = Client().get(photo, HTTP_AUTHORIZATION='Bearer maker')
        self.assertEqual(response.status_code, 200)
        response.close()
        self.assertEqual(Client().get(photo, HTTP_AUTHORIZATION='Bearer voter').status_code, 404)

    def test_eligibility_windows_uploads_and_other_event_scores(self):
        event = self.publish_event()
        entry = self.submit(event)
        event.audience = ['Bayanan']
        event.save()
        review = f'/api/cesd/community-events/{event.pk}/entries/{entry.pk}/'
        self.assertEqual(self.post_json(review, {'action': 'eligible', 'requirements_reviewed': True}).status_code, 400)
        event.audience = ['Molino 1']
        event.require_progress = True
        event.save()
        self.assertEqual(self.post_json(review, {'action': 'eligible', 'requirements_reviewed': True}).status_code, 400)
        photo = StepPhoto.objects.create(project=self.project, step_index=0, digest='step', image=SimpleUploadedFile('step.jpg', self.photo))
        entry.progress_photos.add(photo)
        self.eligible(entry)
        other = self.publish_event('another-event')
        award = other.awards.filter(method='judged').get()
        url = f'/api/cesd/community-events/{other.pk}/awards/{award.pk}/assessment/'
        self.assertEqual(self.post_json(url, {'scores': {str(entry.pk): [5, 5, 5]}, 'action': 'save'}).status_code, 400)
        private = f'/api/cesd-events/{other.pk}/entries/{entry.pk}/photos/finished/{self.completion.pk}/'
        self.assertEqual(Client().get(private).status_code, 404)
        # Community sharing is not required to retain the event's explicitly submitted evidence.
        self.post.delete()
        detail = self.client.get(review).json()['entry']
        self.assertEqual(len(detail['progress']), 1)
        response = self.client.get(detail['image_url'])
        self.assertEqual(response.status_code, 200)
        response.close()
