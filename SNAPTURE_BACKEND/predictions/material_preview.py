"""Screen the main photo with region evidence and the seven-class material model."""
from time import monotonic

from django.core import signing
from core.materials import SCOPE_LABELS

from upcycling.workflow import RESIN_MARKS, accepted_material
from . import scene_detector
from .framed_scan import crop_bounds, FrameReviewRequired, select_region, supported_query
from .material_classifier import PLASTIC_PROMPTS, classify_detected_material, classify_material


TOKEN_SALT = 'snapture-main-photo-v1'
EXCLUSION_MINIMUM = .35  # Provisional detector cutoff, not an accuracy estimate.
OPTIONAL_DETECTION_BUDGET = 45
HAZARDOUS_QUERIES = {'broken glass', 'battery', 'fluorescent light bulb', 'syringe',
                     'used medical needle', 'used blood-stained bandage', 'paint can'}
SEPARATE_QUERIES = scene_detector.GLASS_QUERIES | scene_detector.METAL_QUERIES | scene_detector.MIRROR_QUERIES
GENERIC_DISPOSAL = 'If you’re discarding this item, keep it separate and ask your barangay which collection stream accepts it.'
GLASS_DISPOSAL = ('Set intact glass bottles and jars aside for recycling if accepted locally. '
                  'For broken glass, use a sturdy, closed container marked “Broken glass” and ask your barangay how to hand it over.')
HAZARDOUS_DISPOSAL = 'Keep it separate and ask your barangay or city environment office for special collection instructions.'
DISPOSAL_GUIDANCE = {
    **dict.fromkeys(scene_detector.WRAPPER_QUERIES,
                    'Separate any leftover food from the packaging. Put the empty wrapper with residual waste unless your barangay has a collection program that accepts it.'),
    **dict.fromkeys(scene_detector.ELECTRONICS_QUERIES,
                    'Keep this item separate from household waste. Ask your barangay or city environment office where to drop it off for e-waste collection.'),
    **dict.fromkeys(scene_detector.FOOD_WASTE_QUERIES,
                    'Remove any packaging and keep food scraps separate for biodegradable waste collection. Fruit and vegetable scraps can go into home compost. Keep meat, dairy, and greasy leftovers out of home compost.'),
    **dict.fromkeys(scene_detector.METAL_QUERIES,
                    'Ask your barangay if it accepts scrap metal for recycling. Secure sharp metal edges in sturdy packaging and tell the collector.'),
    'metal can': ('Set clean, empty metal cans aside for recycling if accepted locally. '
                  'Secure sharp metal edges in sturdy packaging and tell the collector.'),
    **dict.fromkeys(scene_detector.GLASS_QUERIES | scene_detector.MIRROR_QUERIES, GLASS_DISPOSAL),
    'broken glass': 'Keep broken glass in a sturdy, closed container marked “Broken glass.” Ask your barangay how to hand it over.',
    'stuffed toy': ('If the toy is clean and in good condition, consider donating it to a group that accepts stuffed toys. '
                    'If it’s worn out or damaged, ask your barangay if it goes with residual waste. If it has a battery or electronic module '
                    'that you can easily remove, keep that part separate for e-waste collection.'),
}
PAPER_GUIDANCE = 'Place the item on a plain, contrasting surface. Move closer while keeping all edges in frame.'
PLASTIC_REVIEW = ('The bottle or container was located, but its plastic type could not be confirmed. Check the recycling code on its base. '
                  'PET/PETE #1 and HDPE #2 are supported.')
RESIN_CODES = {'1':'pete_bottles','2':'hdpe_containers'}


def material_scores(evidence):
    scores = {}
    for entry in [*evidence.get('alternatives', []), {'class': evidence.get('raw_class'), 'confidence': evidence.get('confidence')}]:
        label, score = entry.get('class'), entry.get('confidence')
        if label in SCOPE_LABELS and type(score) in (int, float) and 0 <= score <= 1:
            scores.setdefault(label, score)
    return [{'label': label, 'score': score} for label, score in sorted(scores.items(), key=lambda item: -item[1])[:3]]


