"""HTTP contracts for the full camera workflow with deterministic model responses."""
import json
from io import BytesIO
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, override_settings
from PIL import Image, ImageDraw

from core.auth import issue_token
from predictions.models import PredictionRecord


FRAME = {'aspect': 1, 'x': 0, 'y': 0, 'width': 1, 'height': 1}
CASES = [
    ('paper', 'sheet of printed paper', 'A4', 'paper_gift_wrap', ['back'], False),
    ('cardboard', 'cardboard box or cardboard scrap', '50 x 30 cm', 'cardboard_organizer', ['back', 'side'], True),
    ('pete_bottles', 'plastic bottle', '750 mL', 'pete_planter', ['back', 'top', 'bottom'], True),
    ('hdpe_containers', 'plastic jug or container', '1 L', 'hdpe_planter', ['back', 'side', 'top', 'bottom'], True),
    ('fabric_scraps', 'cloth or fabric scrap', '30 x 25 cm', 'fabric_cleaning_cloth', ['back'], False),
    ('dry_untreated_wood_scraps', 'wood scrap', '30 x 15 x 2 cm', 'wood_marker', ['back', 'side', 'bottom'], False),
    ('coconut_shells', 'coconut shell', '12 cm', 'coconut_bowl', ['side', 'bottom'], True),
]


