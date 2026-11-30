"""CESD Community decisions and event workflows, sharing the resident database.

Published rules are immutable. All state transitions lock the parent record and
materialize recognition once, inside the same transaction as the decision.
"""
from copy import deepcopy
from datetime import date
import mimetypes

from django.core.exceptions import ValidationError
from django.core.files.base import File
from django.db import transaction
from django.db.models import Avg, Count
from django.http import FileResponse, Http404, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.views.decorators.http import require_http_methods

from accounts.models import Profile
from upcycling.models import CommunityPost, CompletedProject
from .experience import page_json, primary_material
from .forms import BARANGAYS
from .models import (AwardAssessment, CESDEvent, CESDRecognition, CommunityAssessment,
                     EventAward, EventEntry, EventRating)
from .views import audit, errors, json_body, staff_required


COMMUNITY_RUBRIC = [
    {'name': 'Usefulness', 'description': 'How practical and useful the finished project is', 'weight': 40},
    {'name': 'Recovered material use', 'description': 'How discarded material is given a new use', 'weight': 30},
    {'name': 'Finish and construction', 'description': 'Quality of the finished project', 'weight': 30},
]
EVENT_RUBRIC = [dict(row, name='Creativity', description='Originality of the design') if i == 0 else dict(row)
                for i, row in enumerate(COMMUNITY_RUBRIC)]
RATING_RULES = {'method': 'average', 'minimum_ratings': 1, 'maximum': 5,
                'one_per_resident': True, 'allow_self_rating': False}


def clean_text(value, label, maximum=5000, required=False):
    if not isinstance(value, str) or len(value) > maximum or required and not value.strip():
        raise ValidationError(f'{label}: enter {"nonempty " if required else ""}text of at most {maximum} characters.')
    return value.strip()


def validate_rubric(value, ready=False):
    if not isinstance(value, list) or len(value) > 20 or ready and not value:
        raise ValidationError('Use 1–20 criteria for a published judged award.')
    result = []
    for row in value:
        if not isinstance(row, dict) or type(row.get('weight')) not in (int, float) or not 0 < row['weight'] <= 100:
            raise ValidationError('Each criterion needs a percentage weight greater than 0 and at most 100.')
        result.append(dict(name=clean_text(row.get('name'), 'Criterion', 160, True),
                           description=clean_text(row.get('description', ''), 'Criterion description', 1000), weight=row['weight']))
    if len({r['name'].casefold() for r in result}) != len(result):
        raise ValidationError('Criterion names must be distinct.')
    if ready and abs(sum(row['weight'] for row in result) - 100) > 0.00001:
        raise ValidationError('Rubric weights must total 100% before publication.')
    return result


def validate_scores(value, rubric, complete=False):
    if not isinstance(value, list) or len(value) != len(rubric):
        raise ValidationError('Enter one score for each criterion.')
    for score in value:
        if score is None and not complete:
            continue
        if type(score) is not int or not 1 <= score <= 5:
            raise ValidationError('Every score must be a whole number from 1 to 5.')
    return value


def weighted(scores, rubric):
    if not scores or len(scores) != len(rubric) or any(s is None for s in scores):
        return None
    return round(sum(s / 5 * row['weight'] for s, row in zip(scores, rubric)), 2)


def recognition_json(row):
    return dict(id=row.pk, event_id=row.event_id, event_name=row.event.title if row.event_id else 'Community recognition',
                title=row.title, creator=row.creator, description=row.description, reward=row.reward,
                recognition_date=row.recognition_date.isoformat(), status=row.status,
                image_url=f'/api/cesd/files/recognitions/{row.pk}/' if row.attachment else None)


def assessment_json(row=None):
    return dict(rubric=row.rubric if row else COMMUNITY_RUBRIC,
                scores=row.scores if row else [None] * len(COMMUNITY_RUBRIC),
                reason=row.reason if row else '', reward=row.reward if row else '',
                evidence_reviewed=row.evidence_reviewed if row else False,
                approved_at=row.approved_at.isoformat() if row and row.approved_at else None,
                weighted_score=weighted(row.scores, row.rubric) if row else None)


