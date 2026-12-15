# Validation and limitations

## Environment

Local Next.js, Nest, PostgreSQL, Redis and Keycloak. The web and API station flags were enabled for comparison. Guided chronic assessment was enabled on both for clinician-plan validation. Only test builds used NEXT_PUBLIC_E2E_DB_HANDLE. The final Next production build omitted it. No migration files, API handlers, permissions, dependency manifests or deployment settings changed.

**Local database incident.** On first startup I set DATABASE_URL to a disposable database and missed the runtime override APP_DATABASE_URL. The existing startup sweep reported 30 stale check-ins and three shifts closed on the default local database. I stopped that API. I found no HTTP POST, PUT, PATCH or DELETE entries in that run's request log. This does not rule out background writes. No speculative reversal was attempted. Initial images were replaced before committing. Subsequent runs validated both connection targets, checked the application role and used synthetic screening-day seeds. Review the default local clinic's close history before relying on its previous state.

## Results

- Web and API builds passed. Final web build generated 57 pages. Existing React 18 deprecation and ambiguous duration utility warnings remain. Formatting of changed web files, web lint and typecheck passed.
- Web Jest passed 1,367 tests across 139 suites. API role matrix and station service passed 142 tests. The station database integration suite passed 11 tests including concurrency and tenant isolation.
- Chromium baseline station subset passed 17 of 18. Offline inspection required the repository's E2E-only database handle. Rebuilding with it resolved that test. A stale API build refused BP sync. Rebuilding from repository source resolved the sync and crisis tests. Initial station journey runs lacked guided assessment flags. Both sides require those flags to save the plan.
- Iterative Playwright runs overlap. The 18-case run passed 15. Failures were guided assessment and the enlarged Take control in two themes. The 27-case run passed 26, including both repaired widths and themes. Its outstanding clinician plan endpoint returned 404 until the corresponding API flag was enabled. The complete station journey then passed in 12 seconds, including the competing claim, recorded BP, doctor review, cosign, care plan and finalization assertions. Four focused board tests passed after correcting the initial deep link. Six volunteer checks passed after the final home change. The whole repository E2E suite was not run.
- Real browser checks covered widths 360, 390, 430, 768, 1024, 1280, 1440 and 1920. No horizontal document overflow was measured in the capture matrix. A separate station-to-chart smoke check passed on WebKit and Firefox at 360, 768 and 1440. Full workflows ran in Chromium. A headless touch viewport does not reproduce an operating system keyboard.
- Axe reported zero violations on baseline and redesigned manager home, Today, station and registry samples at their last capture widths. Light and dark station checks included enlarged text. Enter activated a manager alert, opened one lane and opened the patient menu. Escape restored focus. This is not a WCAG certification.
- One local Chromium dashboard navigation reached DOMContentLoaded in roughly 137 ms before all clinical data was ready. This is a local observation. No controlled performance comparison, low-end device profiling or user study was performed.

## Evidence

The gallery includes 32 baseline screens, 33 redesigned screens, five sets of three CSS explorations and 13 interaction states. The offline screen was captured with the browser disconnected. The loading and service error use an intercepted delayed board request. Validation, confirmed sync and handover use actual application controls. The synthetic database was seeded using packages/db/prisma/seed-screening-day.ts. Clinical form comparisons opened authorized claims with test helpers. The mobile walkthrough claimed and saved through the UI. No screenshot contains intended production data.

Use node docs/clinical-redesign/gallery.cjs to regenerate the index and ten paired PNGs from captured files. The generator uses the existing local Sharp dependency. The gallery runs from disk and requires no network.

## Phase two (2026-12-14)

### Environment

- **Isolation.**
  - Two disposable databases: `clinical_v3_shots` (screening-day seed) for captures and walkthroughs, and `clinical_v3_e2e` (local seed with sample fixtures) for end-to-end runs.
  - Each had its own Redis logical database (7 and 8).
  - APP_DATABASE_URL, DATABASE_URL and DIRECT_URL were pinned together and checked before every start, failing closed; `pg_stat_activity` showed only the application role on the disposable database.
  - The default local database was read only for the [incident investigation](INCIDENT.md), inside read-only transactions.
- **E2E handle.** NEXT_PUBLIC_E2E_DB_HANDLE was set only for the e2e web server. The final production build ran without it: the variable was absent from the environment, and the one remaining reference is a runtime comparison against an unset variable, so no handle is installed.
- **Feature flags.** CI runs the station group with station workflow on and station focus **off**, and runs station-focus on its own with focus on. Station results below use CI's split. My first run had focus on for everything, which caused a cascade of NOT_YOUR_STATION refusals that were not product failures.

### Results

- **Web unit tests, lint and typecheck.** Typecheck and lint pass, and Jest passes 1,382 of 1,382 across 143 suites (2 workers).
  - New suites: GreetingArt, FloatingTake (4), JourneyPath (3) and field-focus (2).
