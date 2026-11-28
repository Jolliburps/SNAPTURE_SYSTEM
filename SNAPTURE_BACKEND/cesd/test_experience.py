from datetime import datetime
from zoneinfo import ZoneInfo
from unittest.mock import patch
from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from accounts.models import ApiToken, Profile
from predictions.models import UserProject
from upcycling.models import CommunityPost, CommunityRating, CompletedProject, StepPhoto
from .models import StaffAccess, Policy, Material


class ExperienceTests(TestCase):
    def setUp(self):
        self.staff = User.objects.create_user('staff')
        Profile.objects.create(user=self.staff, role='admin')
        StaffAccess.objects.create(user=self.staff)
        self.client.force_login(self.staff)
        self.people = []
        for i in range(12):
            user = User.objects.create_user(f'resident-{i}')
            Profile.objects.create(user=user, display_name=f'Resident {i:02}', barangay='Molino 1' if i < 11 else 'Bayanan')
            self.people.append(user)
        self.stamp = datetime(2026, 10, 31, 23, 59, tzinfo=ZoneInfo('Asia/Manila'))
        self.completions = []
        for i, material in enumerate(['pete_bottles', 'cardboard', '']):
            p = UserProject.objects.create(user=self.people[i], recommendation_id='same-guide', title='System guide', material=material, steps=['Instruction'], completed_steps=[0], reference={'material_label': material})
            self.completions.append(CompletedProject.objects.create(project=p, user=self.people[i], name=f'Product {i}', image='finished.jpg', completed_at=self.stamp))
        self.post = CommunityPost.objects.create(completion=self.completions[0], creator_name='Resident 00')
        CommunityRating.objects.create(post=self.post, resident=self.people[1], score=4)

    def report(self, **params):
        return self.client.get('/api/cesd/project-reports/', dict(start='2026-10-01', end='2026-10-31', **params))

    def test_scope_zero_residents_totals_all_page_export_and_details(self):
        result = self.report().json()
        self.assertEqual(result['count'], 12)
        self.assertEqual(result['counts'], dict(completed=3, residents=3, shared=1))
        self.assertEqual(result['pages'], 2)
        self.assertEqual(result['results'][3]['completed'], 0)
        csv = self.report(format='csv').content.decode('utf-8-sig')
        self.assertEqual(len(csv.strip().splitlines()), 13)
        filtered = self.report(barangay='Bayanan').json()
        self.assertEqual(filtered['count'], 1)
        self.assertEqual(filtered['counts']['completed'], 0)
        details = self.report(resident=self.people[0].pk).json()
        self.assertEqual(details['counts']['completed'], len(details['projects']))
        self.assertEqual(details['projects'][0]['community_id'], self.post.pk)
        self.assertEqual(self.report(search='Resident 00').json()['counts']['completed'], 1)
        self.assertEqual(self.client.get('/api/cesd/project-reports/?start=2026-11-01&end=2026-10-01').status_code, 400)

    def test_completion_dates_primary_material_and_future_days(self):
        # Deliberately created outside the report month; completion date controls the count.
        result = self.client.get('/api/cesd/dashboard/?month=2026-10').json()
        self.assertEqual(sum(p['count'] for p in result['analytics']['daily']), 3)
        self.assertEqual({p['name']: p['count'] for p in result['analytics']['materials']}, {'pete_bottles': 1, 'cardboard': 1, 'Unspecified': 1})
        with patch('cesd.experience.timezone.localdate', return_value=self.stamp.date()):
            from .experience import trends
            self.assertEqual(trends([], self.stamp.date(), self.stamp.date().replace(month=11, day=20))['daily'], [{'date': '2026-10-31', 'count': 0}])
        summary = self.report(tab='summary').json()
        self.assertEqual(summary['results'][0]['completed'], 3)
        self.assertEqual(self.report(tab='summary', format='csv').status_code, 200)

    def test_shared_only_evidence_ratings_permissions(self):
        p = self.completions[0].project
        shared = StepPhoto.objects.create(project=p, step_index=0, digest='shared', image='shared.jpg')
        hidden = StepPhoto.objects.create(project=p, step_index=0, digest='private', image='private.jpg')
        self.post.shared_photos.add(shared)
        feed = self.client.get('/api/cesd/community/').json()
        self.assertEqual(feed['count'], 1)
        row = self.client.get(f'/api/cesd/community/{self.post.pk}/').json()['project']
        self.assertEqual(row['average_rating'], 4)
        self.assertEqual(row['rating_count'], 1)
        self.assertEqual([photo['id'] for photo in row['progress']], [shared.pk])
        self.assertEqual(self.client.get(f'/api/cesd/community/{self.post.pk}/photos/step/{hidden.pk}/').status_code, 404)
        self.client.logout()
        self.assertEqual(self.client.get('/api/cesd/community/').status_code, 401)
        self.client.force_login(self.people[0])
        self.assertEqual(self.client.get('/api/cesd/community/').status_code, 403)

    def test_checkbox_completion_timestamp_and_one_count_per_project(self):
        user = self.people[4]
        project = UserProject.objects.create(user=user, recommendation_id='checkbox', title='Checkbox guide', material='paper', steps=['Finish'], completed_steps=[])
        ApiToken.objects.create(user=user, token_hash=ApiToken.hash_token('checkbox-token'))
        with patch('predictions.project_views.timezone.now', return_value=self.stamp):
            response = self.client.patch(f'/api/projects/{project.pk}/steps/0/', data='{"completed":true}', content_type='application/json', HTTP_AUTHORIZATION='Bearer checkbox-token')
        self.assertEqual(response.status_code, 200)
        project.refresh_from_db()
        self.assertEqual(project.completed_at, self.stamp)
        # The clock patch also changes the staff session's sliding expiry.
        self.client.force_login(self.staff)
        self.assertEqual(self.report().json()['counts']['completed'], 4)
        CompletedProject.objects.create(project=project, user=user, name='Documented result', image='finished.jpg', completed_at=self.stamp)
        self.assertEqual(self.report().json()['counts']['completed'], 4)

    def test_resident_rating_update_no_self_or_staff_rating(self):
        token = 'rating-test-token'
        ApiToken.objects.create(user=self.people[1], token_hash=ApiToken.hash_token(token))
        path = f'/api/upcycling/community-feed/{self.post.pk}/rating/'
        response = self.client.post(path, data='{"score":5}', content_type='application/json', HTTP_AUTHORIZATION=f'Bearer {token}')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['post']['average_rating'], 5)
        self.assertEqual(CommunityRating.objects.count(), 1)
        self.assertEqual(self.client.post(path, data='{"score":0}', content_type='application/json', HTTP_AUTHORIZATION=f'Bearer {token}').status_code, 400)
        ApiToken.objects.create(user=self.staff, token_hash=ApiToken.hash_token('staff-rating-token'))
        self.assertEqual(self.client.post(path, data='{"score":3}', content_type='application/json', HTTP_AUTHORIZATION='Bearer staff-rating-token').status_code, 403)
        ApiToken.objects.create(user=self.people[0], token_hash=ApiToken.hash_token('self-rating-token'))
        self.assertEqual(self.client.post(path, data='{"score":3}', content_type='application/json', HTTP_AUTHORIZATION='Bearer self-rating-token').status_code, 403)

    def test_resources_groups_and_publication_activity(self):
        Policy.objects.create(title='Guideline', category='Guidelines', effective_date='2026-10-01', description='Text', content='Policy', status='Published', updated_by=self.staff)
        Material.objects.create(title='Learning', category='Paper', material_type='PDF Guide', attachment='file.pdf', updated_by=self.staff)
        rows = self.client.get('/api/cesd/resources/').json()
        self.assertEqual(rows['counts']['all'], 2)
        self.assertEqual(self.client.get('/api/cesd/resources/?group=guidelines&format=Text').json()['count'], 1)
        Policy.objects.update(published_at=self.stamp)
        data = self.report(tab='resources').json()
        self.assertEqual(data['counts']['policies'], 1)
        self.assertEqual(data['count'], 1)
        self.assertEqual(self.report(tab='resources', format='csv').status_code, 200)
