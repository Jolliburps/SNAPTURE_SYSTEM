"""Resident sharing for completed projects."""
from django.db import transaction
from django.http import FileResponse
from django.db.models import Avg, Count

from .models import CommunityPost, CommunityRating, CompletedProject
from .views import Problem, body, endpoint

PAGE_SIZE = 20


def posts():
    return CommunityPost.objects.select_related('completion__project').prefetch_related('shared_photos')


def post_row(post, actor):
    completion = post.completion
    photos = {}
    for photo in post.shared_photos.all():
        photos.setdefault(photo.step_index, []).append(
            f'/api/upcycling/community-feed/{post.pk}/photos/step/{photo.pk}/'
        )
    ratings = post.ratings.aggregate(average=Avg('score'), count=Count('pk'))
    return {
        'average_rating': ratings['average'], 'rating_count': ratings['count'],
        'my_rating': post.ratings.filter(resident=actor).values_list('score', flat=True).first(),
        'id': post.pk, 'title': completion.name, 'description': completion.description,
        'creator_name': post.creator_name, 'mine': completion.user_id == actor.pk,
        'materials': completion.materials, 'published_at': post.published_at.isoformat(),
        'image_url': f'/api/upcycling/community-feed/{post.pk}/photos/finished/{completion.pk}/',
        'steps': [{'instruction': step, 'photos': photos.get(index, [])}
                  for index, step in enumerate(completion.project.steps)],
    }


@endpoint(['POST'])
def rate_post(request, post_id):
    post = posts().filter(pk=post_id).first()
    if not post:
        raise Problem('This post is unavailable.', 404)
    if getattr(getattr(request.actor, 'profile', None), 'role', None) != 'regular' or hasattr(request.actor, 'cesd_access'):
        raise Problem('Only residents can rate community projects.', 403)
    if post.completion.user_id == request.actor.pk:
        raise Problem('Rate a project shared by another resident.', 403)
    score = body(request).get('score')
    if type(score) is not int or not 1 <= score <= 5:
        raise Problem('Choose a whole-number rating from 1 to 5.')
    CommunityRating.objects.update_or_create(post=post, resident=request.actor, defaults={'score': score})
    return {'post': post_row(post, request.actor)}


@endpoint(['GET'])
def feed(request):
    rows = posts().order_by('-pk')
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
    post = posts().filter(pk=post_id).first()
    if not post:
        raise Problem('This post is unavailable.', 404)
    return {'post': post_row(post, request.actor)}


@endpoint(['GET', 'POST'])
@transaction.atomic
def submission(request, completion_id):
    # Lock the shared parent before looking for a post or validating photo choices.
    completion = CompletedProject.objects.select_for_update().select_related('project').filter(
        pk=completion_id, user=request.actor
    ).first()
    if not completion:
        raise Problem('Completed project not found.', 404)
    existing = posts().filter(completion=completion).first()
    if existing:
        return {'post': post_row(existing, request.actor)}

    name = getattr(getattr(request.actor, 'profile', None), 'display_name', '').strip()
    name = name if name and name.casefold() != request.actor.email.casefold() else 'SNAPTURE resident'
    available = completion.project.step_photos.exclude(image='').order_by('step_index', '-pk')
    if request.method == 'GET':
        return {'post': None, 'preview': {
            'title': completion.name, 'description': completion.description,
            'creator_name': name, 'materials': completion.materials, 'steps': completion.project.steps,
            'image_url': f'/api/upcycling/media/completion/{completion.pk}/',
            'photos': [{'id': photo.pk, 'step_index': photo.step_index,
                        'image_url': f'/api/upcycling/media/step/{photo.pk}/'} for photo in available],
        }}

    if not completion.image:
        raise Problem('A finished-product photo is required.', 409)
    ids = body(request).get('step_photo_ids', [])
    if not isinstance(ids, list) or len(ids) > 100 or any(type(pk) is not int or pk < 1 for pk in ids):
        raise Problem('Choose valid progress photos from this project.')
    selected = list(available.filter(pk__in=ids))
    if len(selected) != len(set(ids)):
        raise Problem('Choose progress photos from this project.')
    post, created = CommunityPost.objects.get_or_create(completion=completion, defaults={'creator_name': name})
    if created:
        post.shared_photos.set(selected)
    return {'post': post_row(post, request.actor)}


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