def centered_region(image):
    """Retry a tighter center crop, keeping only real, fully visible proposals."""
    left, top = round(.12 * image.width), round(.12 * image.height)
    right, bottom = image.width - left, image.height - top
    proposals, truncated = scene_detector.detect(image.crop((left, top, right, bottom)), scope_preview=True)
    candidate = select_region(proposals, truncated, allow_unidentified=True)
    if not candidate or candidate['detection_status'] != 'accepted':
        return None
    x1, y1, x2, y2 = candidate['box']
    if (min(x1, y1, 1-x2, 1-y2) < .015 or not .25 <= (x1+x2)/2 <= .75
            or not .25 <= (y1+y2)/2 <= .75 or (x2-x1)*(y2-y1) < .12):
        return None
    return {**candidate, 'box':[(left+x1*(right-left))/image.width, (top+y1*(bottom-top))/image.height,
                                (left+x2*(right-left))/image.width, (top+y2*(bottom-top))/image.height]}


def in_focus(row):
    x1, y1, x2, y2 = row['box']
    return ((x2-x1)*(y2-y1) >= .08 and .18 <= (x1+x2)/2 <= .82 and .18 <= (y1+y2)/2 <= .82)


def screen(image):
    retry_deadline = monotonic() + OPTIONAL_DETECTION_BUDGET
    rows, truncated = scene_detector.detect(image, scope_preview=True)
    try:
        selected = select_region(rows, truncated, allow_unidentified=True)
    except FrameReviewRequired as error:
        if error.code != 'main_object_not_found':
            return {'status': 'photo_review', 'reason': str(error), '_regions': error.regions}, None
        selected = None
    # A single full-frame pass often misses small/centered targets. On an
    # uncertain first pass, retry the same local detector on overlapping tiles
    # and keep a tile result only when it is a clean, accepted target.
    retry_detection = (not selected or selected['detection_status'] != 'accepted'
                       or selected['name'] == 'unfamiliar discarded object'
                       or selected['score'] < .45)
    if retry_detection and max(image.size) >= 350 and monotonic() < retry_deadline:
        try:
            tiled_rows, tiled_truncated = scene_detector.detect(image, tiled=True, scope_preview=True, retry_deadline=retry_deadline)
            tiled_selected = select_region(tiled_rows, tiled_truncated, allow_unidentified=True)
            if (tiled_selected and tiled_selected['detection_status'] == 'accepted'
                    and (not selected or tiled_selected['score'] > selected['score'] + .05)):
                selected = tiled_selected
        except FrameReviewRequired:
            pass
    weak_supported = bool(selected and supported_query(selected) and selected['detection_status'] == 'review')
    unknown_target = bool(selected and selected['name'] == 'unfamiliar discarded object')
    if monotonic() < retry_deadline and (not selected or unknown_target or weak_supported or not in_focus(selected) or
                                         (selected['name'] in scene_detector.MIRROR_QUERIES and selected['score'] < EXCLUSION_MINIMUM)):
        try:
            centered = centered_region(image)
        except FrameReviewRequired as error:
            return {'status':'photo_review','reason':str(error)}, selected
        confirms_weak_target = (weak_supported and centered and supported_query(centered)
                                and centered.get('material') == selected.get('material')
                                and scene_detector.iou(centered['box'], selected['box']) >= .5)
        identifies_same_target = (unknown_target and centered and supported_query(centered)
                                  and scene_detector.iou(centered['box'], selected['box']) >= .5)
        if centered and (not selected or not in_focus(selected) or confirms_weak_target or identifies_same_target
                         or (centered['name'] in scene_detector.MIRROR_QUERIES and centered['score'] > selected['score'])):
            selected = centered

    if not selected:
        return {'status': 'photo_review', 'reason': 'A clear target could not be located. Frame one item in even light with its edges visible.'}, None

    name = selected['name']
    if not in_focus(selected) and name not in HAZARDOUS_QUERIES:
        return {'status':'photo_review','uncertain':True,
                'reason':'The detected area is small or near an edge. Move the item closer to the center of the camera guide.'}, selected
    if name in scene_detector.TEXTILE_NAMES and any(
        candidate.get('label') in scene_detector.PAPER_QUERIES
        and candidate.get('score', 0) >= EXCLUSION_MINIMUM
        for candidate in selected.get('alternatives', [])
    ):
        return {'status':'photo_review', 'uncertain':True,
                'reason':f'The outline could be paper or fabric. {PAPER_GUIDANCE}'}, selected
    crop_material = guide_evidence = None
    if name == 'unfamiliar discarded object':
        # Flaps can extend beyond the detected box. Compare a slightly wider
        # crop with the guide before adopting a cardboard label.
        conflicts = any(
            row['name'] in HAZARDOUS_QUERIES | SEPARATE_QUERIES | scene_detector.FOOD_WASTE_QUERIES
            and row['score'] >= scene_detector.DISPLAY_THRESHOLD
            and scene_detector.iou(row['box'], selected['box']) >= .4
            for row in rows
        )
        if not conflicts and selected['detection_status'] == 'accepted':
            guide_evidence = classify_material(image)
            if accepted_material(guide_evidence) == 'cardboard' and guide_evidence['confidence'] >= .8:
                crop_material = classify_material(image.crop(crop_bounds(image, selected, padding=.15)))
                if accepted_material(crop_material) == 'cardboard' and crop_material['confidence'] >= .8:
                    name = 'cardboard box or cardboard scrap'
                    selected = {**selected, 'name':name, 'material':'cardboard'}
        if name == 'unfamiliar discarded object':
            return {'status':'photo_review','uncertain':True,
                    'reason':'The photo shows an item, but its material could not be identified. Retake with its outside surface and edges clearly visible.'}, selected
    if selected['detection_status'] != 'accepted':
        if name in HAZARDOUS_QUERIES:
            return {'status':'special_handling','handling_kind':'hazardous','uncertain':True,
                    'reason':HAZARDOUS_DISPOSAL}, selected
        if weak_supported and supported_query(selected) and not scene_detector.conflicting_query(selected):
            crop_material = classify_detected_material(image.crop(crop_bounds(image, selected)), selected)
            crop_label = accepted_material(crop_material)
            if crop_label and (crop_label == selected.get('material') or
                               (name in PLASTIC_PROMPTS and crop_label in RESIN_CODES.values())):
                guide_evidence = classify_material(image)
                if accepted_material(guide_evidence) == crop_label:
                    selected = {**selected, 'detection_status':'accepted', 'detection_reason':''}
        if selected['detection_status'] != 'accepted':
            if name in PLASTIC_PROMPTS and crop_material:
                scores = material_scores(crop_material)
                if any(entry['label'] in RESIN_CODES.values() for entry in scores):
                    return {'status':'photo_review','reason':PLASTIC_REVIEW,'crop_scores':scores}, selected
            reason = (PAPER_GUIDANCE
                      if selected.get('material') == 'paper' else
                      'Show the outside and edges of the cardboard box in even light.' if selected.get('material') == 'cardboard' else
                      'Place the item on a plain background in even light. Keep the whole item inside the guide.' if weak_supported else
                      selected.get('detection_reason') or 'Center the item and show its edges in even light.')
            return {'status':'photo_review','reason':reason}, selected
    if not supported_query(selected):
        if selected['score'] < EXCLUSION_MINIMUM and name not in HAZARDOUS_QUERIES:
            return {'status': 'photo_review', 'uncertain':True,
                    'reason': 'The detected item could not be identified confidently. Keep one item centered and clearly visible, then try again.'}, selected
        if name in HAZARDOUS_QUERIES:
            uncertain = selected['score'] < EXCLUSION_MINIMUM
            return {'status': 'special_handling', 'handling_kind': 'hazardous', 'uncertain': uncertain,
                    'reason': HAZARDOUS_DISPOSAL if uncertain else DISPOSAL_GUIDANCE.get(name, HAZARDOUS_DISPOSAL)}, selected
        guidance = DISPOSAL_GUIDANCE.get(name, GENERIC_DISPOSAL)
        if name in SEPARATE_QUERIES:
            return {'status':'special_handling','handling_kind':'separate','reason':guidance}, selected
        result = {'status':'out_of_scope','reason':guidance}
        if name in scene_detector.FOOD_WASTE_QUERIES:
            result['compost_candidate'] = True
        return result, selected

    material = crop_material or classify_detected_material(image.crop(crop_bounds(image, selected)), selected)
    scores = {'crop_scores': material_scores(material)}
    label = accepted_material(material)
    if label:
        if label == 'paper' and (problem := paper_photo_issue(image, selected['box'])):
            return {'status':'photo_review','label':label,'reason':problem}, selected
        guide_material = guide_evidence or classify_material(image)
        guide_label = accepted_material(guide_material)
        # A localized sheet and its crop can corroborate paper even when the
        # wider guide scores the background. Keep strong paper/cardboard conflicts.
        localized_paper = (label == 'paper' and selected.get('material') == 'paper'
                           and selected['score'] >= EXCLUSION_MINIMUM and guide_label != 'cardboard')
        if guide_label != label and not localized_paper:
            scores['guide_scores'] = material_scores(guide_material)
            if name in PLASTIC_PROMPTS:
                return {'status': 'photo_review', 'reason': PLASTIC_REVIEW, **scores}, selected
            advice = (PAPER_GUIDANCE
                      if label == 'paper' else 'Place the item on a plain background and keep its edges inside the camera guide.')
            return {'status': 'photo_review', 'reason': f'The main photo and the outlined region did not confirm the same material. {advice}', **scores}, selected
        row = {**selected, 'source': 'local_object_detector', 'material_prediction': material,
               'material_match_scores': scores['crop_scores']}
        return {'status': 'supported', 'label': label, 'reason': 'Photograph the required sides to check this item.', **scores}, row
    if material.get('status') == 'unavailable':
        return {'status': 'unavailable', 'reason': 'Material recognition is unavailable right now. Try the material check again later.'}, None
    if name in PLASTIC_PROMPTS:
        return {'status': 'photo_review', 'reason': PLASTIC_REVIEW, **scores}, selected
    if selected.get('material') == 'paper':
        return {'status':'photo_review','reason':PAPER_GUIDANCE, **scores}, selected
    if selected.get('material') == 'cardboard':
        return {'status':'photo_review','reason':'This may be cardboard. Retake from the outside so the flat panels and edges are visible.', **scores}, selected
    return {'status': 'photo_review', 'reason': 'The outlined item could not be confirmed as a supported material. Retake with the whole item clearly visible.', **scores}, selected


