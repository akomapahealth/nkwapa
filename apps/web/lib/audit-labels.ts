/**
 * Plain-language names for audit action codes. The code stays on screen beside the label, since
 * it is what filters and support use; the label is what a director reads.
 */
const OVERRIDES: Record<string, string> = {
  'STATION.CLAIM': 'Patient taken at a station',
  'STATION.COMPLETE': 'Station stop completed',
  'STATION.CANCEL': 'Station stop cancelled',
  'STATION.RELEASE': 'Patient put back in the queue',
  'VITALS.CREATE': 'Vitals recorded',
  'VITALS.UPSERT': 'Vitals saved',
  'CHECKIN.CLINIC_CLOSE': 'Check-in closed at day end',
  'SHIFT.CHECKIN': 'Shift started',
  'SHIFT.CHECKOUT': 'Shift ended',
  'ENCOUNTER.SUBMIT_FOR_REVIEW': 'Visit sent for review',
  'ENCOUNTER.REVIEW': 'Visit reviewed',
  'ENCOUNTER.FINALIZE': 'Visit finalized',
  'CHAT.CONVERSATION.CREATE': 'Chat conversation started',
  'STATION.QUEUE': 'Patient queued at a station',
  'STATION.SKIP': 'Station stop skipped',
  'PATIENT.PORTAL.CLAIM': 'Patient portal account claimed',
  'PATIENT.PORTAL.INVITE': 'Patient portal invite sent',
  'MEDICAL_HISTORY.NKA_RETIRE': 'No-known-allergies entry cleared',
  'USER.NAME.KEYCLOAK_SYNC': 'User name synced from sign-in',
  'APPT.NO_SHOW': 'Appointment marked no-show',
};

const PAST: Record<string, string> = {
  CREATE: 'created',
  UPDATE: 'updated',
  UPSERT: 'saved',
  DELETE: 'deleted',
  REMOVE: 'removed',
  CANCEL: 'cancelled',
  REVOKE: 'revoked',
  REVOKE_ALL: 'all revoked',
  GRANT: 'granted',
  ACCEPT: 'accepted',
  REJECT: 'rejected',
  RESEND: 'resent',
  COMPLETE: 'completed',
  CLAIM: 'taken',
  SKIP: 'skipped',
  REVIEW: 'reviewed',
  VIEW: 'viewed',
  SUBMIT: 'submitted',
  START: 'started',
  RETRY: 'retried',
  RESPOND: 'answered',
  RESOLVE: 'resolved',
  RESCHEDULE: 'rescheduled',
  REQUEST: 'requested',
  REORDER: 'reordered',
  RENAME: 'renamed',
  RELEASE: 'released',
  REASSIGN: 'reassigned',
  REACTIVATE: 'reactivated',
  DEACTIVATE: 'deactivated',
  QUEUE: 'queued',
  FINALIZE: 'finalized',
  CLOSE: 'closed',
  MERGE: 'merged',
  EXPORT: 'exported',
  CONFIRM: 'confirmed',
  LEAVE: 'left',
  PARTICIPANT_ADD: 'participant added',
  START_INTAKE: 'intake started',
  ADDENDUM: 'addendum added',
  CLINICIAN_PLAN: 'clinician plan saved',
  GLUCOSE_READING: 'glucose reading saved',
  REVISE: 'revised',
  MEDICATION_CREATE: 'medication added',
  ISSUE: 'issued',
  NATIONAL_ID_CHANGE: 'national ID changed',
  EXPIRE: 'expired',
  RENEWAL_REQUEST: 'renewal requested',
  LINK: 'linked',
  DELIVERY_UPDATE: 'delivery updated',
  SUPPRESS: 'suppressed',
  APPROVE: 'approved',
  DOWNLOAD: 'downloaded',
  FAIL: 'failed',
  CLEAR: 'cleared',
  ASSIGN: 'assigned',
  OVERRIDE: 'overridden',
  MOVE: 'moved',
  CORRECT: 'corrected',
  DISABLE: 'disabled',
};

const NOUNS: Record<string, string> = {
  APPT: 'appointment',
  CHECKIN: 'check-in',
  MFA: 'two-step sign-in',
};
const words = (part: string) => NOUNS[part] ?? part.toLowerCase().replace(/_/g, ' ');

/** "ENCOUNTER.SUBMIT_FOR_REVIEW" -> "Visit sent for review"; "CONSENT.REVOKE" -> "Consent revoked". */
export function auditActionLabel(code: string): string {
  if (OVERRIDES[code]) return OVERRIDES[code];
  const parts = code.split('.');
  const verb = parts.length > 1 ? parts[parts.length - 1] : null;
  const subject = (verb ? parts.slice(0, -1) : parts).map(words).join(' ');
  const text = verb ? `${subject} ${PAST[verb] ?? words(verb)}` : subject;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
