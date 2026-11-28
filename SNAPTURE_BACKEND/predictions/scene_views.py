import json
import hashlib
import logging
import re
import time
from io import BytesIO
from uuid import uuid4

from django.core.files.base import ContentFile
from django.core.signing import BadSignature
from django.db import transaction
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods
from PIL import UnidentifiedImageError, Image

from core.auth import require_api_user
from core.assessment import refresh
from core.screening import without_projects
from core.materials import SCOPE_LABELS, material_info
from .models import ScanScene, SceneItem, PredictionRecord
from .image_quality import oriented_image, frame_bounds, quality_report
from . import scene_detector
from .photo_privacy import privacy_copy, jpeg_bytes
from .material_classifier import classify_material, classify_detected_material, high_confidence_material
from .framed_scan import FrameReviewRequired, select_region, crop_bounds, VERSION as FRAME_VERSION
from core.ml_service import model_status

logger = logging.getLogger(__name__)


def routing(prediction):
    assessment = prediction['assessment']
    if not assessment:
        return {'key':'review','label':'No saved assessment','reason':'No assessment snapshot was saved for this older item. Its original detector result is shown without a bin assignment.'}
    segregation = assessment['segregation']
    if prediction['previous_contents'] == 'Chemical or cleaning product':
        return {'key':'special','label':'Special handling','reason':'Reported chemical contact. Keep separate and ask CESD for instructions.'}
    if segregation['status'] == 'available' and segregation['category'] and segregation['category'].lower() in {'recyclable','potentially recyclable - confirm local acceptance'}:
        return {'key':'recyclable','label':'Potentially recyclable','reason':'Matches published guidance and your answers; confirm local acceptance.'}
    return {'key':'review','label':'Needs review','reason':'Material, condition or a local disposal rule is not confirmed. Not automatically residual waste.'}


