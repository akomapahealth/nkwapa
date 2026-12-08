'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';
import { db } from '@/lib/db';
import { enqueueOutboxMutation, SYNC_OPERATION } from '@/lib/outbox';
import { PatientFormErrors } from '@/components/patients/PatientFormErrors';
import { AppPageHeader } from '@/components/app-shell/AppPageHeader';
import { FormSectionCard } from '@/components/app-shell/FormSectionCard';
import { InlineErrorState, SectionSkeleton } from '@/components/feedback/AppState';
import { RouteGuard } from '@/components/RouteGuard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { InlineNotice } from '@/components/ops/OpsShared';
import { ProgressiveHelp } from '@/components/ui/progressive-help';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ArrowLeft } from 'lucide-react';
import { ResidentialLocationFields } from '@/components/patients/ResidentialLocationFields';
import { ChangeNationalIdDialog } from '@/components/patients/ChangeNationalIdDialog';
import { nationalIdTypeLabel } from '@/lib/patient-duplicates';
import {
  emptyResidentialLocation,
  residentialLocationError,
  toResidentialLocationPayload,
  toResidentialLocationValue,
  type PatientLocationFields,
  type PatientLocationStatus,
  type ResidentialLocationValue,
} from '@/lib/residential-location';
import { normalizeMiddleName } from '@/lib/person-name';
import { MiddleNameField } from '@/components/patients/MiddleNameField';
import { DemoPatientField, DEMO_MANAGE_PERMISSION } from '@/components/patients/DemoPatientField';
import { useBootstrap } from '@/lib/bootstrap-context';
import { hasPermission } from '@/lib/ops';

interface PatientData extends PatientLocationFields {
  id: string;
  patientCode: string;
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
  residentialLocationStatus?: PatientLocationStatus | string | null;
  residentialRegion?: string | null;
  residentialDistrict?: string | null;
  residentialCommunity?: string | null;
  residentialAddressNote?: string | null;
  isDemo?: boolean;
}

