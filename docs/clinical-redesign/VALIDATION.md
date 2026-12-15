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
