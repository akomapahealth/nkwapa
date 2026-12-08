import Dexie, { type Table } from 'dexie';
import {
  REVISION_PARENTS,
  deviceIdSetting,
  migrateLegacyPulse,
  stampRevisionClinic,
} from './db-migrations';
import type { OfflineSessionStamp } from '@nkwapa/db/offline-grant';
import type { SealedBlob } from './offline-session/keys';
import type { PasskeyUnlock } from './offline-session/webauthn';
import { atRestMiddleware, setAtRestRequired, startAtRestSealing } from './offline-session/at-rest';
import { isWebFeatureEnabled } from './feature-flags';

export interface PatientRecord {
  id: string;
  primaryClinicId: string;
  patientCode: string;
  firstName: string;
  /** Absent on a record cached before #342. */
  middleName?: string | null;
  lastName: string;
  dob?: string;
  sex?: string;
  phoneE164?: string;
  altContactName?: string | null;
  altPhoneE164?: string | null;
  email?: string;
  nationalIdType?: string;
  // The ciphertext and its hash are deliberately absent: only the server can decrypt one and
  // nothing on the client ever read either, so they are not synced or stored on the device.
  // The last four digits are shown when confirming a patient's identity.
  nationalIdLast4?: string;
  // Residential location (see @nkwapa/db residential-location helpers).
  residentialLocationStatus?: string;
  residentialRegion?: string | null;
  residentialDistrict?: string | null;
  residentialCommunity?: string | null;
  residentialAddressNote?: string | null;
  residentialDigitalAddress?: string | null;
  residentialLandmark?: string | null;
  // Decimal columns: strings from the sync projection, numbers from a local edit.
  residentialLatitude?: number | string | null;
  residentialLongitude?: number | string | null;
  residentialPositionSource?: string | null;
  residentialPositionAccuracyM?: number | null;
  residentialPositionCapturedAt?: string | null;
  createdByUserId?: string;
  createdAt?: string;
  updatedAt?: string;
  /** A training chart (2026-11-21); every staff member sees a Demo tag. */
  isDemo?: boolean;
}

