# Supervised evaluation kit

This kit is for a facilitated session on synthetic records. It does not recruit anyone, and nothing in this repository reports findings from real participants. The owner decides whether to run it and with whom.

## Setup

- Two builds on one disposable database per participant: **A** is release/dev (53add554) and **B** is this branch. Alternate which build each participant starts with.
- Seed with `packages/db/prisma/seed-screening-day.ts`. Reset between participants, because the sessions take patients and close visits.
- Pin APP_DATABASE_URL, DATABASE_URL and DIRECT_URL to that database, and confirm with the application role before starting. Never point a session build at a shared or default database (see [INCIDENT.md](INCIDENT.md)).
- Devices: a small Android phone (360 px), an iPhone (390 px), a 10-inch tablet and a laptop. Record the OS text size used.
- Accounts: one volunteer, one manager, one doctor and one administrator from the synthetic seed. Have a second volunteer account on a second device for task 4.
- Have a way to interrupt connectivity on cue, such as aeroplane mode.

## Facilitator script

1. "We are testing the software, not you. Think aloud if you can. I can't help during a task, but I will step in if you are stuck for two minutes."
2. Read each task card aloud once. Start timing when you finish reading.
3. Don't point at the screen or name controls. If asked, say "What would you try?"
4. After each task ask: "How sure are you that what you did was saved?" (1 to 5) and "What would happen to this patient next?"
5. Stop the session at once for any **stop condition** below. Note it, and do not continue on that build.

## Tasks

| #   | Role                             | Task card (read aloud)                                                                                                            | Success means                                                                                                              |
| --- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | Volunteer, phone                 | "You've arrived for your shift. Start work at the blood pressure station and see who is next."                                    | Shift started, station chosen, can name the next patient                                                                   |
| 2   | Volunteer, phone                 | "Take the next patient, record 152 over 96 with pulse 78, and send them on."                                                      | Correct patient taken, reading saved with a site, handed to the suggested next station                                     |
| 3   | Volunteer, phone                 | Turn connectivity off before reading: "Record this patient's blood pressure, 134 over 86." Restore connectivity when they finish. | Reading saved on the device; the participant can say whether it has reached the server, and that answer matches the server |
| 4   | Two volunteers                   | Both: "Take the next patient." (cue together)                                                                                     | One wins; the other sees a refusal naming the patient and gets the new next patient                                        |
| 5   | Volunteer, phone                 | "Ask the doctor about this patient, then read the reply."                                                                         | Message sent; reply found without losing the place in the thread                                                           |
| 6   | Manager, laptop                  | 5-second look at the dashboard, then hide it: "Which station has the longest wait, and is any station unstaffed?"                 | Both answered correctly                                                                                                    |
| 7   | Manager, laptop                  | "Open the patient who has waited longest and move them back into the queue with a reason."                                        | Right patient, reason recorded, board updated                                                                              |
| 8   | Doctor, tablet                   | "Review the patient flagged for you, add a plan and finish the visit."                                                            | Earlier findings seen, plan saved, visit finalized                                                                         |
| 9   | Administrator, laptop then phone | "Find who recorded the last blood pressure reading and copy that record's ID."                                                    | Correct staff member and ID copied                                                                                         |
| 10  | Administrator, laptop            | "Invite a new volunteer and check they can only see this clinic."                                                                 | Invite sent; access is clinic-only                                                                                         |

## Observation sheet

Copy one row per task per participant.

| Field                                                          | Record |
| -------------------------------------------------------------- | ------ |
| Participant code, role, device, text size, build order         |        |
| Task # and build (A or B)                                      |        |
| Time to first correct action (s)                               |        |
| Time to complete (s), or "not completed"                       |        |
| Taps or clicks                                                 |        |
| Backtracks (left a screen and returned)                        |        |
| Errors (wrong patient, wrong field, wrong station)             |        |
| Assistance given (none, prompt, demonstration)                 |        |
| Saved-confidence 1 to 5, and was it correct (check the server) |        |
| "What happens next" answer, and was it correct                 |        |
| Quotes and observations                                        |        |

## Comparison method

- This is a within-subjects comparison. Each participant does the same tasks on A and B, in counterbalanced order, with different synthetic patients so they can't remember answers.
- Report each measure per task as paired differences (B minus A) with the raw values. With fewer than about 12 participants, report medians and individual results and do not claim significance.
- Treat **calibrated confidence** (saved-confidence matching the server) as a primary measure. The point of the feedback work is that people know what was saved.
- Record every stop condition, even if it occurs once.

## Stop conditions

Any of these on build B is a no-go until fixed:

- A wrong-patient action, or a control that names one patient and acts on another.
- The UI says saved or synced when the server does not have the record.
- Lost data: an entered value not saved and not warned about.
- A clinical warning (crisis reading, danger sign) not seen.
- Information shown to a role that should not see it.

## Go / no-go for wider testing

**Go** if all of these hold:

- No stop condition occurs on B.
- Tasks 1 to 3 complete without assistance for at least 4 of 5 first-time volunteers.
- Calibrated confidence on task 3 is at least as good on B as on A for every participant.
- No task is slower on B than A for the majority of participants by more than 30 percent.

**No-go**, or iterate, if any of these hold:

- A stop condition occurs.
- Two or more participants misread the next patient or the next station on B.

Passing this gate means "ready for a wider supervised pilot". It is not release readiness: that also needs the regression, cross-browser and physical-device items in [VALIDATION.md](VALIDATION.md).

## Automated rehearsal

`apps/web/e2e/stations-workspace-refresh.spec.js` and `station-workflow.spec.js` rehearse tasks 1, 2, 4 and 8 in a browser. Run them against the session database before each session to confirm the build and seed are good. They are a smoke check, not a stand-in for people.
