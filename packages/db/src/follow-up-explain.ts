/**
 * Why a patient is in their follow-up tier, in numbers a volunteer can check: for each rule that
 * fired, the patient's own value and the line it crossed. Built from the assessment and the input
 * snapshot stored with it, so it explains the tier as it was computed, not as it would be today.
 *
 * Pure: the API runs it on the stored snapshot, the browser only draws the rows.
 */
import { MG_DL_PER_MMOL_L } from './measurement-units';
import {
  DEFAULT_FOLLOW_UP_CONFIG,
  FOLLOW_UP_REASON_LABELS,
  FOLLOW_UP_TIER_LABELS,
  FOLLOW_UP_TIERS,
  type FollowUpConfig,
  type FollowUpReason,
  type FollowUpTier,
} from './follow-up-stratification';

export interface FollowUpEvidenceRow {
  reason: FollowUpReason;
  label: string;
  /** The patient's value, e.g. "182/112 on 3 Dec 2026". Null when the rule has no number. */
  value: string | null;
  /** The line the rule uses, e.g. "180/110 or higher". Null when it is a yes or no. */
  rule: string | null;
}

export interface FollowUpTierMeaning {
  tier: FollowUpTier;
  label: string;
  /** One sentence: who lands here and how often they are seen. */
  meaning: string;
}

/** The snapshot as stored: the engine's input, JSON round-tripped (dates are strings). */
interface Snapshot {
  ageYears?: number | null;
  sex?: string | null;
  readings?: Array<{ systolic: number; diastolic: number; at: string; measured: boolean }> | null;
  glucose?: { mgDl: number; context: string; at: string } | null;
  totalCholesterolMmol?: number | null;
  bmi?: number | null;
  smoker?: boolean | null;
  medicationChangedAt?: string | null;
  nextContactDueAt?: string | null;
  symptoms?: { hypertension?: string[] | null; diabetes?: string[] | null } | null;
  conditions?: string[] | null;
}

const bp = (limit: { systolic: number; diastolic: number }) =>
  `${limit.systolic}/${limit.diastolic}`;
