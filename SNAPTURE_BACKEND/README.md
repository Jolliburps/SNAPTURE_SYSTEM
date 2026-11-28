# SNAPTURE Django backend

This service now serves both Android and the CESD web admin on port **8000**, with shared database/media storage. The CESD app is in `cesd/`. Run `manage.py migrate` after pulling this integration. Existing isolated admin installations should preview `manage.py import_legacy_cesd` and use `--apply` to back up and import staff/content before creating another owner. See [shared admin setup](../SNAPTURE_ADMIN/README.md#shared-backend-integration).

Run one API process. Vite proxies `/api` to this backend. Published policies/materials, announcements, and schedules feed the mobile app; staff dashboards/reports include current saved mobile aggregates. Do not serve the entire media directory through a raw web-server alias: draft CESD attachments and scan photos require their guarded handlers.

This is the local Python backend for the standalone SNAPTURE Android client.
It uses Django 5.2, the built-in SQLite database for local development, and
the existing TensorFlow model in `../SNAPTURE_ML`.

## Start locally

Load the backend settings as shown in [the runbook](../RUNBOOK.md#3-start-the-shared-backend-terminal-1). From the repository root, run:

```powershell
Set-Location .\SNAPTURE_BACKEND
& "..\SNAPTURE_ML\.venv\Scripts\python.exe" manage.py migrate
& "..\SNAPTURE_ML\.venv\Scripts\python.exe" manage.py runserver 0.0.0.0:8000
```

Create an administrator for the Django admin site:

```powershell
& "..\SNAPTURE_ML\.venv\Scripts\python.exe" manage.py createsuperuser
```

Open `http://127.0.0.1:8000/admin/` on the computer. A phone on the same
Wi-Fi uses the computer's LAN IPv4 address instead of `127.0.0.1`.

## Live activity in the terminal

The backend terminal prints one `snapture.activity` line for each phone API
action, such as sign-in, browsing materials, scanning an object, saving a
recommendation, or updating a project step. For example:

```text
INFO snapture.activity: user_id=3 action=object_scanned outcome=success status=201 duration_ms=812
```

It records an internal user ID, action, outcome, HTTP status, and elapsed time.
It does not print passwords, tokens, image data, request bodies, or query
strings. Health checks and CORS preflight requests are omitted. In a debug
Android build connected to Metro, its terminal also prints `screen:view` when
the user changes screens.

## Switch to MySQL

SQLite is still the default until a MySQL server is installed and configured.
After creating a MySQL database and user, run the migration helper from this
folder:

```powershell
.\scripts\migrate_sqlite_to_mysql.ps1 -MysqlDatabase snapture -MysqlUser snapture
```

The helper exports the current SQLite records, runs Django migrations on
MySQL, and imports the records. It does not delete `db.sqlite3`. To use
MySQL after the migration, set `SNAPTURE_DB_ENGINE=mysql` and the `MYSQL_*`
variables from `.env.example` before starting Django.

## API modules

```text
GET  /api/health/
GET  /api/materials/
POST /api/auth/register/
POST /api/auth/login/
POST /api/auth/password-reset/request/
POST /api/auth/password-reset/confirm/
POST /api/auth/logout/
GET  /api/auth/me/
PATCH /api/auth/me/                 optional display name and barangay
POST /api/auth/me/photo/           authenticated multipart image, max 5 MB
GET  /api/projects/                started projects for current user
POST /api/projects/                start selected scan recommendation
PATCH /api/projects/<id>/steps/<index>/  mark text step complete/incomplete
POST /api/upcycling/projects/<id>/steps/<index>/progress-photo/  save an optional private image
GET  /api/upcycling/projects/<id>/community/  preview a completed project for sharing
POST /api/upcycling/projects/<id>/community/  publish with a finished photo or reuse a saved cover
GET  /api/auth/admin/overview/    administrator only
GET  /api/predictions/
GET  /api/predictions/saved/       all selected recommendations for current user
POST /api/predictions/create/      multipart image; optional context fields
GET  /api/predictions/<id>/
PATCH /api/predictions/<id>/       optional context and recommendation refresh
POST /api/predictions/<id>/recommendation/
GET  /api/predictions/questions/<label>/
GET  /api/datasets/counts/         administrator only
POST /api/datasets/upload/         administrator only
```

## Resident project completion and sharing

Residents follow the written guide and mark each step done. The project appears in Completed Projects when all steps are checked, with or without progress photos. Existing verified step progress is carried into the checklist. The scan and suitability checks still determine which projects a resident may start.

Android sends `checklist: true` when patching a step. This allows a project created under the earlier photo workflow to use the written checklist while preserving its saved photos and evidence records.

Residents can optionally save progress photos privately. To share a completed project, they review the written steps, select one finished-project photo if a saved cover is unavailable, and choose which progress photos to include. Sharing records the resident's completion and is separate from CESD evaluation and event recognition.

Dataset uploads are accepted only for the seven approved labels and are kept
pending until an administrator reviews them. Invalid, unreadable, tiny, or
oversized images are rejected. After review, export verified images into the
training folders:

```powershell
& "..\SNAPTURE_ML\.venv\Scripts\python.exe" manage.py export_verified_dataset
```

The mobile client receives a bearer token after registration or login. The
server stores only a SHA-256 hash of each token. The in-app administrator
dashboard uses the same token and the protected overview endpoint. Django
Admin remains available for detailed user, prediction, and dataset management.

For local development (`DEBUG=True`), the password-reset request returns a
single-use reset token so the mobile app can complete the flow without an
email provider. In a production deployment, configure email delivery and do
not expose reset tokens in API responses.

## Current limitation

The active model selection in `SNAPTURE_ML/models/active_model.json` now loads
the experimental seven-category checkpoint for local camera testing. It uses
a 0.80 confidence rejection threshold; confidence is not measured accuracy.
The checkpoint was trained on the earlier category corpus and has not been
retrained after subsequent dataset cleanup. Uncertain results are rejected,
and PET/PETE and HDPE require a readable resin-code confirmation. The legacy
six-class baseline remains on disk and can be selected explicitly with
`SNAPTURE_MODEL_DIR` pointing to `SNAPTURE_ML/models`. Model/label/config file
environment overrides also take priority over the active selection manifest.
Finish label review and source-grouped evaluation before deployment or claims
of per-category accuracy. Safety and reuse guidance is educational
decision support; it is not a chemical, microbial, structural, or food-contact
safety certification.

Project records snapshot the selected recommendation's existing text steps
when the user starts it. A saved scan alone is not an active project. Completion
and percentage are derived from stored completed steps. There is no admin
announcement API or finalized ML recommendation model yet.
The prediction list includes a total_count alongside its latest 50 entries,
so profile statistics show the actual scan count.
