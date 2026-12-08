/**
 * Person outcomes for the research metrics sheet (tab 4), derived at export time.
 *
 * Nothing here is collected on the day: every value comes from the patient's visits. The sheet
 * leaves three choices to the analysis, and they are fixed here so every export agrees:
 *
 * - The baseline is the 2-week confirmation visit, read as the first visit 7 to 42 days after the
 *   screening day (the confirmation contact is booked at 14 days).
 * - The 6- and 12-month windows are 5 to 7 and 11 to 13 calendar months after screening; within a
 *   window the visit nearest the target month is used.
 * - Changes are follow-up minus baseline, so a negative number is an improvement. The sheet says
 *   "baseline minus" but also "negative = improvement"; only this order satisfies the second.
 *
 * BP control is a mean below 140/90 and HbA1c control is below 7.0%. The sheet points to a
 * "Code lists" tab for the BP target that was not in the copy reviewed on 2026-12-07.
 */
import { MG_DL_PER_MMOL_L } from './measurement-units';

export interface OutcomeVisit {
  at: Date;
  /** Mean of the visit's readings (2 and 3 when three were taken). */
  sbp: number | null;
  dbp: number | null;
  glucoseMgDl: number | null;
  hba1cPercent: number | null;
}

/** 1 yes, 0 no, 9 no data or no visit (counted as not controlled by the sheet). */
export type OutcomeCode = 0 | 1 | 9;

export interface PersonOutcomes {
  baseline_sbp: number | null;
  baseline_dbp: number | null;
  htn_severity_baseline: 1 | 2 | 3 | null;
  baseline_rbs: number | null;
  entered_cohort: 0 | 1;
  retained_6m: 0 | 1;
  controlled_6m: OutcomeCode;
  sbp_change_6m: number | null;
  retained_12m: 0 | 1;
  controlled_12m: OutcomeCode;
  sbp_change_12m: number | null;
  rbs_change_12m: number | null;
  baseline_hba1c: number | null;
  dm_controlled_6m: OutcomeCode;
  dm_controlled_12m: OutcomeCode;
  hba1c_change_12m: number | null;
}

export const PERSON_OUTCOME_COLUMNS = [
  'baseline_sbp',
  'baseline_dbp',
  'htn_severity_baseline',
  'baseline_rbs',
  'entered_cohort',
  'retained_6m',
  'controlled_6m',
  'sbp_change_6m',
  'retained_12m',
  'controlled_12m',
  'sbp_change_12m',
  'rbs_change_12m',
  'baseline_hba1c',
  'dm_controlled_6m',
  'dm_controlled_12m',
  'hba1c_change_12m',
] as const satisfies readonly (keyof PersonOutcomes)[];

const DAY_MS = 24 * 60 * 60 * 1000;
const SCREEN_POSITIVE_GLUCOSE_MG_DL = 200; // 11.1 mmol/L

function addMonths(date: Date, months: number): Date {
  const next = new Date(date.getTime());
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
}

const hasBp = (visit: OutcomeVisit) => visit.sbp != null && visit.dbp != null;
const toMmol = (mgDl: number | null) =>
  mgDl == null ? null : Math.round((mgDl / MG_DL_PER_MMOL_L) * 10) / 10;
const round1 = (value: number) => Math.round(value * 10) / 10;

function nearest(
  visits: OutcomeVisit[],
  screenedAt: Date,
  month: number,
  keep: (visit: OutcomeVisit) => boolean,
): OutcomeVisit | null {
  const from = addMonths(screenedAt, month - 1).getTime();
  const to = addMonths(screenedAt, month + 1).getTime();
  const target = addMonths(screenedAt, month).getTime();
  let best: OutcomeVisit | null = null;
  for (const visit of visits) {
    const at = visit.at.getTime();
    if (at < from || at > to || !keep(visit)) continue;
    if (!best || Math.abs(at - target) < Math.abs(best.at.getTime() - target)) best = visit;
  }
  return best;
}

function severity(sbp: number | null, dbp: number | null): 1 | 2 | 3 | null {
  if (sbp == null || dbp == null) return null;
  if (sbp >= 180 || dbp >= 110) return 3;
  if (sbp >= 160 || dbp >= 100) return 2;
  if (sbp >= 140 || dbp >= 90) return 1;
  return null;
}

export function derivePersonOutcomes(visits: readonly OutcomeVisit[]): PersonOutcomes | null {
  if (!visits.length) return null;
  const sorted = [...visits].sort((a, b) => a.at.getTime() - b.at.getTime());
  const screenedAt = sorted[0].at;
  const baseline =
    sorted.find((visit) => {
      const days = (visit.at.getTime() - screenedAt.getTime()) / DAY_MS;
      return days >= 7 && days <= 42;
    }) ?? null;

  const bpAt = (month: number) => nearest(sorted, screenedAt, month, hasBp);
  const a1cAt = (month: number) =>
    nearest(sorted, screenedAt, month, (visit) => visit.hba1cPercent != null);
  const anyAt = (month: number) => (nearest(sorted, screenedAt, month, () => true) ? 1 : 0);
  const controlled = (visit: OutcomeVisit | null): OutcomeCode =>
    visit ? (visit.sbp! < 140 && visit.dbp! < 90 ? 1 : 0) : 9;
  const a1cControlled = (visit: OutcomeVisit | null): OutcomeCode =>
    visit ? (visit.hba1cPercent! < 7 ? 1 : 0) : 9;

  const baselineSbp = baseline && hasBp(baseline) ? baseline.sbp : null;
  const baselineDbp = baseline && hasBp(baseline) ? baseline.dbp : null;
  const baselineGlucose = baseline?.glucoseMgDl ?? null;
  const baselineA1c = baseline?.hba1cPercent ?? null;
  const bp6 = bpAt(6);
  const bp12 = bpAt(12);
  const a1c12 = a1cAt(12);
  const glucose12 = nearest(sorted, screenedAt, 12, (visit) => visit.glucoseMgDl != null);

  return {
    baseline_sbp: baselineSbp,
    baseline_dbp: baselineDbp,
    htn_severity_baseline: severity(baselineSbp, baselineDbp),
    baseline_rbs: toMmol(baselineGlucose),
    // confirmed_htn OR confirmed_dm at the 2-week visit.
    entered_cohort:
      severity(baselineSbp, baselineDbp) != null ||
      (baselineGlucose != null && baselineGlucose >= SCREEN_POSITIVE_GLUCOSE_MG_DL)
        ? 1
        : 0,
    retained_6m: anyAt(6),
    controlled_6m: controlled(bp6),
    sbp_change_6m: bp6 && baselineSbp != null ? round1(bp6.sbp! - baselineSbp) : null,
    retained_12m: anyAt(12),
    controlled_12m: controlled(bp12),
    sbp_change_12m: bp12 && baselineSbp != null ? round1(bp12.sbp! - baselineSbp) : null,
    rbs_change_12m:
      glucose12 && baselineGlucose != null
        ? toMmol(glucose12.glucoseMgDl! - baselineGlucose)
        : null,
    baseline_hba1c: baselineA1c,
    dm_controlled_6m: a1cControlled(a1cAt(6)),
    dm_controlled_12m: a1cControlled(a1c12),
    hba1c_change_12m:
      a1c12 && baselineA1c != null ? round1(a1c12.hba1cPercent! - baselineA1c) : null,
  };
}