def make_recognition(completion, actor, description, reward, event=None):
    row = CESDRecognition(event=event, completion=completion, creator=resident_name(completion.user),
                          title=completion.name, description=description, reward=reward,
                          recognition_date=timezone.localdate(), instructions=completion.project.steps,
                          status='Published', updated_by=actor)
    if completion.image:
        try:
            with completion.image.open('rb') as source:
                row.attachment.save('finished.jpg', File(source), save=False)
        except (OSError, ValueError):
            raise ValidationError('The finished photo is unavailable. Restore the evidence before approval.')
    row.save()
    return row


@staff_required()
@require_http_methods(['GET', 'POST'])
@errors
@transaction.atomic
def community_assessment(request, pk):
    post = get_object_or_404(CommunityPost.objects.select_related('completion__project', 'completion__user'), pk=pk)
    completion = get_object_or_404(CompletedProject.objects.select_for_update(), pk=post.completion_id)
    row = CommunityAssessment.objects.filter(completion=completion).first()
    if request.method == 'POST':
        data = json_body(request)
        action = data.get('action', 'save')
        if action not in ('save', 'approve'):
            raise ValidationError('Choose Save assessment or Approve recognition.')
        if row and row.approved_at:
            return JsonResponse({'assessment': assessment_json(row), 'recognition': recognition_json(row.recognition)})
        if completion.user_id == request.user.pk:
            raise ValidationError('You cannot assess your own project.')
        row = row or CommunityAssessment(completion=completion, rubric=deepcopy(COMMUNITY_RUBRIC), updated_by=request.user)
        row.scores = validate_scores(data.get('scores'), row.rubric, complete=action == 'approve')
        row.reason = clean_text(data.get('reason', ''), 'Reason for recognition', required=action == 'approve')
        row.reward = clean_text(data.get('reward', ''), 'Reward', 250)
        row.evidence_reviewed = data.get('evidence_reviewed') is True
        row.updated_by = request.user
        if action == 'approve':
            if not row.evidence_reviewed:
                raise ValidationError('Review the project evidence before approving recognition.')
            row.recognition = make_recognition(post.completion, request.user, row.reason, row.reward)
            row.approved_at = timezone.now()
        row.save()
        audit(request.user, 'Approved community recognition' if row.approved_at else 'Saved community assessment', row)
    return JsonResponse({'assessment': assessment_json(row)})


def resident_name(user):
    return getattr(getattr(user, 'profile', None), 'display_name', '') or user.username


def event_status(event):
    now = timezone.now()
    if event.status == 'Draft':
        return 'Draft'
    if event.results_published_at:
        return 'Results published'
    if event.voting_open and event.voting_open <= now <= event.voting_close:
        return 'Voting open'
    if event.entries_open and event.entries_open <= now <= event.entry_deadline:
        return 'Open for entries'
    if event.entry_deadline and now > event.entry_deadline:
        return 'Closed'
    return 'Published'


def award_json(award, public=False):
    assessment = getattr(award, 'assessment', None)
    reveal = not public or award.event.results_published_at
    winner = assessment.winner if assessment and assessment.confirmed_at and assessment.winner_id and reveal else None
    return dict(id=award.pk, name=award.name, method=award.method, reward=award.reward, rubric=award.rubric,
                confirmed=bool(assessment and assessment.confirmed_at and reveal),
                winner=entry_json(winner, public=public) if winner else None,
                basis=(f'{weighted(assessment.scores.get(str(winner.pk), []), assessment.rubric):g} / 100 · CESD rubric'
                       if winner and award.method == 'judged' else 'Eligible event ratings' if winner else ''),
                decision_note=assessment.decision_note if assessment and reveal else '')


def event_json(event, detail=False, public=False):
    result = dict(id=event.pk, title=event.title, event_date=event.event_date.isoformat(),
                  description=event.description, location=event.location, audience=event.audience,
                  status=event.status, workflow_status=event_status(event), entry_count=event.entries.count(),
                  results_published_at=event.results_published_at.isoformat() if event.results_published_at else None)
    if detail:
        result.update({key: getattr(event, key).isoformat() if getattr(event, key) else ''
                       for key in ('entries_open', 'entry_deadline', 'voting_open', 'voting_close')})
        result.update(entry_requirements=event.entry_requirements, require_progress=event.require_progress,
                      rating_rules=event.rating_rules or RATING_RULES, claiming_instructions=event.claiming_instructions,
                      awards=[award_json(a, public) for a in event.awards.select_related('event', 'assessment__winner__completion__user__profile')],
                      legacy_recognitions=[recognition_json(r) for r in event.recognitions.select_related('event').filter(status='Published', eventaward__isnull=True)])
    return result


