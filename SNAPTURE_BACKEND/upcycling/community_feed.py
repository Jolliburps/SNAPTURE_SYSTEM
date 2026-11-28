"""Resident sharing for completed projects."""
import json

from django.db import transaction
from django.db.models import Avg, Count, Max, Q
from django.http import FileResponse
from django.utils import timezone

from predictions.models import UserProject
from predictions.project_views import _checklist_steps
from .models import CommunityComment, CommunityPost, CommunityRating, CompletedProject
from .views import Problem, body, endpoint, integer, picture, save_image, text

PAGE_SIZE = 20


def resident_name(user):
    name = getattr(getattr(user, 'profile', None), 'display_name', '').strip()
    return name if name and name.casefold() != user.email.casefold() else 'SNAPTURE resident'


def with_ratings(queryset, actor):
    return queryset.annotate(
        rating_average=Avg('ratings__score'),
        rating_count=Count('ratings'),
        my_rating=Max('ratings__score', filter=Q(ratings__resident=actor)),
    )


def posts(actor):
    queryset = CommunityPost.objects.select_related('completion__project').prefetch_related('shared_photos')
    return with_ratings(queryset, actor)


def rating_row(post):
    return {'average': post.rating_average, 'count': post.rating_count, 'mine': post.my_rating}


def post_row(post, actor):
    completion = post.completion
    photos = {}
    for photo in post.shared_photos.all():
        photos.setdefault(photo.step_index, []).append(
            f'/api/upcycling/community-feed/{post.pk}/photos/step/{photo.pk}/'
        )
    return {
        'id': post.pk, 'title': completion.name, 'description': completion.description,
        'creator_name': post.creator_name, 'mine': completion.user_id == actor.pk,
        'materials': completion.materials, 'published_at': post.published_at.isoformat(),
        'rating': rating_row(post),
        'average_rating': post.rating_average, 'rating_count': post.rating_count, 'my_rating': post.my_rating,
        'image_url': f'/api/upcycling/community-feed/{post.pk}/photos/finished/{completion.pk}/',
        'steps': [{'instruction': step, 'photos': photos.get(index, [])}
                  for index, step in enumerate(completion.project.steps)],
    }


@endpoint(['GET'])
def feed(request):
    rows = posts(request.actor).order_by('-pk')
    before = request.GET.get('before')
    if before is not None:
        cursor = int(before)
        if not 0 < cursor < 2**63:
            raise Problem('Use a valid feed cursor.')
        rows = rows.filter(pk__lt=cursor)
    page = list(rows[:PAGE_SIZE + 1])
    return {'posts': [post_row(post, request.actor) for post in page[:PAGE_SIZE]],
            'next_before': page[PAGE_SIZE - 1].pk if len(page) > PAGE_SIZE else None}


@endpoint(['GET', 'DELETE'])
def post_detail(request, post_id):
    if request.method == 'DELETE':
        deleted, _ = CommunityPost.objects.filter(pk=post_id, completion__user=request.actor).delete()
        if not deleted:
            raise Problem('This post is unavailable.', 404)
        return {'deleted': True}
    post = posts(request.actor).filter(pk=post_id).first()
    if not post:
        raise Problem('This post is unavailable.', 404)
    return {'post': post_row(post, request.actor)}


@endpoint(['POST', 'PUT'])
@transaction.atomic
def rate_post(request, post_id):
    post = CommunityPost.objects.select_for_update().filter(pk=post_id).first()
    if not post:
        raise Problem('This post is unavailable.', 404)
    if getattr(getattr(request.actor, 'profile', None), 'role', None) != 'regular' or hasattr(request.actor, 'cesd_access'):
        raise Problem('Only residents can rate community projects.', 403)
    if post.completion.user_id == request.actor.pk:
        raise Problem('You can only rate projects shared by other users.', 403)

    field = 'score' if request.method == 'POST' else 'stars'
    score = integer(body(request).get(field), maximum=5)
    CommunityRating.objects.update_or_create(
        post=post, resident=request.actor, defaults={'score': score},
    )
    if request.method == 'POST':
        return {'post': post_row(posts(request.actor).get(pk=post.pk), request.actor)}
    updated = with_ratings(CommunityPost.objects, request.actor).get(pk=post.pk)
    return {'rating': rating_row(updated)}


def comment_row(comment, actor):
    return {
        'id': comment.pk,
        'author_name': resident_name(comment.author),
        'message': comment.message,
        'created_at': comment.created_at.isoformat(),
        'mine': comment.author_id == actor.pk,
    }


@transaction.atomic
def create_comment(request, post_id):
    actor = request.actor
    if getattr(getattr(actor, 'profile', None), 'role', None) != 'regular' or hasattr(actor, 'cesd_access'):
        raise Problem('Only residents can comment on community projects.', 403)
    data = body(request)
    message = text(data.get('message'), limit=500)
    request_id = text(data.get('request_id'), limit=64)
    if not message:
        raise Problem('Write a comment before posting.')
    if not request_id:
        raise Problem('A comment request ID is required.')
    post = CommunityPost.objects.select_for_update().filter(pk=post_id).first()
    if not post:
        raise Problem('This post is unavailable.', 404)
    comment, _ = CommunityComment.objects.get_or_create(
        post=post, author=actor, request_id=request_id, defaults={'message': message},
    )
    if comment.message != message:
        raise Problem('This comment request was already used.', 409)
    return {'comment': comment_row(comment, actor)}