export interface EncounterRecord {
  id: string;
  clinicId: string;
  patientId: string;
  status?: string;
  createdByUserId?: string;
  preceptorReviewedById?: string;
  doctorFinalizedById?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface VitalsRecord {
  id: string;
  clinicId: string;
  encounterId: string;
  systolicBp?: number;
  diastolicBp?: number;
  /** The 2-3 readings of one sitting; systolicBp/diastolicBp hold their average. */
  bpSystolicReadings?: number[];
  bpDiastolicReadings?: number[];
  /** One pulse per BP reading, or none; pulseBpm holds their average. */
  pulseReadings?: number[];
  /** @deprecated Migrated to pulseBpm in Dexie v4. */
  heartRate?: number;
  pulseBpm?: number;
  bpSite?: string;
  bpSiteOther?: string;
  patientPosition?: string;
  patientPositionOther?: string;
  cuffSize?: string;
  cuffSizeOther?: string;
  temperatureCelsius?: number;
  temperatureSource?: string;
  temperatureSourceOther?: string;
  respiratoryRate?: number;
  spo2Percent?: number;
  weightKg?: number;
  heightCm?: number;
  waistCm?: number;
  bpLastChecked?: string;
  bmi?: number;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  /** Server `updatedAt` this device's unsynced edit started from; see lib/encounter-record.ts. */
  baseUpdatedAt?: string;
}

export interface TobaccoScreeningRecord {
  id: string;
  clinicId: string;
  encounterId: string;
  smokingStatus: string;
  smokelessTobaccoStatus: string;
  passiveExposure: string;
  readinessToQuit: string;
  counselingGiven: string;
  reviewedByUserId?: string;
  reviewedAt?: string;
  reviewPending?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface DiabetesScreeningRecord {
  id: string;
  clinicId: string;
  encounterId: string;
  glucoseMgDl?: number;
  glucoseType?: string;
  hba1cPercent?: number;
  hoursSinceMeal?: number;
  glucoseLastChecked?: string;
  symptoms?: import('@nkwapa/db/diabetes-screening').DiabetesSymptom[];
  symptomsJson?: string;
  legacySymptomsUnmapped?: boolean;
  notes?: string;
  collectedAt?: string;
  authoredByUserId?: string;
  authoredBy?: { id: string; displayName: string };
  encounterStatus?: string;
  createdAt?: string;
  updatedAt?: string;
  /** Server `updatedAt` this device's unsynced edit started from; see lib/encounter-record.ts. */
  baseUpdatedAt?: string;
  // Guided interview (#114).
  diabetesStatus?: string;
  diabetesType?: string;
  yearDiagnosed?: number | null;
  yearDiagnosedUnknown?: boolean;
  mainConcern?: string;
  mainConcernOther?: string | null;
  hba1cStatus?: string;
  hba1cMeasuredOn?: string | null;
  homeGlucoseMonitoring?: string;
  homeGlucoseLowMgDl?: number | null;
  homeGlucoseHighMgDl?: number | null;
  /** Right now, as opposed to `symptoms`, which asks about the past month. */
  urgentSymptoms?: string[];
  urgentReviewRequired?: boolean;
  urgentReviewReasons?: string[];
  /** Cached so the interview can show the threshold result offline; the server recomputes. */
  derivedSuspicion?: string;
  nutrition?: Record<string, unknown> | null;
  phq2Interest?: string;
  phq2Mood?: string;
  phq2Total?: number | null;
  phq2Positive?: boolean;
  distressOverwhelmed?: string;
  distressFailing?: string;
  distressPositive?: boolean;
  eyeExam?: string;
  footExam?: string;
  kidneyTesting?: string;
  // Date-only strings (YYYY-MM-DD), and optional even when the screening is COMPLETED.
  eyeExamCompletedOn?: string | null;
  footExamCompletedOn?: string | null;
  kidneyTestingCompletedOn?: string | null;
  bpCheckedToday?: string;
  currentFootWound?: string;
  volunteerActions?: Record<string, unknown> | null;
  clinicianReviewRequested?: boolean;
  reviewReasons?: string[];
  reviewReasonOther?: string | null;

  /*
    The supervising clinician plan is deliberately absent, as on the hypertension record.
    `SYNC_DIABETES_SCREENING_WITHHELD` keeps it out of the pull; declaring the fields here would
    invite a future `put` that writes them locally anyway.
  */
}

export interface HypertensionAssessmentRecord {
  id: string;
  clinicId: string;
  encounterId: string;
  classification?: string;
  /**
   * What the thresholds say about this encounter's vitals, recomputed server-side on every write.
   * Cached so the interview can show a volunteer what the reading implies while offline.
   */
  derivedClassification?: string;
  classificationOverridden?: boolean;
  suspected?: boolean;
  confirmed?: boolean;

  hypertensionStatus?: string;
  yearDiagnosed?: number | null;
  yearDiagnosedUnknown?: boolean;
  mainConcern?: string;
  mainConcernOther?: string | null;
  usualCareFacility?: string | null;
  usualCareFacilityStatus?: string;

  repeatPerformed?: string;
  repeatSystolicBp?: number | null;
  repeatDiastolicBp?: number | null;
  repeatPosition?: string | null;
  repeatCuffSize?: string | null;
  repeatPromptShown?: boolean;
  homeMonitorStatus?: string;
  homeCheckFrequency?: string;
  homeSystolicAvg?: number | null;
  homeDiastolicAvg?: number | null;
  homeReadingsUnknown?: boolean;
  homeReadingSource?: string;

  currentSymptoms?: string[];
  urgentReviewRequired?: boolean;
  urgentReviewReasons?: string[];

  medicationReminderStrategies?: string[];
  reminderStrategyOther?: string | null;
  contributingSubstances?: string[];
  substanceDetails?: Record<string, unknown> | null;
  lifestyle?: Record<string, unknown> | null;

  relevantConditions?: string[];
  pregnantNow?: string;
  planningPregnancy?: string;

  kidneyFunctionTesting?: string;
  urineProteinTesting?: string;
  cholesterolTesting?: string;
  ecgCompleted?: string;
  // Date-only strings (YYYY-MM-DD), and optional even when the screening is COMPLETED.
  kidneyFunctionTestingCompletedOn?: string | null;
  urineProteinTestingCompletedOn?: string | null;
  cholesterolTestingCompletedOn?: string | null;
  ecgCompletedOn?: string | null;
  statinUse?: string;
  aspirinUse?: string;

  volunteerActions?: Record<string, unknown> | null;
  clinicianReviewRequested?: boolean;
  reviewReasons?: string[];
  reviewReasonOther?: string | null;

