export function parseFeatureFlag(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

const apiFeatureFlagReaders = {
  medicalHistory: () => process.env.FEATURE_MEDICAL_HISTORY_ENABLED,
  medicationReconciliation: () => process.env.FEATURE_MEDICATION_RECONCILIATION_ENABLED,
  clinicalNotes: () => process.env.FEATURE_CLINICAL_NOTES_ENABLED,
  guidedChronicTabs: () => process.env.FEATURE_GUIDED_CHRONIC_TABS_ENABLED,
  stationWorkflow: () => process.env.FEATURE_STATION_WORKFLOW_ENABLED,
  stationFocus: () => process.env.FEATURE_STATION_FOCUS_ENABLED,
  followUpStratification: () => process.env.FEATURE_FOLLOW_UP_STRATIFICATION_ENABLED,
  offlineSession: () => process.env.FEATURE_OFFLINE_SESSION_ENABLED,
} as const;

export type ApiFeatureFlag = keyof typeof apiFeatureFlagReaders;

export function isApiFeatureEnabled(flag: ApiFeatureFlag): boolean {
  return parseFeatureFlag(apiFeatureFlagReaders[flag]());
}
