# SNAPTURE Admin

React + TypeScript + Vite administration for CESD personnel. Policies, materials, schedules, reports, and Settings use a persistent Django API.

## Shared backend integration

The Django database panel is linked from **Settings → My Profile → Connected
system**. It uses the same session and database as this web panel, through
`/admin/`. CESD policies, educational uploads, announcements and schedules can
be edited there using the same validation/publication rules; changes appear in
the existing mobile APIs after refresh. Staff account setup and activation stay
in **Staff Access**. Private scans/projects remain permission-restricted and
read-only in Django; CESD content access does not grant resident-record access.

The connection card runs a real database query and shows shared content/activity
totals. A failed refresh removes the previous green status. This is fetch-based
synchronization, not a live subscription, notification service or model-training
connection.

Normal development now uses the **same API on port 8000, database, and media folder as Android**. The canonical CESD module is `SNAPTURE_BACKEND/cesd`. `server/admin_config` is a compatibility launcher; only browser-test settings use an isolated database.

Start one API process using either `SNAPTURE_BACKEND/manage.py runserver 0.0.0.0:8000` or `npm.cmd run dev:api` here. Start the web frontend with `npm.cmd run dev` and open `http://127.0.0.1:5173`. Do not run both API launchers simultaneously. Vite proxies `/api` to port 8000; `SNAPTURE_API_PROXY` can override the target for isolated testing.

Run migrations before starting. For an earlier isolated admin installation, run these from the repository root **before creating another owner**:

```powershell
& .\SNAPTURE_ML\.venv\Scripts\python.exe .\SNAPTURE_BACKEND\manage.py migrate
& .\SNAPTURE_ML\.venv\Scripts\python.exe .\SNAPTURE_BACKEND\manage.py import_legacy_cesd
& .\SNAPTURE_ML\.venv\Scripts\python.exe .\SNAPTURE_BACKEND\manage.py import_legacy_cesd --apply
```

The first import previews the source. `--apply` backs up both SQLite databases and media folders under `SNAPTURE_BACKEND/.local/backups`, remaps IDs, and imports staff/password hashes/content/audit timestamps. An import ledger prevents duplicates when repeated. Existing resident accounts, tokens, scans, and projects remain in place. Identity conflicts or an existing different owner stop the import. The source remains untouched. If an old isolated database contains mobile scans/projects or guidance, the importer stops instead of silently omitting them. MySQL targets require a separate database migration after the local import. Back up the backend database/media before applying migrations on other installations.

Sign in again after importing staff. Existing passwords work; setup/reset links signed by the old service need to be requested again. Shared data lives in `SNAPTURE_BACKEND/db.sqlite3`, uploads in `SNAPTURE_BACKEND/media`, and development password mail in `SNAPTURE_BACKEND/.local/mail`.

Published policies/materials appear in the mobile reference library, including infographic display and browser links for PDFs/videos. Published Announcements appear on Home. Schedules match the resident's saved barangay/month and include cancellations. These screens fetch on entry, foreground return, and explicit refresh; there are no push notifications.

Dashboard analytics use recorded completion dates, including completed projects that have not been shared. Reports include resident completion totals, zero-completion residents, guide usage, and resource publication/edit activity. Community shows only explicitly shared finished photos and selected progress evidence. Private scan images and unshared procedure photos remain unavailable in the panel. Educational uploads do not change classifier classes or assessment rules. Reviewed guidance remains managed at Django `/admin/` by users with the appropriate model/review permissions. Existing projects retain their instruction snapshots.

## First-time setup and daily startup

Use Node.js 22.12 or newer, Python 3.13, and keep the sibling backend and ML folders. From `SNAPTURE_ADMIN`:

```powershell
npm.cmd ci
# Reuse the shared Python environment; create it only on a new installation.
if (-not (Test-Path ..\SNAPTURE_ML\.venv\Scripts\python.exe)) {
    py -3.13 -m venv ..\SNAPTURE_ML\.venv
}
..\SNAPTURE_ML\.venv\Scripts\python.exe -m pip install -r .\server\requirements.txt
npm.cmd run db:migrate
# Only if no owner was imported or previously created:
npm.cmd run owner:create
```

For mobile inference, also install the ML requirements as described in the root README. The smaller admin requirements support content management but do not install the complete classifier runtime. Both launchers use the same settings and database; use the ML Python environment to run the shared API when testing image analysis.

