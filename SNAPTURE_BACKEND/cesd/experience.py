"""Staff views over saved resources, explicit completions and resident-shared evidence."""
import csv
from collections import Counter
from datetime import date, timedelta

from django.core.exceptions import ValidationError
from django.core.paginator import Paginator
from django.db.models import Avg, Count, Q
from django.http import FileResponse, Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_GET

from accounts.models import Profile
from predictions.models import UserProject
from upcycling.models import CommunityPost, CompletedProject
from .models import Activity, Material, Policy
from .views import csv_safe, errors, record_json, staff_required


def page_json(rows, request, size=10):
    page = Paginator(rows, size).get_page(request.GET.get('page', 1))
    return dict(results=list(page), count=page.paginator.count, pages=page.paginator.num_pages, page=page.number)


def resource_rows():
    rows = []
    for kind, model in [('policies', Policy), ('materials', Material)]:
        for row in model.objects.select_related('updated_by__profile'):
            group = 'materials' if kind == 'materials' else 'policies'
            rows.append(dict(record_json(row), type=kind, group=group))
    return sorted(rows, key=lambda r: (r['updated_at'], r['id']), reverse=True)


@staff_required()
@require_GET
def resources(request):
    rows = resource_rows()
    counts = Counter(row['group'] for row in rows)
    counts['all'] = len(rows)
    search = request.GET.get('search', '').strip().casefold()
    rows = [row for row in rows if (not search or search in (row['title'] + ' ' + row['description']).casefold())
            and (not request.GET.get('group') or row['group'] == request.GET['group'] or request.GET['group'] == 'guidelines' and row['group'] == 'policies')
            and (not request.GET.get('status') or row['status'] == request.GET['status'])
            and (not request.GET.get('format') or row['format'] == request.GET['format'])]
    return JsonResponse(dict(page_json(rows, request), counts=counts))


def primary_material(project):
    reference = project.reference if isinstance(project.reference, dict) else {}
    # These are recorded primary classifications, never inferred from the materials list.
    value = reference.get('material_label') or (project.source_prediction.decision if project.source_prediction else '') or project.material
    return str(value).strip() or 'Unspecified'


def completed_rows(start=None, end=None, user_ids=None):
    from types import SimpleNamespace
    rows = CompletedProject.objects.filter(user__profile__role='regular', user__cesd_access__isnull=True).select_related('project__source_prediction', 'user__profile', 'community_post')
    legacy = UserProject.objects.filter(user__profile__role='regular', user__cesd_access__isnull=True, completion_record__isnull=True, completed_at__isnull=False).select_related('user__profile', 'source_prediction')
    if start:
        rows = rows.filter(completed_at__date__gte=start)
        legacy = legacy.filter(completed_at__date__gte=start)
    if end:
        rows = rows.filter(completed_at__date__lte=end)
        legacy = legacy.filter(completed_at__date__lte=end)
    if user_ids is not None:
        rows = rows.filter(user_id__in=user_ids)
        legacy = legacy.filter(user_id__in=user_ids)
    result = list(rows)
    result.extend(SimpleNamespace(pk=f'project-{p.pk}', name=p.title, project=p, user=p.user, user_id=p.user_id, completed_at=p.completed_at) for p in legacy)
    return sorted(result, key=lambda row: row.completed_at, reverse=True)


def trends(rows, start, end):
    daily = Counter(timezone.localdate(row.completed_at).isoformat() for row in rows)
    # Future days have no observations and must not appear as recorded zeros.
    finish = min(end, timezone.localdate())
    points = []
    cursor = start
    while cursor <= finish:
        points.append({'date': cursor.isoformat(), 'count': daily[cursor.isoformat()]})
        cursor += timedelta(days=1)
    materials = Counter(primary_material(row.project) for row in rows)
    return dict(daily=points, materials=[{'name': key, 'count': value} for key, value in sorted(materials.items(), key=lambda pair: (-pair[1], pair[0]))])


def posts():
    return CommunityPost.objects.select_related('completion__project__source_prediction', 'completion__user__profile').annotate(
        average_rating=Avg('ratings__score'), rating_count=Count('ratings')).prefetch_related('shared_photos', 'ratings__resident__profile')


