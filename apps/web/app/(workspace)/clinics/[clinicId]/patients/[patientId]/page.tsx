'use client';

import type { PatientLocationFields } from '@/lib/residential-location';
import { formatGlucose } from '@nkwapa/db/measurement-units';

import { cn } from '@/lib/utils';
import { statusLabel } from '@/lib/status-presentation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { useSync } from '@/app/ServiceWorkerAndSyncProvider';
import { useBootstrap, useClinicUnits } from '@/lib/bootstrap-context';
import { apiFetch } from '@/lib/api';
import { hasPermission, readApiError, formatOpsDay, formatOpsDateTime } from '@/lib/ops';
import { usePatientCheckIn } from '@/lib/use-patient-check-in';
import { sexAgeLabel } from '@/components/patients/PatientContextBar';
import { ageInYears } from '@/lib/stations';
import { PatientProfileHeader } from '@/components/patients/chart/PatientProfileHeader';
import profileStyles from '@/components/patients/chart/patient-profile.module.css';
import { db } from '@/lib/db';
import { enqueueOutboxMutation } from '@/lib/outbox';
import { SYNC_OPERATION } from '@/lib/outbox';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DemoBadge } from '@/components/patients/DemoPatientField';
import {
  RecordSection as Card,
  RecordSectionContent as CardContent,
  RecordSectionHeader as CardHeader,
} from '@/components/patients/RecordSection';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowLeft, FileCheck, FileLock2, MoreHorizontal, Stethoscope } from 'lucide-react';
import { ReferralReportSheet } from '@/components/patients/chart/ReferralReportSheet';
import {
  CONSENT_DOCUMENTS,
  CONSENT_DOCUMENT_TYPES,
  type ConsentDocumentType,
} from '@/lib/consent-text';
import { formatPersonName } from '@/lib/person-name';
import { MedicalHistoryPanel } from '@/components/patients/MedicalHistoryPanel';
import { ScheduleFollowUpReminderCard } from '@/components/patients/ScheduleFollowUpReminderCard';
import { PortalAccessCard } from '@/components/patients/PortalAccessCard';
import type { PortalAccess } from '@/lib/portal-invite';
import { MedicationReconciliationPanel } from '@/components/patients/MedicationReconciliationPanel';
import { DiabetesHistoryPanel } from '@/components/patients/DiabetesHistoryPanel';
import { HypertensionHistoryPanel } from '@/components/patients/HypertensionHistoryPanel';
import { ResidentialLocationSummary } from '@/components/patients/ResidentialLocationSummary';
import { MergePatientDialog } from '@/components/patients/MergePatientDialog';
import { PatientClinicalNotesPanel } from '@/components/clinical-notes/PatientClinicalNotesPanel';
import { PatientChartTabs } from '@/components/patients/chart/PatientChartTabs';
import { PatientChartOverview } from '@/components/patients/chart/PatientChartOverview';
import { PatientVitalsPanel } from '@/components/patients/chart/PatientVitalsPanel';
import { PatientVisitsPanel } from '@/components/patients/chart/PatientVisitsPanel';
import { RouteGuard } from '@/components/RouteGuard';
import { FollowUpTierSummary } from '@/components/patients/follow-up/FollowUpTierSummary';
import { FollowUpTierHistory } from '@/components/patients/follow-up/FollowUpTierHistory';
import { FollowUpContacts } from '@/components/patients/follow-up/FollowUpContacts';
import { UrgentFlagBanner } from '@/components/patients/follow-up/UrgentFlagBanner';
import { canSeeFollowUpTier, fetchFollowUp, FOLLOW_UP_MANAGE } from '@/lib/follow-up';
import { useAsyncResource } from '@/lib/use-async-resource';
import { InlineErrorState, SectionSkeleton } from '@/components/feedback/AppState';
import {
  fetchPatientChartSummary,
  getAccessibleChartSections,
  reconcileChartSections,
  type PatientChartSummary,
} from '@/lib/patient-chart';
import { getErrorMessage } from '@/lib/api';
import { useChartTabs } from '@/lib/use-chart-tabs';
import { EmptyStateCard, InlineNotice, OpsFeedbackNotice } from '@/components/ops/OpsShared';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { confirmAction } from '@/components/ui/confirm-dialog';

interface ConsentStatusItem {
  consentType: string;
  status: string;
  grantedAt?: string;
}

interface PatientWithEncounters {
  patient: {
    id: string;
    patientCode: string;
    /** A training chart; shown to every staff member as a Demo tag. */
    isDemo?: boolean;
    firstName: string;
    middleName?: string | null;
    lastName: string;
    dob?: string | null;
    sex: string;
    phoneE164?: string | null;
    altContactName?: string | null;
    altPhoneE164?: string | null;
    email?: string | null;
    nationalIdType?: string | null;
    nationalIdLast4?: string | null;
    residentialLocationStatus?: string | null;
    residentialRegion?: string | null;
    residentialDistrict?: string | null;
    residentialCommunity?: string | null;
    residentialAddressNote?: string | null;
  } & PatientLocationFields;
  portalAccess?: PortalAccess;
  resolvedFromPatientId?: string | null;
  recentEncounters: Array<{
    id: string;
    status: string;
    clinicId: string;
    patientId: string;
    createdAt: string;
  }>;
  consentStatus?: ConsentStatusItem[];
}