@override_settings(SNAPTURE_VISUAL_ASSESSOR='', SNAPTURE_VISUAL_ASSESSOR_VALIDATION={})
class CameraEndToEndTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = get_user_model().objects.create_user('camera-end-to-end')
        call_command('prepare_project_requirements', verbosity=0)
        call_command('publish_catalog_requirements', verbosity=0)

    def setUp(self):
        photos = TemporaryDirectory()
        self.addCleanup(photos.cleanup)
        self.enterContext(self.settings(MEDIA_ROOT=photos.name))
        self.auth = {'HTTP_AUTHORIZATION': 'Bearer ' + issue_token(self.user)}
        self.photo_index = 0

    def photo(self, index=None):
        if index is None:
            self.photo_index += 1
            index = self.photo_index
        image = Image.new('RGB', (256, 256), (60, 60, 60))
        draw = ImageDraw.Draw(image)
        draw.rectangle((38, 36, 218, 220), fill=(239, 239, 239))
        draw.text((75, 70), f'Evidence {index}', fill=(10, 10, 10))
        draw.rectangle((60, 94, 190, 110), fill=(index % 255, 50, 150))
        out = BytesIO()
        image.save(out, format='JPEG')
        return SimpleUploadedFile('evidence.jpg', out.getvalue(), content_type='image/jpeg')

    def json_post(self, path, data, expected=200):
        response = self.client.post(path, data, content_type='application/json', **self.auth)
        self.assertEqual(response.status_code, expected, response.content)
        return response.json()

    def get(self, path):
        response = self.client.get(path, **self.auth)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def preview(self, name, material, photo, **fields):
        proposal = {'name': name, 'material': material, 'box': [.15, .14, .85, .86], 'score': .92}
        with (patch('predictions.scene_views.model_status', return_value={'loaded': True}),
              patch('predictions.scene_detector.preview_available', return_value=True),
              patch('predictions.scene_detector.detect', return_value=([proposal], False))):
            response = self.client.post('/api/scenes/material-preview/',
                                        {'image':photo, 'frame':json.dumps(FRAME), **fields}, **self.auth)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def scan(self, material, name, size, angles, inside, concern=None, previous_contents='No chemical contact known'):
        match={'status':'classified','label':material,'raw_class':material,'confidence':.94,'threshold':.7}
        detected='unknown_unsupported' if material in {'pete_bottles','hdpe_containers'} else material
        main_index = self.photo_index + 1
        with (patch('predictions.material_preview.classify_detected_material', return_value=match),
              patch('predictions.material_preview.classify_material', return_value=match),
              patch('predictions.scene_views.classify_material', return_value=match),
              patch('predictions.material_classifier.classify_material', return_value=match),
              patch('predictions.image_quality.quality_report', return_value={'flags': []}),
              patch('predictions.scene_views.privacy_copy', side_effect=lambda image:(image, {})),
              patch('upcycling.scan_sessions.privacy_copy', side_effect=lambda image:(image, {}))):
            main = self.preview(name, detected, self.photo())
            self.assertEqual(main['status'], 'supported', main)
            self.assertEqual(main['capture_plan'], {'views':angles,'inside':inside})
            views = angles + (['inside'] if inside else [])
            for angle in views:
                checked=self.preview(name, detected, self.photo(), expected_material=material,
                                     expected_view=angle, focus_view='1')
                self.assertEqual(checked['status'], 'view_ready', checked)
            details={'mode':'batch','quantity':10,'approximate_size':size,'condition_policy':'visible-inspection-v2',
                     'capture_mode':'material-guided-v1','inspection_report':'none_seen',
                     'previous_contents':previous_contents}
            if concern:
                details.update(inspection_report='concern_photo',reported_concern=concern,
                               usable_quantity=0 if concern=='contamination' else 7)
            fields={'image':self.photo(main_index),'frame':json.dumps(FRAME),'single_item':'1',
                    'request_id':f'camera_audit_{main_index}','material_preview_token':main['token'],
                    'primary_view':'front','same_item_confirmed':'true','view_names':json.dumps(views),
                    'view_frames':json.dumps([FRAME]*len(views)),'additional_views':[self.photo() for _ in views],
                    'scan_details':json.dumps(details)}
            if concern=='stain':
                fields.update(concern_photo=self.photo(),concern_frames=json.dumps([FRAME]))
            response=self.client.post('/api/scenes/',fields,**self.auth)
        self.assertEqual(response.status_code, 201, response.content)
        scene=response.json()['scene']
        self.assertEqual(scene['status'],'complete')
        scene=self.get(f"/api/scenes/{scene['id']}/")['scene']
        prediction_id=scene['items'][0]['prediction']['id']
        result=self.get(f'/api/upcycling/predictions/{prediction_id}/result/')['snapshot']
        self.assertEqual([photo['view'] for photo in result['photos'] if photo['view']!='inside'][:len(angles)+1],
                         ['front',*angles])
        return prediction_id,result

    def test_scan_to_saved_project_for_every_supported_material(self):
        for material,name,size,idea,angles,inside in CASES:
            with self.subTest(material=material):
                prediction_id,result=self.scan(material,name,size,angles,inside,concern='stain')
                self.assertEqual(result['classification']['batch_warning'],{'usable':7,'excluded':3})
                base=f'/api/upcycling/predictions/{prediction_id}/'
                choice=self.get(base+'projects/')
                self.assertEqual(choice['facts']['quantity'],7)
                self.assertIn(idea,[row['id'] for row in choice['items']])
                self.json_post(base+'projects/',{'recommendation_id':idea},expected=409)
                facts={'project_checks':{idea:{'tools':True,'additional_materials':True,'safety':True}}}
                if material in {'pete_bottles','hdpe_containers'}:
                    facts['resin_mark']='PET/PETE code 1' if material=='pete_bottles' else 'HDPE code 2'
                if material=='dry_untreated_wood_scraps':
                    facts['wood_treatment']='Known untreated and free of paint, mold and hardware'
                response=self.client.patch(base+'assessment/',{'facts':facts},content_type='application/json',**self.auth)
                self.assertEqual(response.status_code,200,response.content)
                project=self.json_post(base+'projects/',{'recommendation_id':idea})['project']
                pid=project['id']
                path=f'/api/upcycling/projects/{pid}/'
                self.assertTrue(project['verification_capabilities']['manual_confirmation_available'])
                self.assertEqual(self.client.post(path+'final/',{'image':self.photo()},**self.auth).status_code,409)
                pending=self.client.post(path+'steps/0/',{'image':self.photo()},**self.auth).json()['project']
                self.assertEqual(pending['completed_steps'],[])
                self.assertEqual(pending['step_photos'][0]['assessment']['status'],'unavailable')
                self.json_post(path+'manual-confirmation/',{'acknowledged':True})
                project=self.json_post(path+'steps/0/',{'confirm_photo_id':pending['step_photos'][0]['id']})['project']
                self.assertEqual(project['completed_steps'],[0])
                for index in range(1,len(project['steps'])):
                    response=self.client.post(path+f'steps/{index}/',{'image':self.photo(),'step_confirmed':'true'},**self.auth)
                    self.assertEqual(response.status_code,200,response.content)
                    self.assertEqual(response.json()['project']['completed_steps'],list(range(index+1)))
                latest=self.get(path)['project']
                for evidence in latest['step_photos']:
                    image=self.client.get(evidence['image_url'],**self.auth)
                    self.assertEqual(image.status_code,200)
                    image.close()
                response=self.client.post(path+'final/',{'image':self.photo(),'final_confirmed':'true'},**self.auth)
                self.assertEqual(response.status_code,200,response.content)
                final=response.json()['project']['final_assessments'][0]
                self.assertEqual(final['verdict'],'user_confirmed')
                image=self.client.get(final['image_url'],**self.auth)
                self.assertEqual(image.status_code,200)
                image.close()
                completed=self.json_post('/api/upcycling/completions/',{'project_id':pid,'materials':[{'name':material,'quantity':1}]})
                self.assertEqual(completed['completion']['verification_status'],'user_confirmed')
                image=self.client.get(completed['completion']['image_url'],**self.auth)
                self.assertEqual(image.status_code,200)
                image.close()

    def test_mold_report_and_disposal_routes_stop_project_start(self):
        _,result=self.scan(*CASES[0][:3],*CASES[0][4:],concern='contamination')
        self.assertEqual(result['classification']['kind'],'hazardous')
        self.assertFalse(result['suggestions']['items'])
        _,result=self.scan(*CASES[3][:3],*CASES[3][4:],previous_contents='Chemical or cleaning product')
        self.assertEqual(result['classification']['kind'],'hazardous')
        self.assertFalse(result['suggestions']['items'])
        for name,status,compost,handling in [('glass bottle or glass jar','special_handling',False,'separate'),
                                            ('metal can','special_handling',False,'separate'),
                                            ('broken glass','special_handling',False,'hazardous'),
                                            ('food scraps or fruit peel','out_of_scope',True,None),
                                            ('comb','out_of_scope',False,None)]:
            with self.subTest(name=name):
                result=self.preview(name,'unknown_unsupported',self.photo())
                self.assertEqual(result['status'],status,result)
                self.assertEqual(bool(result.get('compost_candidate')),compost)
                self.assertEqual(result.get('handling_kind'),handling)
                self.assertNotIn('token',result)
        self.assertEqual(PredictionRecord.objects.filter(user=self.user).count(),2)