def post_json(post, detail=False):
    c = post.completion
    p = c.project
    profile = getattr(c.user, 'profile', None)
    result = dict(id=post.pk, title=c.name, resident=post.creator_name, barangay=profile.barangay if profile else '',
                  material=primary_material(p), guide=p.title, guide_id=p.recommendation_id,
                  image_url=f'/api/cesd/community/{post.pk}/photos/finished/{c.pk}/',
                  completed_at=c.completed_at.isoformat(), published_at=post.published_at.isoformat(),
                  average_rating=round(post.average_rating, 2) if post.average_rating is not None else None, rating_count=post.rating_count)
    # An event award does not change the shared project's community recognition.
    community_recognitions = c.cesd_recognitions.filter(eventaward__isnull=True)
    recognized = community_recognitions.filter(status='Published').exists()
    assessment = getattr(c, 'cesd_assessment', None)
    result['recognition_status'] = 'Recognized' if recognized else 'In progress' if assessment else 'To review'
    if detail:
        from .community_workflows import assessment_json, recognition_json
        photos = sorted(post.shared_photos.all(), key=lambda photo: (photo.step_index, photo.created_at, photo.pk))
        comments = post.comments.select_related('author__profile').order_by('-pk')[:50]
        result.update(description=c.description, materials=c.materials, verification_status=c.verification_status,
                      assessment=assessment_json(assessment),
                      recognitions=[recognition_json(r) for r in community_recognitions.select_related('event').order_by('-pk')],
                      guide_instructions=p.steps,
                      saved_steps=[dict(index=i, text=step) for i, step in enumerate(p.steps) if i in p.completed_steps],
                      progress=[dict(id=photo.pk, step_index=photo.step_index, submitted_at=photo.created_at.isoformat(),
                                     image_url=f'/api/cesd/community/{post.pk}/photos/step/{photo.pk}/') for photo in photos],
                      ratings=[dict(resident=getattr(getattr(r.resident, 'profile', None), 'display_name', '') or 'SNAPTURE resident',
                                    score=r.score, updated_at=r.updated_at.isoformat()) for r in post.ratings.all()],
                      comments=[dict(resident=getattr(getattr(c.author, 'profile', None), 'display_name', '') or 'SNAPTURE resident',
                                     message=c.message, created_at=c.created_at.isoformat()) for c in comments])
    return result


@staff_required()
@require_GET
def community(request, pk=None):
    rows = posts()
    if pk:
        return JsonResponse({'project': post_json(get_object_or_404(rows, pk=pk), True)})
    materials = sorted({primary_material(post.completion.project) for post in rows})
    barangays = sorted({post.completion.user.profile.barangay for post in rows if hasattr(post.completion.user, 'profile') and post.completion.user.profile.barangay})
    search = request.GET.get('search', '').casefold().strip()
    results = [post_json(post) for post in rows.order_by('-published_at', '-pk')]
    results = [row for row in results if (not search or search in (row['title'] + ' ' + row['resident']).casefold())
               and (not request.GET.get('material') or row['material'] == request.GET['material'])
               and (not request.GET.get('recognition') or row['recognition_status'] == request.GET['recognition'])
               and (not request.GET.get('barangay') or row['barangay'] == request.GET['barangay'])]
    if request.GET.get('sort') == 'rating':
        results.sort(key=lambda row: (row['average_rating'] or 0, row['rating_count']), reverse=True)
    elif request.GET.get('sort') == 'oldest':
        results.reverse()
    return JsonResponse(dict(page_json(results, request, 6), materials=materials, barangays=barangays))


@staff_required()
@require_GET
def community_photo(request, pk, kind, photo_id):
    post = get_object_or_404(CommunityPost.objects.select_related('completion'), pk=pk)
    photo = post.completion if kind == 'finished' and post.completion_id == photo_id else post.shared_photos.filter(pk=photo_id, project_id=post.completion.project_id).first() if kind == 'step' else None
    if not photo or not photo.image:
        raise Http404()
    try:
        response = FileResponse(photo.image.open('rb'), content_type='image/jpeg')
    except FileNotFoundError:
        raise Http404()
    response['Cache-Control'] = 'private, no-store'
    return response


def period(request):
    try:
        start, end = date.fromisoformat(request.GET.get('start', '')), date.fromisoformat(request.GET.get('end', ''))
    except ValueError:
        raise ValidationError('Select a valid start and end date.')
    if start > end:
        raise ValidationError('From date must be on or before To date.')
    if (end - start).days > 3660:
        raise ValidationError('Select a reporting period of ten years or less.')
    return start, end


def completion_json(row):
    post = getattr(row, 'community_post', None)
    return dict(id=row.pk, title=row.name, guide=row.project.title, material=primary_material(row.project),
                completed_at=row.completed_at.isoformat(), community_id=post.pk if post else None)


def export(request, rows, fields, label):
    response = HttpResponse(content_type='text/csv; charset=utf-8')
    response['Content-Disposition'] = f'attachment; filename="snapture-{label}.csv"'
    response.write('\ufeff')
    writer = csv.writer(response)
    writer.writerow(fields)
    writer.writerows([[csv_safe(row.get(field, '')) for field in fields] for row in rows])
    Activity.objects.create(actor=request.user, action='Exported CSV report', record_type='Report', record_id=label,
                            record_label=f"{label}: {request.GET.get('start')} to {request.GET.get('end')}")
    return response