For daily work, start the shared API in one terminal and `npm.cmd run dev` in another. Keep Android's USB mapping as `adb reverse tcp:8000 tcp:8000`. Restart API/Vite processes started before this integration. A blank API root is normal; test `/api/cesd/csrf/` or `/api/materials/` instead.

Sign in with the imported owner's credentials or those entered during owner creation. There are no default credentials. Owners create staff in **Settings → Staff Access**. New staff use individual setup links from the development mail files in `SNAPTURE_BACKEND/.local/mail`; links expire after 24 hours. No external mail provider is configured. Staff can manage content and schedules; only the owner manages staff and views the audit log.

The sidebar includes Dashboard, Resources, Announcement, Community, and Report. Settings and Logout are in the administrator profile dropdown. Resources has tabs for All Resources, Policies & Ordinances, and Learning Materials. Old `/policies` and `/materials` links preserve edit parameters and open Resources. The old `/schedules` URL redirects to Announcements. Residents can view published content. Drafts are visible to staff. PDF/DOCX uploads allow 20 MB and JPG/JPEG/PNG images allow 10 MB. Both the client and server reject new uploads in other formats.

## Resource and General Collection revisions

Run `npm.cmd run db:migrate` on other installations to apply CESD migration `0004`. It makes policy effective dates and descriptions optional, adds DOCX as a learning-material format, and defaults newly created schedules to General Collection. The local database was backed up to `SNAPTURE_BACKEND/.local/backups/admin-resource-revisions-20261123.sqlite3` before migration. No guideline, video, or schedule records are reclassified, merged, or removed by the migration.

Existing guidelines appear under Policies & Ordinances, with their stored category marked as legacy. Their editor retains that category unless a person explicitly selects Policy or Ordinance. The resource modal supports document/image browsing and dropping, Save Draft, Publish, and optional policy content/effective dates. Existing text-only policies remain editable. Category families remain fixed while editing an existing record, retaining the original record ID and associated data.

Legacy video/WEBP records remain listed, editable, and viewable through their existing attachment links. Replacements must use one of the new allowed formats. DOCX files download for viewing in a document reader; PDF and image files have in-panel previews. Stored files use the existing private/publication-aware download endpoint. DOCX validation verifies bounded ZIP/XML structure, image validation checks actual decoded format, and PDF validation retains the existing signature check.

**Add Announcement** opens the announcement editor directly. Staff manage CESD events in **Community → Events**. The web panel has removed the Collection Schedules tab. Existing collection records remain available through the legacy backend.

View, Edit, and Delete actions are available on resources and announcements. Deletion identifies the selected record in a confirmation dialog, requires the existing staff session and CSRF validation, and records an audit entry. Cancellation and failed requests keep the record. Successful deletion removes the selected record from current lists and resident endpoints. Stored attachment files are retained.

## Approved administration UI update

Run `npm.cmd run db:migrate` on each installation before using the updated panel. This adds a nullable completion timestamp for checkbox-based projects and a resident rating table; it does not rewrite existing content or infer historical dates. The local development database was backed up under `SNAPTURE_BACKEND/.local/backups/admin-ui-before-migration-20261123.sqlite3` before applying these migrations.

Completion totals use `CompletedProject.completed_at`, or the new `UserProject.completed_at` for a completed checkbox-based project without a completion record. Each project is counted once. Earlier finished checkbox projects without a completion date are reported as undated and excluded from period analytics. No creation/edit date is substituted. Future days are omitted from trend observations. Material grouping uses the saved primary material label, source classification, or recorded project material, with `Unspecified` when absent; it never groups a project repeatedly by its materials list.

Reports use one applied date, barangay, and resident-search scope for cards, totals, details and exports. CSV exports include every matching record. Resource Activity includes resources published or last updated in the period, separately labels the dates, and counts publication totals using the recorded publication timestamp. The existing models retain the latest publication transition rather than a complete publication-event history. Announcements currently have an all-resident audience; no new targeting is implied.

Community ratings are one saved 1–5 score per resident/post. The resident Community feed supports submitting or updating a rating; administrators and project creators cannot rate that post. Unrated projects show an empty state. Native Android users must rebuild/install the updated app to access the new rating controls. Resident procedures have no separate narrative field: the administrator modal presents selected progress photos as evidence and labels the stored guide instructions separately.

## Verification

