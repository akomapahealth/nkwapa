# Clinical experience review

> **Phase two (2026-12-14).** Read [INCIDENT.md](INCIDENT.md) first: a phase-one test run closed 30 check-ins on the default local database. I recommend not restoring them. Then read the [phase two rationale](PHASE-TWO-RATIONALE.md), [validation](VALIDATION.md#phase-two-2026-12-14) and the [supervised evaluation kit](EVALUATION-KIT.md). The gallery's Phase two tab and two new walkthroughs show the work. **Recommendation:** ready for a supervised evaluation on synthetic records. The owner accepted physical devices, screen readers and admin write flows as checks to make in real use (2026-12-14); the release decision remains theirs.

**Recommendation — proceed to supervised evaluation with synthetic records. Hold release.**

Open [the local gallery](index.html) and select a screen to inspect it at full resolution. The [manager walkthrough](walkthroughs/desktop.mp4) follows a station alert to a patient menu and exact times. The [phone walkthrough](walkthroughs/mobile.mp4) follows a volunteer from taking a patient through BP entry, confirmed sync, handover and return to queue. Both are browser recordings with synthetic data.

## What changed

The baseline buried operational exceptions below a greeting and made independent waits look cumulative. On a phone the floating primary action competed with chat and covered the next row. During measurement entry the handover history pushed the form below the fold on large screens.

The [three prototypes](REFERENCES.md) informed one workspace. A manager can open one affected station directly. The board keeps clinic-wide warnings visible while narrowing the patient list and its exact-time table. Clinical interactions keep lighter surfaces, a compact day ticket and controls beside the relevant patient. The clinic chooses stations and their order as before.

## Read the evidence

- [Dashboard](screenshots/comparisons/manager-1440.png) and [Today Board](screenshots/comparisons/today-1440.png). At 1440 × 900, the dashboard now exposes three station exceptions above the fold in the captured dataset. Previously none of those three stations were visible there. One keyboard activation narrowed six stations to one. The prior board required visual scanning and had no equivalent filter.
- [Volunteer station](screenshots/comparisons/stations-390.png). Two floating controls over the work area became zero. Take remains one activation. It scrolls away with its patient, so staff reading a long line may need to scroll back. At 390 × 844 the first additional patient and action fit above navigation.
- [Measurement entry](screenshots/comparisons/measurement-1440.png). Desktop history sits alongside the form. The phone keeps history in order before entry. Both preserve required fields, validation and handover safeguards.
- [Chart](screenshots/comparisons/chart-390.png) and [registration](screenshots/comparisons/patients-new-390.png). Patient identity and form section boundaries have more visual prominence. Registration still supports identification without a national ID under its existing rules.

These are structural comparisons. No task-time or adoption claims are supported. Separate synthetic seeds and clock time explain different elapsed minutes, shift times and ticket availability. A review claim during capture changed one manager count. Mobile and desktop captures represent individual moments. The current product sometimes says “Number on sync” on these seeded records. No patient number was fabricated.

## Outstanding work

Read [validation](VALIDATION.md) and the [workflow inventory](FEATURE-PARITY.md). The branch is a substantial change to station work and clinical operations. Secondary administration has shared shell and table changes only. The patient portal, login, most configuration screens and appointment logic remain as before. Coverage is incomplete for rare permission combinations, concurrent live updates on two physical devices, expired sessions, larger text with long clinic names, screen readers and real software keyboards. The clinic title can truncate on small phones. Field verification and a broader regression run are necessary before release.

## Field test guide

Use a disposable clinic with two similar names, a long handover and an unstaffed station. Alternate starting builds. Avoid coaching until someone gets stuck. Record screen size, time to first correct action, taps, backtracking, mistakes, assistance, confidence about what saved and whether the next station is clear.

1. Ask a first-time volunteer to start duty, locate their station, confirm identity, enter a reading, correct a missing field and hand over. Repeat with connectivity interrupted. Verify saved values independently.
2. Give a manager five seconds to identify the longest wait and a staffing gap. Ask them to open the affected patient, inspect the assigned staff and return to all stations.
3. Have two authorized volunteers attempt the same ticket. Verify one winner, a clear refusal and refreshed context on both screens.
4. Ask a doctor to review earlier findings and flags, document and finalize. Check that a volunteer cannot sign off.
5. Repeat registration and BP entry on a small Android phone, an iPhone and a tablet with the keyboard visible. Test enlarged text and assistive technology. Stop for a wrong-patient action, hidden warning, false sync confirmation, lost data or unauthorized disclosure.
