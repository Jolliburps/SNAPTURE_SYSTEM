from pathlib import Path
from PIL import Image, UnidentifiedImageError
from django import forms
from .models import Announcement, CESDEvent, CESDRecognition, Material, Policy, Schedule

# Copied verbatim from the mobile app's supplied 47-name barangay list.
BARANGAYS = ['Aniban 1', 'Aniban 2', 'Bayanan', 'Dulong Bayan', 'Habay 1', 'Habay 2',
    'Kaingin Digman', 'Ligas 1', 'Ligas 2', 'Mabolo', 'Maliksi 1', 'Maliksi 2',
    'Mambog 1', 'Mambog 2', 'Mambog 3', 'Mambog 4', 'Niog', 'Poblacion', 'Real',
    'Salinas 1', 'Salinas 2', 'Sinbanali', 'Talaba 1', 'Molino 1', 'Molino 2',
    'Molino 3', 'Molino 4', 'Molino 5', 'Molino 6', 'Molino 7', 'P.F. Espiritu 1',
    'P.F. Espiritu 2', 'P.F. Espiritu 3', 'P.F. Espiritu 4', 'P.F. Espiritu 5',
    'P.F. Espiritu 6', 'Queens Row Central', 'Queens Row East', 'Queens Row West',
    'San Nicolas 1', 'San Nicolas 2', 'San Nicolas 3', 'Talaba 2', 'Talaba 3',
    'Zapote 1', 'Zapote 2', 'Zapote 3']


def upload_kind(file):
    ext = Path(file.name).suffix.lower()
    return {'.pdf': 'PDF Guide', '.docx': 'DOCX', '.jpg': 'Infographic', '.jpeg': 'Infographic', '.png': 'Infographic'}.get(ext)


def validate_upload(file, kind=None):
    import zipfile
    from xml.etree import ElementTree
    detected = upload_kind(file)
    if not detected or kind == 'Video' or kind and kind != detected:
        raise forms.ValidationError('Choose a PDF, DOCX, JPG/JPEG, or PNG file. New video uploads are not supported.')
    limit_mb = 10 if detected == 'Infographic' else 20
    if not file.size or file.size > limit_mb * 1024 * 1024:
        raise forms.ValidationError(f'File must be nonempty and no larger than {limit_mb} MB.')
    header = file.read(32)
    file.seek(0)
    valid = False
    try:
        if detected == 'PDF Guide':
            valid = header.startswith(b'%PDF-')
        elif detected == 'DOCX':
            with zipfile.ZipFile(file) as document:
                entries = document.infolist()
                names = {entry.filename for entry in entries}
                # Never extract an uploaded archive. Bound its uncompressed size and XML reads.
                safe = (len(entries) <= 2000 and sum(entry.file_size for entry in entries) <= 100 * 1024 * 1024
                        and not any(name.lower().endswith('vbaproject.bin') for name in names))
                required = {'[Content_Types].xml', 'word/document.xml', '_rels/.rels'}
                if safe and required <= names and all(document.getinfo(name).file_size <= 8 * 1024 * 1024 for name in required):
                    raw = [document.read(name) for name in required]
                    if all(b'<!DOCTYPE' not in value.upper() and b'<!ENTITY' not in value.upper() for value in raw):
                        for value in raw:
                            ElementTree.fromstring(value)
                        types = document.read('[Content_Types].xml')
                        main = ElementTree.fromstring(document.read('word/document.xml'))
                        valid = (b'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml' in types
                                 and main.tag == '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}document')
        else:
            image = Image.open(file)
            image.verify()
            expected = 'PNG' if Path(file.name).suffix.lower() == '.png' else 'JPEG'
            valid = image.format == expected
    except (OSError, ValueError, UnidentifiedImageError, Image.DecompressionBombError, zipfile.BadZipFile, RuntimeError, ElementTree.ParseError, KeyError):
        valid = False
    finally:
        file.seek(0)
    if not valid:
        raise forms.ValidationError('File content does not match an allowed PDF, DOCX, JPG/JPEG, or PNG format.')
    return file


