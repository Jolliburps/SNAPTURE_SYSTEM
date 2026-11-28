"""Local, optional open-vocabulary detector. No remote inference or download on request."""
from pathlib import Path
from threading import Lock
from time import monotonic
from django.conf import settings
from PIL import ImageOps

MODEL_DIR = Path(settings.SNAPTURE_ML_DIR) / 'models' / 'owlvit-base-patch32'
PROMPTS = [
    ('plastic bottle', 'unknown_unsupported'), ('plastic jug or container', 'unknown_unsupported'),
    ('plastic detergent bottle', 'unknown_unsupported'),
    # Contrast examples are rejection evidence, not additional trained classes.
    ('drinking cup or tumbler', 'unknown_unsupported'), ('foam food cup', 'unknown_unsupported'),
    ('cardboard box or cardboard scrap', 'cardboard'), ('paper scrap', 'paper'),
    ('open cardboard box', 'cardboard'), ('corrugated cardboard', 'cardboard'),
    ('sheet of printed paper', 'paper'), ('open lined notebook', 'paper'),
    ('cloth or fabric scrap', 'fabric_scraps'), ('wood scrap', 'dry_untreated_wood_scraps'),
    ('wooden board or plank', 'dry_untreated_wood_scraps'), ('wooden block or offcut', 'dry_untreated_wood_scraps'),
    ('glass bottle or glass jar', 'unknown_unsupported'), ('metal can', 'unknown_unsupported'),
    ('glass drinking cup', 'unknown_unsupported'), ('broken glass', 'unknown_unsupported'),
    ('mirror', 'unknown_unsupported'), ('tabletop vanity mirror', 'unknown_unsupported'),
    ('shoe', 'unknown_unsupported'), ('dress shoe', 'unknown_unsupported'),
    ('loafer', 'unknown_unsupported'), ('sneaker', 'unknown_unsupported'),
    ('metal spoon or fork', 'unknown_unsupported'), ('metal tool', 'unknown_unsupported'),
    ('food scraps or fruit peel', 'unknown_unsupported'), ('leftover cooked food', 'unknown_unsupported'),
    ('banana peel', 'unknown_unsupported'), ('fruit and vegetable peelings', 'unknown_unsupported'),
    ('dry leaf', 'unknown_unsupported'),
    ('plastic bag or plastic wrapper', 'unknown_unsupported'), ('battery', 'unknown_unsupported'),
    ('plastic sachet', 'unknown_unsupported'), ('stuffed toy', 'unknown_unsupported'),
    ('disposable diaper', 'unknown_unsupported'),
    ('cigarette butt', 'unknown_unsupported'), ('fluorescent light bulb', 'unknown_unsupported'),
    ('syringe', 'unknown_unsupported'), ('used medical needle', 'unknown_unsupported'),
    ('used blood-stained bandage', 'unknown_unsupported'), ('paint can', 'unknown_unsupported'),
    ('electronic waste', 'unknown_unsupported'), ('unfamiliar discarded object', 'unknown_unsupported'),
    ('computer keyboard', None), ('computer monitor', None), ('wristwatch', None),
    ('computer mouse', None), ('laptop computer', None), ('mobile phone', 'unknown_unsupported'),
    ('towel', 'fabric_scraps'), ('wallet', 'unknown_unsupported'),
    ('fabric baseball cap', 'fabric_scraps'),
    ('knitted hat or beanie', 'fabric_scraps'),
    ('comb', 'unknown_unsupported'), ('coconut shell', 'coconut_shells'),
    ('blanket', 'fabric_scraps'), ('bed sheet', 'fabric_scraps'), ('pillow', 'fabric_scraps'),
    # Contrast queries: these are never waste detections. They reduce forced
    # matches of skin/worn clothes to the waste prompts, not a person guarantee.
    ('person', None), ('human hand', None), ('human foot', None),
    ('dog', None), ('cat', None), ('animal', None),
    ('human leg', None), ('human arm', None), ('clothing worn by a person', None),
]
HUMAN_NAMES = {'person','human hand','human foot','human leg','human arm','clothing worn by a person'}
BACKGROUND_NAMES = {name for name, material in PROMPTS if material is None}
# Recognizing a belonging does not establish whether it is waste. Keep these
# distinct from material queries when suppressing overlapping proposals.
OBJECT_NAMES = BACKGROUND_NAMES | {'mobile phone', 'towel', 'blanket', 'bed sheet', 'pillow', 'wallet', 'comb', 'coconut shell'}
DISPLAY_THRESHOLD = .28  # Proposal-score cutoff, not a calibrated accuracy percentage.
MIN_PROPOSAL_SCORE = .1
FILTER_VERSION = 'conservative-object-filter-v5'
TEXTILE_NAMES = {'cloth or fabric scrap','towel','blanket','bed sheet','pillow','fabric baseball cap','knitted hat or beanie'}
PAPER_QUERIES = {'paper scrap', 'sheet of printed paper', 'open lined notebook'}
GLASS_QUERIES = {'glass bottle or glass jar','glass drinking cup','broken glass'}
MIRROR_QUERIES = {'mirror', 'tabletop vanity mirror'}
FOOTWEAR_QUERIES = {'shoe', 'dress shoe', 'loafer', 'sneaker'}
METAL_QUERIES = {'metal can','metal spoon or fork','metal tool'}
FOOD_WASTE_QUERIES = {'food scraps or fruit peel', 'leftover cooked food', 'banana peel', 'fruit and vegetable peelings'}
WRAPPER_QUERIES = {'plastic bag or plastic wrapper', 'plastic sachet'}
ELECTRONICS_QUERIES = {'electronic waste', 'mobile phone', 'computer keyboard',
                       'computer monitor', 'computer mouse', 'laptop computer'}
