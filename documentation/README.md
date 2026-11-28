# SNAPTURE documentation

## Resident overview and community sharing

- **First login.** Newly registered residents see three illustrated cards about scanning, handling results, and upcycling projects. Swipe left to advance, tap a page indicator, or use Next and Back. Start appears on the final card. Start and Skip save the choice on the account. Existing accounts open the dashboard directly.
- **Motion.** Resident tabs, scan pages, project steps, and community project details use short transitions. Android tabs, shared buttons, and choice chips add tap feedback. The new motion follows the device's Reduce motion setting.
- **Scan and project guidance.** Swipe through the seven material cards in Waste and tap Open guide for the full details. Camera help includes swipeable photo examples and a framing illustration. The app shows photo progress and an analyzing indicator. Plain-language plastic names appear with optional recycling-code help. The scan sequence, required photos, matching rules, and step verification use their existing behavior.
- **Post a finished project.** Open a completed creation from My Projects and choose Review submission. Check the preview of the title, display name, finished photo, materials, and instructions. Select any progress photos you want to share, then tap Post to Community. Saving a creation and publishing it are separate actions.
- **Browse and manage posts.** Open Profile, then Open my upcycling and Community Feed. View project opens the material list and the expandable How I made it section. A completed project can have one active post. The creator can unpublish the post and still access the saved creation and its photos from My Projects.
- **Photo access.** Signed-in residents can see the finished photo and explicitly selected progress photos while a post is published. The original project photo endpoints keep their existing access rules. Unpublishing removes the feed entry and disables its shared photo links.

### Local setup and verification

Run `python manage.py migrate` from `SNAPTURE_BACKEND` using the project's Python environment and normal backend settings. The account migration adds the overview flag, and the upcycling migration adds community posts. Open the Android app against the migrated backend.

Use a new resident account to verify the overview, then complete a project and review its submission. Post one progress photo and sign in with another resident account to verify that the post opens and only that progress photo appears. Unpublish from the creator's account and refresh the feed from the second account.

### References

- [Camera workflow and evidence rules](project/CAMERA_FLOW_IMPLEMENTATION.md)
- [Home tutorial sources and photo attribution](markdown/HOME_PHOTO_TUTORIALS_2026-11-18.md)
- [Project instructions and photo mapping](markdown/UPCYCLING_TEXT_AND_PHOTO_UPDATE.md)

- [Automatic face blur disabled](markdown/FACE_BLUR_DISABLED_2026-11-18.md): requested photo behavior, retained framing checks, compatibility and validation.

- [Home photo tutorials](markdown/HOME_PHOTO_TUTORIALS_2026-11-18.md): seven category tutorials, image mappings, read-only scope and verification.

- [Detection runtime restoration](markdown/DETECTION_RUNTIME_RESTORED_2026-11-18.md): restored model binaries, CPU dependencies and actual inference checks.

- [Local Android build and wireless installation](markdown/ANDROID_LOCAL_BUILD_2026-11-18.md): completed debug build, installed tools, device launch checks and remaining model prerequisites.

- [Upcycling text and photo update](markdown/UPCYCLING_TEXT_AND_PHOTO_UPDATE.md): matched assets, saved-guide compatibility, actual checks and pending publication work.

- [Admin report CSV formatting](guides/ADMIN_REPORT_CSV.md): existing export headers, Manila dates, Excel checks and formula-text handling.

- [Admin deletion and dataset management](guides/ADMIN_DATASET_MANAGEMENT.md): current permissions, consent, review, custom groups, exports and migration/recovery behavior.
- [Admin/dataset implementation report](markdown/ADMIN_DATASET_IMPLEMENTATION_REPORT.md): changed files and actual verification results.

- [Android wireless debugging, testing and troubleshooting](guides/ANDROID_WIRELESS_DEBUGGING_AND_TROUBLESHOOTING.md): current maintained setup, API environment, offline schedule behavior, network changes and recovery commands.
- [Wireless task verification report](markdown/WIRELESS_TESTING_REPORT.md): actual checks, measurement limits and remaining manual tests.
- [Web administration and file notifications](guides/ADMIN_AND_FILE_NOTIFICATIONS.md): existing publication, draft privacy and account boundaries.
- [Dashboard schedules and notifications](guides/DASHBOARD_AND_NOTIFICATIONS.md): feature provenance; later caching behavior is in the wireless guide.
- [Windows runbook](../RUNBOOK.md): detailed tool, database, LAN, build and startup instructions.
- [Consolidated Markdown manual](markdown/COMPLETE_DOCUMENTATION.md), [Word](SNAPTURE_SYSTEM_Complete_Documentation.docx) and [PDF](SNAPTURE_SYSTEM_Complete_Documentation.pdf): documentation-consolidation snapshot of 26 October 2026, before the later wireless/cache work.
- [Cleanup audit](markdown/CLEANUP_AUDIT.md) and [cleanup results](markdown/CLEANUP_REPORT.md): completed preservation and document moves.

Keep operational instructions in Markdown. The standalone Word/PDF exports retain
their original generation workflow and historical date; they were not regenerated
for the later wireless task. New guide/report links take precedence for those
changes. Do not merge local passwords, logs, raw datasets or database exports
into public documentation. Dated reports under `history/` retain unique evidence.
