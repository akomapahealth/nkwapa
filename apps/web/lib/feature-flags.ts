export function parseFeatureFlag(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

const webFeatureFlagReaders = {
  medicalHistory: () => process.env.NEXT_PUBLIC_FEATURE_MEDICAL_HISTORY_ENABLED,
  medicationReconciliation: () => process.env.NEXT_PUBLIC_FEATURE_MEDICATION_RECONCILIATION_ENABLED,
  clinicalNotes: () => process.env.NEXT_PUBLIC_FEATURE_CLINICAL_NOTES_ENABLED,
  guidedChronicTabs: () => process.env.NEXT_PUBLIC_FEATURE_GUIDED_CHRONIC_TABS_ENABLED,
  stationWorkflow: () => process.env.NEXT_PUBLIC_FEATURE_STATION_WORKFLOW_ENABLED,
  stationFocus: () => process.env.NEXT_PUBLIC_FEATURE_STATION_FOCUS_ENABLED,
  pwaInstall: () => process.env.NEXT_PUBLIC_FEATURE_PWA_INSTALL_ENABLED,
  followUpStratification: () => process.env.NEXT_PUBLIC_FEATURE_FOLLOW_UP_STRATIFICATION_ENABLED,
  offlineSession: () => process.env.NEXT_PUBLIC_FEATURE_OFFLINE_SESSION_ENABLED,
} as const;

export type WebFeatureFlag = keyof typeof webFeatureFlagReaders;

export function isWebFeatureEnabled(flag: WebFeatureFlag): boolean {
  return parseFeatureFlag(webFeatureFlagReaders[flag]());
}