@staff_required()
@require_GET
@errors
def project_reports(request):
    start, end = period(request)
    kind = request.GET.get('tab', 'residents')
    if kind not in {'residents', 'summary', 'resources'}:
        raise ValidationError('Choose a supported report tab.')
    if kind == 'resources':
        # Activity includes publishing and editing, with separately labelled counts.
        rows = [row for row in resource_rows() if start.isoformat() <= timezone.localdate(date_stamp(row['updated_at'])).isoformat() <= end.isoformat()
                or row.get('published_at') and start.isoformat() <= timezone.localdate(date_stamp(row['published_at'])).isoformat() <= end.isoformat()]
        published = [row for row in rows if row.get('published_at') and start.isoformat() <= timezone.localdate(date_stamp(row['published_at'])).isoformat() <= end.isoformat()]
        counts = dict(policies=sum(row['type'] == 'policies' for row in published), materials=sum(row['type'] == 'materials' for row in published), records=len(rows))
        if request.GET.get('format') == 'csv':
            return export(request, rows, ['type', 'id', 'title', 'category', 'status', 'published_at', 'updated_at', 'updated_by'], kind)
        return JsonResponse(dict(page_json(rows, request), counts=counts,
                                 categories=dict(Counter(row['category'] for row in rows)), statuses=dict(Counter(row['status'] for row in rows))))
    residents = Profile.objects.filter(role='regular', user__cesd_access__isnull=True).select_related('user').order_by('display_name', 'pk')
    if request.GET.get('barangay'):
        residents = residents.filter(barangay=request.GET['barangay'])
    if request.GET.get('search'):
        residents = residents.filter(Q(display_name__icontains=request.GET['search']) | Q(user__username__icontains=request.GET['search']))
    if request.GET.get('resident'):
        try:
            residents = residents.filter(user_id=int(request.GET['resident']))
        except ValueError:
            raise ValidationError('Choose a valid resident.')
    resident_list = list(residents)
    completions = completed_rows(start, min(end, timezone.localdate()), [p.user_id for p in resident_list])
    by_resident = {}
    for row in completions:
        by_resident.setdefault(row.user_id, []).append(row)
    results = [dict(id=p.user_id, resident=p.display_name or p.user.username, barangay=p.barangay,
                    completed=len(by_resident.get(p.user_id, [])),
                    shared=sum(hasattr(row, 'community_post') for row in by_resident.get(p.user_id, [])),
                    last_completed=by_resident[p.user_id][0].completed_at.isoformat() if by_resident.get(p.user_id) else None) for p in resident_list]
    counts = dict(completed=len(completions), residents=len(by_resident), shared=sum(row['shared'] for row in results))
    if kind == 'summary':
        guides = {}
        for p in UserProject.objects.filter(user_id__in=[p.user_id for p in resident_list], created_at__date__gte=start, created_at__date__lte=min(end, timezone.localdate())):
            key = p.recommendation_id
            guides.setdefault(key, dict(id=key, guide=p.title, started=0, completed=0))['started'] += 1
        for row in completions:
            key = row.project.recommendation_id
            guides.setdefault(key, dict(id=key, guide=row.project.title, started=0, completed=0))['completed'] += 1
        rows = sorted(guides.values(), key=lambda row: (-row['completed'], -row['started'], row['guide']))
        if request.GET.get('format') == 'csv':
            return export(request, rows, ['id', 'guide', 'started', 'completed'], kind)
        return JsonResponse(dict(page_json(rows, request), counts=counts, analytics=trends(completions, start, end)))
    if request.GET.get('format') == 'csv':
        return export(request, results, ['resident', 'barangay', 'completed', 'shared', 'last_completed'], kind)
    return JsonResponse(dict(page_json(results, request), counts=counts,
                             projects=[completion_json(row) for row in completions] if request.GET.get('resident') else [],
                             unknown_completion_dates=legacy_undated([p.user_id for p in resident_list])))


def date_stamp(value):
    from django.utils.dateparse import parse_datetime
    return parse_datetime(value)


def legacy_undated(user_ids=None):
    rows = UserProject.objects.filter(completion_record__isnull=True, completed_at__isnull=True)
    if user_ids is not None:
        rows = rows.filter(user_id__in=user_ids)
    count = 0
    for p in rows:
        if isinstance(p.reference, dict) and p.reference.get('photo_workflow'):
            continue
        steps = p.steps if isinstance(p.steps, list) else []
        done = {i for i in p.completed_steps if type(i) is int and 0 <= i < len(steps)}
        if steps and len(done) == len(steps):
            count += 1
    return count