def serialize_scene(scene, saved=False):
    from .views import _serialize
    from .disposal_workflow import describe, handling
    from .item_actions import advice, automatic_route, confirmed_framed_material
    items = []
    stored = {item.id:item for item in scene.items.select_related('prediction').order_by('id') if item.prediction}
    # Re-evaluate presentation for legacy guesses, without changing saved data,
    # coordinates, selected items or project progress.
    cleaned = scene_detector.presentation([
        {'source_id':item.id,'name':item.name,'score':item.score,'box':item.box,
         'source':item.prediction.image_quality.get('object_source'),
         'alternatives':item.prediction.image_quality.get('alternatives',[]),
         'stored_review_reason':item.prediction.image_quality.get('detection_filter',{}).get('reason',''),
         'object_confirmed':bool(item.prediction.image_quality.get('user_object_name') or item.prediction.input_method == 'manual')}
        for item in stored.values()])
    for row in cleaned:
        item = stored[row['source_id']]
        prediction = _serialize(item.prediction, saved=saved)
        group = ('special' if 'battery' in item.name else 'biodegradable' if 'food' in item.name or 'leaf' in item.name else 'non_biodegradable' if 'wrapper' in item.name or 'fabric' in item.name else 'recyclable' if any(word in item.name for word in ('bottle','container','cardboard','paper','can')) else 'review')
        route = routing(prediction)
        verified = bool(prediction['assessment'] and prediction['assessment']['material']['status']=='user_selected')
        background = item.name in scene_detector.BACKGROUND_NAMES and not verified
        identifier = prediction['waste_identifier'] or {'category':'UNIDENTIFIED','needs_confirmation':True}
        identifier['box'] = item.box
        low = identifier['needs_confirmation']
        whole_photo = item.prediction.image_quality.get('object_source') == 'whole_image_classifier'
        draw = not whole_photo and row['detection_status'] == 'accepted'
        display_group = 'special' if identifier['category']=='C' else 'review' if identifier['category']=='UNIDENTIFIED' else {'A':'biodegradable','B1':'recyclable','B2':'non_biodegradable'}.get(identifier['category'],'review')
        reason = row['detection_reason'] or route['reason']
        high_confidence = prediction['assessment'] and prediction['assessment']['material']['status'] == 'model_high_confidence'
        textile_name_unconfirmed = item.name in scene_detector.TEXTILE_NAMES and not row['object_confirmed'] and not high_confidence
        saved_status = ((item.prediction.assessment or {}).get('material') or {}).get('status')
        use_snapshot = saved and (saved_status != 'model_high_confidence' or high_confidence)
        workflow = (item.prediction.image_quality or {}).get('handling_snapshot') if use_snapshot else None
        workflow = workflow or handling(item, prediction)
        material_confirmed = confirmed_framed_material(item)
        label = prediction['decision']
        display_name = material_info(label)['title'] if label in SCOPE_LABELS else prediction['title']
        action_snapshot = (item.prediction.image_quality or {}).get('action_snapshot') if use_snapshot else None
        # Older framed scans saved the redundant "correct object name" blocker.
        # Render their own saved material guidance without writing history or
        # borrowing recommendations from another prediction or a newer scan.
        if material_confirmed:
            action_snapshot = advice(item, prediction, workflow)
        items.append({'id':item.id,'box':row['box'],'name':item.name,'score':item.score,'prediction':prediction,'route':route,'suggested_group':group,
                      'display_name':display_name,
                      'name_confirmation_required':textile_name_unconfirmed,
                      'display_box':draw,'display_group':display_group,'low_confidence':low,'background':background,'review_reason':reason,
                      'detection_status':row['detection_status'], 'duplicate_of':row.get('duplicate_of'),
                      'waste_identifier':identifier, 'identification':describe(item, prediction), 'handling':without_projects(workflow),
                      'automatic_route':automatic_route(item, prediction),
                      'action_advice':without_projects(action_snapshot or advice(item, prediction, workflow))})
    stale_region_flags = {'edge_item','crowded','multiple_items'}
    if scene.quality.get('detection_filter',{}).get('version') != scene_detector.FILTER_VERSION:
        stale_region_flags.add('busy_background')
    flags = [flag for flag in scene.quality.get('flags',[]) if flag['code'] not in stale_region_flags]
    frame = scene.frame or [0,0,1,1]
    drawn = [item for item in items if item['display_box']]
    if any(min(abs(item['box'][0]-frame[0]),abs(item['box'][1]-frame[1]),abs(frame[2]-item['box'][2]),abs(frame[3]-item['box'][3])) < .012 for item in drawn):
        flags.append({'code':'edge_item','message':'A detected item touches the edge of the analyzed photo and may be cut off. Leave space around it if it is incomplete.'})
    if len(drawn)>8:
        flags.append({'code':'crowded','message':'Several item regions overlap or crowd this photo. Spread the items out for clearer detection.'})
    selection = scene.quality.get('disposal_selection', {'confirmed':False,'item_ids':[]})
    if selection.get('automatic_routing'):
        selected = [item for item in stored.values() if item.id in selection.get('item_ids', [])]
        selection = {**selection, 'item_actions':{str(item.id):item.prediction.image_quality.get('item_action') for item in selected},
                     'item_conditions':{str(item.id):item.prediction.condition for item in selected}}
    return without_projects({'id':scene.id,'image_url':scene.image.url if scene.image else '', 'created_at':scene.created_at.isoformat(),'width':scene.width,'height':scene.height,'frame':scene.frame,
            'status':scene.status,'error':scene.error,'quality':{**scene.quality,'flags':flags},'items':items,'truncated':scene.truncated,
            'display_threshold':scene_detector.DISPLAY_THRESHOLD,'suppressed_count':sum(item['detection_status'] in {'duplicate','excluded'} for item in items),
            'detection_filter_version':scene_detector.FILTER_VERSION,
            'accepted_count':sum(item['detection_status']=='accepted' for item in items),
            'review_count':sum(item['detection_status']=='review' for item in items),
            'single_item':scene.quality.get('single_item',{'enabled':False}),
            'background_objects':scene.quality.get('background_objects',[]),
            'disposal_selection':selection,
            'detector':scene.quality.get('identification_mode', 'OWL-ViT base patch32, experimental zero-shot'),
            'limitations':('The main item was localized by an experimental detector. The material model checks seven categories; the outline does not assess condition or contamination.'
                           if scene.quality.get('main_photo_localized') else
                           'One material is classified from the camera guide area. No objects are located or counted.')})


@require_api_user
@require_http_methods(['GET'])
def capabilities(request):
    from .item_actions import VERSION, COMPOSITION
    model = model_status()
    return JsonResponse({'available':scene_detector.available() or model['loaded'],'experimental':True,'maximum_items':1,
                         'object_queries':[],
                         'object_detection_available':scene_detector.available(),
                         'main_photo_object_detection_available':scene_detector.preview_available(),
                         'material_confidence_available':model['loaded'],'material_model':model,
                         'disposal_selection_required':True,
                         'action_workflow':VERSION,
                         'waste_composition_reference':{'groups':COMPOSITION,'basis':'Interview excerpt supplied by the project team; not a current acceptance list or class probabilities.'}})