def parse_window(data, key):
    value = data.get(key)
    if not value:
        return None
    if not isinstance(value, str):
        raise ValidationError('Use valid dates for entry and voting windows.')
    try:
        result = parse_datetime(value)
    except ValueError:
        result = None
    if result is None:
        raise ValidationError('Use valid dates for entry and voting windows.')
    return timezone.make_aware(result) if timezone.is_naive(result) else result


@staff_required()
@require_http_methods(['GET', 'POST'])
@errors
@transaction.atomic
def events(request, pk=None):
    if request.method == 'GET':
        if pk:
            return JsonResponse({'event': event_json(get_object_or_404(CESDEvent, pk=pk), True)})
        rows = CESDEvent.objects.order_by('-created_at', '-pk')
        if request.GET.get('search'):
            rows = rows.filter(title__icontains=request.GET['search'])
        result = [event_json(row) for row in rows]
        if request.GET.get('status'):
            result = [row for row in result if row['workflow_status'] == request.GET['status']]
        return JsonResponse(page_json(result, request))
    data = json_body(request)
    if pk:
        event = get_object_or_404(CESDEvent.objects.select_for_update(), pk=pk)
    else:
        key = clean_text(data.get('request_key', ''), 'Request key', 64, True)
        event = CESDEvent.objects.select_for_update().filter(request_key=key).first()
        if event:
            return JsonResponse({'event': event_json(event, True)})
        event = CESDEvent(updated_by=request.user, request_key=key)
    if event.status == 'Published':
        if data.get('action') == 'publish':
            return JsonResponse({'event': event_json(event, True)})
        raise ValidationError('Published event rules are locked. Create a new draft for different rules.')
    if data.get('action', 'draft') not in ('draft', 'publish'):
        raise ValidationError('Choose Save draft or Publish event.')
    event.title = clean_text(data.get('title'), 'Event name', 160, True)
    event.description = clean_text(data.get('description', ''), 'Description')
    event.location = clean_text(data.get('location', ''), 'Venue', 200)
    try:
        event.event_date = date.fromisoformat(data.get('event_date', ''))
    except (TypeError, ValueError):
        raise ValidationError('Select a valid event date.')
    audience = data.get('audience', [])
    if not isinstance(audience, list) or any(v not in BARANGAYS for v in audience):
        raise ValidationError('Choose valid Bacoor barangays for the audience.')
    event.audience = list(dict.fromkeys(audience))
    for key in ('entries_open', 'entry_deadline', 'voting_open', 'voting_close'):
        setattr(event, key, parse_window(data, key))
    event.entry_requirements = clean_text(data.get('entry_requirements', ''), 'Entry requirements')
    event.require_progress = data.get('require_progress') is True
    event.claiming_instructions = clean_text(data.get('claiming_instructions', ''), 'Claiming instructions')
    rules = data.get('rating_rules', RATING_RULES)
    if not isinstance(rules, dict) or type(rules.get('minimum_ratings', 1)) is not int or not 1 <= rules.get('minimum_ratings', 1) <= 10000:
        raise ValidationError('Minimum resident ratings must be from 1 to 10000.')
    event.rating_rules = dict(RATING_RULES, minimum_ratings=rules.get('minimum_ratings', 1))
    publish = data.get('action') == 'publish'
    if publish:
        windows = [event.entries_open, event.entry_deadline, event.voting_open, event.voting_close]
        if not all(windows) or not windows[0] < windows[1] < windows[2] < windows[3]:
            raise ValidationError('Set entry open < entry deadline < voting open < voting close.')
        if timezone.localtime(event.voting_close).date() > event.event_date:
            raise ValidationError('Voting must close on or before the event date.')
        if not event.description or not event.location or not event.entry_requirements:
            raise ValidationError('Description, venue and entry requirements are required to publish.')
    awards = data.get('awards', [])
    if not isinstance(awards, list) or len(awards) > 20:
        raise ValidationError('Use at most 20 awards per event.')
    if publish and not awards:
        raise ValidationError('Add at least one award before publication.')
    event.updated_by = request.user
    event.status = 'Published' if publish else 'Draft'
    event.save()
    existing = {a.pk: a for a in event.awards.all()}
    kept, names = [], set()
    for item in awards:
        if not isinstance(item, dict):
            raise ValidationError('Each award must be an object.')
        if item.get('id') is not None and type(item['id']) is not int:
            raise ValidationError('Choose a valid award ID.')
        award = existing.get(item.get('id')) if item.get('id') else EventAward(event=event)
        if award is None or award.pk in kept:
            raise ValidationError('Choose an award belonging to this event, once.')
        award.name = clean_text(item.get('name'), 'Award', 160, True)
        if award.name.casefold() in names:
            raise ValidationError('Award names must be distinct.')
        names.add(award.name.casefold())
        award.method = item.get('method', 'judged')
        if award.method not in ('judged', 'ratings'):
            raise ValidationError('Choose CESD judging or Resident ratings.')
        award.reward = clean_text(item.get('reward', ''), 'Reward', 250)
        award.rubric = validate_rubric(item.get('rubric', []), publish) if award.method == 'judged' else []
        award.updated_by = request.user
        award.save()
        kept.append(award.pk)
    event.awards.exclude(pk__in=kept).delete()
    audit(request.user, 'Published community event' if publish else 'Saved event draft', event)
    return JsonResponse({'event': event_json(event, True)}, status=200 if pk else 201)