function EditPatientForm() {
  const params = useParams();
  const router = useRouter();
  const clinicId = params.clinicId as string;
  const patientId = params.patientId as string;
  const getToken = useAuth();
  const permissions = useBootstrap()?.bootstrap?.effectivePermissionsForActiveClinic ?? [];
  const canMarkDemo = hasPermission(permissions, DEMO_MANAGE_PERMISSION);

  const [patient, setPatient] = useState<PatientData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedOffline, setSavedOffline] = useState(false);
  const [changingId, setChangingId] = useState(false);

  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [dob, setDob] = useState('');
  const [sex, setSex] = useState('UNKNOWN');
  const [phoneE164, setPhoneE164] = useState('');
  const [altContactName, setAltContactName] = useState('');
  const [altPhoneE164, setAltPhoneE164] = useState('');
  const [email, setEmail] = useState('');
  const [location, setLocation] = useState<ResidentialLocationValue>(emptyResidentialLocation());
  const [isDemo, setIsDemo] = useState(false);

  const fetchPatient = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(
        `/patients/${encodeURIComponent(patientId)}?clinicId=${encodeURIComponent(clinicId)}`,
        { getToken, activeClinicId: clinicId },
      );
      if (!res.ok) throw new Error(await res.text());
      const json = (await res.json()) as { patient: PatientData };
      populateForm(json.patient);
    } catch {
      try {
        const local = await db.patients.get(patientId);
        if (local) {
          populateForm({
            id: local.id,
            patientCode: local.patientCode,
            firstName: local.firstName,
            middleName: local.middleName,
            lastName: local.lastName,
            dob: local.dob,
            sex: local.sex ?? 'UNKNOWN',
            phoneE164: local.phoneE164,
            altContactName: local.altContactName,
            altPhoneE164: local.altPhoneE164,
            email: local.email,
            nationalIdType: local.nationalIdType,
            nationalIdLast4: local.nationalIdLast4,
            residentialLocationStatus: local.residentialLocationStatus,
            residentialRegion: local.residentialRegion,
            residentialDistrict: local.residentialDistrict,
            residentialCommunity: local.residentialCommunity,
            residentialAddressNote: local.residentialAddressNote,
            residentialDigitalAddress: local.residentialDigitalAddress,
            residentialLandmark: local.residentialLandmark,
            residentialLatitude: local.residentialLatitude,
            residentialLongitude: local.residentialLongitude,
            residentialPositionSource: local.residentialPositionSource,
            residentialPositionAccuracyM: local.residentialPositionAccuracyM,
            residentialPositionCapturedAt: local.residentialPositionCapturedAt,
            isDemo: local.isDemo,
          });
        } else {
          setError('Patient not found');
        }
      } catch (localErr) {
        setError(localErr instanceof Error ? localErr.message : 'Failed to load patient');
      }
    } finally {
      setLoading(false);
    }
  }, [patientId, clinicId, getToken]);

  function populateForm(p: PatientData) {
    setPatient(p);
    setFirstName(p.firstName);
    setMiddleName(p.middleName ?? '');
    setLastName(p.lastName);
    setDob(p.dob ? p.dob.substring(0, 10) : '');
    setSex(p.sex);
    setPhoneE164(p.phoneE164 ?? '');
    setAltContactName(p.altContactName ?? '');
    setAltPhoneE164(p.altPhoneE164 ?? '');
    setEmail(p.email ?? '');
    setLocation(toResidentialLocationValue(p));
    setIsDemo(p.isDemo === true);
  }

  useEffect(() => {
    fetchPatient();
  }, [fetchPatient]);

  const handleSave = async () => {
    if (!patient) return;
    // The offline fallback below queues whatever the server refuses, so refuse it here first.
    const locationError = residentialLocationError(location);
    if (locationError) {
      setError(locationError);
      return;
    }
    setSaving(true);
    setError(null);
    setSavedOffline(false);

    const body: Record<string, unknown> = {};
    if (firstName !== patient.firstName) body.firstName = firstName;
    // Blank clears it; a stored name is sent only when it actually changed.
    const newMiddle = normalizeMiddleName(middleName);
    if (newMiddle !== (patient.middleName ?? null)) body.middleName = newMiddle;
    if (lastName !== patient.lastName) body.lastName = lastName;
    const newDob = dob || null;
    const oldDob = patient.dob ? patient.dob.substring(0, 10) : null;
    if (newDob !== oldDob) body.dob = dob || undefined;
    if (sex !== patient.sex) body.sex = sex;
    if (phoneE164 !== (patient.phoneE164 ?? '')) body.phoneE164 = phoneE164;
    if (altContactName.trim() !== (patient.altContactName ?? '')) {
      body.altContactName = altContactName.trim();
    }
    if (altPhoneE164 !== (patient.altPhoneE164 ?? '')) body.altPhoneE164 = altPhoneE164;
    if (email !== (patient.email ?? '')) body.email = email;
    if (canMarkDemo && isDemo !== (patient.isDemo === true)) body.isDemo = isDemo;

    // Residential location is diffed and sent as a coherent block; the server
    // re-applies the status invariant.
    const locationPayload = toResidentialLocationPayload(location);
    const locationChanged =
      JSON.stringify(locationPayload) !==
      JSON.stringify(toResidentialLocationPayload(toResidentialLocationValue(patient)));
    if (locationChanged) {
      Object.assign(body, locationPayload);
    }

    if (Object.keys(body).length === 0) {
      router.push(`/clinics/${clinicId}/patients/${patientId}`);
      return;
    }

    try {
      const res = await apiFetch(
        `/clinics/${encodeURIComponent(clinicId)}/patients/${encodeURIComponent(patientId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(body),
          getToken,
          activeClinicId: clinicId,
        },
      );
      if (!res.ok) throw new Error(await res.text());
      router.push(`/clinics/${clinicId}/patients/${patientId}`);
    } catch {
      try {
        const now = new Date().toISOString();
        // A chart opened online may never have reached this device's store, and the edit used to
        // be dropped without a word in that case. The chart already on screen is the base instead.
        const existing = (await db.patients.get(patientId)) ?? {
          id: patient.id,
          primaryClinicId: clinicId,
          patientCode: patient.patientCode,
          firstName: patient.firstName,
          middleName: patient.middleName ?? null,
          lastName: patient.lastName,
          dob: patient.dob ?? undefined,
          sex: patient.sex,
          phoneE164: patient.phoneE164 ?? undefined,
          email: patient.email ?? undefined,
        };
        const updated = { ...existing, ...body, updatedAt: now };
        await db.patients.put(updated);
        // No national ID: the device does not keep one, and the server leaves the stored
        // identifier alone on an edit.
        await enqueueOutboxMutation(db, {
          clinicId,
          entityType: 'patient',
          entityId: patientId,
          operation: SYNC_OPERATION.UPSERT,
          payloadJson: updated,
        });
        // Offline, a client navigation to a chart this device has not loaded becomes a full page
        // load the service worker cannot serve. The clinician stays here and is told where the
        // change went instead.
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setSavedOffline(true);
        } else {
          router.push(`/clinics/${clinicId}/patients/${patientId}`);
        }
      } catch (offlineErr) {
        setError(offlineErr instanceof Error ? offlineErr.message : 'Failed to save changes');
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading && !patient) {
    return <SectionSkeleton lines={5} className="p-6" />;
  }

  if (!patient) {
    return (
      <div className="space-y-4">
        <InlineErrorState
          title="We couldn't open this chart for editing"
          description={error ?? 'This patient could not be loaded.'}
          onRetry={() => void fetchPatient()}
          retryLabel="Try again"
        />
        <Button asChild variant="outline">
          <Link href={`/clinics/${clinicId}/patients`}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Back to patients
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Link
        href={`/clinics/${clinicId}/patients/${patientId}`}
        className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
        Back to patient
      </Link>

      <AppPageHeader
        title={`Edit patient ${patient.patientCode}`}
        description="Update the current chart without changing protected identity history."
        hideDescriptionOnPhone
        helpTitle="How patient edits work"
        helpText="Demographics and contact details can change here, and offline saves queue a sync when the network is unavailable. The ID document changes only through its own checked, audited step."
      />

      <PatientFormErrors message={error} />
      {savedOffline ? (
        <InlineNotice tone="success">
          Saved on this device. The change will sync when the connection returns; the sync status in
          the header shows its progress.
        </InlineNotice>
      ) : null}

      <div className="max-w-5xl space-y-4">
        <ProgressiveHelp title="What stays protected">
          The ID document is not part of this form. Use &ldquo;Change ID&rdquo; below to add one for
          a patient registered without an ID, or to correct a mistyped one: Nkwapa checks it against
          every chart first, and records who changed it and why.
        </ProgressiveHelp>

        <FormSectionCard
          title={`Edit ${patient.patientCode}`}
          description="Adjust the patient’s current demographic profile."
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-4 md:col-span-2 md:grid-cols-3 md:items-start">
              <div className="min-w-0 space-y-2">
                <Label htmlFor="firstName">First name</Label>
                <Input
                  id="firstName"
                  value={firstName}
                  autoComplete="given-name"
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </div>
              <MiddleNameField value={middleName} onChange={setMiddleName} />
              <div className="min-w-0 space-y-2">
                <Label htmlFor="lastName">Last name</Label>
                <Input
                  id="lastName"
                  value={lastName}
                  autoComplete="family-name"
                  onChange={(e) => setLastName(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="dob">Date of birth</Label>
              <Input id="dob" type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sex">Sex</Label>
              <Select value={sex} onValueChange={setSex}>
                <SelectTrigger id="sex">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MALE">Male</SelectItem>
                  <SelectItem value="FEMALE">Female</SelectItem>
                  <SelectItem value="OTHER">Other</SelectItem>
                  <SelectItem value="UNKNOWN">Unknown</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </FormSectionCard>

        <FormSectionCard
          title="Contact details"
          description="Keep the best current follow-up channels on file."
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="phoneE164">Phone</Label>
              <Input
                id="phoneE164"
                value={phoneE164}
                onChange={(e) => setPhoneE164(e.target.value)}
                placeholder="e.g. 0241234567"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="altContactName">Someone who can pass on a message</Label>
              <Input
                id="altContactName"
                value={altContactName}
                maxLength={120}
                autoComplete="off"
                onChange={(e) => setAltContactName(e.target.value)}
                placeholder="e.g. Kofi, brother"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="altPhoneE164">Their phone</Label>
              <Input
                id="altPhoneE164"
                type="tel"
                autoComplete="off"
                value={altPhoneE164}
                onChange={(e) => setAltPhoneE164(e.target.value)}
                placeholder="e.g. 0201234567"
              />
            </div>
          </div>
        </FormSectionCard>

        <ResidentialLocationFields value={location} onChange={setLocation} />

        <FormSectionCard
          title="ID document"
          description="Checked against every chart and audited, so it changes in its own step."
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm tabular-nums text-muted-foreground">{idSummary(patient)}</p>
            <Button type="button" variant="outline" onClick={() => setChangingId(true)}>
              {patient.nationalIdType === 'NONE' ? 'Add ID' : 'Change ID'}
            </Button>
          </div>
        </FormSectionCard>

        <ChangeNationalIdDialog
          open={changingId}
          onOpenChange={setChangingId}
          clinicId={clinicId}
          patientId={patientId}
          getToken={getToken}
          onChanged={(next) =>
            setPatient((current) => (current ? { ...current, ...next } : current))
          }
        />

        {canMarkDemo ? (
          <FormSectionCard
            title="Training"
            description="For running volunteers through the workflow without touching real data."
          >
            <DemoPatientField checked={isDemo} onChange={setIsDemo} />
          </FormSectionCard>
        ) : null}

        <div className="flex flex-wrap gap-2 py-4">
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save changes'}
          </Button>
          <Button asChild variant="outline">
            <Link href={`/clinics/${clinicId}/patients/${patientId}`}>Cancel</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

/** "No ID document", "National ID …1234", or "Not available offline" when the type is unknown. */
function idSummary(patient: PatientData): string {
  if (patient.nationalIdType === 'NONE') return 'No ID document';
  const label = nationalIdTypeLabel(patient.nationalIdType ?? null) ?? 'ID';
  return patient.nationalIdLast4 ? `${label} …${patient.nationalIdLast4}` : 'Not available offline';
}

/*
  The guard wraps the form rather than sitting inside it, so the chart is never read and the
  fields are never rendered for someone who may not edit. The route used to answer the question
  itself, after the fetch, with a destructive-coloured paragraph; a refusal is not an error.
*/
export default function EditPatientPage() {
  return (
    <RouteGuard requiredPermission="PATIENT.UPDATE">
      <EditPatientForm />
    </RouteGuard>
  );
}
