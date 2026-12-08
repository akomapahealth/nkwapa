import {
  computeBmi,
  toCelsius,
  VITALS_SECTION_FIELDS,
  VITALS_SECTION_INPUT_FIELDS,
  type TemperatureUnit,
  type VitalsSection,
} from '@nkwapa/db/clinical-measurements';
import type { BodyMeasureUnit } from '@nkwapa/db/measurement-units';
import {
  heightEntryError,
  heightEntryToCm,
  weightEntryError,
  weightTextToKg,
} from './measurement-entry';
import { db, type TobaccoScreeningRecord, type VitalsRecord } from './db';
import { buildOutboxMutation, SYNC_OPERATION } from './outbox';
import { baseVersion } from './encounter-record';

export const BP_SITES = ['LEFT_ARM', 'RIGHT_ARM', 'LEFT_LEG', 'RIGHT_LEG', 'OTHER'] as const;
export const PATIENT_POSITIONS = ['SITTING', 'STANDING', 'SUPINE', 'OTHER'] as const;
export const CUFF_SIZES = [
  'INFANT',
  'CHILD',
  'SMALL_ADULT',
  'ADULT',
  'LARGE_ADULT',
  'THIGH',
  'OTHER',
] as const;
export const TEMPERATURE_SOURCES = [
  'ORAL',
  'AXILLARY',
  'TYMPANIC',
  'TEMPORAL',
  'RECTAL',
  'OTHER',
] as const;
export const TOBACCO_USE_STATUSES = ['NOT_ASSESSED', 'NEVER', 'FORMER', 'CURRENT'] as const;
export const SCREENING_ANSWERS = ['NOT_ASSESSED', 'NO', 'YES'] as const;
export const READINESS_OPTIONS = [
  'NOT_ASSESSED',
  'NOT_READY',
  'CONSIDERING',
  'READY',
  'NOT_APPLICABLE',
] as const;

export type VitalsFormValues = {
  systolicBp: string;
  diastolicBp: string;
  /** Several readings at one sitting; systolicBp/diastolicBp are then their average. */
  bpReadings?: Array<{ systolic: number; diastolic: number; pulse?: number }>;
  bpSite: string;
  bpSiteOther: string;
  patientPosition: string;
  patientPositionOther: string;
  cuffSize: string;
  cuffSizeOther: string;
  pulseBpm: string;
  temperatureValue: string;
  temperatureUnit: TemperatureUnit;
  temperatureSource: string;
  temperatureSourceOther: string;
  respiratoryRate: string;
  spo2Percent: string;
  /** As typed, in `bodyUnit`: kg or lb. */
  weight: string;
  /** Centimetres, for a metric clinic. */
  height: string;
  /** Feet and inches, for a US-units clinic. */
  heightFeet: string;
  heightInches: string;
  bodyUnit: BodyMeasureUnit;
  /** What the record held, so a value shown rounded in lb or ft and in is saved unchanged. */
  stored?: { weightKg: number | null; heightCm: number | null };
  /** Centimetres. Optional so callers that predate it need not set it. */
  waist?: string;
  /** LastCheckedRecall, or '' when not asked. */
  bpLastChecked?: string;
  notes: string;
};

/** "When was it last checked before today?" (research metrics); '' is not asked. */
export const LAST_CHECKED_RECALLS = [
  'NEVER',
  'WITHIN_12_MONTHS',
  'OVER_12_MONTHS',
  'UNKNOWN',
] as const;

/** Weight in stored kg; null when empty, NaN when not a number. */
export function vitalsWeightKg(vitals: VitalsFormValues): number | null {
  if (!vitals.weight.trim()) return null;
  return weightTextToKg(vitals.weight, vitals.bodyUnit, vitals.stored?.weightKg) ?? Number.NaN;
}

/** Height in stored cm; null when empty, NaN when not a height. */
export function vitalsHeightCm(vitals: VitalsFormValues): number | null {
  return heightEntryToCm(
    { cm: vitals.height, feet: vitals.heightFeet, inches: vitals.heightInches },
    vitals.bodyUnit,
    vitals.stored?.heightCm,
  );
}

export type TobaccoFormValues = {
  smokingStatus: string;
  smokelessTobaccoStatus: string;
  passiveExposure: string;
  readinessToQuit: string;
  counselingGiven: string;
};

export type ClinicalFieldErrors = Record<string, string>;

export { generateClientId as generateClinicalId } from './outbox';

