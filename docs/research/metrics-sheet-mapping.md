# Research metrics sheet: where each variable comes from

The research team's sheet (Patient metrics.xlsx, reviewed 2026-12-07) has four tabs. This maps every
variable to where Nkwapa records it and which research export file carries it (dataset version 6;
see `docs/clinic-ops/26_RESEARCH_EXPORT_TRANSFORMS_V1.md`).

Status:

- **Exported**: recorded and in the research pack.
- **Derived**: computed at export from recorded values.
- **Partial**: recorded in a different shape; the analysis has to map it.
- **Deferred**: not recorded. The owner chose the clinical core for this release (2026-12-07).

Coded values are exported as names (for example `NEVER`), not the sheet's integers. The analysis
maps them.

## 1. Identifiers (restricted)

The research pack has no direct identifiers by design. `study_id` is `research_patient_key`, a
clinic-scoped HMAC that is stable across runs.

| Variable                                 | Status       | Source                                                                                              |
| ---------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------- |
| study_id                                 | Exported     | `research_patient_key`                                                                              |
| full_name, phone_primary, community, dob | Not exported | Kept in the patient record, never in the research pack                                              |
| phone_alt, alt_contact_name              | Not exported | `Patient.altPhoneE164`, `altContactName`; a third person's contact, never in the pack or the portal |

## 2. Screening day

| Variable                                             | Status       | Source                                                                                                              |
| ---------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------- |
| date_screened                                        | Exported     | `research_ops_checkins.csv` check-in time, rounded to 15 minutes                                                    |
| consent_screening, consent_research                  | Exported     | Only `RESEARCH_DEIDENTIFIED` consenters enter the pack; revocations are in `research_revocations.csv`               |
| age_years, sex                                       | Exported     | `research_subjects.csv` (birth year, sex)                                                                           |
| education, occupation, wealth_index, travel_time_min | Deferred     | Equity fields                                                                                                       |
| prior_diagnosis                                      | Exported     | `hypertension_status`, `diabetes_status` (the diabetes columns are new in v6)                                       |
| time_since_diagnosis                                 | Partial      | `hypertension_year_diagnosed` / `diabetes_year_diagnosed`, banded to five years                                     |
| care_source                                          | Partial      | Only whether a usual facility is known (`hypertension_usual_care_facility_status`); facility type is not asked      |
| bp_last_checked                                      | Exported     | `research_clinical_vitals.csv` `bp_last_checked` (new)                                                              |
| rbs_last_checked                                     | Exported     | `research_clinical_screenings.csv` `glucose_last_checked` (new)                                                     |
| meds_current, meds_changed                           | Partial      | Reconciled medication list; the drug is a coded `drugId`, names are excluded                                        |
| adherence, nonadherence_reasons                      | Partial      | `research_medication_adherence.csv` (`doses_missed_7d`, `problems`); a different scale from the sheet's single item |
| nonadherence_other                                   | Not exported | Free text                                                                                                           |
| sbp_1-3, dbp_1-3                                     | Exported     | Vitals readings                                                                                                     |
| sbp_mean, dbp_mean                                   | Exported     | `systolic_bp`, `diastolic_bp`: the mean of readings 2 and 3 when three were taken                                   |
| rbs_mmol_l                                           | Exported     | `glucose_mg_dl` with `glucose_type`; divide by 18 for mmol/L                                                        |
| hours_since_meal                                     | Exported     | `hours_since_meal` (new), asked for a random or unknown-timing reading                                              |
| height_cm, weight_kg, bmi                            | Exported     | Vitals                                                                                                              |
| waist_cm                                             | Exported     | `waist_cm` (new)                                                                                                    |
| tobacco_use                                          | Exported     | `research_clinical_tobacco.csv`                                                                                     |
| alcohol_use, physical_activity, pa_description       | Not exported | Asked in the hypertension interview, stored as descriptive JSON; excluded with the free text it holds               |
| famhx_htn, famhx_dm, famhx_cvd                       | Partial      | `research_medical_history.csv`, family history category                                                             |
| screen_positive_htn                                  | Derived      | Mean ≥140/90 from `systolic_bp` / `diastolic_bp`                                                                    |
| screen_positive_dm                                   | Derived      | `glucose_mg_dl` ≥200 (11.1 mmol/L)                                                                                  |
| referred_to_doctor                                   | Partial      | Station line flags (`REFER_TODAY`) and the review station's referral                                                |
| followup_2wk_booked                                  | Partial      | The confirm-reading follow-up contact booked 14 days out                                                            |
| notes_screening                                      | Not exported | Free text                                                                                                           |