class PolicyForm(forms.ModelForm):
    def clean(self):
        data = super().clean()
        if not self.instance.pk and not data.get('attachment') and not data.get('content'):
            self.add_error('attachment', 'Upload a resource file or provide policy content.')
        return data

    class Meta:
        model = Policy
        fields = ['title', 'category', 'effective_date', 'description', 'content', 'status', 'attachment']

    def clean_attachment(self):
        file = self.cleaned_data.get('attachment')
        return validate_upload(file) if file and 'attachment' in self.files else file


class PhotoRecordForm(forms.ModelForm):
    def clean_attachment(self):
        file = self.cleaned_data.get('attachment')
        if file and 'attachment' in self.files:
            if upload_kind(file) != 'Infographic':
                raise forms.ValidationError('Choose a JPG or PNG photo.')
            return validate_upload(file)
        return file


class AnnouncementForm(PhotoRecordForm):
    class Meta:
        model = Announcement
        fields = ['title', 'category', 'description', 'status', 'attachment']


class CESDEventForm(PhotoRecordForm):
    class Meta:
        model = CESDEvent
        fields = ['title', 'event_date', 'event_time', 'location', 'description', 'participation_instructions', 'status', 'attachment']


class RecognitionForm(PhotoRecordForm):
    # The legacy editor associates recognition with an event. Standalone
    # community recognition is approved through the scored assessment workflow.
    event = forms.ModelChoiceField(queryset=CESDEvent.objects.all(), required=True)
    creator = forms.CharField(max_length=160, required=False)
    title = forms.CharField(max_length=160, required=False)
    shared_project = forms.IntegerField(required=False, min_value=1)

    class Meta:
        model = CESDRecognition
        fields = ['event', 'creator', 'title', 'description', 'recognition_date', 'status', 'attachment']

    def clean(self):
        from upcycling.models import CommunityPost

        data = super().clean()
        post_id = data.get('shared_project')
        post = CommunityPost.objects.select_related('completion__project').filter(pk=post_id).first() if post_id else None
        if post_id and not post:
            self.add_error('shared_project', 'Choose a project currently shared to Community.')
        self.shared_post = post
        if post:
            data['creator'] = data.get('creator') or post.creator_name
            data['title'] = data.get('title') or post.completion.name
        for field in ('creator', 'title'):
            if not data.get(field):
                self.add_error(field, 'Enter a value or select a shared resident project.')
        if data.get('status') == 'Published':
            if data.get('event') and data['event'].status != 'Published':
                self.add_error('event', 'Publish this CESD event before publishing its recognition.')
            if not data.get('attachment') and not (post and post.completion.image):
                self.add_error('attachment', 'Choose a finished product photo before publishing.')
        return data


class MaterialForm(forms.ModelForm):
    material_type = forms.ChoiceField(choices=Material._meta.get_field('material_type').choices, required=False)

    class Meta:
        model = Material
        fields = ['title', 'category', 'description', 'material_type', 'status', 'attachment']

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # Legacy video can be retained on its own record, never selected for a new upload.
        self.fields['material_type'].choices = [(key, label) for key, label in self.fields['material_type'].choices
            if key != 'Video' or self.instance.pk and self.instance.material_type == 'Video']

    def clean(self):
        data = super().clean()
        file, kind = data.get('attachment'), data.get('material_type')
        if 'attachment' in self.files and file:
            detected = upload_kind(file)
            validate_upload(file, kind if kind and kind != 'Video' else None)
            data['material_type'] = detected
        elif self.instance.pk:
            original = Material.objects.get(pk=self.instance.pk)
            if kind and original.material_type != kind:
                self.add_error('attachment', 'Upload a replacement file when changing the material type.')
            data['material_type'] = original.material_type
        elif kind == 'Video':
            self.add_error('material_type', 'New video resources are not supported.')
        return data


class ScheduleForm(forms.ModelForm):
    barangay = forms.ChoiceField(choices=[(x, x) for x in BARANGAYS])

    class Meta:
        model = Schedule
        fields = ['barangay', 'collection_date', 'start_time', 'end_time', 'notes', 'status']

    def clean(self):
        data = super().clean()
        if data.get('start_time') and data.get('end_time') and data['start_time'] >= data['end_time']:
            self.add_error('end_time', 'End time must be later than start time on the same date.')
        return data
