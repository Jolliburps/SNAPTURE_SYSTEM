import uuid
from pathlib import Path
from django.conf import settings
from django.db import models
from django.utils import timezone


def upload_path(instance, filename):
    return f'cesd/{uuid.uuid4().hex}{Path(filename).suffix.lower()}'


class StaffAccess(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='cesd_access')
    access = models.CharField(max_length=10, choices=[('owner', 'Account Owner'), ('staff', 'Staff')], default='staff')
    department = models.CharField(max_length=120, default='CESD Bacoor')

    class Meta:
        constraints = [models.UniqueConstraint(fields=['access'], condition=models.Q(access='owner'), name='one_cesd_owner')]


class TrackedRecord(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)

    class Meta:
        abstract = True


class PublishedRecord(TrackedRecord):
    # Unknown historical publication dates deliberately remain NULL.
    published_at = models.DateTimeField(null=True, blank=True, editable=False, db_index=True)

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        previous_status = type(self).objects.filter(pk=self.pk).values_list('status', flat=True).first() if self.pk else None
        if self.status == 'Published' and previous_status != 'Published':
            self.published_at = timezone.now()
            if kwargs.get('update_fields') is not None:
                kwargs['update_fields'] = {*kwargs['update_fields'], 'published_at'}
        super().save(*args, **kwargs)


class Policy(PublishedRecord):
    title = models.CharField(max_length=160)
    category = models.CharField(max_length=120)
    effective_date = models.DateField(null=True, blank=True)
    description = models.TextField(blank=True)
    content = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=[('Draft', 'Draft'), ('Published', 'Published')], default='Draft')
    attachment = models.FileField(upload_to=upload_path, blank=True)


class Material(PublishedRecord):
    title = models.CharField(max_length=160)
    category = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    material_type = models.CharField(max_length=20, choices=[('PDF Guide', 'PDF Guide'), ('DOCX', 'DOCX'), ('Infographic', 'Infographic'), ('Video', 'Video (legacy)')])
    status = models.CharField(max_length=20, choices=[('Draft', 'Draft'), ('Published', 'Published')], default='Draft')
    attachment = models.FileField(upload_to=upload_path)


class Schedule(TrackedRecord):
    # Kept for historical records and older API clients. New schedules are general.
    waste_type = models.CharField(max_length=20, default='General Collection', choices=[(x, x) for x in ['General Collection', 'Recyclable', 'Biodegradable', 'Residual']])
    barangay = models.CharField(max_length=120)
    collection_date = models.DateField()
    start_time = models.TimeField()
    end_time = models.TimeField()
    notes = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=[(x, x) for x in ['Scheduled', 'Completed', 'Cancelled']], default='Scheduled')


class Announcement(PublishedRecord):
    title = models.CharField(max_length=160)
    category = models.CharField(max_length=120, default='Announcement')
    description = models.TextField()
    status = models.CharField(max_length=20, choices=[('Draft', 'Draft'), ('Published', 'Published')], default='Draft')
    attachment = models.FileField(upload_to=upload_path, blank=True)


class CESDEvent(PublishedRecord):
    title = models.CharField(max_length=160)
    event_date = models.DateField(db_index=True)
    event_time = models.TimeField(null=True, blank=True)
    location = models.CharField(max_length=200)
    description = models.TextField()
    participation_instructions = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=[('Draft', 'Draft'), ('Published', 'Published')], default='Draft')
    attachment = models.FileField(upload_to=upload_path, blank=True)
    audience = models.JSONField(default=list, blank=True)
    entries_open = models.DateTimeField(null=True, blank=True)
    entry_deadline = models.DateTimeField(null=True, blank=True)
    voting_open = models.DateTimeField(null=True, blank=True)
    voting_close = models.DateTimeField(null=True, blank=True)
    entry_requirements = models.TextField(blank=True)
    require_progress = models.BooleanField(default=False)
    rating_rules = models.JSONField(default=dict, blank=True)
    claiming_instructions = models.TextField(blank=True)
    results_published_at = models.DateTimeField(null=True, blank=True)
    request_key = models.CharField(max_length=64, null=True, blank=True, unique=True)

    def __str__(self):
        return self.title