- **CI station group with CI flags.** This covers station-workflow (excluding #197), patient-registry-screened, station-redesign, stations-workspace-refresh, patient-registry-workspace, volunteer-dashboard-refresh and vitals-workspace. **97 passed, 3 failed**:
  - #227 is refused by the API's email-domain check. CI disables that check through its environment; this is a known local-only failure.
  - Both vitals-workspace trend tests fail identically on release/dev (53add554) and on this branch, each run on a freshly reset database (13 passed, 2 failed on both; the trend selection returns an extra null). They predate this work.
- **With station focus on.** staff-chat, bottom-navigation, device-matrix (overlays, forms, homes), workspace-smoke, the dashboard specs and station-focus passed.
  - "Continue access" fails only with focus on. It also fails on phase-one source; the logic is unchanged.
- **Failures this work caused, and fixed.**
  - The docked chat measured 2 px past a 1440 px window while sliding in. It now fades in.
  - The dashboard spec asserted phase one's Lottie greeting. It now asserts the motif with the same intent.
- **Production build.** 57 pages built. The existing ambiguous `duration-[220ms]` warning remains.
- **Cross-browser.** WebKit and Firefox rendered the volunteer home and stations at 390 px, the audit log at 390 px, and the manager and doctor homes at 1440 px. WebKit needed its own sign-in, because Chromium session cookies do not carry over on plain-HTTP localhost. These were render checks, not full workflows.
- **Enlarged text (200%).**
  - At 360 px the header went from three rows (271 px) to two (179 px).
  - Tab labels no longer break mid-word at 320, 360 or 390 px.
  - Normal text is unchanged: one 57 px header row from 320 to 430 px.
  - There is no horizontal overflow at any of these sizes.
- **Live checks against the server.**
  - A refused BP save (no site) now centres and focuses the error.
  - A reading saved offline changed from "pending sync" to "saved and synced" within 2 s of reconnecting, and the reading was confirmed in the database.

### Evidence

- **Gallery.** The [gallery](index.html) has a Phase two tab:
  - 10 original, phase-one and phase-two home comparisons.
  - 53 other captures: journey alternatives, greetings, mobile Take, chat, save feedback, admin, enlarged text and cross-browser.
- **Intercepted states.** File names marked "intercepted" or "simulated" came from answering a request in the browser, not from the live API. All other captures are live.
- **Walkthroughs.** Two recordings, both real UI actions on synthetic data with no interception:
  - [phone](walkthroughs/phase-two-mobile.mp4): greeting, floating Take, refused then confirmed save, handover with a note, a genuine "Next patient changed" on return, and chat.
  - [desktop administrator](walkthroughs/phase-two-desktop.mp4): docked chat, staff search, audit with copy, staff activity, notifications and settings.

### Not verified (owner decision 2026-12-14: checked in real use, not a release blocker)

- **Devices.** Physical phones and operating-system keyboards; VoiceOver and TalkBack.
- **Concurrency.** Two people taking the same patient on two real devices. Only the API concurrency test and an intercepted refusal were checked.
- **Admin writes end to end.** Invitation, CSV import, research exports, duplicate merges and clinic edits were captured but not run.
- **Coverage.** The whole repository e2e suite, and API suites beyond the station-focused ones.
- **Timing.** Performance on low-end devices.

### Header order (2026-12-14)

Chat now sits before the profile menu, so the profile is the last control both visually and in keyboard order. Checked at 360 (200% text), 390, 768 and 1440 px: no overflow; the panel is full-screen on phones, drops below the button on tablets and docks on desktop. bottom-navigation, workspace-smoke, staff-chat, stations-workspace-refresh, device-matrix (overlays, forms), patient-registry-workspace and vitals passed: 58 of 58.

### UI and UX pass across roles (2026-12-15)

Thirteen items from a review of every role on a phone, all on this branch. Captures are in `screenshots/phase-two/ux-pass/` (in the gallery under phase two); seeded demo records only.

| Role              | Change                                                                                                                                                                                                                                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Volunteer         | First measurement field moves from 1059 to 870 px down a 390×844 screen; "Number pending" replaces "Number on sync" as a quiet badge; a handed-on patient no longer flashes back as next from the saved board; the measurement site fills from the last one saved on the device, labelled, never "Other". |
| Manager, director | Summary figures form a grid on phones instead of a row four screens wide; staff activity is one card per person under 600 px.                                                                                                                                                                             |
| Admin             | Audit rows lead with a plain label ("Visit sent for review") over the code; Volunteers and Staff and access say why their lists differ and link; Offline access tells an admin where to sign a person out of a lost device.                                                                               |
| Everyone          | Full page loads draw the shell's outline while sign-in finishes. Dark mode checked on stations, visit, staff, audit, metrics, staff activity and queues: no fixes needed.                                                                                                                                 |
| Doctor            | Waiting for review shows a dash, not a clipped "Number pendin"; the vitals card loses a design note. Queues, sign-off and the encounter otherwise held up.                                                                                                                                                |
| Patient           | A patient-only account signing in with the generic `/dashboard` destination now lands on the portal, not a staff "no access" page under the welcome tour; 30/90/180 days fits one row; an account with no readings sees one empty state on My health instead of seven.                                    |

Checks: web unit tests 1393 of 1393, typecheck and lint clean. E2E with CI's flags, each group on a fresh database and a fresh production build: station group (station-workflow without #197, stations-workspace-refresh, volunteer-dashboard-refresh) 64 of 64. Sixteen other specs covering the changed pages: 196 passed, 4 failed. Two of those (research pages 16 px too wide at 390) came from the figure grid and are fixed, and the rerun passed. The other two fail identically on badf6a81, before this pass: the metrics tier table test needs tier data a fresh database lacks, and the laptop welcome-tour spotlight transform check.

An earlier attempt at this run was invalid: Playwright reuses servers already on ports 3000 and 4000 outside CI, and the capture servers were still running, so it tested the screenshot database with station focus on. Those results were discarded.