def valid_ratings(entry):
    rows = entry.ratings.filter(resident__is_active=True, resident__profile__role='regular',
                                resident__cesd_access__isnull=True).exclude(resident_id=entry.resident_id)
    if entry.event.voting_open and entry.event.voting_close:
        rows = rows.filter(updated_at__gte=entry.event.voting_open, updated_at__lte=entry.event.voting_close)
    return rows


def entry_json(entry, detail=False, public=False):
    completion = entry.completion
    profile = getattr(entry.resident, 'profile', None)
    ratings = valid_ratings(entry)
    stats = ratings.aggregate(average=Avg('score'), count=Count('pk'))
    result = dict(id=entry.pk, completion_id=completion.pk, title=completion.name,
                  resident=resident_name(entry.resident), barangay=profile.barangay if profile else '',
                  material=primary_material(completion.project), status=entry.status,
                  image_url=f'/api/cesd-events/{entry.event_id}/entries/{entry.pk}/photos/finished/{completion.pk}/',
                  average_rating=round(stats['average'], 2) if stats['average'] is not None else None,
                  rating_count=stats['count'], submitted_at=entry.submitted_at.isoformat())
    if detail:
        result.update(description=completion.description, materials=completion.materials,
                      guide_instructions=completion.project.steps,
                      saved_steps=[dict(index=i, text=step) for i, step in enumerate(completion.project.steps) if i in completion.project.completed_steps],
                      progress=[dict(id=p.pk, step_index=p.step_index, image_url=f'/api/cesd-events/{entry.event_id}/entries/{entry.pk}/photos/step/{p.pk}/')
                                for p in entry.progress_photos.order_by('step_index', 'pk')],
                      review_note=entry.review_note, checks=eligibility_checks(entry),
                      entry_requirements=entry.event.entry_requirements)
    return result


def eligibility_checks(entry):
    c, event = entry.completion, entry.event
    barangay = getattr(getattr(entry.resident, 'profile', None), 'barangay', '')
    return [dict(label='Project belongs to the resident', passed=c.user_id == entry.resident_id and c.project.user_id == entry.resident_id),
            dict(label='Project is completed', passed=bool(c.completed_at and c.completed_at <= entry.submitted_at)),
            dict(label='Resident belongs to an eligible barangay', passed=not event.audience or barangay in event.audience),
            dict(label='Submitted within the entry window', passed=bool(event.entries_open and event.entry_deadline and event.entries_open <= entry.submitted_at <= event.entry_deadline)),
            dict(label='Required finished photo is present', passed=image_available(c.image)),
            *([dict(label='Required progress photos are present', passed=any(image_available(p.image) for p in entry.progress_photos.all()))] if event.require_progress else [])]


