# SNAPTURE Android design

Use the resident app as the visual reference. Keep the leaf logo, green and pale surfaces, rounded controls, and existing screen layout when polishing an individual interaction.

| Design element | Existing convention |
| --- | --- |
| Colors | Use `#176b45` for primary actions, `#143f30` for headings and branding, `#f5f9f5` for resident screens, and white for cards and bottom navigation. |
| Spacing and controls | Resident screens use 20 dp horizontal padding. Reuse the `Action`, `Chip`, and `ScreenHeader` components for controls with the same purpose. |
| Navigation | Keep Home, Learn, the centered Scan badge, Community, and Projects in that order. The Profile avatar stays in the header. |
| Feedback and motion | Keep the existing press, loading, error, and empty states. Respect Android’s reduced-motion setting. |
| Small text | Use the existing `#63756a` muted green for small text on white or pale surfaces when the lighter `#708178` falls below 4.5:1. |

## Android UI polish on November 25, 2026

The baseline screenshots are from a physical Android phone. They were resized for the document, and the account name and avatar initial were covered on Home.

| Home before polish | Upcycling Ideas before polish |
| --- | --- |
| ![Home with its original bottom bar and subtitle](documentation/project/android-ui-polish/before-home.png) | ![Upcycling Ideas with its original header](documentation/project/android-ui-polish/before-upcycling-ideas.png) |

The Home subtitle measured 3.87:1 against the pale background. Inactive tab labels measured 4.12:1 against white. Upcycling Ideas had no visible Back control, and the Android Back gesture sent the app to the background. [W3C contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

| Home after polish | Upcycling Ideas after polish |
| --- | --- |
| ![Home with darker supporting text and inactive tab labels](documentation/project/android-ui-polish/after-home.png) | ![Upcycling Ideas with the Back to Learn control below the brand header](documentation/project/android-ui-polish/after-upcycling-ideas.png) |

The darker muted green gives the Home subtitles 4.61:1 contrast against the pale background and the inactive tab labels 4.90:1 against white. Upcycling Ideas uses the existing chevron header control. Both the on-screen **Back to Learn** button and Android Back return to Learn.

### Learn filters and Community header

These Android crops show the filter row and Community header before the second polish pass. The Community crop ends above the first post, and the avatar initial is covered.

| Learn filters before polish | Community header before polish |
| --- | --- |
| ![Long PETE material label in the Upcycling Ideas filter row](documentation/project/android-ui-polish/before-learn-filters.png) | ![Community with Community Feed repeated below its tabs](documentation/project/android-ui-polish/before-community-header.png) |

| Learn filters after polish | Community header after polish |
| --- | --- |
| ![PETE bottles and HDPE containers both visible in the Upcycling Ideas filter row](documentation/project/android-ui-polish/after-learn-filters.png) | ![Community with its two tabs and Share a project button](documentation/project/android-ui-polish/after-community-header.png) |

Use short material names in the filters and retain the full names in project details. Community uses one heading and keeps **Share a project** below its tabs. If a refresh fails in either tab, the error tells the resident to pull down and try again.

### Shorter labels and recognizable icons

| Screen | Baseline | HCI decision |
| --- | --- | --- |
| Home | The tagline and introduction both explain the app. The update tabs use text alone. | Keep the main headline and pair Announcements with a megaphone and CESD Events with a calendar. |
| Learn | The library shortcut says Upcycling project ideas. | Use Project ideas with a lightbulb so the action is easy to recognize. |
| Community | The share button says Share a project. Both tabs use text alone. | Use Share project with the existing plus icon. Use a conversation icon for resident projects and an award for CESD recognition. |
| Projects | Cards show both a percentage and a step count or completion status. | Show the step count and progress bar for active work. Show the completion date and a short sharing label for finished work. |

These changes apply recognition over recall and progressive disclosure. Keep words next to action icons, keep selected tabs identifiable, and retain detailed scan guidance and safety text in the steps where residents need it. For a usability check, ask first-time residents to start a scan, open a CESD event, and find a saved project without coaching. Record hesitation and wrong taps.

### Community cards and comments

The existing feed uses a separate share row, full-width photos, and a plain comment list. Keep the finished item visible in the photo and use the current colors and typography. Bring the post’s author, photo, rating, and actions closer together. Group each comment with its author and date, and give the share and comment actions clear labels.

The comments sheet sizes to short conversations and caps its height for longer threads. Use simple separated rows, a project name under the Comments heading, and a labeled **Post** button next to the input. Keep the composer visible when the Android keyboard opens. The November 25 phone check covered a one-comment thread and the keyboard layout.

| Comments before | Comments after |
| --- | --- |
| ![The original comments sheet fills most of the display for a single comment](documentation/project/android-ui-polish/before-comments.png) | ![The updated comments sheet fits the conversation and labels the Post button](documentation/project/android-ui-polish/after-comments.png) |

The resident’s name and comment are covered in both screenshots.

### Scanning and sign-in

Make the first camera instruction easy to scan. Start with the front or widest side, group advice about lighting and the background, and keep the warning about unsafe items. When a result needs a better photo, state the next action in the heading.

Keep sign-in and registration focused on the form. Give inputs accessible names and announce errors. Use resident registration and the existing authorized CESD account-setup flow for their respective audiences.
