# Reference study

Local research captures are in references. No copied artwork ships in the app.

- [Linear](https://linear.app/now/how-we-redesigned-the-linear-ui) (ui-ref0). Separate navigation from work using a quiet frame and precise selection. Keep labels and visible actions for new volunteers instead of shortcut-only discovery.
- [Heidi](https://www.heidihealth.com/guides/guides/navigating-the-heidi-interface) (ui-ref1). Keep session context adjacent to the task. A station handover needs visible identity and exceptions even when the editor has focus.
- [OpenMRS](https://o3-docs.openmrs.org/en-US/docs/configure-o3/configure-service-queues/) (ui-ref2). Make service queues explicit. Retain clinic configuration and avoid equating elapsed time with triage.
- [Carbon](https://carbondesignsystem.com/components/data-table/usage/) (ref3). Separate tools, columns and row actions. Use a queue list on phones and keep exact times accessible.
- [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/) and [NHS](https://service-manual.nhs.uk/design-system). Keep controls reachable and label measurements in words. Retain Ghanaian identifiers, units and phone conventions.
- Repository [reference set](../design-system/ui-refresh/references/). Retain the hybrid concept's compact figures and clinic identity. Avoid the decorative hero above live work.

## Prototype review

Playwright applied the three CSS files to the running baseline DOM with synthetic data. These are temporary browser previews. Screenshots include the same manager, Today, station at two sizes and BP inputs. Ratings are design judgments pending field study.

| Candidate  | First use and speed                  | Access and clinical clarity              | Finish, mobile and density                     | Brand and engineering                             |
| ---------- | ------------------------------------ | ---------------------------------------- | ---------------------------------------------- | ------------------------------------------------- |
| Calm       | Short reading path but longer scroll | Large fields, loses ticket number        | Quiet, generous, too sparse for managers       | Generic, simple CSS                               |
| Operations | Fast scanning for regular staff      | Narrow attention column wraps long names | Precise, best density, tight touch spacing     | Familiar shell, split pane needs responsive rules |
| Flow       | Obvious next task                    | Dark ticket competes with flag colors    | Distinctive on phones, heavy on large displays | Strongest identity, more theme work               |

Use compact dashboard controls, light clinical surfaces and ticket emphasis limited to station and number. Keep urgent actions above lanes on narrow screens. Give every wait its own zero. Keep a data table and use the patient menu for focused details.