def image_available(field):
    try:
        return bool(field and field.storage.exists(field.name))
    except OSError:
        return False


@staff_required()
@require_http_methods(['GET', 'POST'])
@errors
@transaction.atomic
def entries(request, pk, entry_id=None):
    event = get_object_or_404(CESDEvent.objects.select_for_update(), pk=pk)
    rows = event.entries.select_related('event', 'completion__project__source_prediction', 'completion__user', 'resident__profile')
    if entry_id:
        row = get_object_or_404(rows, pk=entry_id)
        if request.method == 'POST':
            if event.results_published_at or event.awards.filter(assessment__confirmed_at__isnull=False).exists():
                raise ValidationError('Entry review is locked after winner confirmation.')
            data = json_body(request)
            if data.get('action') == 'eligible':
                if not all(c['passed'] for c in eligibility_checks(row)):
                    raise ValidationError('All eligibility checks must pass before marking eligible.')
                if data.get('requirements_reviewed') is not True:
                    raise ValidationError('Confirm the published entry requirements were reviewed.')
                row.status = 'Eligible'
            elif data.get('action') == 'correction':
                row.status = 'Correction requested'
            else:
                raise ValidationError('Choose Mark eligible or Request correction.')
            row.review_note = clean_text(data.get('review_note', ''), 'Review note', required=row.status == 'Correction requested')
            row.reviewed_by, row.reviewed_at = request.user, timezone.now()
            row.save()
            audit(request.user, row.status, row)
        return JsonResponse({'entry': entry_json(row, True)})
    if request.method != 'GET':
        raise ValidationError('Select an entry to review.')
    result = [entry_json(row) for row in rows.order_by('submitted_at', 'pk')]
    barangays = sorted({r['barangay'] for r in result if r['barangay']})
    search = request.GET.get('search', '').strip().casefold()
    result = [r for r in result if (not search or search in (r['title'] + ' ' + r['resident']).casefold())
              and (not request.GET.get('barangay') or r['barangay'] == request.GET['barangay'])
              and (not request.GET.get('status') or r['status'] == request.GET['status'])]
    return JsonResponse(dict(page_json(result, request), barangays=barangays))


def ranking(award):
    rows = []
    minimum = award.event.rating_rules.get('minimum_ratings', 1)
    for entry in award.event.entries.filter(status='Eligible').select_related('completion__project', 'resident__profile'):
        row = entry_json(entry)
        if row['rating_count'] >= minimum:
            row['rating_score'] = valid_ratings(entry).aggregate(value=Avg('score'))['value']
            rows.append(row)
    return sorted(rows, key=lambda row: (-row['rating_score'], row['id']))


@staff_required()
@require_http_methods(['GET', 'POST'])
@errors
@transaction.atomic
def award_assessment(request, pk, award_id):
    event = get_object_or_404(CESDEvent.objects.select_for_update(), pk=pk)
    award = get_object_or_404(event.awards, pk=award_id)
    if event.status != 'Published':
        raise ValidationError('Publish the event before assessing finalists.')
    row = AwardAssessment.objects.filter(award=award).first()
    finalists = list(event.entries.filter(status='Eligible').select_related('completion__project', 'resident__profile'))
    eligible = {str(e.pk): e for e in finalists}
    if request.method == 'POST':
        data = json_body(request)
        action = data.get('action', 'save')
        if action not in ('save', 'confirm'):
            raise ValidationError('Choose Save assessment or Confirm winner.')
        if event.results_published_at or row and row.confirmed_at:
            return JsonResponse(award_assessment_json(award, row, finalists))
        if action == 'confirm' and (not event.voting_close or timezone.now() <= event.voting_close):
            raise ValidationError('Wait until event voting has closed before confirming a winner.')
        row = row or AwardAssessment(award=award, rubric=deepcopy(award.rubric), updated_by=request.user)
        if award.method == 'judged':
            values = data.get('scores', {})
            if not isinstance(values, dict) or set(values) - set(eligible):
                raise ValidationError('Score only eligible entries in this event.')
            if action == 'confirm' and set(values) != set(eligible):
                raise ValidationError('Complete the assessment for every eligible finalist.')
            row.scores = {key: validate_scores(value, row.rubric, action == 'confirm') for key, value in values.items()}
        winner = str(data.get('winner_id', ''))
        if winner and winner not in eligible:
            raise ValidationError('Select an eligible entry in this event.')
        row.winner = eligible.get(winner)
        row.decision_note = clean_text(data.get('decision_note', ''), 'Decision note', required=action == 'confirm')
        if action == 'confirm':
            if not row.winner:
                raise ValidationError('Select a winner.')
            if row.winner.resident_id == request.user.pk:
                raise ValidationError('You cannot confirm your own entry as winner.')
            if award.method == 'ratings':
                results = ranking(award)
                if not results or winner not in {str(r['id']) for r in results if r['rating_score'] == results[0]['rating_score']}:
                    raise ValidationError('Select a highest-rated eligible entry under the published rating rules.')
                row.scores = {str(r['id']): {'average': r['rating_score'], 'count': r['rating_count']} for r in results}
            row.confirmed_at = timezone.now()
        row.updated_by = request.user
        row.save()
        audit(request.user, 'Confirmed event winner' if row.confirmed_at else 'Saved event assessment', row)
    return JsonResponse(award_assessment_json(award, row, finalists))