# Provisional abstention rules, not measured accuracy or a calibrated confidence
# threshold. Exact textile names stay unconfirmed even above these cutoffs.
TEXTILE_REVIEW_BELOW = .45
TEXTILE_MAX_AUTO_AREA = .5
_model = _processor = None
_load_lock = Lock()
inference_lock = Lock()


def available():
    # Guided scans use OWL-ViT through the main-photo preview. The legacy
    # scene endpoint uses the material classifier without object detection.
    return False


def preview_available():
    """The main-photo check uses the installed local weights only."""
    weights = MODEL_DIR / 'model.safetensors'
    return weights.is_file() and weights.stat().st_size > 1024 * 1024


def iou(a, b):
    overlap = max(0,min(a[2],b[2])-max(a[0],b[0])) * max(0,min(a[3],b[3])-max(a[1],b[1]))
    return overlap / max(1e-9,(a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-overlap)


def family(name):
    if name in MIRROR_QUERIES: return 'mirror'
    if name in FOOTWEAR_QUERIES: return 'footwear'
    if name in GLASS_QUERIES: return 'glass'
    if name in METAL_QUERIES: return 'metal'
    if name in FOOD_WASTE_QUERIES: return 'food-waste'
    if name in WRAPPER_QUERIES: return 'wrapper'
    if name in ELECTRONICS_QUERIES: return 'electronics'
    if name in PAPER_QUERIES: return 'paper'
    if name in {'cardboard box or cardboard scrap','open cardboard box','corrugated cardboard'}: return 'cardboard'
    if name in {'plastic bottle','plastic jug or container','plastic detergent bottle'}: return 'plastic-container'
    if name in {'wood scrap','wooden board or plank','wooden block or offcut'}: return 'wood'
    if name in TEXTILE_NAMES - {'pillow'}: return 'textile'
    return name


def conflicting_query(row):
    return any(family(candidate.get('label','')) != family(row['name']) and
               candidate.get('score',0) >= row['score']*.9
               for candidate in row.get('alternatives', []) or [])


def textile_review_reason(row):
    if row['name'] not in TEXTILE_NAMES or row.get('object_confirmed'):
        return ''
    box = row['box']
    area = max(0,box[2]-box[0])*max(0,box[3]-box[1])
    if area > TEXTILE_MAX_AUTO_AREA:
        return 'Possible fabric itemâ€”exact object needs confirmation. This broad region may contain more than one item.'
    if row['score'] < TEXTILE_REVIEW_BELOW:
        return 'Possible fabric itemâ€”exact object needs confirmation. The object score is borderline or weak.'
    return ''


def presentation(rows):
    """Read-only confidence/overlap policy, also applied to old saved proposals.

    Never delete saved records or alter their boxes. Human-confirmed objects
    remain reviewable, but a material score cannot validate an object box.
    """
    result = []
    for original in rows:
        row = {**original}
        status, reason = 'accepted', ''
        if row['name'] in HUMAN_NAMES:
            status, reason = 'excluded', 'Person, body part or worn clothing; not a waste item.'
        elif row.get('source') == 'whole_image_classifier':
            status, reason = 'material_only', 'Whole-photo material result; no object location was detected.'
        elif not row.get('object_confirmed'):
            if row['name'] in BACKGROUND_NAMES:
                status, reason = 'review', 'Possible background belonging. Identify the intended item before disposal guidance.'
            elif textile_review_reason(row):
                status, reason = 'review', textile_review_reason(row)
            elif row['score'] < DISPLAY_THRESHOLD:
                status, reason = 'review', 'Weak object match. Check the object name or take a closer photo.'
            elif row['name'] == 'unfamiliar discarded object' or conflicting_query(row):
                status, reason = 'review', 'The object name is uncertain or competing matches disagree.'
            elif row.get('stored_review_reason'):
                status, reason = 'review', row['stored_review_reason']
            elif any(other['name'] in BACKGROUND_NAMES and other['name'] not in {'person','human hand','human arm'} and
                     other['score'] >= max(DISPLAY_THRESHOLD,row['score']*.85) and
                     iou(row['box'],other['box']) > .5 for other in rows):
                status, reason = 'review', 'This region overlaps a possible body part or background object.'
        row.update(detection_status=status, detection_reason=reason)
        result.append(row)
    # Only near-identical/contained same-family proposals are duplicates. Merely
    # touching boxes, separate objects, and explicit user corrections survive.
    chosen = []
    for row in sorted(result,key=lambda value:(bool(value.get('object_confirmed')),value['score']),reverse=True):
        duplicate = next((other for other in chosen if family(other['name']) == family(row['name']) and
                          iou(row['box'],other['box']) > .45),None)
        if duplicate and not row.get('object_confirmed') and row['detection_status'] != 'excluded':
            row.update(detection_status='duplicate', detection_reason='Duplicate region for the same possible item.',
                       duplicate_of=duplicate.get('source_id'))
        else:
            chosen.append(row)
    return result


def clean_detections(rows, limit=30):
    import math
    chosen = []
    def area(box):
        return max(0,box[2]-box[0])*max(0,box[3]-box[1])
    def overlap_smaller(a,b):
        return max(0,min(a[2],b[2])-max(a[0],b[0]))*max(0,min(a[3],b[3])-max(a[1],b[1]))/max(1e-9,min(area(a),area(b)))
    valid = []
    for row in rows:
        box = row['box']
        if len(box)!=4 or not all(math.isfinite(float(v)) for v in [*box,row['score']]):
            continue
        box = [min(1.,max(0.,float(v))) for v in box]
        if row['score'] < MIN_PROPOSAL_SCORE or box[2]-box[0] < .015 or box[3]-box[1] < .015:
            continue
        valid.append({**row,'box':box})
    # A supporting hand must not delete the item before the single-item policy
    # can distinguish a held object from a photograph of a person.
    background = [row for row in valid if row['name'] in BACKGROUND_NAMES
                  and row['name'] not in HUMAN_NAMES | {'dog','cat','animal'}]
    for row in sorted(valid,key=lambda value:(bool(value.get('user_confirmed')),value['score']),reverse=True):
        box = row['box']
        if row['name'] not in OBJECT_NAMES and not row.get('user_confirmed') and any(
            (iou(box,bg['box'])>.4 or (overlap_smaller(box,bg['box'])>.9 and min(area(box),area(bg['box']))/max(area(box),area(bg['box']))>.5)) and bg['score'] >= row['score']*.85 for bg in background):
            continue
        duplicate = next((other for other in chosen if family(row['name'])==family(other['name']) and
            (iou(box,other['box'])>.4 or (overlap_smaller(box,other['box'])>.9 and min(area(box),area(other['box']))/max(area(box),area(other['box']))>(.12 if row['name']==other['name'] else .3)))),None)
        if duplicate:
            # Keep the strongest/confirmed item's identity and average near-identical
            # boundaries. Never union boxes into a giant rectangle.
            if not duplicate.get('user_confirmed'):
                weight = duplicate['score']+row['score']
                duplicate['box'] = [(a*duplicate['score']+b*row['score'])/weight for a,b in zip(duplicate['box'],box)]
            continue
        if any(iou(box,other['box'])>.65 and not (
            row['name'] != other['name'] and (row['name'] in OBJECT_NAMES or other['name'] in OBJECT_NAMES)
        ) for other in chosen):
            continue
        row['background'] = row['name'] in BACKGROUND_NAMES
        row['ambiguous_large'] = area(box)>.5
        chosen.append(row)
    return chosen[:limit], len(chosen)>limit


def person_context(outputs):
    """Keep strong person evidence even if a fabric query won the same patch.

    OWL's usual postprocessor keeps only the highest query for each patch. Use
    the same forward pass for these rejection checks; this is not a second
    model or a guarantee that every person will be detected.
    """
    import torch
    if not isinstance(getattr(outputs, 'logits', None), torch.Tensor) or not isinstance(getattr(outputs, 'pred_boxes', None), torch.Tensor):
        return []
    scores, boxes = outputs.logits[0].sigmoid(), outputs.pred_boxes[0]
    rows = []
    for index, (name, _) in enumerate(PROMPTS):
        if name not in {'person', 'clothing worn by a person'}:
            continue
        for patch in (scores[:, index] >= DISPLAY_THRESHOLD).nonzero().flatten().tolist():
            cx, cy, width, height = boxes[patch].tolist()
            rows.append({'name':name, 'material':'unknown_unsupported',
                         'score':float(scores[patch, index]),
                         'box':[cx-width/2, cy-height/2, cx+width/2, cy+height/2]})
    return rows


def detect(image, tiled=False, *, scope_preview=False, retry_deadline=None):
    global _model, _processor
    # Match the classifier's orientation/RGB contract for direct callers too.
    image = ImageOps.exif_transpose(image).convert('RGB')
    if not (preview_available() if scope_preview else available()):
        raise RuntimeError('OWL-ViT inference is disabled. Scans use the dataset-trained material classifier.')
    import os
    os.environ.setdefault('USE_TF','0')
    import torch
    with _load_lock:
        if _model is None:
            from transformers import OwlViTForObjectDetection, OwlViTProcessor
            torch.set_num_threads(4)
            _processor = OwlViTProcessor.from_pretrained(str(MODEL_DIR), local_files_only=True)
            _model = OwlViTForObjectDetection.from_pretrained(str(MODEL_DIR), local_files_only=True, use_safetensors=True).eval()
    rows = []
    regions = [(0,0,image.width,image.height)]
    # Default to one full-photo pass: overlapping crops fragmented bedding and
    # produced repeated weak regions. Tiling is experimental/explicit opt-in.
    if tiled and max(image.size) >= 350:
        for y in (0,.4):
            for x in (0,.4):
                regions.append((round(x*image.width),round(y*image.height),round((x+.6)*image.width),round((y+.6)*image.height)))
    for left,top,right,bottom in regions:
        if retry_deadline is not None and monotonic() >= retry_deadline:
            # An unfinished tiling pass cannot rule out another item.
            return [], True
        region = image.crop((left,top,right,bottom))
        inputs = _processor(text=[[f'a photo of {name}' for name,_ in PROMPTS]], images=region, return_tensors='pt')
        with torch.inference_mode():
            outputs = _model(**inputs)
        result = _processor.post_process_grounded_object_detection(outputs=outputs, threshold=.1, target_sizes=torch.tensor([[region.height,region.width]]))[0]
        for box, score, label in zip(result['boxes'].tolist(), result['scores'].tolist(), result['labels'].tolist()):
            name, material = PROMPTS[label]
            # Ignore detections cut by an internal tile boundary; the overlapping tile
            # or full-image pass can supply a complete box instead.
            if (left>0 and box[0]<2) or (top>0 and box[1]<2) or (right<image.width and box[2]>region.width-2) or (bottom<image.height and box[3]>region.height-2):
                continue
            rows.append({'name':name, 'material':material or 'unknown_unsupported', 'score':float(score), 'box':[(left+box[0])/image.width,(top+box[1])/image.height,(left+box[2])/image.width,(top+box[3])/image.height]})
        for row in person_context(outputs):
            x1, y1, x2, y2 = row['box']
            rows.append({**row, 'box':[(left+x1*region.width)/image.width,
                                     (top+y1*region.height)/image.height,
                                     (left+x2*region.width)/image.width,
                                     (top+y2*region.height)/image.height]})
    cleaned, truncated = clean_detections(rows)
    for row in cleaned:
        # Actual overlapping query outputs only; never fabricate three alternatives.
        alternatives = {}
        for candidate in rows:
            if iou(row['box'], candidate['box']) >= .5:
                alternatives[candidate['name']] = max(alternatives.get(candidate['name'], 0), candidate['score'])
        row['alternatives'] = [{'label': name, 'score': score} for name, score in sorted(alternatives.items(), key=lambda pair: pair[1], reverse=True)[:3]]
    return presentation(cleaned), truncated
