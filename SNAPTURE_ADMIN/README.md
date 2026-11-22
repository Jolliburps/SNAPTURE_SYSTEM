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

The web navigation is Dashboard, Resources, Announcements & Schedules, Community, Reports. Settings and secure Logout are in the administrator profile dropdown; there is no sidebar Sign out button. Resources has three tabs: All Resources, Policies & Ordinances, and Learning Materials. Old `/policies` and `/materials` links preserve edit parameters and open Resources. `/schedules` opens the collection tab of Announcements & Schedules. Published content is resident-visible; drafts are staff-only. PDF/DOCX uploads allow 20 MB and JPG/JPEG/PNG images allow 10 MB. New video, WEBP, and other file formats are rejected on both the client and server.

## Resource and General Collection revisions

Run `npm.cmd run db:migrate` on other installations to apply CESD migration `0004`. It makes policy effective dates and descriptions optional, adds DOCX as a learning-material format, and defaults newly created schedules to General Collection. The local database was backed up to `SNAPTURE_BACKEND/.local/backups/admin-resource-revisions-20261123.sqlite3` before migration. No guideline, video, or schedule records are reclassified, merged, or removed by the migration.

Existing guidelines appear under Policies & Ordinances, with their stored category marked as legacy. Their editor retains that category unless a person explicitly selects Policy or Ordinance. The resource modal supports document/image browsing and dropping, Save Draft, Publish, and optional policy content/effective dates. Existing text-only policies remain editable. Category families remain fixed while editing an existing record, retaining the original record ID and associated data.

Legacy video/WEBP records remain listed, editable, and viewable through their existing attachment links. Replacements must use one of the new allowed formats. DOCX files download for viewing in a document reader; PDF and image files have in-panel previews. Stored files use the existing private/publication-aware download endpoint. DOCX validation verifies bounded ZIP/XML structure, image validation checks actual decoded format, and PDF validation retains the existing signature check.

Announcements & Schedules uses one Add chooser for both creation paths. Schedule forms no longer submit waste types. New schedules use General Collection; edits retain legacy waste types internally without displaying distinctions. Every previous schedule keeps its own ID, barangay, date/time, notes, and status. The mobile schedule endpoint also presents General Collection.

View, Edit, and Delete actions are available on resources, announcements, and schedules. Deletion identifies the selected record in a confirmation dialog, requires the existing staff session and CSRF validation, and records an audit entry. Cancellation and failed requests keep the record. Successful deletion removes the selected record from current lists and resident endpoints; stored attachment files are retained for separate retention/cleanup decisions.

## Approved administration UI update

Run `npm.cmd run db:migrate` on each installation before using the updated panel. This adds a nullable completion timestamp for checkbox-based projects and a resident rating table; it does not rewrite existing content or infer historical dates. The local development database was backed up under `SNAPTURE_BACKEND/.local/backups/admin-ui-before-migration-20261123.sqlite3` before applying these migrations.

Completion totals use `CompletedProject.completed_at`, or the new `UserProject.completed_at` for a completed checkbox-based project without a completion record. Each project is counted once. Earlier finished checkbox projects without a completion date are reported as undated and excluded from period analytics. No creation/edit date is substituted. Future days are omitted from trend observations. Material grouping uses the saved primary material label, source classification, or recorded project material, with `Unspecified` when absent; it never groups a project repeatedly by its materials list.

Reports use one applied date, barangay, and resident-search scope for cards, totals, details and exports. CSV exports include every matching record. Resource Activity includes resources published or last updated in the period, separately labels the dates, and counts publication totals using the recorded publication timestamp. The existing models retain the latest publication transition rather than a complete publication-event history. Announcements currently have an all-resident audience; no new targeting is implied.

Community ratings are one saved 1–5 score per resident/post. The resident Community feed supports submitting or updating a rating; administrators and project creators cannot rate that post. Unrated projects show an empty state. Native Android users must rebuild/install the updated app to access the new rating controls. Resident procedures have no separate narrative field: the administrator modal presents selected progress photos as evidence and labels the stored guide instructions separately.

## Verification

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd run test:server
npm.cmd run test:ui
```

The browser suite uses installed Google Chrome through Playwright. If Chrome is unavailable, change the channel in `playwright.config.ts` to your installed supported browser. `test:ui` seeds **only** `.local/e2e.sqlite3`, generates random local credentials, and launches isolated API/frontend servers on ports 8001 and 5174. It resets that synthetic database on every run; it never resets the normal development database or reuses the normal Vite server. Both test ports must be free. Screenshots are saved in `.local/screenshots`, CSV evidence in `.local/e2e-export.csv`, and failure traces in `test-results`.

Server tests cover authentication/CSRF, owner/staff restrictions, password setup and replay rejection, deactivation/session revocation, resident/owner protection, profile changes, CRUD/filtering/pagination, publication visibility, upload validation/replacement/private files, byte ranges, barangay/date/time validation, mobile response contracts, report counts, and safe CSV output. Browser checks cover complete owner/staff workflows, refresh persistence, previews, uploads/replacement, downloads, and responsive navigation. Desktop screenshots are compared visually with the supplied reference.

`npm.cmd run build` produces `dist/`. `npm.cmd run preview` previews only the built frontend; it is not a replacement for the API or a deployment setup.
