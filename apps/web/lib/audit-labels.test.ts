import { auditActionLabel } from './audit-labels';

test.each([
  ['STATION.CLAIM', 'Patient taken at a station'],
  ['ENCOUNTER.SUBMIT_FOR_REVIEW', 'Visit sent for review'],
  ['CONSENT.REVOKE', 'Consent revoked'],
  ['PATIENT_MERGE.CREATE', 'Patient merge created'],
  ['TOBACCO_SCREENING.UPSERT', 'Tobacco screening saved'],
  ['FOLLOW_UP_TIER_CHANGED', 'Follow up tier changed'],
  ['REMINDER.SEND_FAILED', 'Reminder send failed'],
])('%s reads as "%s"', (code, label) => {
  expect(auditActionLabel(code)).toBe(label);
});