@csrf_exempt
@require_api_user
@require_http_methods(['POST'])
def material_preview(request):
    """Classify the main guide crop before details, without saving a scan."""
    from .material_preview import RESIN_CODES, overlay_box, screen, sign_preview
    from .material_classifier import PLASTIC_PROMPTS
    from upcycling.scan_sessions import capture_plan

    photo = request.FILES.get('image')
    if photo is None or not (photo.content_type or '').startswith('image/'):
        return JsonResponse({'detail':'Choose a readable image.'}, status=415)
    if photo.size > 12 * 1024 * 1024:
        return JsonResponse({'detail':'Choose an image smaller than 12 MB.'}, status=413)
    expected = request.POST.get('expected_material')
    try:
        photo_bytes = photo.read()
        image = oriented_image(photo_bytes)
        frame = json.loads(request.POST.get('frame', 'null'))
        if not isinstance(frame, dict):
            raise ValueError('The guide frame is required.')
        bounds = frame_bounds(image, frame)
        cropped = image.crop(bounds)
    except (ValueError, OSError, Image.DecompressionBombError):
        return JsonResponse({'status':'photo_review' if expected else 'unavailable',
                             'reason':'The image or guide frame could not be read. Retake the photo with the whole item inside the guide.'})

    unavailable = {'status':'unavailable','reason':'The camera screening models are unavailable right now. Try the material check again later.'}
    view = request.POST.get('expected_view')
    if expected is not None:
        from core.materials import SCOPE_LABELS
        plan = capture_plan(expected)
        if expected not in SCOPE_LABELS or (view not in plan['views'] and not (view == 'inside' and plan['inside'])):
            return JsonResponse({'detail':'Choose a required view for this material.'}, status=400)
        flags = [flag['message'] for flag in quality_report(cropped)['flags']
                 if flag['code'] in {'dark', 'blur', 'low_resolution'}]
        if flags:
            return JsonResponse({'status':'photo_review','reason':flags[0]})
    if not scene_detector.inference_lock.acquire(blocking=False):
        return JsonResponse({'detail':'Another image is being analyzed. Try the material check again.'}, status=429)
    started = time.monotonic()
    try:
        if not scene_detector.preview_available() or not model_status()['loaded']:
            return JsonResponse(unavailable)
        if expected is not None and expected != 'paper':
            from upcycling.workflow import accepted_material
            evidence = classify_material(cropped) if view != 'inside' else {}
            if evidence.get('status') == 'unavailable':
                return JsonResponse(unavailable)
            match = accepted_material(evidence)
            if match and match != expected and evidence['confidence'] >= .90:
                return JsonResponse({'status':'photo_review','reason':'This photo appears to show a different material. Retake the requested side of the same item.'})
            result = {'status':'view_ready'}
            if request.POST.get('focus_view') == '1':
                try:
                    proposals, truncated = scene_detector.detect(cropped, scope_preview=True)
                    target = select_region(proposals, truncated)
                    if (target and target['detection_status']=='accepted'
                            and (target.get('material')==expected or (
                                expected in {'pete_bottles','hdpe_containers'} and target['name'] in PLASTIC_PROMPTS))):
                        result.update(box=overlay_box(target, bounds, image), image_width=image.width, image_height=image.height)
                except (FrameReviewRequired, RuntimeError, OSError, ValueError, ImportError):
                    pass
            return JsonResponse(result)
        result, row = screen(cropped)
        logger.info('material_preview status=%s duration_ms=%s', result['status'], round((time.monotonic()-started)*1000))
        if expected is not None:
            if result['status'] == 'unavailable':
                return JsonResponse(result)
            if result.get('label') == expected and result['status'] == 'supported':
                region = {'box': overlay_box(row, bounds, image), 'image_width': image.width, 'image_height': image.height} if row else {}
                return JsonResponse({'status':'view_ready', **region})
            return JsonResponse({'status':'photo_review','reason':result['reason']})
    except (RuntimeError, OSError, ValueError, ImportError):
        logger.warning('Main-photo material check unavailable', exc_info=True)
        return JsonResponse(unavailable)
    finally:
        scene_detector.inference_lock.release()
    if result['status'] in {'supported', 'photo_review'}:
        warning = next((flag['message'] for flag in quality_report(cropped)['flags']
                        if flag['code'] == 'possible_blur'), None)
        if warning:
            result['quality_warning'] = warning
    regions = result.pop('_regions', ())
    if regions:
        result.update(regions=[{'box':overlay_box(region, bounds, image),'object_name':region['name']} for region in regions],
                      image_width=image.width,image_height=image.height)
    if row:
        result.update(box=overlay_box(row, bounds, image), image_width=image.width, image_height=image.height,
                      object_name=row['name'])
        if result['status']=='supported':
            result['token'] = sign_preview(request.api_user.pk, hashlib.sha256(photo_bytes).hexdigest(), bounds, row)
            result['capture_plan'] = capture_plan(result['label'])
        elif result['status']=='out_of_scope':
            excluded = {**row, 'material_prediction': {'label':'unknown_unsupported', 'raw_class':'unknown_unsupported',
                        'status':'not_applicable', 'basis':result['reason']}}
            result['disposal_token'] = sign_preview(request.api_user.pk, hashlib.sha256(photo_bytes).hexdigest(), bounds, excluded)
            result['capture_plan'] = capture_plan('unknown_unsupported')
        elif (result['status']=='photo_review' and row['name'] in PLASTIC_PROMPTS
              and any(entry['label'] in RESIN_CODES.values() for key in ('crop_scores','guide_scores') for entry in result.get(key, []))):
            result['resin_review_token'] = sign_preview(request.api_user.pk, hashlib.sha256(photo_bytes).hexdigest(), bounds, {**row,'resin_review':True})
            result['capture_plan'] = capture_plan('pete_bottles')
            result['resin_capture_plans'] = {code: capture_plan(material) for code, material in RESIN_CODES.items()}
    return JsonResponse(result)