Community now defaults to **Community Projects**, with **Events** as its second tab.
Projects use a searchable table with material, barangay, recognition and sort filters.
Open a project to review saved evidence and its recognition history. Community
recognition has its own 40/30/30 rubric, supports unfinished assessments, and does
not require resident ratings. Event awards do not change community recognition.

The Events workflow supports drafts, published entry/voting windows in Bacoor time,
barangay audiences, separate judged awards and resident-rating awards, per-award
rubrics, correction notes, eligibility review, finalist comparisons, confirmed
winners, and a separate results publication. A judged rubric must total 100%.
Publication locks event rules; assessment records retain copies of their criteria,
weights, scores and decision notes. Confirmation waits until voting closes.
Approval and publication can be retried without creating duplicate recognition.
Existing event/recognition records remain visible, including historical records
that have no entry workflow or numerical assessment. The legacy record editor
cannot change decisions managed by the new assessment workflow.

Apply migration `cesd.0007` on other installations with `npm.cmd run db:migrate`.
It adds workflow records and fields without deleting or reclassifying historical
data. The local SQLite database was backed up at
`.run-logs/community-before-migration.sqlite3` before applying this migration.
No demonstration projects or events are inserted into the normal database.

The existing resident `/api/cesd-events/` response includes published windows,
requirements, rubrics and published results. `/api/rewarded-projects/<event>/`
continues to expose published recognition with its recorded photo and reward.
New bearer-authenticated endpoints support the remaining event interactions:

```text
GET/POST /api/cesd-events/<event>/             details / submit owned completion
POST     /api/cesd-events/<event>/entries/<entry>/rating/
GET      /api/my-event-entries/               own status, review note and results
```

Entry submission accepts `completion_id`, `requirements_confirmed: true`, and
optional `progress_photo_ids` belonging to that project. Submitting the same
completion again is idempotent. A correction can be resubmitted before voting
opens; the original submission date is preserved. Ratings accept `score: 1..5`,
update the resident's one event-entry rating, and reject staff, self-ratings,
ineligible entries, and votes outside the published window. Ratings are independent
of the Community post and survive unsharing that post. Staff endpoints use the
existing CESD session, active staff access and CSRF checks.

Scope (confirmed for this revision): the Android layout is unchanged. Its existing CESD event and rewarded-project
views consume the published integration; the native client does not yet provide
submission, event-rating or My event entries screens for the new endpoints. There
is no existing resident notification or reward-claim ledger in this repository;
claiming instructions are stored with the event and exposed with published results
and the winner's entry data. Current completion evidence is photo-based; this
revision does not add a video upload pipeline.

November 29 verification: production build passed; lint passed with existing
warnings outside the Community module; 47 CESD tests and 122 upcycling tests
passed; all 8 Playwright tests passed. Browser checks exercised both Community
workflows, persisted drafts/scores, rubric totals, correction and eligibility,
separate award confirmation/publication, legacy recognition, and responsive
layouts at 1440, 820 and 390 pixels. Screenshots are in `.local/screenshots/`.
Migration drift and `git diff --check` were clean. The normal local database had
zero events, recognitions, community posts and completions; its counts were
unchanged by migration. End-to-end workflow verification therefore used real
API/database records in the isolated browser-test database. A final review with
resident-created production evidence and the future Android event screens remains
for deployment/device verification.

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd run test:server
npm.cmd run test:ui
```

The browser suite uses installed Google Chrome through Playwright. If Chrome is unavailable, change the channel in `playwright.config.ts` to your installed supported browser. `test:ui` seeds **only** `.local/e2e.sqlite3`, generates random local credentials, and launches isolated API/frontend servers on ports 8001 and 5174. It resets that synthetic database on every run; it never resets the normal development database or reuses the normal Vite server. Both test ports must be free. Screenshots are saved in `.local/screenshots`, CSV evidence in `.local/e2e-export.csv`, and failure traces in `test-results`.

Server tests cover authentication/CSRF, owner/staff restrictions, password setup and replay rejection, deactivation/session revocation, resident/owner protection, profile changes, CRUD/filtering/pagination, publication visibility, upload validation/replacement/private files, byte ranges, barangay/date/time validation, mobile response contracts, report counts, and safe CSV output. Browser checks cover complete owner/staff workflows, refresh persistence, previews, uploads/replacement, downloads, and responsive navigation. Desktop screenshots are compared visually with the supplied reference.

`npm.cmd run build` produces `dist/`. `npm.cmd run preview` previews only the built frontend; it is not a replacement for the API or a deployment setup.