function optionalNumber(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function validateRange(
  errors: ClinicalFieldErrors,
  field: string,
  value: number | null,
  min: number,
  max: number,
  label: string,
) {
  if (value != null && (!Number.isFinite(value) || value < min || value > max)) {
    errors[field] = `${label} must be between ${min} and ${max}.`;
  }
}

function validateOther(
  errors: ClinicalFieldErrors,
  field: string,
  selected: string,
  detail: string,
) {
  if (selected === 'OTHER' && !detail.trim()) errors[field] = 'Add a short description for Other.';
  if (selected !== 'OTHER' && detail.trim()) errors[field] = 'Select Other before adding detail.';
}

export function validateClinicalMeasurements(
  vitals: VitalsFormValues,
  _tobacco: TobaccoFormValues,
): ClinicalFieldErrors {
  const errors: ClinicalFieldErrors = {};
  const systolicBp = optionalNumber(vitals.systolicBp);
  const diastolicBp = optionalNumber(vitals.diastolicBp);
  const hasSystolic = systolicBp != null;
  const hasDiastolic = diastolicBp != null;
  if (hasSystolic !== hasDiastolic) {
    errors.systolicBp = 'Enter systolic and diastolic blood pressure together.';
    errors.diastolicBp = 'Enter systolic and diastolic blood pressure together.';
  }
  validateRange(errors, 'systolicBp', systolicBp, 40, 300, 'Systolic BP');
  validateRange(errors, 'diastolicBp', diastolicBp, 20, 200, 'Diastolic BP');
  if (systolicBp != null && diastolicBp != null && systolicBp <= diastolicBp) {
    errors.systolicBp = 'Systolic BP must be greater than diastolic BP.';
  }
  if (hasSystolic && !vitals.bpSite) errors.bpSite = 'Select the blood pressure site.';
  if (!hasSystolic && (vitals.bpSite || vitals.patientPosition || vitals.cuffSize)) {
    errors.bpSite = 'Blood pressure context requires a blood pressure reading.';
  }
  validateOther(errors, 'bpSiteOther', vitals.bpSite, vitals.bpSiteOther);
  validateOther(
    errors,
    'patientPositionOther',
    vitals.patientPosition,
    vitals.patientPositionOther,
  );
  validateOther(errors, 'cuffSizeOther', vitals.cuffSize, vitals.cuffSizeOther);

  validateRange(errors, 'pulseBpm', optionalNumber(vitals.pulseBpm), 20, 300, 'Pulse');
  validateRange(
    errors,
    'respiratoryRate',
    optionalNumber(vitals.respiratoryRate),
    1,
    100,
    'Respiratory rate',
  );
  validateRange(errors, 'spo2Percent', optionalNumber(vitals.spo2Percent), 1, 100, 'SpO₂');
  const weightError = weightEntryError(vitals.weight, vitals.bodyUnit);
  if (weightError) errors.weight = weightError;
  const heightError = heightEntryError(
    { cm: vitals.height, feet: vitals.heightFeet, inches: vitals.heightInches },
    vitals.bodyUnit,
  );
  if (heightError) errors.height = heightError;
  // shortcut: waist is entered in cm even in a US-units clinic; convert like height if one asks.
  validateRange(errors, 'waist', optionalNumber(vitals.waist ?? ''), 40, 200, 'Waist');

  const temperatureValue = optionalNumber(vitals.temperatureValue);
  if (temperatureValue != null) {
    if (!Number.isFinite(temperatureValue)) errors.temperatureValue = 'Enter a valid temperature.';
    if (!vitals.temperatureSource) errors.temperatureSource = 'Select the temperature source.';
    const canonical = Number.isFinite(temperatureValue)
      ? toCelsius(temperatureValue, vitals.temperatureUnit)
      : null;
    if (canonical != null && (canonical < 25 || canonical > 45)) {
      errors.temperatureValue = 'Temperature must convert to a value between 25 and 45 °C.';
    }
  } else if (vitals.temperatureSource) {
    errors.temperatureValue = 'Enter a temperature for the selected source.';
  }
  validateOther(
    errors,
    'temperatureSourceOther',
    vitals.temperatureSource,
    vitals.temperatureSourceOther,
  );
  if (vitals.notes.length > 2000) errors.notes = 'Notes cannot exceed 2,000 characters.';
  return errors;
}

export function derivedBmi(vitals: VitalsFormValues): number | null {
  const weightKg = vitalsWeightKg(vitals);
  const heightCm = vitalsHeightCm(vitals);
  return Number.isFinite(weightKg) && Number.isFinite(heightCm)
    ? computeBmi(weightKg, heightCm)
    : null;
}

export async function saveClinicalMeasurementsOffline(params: {
  clinicId: string;
  encounterId: string;
  vitalsId: string;
  tobaccoScreeningId: string;
  vitals: VitalsFormValues;
  tobacco: TobaccoFormValues;
  markTobaccoReviewed?: boolean;
  existingVitals?: VitalsRecord | null;
  existingTobacco?: TobaccoScreeningRecord | null;
  /**
   * Write only these groups of the Vitals row (a schemaVersion 2 bundle), leaving the rest as the
   * server has them. A station records only its own measurements; without this, its save would
   * erase what another station recorded into the same row. Tobacco is not written in this mode.
   */
  sections?: VitalsSection[];
}) {
  const sections = params.sections?.length ? params.sections : null;
  const allErrors = validateClinicalMeasurements(params.vitals, params.tobacco);
  const errors = sections ? pickSectionErrors(allErrors, sections) : allErrors;
  if (Object.keys(errors).length) return { errors };

  const now = new Date().toISOString();
  const temperatureValue = optionalNumber(params.vitals.temperatureValue);
  const temperatureCelsius =
    temperatureValue == null
      ? undefined
      : toCelsius(temperatureValue, params.vitals.temperatureUnit);
  const tobaccoChanged =
    !params.existingTobacco ||
    params.existingTobacco.smokingStatus !== params.tobacco.smokingStatus ||
    params.existingTobacco.smokelessTobaccoStatus !== params.tobacco.smokelessTobaccoStatus ||
    params.existingTobacco.passiveExposure !== params.tobacco.passiveExposure ||
    params.existingTobacco.readinessToQuit !== params.tobacco.readinessToQuit ||
    params.existingTobacco.counselingGiven !== params.tobacco.counselingGiven;

  const baseUpdatedAt = baseVersion(params.existingVitals);
  // One reading is sent as the BP fields alone; the server refuses a single-item list.
  const readings = (params.vitals.bpReadings?.length ?? 0) >= 2 ? params.vitals.bpReadings! : [];
  // The server takes a pulse for every reading or none, so a partial set is not sent.
  const pulseReadings = readings.every((reading) => reading.pulse != null)
    ? readings.map((reading) => reading.pulse!)
    : [];
  const fullVitalsRecord: VitalsRecord = {
    id: params.vitalsId,
    clinicId: params.clinicId,
    encounterId: params.encounterId,
    systolicBp: optionalNumber(params.vitals.systolicBp) ?? undefined,
    diastolicBp: optionalNumber(params.vitals.diastolicBp) ?? undefined,
    bpSystolicReadings: readings.map((reading) => reading.systolic),
    bpDiastolicReadings: readings.map((reading) => reading.diastolic),
    pulseReadings,
    bpSite: params.vitals.bpSite || undefined,
    bpSiteOther: params.vitals.bpSiteOther.trim() || undefined,
    patientPosition: params.vitals.patientPosition || undefined,
    patientPositionOther: params.vitals.patientPositionOther.trim() || undefined,
    cuffSize: params.vitals.cuffSize || undefined,
    cuffSizeOther: params.vitals.cuffSizeOther.trim() || undefined,
    pulseBpm: optionalNumber(params.vitals.pulseBpm) ?? undefined,
    temperatureCelsius,
    temperatureSource: params.vitals.temperatureSource || undefined,
    temperatureSourceOther: params.vitals.temperatureSourceOther.trim() || undefined,
    respiratoryRate: optionalNumber(params.vitals.respiratoryRate) ?? undefined,
    spo2Percent: optionalNumber(params.vitals.spo2Percent) ?? undefined,
    weightKg: vitalsWeightKg(params.vitals) ?? undefined,
    heightCm: vitalsHeightCm(params.vitals) ?? undefined,
    bmi: derivedBmi(params.vitals) ?? undefined,
    waistCm: optionalNumber(params.vitals.waist ?? '') ?? undefined,
    bpLastChecked: params.vitals.bpLastChecked || undefined,
    notes: params.vitals.notes.trim() || undefined,
    createdAt: params.existingVitals?.createdAt ?? now,
    updatedAt: now,
    baseUpdatedAt,
  };
  const tobaccoRecord: TobaccoScreeningRecord = {
    id: params.tobaccoScreeningId,
    clinicId: params.clinicId,
    encounterId: params.encounterId,
    ...params.tobacco,
    reviewedByUserId:
      !params.markTobaccoReviewed && !tobaccoChanged
        ? params.existingTobacco?.reviewedByUserId
        : undefined,
    reviewedAt:
      !params.markTobaccoReviewed && !tobaccoChanged
        ? params.existingTobacco?.reviewedAt
        : undefined,
    reviewPending: params.markTobaccoReviewed === true,
    createdAt: params.existingTobacco?.createdAt ?? now,
    updatedAt: now,
  };
  const vitalsPayload: Record<string, unknown> = {
    systolicBp: optionalNumber(params.vitals.systolicBp),
    diastolicBp: optionalNumber(params.vitals.diastolicBp),
    bpSystolicReadings: readings.map((reading) => reading.systolic),
    bpDiastolicReadings: readings.map((reading) => reading.diastolic),
    pulseReadings,
    bpSite: params.vitals.bpSite || null,
    bpSiteOther: params.vitals.bpSiteOther.trim() || null,
    patientPosition: params.vitals.patientPosition || null,
    patientPositionOther: params.vitals.patientPositionOther.trim() || null,
    cuffSize: params.vitals.cuffSize || null,
    cuffSizeOther: params.vitals.cuffSizeOther.trim() || null,
    pulseBpm: optionalNumber(params.vitals.pulseBpm),
    temperatureValue,
    // The unit is meaningless without a reading, and the server requires temperature
    // value, unit, and source to be all present or all absent. Sending the form's
    // default unit alongside an empty temperature produced a mutation the server
    // rejected on every retry, which left the outbox permanently undrainable.
    temperatureUnit: temperatureValue == null ? null : params.vitals.temperatureUnit,
    temperatureSource: params.vitals.temperatureSource || null,
    temperatureSourceOther: params.vitals.temperatureSourceOther.trim() || null,
    respiratoryRate: optionalNumber(params.vitals.respiratoryRate),
    spo2Percent: optionalNumber(params.vitals.spo2Percent),
    // Stored units only: lb and ft/in never reach the outbox.
    weightKg: vitalsWeightKg(params.vitals),
    heightCm: vitalsHeightCm(params.vitals),
    waistCm: optionalNumber(params.vitals.waist ?? ''),
    bpLastChecked: params.vitals.bpLastChecked || null,
    notes: params.vitals.notes.trim() || null,
  };
  const vitalsRecord = sections
    ? mergeSections(params.existingVitals, fullVitalsRecord, sections)
    : fullVitalsRecord;
  const outbox = buildOutboxMutation({
    clinicId: params.clinicId,
    entityType: 'encounter_vitals_bundle',
    entityId: params.vitalsId,
    operation: SYNC_OPERATION.UPSERT,
    payloadJson: sections
      ? {
          schemaVersion: 2,
          baseUpdatedAt,
          sections,
          encounterId: params.encounterId,
          vitalsId: params.vitalsId,
          vitals: pickSectionInput(vitalsPayload, sections),
        }
      : {
          schemaVersion: 1,
          baseUpdatedAt,
          encounterId: params.encounterId,
          vitalsId: params.vitalsId,
          tobaccoScreeningId: params.tobaccoScreeningId,
          vitals: vitalsPayload,
          tobacco: params.tobacco,
          markTobaccoReviewed: params.markTobaccoReviewed === true,
        },
  });

  if (sections) {
    await db.transaction('rw', db.vitals, db.outbox, async () => {
      await db.vitals.put(vitalsRecord);
      await db.outbox.add(outbox);
    });
    return { errors: {}, vitalsRecord, tobaccoRecord: null, outbox };
  }

  await db.transaction('rw', db.vitals, db.tobacco_screenings, db.outbox, async () => {
    await db.vitals.put(vitalsRecord);
    await db.tobacco_screenings.put(tobaccoRecord);
    await db.outbox.add(outbox);
  });
  return { errors: {}, vitalsRecord, tobaccoRecord, outbox };
}

function pickSectionErrors(
  errors: ClinicalFieldErrors,
  sections: VitalsSection[],
): ClinicalFieldErrors {
  const allowed = new Set<string>(
    sections.flatMap((section) => [
      ...VITALS_SECTION_INPUT_FIELDS[section],
      // The form's own names for what it sends as weightKg and heightCm.
      ...(section === 'anthropometry' ? ['weight', 'height', 'waist'] : []),
    ]),
  );
  return Object.fromEntries(Object.entries(errors).filter(([field]) => allowed.has(field)));
}

function pickSectionInput(
  vitals: Record<string, unknown>,
  sections: VitalsSection[],
): Record<string, unknown> {
  const allowed = new Set<string>(
    sections.flatMap((section) => VITALS_SECTION_INPUT_FIELDS[section]),
  );
  // The server derives BMI; sending it in a sectioned bundle would only be ignored.
  allowed.delete('bmi');
  return Object.fromEntries(Object.entries(vitals).filter(([field]) => allowed.has(field)));
}

/** The local copy after a sectioned save: the stored row with only the saved groups replaced. */
function mergeSections(
  existing: VitalsRecord | null | undefined,
  saved: VitalsRecord,
  sections: VitalsSection[],
): VitalsRecord {
  const merged: Record<string, unknown> = { ...(existing ?? {}), ...pickIdentity(saved) };
  for (const section of sections) {
    for (const field of VITALS_SECTION_FIELDS[section]) {
      merged[field] = saved[field as keyof VitalsRecord];
    }
  }
  return merged as unknown as VitalsRecord;
}

function pickIdentity(record: VitalsRecord) {
  return {
    id: record.id,
    clinicId: record.clinicId,
    encounterId: record.encounterId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    baseUpdatedAt: record.baseUpdatedAt,
  };
}