function PatientChartWorkspace() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const clinicId = params.clinicId as string;
  const units = useClinicUnits(clinicId);
  const patientId = params.patientId as string;
  const getToken = useAuth();
  const { isOnline } = useSync();
  const bootstrap = useBootstrap()?.bootstrap ?? null;
  const perms = useMemo(() => bootstrap?.effectivePermissionsForActiveClinic ?? [], [bootstrap]);
  const isSystemAdmin = bootstrap?.globalRoles?.includes('SYSTEM_ADMIN') ?? false;
  // Named in the copyable instructions a patient reads, so a placeholder would be worse
  // than a generic word: "Your clinic has invited you" is at least true.
  const clinicName = useMemo(
    () =>
      bootstrap?.memberships?.find((membership) => membership.clinicId === clinicId)?.clinicName ??
      bootstrap?.availableClinics?.find((clinic) => clinic.clinicId === clinicId)?.clinicName ??
      'Your clinic',
    [bootstrap, clinicId],
  );
  const canUpdatePatient = hasPermission(perms, 'PATIENT.UPDATE');
  const canSeeTier = canSeeFollowUpTier(perms);
  // Keyed on the patient only: every visit to the chart reads it afresh, so a save made on the
  // encounter page shows here on return. Offline, the last result stays on screen as last known.
  const followUp = useAsyncResource({
    fetcher: (getToken, signal) => fetchFollowUp(clinicId, patientId, getToken, signal),
    resourceKey: `${clinicId}:${patientId}`,
    errorMessage: 'Could not load the follow-up tier.',
    enabled: canSeeTier,
    requiresOnline: true,
  });
  const canViewSelfReports = hasPermission(perms, 'PATIENT.SELF_REPORT.READ');
  const canLinkPortal = hasPermission(perms, 'PATIENT.PORTAL.LINK');
  const canWriteMedicalHistory = hasPermission(perms, 'MEDICAL_HISTORY.WRITE');
  const canWriteMedicationReconciliation = hasPermission(perms, 'MEDICATION_RECONCILIATION.WRITE');
  const canReadPrescriptions = hasPermission(perms, 'PRESCRIPTION.READ');
  const userId = bootstrap?.userId ?? '';
  const canCreateOpsCheckIn = hasPermission(perms, 'OPS.CHECKIN.CREATE');
  const canScheduleReminder = hasPermission(perms, 'REMINDER.CREATE');
  const canRecordConsent = hasPermission(perms, 'CONSENT.RECORD');
  const canExportReferral = hasPermission(perms, 'REFERRAL_REPORT.EXPORT');
  const [referralOpen, setReferralOpen] = useState(false);
  const patientCheckIn = usePatientCheckIn(clinicId);

  const [data, setData] = useState<PatientWithEncounters | null>(null);
  const [portalLinkOpen, setPortalLinkOpen] = useState(false);
  const [portalLinkUserId, setPortalLinkUserId] = useState('');
  const [portalLinkSearch, setPortalLinkSearch] = useState('');
  const [portalLinkLoading, setPortalLinkLoading] = useState(false);
  const [portalLinkSaving, setPortalLinkSaving] = useState(false);
  const [portalLinkError, setPortalLinkError] = useState<string | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  // Set from ?merge=, so the duplicate review queue can hand a decided pair straight to the
  // preview instead of making an operator search for a chart they were just looking at.
  const [mergeSourceId, setMergeSourceId] = useState<string | null>(null);
  const [allUsers, setAllUsers] = useState<
    Array<{
      id: string;
      displayName: string;
      email: string | null;
      phoneE164: string | null;
      alreadyLinked: boolean;
      isSuggestedMatch: boolean;
    }>
  >([]);
  const [selfReportsError, setSelfReportsError] = useState<string | null>(null);
  const [selfReportsLoaded, setSelfReportsLoaded] = useState(false);
  const [selfReports, setSelfReports] = useState<
    Array<{
      id: string;
      type: string;
      systolicBp?: number;
      diastolicBp?: number;
      glucoseMgDl?: number;
      notes?: string;
      recordedAt: string;
      createdAt: string;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [summary, setSummary] = useState<PatientChartSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  // Sections are computed locally so the tab strip renders immediately, then narrowed to
  // whatever the server actually served. The server can only ever remove a section.
  const localSections = useMemo(() => getAccessibleChartSections(perms), [perms]);
  const chartSections = useMemo(
    () => reconcileChartSections(localSections, summary?.sections.map((s) => s.id) ?? null),
    [localSections, summary],
  );

  const chartTabs = useChartTabs(chartSections);

  const loadSummary = useCallback(async () => {
    if (!getToken) return;
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      setSummary(await fetchPatientChartSummary(clinicId, patientId, getToken));
    } catch (requestError) {
      setSummaryError(getErrorMessage(requestError, 'Chart summary could not be loaded.'));
    } finally {
      setSummaryLoading(false);
    }
  }, [clinicId, getToken, patientId]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  // Quiet: the overview keeps showing while the patient bar's allergy status catches up.
  const refreshAllergies = useCallback(() => {
    if (!getToken) return;
    void fetchPatientChartSummary(clinicId, patientId, getToken)
      .then(setSummary)
      .catch(() => {});
  }, [clinicId, getToken, patientId]);

  const fetchSelfReports = useCallback(async () => {
    if (!getToken || !canViewSelfReports || !isOnline) return;
    setSelfReportsError(null);
    try {
      const res = await apiFetch(
        `/clinics/${encodeURIComponent(clinicId)}/patients/${encodeURIComponent(patientId)}/self-reports`,
        { getToken, activeClinicId: clinicId },
      );
      if (res.ok) {
        const json = (await res.json()) as Array<{
          id: string;
          type: string;
          systolicBp?: number;
          diastolicBp?: number;
          glucoseMgDl?: number;
          notes?: string;
          recordedAt: string;
          createdAt: string;
        }>;
        setSelfReports(json);
        setSelfReportsLoaded(true);
      } else {
        throw new Error('Patient-reported updates could not be loaded.');
      }
    } catch {
      setSelfReportsError('Patient-reported updates could not be loaded. Reconnect and try again.');
    }
  }, [clinicId, patientId, getToken, canViewSelfReports, isOnline]);

  useEffect(() => {
    if (data && canViewSelfReports) fetchSelfReports();
  }, [data, canViewSelfReports, fetchSelfReports]);

  const fetchUsersForPortalLink = useCallback(
    async (searchQuery?: string) => {
      if (!getToken) return;
      setPortalLinkLoading(true);
      try {
        const suffix = searchQuery?.trim() ? `?q=${encodeURIComponent(searchQuery.trim())}` : '';
        const res = await apiFetch(
          `/clinics/${encodeURIComponent(clinicId)}/patients/${encodeURIComponent(patientId)}/portal-link-candidates${suffix}`,
          {
            getToken,
            activeClinicId: clinicId,
          },
        );
        if (res.ok) {
          const json = (await res.json()) as Array<{
            id: string;
            displayName: string;
            email: string | null;
            phoneE164: string | null;
            alreadyLinked: boolean;
            isSuggestedMatch: boolean;
          }>;
          setAllUsers(json);
          setPortalLinkError(null);
        } else {
          setAllUsers([]);
          setPortalLinkError(await readApiError(res));
        }
      } catch (requestError) {
        setAllUsers([]);
        setPortalLinkError(
          requestError instanceof Error ? requestError.message : String(requestError),
        );
      } finally {
        setPortalLinkLoading(false);
      }
    },
    [clinicId, getToken, patientId],
  );

  const handlePortalLinkOpen = () => {
    setPortalLinkOpen(true);
    setPortalLinkError(null);
    setPortalLinkUserId('');
    const defaultSearch = data?.patient.email ?? data?.patient.phoneE164 ?? '';
    setPortalLinkSearch(defaultSearch);
  };

  const handlePortalLinkSubmit = async () => {
    if (!portalLinkUserId || !getToken) return;
    setPortalLinkSaving(true);
    setPortalLinkError(null);
    try {
      const res = await apiFetch(
        `/clinics/${encodeURIComponent(clinicId)}/patients/${encodeURIComponent(patientId)}/portal-link`,
        {
          method: 'POST',
          body: JSON.stringify({ userId: portalLinkUserId }),
          getToken,
          activeClinicId: clinicId,
        },
      );
      if (!res.ok) throw new Error(await readApiError(res));
      setPortalLinkOpen(false);
      fetchPatient();
    } catch (err) {
      setPortalLinkError(err instanceof Error ? err.message : String(err));
    } finally {
      setPortalLinkSaving(false);
    }
  };

  useEffect(() => {
    if (!portalLinkOpen) {
      return;
    }

    const timeoutId = window.setTimeout(
      () => {
        void fetchUsersForPortalLink(portalLinkSearch);
      },
      portalLinkSearch.trim() ? 250 : 0,
    );

    return () => window.clearTimeout(timeoutId);
  }, [fetchUsersForPortalLink, portalLinkOpen, portalLinkSearch]);

  const fetchPatient = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(
        `/patients/${encodeURIComponent(patientId)}?clinicId=${encodeURIComponent(clinicId)}`,
        {
          getToken,
          activeClinicId: clinicId,
        },
      );
      if (!res.ok) throw new Error(await res.text());
      const json = (await res.json()) as PatientWithEncounters;
      setData(json);
    } catch {
      try {
        const patient = await db.patients.get(patientId);
        const allConsents = await db.patient_consents
          .where('patientId')
          .equals(patientId)
          .toArray();
        const consents = allConsents
          .filter((c) => c.clinicId === clinicId)
          .sort(
            (a, b) => new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime(),
          );
        const byType = new Map<
          string,
          { consentType: string; status: string; grantedAt?: string }
        >();
        for (let i = consents.length - 1; i >= 0; i--) {
          const c = consents[i];
          if (!byType.has(c.consentType ?? '')) {
            byType.set(c.consentType ?? '', {
              consentType: c.consentType ?? '',
              status: c.status ?? 'REVOKED',
              grantedAt: c.grantedAt,
            });
          }
        }
        const consentStatus = Array.from(byType.values());
        if (patient) {
          const localEncounters = await db.encounters
            .where('patientId')
            .equals(patientId)
            .toArray();
          const sorted = localEncounters.sort(
            (a, b) => new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime(),
          );
          const recentEncounters = sorted.slice(0, 10).map((e) => ({
            id: e.id,
            status: e.status ?? 'DRAFT',
            clinicId: e.clinicId,
            patientId: e.patientId,
            createdAt: e.createdAt ?? new Date().toISOString(),
          }));
          setData({
            patient: {
              id: patient.id,
              patientCode: patient.patientCode,
              isDemo: patient.isDemo,
              firstName: patient.firstName,
              lastName: patient.lastName,
              dob: patient.dob ?? null,
              sex: patient.sex ?? 'UNKNOWN',
              phoneE164: patient.phoneE164 ?? null,
              nationalIdLast4: patient.nationalIdLast4 ?? null,
            },
            recentEncounters,
            consentStatus,
          });
        } else {
          // A chart already on screen stays there when a refetch cannot reach the server and
          // this device holds no copy of it. Blanking it would turn a dropped connection into
          // "patient not found" in the middle of a visit.
          setData((current) => (current?.patient.id === patientId ? current : null));
        }
      } catch (localErr) {
        setError(localErr instanceof Error ? localErr.message : 'Failed to load patient');
        setData(null);
      }
    } finally {
      setLoading(false);
    }
  }, [patientId, clinicId, getToken]);

  useEffect(() => {
    fetchPatient();
  }, [fetchPatient]);

  useEffect(() => {
    const requested = searchParams.get('merge');
    if (!requested || requested === patientId) return;
    setMergeSourceId(requested);
    setMergeOpen(true);
    // Strip it straight away. A reload should not silently reopen an irreversible flow, and the
    // address bar should describe the chart rather than a half-made decision about it.
    const next = new URLSearchParams(searchParams.toString());
    next.delete('merge');
    router.replace(
      `/clinics/${clinicId}/patients/${patientId}${next.size > 0 ? `?${next.toString()}` : ''}`,
      { scroll: false },
    );
  }, [clinicId, patientId, router, searchParams]);

  /*
    Arriving at a chart by the id of one a merge retired.

    Everything the clinic already printed -- an appointment card, a referral letter, a link in an
    old message -- still names the retired chart, so this is an ordinary way to arrive, not an
    error. It was announced as a success in the product's own vocabulary ("the canonical chart"),
    and the notice was then lost on the redirect it announced, so a reader saw a different patient
    code than the one they clicked with no explanation still on screen.

    The notice is held in its own state because `resolvedFromPatientId` is gone from the next
    fetch: once the address bar names the surviving chart, nothing was resolved.
  */
  useEffect(() => {
    if (data?.patient.id && data.patient.id !== patientId) {
      const from = data.resolvedFromPatientId ?? patientId;
      router.replace(`/clinics/${clinicId}/patients/${data.patient.id}?mergedFrom=${from}`);
    }
  }, [clinicId, data?.patient.id, data?.resolvedFromPatientId, patientId, router]);

  /*
    Reached by the id of a chart a merge retired.

    Carried in the address rather than in component state: replacing the route changes the
    `patientId` param, which remounts this page and threw the notice away -- leaving the reader
    on a different patient code than the one they clicked with nothing accounting for it. In the
    address it also survives a reload and travels in a shared link, which is the point of
    explaining a redirect at all.
  */
  const mergedFrom = searchParams.get('mergedFrom');

  const researchConsent = data?.consentStatus?.find(
    (c) => c.consentType === 'RESEARCH_DEIDENTIFIED',
  );
  const hasGrantedResearchConsent = researchConsent?.status === 'GRANTED';

  const handleRevoke = async (consentType: ConsentDocumentType) => {
    const document = CONSENT_DOCUMENTS[consentType];
    const confirmed = await confirmAction({
      title: `Revoke ${document.name.toLowerCase()}?`,
      description: document.revokeDescription,
      confirmLabel: 'Revoke consent',
    });
    if (!confirmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(
        `/clinics/${encodeURIComponent(clinicId)}/patients/${encodeURIComponent(patientId)}/consents/revoke`,
        {
          method: 'POST',
          body: JSON.stringify({ consentType }),
          getToken,
          activeClinicId: clinicId,
        },
      );
      if (!res.ok) throw new Error(await res.text());
      await fetchPatient();
    } catch {
      try {
        const consents = await db.patient_consents
          .where('patientId')
          .equals(patientId)
          .filter(
            (c) =>
              c.clinicId === clinicId && c.status === 'GRANTED' && c.consentType === consentType,
          )
          .toArray();
        const consent = consents[0];
        if (consent) {
          const revokedAt = new Date().toISOString();
          await db.patient_consents.put({
            ...consent,
            status: 'REVOKED',
            revokedAt,
            updatedAt: revokedAt,
          });
          await enqueueOutboxMutation(db, {
            clinicId,
            entityType: 'patient_consent',
            entityId: consent.id,
            operation: SYNC_OPERATION.UPSERT,
            payloadJson: {
              patientId,
              clinicId,
              consentType,
              status: 'REVOKED',
              consentVersion: 'v1-en',
              consentTextSnapshot: consent.consentTextSnapshot ?? '',
              grantedAt: consent.grantedAt,
              revokedAt,
              recordedByUserId: consent.recordedByUserId,
            },
          });
          await fetchPatient();
        }
      } catch (revokeErr) {
        setError(revokeErr instanceof Error ? revokeErr.message : 'Failed to revoke consent');
      }
    } finally {
      setLoading(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6" role="status" aria-live="polite" aria-busy="true">
        <SectionSkeleton lines={6} />
        {/* After the skeleton: see app/(workspace)/loading.tsx. */}
        <span className="sr-only">Loading patient chart</span>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="space-y-4">
        <InlineErrorState
          title="This patient chart could not be loaded"
          description={error}
          onRetry={() => void fetchPatient()}
        />
        <Button asChild variant="outline">
          <Link href={`/clinics/${clinicId}/patients`}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to search
          </Link>
        </Button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-4">
        {isOnline ? (
          <InlineErrorState
            title="Patient not found"
            description="This chart does not exist in the active clinic, or it has been merged into another chart."
          />
        ) : (
          <InlineErrorState
            title="This chart is not on this device yet"
            description="This device does not have it yet. Reconnect to open it."
            onRetry={() => void fetchPatient()}
          />
        )}
        <Button asChild variant="outline">
          <Link href={`/clinics/${clinicId}/patients`}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to search
          </Link>
        </Button>
      </div>
    );
  }

  const { patient } = data;
  const checkInPatient = {
    id: patient.id,
    patientCode: patient.patientCode,
    firstName: patient.firstName,
    lastName: patient.lastName,
  };
  // Three actions do not fit a phone: the main one stays, the other two go in a menu.
  const phoneMenu = canExportReferral && canCreateOpsCheckIn && patientCheckIn.canStart;
  // The offline fallback rebuilds the chart from IndexedDB and carries no portal state,
  // so the card is told there is none rather than being handed a partial object.
  const portalAccess: PortalAccess = data.portalAccess ?? {
    status: 'UNLINKED',
    linkedUserId: null,
    linkedKeycloakSub: null,
    mergedIntoPatientId: null,
    currentInvite: null,
    previousInvites: [],
    emailChannel: { available: true, readiness: 'unknown', reason: null },
    claimUrl: null,
  };

  return (
    <div className={`space-y-6 ${profileStyles.workspace}`}>
      <PatientProfileHeader
        person={patient}
        patientCode={patient.patientCode}
        sex={
          patient.sex && patient.sex !== 'UNKNOWN' ? statusLabel(patient.sex) : 'Sex not recorded'
        }
        digitalAddress={patient.residentialDigitalAddress}
        clinicId={clinicId}
        sexAge={sexAgeLabel(patient.sex, ageInYears(patient.dob ?? null))}
        allergies={summary?.allergies}
        tier={canSeeTier && followUp.data ? (followUp.data.current?.tier ?? null) : undefined}
        badges={
          <>
            <DemoBadge isDemo={patient.isDemo} />
            {canSeeTier && followUp.data ? (
              <FollowUpTierSummary
                assessment={followUp.data.current}
                stale={followUp.isStale || followUp.isOfflineBlocked}
              />
            ) : null}
            {hasGrantedResearchConsent ? <Badge variant="finalized">Consent granted</Badge> : null}
          </>
        }
        editHref={canUpdatePatient ? `/clinics/${clinicId}/patients/${patientId}/edit` : undefined}
        actions={
          <>
            {canExportReferral ? (
              <Button
                variant="outline"
                className={phoneMenu ? 'hidden compact:inline-flex' : undefined}
                disabled={!isOnline}
                aria-describedby={isOnline ? undefined : 'referral-offline'}
                onClick={() => setReferralOpen(true)}
              >
                <FileLock2 className="h-4 w-4" />
                Referral report
              </Button>
            ) : null}
            {canExportReferral && !isOnline ? (
              // A direct child of the action row, so it wraps with the buttons instead of under one.
              <span
                id="referral-offline"
                className={cn(
                  'inline-flex items-center text-sm text-muted-foreground',
                  phoneMenu && 'hidden compact:inline-flex',
                )}
              >
                Referral report needs a connection
              </span>
            ) : null}
            {canCreateOpsCheckIn ? (
              <Button
                // Quiet beside Check in and start when the station line is on (#414).
                variant={patientCheckIn.canStart ? 'outline' : undefined}
                className={cn(
                  'flex-1 compact:flex-initial',
                  phoneMenu && 'hidden compact:inline-flex',
                )}
                onClick={() => void patientCheckIn.checkIn(checkInPatient)}
                disabled={loading || patientCheckIn.isBusy || !patientCheckIn.canSubmit}
              >
                <Stethoscope className="h-4 w-4" />
                {patientCheckIn.isBusy ? 'Checking in...' : 'Check in patient'}
              </Button>
            ) : null}
            {canCreateOpsCheckIn && patientCheckIn.canStart ? (
              <Button
                className="flex-1 compact:flex-initial"
                onClick={() => void patientCheckIn.checkIn(checkInPatient, { startNow: true })}
                disabled={loading || patientCheckIn.isBusy || !patientCheckIn.canSubmit}
              >
                Check in and start
              </Button>
            ) : null}
            {phoneMenu ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="More chart actions"
                    className="shrink-0 compact:hidden"
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    disabled={loading || patientCheckIn.isBusy || !patientCheckIn.canSubmit}
                    onSelect={() => void patientCheckIn.checkIn(checkInPatient)}
                  >
                    <Stethoscope className="mr-2 h-4 w-4" aria-hidden="true" />
                    Check in patient
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={!isOnline} onSelect={() => setReferralOpen(true)}>
                    <FileLock2 className="mr-2 h-4 w-4" aria-hidden="true" />
                    {isOnline ? 'Referral report' : 'Referral report needs a connection'}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        }
      />

      {canExportReferral ? (
        <ReferralReportSheet
          open={referralOpen && isOnline}
          onOpenChange={setReferralOpen}
          clinicId={clinicId}
          patientId={patientId}
          patientName={formatPersonName(patient)}
        />
      ) : null}

      {/* The API returns a flag only while it is open: Urgent now, or a screening finding today. */}
      {canSeeTier && followUp.data?.urgentFlag ? (
        <UrgentFlagBanner
          key={followUp.data.urgentFlag.id}
          clinicId={clinicId}
          patientId={patientId}
          flag={followUp.data.urgentFlag}
          reasons={followUp.data.current?.reasons ?? []}
          canTake={hasPermission(perms, FOLLOW_UP_MANAGE) && isOnline}
          userId={userId || null}
        />
      ) : null}
      {error ? <InlineNotice tone="error">{error}</InlineNotice> : null}
      {mergedFrom ? (
        <InlineNotice tone="info">
          <span className="block font-medium">The record you opened was merged into this one.</span>
          <span className="mt-1 block text-xs leading-5">
            Visits, measurements and messages filed under the old record are all here. The old
            patient code still finds this chart.
          </span>
        </InlineNotice>
      ) : null}
      {/* Other actions on this chart report here too, so the OPS link belongs to the check-in
          notice alone rather than to every success message. */}
      {success ? <InlineNotice tone="success">{success}</InlineNotice> : null}
      <OpsFeedbackNotice feedback={patientCheckIn.feedback} />

      <PatientChartTabs
        sections={chartSections}
        controller={chartTabs}
        renderSection={(section) => {
          switch (section.id) {
            case 'overview':
              return (
                <PatientChartOverview
                  clinicId={clinicId}
                  patientId={patientId}
                  summary={summary}
                  loading={summaryLoading}
                  error={summaryError}
                  onRetry={loadSummary}
                  onNavigate={chartTabs.goToSection}
                >
                  <div className={profileStyles.details}>
                    <div className="space-y-4">
                      <Card>
                        <CardHeader>
                          <h2 className="type-section-title">Patient details</h2>
                        </CardHeader>
                        <CardContent className="grid gap-4 sm:grid-cols-2">
                          <div className="border-b border-rule py-3">
                            <p className="type-label font-normal text-muted-foreground">
                              Patient code
                            </p>
                            <p className="mt-1 type-data font-semibold text-foreground">
                              {patient.patientCode}
                            </p>
                          </div>
                          <div className="border-b border-rule py-3">
                            <p className="type-label font-normal text-muted-foreground">Contact</p>
                            <p className="mt-1 type-data text-foreground">
                              {patient.phoneE164 || 'No phone on file'}
                            </p>
                            {patient.altPhoneE164 || patient.altContactName ? (
                              <p className="mt-1 type-meta text-muted-foreground">
                                Or{' '}
                                {[patient.altContactName, patient.altPhoneE164]
                                  .filter(Boolean)
                                  .join(', ')}
                              </p>
                            ) : null}
                          </div>
                          <div className="border-b border-rule py-3">
                            <p className="type-label font-normal text-muted-foreground">
                              Date of birth
                            </p>
                            <p className="mt-1 type-data text-foreground">
                              {patient.dob
                                ? formatOpsDay(`${patient.dob.slice(0, 10)}T12:00:00Z`)
                                : 'Not recorded'}
                            </p>
                          </div>
                          <div className="border-b border-rule py-3">
                            <p className="type-label font-normal text-muted-foreground">Sex</p>
                            <p className="mt-1 type-data text-foreground">
                              {patient.sex && patient.sex !== 'UNKNOWN'
                                ? statusLabel(patient.sex)
                                : 'Not recorded'}
                            </p>
                          </div>
                          {patient.nationalIdLast4 || patient.nationalIdType === 'NONE' ? (
                            <div className="border-b border-rule py-3 sm:col-span-2">
                              <p className="type-label font-normal text-muted-foreground">
                                National ID
                              </p>
                              <p className="mt-1 type-data text-foreground">
                                {patient.nationalIdType === 'NONE'
                                  ? 'No ID document'
                                  : `…${patient.nationalIdLast4}`}
                              </p>
                            </div>
                          ) : null}
                        </CardContent>
                      </Card>

                      <ResidentialLocationSummary patient={patient} />
                    </div>

                    <div className="space-y-4">
                      {canLinkPortal ? (
                        <PortalAccessCard
                          clinicId={clinicId}
                          patientId={patient.id}
                          patientCode={patient.patientCode}
                          clinicName={clinicName}
                          patient={patient}
                          portalAccess={portalAccess}
                          getToken={getToken}
                          onChanged={fetchPatient}
                          onNotify={setSuccess}
                          onError={setError}
                          onLinkExistingAccount={handlePortalLinkOpen}
                        />
                      ) : null}

                      {isSystemAdmin ? (
                        <Card>
                          <CardHeader>
                            <h2 className="type-section-title">Duplicate repair</h2>
                            <p className="text-sm text-muted-foreground">
                              Fold a duplicate record into this chart, keeping every visit, note and
                              consent.
                            </p>
                          </CardHeader>
                          <CardContent className="space-y-3">
                            <p className="border-b border-rule py-3 text-sm text-muted-foreground">
                              Use this only when two patient rows represent the same real person in
                              the same clinic. You will see exactly what moves before anything
                              changes.
                            </p>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setMergeOpen(true)}
                              className="w-full"
                            >
                              Preview a merge into this chart
                            </Button>
                          </CardContent>
                        </Card>
                      ) : null}
                    </div>

                    <Dialog open={portalLinkOpen} onOpenChange={setPortalLinkOpen}>
                      <DialogContent variant="form">
                        <DialogHeader>
                          <DialogTitle>Link portal account</DialogTitle>
                        </DialogHeader>
                        <div className="space-y-4 py-4">
                          {portalLinkError ? (
                            <InlineNotice tone="error">{portalLinkError}</InlineNotice>
                          ) : null}
                          <div className="space-y-2">
                            <Label htmlFor="portal-link-search">Search app account</Label>
                            <Input
                              id="portal-link-search"
                              value={portalLinkSearch}
                              onChange={(event) => setPortalLinkSearch(event.target.value)}
                              placeholder="Search by email, phone, or name"
                            />
                            <p className="text-xs text-muted-foreground">
                              Only Nkwapa app accounts that have signed in at least once can be
                              linked here. If this patient only exists in Keycloak so far, use a
                              portal invite instead.
                            </p>
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="portal-link-user">Select user</Label>
                            <Select value={portalLinkUserId} onValueChange={setPortalLinkUserId}>
                              <SelectTrigger id="portal-link-user">
                                <SelectValue placeholder="Choose user" />
                              </SelectTrigger>
                              <SelectContent>
                                {allUsers.map((user) => (
                                  <SelectItem key={user.id} value={user.id}>
                                    <div className="flex w-full items-center justify-between gap-3">
                                      <span className="truncate">
                                        {user.displayName}
                                        {user.email
                                          ? ` (${user.email})`
                                          : user.phoneE164
                                            ? ` (${user.phoneE164})`
                                            : ''}
                                        {user.alreadyLinked ? ' · linked' : ''}
                                      </span>
                                      {user.isSuggestedMatch ? (
                                        <Badge variant="info" className="whitespace-nowrap">
                                          Suggested match
                                        </Badge>
                                      ) : null}
                                    </div>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {portalLinkLoading ? (
                              <p className="text-xs text-muted-foreground">
                                Searching app accounts...
                              </p>
                            ) : allUsers.length === 0 && !portalLinkError && isOnline ? (
                              <p className="text-xs text-muted-foreground">
                                No matching app accounts found yet.
                              </p>
                            ) : null}
                          </div>
                        </div>
                        <DialogFooter>
                          <Button variant="outline" onClick={() => setPortalLinkOpen(false)}>
                            Cancel
                          </Button>
                          <Button
                            onClick={handlePortalLinkSubmit}
                            disabled={!portalLinkUserId || portalLinkSaving}
                            className="cursor-pointer"
                          >
                            {portalLinkSaving ? 'Linking...' : 'Link'}
                          </Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>

                    <MergePatientDialog
                      open={mergeOpen}
                      onOpenChange={(next) => {
                        setMergeOpen(next);
                        if (!next) setMergeSourceId(null);
                      }}
                      clinicId={clinicId}
                      canonical={patient}
                      initialSourcePatientId={mergeSourceId}
                      getToken={getToken}
                      onMerged={(message) => {
                        setSuccess(message);
                        setError(null);
                        void fetchPatient();
                      }}
                      onError={setError}
                    />
                  </div>
                  {canScheduleReminder ? (
                    <ScheduleFollowUpReminderCard clinicId={clinicId} patientId={patient.id} />
                  ) : null}
                  {canSeeTier ? (
                    <FollowUpContacts
                      clinicId={clinicId}
                      patientId={patientId}
                      canRecord={hasPermission(perms, FOLLOW_UP_MANAGE)}
                    />
                  ) : null}
                  {canSeeTier && followUp.data ? (
                    <FollowUpTierHistory history={followUp.data.history} />
                  ) : null}
                </PatientChartOverview>
              );
            case 'vitals':
              return <PatientVitalsPanel clinicId={clinicId} patientId={patientId} />;
            case 'diabetes':
              return <DiabetesHistoryPanel clinicId={clinicId} patientId={patientId} />;
            case 'hypertension':
              return <HypertensionHistoryPanel clinicId={clinicId} patientId={patientId} />;
            case 'visits':
              return <PatientVisitsPanel clinicId={clinicId} patientId={patientId} />;
            case 'medical-history':
              return (
                <MedicalHistoryPanel
                  clinicId={clinicId}
                  patientId={patient.id}
                  userId={userId}
                  canWrite={canWriteMedicalHistory}
                  onSaved={refreshAllergies}
                />
              );
            case 'medications':
              return (
                <MedicationReconciliationPanel
                  clinicId={clinicId}
                  patientId={patientId}
                  userId={userId}
                  canWrite={canWriteMedicationReconciliation}
                  onOpenMedicalHistory={
                    chartSections.some((section) => section.id === 'medical-history')
                      ? () => chartTabs.goToSection('medical-history')
                      : undefined
                  }
                  canReadPrescriptions={canReadPrescriptions}
                />
              );
            case 'notes':
              return <PatientClinicalNotesPanel clinicId={clinicId} patientId={patientId} />;
            case 'self-reports':
              return (
                <Card>
                  <CardHeader>
                    <h2 className="type-section-title">Patient self-reports</h2>
                    <p className="text-sm text-muted-foreground">
                      Data entered by the patient via the portal
                    </p>
                  </CardHeader>
                  <CardContent>
                    {!isOnline || selfReportsError ? (
                      <InlineNotice tone="warning">
                        {selfReportsError ??
                          'You are offline. Reconnect to load patient-reported updates.'}
                      </InlineNotice>
                    ) : null}
                    {!selfReportsLoaded && isOnline && !selfReportsError ? (
                      <SectionSkeleton lines={3} />
                    ) : !selfReportsLoaded ||
                      ((!isOnline || selfReportsError) &&
                        selfReports.length === 0) ? null : selfReports.length === 0 ? (
                      <div className="[&_p]:text-sm">
                        <EmptyStateCard
                          title="No patient-reported updates yet"
                          description="Readings the patient sends from the portal show here."
                        />
                      </div>
                    ) : (
                      <ul className="space-y-2">
                        {selfReports.map((report) => (
                          <li
                            key={report.id}
                            className="flex flex-col gap-1 border-b border-rule py-4 tabular-nums"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-medium">
                                {SELF_REPORT_LABELS[report.type] ?? report.type}
                              </span>
                              <span className="text-sm text-muted-foreground">
                                {formatOpsDateTime(report.recordedAt)}
                              </span>
                            </div>
                            {report.systolicBp != null || report.diastolicBp != null ? (
                              <p className="text-sm">
                                BP: {report.systolicBp ?? 'Not recorded'}/
                                {report.diastolicBp ?? 'Not recorded'} mmHg
                              </p>
                            ) : null}
                            {report.glucoseMgDl != null ? (
                              <p className="text-sm">
                                Glucose: {formatGlucose(report.glucoseMgDl, units.glucoseUnit)}
                              </p>
                            ) : null}
                            {report.notes ? (
                              <p className="text-sm text-muted-foreground">{report.notes}</p>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              );
            case 'consent':
              return (
                <div className="space-y-4">
                  {CONSENT_DOCUMENT_TYPES.map((consentType) => {
                    const document = CONSENT_DOCUMENTS[consentType];
                    const consent = data?.consentStatus?.find((c) => c.consentType === consentType);
                    const granted = consent?.status === 'GRANTED';
                    return (
                      <Card key={consentType}>
                        <CardHeader>
                          <h2 className="type-section-title">{document.name}</h2>
                        </CardHeader>
                        <CardContent className="space-y-4">
                          <p className="text-sm text-muted-foreground">
                            {granted
                              ? consent?.grantedAt
                                ? `Granted on ${formatOpsDay(consent.grantedAt)}. ${document.granted}`
                                : `Granted. ${document.granted}`
                              : consent?.status === 'REVOKED'
                                ? `${document.name} has been revoked.`
                                : `${document.name} has not been recorded yet.`}
                          </p>
                          {canRecordConsent ? (
                            <div className="flex gap-2">
                              {granted ? (
                                <Button
                                  variant="destructive"
                                  size="sm"
                                  aria-label={`Revoke consent: ${document.name.toLowerCase()}`}
                                  onClick={() => void handleRevoke(consentType)}
                                  disabled={loading}
                                >
                                  Revoke consent
                                </Button>
                              ) : (
                                <Button asChild size="sm">
                                  <Link
                                    aria-label={`Record consent: ${document.name.toLowerCase()}`}
                                    href={`/clinics/${clinicId}/patients/${patientId}/consent${
                                      consentType === 'RESEARCH_DEIDENTIFIED'
                                        ? ''
                                        : `?type=${consentType}`
                                    }`}
                                  >
                                    <FileCheck className="mr-2 h-4 w-4" />
                                    Record consent
                                  </Link>
                                </Button>
                              )}
                            </div>
                          ) : (
                            <p className="text-sm text-muted-foreground">
                              Your role can view consent but not record or revoke it.
                            </p>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              );
            default:
              return null;
          }
        }}
      />
    </div>
  );
}

/** Never the stored code ("GLUCOSE") on screen. */
const SELF_REPORT_LABELS: Record<string, string> = {
  BP: 'Blood pressure',
  GLUCOSE: 'Glucose',
  WEIGHT: 'Weight',
};

export default function PatientDetailPage() {
  return (
    <RouteGuard requiredPermission="PATIENT.READ">
      <PatientChartWorkspace />
    </RouteGuard>
  );
}