class CESDRecognition(PublishedRecord):
    event = models.ForeignKey(CESDEvent, on_delete=models.PROTECT, related_name='recognitions', null=True, blank=True)
    completion = models.ForeignKey('upcycling.CompletedProject', on_delete=models.SET_NULL, null=True, blank=True,
                                   related_name='cesd_recognitions')
    creator = models.CharField(max_length=160)
    title = models.CharField(max_length=160)
    description = models.TextField()
    recognition_date = models.DateField()
    instructions = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=20, choices=[('Draft', 'Draft'), ('Published', 'Published')], default='Draft')
    attachment = models.FileField(upload_to=upload_path, blank=True)
    reward = models.CharField(max_length=250, blank=True)


class CommunityAssessment(TrackedRecord):
    completion = models.OneToOneField('upcycling.CompletedProject', on_delete=models.PROTECT, related_name='cesd_assessment')
    rubric = models.JSONField(default=list)
    scores = models.JSONField(default=list, blank=True)
    reason = models.TextField(blank=True)
    reward = models.CharField(max_length=250, blank=True)
    evidence_reviewed = models.BooleanField(default=False)
    approved_at = models.DateTimeField(null=True, blank=True)
    recognition = models.OneToOneField(CESDRecognition, null=True, blank=True, on_delete=models.PROTECT)


class EventEntry(models.Model):
    event = models.ForeignKey(CESDEvent, on_delete=models.PROTECT, related_name='entries')
    completion = models.ForeignKey('upcycling.CompletedProject', on_delete=models.PROTECT, related_name='event_entries')
    resident = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    status = models.CharField(max_length=24, default='Pending review', choices=[(s, s) for s in ['Pending review', 'Eligible', 'Correction requested']])
    review_note = models.TextField(blank=True)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name='reviewed_event_entries')
    submitted_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    # Entry evidence is explicitly submitted, independent of Community sharing.
    progress_photos = models.ManyToManyField('upcycling.StepPhoto', blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['event', 'completion'], name='one_completion_per_cesd_event')]


class EventRating(models.Model):
    entry = models.ForeignKey(EventEntry, on_delete=models.CASCADE, related_name='ratings')
    resident = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    score = models.PositiveSmallIntegerField()
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['entry', 'resident'], name='one_resident_rating_per_event_entry'),
            models.CheckConstraint(condition=models.Q(score__gte=1, score__lte=5), name='event_rating_one_to_five'),
        ]


class EventAward(TrackedRecord):
    event = models.ForeignKey(CESDEvent, on_delete=models.PROTECT, related_name='awards')
    name = models.CharField(max_length=160)
    method = models.CharField(max_length=16, choices=[('judged', 'CESD judging'), ('ratings', 'Resident ratings')])
    reward = models.CharField(max_length=250, blank=True)
    rubric = models.JSONField(default=list, blank=True)
    recognition = models.OneToOneField(CESDRecognition, on_delete=models.PROTECT, null=True, blank=True)


class AwardAssessment(TrackedRecord):
    award = models.OneToOneField(EventAward, on_delete=models.PROTECT, related_name='assessment')
    rubric = models.JSONField(default=list)
    # Scores keyed by entry ID, using the immutable assessment rubric's row order.
    scores = models.JSONField(default=dict, blank=True)
    decision_note = models.TextField(blank=True)
    winner = models.ForeignKey(EventEntry, on_delete=models.PROTECT, null=True, blank=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)


class LegacyImport(models.Model):
    """Idempotence ledger for importing the former isolated CESD database."""
    source = models.CharField(max_length=64)
    model = models.CharField(max_length=100)
    source_id = models.PositiveBigIntegerField()
    target_id = models.PositiveBigIntegerField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=['source', 'model', 'source_id'], name='unique_cesd_import')]


class Activity(models.Model):
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    action = models.CharField(max_length=80)
    record_type = models.CharField(max_length=40)
    record_id = models.CharField(max_length=40)
    record_label = models.CharField(max_length=180)
    timestamp = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-timestamp', '-pk']