  /*
    The supervising clinician plan is deliberately absent.

    `SYNC_HYPERTENSION_ASSESSMENT_WITHHELD` keeps it out of the pull, because IndexedDB is readable
    in devtools and caching it would put a doctor-only plan on every volunteer's laptop. Declaring
    the fields here would invite a future `put` that writes them locally anyway.
  */

  notes?: string;
  collectedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  /** Server `updatedAt` this device's unsynced edit started from; see lib/encounter-record.ts. */
  baseUpdatedAt?: string;
}

export interface CarePlanRecord {
  id: string;
  clinicId: string;
  encounterId: string;
  counselingGiven?: boolean;
  medicationPrescribed?: boolean;
  followUpDate?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PatientConsentRecord {
  id: string;
  patientId: string;
  clinicId: string;
  consentType?: string;
  status?: string;
  consentVersion?: string;
  consentTextSnapshot?: string;
  grantedAt?: string;
  revokedAt?: string;
  recordedByUserId?: string;
  witnessName?: string;
  witnessPhoneE164?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PrescriptionRecord {
  id: string;
  clinicId: string;
  encounterId: string;
  drugId: string;
  dosage?: string;
  frequency?: string;
  duration?: string;
  quantity?: number;
  instructions?: string;
  prescribedByUserId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface MedicalHistoryRecord {
  id: string;
  clinicId: string;
  patientId: string;
  category: string;
  currentRevisionId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface MedicalHistoryRevisionRecord {
  id: string;
  recordId: string;
  /** Its record's clinic, stamped on the device: the key it is encrypted under (#207). */
  clinicId?: string;
  revisionNumber: number;
  status: string;
  onsetDate?: string;
  occurrenceDate?: string;
  resolvedDate?: string;
  detailsSchemaVersion: number;
  details: Record<string, unknown>;
  notes?: string;
  sourceEncounterId?: string;
  authoredByUserId: string;
  createdAt?: string;
}

export interface PatientMedicationRecord {
  id: string;
  clinicId: string;
  patientId: string;
  currentRevisionId?: string;
  recordedByUserId: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PatientMedicationRevisionRecord {
  id: string;
  recordId: string;
  /** Its record's clinic, stamped on the device: the key it is encrypted under (#207). */
  clinicId?: string;
  revisionNumber: number;
  medicationName: string;
  drugId?: string | null;
  strength?: string | null;
  dose?: string | null;
  doseUnit?: string | null;
  route?: string | null;
  frequency?: string | null;
  duration?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  indication?: string | null;
  status: string;
  notes?: string | null;
  sourceEncounterId?: string | null;
  sourceType: string;
  authoredByUserId: string;
  reconciledByUserId?: string | null;
  lastReconciledAt?: string | null;
  createdAt?: string;
}

/**
 * One condition's adherence answers for one encounter.
 *
 * Stored as a set rather than a row per medication, because that is the shape the server writes
 * and the outbox replays: removing a medication from the reconciled list has to remove its
 * observation, and nothing in a per-row local table would say so. The pull regroups the server's
 * per-medication rows back into this.
 */
export interface MedicationAdherenceSetRecord {
  id: string;
  clinicId: string;
  encounterId: string;
  context: string;
  entries: MedicationAdherenceEntryRecord[];
  createdAt?: string;
  updatedAt?: string;
}

export interface MedicationAdherenceEntryRecord {
  medicationRecordId: string;
  observedRevisionId: string;
  tookToday: string;
  dosesMissed7d: string;
  takingAsPrescribed: string;
  supplyRemaining: string;
  problems: string[];
  problemsOther: string | null;
}

export interface MedicationReconciliationEventRecord {
  id: string;
  clinicId: string;
  patientId: string;
  outcome: string;
  sourceEncounterId?: string;
  reconciledByUserId: string;
  notes?: string;
  createdAt?: string;
}

export interface PatientPharmacyRecord {
  id: string;
  clinicId: string;
  patientId: string;
  currentRevisionId?: string;
  recordedByUserId: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PatientPharmacyRevisionRecord {
  id: string;
  recordId: string;
  /** Its record's clinic, stamped on the device: the key it is encrypted under (#207). */
  clinicId?: string;
  revisionNumber: number;
  name: string;
  phoneE164?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  countryCode?: string | null;
  addressText?: string | null;
  notes?: string | null;
  authoredByUserId: string;
  createdAt?: string;
}

export interface PatientPharmacyPreferenceRecord {
  id: string;
  clinicId: string;
  patientId: string;
  pharmacyRecordId: string;
  effectiveFrom: string;
  effectiveTo?: string;
  notes?: string;
  setByUserId: string;
  endedByUserId?: string;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Where a queued change stands.
 *
 * - `pending`: not yet sent, or sent and waiting on the next pass.
 * - `retrying`: the server refused it for a reason that may clear by itself, so it is re-sent.
 * - `blocked`: the server refused it for a reason a replay cannot fix. It is kept, never re-sent
 *   automatically, and waits for the clinician to retry, open the record, or discard it.
 *
 * None of these fields are indexed, so adding them needed no schema version: a row written before
 * they existed simply reads as `pending`.
 */
export type OutboxSyncState = 'pending' | 'retrying' | 'blocked';

/** The server's last answer for a queued change, kept verbatim for the support view. */
export interface OutboxFailure {
  status: string;
  conflictType?: string;
  conflictDetails?: Record<string, unknown>;
  retryable?: boolean;
  at: string;
}

/**
 * What a queued change is about, in words a person recognises, for showing it before it syncs.
 *
 * Device-only: it is never sent, because the server validates the payload strictly and has its
 * own copy of every name. A patient check-in carries the chart code and name here so the Today
 * board can list the arrival while offline, even for a chart this device never pulled.
 */
export interface OutboxLocalContext {
  patientCode?: string;
  patientName?: string;
  /** Who queued the change. Devices are shared on a clinic floor; a queued shift is one person's. */
  actorUserId?: string;
  actorName?: string;
}

export interface OutboxRecord {
  id: string;
  clinicId: string;
  entityType: string;
  entityId: string;
  operation: string;
  payloadJson: string;
  idempotencyKey: string;
  createdAt: string;
  localContext?: OutboxLocalContext;
  /**
   * The account that queued the change (#162). Only that account ever sends it: on a shared clinic
   * laptop, a change sent under the next account's token would be audited as theirs. Absent on rows
   * queued before owners were recorded; those are held until someone explicitly claims them.
   */
  ownerUserId?: string;
  /**
   * The clinic's name when the change was queued (#163). A clinic this account later loses no
   * longer appears in bootstrap, so this is the only way the sync center can still name it.
   */
  clinicName?: string;
  /** Shown to other accounts on the device, so they know whose held change it is. */
  ownerName?: string;
  syncState?: OutboxSyncState;
  attempts?: number;
  lastAttemptAt?: string;
  lastFailure?: OutboxFailure;
  /**
   * Set when the change was recorded in an offline session (#207). Sent with the push, so the
   * server can refuse it under a revoked or expired grant and record it with the audit.
   */
  offlineSession?: OfflineSessionStamp;
}

/**
 * A staff member who can resume an offline session on this device (#207). One row per person.
 *
 * Only what the choose-who-you-are screen needs before unlocking is in the clear: the name, which
 * staff on a clinic device are not secret, and the expiry, so an expired grant is never offered.
 * The signed grant itself is sealed under the person's data key, and the data key exists here only
 * wrapped by their PIN or passkey. Deleting this row never touches their queued changes.
 */
export interface OfflineIdentityRecord {
  userId: string;
  displayName: string;
  grantId: string;
  /** A copy for display; the signed expiry inside `sealedGrant` is the one checked on unlock. */
  expiresAt: string;
  /** `{ grant, keys }` sealed under the data key. */
  sealedGrant: SealedBlob;
  pin?: { salt: string; iterations: number; wrappedKey: SealedBlob };
  passkey?: PasskeyUnlock & { wrappedKey: SealedBlob };
  /** Wrong unlocks since the last right one. At five the row is deleted. */
  failedAttempts: number;
  lastRefreshedAt: string;
  createdAt: string;
}

/** Small per-browser-profile settings. `deviceId` identifies this device to the API, not a person. */
export interface DeviceSettingRecord {
  key: string;
  value: string;
}

export interface SyncStateRecord {
  clinicId: string;
  cursor: string;
  updatedAt: string;
}

/**
 * The clinic-operations views a device keeps its last good copy of.
 *
 * One kind per data shape: two screens that cache different shapes under one kind overwrite each
 * other's copy, and the next screen to read it renders the wrong shape (#197). `station-board` is
 * the manager's bare board on /today; `station-workspace` is the board plus shifts on /stations.
 */
export type OpsCacheKind =
  | 'today-board'
  | 'my-assigned'
  | 'station-board'
  | 'station-workspace'
  | 'dashboard-shifts'
  // Open follow-up contacts due within the week, with what the record sheet needs (#338).
  | 'follow-up-due'
  // The visit this device holds, so it reopens without a connection (#423).
  | 'station-visit'
  // Answers typed at that visit and not yet saved, so a reload or a crash does not lose them.
  | 'station-draft';

/**
 * The last copy of a clinic-operations view this device loaded, so it still renders offline.
 *
 * One row per clinic and view, replaced on every successful load, so the store never grows past a
 * handful of rows and never holds more than one day of a clinic's floor.
 */
export interface OpsCacheRecord<T = unknown> {
  /** `${clinicId}|${kind}`. */
  key: string;
  clinicId: string;
  kind: OpsCacheKind;
  /** The clinic day the copy is for, `YYYY-MM-DD`. */
  date: string;
  data: T;
  updatedAt: string;
}

/** The patient-portal reads a device keeps its last good copy of (#18). */
export type PortalCacheView = 'overview' | 'health' | 'appointments';

/**
 * The last copy of a patient's own portal view, so recent history survives a dropped connection.
 *
 * Keyed by the signed-in account, never by clinic alone: a family phone is a shared device, and
 * the only safe answer to "whose copy is this?" is one the key itself gives. Rows are replaced on
 * every successful load, expire after a week, and are cleared on sign-out and on account change.
 * Nothing here is ever written by a write action; portal writes stay online-only.
 */
export interface PortalCacheRecord<T = unknown> {
  /** `${userId}|${clinicId}|${view}|${variant}`. */
  key: string;
  userId: string;
  clinicId: string;
  /**
   * The patient record the copy belongs to, as the server reported it. Null when the view held no
   * row naming one (an empty appointment list); the account in `userId` is what scopes the copy.
   */
  patientId: string | null;
  view: PortalCacheView;
  /** What else shapes the view, e.g. the Health time window. Empty when nothing does. */
  variant: string;
  data: T;
  updatedAt: string;
}

export class NkwapaDb extends Dexie {
  patients!: Table<PatientRecord, string>;
  encounters!: Table<EncounterRecord, string>;
  vitals!: Table<VitalsRecord, string>;
  tobacco_screenings!: Table<TobaccoScreeningRecord, string>;
  diabetes_screenings!: Table<DiabetesScreeningRecord, string>;
  hypertension_assessments!: Table<HypertensionAssessmentRecord, string>;
  care_plans!: Table<CarePlanRecord, string>;
  patient_consents!: Table<PatientConsentRecord, string>;
  prescriptions!: Table<PrescriptionRecord, string>;
  medical_history_records!: Table<MedicalHistoryRecord, string>;
  medical_history_revisions!: Table<MedicalHistoryRevisionRecord, string>;
  patient_medication_records!: Table<PatientMedicationRecord, string>;
  patient_medication_revisions!: Table<PatientMedicationRevisionRecord, string>;
  medication_reconciliation_events!: Table<MedicationReconciliationEventRecord, string>;
  medication_adherence!: Table<MedicationAdherenceSetRecord, string>;
  patient_pharmacy_records!: Table<PatientPharmacyRecord, string>;
  patient_pharmacy_revisions!: Table<PatientPharmacyRevisionRecord, string>;
  patient_pharmacy_preferences!: Table<PatientPharmacyPreferenceRecord, string>;
  outbox!: Table<OutboxRecord, string>;
  sync_state!: Table<SyncStateRecord, string>;
  ops_cache!: Table<OpsCacheRecord, string>;
  portal_cache!: Table<PortalCacheRecord, string>;
  offline_identity!: Table<OfflineIdentityRecord, string>;
  device_settings!: Table<DeviceSettingRecord, string>;

  constructor() {
    super('NkwapaDb');
    this.version(1).stores({
      patients: 'id, primaryClinicId, updatedAt, nationalIdHash',
      encounters: 'id, clinicId, patientId, updatedAt',
      vitals: 'id, clinicId, encounterId, updatedAt',
      diabetes_screenings: 'id, clinicId, encounterId, updatedAt',
      hypertension_assessments: 'id, clinicId, encounterId, updatedAt',
      care_plans: 'id, clinicId, encounterId, updatedAt',
      patient_consents: 'id, patientId, clinicId, updatedAt',
      outbox: 'id, clinicId, createdAt, idempotencyKey',
      sync_state: 'clinicId',
    });
    this.version(2).stores({
      prescriptions: 'id, clinicId, encounterId, updatedAt',
    });
    this.version(3).stores({
      medical_history_records: 'id, clinicId, patientId, category, updatedAt',
      medical_history_revisions: 'id, recordId, status, createdAt',
    });
    this.version(4)
      .stores({
        tobacco_screenings: 'id, clinicId, encounterId, reviewedAt, updatedAt',
      })
      .upgrade(async (transaction) => {
        await transaction
          .table<VitalsRecord, string>('vitals')
          .toCollection()
          .modify(migrateLegacyPulse);
      });
    this.version(5).stores({
      patient_medication_records: 'id, clinicId, patientId, updatedAt',
      patient_medication_revisions: 'id, recordId, status, createdAt',
      medication_reconciliation_events: 'id, clinicId, patientId, createdAt',
      patient_pharmacy_records: 'id, clinicId, patientId, updatedAt',
      patient_pharmacy_revisions: 'id, recordId, createdAt',
      patient_pharmacy_preferences:
        'id, clinicId, patientId, pharmacyRecordId, effectiveTo, updatedAt',
    });
    this.version(6)
      .stores({
        diabetes_screenings: 'id, clinicId, encounterId, collectedAt, updatedAt',
      })
      .upgrade(async (transaction) => {
        const { migrateLegacyDiabetesScreening } = await import('./db-migrations');
        await transaction
          .table<DiabetesScreeningRecord, string>('diabetes_screenings')
          .toCollection()
          .modify(migrateLegacyDiabetesScreening);
      });
    // v7 indexes the residential region for offline registry filtering. New
    // non-indexed location fields need no migration; existing rows resync.
    this.version(7).stores({
      patients: 'id, primaryClinicId, updatedAt, nationalIdHash, residentialRegion',
    });
    // v8 stops keeping the encrypted national id on the device. Neither the ciphertext nor its
    // hash was ever read by the client, and the server stopped sending them in the same release,
    // so a resync cannot reintroduce them. Dropping nationalIdHash from the index list removes
    // the index; the remaining indexes must be restated for Dexie to keep them.
    this.version(8)
      .stores({
        patients: 'id, primaryClinicId, updatedAt, residentialRegion',
      })
      .upgrade(async (transaction) => {
        const { stripStoredNationalIdSecrets } = await import('./db-migrations');
        await transaction
          .table<PatientRecord, string>('patients')
          .toCollection()
          .modify(stripStoredNationalIdSecrets);
      });

    /*
      v9 widens the hypertension record for the guided interview (#114).

      `collectedAt` joins the index list so the interview's longitudinal history can order rows the
      way the server does. The upgrade fills the new fields rather than leaving them undefined,
      because an unanswered question and an answered "no" have to stay distinguishable -- an old
      row rehydrated without this reads as a patient who denied every symptom.
    */
    this.version(9)
      .stores({
        hypertension_assessments: 'id, clinicId, encounterId, collectedAt, updatedAt',
      })
      .upgrade(async (transaction) => {
        const { migrateLegacyHypertensionAssessment } = await import('./db-migrations');
        await transaction
          .table<HypertensionAssessmentRecord, string>('hypertension_assessments')
          .toCollection()
          .modify(migrateLegacyHypertensionAssessment);
      });

    /*
      v10 widens the diabetes record for the guided interview (#114).

      No index changes, so this is a data-only upgrade: the new fields get their unanswered values
      so a row written before the interview does not rehydrate as a patient who denied every
      symptom. `derivedSuspicion` is recomputed from the reading already on the row rather than
      left blank, so an offline chart is honest about history before the next sync.
    */
    this.version(10).upgrade(async (transaction) => {
      const { migrateLegacyDiabetesInterview } = await import('./db-migrations');
      await transaction
        .table<DiabetesScreeningRecord, string>('diabetes_screenings')
        .toCollection()
        .modify(migrateLegacyDiabetesInterview);
    });

    /*
      v11 adds per-encounter medication adherence (#114).

      A new store, so there is nothing to upgrade: a device that has never held adherence has
      nothing to rehydrate wrongly. `[encounterId+context]` is a compound index rather than two,
      because every read here asks the same question -- "this encounter's blood-pressure answers"
      -- and the local row is the whole set for that pair.
    */
    this.version(11).stores({
      medication_adherence: 'id, clinicId, encounterId, context, [encounterId+context], updatedAt',
    });
    /*
      v12 keeps the last loaded Today board and My assigned list per clinic (#17).

      A new store with nothing to migrate. It exists so the clinic floor still sees who is on duty
      and who is waiting when the connection drops; pending shift and check-in changes are drawn
      on top of it from the outbox, never written into it.
    */
    this.version(12).stores({
      ops_cache: 'key, clinicId, updatedAt',
    });
    /*
      v13 keeps a patient's last loaded portal history (#18).

      A new store with nothing to migrate. `userId` is indexed because every purge asks the same
      question -- "rows that are not this account's" -- and must answer it without reading data.
    */
    this.version(13).stores({
      portal_cache: 'key, userId, updatedAt',
    });
    /*
      v14 records which account queued each change (#162).

      Ops writes already carried their actor in `localContext`, so those rows get it as their owner.
      Every other row from before this version has no knowable owner and is left without one: it is
      held, never sent, until an account on the device explicitly claims or discards it.
    */
    this.version(14)
      .stores({
        outbox: 'id, clinicId, createdAt, idempotencyKey, ownerUserId',
      })
      .upgrade(async (transaction) => {
        await transaction
          .table<OutboxRecord, string>('outbox')
          .toCollection()
          .modify((row) => {
            if (!row.ownerUserId && row.localContext?.actorUserId) {
              row.ownerUserId = row.localContext.actorUserId;
              row.ownerName = row.localContext.actorName;
            }
          });
      });
    /*
      v15 adds offline session resume (#207): who may resume offline on this device, and the
      device's own id.

      Two new stores. The device id is seeded here so an existing profile has one from the moment
      it upgrades; a profile created at v15 gets one on first use. Queued changes are not touched:
      a payload written before this version stays as it is and is read as it is, and only changes
      queued by someone whose data key is loaded are sealed from now on.
    */
    this.version(15)
      .stores({
        offline_identity: 'userId',
        device_settings: 'key',
      })
      .upgrade(async (transaction) => {
        await transaction
          .table<DeviceSettingRecord, string>('device_settings')
          .put(deviceIdSetting());
      });
    /*
      Encryption at rest (#207). Every index that held a clinical value goes, because an index is
      stored in the clear: a patient's region, a history category, a revision status, when a
      screening was collected or reviewed, and which condition an adherence set is for. None was
      queried. Revisions get their record's clinic, since that names the key they are encrypted
      under.
    */
    this.version(16)
      .stores({
        patients: 'id, primaryClinicId, updatedAt',
        medical_history_records: 'id, clinicId, patientId, updatedAt',
        medical_history_revisions: 'id, recordId, createdAt',
        patient_medication_revisions: 'id, recordId, createdAt',
        tobacco_screenings: 'id, clinicId, encounterId, updatedAt',
        diabetes_screenings: 'id, clinicId, encounterId, updatedAt',
        hypertension_assessments: 'id, clinicId, encounterId, updatedAt',
        medication_adherence: 'id, clinicId, encounterId, updatedAt',
      })
      .upgrade(async (transaction) => {
        for (const [revisions, records] of REVISION_PARENTS) {
          const clinicOf = new Map(
            (await transaction.table(records).toArray()).map((row) => [row.id, row.clinicId]),
          );
          await transaction
            .table(revisions)
            .toCollection()
            .modify((row, ref) => {
              if (!stampRevisionClinic(row, clinicOf)) delete (ref as { value?: unknown }).value;
            });
        }
      });
    this.use(atRestMiddleware);
  }
}

export const db = new NkwapaDb();
if (typeof window !== 'undefined') {
  setAtRestRequired(isWebFeatureEnabled('offlineSession'));
  startAtRestSealing(db);
  // E2E builds only: specs read rows as the app sees them, since what is on disk is ciphertext.
  // Adds nothing to what devtools can reach in an unlocked session, and a locked one reads sealed.
  if (process.env.NEXT_PUBLIC_E2E_DB_HANDLE === 'true') {
    (window as unknown as { __nkwapaDb?: NkwapaDb }).__nkwapaDb = db;
  }
}