def award_assessment_json(award, row, finalists):
    results = []
    if award.method == 'ratings':
        if row and row.confirmed_at:
            # Retain the voting totals on which the staff decision was made.
            results = [dict(entry_json(entry), average_rating=row.scores[str(entry.pk)]['average'],
                            rating_count=row.scores[str(entry.pk)]['count'])
                       for entry in finalists if str(entry.pk) in row.scores]
            results.sort(key=lambda r: (-(r['average_rating'] or 0), r['id']))
        else:
            results = ranking(award)
    return dict(award=award_json(award), finalists=[entry_json(e) for e in finalists],
                rubric=row.rubric if row else award.rubric, scores=row.scores if row else {},
                decision_note=row.decision_note if row else '', winner_id=row.winner_id if row else None,
                confirmed_at=row.confirmed_at.isoformat() if row and row.confirmed_at else None,
                ranking=results)


@staff_required()
@require_http_methods(['POST'])
@errors
@transaction.atomic
def publish_results(request, pk):
    event = get_object_or_404(CESDEvent.objects.select_for_update(), pk=pk)
    if event.results_published_at:
        return JsonResponse({'event': event_json(event, True)})
    awards = list(event.awards.select_related('assessment__winner__completion__project', 'assessment__winner__completion__user'))
    if event.status != 'Published' or not awards or any(not getattr(a, 'assessment', None) or not a.assessment.confirmed_at for a in awards):
        raise ValidationError('Confirm a winner for every award before publishing results.')
    if not event.voting_close or timezone.now() <= event.voting_close:
        raise ValidationError('Wait until voting closes before publishing results.')
    for award in awards:
        entry = award.assessment.winner
        if not entry or entry.event_id != event.pk or entry.status != 'Eligible':
            raise ValidationError('Every confirmed winner must remain eligible for this event.')
        if not award.recognition_id:
            award.recognition = make_recognition(entry.completion, request.user,
                f'{award.name}: {award.assessment.decision_note}', award.reward, event)
            award.updated_by = request.user
            award.save()
    event.results_published_at = timezone.now()
    event.updated_by = request.user
    event.save()
    audit(request.user, 'Published event results', event)
    return JsonResponse({'event': event_json(event, True)})


# Resident integration uses the same bearer/session authentication as upcycling.
from upcycling.views import endpoint, Problem, body


def require_resident(request):
    if not Profile.objects.filter(user=request.actor, role='regular', user__cesd_access__isnull=True).exists():
        raise Problem('Resident access required.', 403)