def paper_photo_issue(image, box):
    """Flag a sheet whose outline reaches the crop edge."""
    if min(box[0], box[1], 1-box[2], 1-box[3]) < .015:
        return 'An edge may be cut off. Move back until the whole item fits inside the camera guide.'
    return ''


def sign_preview(user_id, image_digest, frame, row):
    return signing.dumps({'user': user_id, 'image': image_digest, 'frame': list(frame), 'row': row}, salt=TOKEN_SALT, compress=True)


def read_preview(token, user_id, image_digest, frame, resin_code=None):
    data = signing.loads(token, salt=TOKEN_SALT, max_age=3600)
    if (data['user'], data['image'], data['frame']) != (user_id, image_digest, list(frame)):
        raise signing.BadSignature('The preview belongs to a different photo or frame.')
    row = data['row']
    if row.get('resin_review'):
        if resin_code not in RESIN_CODES:
            raise signing.BadSignature('Select a readable supported resin code.')
        label = RESIN_CODES[resin_code]
        return {**row, 'source':'local_object_detector', 'resin_mark':RESIN_MARKS[label],
                'material_prediction': {'label':label, 'raw_class':'unknown_unsupported', 'confidence':0,
                                        'threshold':.7, 'status':'user_reported_resin',
                                        'basis':'Material based on the recycling code reported by the user.'}}
    if resin_code is not None:
        raise signing.BadSignature('The code is only available for a plastic review.')
    return row


def overlay_box(row, frame, image):
    """Convert a guide-cropped detector box to the displayed full photo."""
    left, top, right, bottom = frame
    x1, y1, x2, y2 = row['box']
    return [(left + x1 * (right - left)) / image.width,
            (top + y1 * (bottom - top)) / image.height,
            (left + x2 * (right - left)) / image.width,
            (top + y2 * (bottom - top)) / image.height]