@csrf_exempt
@require_api_user
@require_http_methods(['POST','GET'])
def scenes(request):
    if request.method == 'GET':
        return JsonResponse({'scenes':[serialize_scene(scene, saved=True) for scene in ScanScene.objects.filter(user=request.api_user)[:20]]})
    request_id = str(request.POST.get('request_id',''))
    if not re.fullmatch(r'[a-zA-Z0-9_-]{8,80}',request_id):
        return JsonResponse({'detail':'A valid request ID is required.'},status=400)
    existing = ScanScene.objects.filter(user=request.api_user,request_id=request_id).first()
    if existing:
        return JsonResponse({'scene':serialize_scene(existing)},status=200)
    uploaded = request.FILES.get('image')
    if uploaded is None or not (uploaded.content_type or '').startswith('image/'):
        return JsonResponse({'detail':'Choose a readable image.'},status=415)
    if uploaded.size > 12*1024*1024:
        return JsonResponse({'detail':'Choose an image smaller than 12 MB.'},status=413)
    preview_row = None
    from upcycling.scan_sessions import MissingScanViews,parse_session,validate_capture_plan
    try:
        single = request.POST.get('single_item','0')
        if single not in {'0','1'}: raise ValueError()
        single = single == '1'
        from upcycling.workflow import scan_details as parse_details
        details = None
        if 'scan_details' in request.POST:
            try:
                details = parse_details(request.POST['scan_details'])
            except json.JSONDecodeError:
                return JsonResponse({'detail':'Enter valid scan details.'},status=400)
            except ValueError as error:
                return JsonResponse({'detail':str(error)},status=400)
        try:
            additional_views,primary_view=parse_session(request,details)
        except json.JSONDecodeError:
            return JsonResponse({'detail':'The photo details could not be read. Retake the affected photo.'},status=400)
        except ValueError as error:
            return JsonResponse({'detail':str(error)},status=400)
        if additional_views and not single:raise ValueError('Additional views require a single-item scan.')
        if single and not request.POST.get('frame'): raise ValueError()
        photo_bytes = uploaded.read()
        image = oriented_image(photo_bytes)
        frame_data = json.loads(request.POST.get('frame','null'))
        if single and not isinstance(frame_data,dict): raise ValueError()
        frame = frame_bounds(image,frame_data)
        if 'resin_code' in request.POST and not request.POST.get('material_preview_token'):
            raise BadSignature('A matching plastic review is required.')
        if request.POST.get('material_preview_token'):
            if not single or not details:
                raise ValueError('The screened photo requires item details.')
            from .material_preview import read_preview
            preview_row = read_preview(request.POST['material_preview_token'], request.api_user.pk,
                                       hashlib.sha256(photo_bytes).hexdigest(), frame, request.POST.get('resin_code'))
            if details.get('condition_policy'):
                from core.project_sizes import estimated_dimensions
                label = (preview_row.get('material_prediction') or {}).get('label')
                sizes = estimated_dimensions(label, details['approximate_size'])
                out_of_scope = preview_row['material_prediction'].get('status')=='not_applicable'
                if not out_of_scope and (not sizes or any(not 0 < size < 100000 for size in sizes.values()) or (label == 'dry_untreated_wood_scraps' and 'thickness' not in sizes)):
                    return JsonResponse({'detail':'Enter the usable size in the format shown below the size field, including the unit.'},status=400)
        if (details or {}).get('capture_mode')=='material-guided-v1':
            if not preview_row:
                raise MissingScanViews('Check the front photo to load the photo guide for this material.')
            validate_capture_plan(preview_row['material_prediction']['label'],primary_view,additional_views)
        input_frame = [frame[0]/image.width,frame[1]/image.height,frame[2]/image.width,frame[3]/image.height]
        if single:
            # Waste inference, privacy processing and stored previews all see
            # only the visible guide crop. Outside pixels are not retained.
            image = image.crop(frame)
            frame = (0,0,image.width,image.height)
        if (details or {}).get('condition_policy')=='visible-inspection-v2':
            seen={hashlib.sha256(jpeg_bytes(image)).digest()}
            for name,view_image,purpose in additional_views:
                digest=hashlib.sha256(jpeg_bytes(view_image)).digest()
                if digest in seen:
                    return JsonResponse({'detail':f'The {name} photo was already used. Take a new photo showing the requested view.'},status=400)
                seen.add(digest)
    except BadSignature:
        return JsonResponse({'detail':'The material check expired or does not match the main photo. Retake the main photo to check it again.'},status=409)
    except MissingScanViews as error:
        return JsonResponse({'detail':str(error)},status=400)
    except (ValueError,OSError,UnidentifiedImageError,Image.DecompressionBombError):
        return JsonResponse({'detail':'The image or guide frame is invalid. Retake or choose another photo.'},status=400)
    detector_available = preview_row is not None
    if not detector_available and not model_status()['loaded']:
        return JsonResponse({'detail':'The dataset-trained identification model is unavailable. Ask the administrator to restore the model runtime, or choose a material manually.'},status=503)
    if not scene_detector.inference_lock.acquire(blocking=False):
        return JsonResponse({'detail':'Another image is being analyzed. Try again in a moment.'},status=429)
    scene = None
    crop_files = []
    committed = False
    started = time.monotonic()
    try:
        protected, privacy = privacy_copy(image)
        focused = image.crop(frame)
        protected_focused = protected.crop(frame) if protected is not None else None
        if preview_row is not None:
            rows = [preview_row]
        else:
            # Keep existing clients and historical workflows compatible.
            material = classify_material(focused)
            rows = [{'name':material_info(material['label'])['title'],
                     'material':material['label'], 'score':0, 'box':[0,0,1,1],
                     'source':'whole_image_classifier', 'material_prediction':material,
                     'detection_status':'material_only', 'detection_reason':''}]
        truncated = False
        single_status = 'accepted' if detector_available else 'material_only'
        background = [row for row in rows if row['name'] in scene_detector.BACKGROUND_NAMES]
        excluded_count = sum(row['detection_status'] in {'excluded','duplicate'} for row in rows)
        rows = [row for row in rows if row['detection_status'] not in {'excluded','duplicate'}]
        quality = quality_report(focused,[row['box'] for row in rows if row['detection_status']=='accepted'] if detector_available else [])
        quality['detection_filter'] = {'version':scene_detector.FILTER_VERSION,'excluded_count':excluded_count,'tiled':False}
        if single:
            quality['single_item'] = {'enabled':True,'status':single_status,'input_frame':input_frame,
                                     'policy_version':FRAME_VERSION}
        quality['photo_privacy'] = privacy
        quality['main_photo_localized'] = detector_available
        quality['identification_mode'] = 'object detection with dataset-trained material classification' if detector_available else 'whole-photo dataset-trained material classification; object locations are not detected'
        quality['background_objects'] = [{'name':name,'count':sum(row['name']==name for row in background)} for name in sorted({row['name'] for row in background})]
        scene = ScanScene(user=request.api_user,request_id=request_id,width=image.width,height=image.height,
                          frame=[frame[0]/image.width,frame[1]/image.height,frame[2]/image.width,frame[3]/image.height])
        if protected is not None:
            scene.image.save(f'{uuid4().hex}.jpg',ContentFile(jpeg_bytes(protected)),save=False)
        scene.save()
        with transaction.atomic():
            for row in rows:
                bx = row['box']
                crop_box = crop_bounds(focused, row) if single and detector_available else [round(bx[0]*focused.width),round(bx[1]*focused.height),round(bx[2]*focused.width),round(bx[3]*focused.height)]
                material = row.get('material_prediction') or classify_detected_material(focused.crop(crop_box), row)
                if single and detector_available and row['detection_status'] != 'accepted' and material.get('status') not in {'not_applicable','conflicting_evidence','unavailable'}:
                    material = {**material, 'label':'unknown_unsupported', 'status':'needs_review',
                                'basis':row['detection_reason'] or 'Check the suggested material.'}
                label = material['label']
                record = PredictionRecord(user=request.api_user,model_class=row['name'],decision=label,
                    title=material_info(label)['title'],confidence=material.get('confidence', 0),threshold=material.get('threshold', 1),
                    model_version=material.get('model_version', 'material-model-unavailable'),
                    image_quality={'alternatives':row.get('alternatives',[]), 'material_prediction':material,
                                   'detection_filter':{'version':scene_detector.FILTER_VERSION,'status':row['detection_status'],
                                                       'reason':row['detection_reason'] if row['detection_status']=='review' else ''},
                                   'object_source':row.get('source', 'model'),
                                   'material_match_scores':row.get('material_match_scores', []),
                                   'localized_box':bx if row['detection_status']=='accepted' and row.get('source')!='whole_image_classifier' else None,
                                   'classification_crop':[crop_box[0]/focused.width,crop_box[1]/focused.height,
                                                          crop_box[2]/focused.width,crop_box[3]/focused.height],
                                   'high_confidence_material':high_confidence_material(row, material) if single and len(rows) == 1 else None,
                                   'raw_material_class':material.get('raw_class', 'unknown_unsupported')})
                if row.get('resin_mark'):
                    record.answers={'resin_mark':row['resin_mark'], 'user_confirmed_material':label}
                    record.title=f'{material_info(label)["title"]} (user confirmed)'
                from upcycling.workflow import VERSION, inspection_first, remember_hazards
                from upcycling.assessment import validate_facts
                record.quantity=details['quantity'] if details else None
                inspection=(details or {}).get('inspection_report')
                reported=details or {}
                usable=record.quantity if inspection=='none_seen' else reported.get('usable_quantity')
                if reported.get('condition_policy') and inspection=='concern_photo' and reported['mode']=='single':
                    usable=1
                workflow={'inspection_confirmed':True,'usable_quantity':usable,'safety_acknowledged':True} if usable is not None else {}
                if usable is not None:record.quantity=usable
                incoming=validate_facts({key:reported[key] for key in ('previous_contents','moisture_cause') if key in reported})
                if 'previous_contents' in incoming:record.previous_contents=incoming['previous_contents']['value']
                if 'moisture_cause' in incoming:workflow['moisture_cause']=incoming['moisture_cause']['value']
                if reported.get('reported_concern')=='contamination':
                    record.condition='Moldy or contaminated'
                if incoming:record.answers={**record.answers,'suitability_facts':incoming}
                record.image_quality.update(workflow_version=VERSION,scan_details=details,workflow=workflow)
                if incoming:remember_hazards(record,incoming)
                from upcycling.human_assisted import condition_record
                record.image_quality['visual_assessment']=(
                    {'status':'not_assessed','validated':False,'observations':[]}
                    if inspection_first(record) and not reported.get('capture_mode') else
                    condition_record(record,focused.crop(crop_box),purpose='condition',material=label,view='primary')
                )
                refresh(record)
                if protected_focused is not None:
                    record.image.save(f'{uuid4().hex}.jpg',ContentFile(jpeg_bytes(protected_focused.crop(crop_box))),save=False)
                    crop_files.append((record.image.storage,record.image.name))
                record.save()
                global_box = [(frame[0]+bx[0]*focused.width)/image.width,(frame[1]+bx[1]*focused.height)/image.height,
                              (frame[0]+bx[2]*focused.width)/image.width,(frame[1]+bx[3]*focused.height)/image.height]
                SceneItem.objects.create(scene=scene,box=global_box,name=row['name'],score=row['score'],prediction=record)
                if single:
                    from upcycling.scan_sessions import attach,freeze
                    attach(record,additional_views,crop_files)
                    from upcycling.workflow import combine_material
                    combine_material(record)
                    freeze(record,primary_view)
            scene.quality = quality; scene.truncated = truncated; scene.status = 'complete'
            scene.save(update_fields=['quality','truncated','status'])
        committed = True
        logger.info('scene_created id=%s user_id=%s items=%s duration_ms=%s',scene.id,request.api_user.id,len(rows),round((time.monotonic()-started)*1000))
        return JsonResponse({'scene':serialize_scene(scene)},status=201)
    except FrameReviewRequired as error:
        logger.info('framed_scan_retake code=%s rows=%s', error.code,
                    json.dumps([{'query':row['name'], 'score':round(row['score'],4), 'box':row['box']}
                                for row in rows]))
        return JsonResponse({'detail':str(error), 'code':error.code}, status=422)
    except Exception as error:
        logger.exception('scene_detection_failed user_id=%s',request.api_user.id)
        detail = 'Detection could not complete. Try another photo or choose a material manually.'
        if 'application control policy has blocked' in str(error).lower():
            detail = ('Windows Security on the computer blocked a required scanning component. '
                      'Check Smart App Control on the PC, then restart the backend and retry. '
                      'You can also choose a material manually.')
        if not committed:
            for storage,name in crop_files:
                storage.delete(name)
        if scene and scene.pk:
            scene.status = 'failed'; scene.error = detail
            scene.save(update_fields=['status','error'])
        return JsonResponse({'detail':detail},status=503)
    finally:
        scene_detector.inference_lock.release()