@endpoint(['GET', 'POST'])
@transaction.atomic
def resident_event(request, pk):
    require_resident(request)
    event = get_object_or_404(CESDEvent.objects.select_for_update(), pk=pk, status='Published')
    if request.method == 'POST':
        data = body(request)
        if type(data.get('completion_id')) is not int:
            raise Problem('Choose a valid completed project ID.')
        completion = get_object_or_404(CompletedProject.objects.select_related('project', 'user'), pk=data.get('completion_id'), user=request.actor)
        existing = EventEntry.objects.filter(event=event, completion=completion).first()
        if existing and existing.status != 'Correction requested':
            return {'entry': entry_json(existing, True, True)}
        now = timezone.now()
        correction_open = existing and event.voting_open and now < event.voting_open and not event.results_published_at
        if not correction_open and (not event.entries_open or not event.entries_open <= now <= event.entry_deadline):
            raise Problem('This event is not open for entries.', 409)
        if event.audience and request.actor.profile.barangay not in event.audience:
            raise Problem('Your barangay is outside this event’s audience.')
        if completion.project.user_id != request.actor.pk or not completion.image or completion.completed_at > now:
            raise Problem('Submit your own completed project with a finished photo.')
        if data.get('requirements_confirmed') is not True:
            raise Problem('Confirm that your project meets the published entry requirements.')
        photos = data.get('progress_photo_ids', [])
        if not isinstance(photos, list) or any(type(p) is not int for p in photos):
            raise Problem('Choose valid progress photos.')
        selected = list(completion.project.step_photos.filter(pk__in=photos))
        if len(selected) != len(set(photos)) or event.require_progress and not selected:
            raise Problem('Include the required project progress photos.')
        entry = existing or EventEntry(event=event, completion=completion, resident=request.actor)
        entry.status = 'Pending review'
        entry.save()
        entry.progress_photos.set(selected)
        return {'entry': entry_json(entry, True, True)}
    return {'event': event_json(event, True, True),
            'entries': [entry_json(e, public=True) for e in event.entries.filter(status='Eligible').select_related('completion__project', 'resident__profile')]}


@endpoint(['GET'])
def my_entries(request):
    require_resident(request)
    return {'entries': [dict(entry_json(e, True, True), event=event_json(e.event, True, True))
                        for e in EventEntry.objects.filter(resident=request.actor, event__status='Published')
                        .select_related('event', 'completion__project', 'resident__profile').order_by('-submitted_at')]}


@endpoint(['POST'])
@transaction.atomic
def rate_entry(request, pk, entry_id):
    require_resident(request)
    event = get_object_or_404(CESDEvent.objects.select_for_update(), pk=pk, status='Published')
    entry = get_object_or_404(event.entries.select_related('completion__project', 'resident__profile'), pk=entry_id, status='Eligible')
    now = timezone.now()
    if event.results_published_at or not event.voting_open or not event.voting_open <= now <= event.voting_close:
        raise Problem('Voting is closed.', 409)
    if request.actor.pk == entry.resident_id:
        raise Problem('You cannot rate your own entry.', 403)
    score = body(request).get('score')
    if type(score) is not int or not 1 <= score <= 5:
        raise Problem('Choose a whole score from 1 to 5.')
    EventRating.objects.update_or_create(entry=entry, resident=request.actor, defaults={'score': score})
    return {'entry': entry_json(entry, public=True)}


@require_http_methods(['GET'])
def entry_photo(request, pk, entry_id, kind, photo_id):
    from core.auth import user_from_request
    from .models import StaffAccess
    actor = request.user if request.user.is_authenticated else user_from_request(request)
    staff = actor and actor.is_active and StaffAccess.objects.filter(user=actor).exists()
    entry = get_object_or_404(EventEntry.objects.select_related('event', 'completion'), pk=entry_id, event_id=pk)
    owner = actor and actor.is_active and actor.pk == entry.resident_id
    resident = actor and actor.is_active and Profile.objects.filter(user=actor, role='regular', user__cesd_access__isnull=True).exists()
    if not staff and not (resident and entry.event.status == 'Published' and (entry.status == 'Eligible' or owner)):
        raise Http404()
    photo = entry.completion if kind == 'finished' and entry.completion_id == photo_id else entry.progress_photos.filter(pk=photo_id).first() if kind == 'step' else None
    if not photo or not photo.image:
        raise Http404()
    try:
        response = FileResponse(photo.image.open('rb'), content_type=mimetypes.guess_type(photo.image.name)[0] or 'application/octet-stream')
    except (OSError, ValueError):
        raise Http404()
    response['Cache-Control'] = 'private, no-store'
    return response
