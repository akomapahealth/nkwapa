# Phase two design rationale

Phase two continues `feat/clinical-experience-modernization` from phase one (bacc1f94 to 7c0d2e07, baseline release/dev 53add554). Every capture referenced here is in the gallery's Phase two tab and came from a disposable synthetic database. See [INCIDENT.md](INCIDENT.md) for why that isolation matters.

## Clinical Flow plus Care Flow: the interpretation

The gallery's three phase-one directions were Clinical Calm, Clinical Operations and Care Flow. "Clinical Flow" is not one of them, so I read the preference as a synthesis:

| Borrowed from       | What it contributes                                                                                  | Where it shows                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| A clinical sequence | The patient's place in the day is explicit: where they came from, where they are, where they go next | Journey path on the station ticket                                |
| Clinical Calm       | Quiet reading surfaces for long text, plain white panels on a tinted page                            | Chat thread, measurement form, chart                              |
| Clinical Operations | Dense, scannable lists and exact times for people running the floor                                  | Today board, audit log, staff activity (unchanged from phase one) |
| Care Flow           | Human warmth and one obvious next action                                                             | Illustrated greetings, the floating "Take {patient}" control      |

The rule that decides between them: clinical and operational screens are calm and dense; the one next action on any screen is warm and unmistakable. Warmth never replaces information, and no illustration sits inside a clinical reading.

## Alternatives built and compared

The journey on the station ticket was built three ways in working components on the same synthetic patients, at 390 and 1440 px ([captures](screenshots/phase-two/alternatives/)):

1. **Rail.** A horizontal strip of every station. It is complete but at 390 px it truncates station names, and it shows stations that don't concern this patient.
2. **Sentence.** "Registration done, here for blood pressure, then glucose." It is the most compact and the warmest, but it is hard to scan when a station was skipped.
3. **Timeline (selected).** A short vertical list of three stops at most: previous, here, next. It shows only this patient's stops, handles "skipped" and "review ends the session" without truncation, and reads as the sentence for screen readers through its label.

The selected timeline replaced phase one's single "previous station" chip. The next stop comes from the same `suggestedNextStation` rule the handover already uses, so the ticket cannot promise a different next station from the one the form offers.

## What phase two adds

- **Greetings for every role.** Phase one removed the illustration. Each role now gets an original line motif with a wave band: a station path for volunteers, lanes for managers, a stethoscope for doctors, a building for directors and controls for administrators. It is decorative and hidden from assistive technology, it disappears in very narrow containers and in print, and its reveal is skipped under reduced motion. Long names wrap.
- **Floating Take on phones.** It is bound to the real next patient from the board, never to text in the code. When the next patient changes under the user's thumb, the control pauses for 900 ms, says "Next patient changed" and announces the new name. A refusal names the patient who was refused. It sits above the bottom navigation and safe area, and hides when the keyboard, a dialog, a sheet or chat is open. On tablets and desktops it is replaced by the ticket's own button.
- **Truthful save feedback.**
  - A blood pressure save refused for a missing measurement site used to show nothing on a phone. The field now says it is required once a reading exists, and the error is scrolled to the centre of the screen and given focus.
  - A reading saved offline now changes from "pending sync" to "synced" only when that reading has left the device's outbox.
  - Chat messages written offline say "Waiting for connection" rather than "Sending…".
- **Chat.** On wide screens it docks beside the workspace instead of covering it. It keeps the reader's place in a thread and offers "N new messages" rather than jumping, and it states plainly when it is not connected. Presence, typing and delivery come only from the server; no read receipts were added.
- **Administration.** The admin and oversight routes, 17 in all, were captured at 1440 and 390 px. Most already use phase one's cards and labelled scrolling summary rows. The audit log on phones was the weakest, and its two full IDs per row are now short, copyable tokens.

## Motion

Motion is limited to four places. The greeting contour drawing is a slow 1.4 s reveal; it is decorative and plays once. The Take press uses 160 to 200 ms, its label change 220 ms, and the chat dock 200 ms. Each uses transform, opacity or a drawn stroke, and each is removed by `prefers-reduced-motion`.

## Not changed

- Permissions, validation rules, audit logging and data integrity.
- API handlers, migrations and dependencies.
- The patient portal and login.