const mmol = (value: number) => `${(Math.round(value * 10) / 10).toFixed(1)} mmol/L`;
const glucoseText = (mgDl: number) => `${mmol(mgDl / MG_DL_PER_MMOL_L)} (${mgDl} mg/dL)`;
function day(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
const months = (n: number) => (n === 1 ? '1 month' : `${n} months`);

function measuredNewestFirst(snapshot: Snapshot) {
  return [...(snapshot.readings ?? [])]
    .filter((reading) => reading.measured)
    .sort((a, b) => b.at.localeCompare(a.at));
}

function latestBp(snapshot: Snapshot): string | null {
  const latest = measuredNewestFirst(snapshot)[0];
  return latest ? `${latest.systolic}/${latest.diastolic} on ${day(latest.at)}` : null;
}

function twoDays(snapshot: Snapshot): string | null {
  const byDay = new Map<string, { systolic: number; diastolic: number; at: string }>();
  for (const reading of measuredNewestFirst(snapshot)) {
    const key = reading.at.slice(0, 10);
    if (!byDay.has(key)) byDay.set(key, reading);
    if (byDay.size === 2) break;
  }
  const days = [...byDay.values()];
  return days.length
    ? days.map((r) => `${r.systolic}/${r.diastolic} on ${day(r.at)}`).join(', ')
    : null;
}

function latestGlucose(snapshot: Snapshot): string | null {
  const glucose = snapshot.glucose;
  return glucose ? `${glucoseText(glucose.mgDl)} on ${day(glucose.at)}` : null;
}

function chartInputs(snapshot: Snapshot): string {
  const latest = measuredNewestFirst(snapshot)[0];
  return [
    snapshot.ageYears != null ? `age ${snapshot.ageYears}` : null,
    snapshot.sex === 'MALE' ? 'male' : snapshot.sex === 'FEMALE' ? 'female' : null,
    snapshot.smoker === true ? 'smokes' : snapshot.smoker === false ? 'does not smoke' : null,
    latest ? `systolic ${latest.systolic}` : null,
    snapshot.bmi != null ? `BMI ${Math.round(snapshot.bmi * 10) / 10}` : null,
  ]
    .filter(Boolean)
    .join(', ');
}

function row(
  reason: FollowUpReason,
  snapshot: Snapshot,
  cvdRiskPercent: number | null,
  config: FollowUpConfig,
): FollowUpEvidenceRow {
  const out = (value: string | null, rule: string | null): FollowUpEvidenceRow => ({
    reason,
    label: FOLLOW_UP_REASON_LABELS[reason],
    value,
    rule,
  });
  const target = `Below ${bp(config.bpTarget)}; below ${bp(config.bpTargetWithDisease)} with diabetes, heart, stroke or kidney disease`;
  const symptoms = [
    ...(snapshot.symptoms?.hypertension ?? []),
    ...(snapshot.symptoms?.diabetes ?? []),
  ].map((code) => code.toLowerCase().replace(/_/g, ' '));
  switch (reason) {
    case 'DANGER_BP_WITH_SYMPTOMS':
      return out(
        [latestBp(snapshot), symptoms.length ? symptoms.join(', ') : null]
          .filter(Boolean)
          .join(' · ') || null,
        `${bp(config.dangerBp)} or higher with a danger symptom`,
      );
    case 'SEVERE_BP_ASYMPTOMATIC':
      return out(latestBp(snapshot), `${bp(config.dangerBp)} or higher`);
    case 'BP_PERSISTENTLY_HIGH':
      return out(twoDays(snapshot), `${bp(config.persistentBp)} or higher on two different days`);
    case 'DANGER_GLUCOSE_VERY_HIGH':
      return out(latestGlucose(snapshot), `Above ${mmol(config.dangerGlucoseMmol)}`);
    case 'DANGER_GLUCOSE_HIGH_WITH_KETONES':
      return out(
        latestGlucose(snapshot),
        `Above ${mmol(config.ketoneGlucoseMmol)} with ketones and symptoms`,
      );
    case 'DANGER_LOW_GLUCOSE_WITH_SYMPTOMS':
      return out(
        latestGlucose(snapshot),
        `${mmol(config.hypoglycaemiaMmol)} or lower with symptoms`,
      );
    case 'DANGER_PREGNANT_RAISED_GLUCOSE':
      return out(
        latestGlucose(snapshot),
        `In pregnancy: fasting ${mmol(config.pregnancyRaisedFastingMmol)} or other ${mmol(config.pregnancyRaisedRandomMmol)} and up`,
      );
    case 'UNTREATED_HYPERTENSION':
    case 'UNTREATED_DIABETES':
      return out('Not on medicine for it', null);
    case 'MEDICATION_CHANGED_RECENTLY':
      return out(
        day(snapshot.medicationChangedAt),
        `Within ${months(config.medicationChangeWindowMonths)}`,
      );
    case 'HIGH_CHOLESTEROL':
      return out(
        snapshot.totalCholesterolMmol != null ? mmol(snapshot.totalCholesterolMmol) : null,
        `${mmol(config.highCholesterolMmol)} or higher`,
      );
    case 'ABOVE_TARGET_ON_TREATMENT':
    case 'ON_TREATMENT_AT_TARGET':
      return out(latestBp(snapshot), target);
    case 'STEP_DOWN_PENDING':
      return out(
        latestBp(snapshot),
        `${config.stepDownOnTargetReadings} readings in a row at target`,
      );
    case 'MISSED_CONTACT':
      return out(
        snapshot.nextContactDueAt ? `Due ${day(snapshot.nextContactDueAt)}` : null,
        `More than ${config.missedContactGraceDays} days past due`,
      );
    case 'NEW_SYMPTOMS':
      return out(symptoms.join(', ') || null, null);
    case 'KNOWN_DIABETES':
    case 'KNOWN_HEART_STROKE_OR_KIDNEY_DISEASE':
      return out('From the medical history', null);
    case 'CHART_RISK':
      return out(
        cvdRiskPercent != null
          ? `${cvdRiskPercent}% (${chartInputs(snapshot)})`
          : chartInputs(snapshot) || null,
        `High ${config.chartRiskTiers.high}%+, Moderate ${config.chartRiskTiers.moderate}%+, Low-moderate ${config.chartRiskTiers.lowModerate}%+`,
      );
    case 'OUTSIDE_CHART_AGES_ABOVE_TARGET':
    case 'OUTSIDE_CHART_AGES_NORMAL':
      return out(
        [snapshot.ageYears != null ? `Age ${snapshot.ageYears}` : null, latestBp(snapshot)]
          .filter(Boolean)
          .join(' · ') || null,
        `The WHO chart covers ages 40 to 74; ${target.toLowerCase()}`,
      );
  }
}

/** One row per rule that fired, in the order the engine checked them. */
export function explainAssessment(
  assessment: { reasons: readonly string[]; cvdRiskPercent: number | null },
  snapshot: unknown,
  config: FollowUpConfig = DEFAULT_FOLLOW_UP_CONFIG,
): FollowUpEvidenceRow[] {
  const facts = (snapshot && typeof snapshot === 'object' ? snapshot : {}) as Snapshot;
  return assessment.reasons
    .filter((reason): reason is FollowUpReason => reason in FOLLOW_UP_REASON_LABELS)
    .map((reason) => row(reason, facts, assessment.cvdRiskPercent, config));
}

/** What each tier means, with its visit rhythm read from the config so the two never drift. */
export function followUpTierMeanings(
  config: FollowUpConfig = DEFAULT_FOLLOW_UP_CONFIG,
): FollowUpTierMeaning[] {
  const rhythm = (tier: keyof FollowUpConfig['schedules']) => {
    const schedule = config.schedules[tier];
    const every = `Seen every ${months(schedule.inPersonMonths)}`;
    return schedule.inPersonMonthsAtTarget
      ? `${every}, every ${months(schedule.inPersonMonthsAtTarget)} once at target.`
      : `${every}.`;
  };
  const { high, moderate, lowModerate } = config.chartRiskTiers;
  const meaning: Record<FollowUpTier, string> = {
    URGENT: `A danger sign now. Refer today and call within ${config.urgentCallWithinHours} hours.`,
    HIGH: `High BP on two days, untreated or above target, or known diabetes or heart disease. ${rhythm('HIGH')}`,
    MODERATE: `${moderate} to ${high}% heart risk in 10 years. ${rhythm('MODERATE')}`,
    LOW_MODERATE: `${lowModerate} to ${moderate}% heart risk in 10 years. ${rhythm('LOW_MODERATE')}`,
    STABLE: `On medicine and at target. ${rhythm('STABLE')}`,
    LOW: `Under ${lowModerate}% heart risk in 10 years. ${rhythm('LOW')}`,
    NOT_TIERED: 'Something needed to tier them is missing. Record it and the tier follows.',
  };
  return FOLLOW_UP_TIERS.map((tier) => ({
    tier,
    label: FOLLOW_UP_TIER_LABELS[tier],
    meaning: meaning[tier],
  }));
}
