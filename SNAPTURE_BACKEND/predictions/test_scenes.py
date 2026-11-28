import json
import tempfile
from io import BytesIO
from unittest.mock import patch
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from PIL import Image, ImageDraw, ImageFilter
import numpy as np

from core.auth import issue_token
from .image_quality import frame_bounds, oriented_image, quality_report
from .models import PredictionRecord, ScanScene
from .scene_detector import clean_detections
from .scene_views import routing


class QualityTests(TestCase):
    def test_certh_output_is_advisory(self):
        image = Image.new('RGB', (240, 240), '#204030')
        image.paste('#c0b080', (120, 0, 240, 240))
        with patch('predictions.image_quality.photo_blur_warning', return_value=True):
            flags = quality_report(image)['flags']
        self.assertEqual([flag['code'] for flag in flags], ['possible_blur'])

    def test_darkness_only_when_flagged(self):
        self.assertIn('dark',[row['code'] for row in quality_report(Image.new('RGB',(100,100),'black'))['flags']])
        self.assertEqual(quality_report(Image.new('RGB',(320,320),'white'))['flags'],[])

    def test_softness_crowding_and_cutoff_are_conditional(self):
        rng = np.random.default_rng(42)
        image = Image.fromarray(rng.integers(0,255,(320,320,3),dtype=np.uint8))
        self.assertNotIn('blur',[row['code'] for row in quality_report(image)['flags']])
        # A heavily blurred high-contrast image triggers a possible-softness warning.
        block = Image.new('RGB',(320,320),'black'); block.paste('white',(160,0,320,320))
        self.assertIn('blur',[row['code'] for row in quality_report(block.filter(ImageFilter.GaussianBlur(12)))['flags']])
        codes = [row['code'] for row in quality_report(image,[[0,.1,.3,.4]]*9,single=True)['flags']]
        self.assertTrue({'edge_item','multiple_items','crowded'}.issubset(codes))

    def test_preview_cover_coordinates_and_invalid_frame(self):
        image = Image.new('RGB',(400,300))
        self.assertEqual(frame_bounds(image,{'aspect':1,'x':0,'y':0,'width':1,'height':1}),(50,0,350,300))
        for frame in ({'aspect':float('nan'),'x':0,'y':0,'width':1,'height':1}, {'aspect':1,'x':.5,'y':0,'width':1,'height':1},[]):
            with self.assertRaises(ValueError): frame_bounds(image,frame)

    def test_duplicate_boxes_and_invalid_scores_are_filtered(self):
        rows = [{'name':'paper','score':.6,'box':[.1,.1,.3,.3]}, {'name':'cardboard','score':.5,'box':[.1,.1,.3,.3]}, {'name':'x','score':float('nan'),'box':[0,0,1,1]}]
        kept,truncated = clean_detections(rows)
        self.assertEqual(len(kept),1); self.assertFalse(truncated)

    def test_nested_same_family_is_merged_without_growing_to_union(self):
        kept,_ = clean_detections([
            {'name':'plastic bottle','score':.7,'box':[.1,.1,.6,.6]},
            {'name':'plastic jug or container','score':.5,'box':[.15,.15,.55,.55]},
        ])
        self.assertEqual(len(kept),1)
        self.assertGreater(kept[0]['box'][0],.1)
        self.assertLess(kept[0]['box'][2],.6)

    def test_background_suppresses_duplicate_keyboard_region_not_foreground_item(self):
        kept,_ = clean_detections([
            {'name':'computer keyboard','score':.6,'box':[.1,.1,.8,.8]},
            {'name':'cloth or fabric scrap','score':.4,'box':[.11,.11,.79,.79]},
            {'name':'plastic bottle','score':.5,'box':[.2,.2,.3,.4]},
        ])
        self.assertEqual({row['name'] for row in kept},{'computer keyboard','plastic bottle'})


class SceneApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('scene-test')
        self.auth = {'HTTP_AUTHORIZATION':f'Bearer {issue_token(self.user)}'}
        temp = tempfile.TemporaryDirectory(); self.addCleanup(temp.cleanup)
        override = self.settings(MEDIA_ROOT=temp.name); override.enable(); self.addCleanup(override.disable)
        # Scene workflow tests use deterministic material evidence; classifier
        # integration is exercised separately with the real service boundary.
        def material(image, row):
            label=row.get('material','unknown_unsupported')
            if label=='unknown_unsupported':
                return {'label':label,'status':'not_applicable','basis':'outside test dataset scope'}
            return {'label':label,'raw_class':label,'confidence':row['score'],'threshold':.1,
                    'model_version':'dataset-candidate-unverified-test','status':'classified','basis':'test dataset model'}
        classifier=patch('predictions.scene_views.classify_detected_material',side_effect=material)
        classifier.start();self.addCleanup(classifier.stop)

    def upload(self, request_id='scene_request_123', frame=None):
        image = BytesIO(); Image.new('RGB',(200,100),'white').save(image,format='JPEG')
        fields = {'request_id':request_id,'image':SimpleUploadedFile('scene.jpg',image.getvalue(),content_type='image/jpeg')}
        if frame is not None: fields['frame'] = json.dumps(frame)
        return self.client.post('/api/scenes/',fields,**self.auth)

    def test_material_preview_uses_the_guide_crop_without_saving_a_scan(self):
        image=BytesIO()
        Image.new('RGB',(200,100),'brown').save(image,format='JPEG')
        def fields():
            return {'image':SimpleUploadedFile('main.jpg',image.getvalue(),content_type='image/jpeg'),
                    'frame':json.dumps({'aspect':1,'x':0,'y':0,'width':1,'height':1})}
        url='/api/scenes/material-preview/'
        self.assertEqual(self.client.post(url,fields()).status_code,401)
        base={'status':'classified','label':'cardboard','raw_class':'cardboard','confidence':.7,'threshold':.7}
        proposal={'name':'cardboard box or cardboard scrap','material':'cardboard','score':.6,'box':[.2,.2,.8,.8]}
        rows=[(proposal,base,base,'supported'),(proposal,base,{**base,'confidence':.699},'photo_review'),
              ({**proposal,'name':'plastic bottle','material':'unknown_unsupported'}, {**base,'confidence':.4},None,'photo_review'),
              ({**proposal,'name':'comb','material':'unknown_unsupported'},None,None,'out_of_scope'),
              ({**proposal,'name':'glass bottle or glass jar','material':'unknown_unsupported'},None,None,'special_handling'),
              ({**proposal,'name':'metal can','material':'unknown_unsupported'},None,None,'special_handling'),
              (proposal,{'status':'unavailable'},None,'unavailable')]
        supported_token=None
        disposal_token=None
        for target,evidence,guide,status in rows:
            with (self.subTest(status=status,target=target['name']),
                  patch('predictions.scene_views.model_status',return_value={'loaded':True}),
                  patch('predictions.scene_detector.preview_available',return_value=True),
                  patch('predictions.scene_detector.detect',return_value=([target],False)) as detect,
                  patch('predictions.material_preview.classify_material',return_value=guide),
                  patch('predictions.material_preview.classify_detected_material',return_value=evidence) as classify):
                response=self.client.post(url,fields(),**self.auth)
                self.assertEqual(response.status_code,200,response.content)
                result=response.json()
                self.assertEqual(result['status'],status)
                self.assertEqual(detect.call_args.args[0].size,(100,100))
                self.assertEqual(result.get('label'),'cardboard' if status=='supported' else None)
                if evidence is None:classify.assert_not_called()
                if status != 'unavailable':self.assertEqual(result['box'],[.35,.2,.65,.8])
                if status=='supported':supported_token=result['token']
                else:self.assertNotIn('token',result)
                if status=='out_of_scope':disposal_token=result['disposal_token']
                if target['name']=='plastic bottle':self.assertIn('recycling code',result['reason'])
        self.assertFalse(ScanScene.objects.exists())
        self.assertFalse(PredictionRecord.objects.exists())
        submission={'request_id':'test_with_preview','single_item':'1','material_preview_token':supported_token,
                    'scan_details':json.dumps({'mode':'single','quantity':1,'approximate_size':'A4'})}
        changed={**fields(),**submission,'frame':json.dumps({'aspect':2,'x':0,'y':0,'width':1,'height':1})}
        self.assertEqual(self.client.post('/api/scenes/',changed,**self.auth).status_code,409)
        self.assertFalse(ScanScene.objects.exists())
        with patch('predictions.scene_views.classify_material',side_effect=AssertionError('Reuse checked material')):
            response=self.client.post('/api/scenes/',{**fields(),**submission},**self.auth)
        self.assertEqual(response.status_code,201,response.content)
        record=PredictionRecord.objects.get()
        self.assertEqual(record.decision,'cardboard')
        self.assertEqual(record.image_quality['localized_box'],[.2,.2,.8,.8])
        self.assertIsNotNone(disposal_token)
        disposal={'request_id':'test_with_disposal','single_item':'1','material_preview_token':disposal_token,
                  'scan_details':json.dumps({'mode':'single','quantity':1,'approximate_size':'Not applicable',
                    'inspection_report':'none_seen','previous_contents':'No chemical contact known',
                    'condition_policy':'inspection-first-v1'})}
        response=self.client.post('/api/scenes/',{**fields(),**disposal},**self.auth)
        self.assertEqual(response.status_code,201,response.content)
        result=PredictionRecord.objects.get(model_class='comb').image_quality['result_snapshot']
        self.assertEqual(result['classification']['kind'],'disposal')
        self.assertFalse(result['suggestions']['items'])

        def condition(_record,_image,**context):
            found=[{'field':'visible_contamination','value':'suspected mold','certainty':'clear'}] if context['view']=='inside' else []
            return {'status':'available','validated':True,'observations':found}

        guided={**submission,'request_id':'test_with_interior','primary_view':'front','same_item_confirmed':'true',
                'scan_details':json.dumps({'mode':'single','quantity':1,'approximate_size':'A4',
                    'inspection_report':'none_seen','previous_contents':'No chemical contact known',
                    'condition_policy':'inspection-first-v1','capture_mode':'material-guided-v1'})}
        missing=self.client.post('/api/scenes/',{**fields(),**guided},**self.auth)
        self.assertEqual(missing.status_code,400,missing.content)
        with (patch('upcycling.human_assisted.condition_record',side_effect=condition),
              patch('predictions.material_classifier.classify_material',return_value=base) as identify_views):
            response=self.client.post('/api/scenes/',{**fields(),**guided,'view_names':json.dumps(['back','side','inside']),
                'view_frames':'[null,null,null]','additional_views':[fields()['image'] for _ in range(3)]},**self.auth)
        self.assertEqual(response.status_code,201,response.content)
        self.assertEqual(identify_views.call_count,2)
        record=PredictionRecord.objects.order_by('-pk').first()
        self.assertEqual(record.image_quality['result_snapshot']['classification']['kind'],'hazardous')
        self.assertEqual(record.additional_views.get(view='inside').observations['purpose'],'interior')

    def test_localized_paper_uses_crop_when_wider_guide_sees_background(self):
        from .material_preview import screen
        target={'name':'paper scrap','material':'paper','score':.6,'box':[.2,.2,.8,.8]}
        paper={'status':'classified','label':'paper','raw_class':'paper','confidence':.843,'threshold':.7}
        with (patch('predictions.scene_detector.detect',return_value=([target],False)),
              patch('predictions.material_preview.classify_detected_material',return_value=paper),
              patch('predictions.material_preview.classify_material') as guide):
            for wider,status in [('fabric_scraps','supported'),('cardboard','photo_review')]:
                with self.subTest(wider=wider):
                    guide.return_value={**paper,'label':wider,'raw_class':wider}
                    outcome,_=screen(Image.new('RGB',(200,100),'white'))
                    self.assertEqual(outcome['status'],status)

    def test_inspection_first_none_skips_inference_and_returns_project_ideas(self):
        image=BytesIO()
        Image.new('RGB',(200,100),'brown').save(image,format='JPEG')
        details={'mode':'single','quantity':1,'approximate_size':'A4','inspection_report':'none_seen',
                 'previous_contents':'No chemical contact known','condition_policy':'inspection-first-v1'}
        material={'label':'cardboard','raw_class':'cardboard','status':'classified','confidence':.9,'threshold':.7}
        with (patch('predictions.scene_views.model_status',return_value={'loaded':True}),
              patch('predictions.scene_views.classify_material',return_value=material),
              patch('upcycling.human_assisted.condition_record') as assess):
            response=self.client.post('/api/scenes/',{
                'request_id':'inspection_first_none','single_item':'1',
                'image':SimpleUploadedFile('item.jpg',image.getvalue(),content_type='image/jpeg'),
                'frame':json.dumps({'aspect':1,'x':0,'y':0,'width':1,'height':1}),
                'scan_details':json.dumps(details),
            },**self.auth)
        self.assertEqual(response.status_code,201,response.content)
        assess.assert_not_called()
        result=PredictionRecord.objects.get().image_quality['result_snapshot']['suggestions']
        self.assertEqual(result['verdict']['code'],'suitable')
        self.assertEqual(result['verdict']['basis'],'user_reported')
        self.assertTrue(result['items'])
        self.assertTrue(all(not idea['can_start'] for idea in result['items']))

    def test_guided_scan_requires_closeup_and_keeps_it_out_of_material_votes(self):
        image=BytesIO()
        Image.new('RGB',(200,100),'brown').save(image,format='JPEG')
        def photo():return SimpleUploadedFile('item.jpg',image.getvalue(),content_type='image/jpeg')
        frame=json.dumps({'aspect':1,'x':0,'y':0,'width':1,'height':1})
        details={'mode':'single','quantity':1,'approximate_size':'20 x 10 cm','inspection_report':'concern_photo'}
        fields={'request_id':'guided_concern_1','image':photo(),'single_item':'1','frame':frame,'scan_details':json.dumps(details)}
        self.assertEqual(self.client.post('/api/scenes/',fields,**self.auth).status_code,400)
        self.assertFalse(ScanScene.objects.exists())
        material={'label':'cardboard','raw_class':'cardboard','status':'classified','confidence':.9,'threshold':.7}
        with (patch('predictions.scene_views.model_status',return_value={'loaded':True}),
              patch('predictions.scene_views.classify_material',return_value=material),
              patch('predictions.material_classifier.classify_material',side_effect=AssertionError('Close-up is not material evidence'))):
            response=self.client.post('/api/scenes/',{**fields,'image':photo(),'concern_photo':photo(),'concern_frame':frame},**self.auth)
        self.assertEqual(response.status_code,201,response.content)
        record=PredictionRecord.objects.get()
        self.assertEqual(record.decision,'cardboard')
        self.assertEqual(record.additional_views.get().observations['purpose'],'closeup')
        self.assertFalse(record.image_quality['workflow'].get('inspection_confirmed'))

    def test_visible_inspection_saves_recommendations_with_known_material_history(self):
        image = BytesIO()
        Image.new('RGB', (200, 200), 'brown').save(image, format='JPEG')
        details = {'mode':'single','quantity':1,'approximate_size':'A4','inspection_report':'none_seen',
                   'condition_policy':'visible-inspection-v2','previous_contents':'No chemical contact known'}
        material = {'label':'cardboard','raw_class':'cardboard','status':'classified','confidence':.9,'threshold':.7}
        with (patch('predictions.scene_views.model_status',return_value={'loaded':True}),
              patch('predictions.scene_views.classify_material',return_value=material)):
            response = self.client.post('/api/scenes/', {
                'request_id':'visible_inspection_save','single_item':'1',
                'image':SimpleUploadedFile('item.jpg',image.getvalue(),content_type='image/jpeg'),
                'frame':json.dumps({'aspect':1,'x':0,'y':0,'width':1,'height':1}),
                'scan_details':json.dumps(details),
            }, **self.auth)
        self.assertEqual(response.status_code, 201, response.content)
        record = PredictionRecord.objects.get()
        self.assertEqual(record.image_quality['scan_details']['previous_contents'], 'No chemical contact known')
        url = f'/api/upcycling/predictions/{record.pk}/projects/'
        for _ in range(2):
            saved = self.client.post(url, json.dumps({'save_for_later':True}), content_type='application/json', **self.auth)
            self.assertEqual(saved.status_code, 200, saved.content)
        projects = self.client.get('/api/projects/', **self.auth).json()['projects']
        self.assertEqual(len(projects), 1)
        self.assertTrue(projects[0]['choose_idea'])
        self.assertEqual(projects[0]['progress_percent'], 0)
        self.assertEqual(projects[0]['source_prediction_id'], record.pk)
        self.assertTrue(projects[0]['reference']['saved_recommendations']['items'])
        record.image_quality['visual_assessment'] = {'status':'available','validated':True,
            'observations':[{'field':'damage','value':'major damage','certainty':'clear'}]}
        from upcycling.workflow import verdict
        from upcycling.assessment import visual_summary
        review = verdict(record)
        self.assertEqual(review['code'], 'condition_review')
        self.assertFalse(review['can_start'])
        self.assertTrue(any('front photo' in warning for warning in visual_summary(record)['conflicts']))
        record.image_quality['scan_details']['inspection_report'] = 'concern_photo'
        record.image_quality['visual_assessment'] = {'status':'unavailable','validated':False}
        self.assertNotIn('required_input', verdict(record))
        record.image_quality['visual_assessment'] = {'status':'available','validated':True,
            'observations':[{'field':'visible_contamination','value':'ordinary dirt','certainty':'clear'}]}
        self.assertEqual(verdict(record)['code'], 'requires_preparation')
        record.image_quality['visual_assessment']['observations'][0]['value'] = 'suspected mold'
        self.assertEqual(verdict(record)['code'], 'for_disposal')

    def test_paper_closeup_screen_returns_ready_stain_or_unclear_result(self):
        material = {'label':'paper','raw_class':'paper','status':'classified','confidence':.95,'threshold':.7}
        frame = json.dumps({'aspect':1,'x':0,'y':0,'width':1,'height':1})

        def upload(image):
            encoded = BytesIO()
            image.save(encoded, format='JPEG')
            return SimpleUploadedFile('paper.jpg', encoded.getvalue(), content_type='image/jpeg')

        paper = Image.new('RGB', (400, 400), (182, 180, 209))
        draw = ImageDraw.Draw(paper)
        for y in range(55, 360, 30):
            draw.line((40, y, 340, y), fill=(37, 35, 57), width=2)
        stained = paper.copy()
        ImageDraw.Draw(stained).ellipse((179, 159, 200, 173), fill=(126, 101, 78))
        for name, photo, kind, code in [
            ('clear', paper, 'supported', 'suitable'),
            ('stain', stained, 'disposal', 'for_disposal'),
            ('dark', Image.new('RGB', (400, 400), 'black'), 'supported', 'condition_review'),
        ]:
            with (self.subTest(name=name),
                  patch('predictions.scene_views.model_status', return_value={'loaded':True}),
                  patch('predictions.scene_views.classify_material', return_value=material),
                  patch('upcycling.human_assisted.condition_record', return_value={'status':'unavailable','validated':False,'observations':[]})):
                response = self.client.post('/api/scenes/', {
                    'request_id':'paper_closeup_' + name, 'single_item':'1', 'image':upload(paper.resize((500, 500))),
                    'frame':frame, 'concern_photo':upload(photo), 'concern_frame':frame,
                    'scan_details':json.dumps({'mode':'single','quantity':1,'approximate_size':'Legal',
                                               'inspection_report':'concern_photo','condition_policy':'visible-inspection-v2'}),
                }, **self.auth)
                self.assertEqual(response.status_code, 201, response.content)
                record = PredictionRecord.objects.latest('pk')
                snapshot = record.image_quality['result_snapshot']
                self.assertEqual(snapshot['classification']['kind'], kind)
                self.assertEqual(snapshot['suggestions'].get('verdict', snapshot['classification'])['code'], code)
                if name == 'clear':
                    self.assertTrue(snapshot['suggestions']['items'])
                if name == 'stain':
                    self.assertFalse(snapshot['suggestions']['items'])

    def test_view_check_warns_when_material_is_clearly_different(self):
        image = BytesIO()
        Image.new('RGB', (200, 200), 'brown').save(image, format='JPEG')
        other_material = {'label':'paper','raw_class':'paper','status':'classified','confidence':.95,'threshold':.7}
        with (patch('predictions.scene_views.model_status',return_value={'loaded':True}),
              patch('predictions.scene_detector.preview_available',return_value=True),
              patch('predictions.scene_views.classify_material',return_value=other_material)):
            response = self.client.post('/api/scenes/material-preview/', {
                'image':SimpleUploadedFile('item.jpg',image.getvalue(),content_type='image/jpeg'),
                'frame':json.dumps({'aspect':1,'x':0,'y':0,'width':1,'height':1}),
                'expected_material':'cardboard','expected_view':'back',
            }, **self.auth)
        self.assertEqual(response.json()['status'], 'photo_review')
        self.assertIn('different material', response.json()['reason'])

    def test_batch_saves_all_closeups_and_preserves_later_hazard_evidence(self):
        def photo(color):
            image=BytesIO()
            Image.new('RGB',(200,100),color).save(image,format='JPEG')
            return SimpleUploadedFile('item.jpg',image.getvalue(),content_type='image/jpeg')
        frame={'aspect':1,'x':0,'y':0,'width':1,'height':1}
        details={'mode':'batch','quantity':3,'approximate_size':'A4','inspection_report':'concern_photo',
                 'previous_contents':'No chemical contact known','usable_quantity':2,
                 'condition_policy':'inspection-first-v1','reported_concern':'minor_damage'}
        def fields(frames):
            return {'request_id':'guided_multiple_concerns','image':photo('brown'),'single_item':'1',
                    'frame':json.dumps(frame),'scan_details':json.dumps(details),
                    'concern_photo':[photo('tan'),photo('green')],'concern_frames':json.dumps(frames)}
        self.assertEqual(self.client.post('/api/scenes/',fields([frame]),**self.auth).status_code,400)
        material={'label':'cardboard','raw_class':'cardboard','status':'classified','confidence':.9,'threshold':.7}
        clear={'status':'available','validated':True,'observations':[]}
        hazard={**clear,'observations':[{'field':'visible_contamination','value':'suspected mold','certainty':'clear'}]}
        with (patch('predictions.scene_views.model_status',return_value={'loaded':True}),
              patch('predictions.scene_views.classify_material',return_value=material),
              patch('predictions.material_classifier.classify_material',side_effect=AssertionError('Close-up is not material evidence')),
              patch('upcycling.human_assisted.condition_record',side_effect=[clear,hazard]) as assess):
            response=self.client.post('/api/scenes/',fields([frame,frame]),**self.auth)
        self.assertEqual(response.status_code,201,response.content)
        self.assertEqual(assess.call_count,2)
        self.assertTrue(all(call.kwargs['view']=='close-up' for call in assess.call_args_list))
        record=PredictionRecord.objects.get()
        self.assertEqual(record.additional_views.count(),2)
        self.assertEqual(record.quantity,2)
        self.assertEqual(record.previous_contents,details['previous_contents'])
        self.assertEqual(record.image_quality['scan_details']['quantity'],3)
        self.assertEqual(record.image_quality['result_snapshot']['classification']['code'],'for_disposal')

    def test_resin_mark_continues_an_uncertain_bottle_without_inventing_a_model_score(self):
        image=BytesIO()
        Image.new('RGB',(200,100),'white').save(image,format='JPEG')
        def fields():
            return {'image':SimpleUploadedFile('main.jpg',image.getvalue(),content_type='image/jpeg'),
                    'frame':json.dumps({'aspect':1,'x':0,'y':0,'width':1,'height':1})}
        bottle={'name':'plastic bottle','material':'unknown_unsupported','score':.6,'box':[.2,.2,.8,.8]}
        evidence={'status':'classified','label':'unknown_unsupported','raw_class':'pete_bottles','confidence':.52,'threshold':.7}
        with (patch('predictions.scene_views.model_status',return_value={'loaded':True}),
              patch('predictions.scene_detector.preview_available',return_value=True),
              patch('predictions.scene_detector.detect',return_value=([bottle],False)),
              patch('predictions.material_preview.classify_detected_material',return_value=evidence)):
            response=self.client.post('/api/scenes/material-preview/',fields(),**self.auth)
        self.assertEqual(response.json()['status'],'photo_review')
        self.assertEqual(response.json()['resin_capture_plans'], {
            '1': {'views': ['back', 'top', 'bottom'], 'inside': True},
            '2': {'views': ['back', 'side', 'top', 'bottom'], 'inside': True},
        })
        submission={'request_id':'resin_code_preview','material_preview_token':response.json()['resin_review_token'],'single_item':'1',
                    'scan_details':json.dumps({'mode':'single','quantity':1,'approximate_size':'500 mL','inspection_report':'none_seen'})}
        rejected=self.client.post('/api/scenes/',{**fields(),**submission,'resin_code':'5'},**self.auth)
        self.assertEqual(rejected.status_code,409)
        accepted=self.client.post('/api/scenes/',{**fields(),**submission,'resin_code':'2'},**self.auth)
        self.assertEqual(accepted.status_code,201,accepted.content)
        record=PredictionRecord.objects.get()
        self.assertEqual(record.decision,'hdpe_containers')
        self.assertEqual(record.answers['resin_mark'],'HDPE code 2')
        self.assertEqual(record.image_quality['material_prediction']['status'],'user_reported_resin')
        self.assertEqual(record.confidence,0)

    def create(self, rows=None, request_id='scene_request_123', frame=None):
        """Construct a historical detector-era snapshot, never invoke retired OWL.

        These fixtures exercise legacy rendering, privacy, ownership and user
        corrections. New inference is covered by test_classifier_scans.
        """
        from django.core.files.base import ContentFile
        from django.http import JsonResponse as DjangoResponse
        def JsonResponse(payload,status=200):
            response=DjangoResponse(payload,status=status);response.json=lambda:json.loads(response.content);return response
        from core.assessment import refresh
        from .models import SceneItem
        from .scene_views import serialize_scene
        from .scene_detector import presentation,FILTER_VERSION,BACKGROUND_NAMES
        existing=ScanScene.objects.filter(user=self.user,request_id=request_id).first()
        if existing:return JsonResponse({'scene':serialize_scene(existing)},status=200)
        image=Image.new('RGB',(200,100),'white')
        try:bounds=frame_bounds(image,frame)
        except ValueError:return JsonResponse({'detail':'Invalid frame'},status=400)
        normalized=[bounds[0]/200,bounds[1]/100,bounds[2]/200,bounds[3]/100]
        scene=ScanScene.objects.create(user=self.user,request_id=request_id,width=200,height=100,frame=normalized,status='complete')
        data=BytesIO();image.save(data,format='JPEG');scene.image.save(request_id+'.jpg',ContentFile(data.getvalue()))
        if rows is None:rows=[{'name':'paper scrap','material':'paper','score':.22,'box':[.1,.1,.4,.8]}]
        kept,_=clean_detections(rows)
        cleaned=presentation(kept)
        scene.quality={'background_objects':[{'name':name,'count':sum(row['name']==name for row in rows)} for name in sorted({row['name'] for row in rows if row['name'] in BACKGROUND_NAMES})],'detection_filter':{'version':FILTER_VERSION,'excluded_count':sum(r['name'] in {'human leg','human hand','person'} for r in rows)}}
        scene.save()
        for row in cleaned:
            if row['detection_status'] in {'excluded','duplicate'}:continue
            from .scene_views import classify_detected_material
            material=classify_detected_material(image,row)
            label=material['label']
            record=PredictionRecord(user=self.user,model_class=row['name'],decision=label,title=label,confidence=material.get('confidence',0),threshold=material.get('threshold',1),model_version=material.get('model_version','legacy-test'),image_quality={'material_prediction':material,'detection_filter':{'status':row['detection_status'],'reason':row['detection_reason']},'alternatives':row.get('alternatives',[])})
            refresh(record);record.image.save(request_id+'-crop.jpg',ContentFile(data.getvalue()),save=False);record.save()
            box=[normalized[0]+row['box'][0]*(normalized[2]-normalized[0]),normalized[1]+row['box'][1]*(normalized[3]-normalized[1]),normalized[0]+row['box'][2]*(normalized[2]-normalized[0]),normalized[1]+row['box'][3]*(normalized[3]-normalized[1])]
            SceneItem.objects.create(scene=scene,prediction=record,name=row['name'],score=row['score'],box=box)
        return JsonResponse({'scene':serialize_scene(scene)},status=201)

    def test_items_get_real_boxes_but_no_automatic_approval(self):
        response = self.create(); self.assertEqual(response.status_code,201)
        scene = response.json()['scene']; item = scene['items'][0]
        self.assertEqual(item['box'],[.1,.1,.4,.8]); self.assertEqual(item['route']['key'],'review')
        self.assertEqual(item['suggested_group'],'recyclable')
        self.assertTrue(item['prediction']['needs_verification'])
        self.assertEqual(item['prediction']['recommendation_choices'],[])
        self.assertEqual(item['prediction']['image_quality']['alternatives'],[])
        self.assertEqual(item['prediction']['image_quality']['material_prediction']['label'],'paper')
        self.assertFalse(item['display_box'])
        self.assertEqual(item['detection_status'],'review')
        self.assertEqual(item['display_group'],'review')

    def test_no_detections_are_not_replaced_with_fake_boxes(self):
        result = self.create(rows=[]).json()['scene']
        self.assertEqual(result['items'],[]); self.assertEqual(PredictionRecord.objects.count(),0)

    def test_background_detections_stay_reviewable_without_waste_boxes(self):
        result = self.create(rows=[{'name':'computer keyboard','material':'unknown_unsupported','score':.6,'box':[.1,.1,.8,.8]}]).json()['scene']
        self.assertEqual(len(result['items']),1)
        self.assertTrue(result['items'][0]['background'])
        self.assertFalse(result['items'][0]['display_box'])
        self.assertEqual(result['items'][0]['display_group'],'special')
        self.assertEqual(result['background_objects'],[{'name':'computer keyboard','count':1}])
        self.assertEqual(PredictionRecord.objects.count(),1)

    def test_reported_chemical_contact_stays_in_special_handling_even_at_low_score(self):
        result = self.create().json()['scene']
        record = PredictionRecord.objects.get(pk=result['items'][0]['prediction']['id'])
        record.previous_contents = 'Chemical or cleaning product'
        record.save()
        refreshed = self.client.get(f"/api/scenes/{result['id']}/",**self.auth).json()['scene']
        self.assertEqual(refreshed['items'][0]['display_group'],'special')
        self.assertFalse(refreshed['items'][0]['display_box'])

    def test_request_retry_is_idempotent_and_reads_are_owner_only(self):
        first = self.create().json()['scene']
        again = self.upload().json()['scene']; self.assertEqual(first['id'],again['id'])
        self.assertEqual(ScanScene.objects.count(),1); self.assertEqual(PredictionRecord.objects.count(),1)
        other = User.objects.create_user('other-scene-test')
        response = self.client.get(f"/api/scenes/{first['id']}/",HTTP_AUTHORIZATION=f'Bearer {issue_token(other)}')
        self.assertEqual(response.status_code,404)
        self.assertEqual(self.client.get('/api/scenes/').status_code,401)

    def test_camera_frame_maps_boxes_back_to_full_image(self):
        scene = self.create(frame={'aspect':1,'x':0,'y':0,'width':1,'height':1}).json()['scene']
        self.assertEqual(scene['frame'],[.25,0,.75,1])
        self.assertAlmostEqual(scene['items'][0]['box'][0],.3)
        self.assertAlmostEqual(scene['items'][0]['box'][2],.45)

    def test_delete_removes_full_photo_and_crops(self):
        scene = self.create().json()['scene']; obj = ScanScene.objects.get(pk=scene['id'])
        record = obj.items.first().prediction
        photo = obj.image.path; crop = record.image.path
        view_paths = self.add_test_view_files(record)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.delete(f"/api/scenes/{obj.pk}/",**self.auth).status_code,200)
        from pathlib import Path
        self.assertFalse(Path(photo).exists()); self.assertFalse(Path(crop).exists())
        self.assertTrue(all(not path.exists() for path in view_paths))
        self.assertFalse(PredictionRecord.objects.exists())

    def add_test_view_files(self, record):
        from pathlib import Path
        from django.core.files.base import ContentFile

        paths = []
        for name, purpose in [('back','material_view'), ('inside','interior'), ('side','closeup')]:
            with record.image.open('rb') as source:
                view = record.additional_views.create(
                    view=name, image=ContentFile(source.read(), name=f'{name}.jpg'),
                    request_id=name, observations={'purpose':purpose},
                )
            paths.append(Path(view.image.path))
        return paths

    def test_detector_missing_and_bad_frame_return_actionable_errors(self):
        with patch('predictions.scene_detector.available',return_value=False), patch('predictions.scene_views.model_status',return_value={'loaded':False}):
            self.assertEqual(self.upload().status_code,503)
        self.assertEqual(self.create(frame={'aspect':1,'x':1,'y':1,'width':1,'height':1}).status_code,400)

    def test_windows_block_explains_pc_runtime_failure_and_keeps_retry_available(self):
        from . import scene_detector
        with patch('predictions.scene_detector.available', return_value=True), patch(
                'predictions.scene_views.classify_material', side_effect=ImportError(
                    'DLL load failed while importing _regex: An Application Control policy has blocked this file.')):
            response = self.upload()
        self.assertEqual(response.status_code, 503)
        self.assertIn('Windows Security on the computer', response.json()['detail'])
        self.assertIn('Smart App Control', response.json()['detail'])
        self.assertNotIn('Try another photo', response.json()['detail'])
        self.assertFalse(ScanScene.objects.exists())
        self.assertFalse(PredictionRecord.objects.exists())
        self.assertFalse(scene_detector.inference_lock.locked())
        self.assertEqual(self.create().status_code, 201)

    def test_dataset_model_can_classify_the_whole_photo_without_fabricating_a_detection_score(self):
        material={'label':'cardboard','raw_class':'cardboard','confidence':.93,'threshold':.8,
                  'model_version':'dataset-candidate-unverified-test','status':'classified','basis':'Model trained on SNAPTURE_ML/data'}
        with patch('predictions.scene_detector.available',return_value=False), patch('predictions.scene_views.model_status',return_value={'loaded':True}), patch('predictions.scene_views.classify_material',return_value=material):
            response=self.upload()
        self.assertEqual(response.status_code,201)
        item=response.json()['scene']['items'][0]
        self.assertEqual(item['prediction']['decision'],'cardboard')
        self.assertEqual(item['prediction']['confidence'],.93)
        self.assertIsNone(item['identification']['object_prediction']['confidence'])
        self.assertEqual(item['identification']['object_prediction']['source'],'whole_image_classifier')
        self.assertEqual(item['identification']['material_prediction']['confidence'],.93)
        self.assertFalse(item['display_box'])
        self.assertNotIn('edge_item',[flag['code'] for flag in response.json()['scene']['quality']['flags']])

    def test_scene_uses_crop_classifier_even_when_its_label_disagrees_with_the_detector(self):
        material={'label':'cardboard','raw_class':'cardboard','confidence':.93,'threshold':.8,
                  'model_version':'dataset-candidate-unverified-test','status':'classified','basis':'Model trained on SNAPTURE_ML/data'}
        with patch('predictions.scene_views.classify_detected_material',return_value=material):
            response=self.create()
        item=response.json()['scene']['items'][0]
        self.assertEqual(item['name'],'paper scrap')
        self.assertEqual(item['score'],.22)
        self.assertEqual(item['prediction']['decision'],'cardboard')
        self.assertEqual(item['identification']['material_prediction']['confidence'],.93)

    def test_negative_category_is_not_mistaken_for_recyclable(self):
        prediction = {'previous_contents':'','assessment':{'segregation':{'status':'available','category':'Non-recyclable'}}}
        self.assertEqual(routing(prediction)['key'],'review')

    def test_clearing_history_removes_scene_images_too(self):
        scene = self.create().json()['scene']
        record = ScanScene.objects.get(pk=scene['id']).items.first().prediction
        view_paths = self.add_test_view_files(record)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.delete('/api/predictions/clear/',**self.auth).status_code,200)
        self.assertTrue(all(not path.exists() for path in view_paths))
        self.assertEqual(ScanScene.objects.count(),0)

    def select(self, scene, ids, names=None):
        return self.client.post(f"/api/scenes/{scene['id']}/disposal-selection/",
                                json.dumps({'item_ids':ids, 'object_names':names or {}}),
                                content_type='application/json', **self.auth)

    def test_phone_and_towel_are_selectable_without_overwriting_predictions(self):
        scene = self.create(rows=[
            {'name':'mobile phone','material':'unknown_unsupported','score':.7,'box':[.1,.1,.4,.6]},
            {'name':'towel','material':'fabric_scraps','score':.6,'box':[.08,.08,.8,.9]},
        ]).json()['scene']
        self.assertFalse(scene['disposal_selection']['confirmed'])
        self.assertFalse(any(item['identification']['selected_for_disposal'] for item in scene['items']))
        phone, towel = scene['items']
        result = self.select(scene, [phone['id'],towel['id']]).json()['scene']
        self.assertEqual([row['handling']['route'] for row in result['items']], ['special_handling','requires_information'])
        self.assertTrue(result['items'][0]['identification']['selected_for_disposal'])
        self.assertEqual(result['items'][0]['prediction']['raw_model_class'], 'mobile phone')
        self.assertEqual(result['items'][0]['score'], .7)
        self.assertIsNone(result['items'][0]['identification']['material_prediction']['confidence'])
        self.assertIsNone(result['items'][0]['identification']['ai_waste_category'])
        deselected = self.select(scene, [phone['id']]).json()['scene']['items'][1]
        self.assertFalse(deselected['identification']['selected_for_disposal'])
        self.assertEqual(deselected['handling']['route'], 'not_selected')

    def test_unknown_plastic_subtype_and_low_confidence_never_become_approved_projects(self):
        scene = self.create(rows=[{'name':'plastic bottle','material':'unknown_unsupported','score':.12,'box':[.1,.1,.4,.8]}]).json()['scene']
        item = self.select(scene, [scene['items'][0]['id']]).json()['scene']['items'][0]
        self.assertEqual(item['identification']['material_prediction']['title'], 'Plastic — subtype unconfirmed')
        self.assertEqual(item['handling']['route'], 'requires_information')
        self.assertFalse(item['handling']['upcycling_eligible'])
        self.assertEqual(item['prediction']['recommendation_choices'], [])

    def test_outside_material_database_keeps_no_verified_method_and_original_user_correction(self):
        scene = self.create(rows=[{'name':'wallet','material':'unknown_unsupported','score':.8,'box':[.1,.1,.4,.8]}]).json()['scene']
        item = scene['items'][0]
        corrected = self.select(scene,[item['id']],{str(item['id']):'cellphone'}).json()['scene']['items'][0]
        self.assertEqual(corrected['name'], 'wallet')
        self.assertEqual(corrected['identification']['user_object_name'],'cellphone')
        self.assertEqual(corrected['handling']['route'],'special_handling')
        self.assertEqual(corrected['prediction']['confidence'],0)
        self.assertEqual(corrected['prediction']['decision'],'unknown_unsupported')
        unknown = self.select(scene,[item['id']],{str(item['id']):''}).json()['scene']['items'][0]
        self.assertEqual(unknown['handling']['route'],'screening_pending')

    def test_confirmed_supported_material_without_reviewed_project_says_so(self):
        scene = self.create().json()['scene']; item = scene['items'][0]
        response = self.client.patch(f"/api/predictions/{item['prediction']['id']}/",json.dumps({
            'answers':{'material_confirmation':'paper'}, 'condition':'Clean and dry',
        }),content_type='application/json',**self.auth)
        self.assertEqual(response.status_code,200)
        result = self.select(scene,[item['id']]).json()['scene']['items'][0]
        self.assertEqual(result['handling']['route'],'screening_pending')
        self.assertFalse(result['handling']['upcycling_eligible'])

    def test_selection_validation_owner_scope_and_failed_detection(self):
        scene = self.create().json()['scene']; item = scene['items'][0]
        for ids in ([], [True], [item['id'],item['id']], [99999]):
            self.assertEqual(self.select(scene,ids).status_code,400)
        self.assertEqual(self.select(scene,[item['id']],{str(item['id']):'x'*121}).status_code,400)
        other = User.objects.create_user('other-disposal')
        result = self.client.post(f"/api/scenes/{scene['id']}/disposal-selection/",json.dumps({'item_ids':[item['id']]}),
                                 content_type='application/json',HTTP_AUTHORIZATION=f'Bearer {issue_token(other)}')
        self.assertEqual(result.status_code,404)
        self.assertEqual(self.client.post('/api/scenes/',{'request_id':'empty_image_test'},**self.auth).status_code,415)
        for data in (b'',b'not an image'):
            self.assertEqual(self.client.post('/api/scenes/',{'request_id':'invalid_image_test','image':SimpleUploadedFile('bad.jpg',data,content_type='image/jpeg')},**self.auth).status_code,400)
        with patch('predictions.scene_detector.available',return_value=True), patch('predictions.scene_views.classify_material',side_effect=RuntimeError('test failure')):
            self.assertEqual(self.upload('failure_request_test').status_code,503)

    def test_disposal_selection_and_handling_history_remain_attached_to_original_scene(self):
        scene = self.create().json()['scene']; item = scene['items'][0]
        expected = self.select(scene,[item['id']]).json()['scene']
        self.create(rows=[{'name':'battery','material':'unknown_unsupported','score':.8,'box':[.1,.1,.4,.8]}], request_id='newer_scene_test')
        with patch('predictions.views.assess',side_effect=AssertionError('History must not reassess')):
            saved = self.client.get(f"/api/scenes/{scene['id']}/?history=1",**self.auth).json()['scene']
        self.assertEqual(saved['items'][0]['handling'],expected['items'][0]['handling'])
        self.assertEqual(saved['disposal_selection']['item_ids'],[item['id']])
        self.assertNotIn('battery',str(saved['items'][0]['handling']))

    def test_manual_region_name_is_a_user_report_and_special_route_survives_material_misreport(self):
        from django.core.management import call_command
        from core.test_support import expert_project_fixtures
        call_command('seed_reference_guidance',verbosity=0); expert_project_fixtures()
        scene = self.create().json()['scene']
        added = self.client.post(f"/api/scenes/{scene['id']}/items/",json.dumps({'box':[.1,.1,.5,.8],'request_id':'manual_object_test'}),content_type='application/json',**self.auth).json()['scene']
        item = added['items'][-1]
        result = self.select(added,[item['id']],{str(item['id']):'phone'}).json()['scene']['items'][-1]
        self.assertEqual(result['identification']['object_prediction']['source'],'user_marked_region')
        self.assertIsNone(result['identification']['object_prediction']['confidence'])
        changed = self.client.patch(f"/api/predictions/{item['prediction']['id']}/",json.dumps({
            'quantity':1,'condition':'Clean and dry','previous_contents':'No chemical contact known',
            'answers':{'material_confirmation':'paper','paper_surface':'Plain uncoated material without personal details','contamination':'None known','moisture':'Dry'},
        }),content_type='application/json',**self.auth)
        self.assertEqual(changed.status_code,200)
        self.assertEqual(changed.json()['prediction']['recommendation_choices'],[])
        saved = self.client.get(f"/api/scenes/{scene['id']}/?history=1",**self.auth).json()['scene']['items'][-1]
        self.assertEqual(saved['handling']['route'],'special_handling')

    def test_overlapping_phone_and_towel_stay_distinct_when_detected(self):
        kept, _ = clean_detections([
            {'name':'mobile phone','score':.7,'box':[.1,.1,.7,.7]},
            {'name':'towel','score':.6,'box':[.09,.09,.72,.72]},
        ])
        self.assertEqual({row['name'] for row in kept},{'mobile phone','towel'})

    def test_matching_reviewed_project_route_keeps_sources_in_project_snapshot(self):
        # Synthetic approvals exist ONLY in this isolated test database.
        from django.core.management import call_command
        from core.test_support import expert_project_fixtures
        call_command('seed_reference_guidance',verbosity=0); expert_project_fixtures()
        scene = self.create().json()['scene']; item = scene['items'][0]
        self.client.post(f"/api/scenes/{scene['id']}/disposal-selection/",json.dumps({'item_ids':[item['id']], 'object_names':{str(item['id']):'paper scrap'}}),content_type='application/json',**self.auth)
        response = self.client.patch(f"/api/predictions/{item['prediction']['id']}/",json.dumps({
            'quantity':1,'condition':'Clean and dry','previous_contents':'No chemical contact known',
            'answers':{'material_confirmation':'paper','paper_surface':'Plain uncoated material without personal details','contamination':'None known','moisture':'Dry'},
        }),content_type='application/json',**self.auth)
        self.assertEqual(response.status_code,200)
        saved = self.client.get(f"/api/scenes/{scene['id']}/?history=1",**self.auth).json()['scene']['items'][0]
        self.assertEqual(saved['handling']['route'],'eligible')
        self.assertTrue(saved['handling']['upcycling_eligible'])
        self.assertEqual(saved['handling']['recommendations'],[])
        recommendation = self.client.post(f"/api/predictions/{item['prediction']['id']}/recommendations/",**self.auth).json()['recommendations'][0]
        self.assertIn('source',recommendation['review'])
        selected = self.client.post(f"/api/predictions/{item['prediction']['id']}/recommendation/",json.dumps({'recommendation_id':recommendation['id']}),content_type='application/json',**self.auth)
        self.assertEqual(selected.status_code,200)
        project = self.client.post('/api/projects/',json.dumps({'prediction_id':item['prediction']['id']}),content_type='application/json',**self.auth)
        self.assertIn(project.status_code,(200,201))
        self.assertEqual(project.json()['project']['reference']['source'],recommendation['review']['source'])
