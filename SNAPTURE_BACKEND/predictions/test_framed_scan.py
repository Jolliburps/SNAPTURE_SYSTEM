from types import SimpleNamespace
from unittest.mock import patch

from django.test import SimpleTestCase
from PIL import Image

from . import scene_detector as detector
from .framed_scan import FrameReviewRequired, select_region, crop_bounds
from .material_classifier import recognition_result


def row(name='paper scrap', score=.8, box=None, material='paper', **extra):
    return {'name':name, 'material':material, 'score':score,
            'box':box or [.15,.15,.85,.85], **extra}


class FramedScanPolicyTests(SimpleTestCase):
    def test_slow_main_detection_skips_optional_retries(self):
        from .material_preview import screen

        with (patch.object(detector, 'detect', return_value=([], False)) as detect,
              patch('predictions.material_preview.monotonic', side_effect=[0, 46, 46]),
              patch('predictions.material_preview.centered_region') as centered):
            result, _ = screen(Image.new('RGB', (400, 400)))
        self.assertEqual(result['status'], 'photo_review')
        detect.assert_called_once()
        centered.assert_not_called()

    def test_all_seven_categories_share_foreground_selection_and_crop(self):
        from core.materials import SCOPE_LABELS
        from .material_classifier import PLASTIC_MATERIALS
        covered = set()
        for name, material in detector.PROMPTS:
            if material not in SCOPE_LABELS and name != 'plastic bottle':
                continue
            with self.subTest(query=name):
                target = row(name, .9, [.2,.2,.8,.8], material=material)
                background = row('computer mouse', .4, [.01,.01,.12,.12], material=None)
                context = [row(name, .99, [0,0,1,1], material=None) for name in ('person','human arm','dog','cat')]
                cleaned, _ = detector.clean_detections([target, background, *context])
                selected = self.select(cleaned, faces_present=True)
                self.assertEqual(selected['name'], name)
                bounds = crop_bounds(Image.new('RGB',(200,200)), selected)
                self.assertGreater(bounds[0], 0)
                self.assertLess(bounds[2], 200)
                covered.update(PLASTIC_MATERIALS if name == 'plastic bottle' else {material})
        self.assertEqual(covered, set(SCOPE_LABELS))

    def select(self, rows, **options):
        return select_region(detector.presentation(rows), **options)

    def test_holding_hand_does_not_delete_or_block_target(self):
        proposals = [row(), row('human hand',.95,[.2,.6,.6,.95],material=None)]
        cleaned, _ = detector.clean_detections(proposals)
        self.assertIn('paper scrap', {value['name'] for value in cleaned})
        self.assertEqual(self.select(cleaned)['name'], 'paper scrap')

    def test_disagreeing_same_region_becomes_one_review_not_multiple_objects(self):
        selected = self.select([row(), row('cardboard box or cardboard scrap',.75,[.16,.16,.84,.84],material='cardboard')])
        self.assertEqual(selected['detection_status'], 'review')
        self.assertEqual(len(selected['alternatives']), 1)

    def test_distinct_objects_do_not_merge_via_a_chain_of_boxes(self):
        with self.assertRaises(FrameReviewRequired) as error:
            self.select([row(box=[0,0,.4,.8]), row(box=[.3,0,.7,.8]), row(box=[.6,0,1,.8])])
        self.assertEqual(error.exception.code, 'multiple_items_in_frame')

    def test_small_center_target_can_be_over_a_large_keyboard(self):
        selected = self.select([row(box=[.35,.3,.65,.6]),
                                row('computer keyboard',.9,[0,0,1,1],material=None)])
        self.assertEqual(selected['name'], 'paper scrap')

    def test_centered_mirror_outweighs_smaller_background_detections(self):
        selected = self.select([row('tabletop vanity mirror', .39, [.25,.2,.75,.8], material='unknown_unsupported'),
                                row('drinking cup or tumbler', .67, [.77,.68,1,1], material='unknown_unsupported'),
                                row('human hand', .95, [.1,.5,.48,.92], material=None)])
        self.assertEqual(selected['name'], 'tabletop vanity mirror')

    def test_centered_phone_outweighs_the_wristwatch_on_the_holding_hand(self):
        selected = self.select([row('mobile phone', .85, [.36,.03,.87,.90], material='unknown_unsupported'),
                                row('wristwatch', .38, [.13,.51,.32,.85], material=None),
                                row('human hand', .29, [.21,.01,.90,.83], material=None)])
        self.assertEqual((selected['name'], selected['detection_status']), ('mobile phone', 'accepted'))

    def test_centered_mouse_is_a_target_but_mouse_at_edge_stays_in_review(self):
        for box, status in [([.29,.25,.68,.79],'accepted'), ([.01,.04,.2,.5],'review')]:
            with self.subTest(status=status):
                selected = self.select([row('computer mouse', .8, box, material=None)])
                self.assertEqual(selected['detection_status'], status)

    def test_main_photo_disposal_guidance_follows_the_selected_region(self):
        from .material_preview import screen

        image = Image.new('RGB', (200, 200))
        cases = [
            ('plastic sachet', 'out_of_scope', 'residual waste'),
            ('computer mouse', 'out_of_scope', 'e-waste collection'),
            ('leftover cooked food', 'out_of_scope', 'biodegradable waste collection'),
            ('food scraps or fruit peel', 'out_of_scope', 'home compost'),
            ('banana peel', 'out_of_scope', 'home compost'),
            ('metal can', 'special_handling', 'sharp metal edges'),
            ('glass bottle or glass jar', 'special_handling', 'intact glass bottles'),
            ('broken glass', 'special_handling', 'sturdy, closed container'),
            ('stuffed toy', 'out_of_scope', 'donating'),
            ('unfamiliar discarded object', 'photo_review', 'could not be identified'),
        ]
        for name, status, copy in cases:
            with self.subTest(name=name):
                candidate = row(name, material='unknown_unsupported')
                with (patch.object(detector, 'detect', return_value=([candidate], False)),
                      patch('predictions.material_preview.classify_material', return_value={'status':'unavailable'})):
                    result, selected = screen(image)
                self.assertEqual(result['status'], status)
                self.assertIn(copy, result['reason'])
                self.assertEqual(bool(result.get('compost_candidate')), name in {'leftover cooked food','food scraps or fruit peel','banana peel'})
                self.assertNotIn('label', result)
                self.assertEqual(selected['box'], candidate['box'])

    def test_weak_fabric_outline_needs_two_agreeing_material_checks(self):
        from .material_preview import screen

        image = Image.new('RGB', (200, 200))
        target = row('towel', .23, [.2,.2,.8,.8], material='fabric_scraps')
        fabric = {'status':'classified','label':'fabric_scraps','raw_class':'fabric_scraps',
                  'confidence':.9,'threshold':.7}
        for guide, expected in [(fabric,'supported'),({**fabric,'confidence':.69},'photo_review'),
                                ({**fabric,'label':'paper','raw_class':'paper'},'photo_review')]:
            with (self.subTest(expected=expected, guide=guide),
                  patch.object(detector, 'detect', return_value=([target], False)),
                  patch('predictions.material_preview.centered_region', return_value=None),
                  patch('predictions.material_preview.classify_detected_material', return_value=fabric),
                  patch('predictions.material_preview.classify_material', return_value=guide)):
                result, selected = screen(image)
            self.assertEqual(result['status'],expected)
            self.assertEqual(selected['box'],target['box'])

    def test_unknown_outline_can_recover_when_center_crop_finds_the_same_box(self):
        from .material_preview import screen

        unknown = row('unfamiliar discarded object', .5, [.2,.2,.8,.8], material='unknown_unsupported')
        cardboard = row('open cardboard box', .6, [.22,.22,.78,.78], material='cardboard',
                        detection_status='accepted')
        evidence = {'status':'classified','label':'cardboard','raw_class':'cardboard',
                    'confidence':.9,'threshold':.7}
        with (patch.object(detector, 'detect', return_value=([unknown], False)),
              patch('predictions.material_preview.centered_region', return_value=cardboard),
              patch('predictions.material_preview.classify_detected_material', return_value=evidence),
              patch('predictions.material_preview.classify_material', return_value=evidence)):
            result, selected = screen(Image.new('RGB', (200, 200)))
        self.assertEqual(result['status'],'supported')
        self.assertEqual(result['label'],'cardboard')
        self.assertEqual(selected['box'],cardboard['box'])

    def test_notebook_evidence_blocks_a_competing_cloth_suggestion(self):
        from .material_preview import screen

        target = row('cloth or fabric scrap', .62, [.2,.2,.8,.8], material='fabric_scraps',
                     alternatives=[{'label':'open lined notebook','score':.41}])
        with (patch.object(detector, 'detect', return_value=([target], False)),
              patch('predictions.material_preview.classify_detected_material') as classify):
            result, selected = screen(Image.new('RGB', (200, 200)))
        self.assertEqual(detector.family('open lined notebook'), 'paper')
        self.assertEqual(result['status'], 'photo_review')
        self.assertIn('paper or fabric', result['reason'])
        self.assertEqual(selected['box'], target['box'])
        classify.assert_not_called()

    def test_unknown_outline_needs_agreement_between_guide_and_wider_crop_for_cardboard(self):
        from .material_preview import screen

        unknown = row('unfamiliar discarded object', .5, material='unknown_unsupported')
        cardboard = {'status':'classified','label':'cardboard','raw_class':'cardboard',
                     'confidence':.86,'threshold':.7}
        for wider, expected in [(cardboard,'supported'),({**cardboard,'confidence':.79},'photo_review')]:
            with (self.subTest(expected=expected),
                  patch.object(detector, 'detect', return_value=([unknown], False)),
                  patch('predictions.material_preview.centered_region', return_value=None),
                  patch('predictions.material_preview.classify_material', side_effect=[cardboard,wider])):
                result, _ = screen(Image.new('RGB', (200, 200)))
            self.assertEqual(result['status'],expected)

    def test_weak_plastic_outline_can_offer_code_confirmation_without_an_ai_label(self):
        from .material_preview import screen
        target = row('plastic detergent bottle', .23, [.2,.2,.8,.8], material='unknown_unsupported')
        material = {'status':'classified','label':'hdpe_containers','raw_class':'hdpe_containers',
                    'confidence':.9,'threshold':.7}
        with (patch.object(detector, 'detect', return_value=([target], False)),
              patch('predictions.material_preview.centered_region', return_value=None),
              patch('predictions.material_preview.classify_detected_material', return_value=material),
              patch('predictions.material_preview.classify_material', return_value={'status':'unavailable'})):
            result, selected = screen(Image.new('RGB', (200, 200)))
        self.assertEqual(result['status'],'photo_review')
        self.assertIn('recycling code',result['reason'])
        self.assertNotIn('label',result)
        self.assertEqual(result['crop_scores'],[{'label':'hdpe_containers','score':.9}])
        self.assertEqual(selected['detection_status'],'review')

    def test_paper_retake_check_flags_clipped_edges_not_a_contrived_fold_shape(self):
        from PIL import ImageDraw
        from .material_preview import paper_photo_issue
        flat = Image.new('RGB', (200, 200), 'black')
        ImageDraw.Draw(flat).rectangle((47,47,153,153), fill='white')
        self.assertEqual(paper_photo_issue(flat, [.23,.23,.77,.77]), '')
        folded_or_occluded = Image.new('RGB', (200, 200), 'black')
        ImageDraw.Draw(folded_or_occluded).polygon([(47,47),(105,47),(105,105),(153,105),(153,153),(47,153)], fill='white')
        self.assertEqual(paper_photo_issue(folded_or_occluded, [.23,.23,.77,.77]), '')
        self.assertIn('cut off', paper_photo_issue(flat, [0,.23,.77,.77]))

    def test_person_overlapping_fabric_does_not_block_target_crop(self):
        selected = self.select([row('cloth or fabric scrap',.8,material='fabric_scraps'),
                                row('person',.7,[0,0,1,1],material=None)], faces_present=True)
        self.assertEqual(selected['name'], 'cloth or fabric scrap')

    def test_visible_face_prevents_whole_frame_material_fallback(self):
        with self.assertRaises(FrameReviewRequired):
            self.select([], faces_present=True)

    def test_weak_worn_clothing_guess_does_not_block_a_held_towel(self):
        selected = self.select([row('towel',.68,[.08,.07,.86,.98],material='fabric_scraps'),
                                row('clothing worn by a person',.287,[.04,.04,.92,.99],material=None),
                                row('human hand',.26,[.26,.8,.54,1],material=None)])
        self.assertEqual(selected['name'], 'towel')
        self.assertEqual(selected['detection_status'], 'review')

    def test_padding_is_bounded_by_the_analyzed_guide(self):
        self.assertEqual(crop_bounds(Image.new('RGB',(100,100)), row(box=[0,.1,1,1])), (0,6,100,100))

    def test_weak_target_can_be_checked_but_is_not_a_reliable_detection(self):
        selected = self.select([row(score=.13)])
        self.assertEqual(selected['detection_status'], 'review')

    def test_uncertain_full_frame_retries_tiles_and_uses_stronger_supported_region(self):
        from .material_preview import screen
        image = Image.new('RGB', (800, 800))
        weak = row(score=.32, box=[.2,.2,.8,.8], detection_status='review')
        strong = row(score=.82, box=[.25,.2,.75,.8], detection_status='accepted')
        evidence = {'status':'classified','label':'paper','raw_class':'paper','confidence':.92,'threshold':.7}
        with (patch.object(detector, 'detect', side_effect=[([weak], False), ([strong], False)]) as detect,
              patch('predictions.material_preview.centered_region', return_value=None),
              patch('predictions.material_preview.classify_detected_material', return_value=evidence),
              patch('predictions.material_preview.classify_material', return_value=evidence)):
            result, selected = screen(image)
        self.assertEqual(result['status'], 'supported')
        self.assertEqual(selected['score'], .82)
        self.assertEqual(detect.call_count, 2)
        self.assertTrue(detect.call_args_list[1].kwargs['tiled'])

    def test_person_query_survives_a_higher_fabric_query_in_same_patch(self):
        import torch
        logits = torch.full((1,1,len(detector.PROMPTS)), -10.)
        names = [name for name, _ in detector.PROMPTS]
        logits[0,0,names.index('person')] = 0.
        logits[0,0,names.index('cloth or fabric scrap')] = 2.
        outputs = SimpleNamespace(logits=logits, pred_boxes=torch.tensor([[[.5,.5,.8,.8]]]))
        actual = detector.person_context(outputs)
        self.assertEqual([value['name'] for value in actual], ['person'])
        self.assertAlmostEqual(actual[0]['score'], .5)


class RecognitionPresentationTests(SimpleTestCase):
    def result(self, decision='unknown_unsupported', **evidence):
        return recognition_result(SimpleNamespace(decision=decision, image_quality={'material_prediction':evidence}))

    def test_below_threshold_keeps_suggestion_without_promoting_the_decision(self):
        actual = self.result(raw_class='paper', status='classified', confidence=.79)
        self.assertEqual(actual['status'], 'needs_review')
        self.assertEqual(actual['suggested_label'], 'paper')

    def test_cup_is_unsupported_and_conflict_does_not_suggest_a_false_material(self):
        self.assertEqual(self.result(status='not_applicable')['status'], 'unsupported')
        conflict = self.result(status='conflicting_evidence', raw_class='pete_bottles')
        self.assertEqual(conflict['status'], 'needs_review')
        self.assertIsNone(conflict['suggested_label'])

    def test_user_confirmed_category_replaces_only_this_items_review_state(self):
        self.assertEqual(self.result(decision='paper', status='needs_review')['status'], 'supported')