## 3. Follow-up visit

A follow-up visit is a later encounter for the same `research_patient_key`.

| Variable                                                       | Status   | Source                                                                                                                            |
| -------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------- |
| visit_date                                                     | Exported | Encounter time, rounded                                                                                                           |
| visit_type                                                     | Derived  | From time since screening: 2-week (7-42 days), 6-month (5-7 months), 12-month (11-13 months)                                      |
| saw_doctor, doctor_diagnosis, doctor_started_meds, doctor_meds | Partial  | Not asked as questions. Read from later encounters: confirmed status, prescriptions                                               |
| confirmed_htn, confirmed_dm, entered_cohort                    | Derived  | `research_person_outcomes.csv` `entered_cohort`                                                                                   |
| Measurements                                                   | Exported | As on the screening day                                                                                                           |
| controlled_visit                                               | Derived  | Mean <140/90                                                                                                                      |
| hba1c_pct                                                      | Exported | `hba1c_percent`                                                                                                                   |
| next_appt_date                                                 | Exported | `research_appointments.csv`                                                                                                       |
| status                                                         | Partial  | Withdrew = consent revocation; lost to follow-up = follow-up worklist outcome; transferred = `transferred_out` in person outcomes |

## 4. Person outcomes (derived)

All in `research_person_outcomes.csv`, computed by `packages/db/src/research-outcomes.ts`.

| Variable                                                        | Status   | Note                                                                                |
| --------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------- |
| baseline_sbp, baseline_dbp, baseline_rbs, baseline_hba1c        | Derived  | First visit 7-42 days after screening                                               |
| htn_severity_baseline                                           | Derived  | 1 = 140-159/90-99, 2 = 160-179/100-109, 3 = ≥180/110                                |
| retained_6m, retained_12m                                       | Derived  | Any visit in the window                                                             |
| controlled_6m, controlled_12m                                   | Derived  | 9 when no BP in the window                                                          |
| sbp_change_6m, sbp_change_12m, rbs_change_12m, hba1c_change_12m | Derived  | Follow-up minus baseline                                                            |
| dm_controlled_6m, dm_controlled_12m                             | Derived  | HbA1c <7.0%; 9 when none in the window                                              |
| transferred_out                                                 | Exported | 1 when follow-up stopped as Gets care elsewhere and the patient was not seen again  |
| adrs_score                                                      | Deferred | See below                                                                           |
| cvd_risk_tier                                                   | Partial  | The follow-up engine computes the WHO 2019 West SSA risk; it is not yet in the pack |

## Decisions for the research team to confirm

1. **BP target.** The sheet points to a "Code lists" tab that was not in the copy reviewed. Control
   is <140/90 until it says otherwise.
2. **Change direction.** The sheet says "baseline minus follow-up" and also "negative =
   improvement". Only follow-up minus baseline gives the second, so that is what is exported.
3. **Windows.** 2-week = 7-42 days, 6-month = 5-7 months, 12-month = 11-13 months after screening,
   the nearest visit to the target month counts.
4. **ADRS points.** The score's inputs are age, waist and hypertension. A published logistic form
   was found, but no verified integer points table, so the score is not computed. Waist is recorded
   so it can be, once the team supplies the table. Sources:
   - https://pmc.ncbi.nlm.nih.gov/articles/PMC11465613/
   - https://bmcendocrdisord.biomedcentral.com/counter/pdf/10.1186/s12902-024-01735-w.pdf
   - https://dspace.ncl.ac.uk/jspui/handle/10443/2435 (thesis, likely holds the points table)
5. **Waist units.** Waist is entered in centimetres in every clinic, including US-unit clinics.