@endpoint(['GET', 'POST'])
def post_comments(request, post_id):
    if request.method == 'POST':
        return create_comment(request, post_id)
    if not CommunityPost.objects.filter(pk=post_id).exists():
        raise Problem('This post is unavailable.', 404)
    rows = CommunityComment.objects.filter(post_id=post_id).select_related('author__profile').order_by('-pk')
    before = request.GET.get('before')
    if before is not None:
        rows = rows.filter(pk__lt=integer(int(before), maximum=2**63 - 1))
    page = list(rows[:PAGE_SIZE + 1])
    return {
        'comments': [comment_row(comment, request.actor) for comment in page[:PAGE_SIZE]],
        'next_before': page[PAGE_SIZE - 1].pk if len(page) > PAGE_SIZE else None,
    }


@endpoint(['DELETE'])
def delete_comment(request, post_id, comment_id):
    deleted, _ = CommunityComment.objects.filter(pk=comment_id, post_id=post_id, author=request.actor).delete()
    if not deleted:
        raise Problem('This comment is unavailable.', 404)
    return {'deleted': True}


@endpoint(['GET', 'POST'])
@transaction.atomic
def submission(request, completion_id):
    # Lock the shared parent before looking for a post or validating photo choices.
    completion = CompletedProject.objects.select_for_update().select_related('project').filter(
        pk=completion_id, user=request.actor
    ).first()
    if not completion:
        raise Problem('Completed project not found.', 404)
    return _submission(request, completion.project, completion)


@endpoint(['GET', 'POST'])
@transaction.atomic
def project_submission(request, project_id):
    project = UserProject.objects.select_for_update().filter(pk=project_id, user=request.actor).first()
    if not project:
        raise Problem('Project not found.', 404)
    completion = CompletedProject.objects.select_for_update().filter(project=project, user=request.actor).first()
    if not project.steps or len(_checklist_steps(project, completion)) != len(project.steps):
        raise Problem('Mark all steps done before sharing this project.', 409)
    response = _submission(request, project, completion)
    if not completion and response['post']:
        completion = CompletedProject.objects.get(project=project)
    if completion:
        response['completion_id'] = completion.pk
        response['completion_photo_url'] = f'/api/upcycling/media/completion/{completion.pk}/' if completion.image else None
    return response


def _submission(request, project, completion):
    existing = posts(request.actor).filter(completion=completion).first() if completion else None
    if existing:
        return {'post': post_row(existing, request.actor)}

    name = resident_name(request.actor)
    available = project.step_photos.exclude(image='').order_by('step_index', '-pk')
    has_cover = bool(completion and completion.image)
    if request.method == 'GET':
        return {'post': None, 'preview': {
            'title': completion.name if completion else project.title,
            'description': completion.description if completion else '',
            'creator_name': name, 'materials': completion.materials if completion else [], 'steps': project.steps,
            'image_url': f'/api/upcycling/media/completion/{completion.pk}/' if has_cover else None,
            'photos': [{'id': photo.pk, 'step_index': photo.step_index,
                        'image_url': f'/api/upcycling/media/step/{photo.pk}/'} for photo in available],
        }}

    upload = request.content_type == 'multipart/form-data'
    if not has_cover and not upload:
        raise Problem('A finished-product photo is required.', 409)
    ids = json.loads(request.POST.get('step_photo_ids', '[]')) if upload else body(request).get('step_photo_ids', [])
    if not isinstance(ids, list) or len(ids) > 100 or any(type(pk) is not int or pk < 1 for pk in ids):
        raise Problem('Choose valid progress photos from this project.')
    selected = list(available.filter(pk__in=ids))
    if len(selected) != len(set(ids)):
        raise Problem('Choose progress photos from this project.')
    image = picture(request) if not has_cover else None
    if not completion:
        completion = CompletedProject(project=project, user=request.actor, name=project.title,
                                      completed_at=project.completed_at or timezone.now(), verification_status='self_reported')
    try:
        if image is not None:
            save_image(completion.image, image)
            completion.save()
        post, created = CommunityPost.objects.get_or_create(completion=completion, defaults={'creator_name': name})
        if created:
            post.shared_photos.set(selected)
    except Exception:
        if image is not None and completion.image:
            completion.image.delete(save=False)
        raise
    return {'post': post_row(posts(request.actor).get(pk=post.pk), request.actor)}


@endpoint(['GET'])
def post_photo(request, post_id, kind, photo_id):
    post = CommunityPost.objects.select_related('completion').filter(pk=post_id).first()
    photo = None
    if post and kind == 'finished' and post.completion_id == photo_id:
        photo = post.completion
    elif post and kind == 'step':
        photo = post.shared_photos.filter(pk=photo_id, project_id=post.completion.project_id).first()
    if not photo or not photo.image:
        raise Problem('This shared photo is unavailable.', 404)
    try:
        response = FileResponse(photo.image.open('rb'), content_type='image/jpeg')
    except FileNotFoundError:
        raise Problem('This shared photo is unavailable.', 404)
    response['Cache-Control'] = 'private, no-store'
    return response