@csrf_exempt
@require_api_user
@require_http_methods(['GET','DELETE'])
def scene_detail(request, scene_id):
    scene = ScanScene.objects.filter(user=request.api_user,pk=scene_id).first()
    if not scene:
        return JsonResponse({'detail':'Scan not found.'},status=404)
    if request.method == 'DELETE':
        if scene.status == 'processing':
            return JsonResponse({'detail':'Wait for analysis to finish before deleting this scan.'},status=409)
        for item in scene.items.select_related('prediction'):
            if item.prediction:
                item.prediction.image.delete(save=False); item.prediction.delete()
        scene.image.delete(save=False); scene.delete()
        return JsonResponse({'deleted':True})
    return JsonResponse({'scene':serialize_scene(scene, saved=request.GET.get('history') == '1')})


@csrf_exempt
@require_api_user
@require_http_methods(['POST'])
def add_region(request, scene_id):
    """A human-marked missed object, never reported as a model detection."""
    import math
    scene = ScanScene.objects.filter(pk=scene_id, user=request.api_user).first()
    if not scene:
        return JsonResponse({'detail':'Scan not found.'}, status=404)
    if scene.status != 'complete':
        return JsonResponse({'detail':'Wait until analysis has finished.'}, status=409)
    if scene.quality.get('single_item',{}).get('enabled'):
        return JsonResponse({'detail':'This scan is limited to one framed item. Check that item or take a new photo.'},status=409)
    try:
        payload = json.loads(request.body)
        box = payload['box']
        key = payload['request_id']
        if not isinstance(key, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{8,80}', key): raise ValueError()
        if not isinstance(box, list) or len(box) != 4 or any(type(v) not in (int,float) or not math.isfinite(v) or not 0 <= v <= 1 for v in box): raise ValueError()
        if box[2]-box[0] < .02 or box[3]-box[1] < .02: raise ValueError()
    except (ValueError, TypeError, KeyError, UnicodeDecodeError):
        return JsonResponse({'detail':'Mark two opposite corners within the photo.'}, status=400)
    with transaction.atomic():
        scene = ScanScene.objects.select_for_update().get(pk=scene.pk)
        if scene.items.filter(prediction__image_quality__manual_box_request=key).exists():
            return JsonResponse({'scene':serialize_scene(scene)})
        if scene.items.count() >= 60:
            return JsonResponse({'detail':'This scan has reached its review limit. Take a separate photo.'}, status=400)
        if not scene.image:
            return JsonResponse({'detail':'A privacy-safe photo is required to mark another item. Try a new scan.'}, status=409)
        with scene.image.open('rb') as source:
            image = oriented_image(source.read())
        image, _ = privacy_copy(image)
        if image is None:
            return JsonResponse({'detail':'The photo cannot yet be displayed safely. Try again later.'}, status=503)
        crop = image.crop((round(box[0]*image.width),round(box[1]*image.height),round(box[2]*image.width),round(box[3]*image.height)))
        encoded = BytesIO(); crop.save(encoded,format='JPEG',quality=90)
        record = PredictionRecord(user=request.api_user,model_class='human-marked unidentified object',decision='unknown_unsupported',
            title='Unidentified object',confidence=0,threshold=.55,model_version='manual-region-v1',input_method='manual',image_quality={'manual_box_request':key})
        refresh(record)
        record.image.save(f'{uuid4().hex}.jpg',ContentFile(encoded.getvalue()),save=False)
        try:
            record.save()
            SceneItem.objects.create(scene=scene,box=box,name='Unidentified object',score=0,prediction=record)
        except Exception:
            record.image.delete(save=False)
            raise
    return JsonResponse({'scene':serialize_scene(scene)},status=201)


@csrf_exempt
@require_api_user
@require_http_methods(['POST'])
def disposal_selection(request, scene_id):
    """Explicit full selection, owner scoped; never changes a model prediction."""
    from .disposal_workflow import snapshot
    from .item_actions import CHOICES, CONDITIONS, automatic_route
    from .views import _serialize
    from django.utils import timezone
    try:
        payload = json.loads(request.body)
        if not isinstance(payload, dict): raise ValueError()
        ids, corrections = payload.get('item_ids'), payload.get('object_names', {})
        actions, conditions = payload.get('item_actions', {}), payload.get('item_conditions', {})
        automatic = payload.get('automatic_routing', False)
        if type(automatic) is not bool or automatic and 'item_actions' in payload:
            raise ValueError()
        if (not isinstance(ids, list) or not ids or len(ids) > 60 or
            any(type(value) is not int or value < 1 for value in ids) or len(set(ids)) != len(ids)):
            raise ValueError()
        if not isinstance(corrections, dict) or any(
            not str(key).isdigit() or str(int(key)) != str(key) or not isinstance(value, str) or len(value.strip()) > 120 or
            any(ord(char) < 32 for char in value) for key, value in corrections.items()
        ): raise ValueError()
        for values, options in ((actions, CHOICES), (conditions, CONDITIONS)):
            if not isinstance(values, dict) or any(not str(key).isdigit() or str(int(key)) != str(key) or not isinstance(value,str) or value not in options for key,value in values.items()):
                raise ValueError()
            if not {int(key) for key in values}.issubset(set(ids)): raise ValueError()
        if 'item_actions' in payload and {int(key) for key in actions} != set(ids): raise ValueError()
    except (ValueError, TypeError, UnicodeDecodeError):
        return JsonResponse({'detail':'Select at least one item and use object names of at most 120 characters.'}, status=400)
    with transaction.atomic():
        scene = ScanScene.objects.select_for_update().filter(pk=scene_id, user=request.api_user).first()
        if not scene: return JsonResponse({'detail':'Scan not found.'}, status=404)
        if scene.status != 'complete':
            return JsonResponse({'detail':'Wait for detection to finish.'}, status=409)
        if scene.quality.get('single_item',{}).get('enabled') and len(ids)!=1:
            return JsonResponse({'detail':'Choose only the single item inside this scan frame.'},status=400)
        items = list(scene.items.select_related('prediction'))
        allowed = {item.id for item in items if item.prediction and item.prediction.user_id == request.api_user.id}
        if not set(ids).issubset(allowed) or not {int(key) for key in corrections}.issubset(allowed):
            return JsonResponse({'detail':'Choose items belonging to this scan.'}, status=400)
        for item in items:
            if not item.prediction: continue
            record = item.prediction
            chosen = actions.get(str(item.id)) if item.id in ids else None
            metadata = {**record.image_quality, 'selected_for_disposal':item.id in ids and chosen != 'keep', 'item_action':chosen,
                        'automatic_routing':automatic}
            if str(item.id) in conditions:
                metadata['action_condition'] = conditions[str(item.id)]
                record.condition = conditions[str(item.id)]
            if str(item.id) in corrections:
                metadata['user_object_name'] = corrections[str(item.id)].strip()
            record.image_quality = metadata
            if str(item.id) in conditions or str(item.id) in corrections:
                refresh(record)
            if automatic and item.id in ids:
                metadata['item_action'] = automatic_route(item, _serialize(record))['action']
                actions[str(item.id)] = metadata['item_action']
            snapshot(record)
            record.save(update_fields=['image_quality','condition','assessment','recommendation_choices','selected_recommendation'])
        scene.quality = {**scene.quality, 'disposal_selection':{
            'confirmed':True, 'item_ids':sorted(ids), 'confirmed_at':timezone.now().isoformat(),
            'automatic_routing':automatic,
            'item_actions':{str(pk):actions[str(pk)] for pk in ids if str(pk) in actions},
            'item_conditions':{str(pk):conditions[str(pk)] for pk in ids if str(pk) in conditions},
        }}
        scene.save(update_fields=['quality'])
    return JsonResponse({'scene':serialize_scene(scene, saved=True)})
