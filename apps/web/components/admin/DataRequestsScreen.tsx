'use client';

import { formatPersonName } from '@/lib/person-name';
import { useSync } from '@/app/ServiceWorkerAndSyncProvider';
import { StaleDataNotice } from '@/components/feedback/StaleDataNotice';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { statusLabel } from '@/lib/status-presentation';
import { MoreHorizontal, ShieldCheck } from 'lucide-react';
import { ListSearch } from '@/components/app-shell/ListToolbar';
import { AppMetricCard, AppMetricGroup } from '@/components/app-shell/AppMetricCard';
import { AppPageHeader } from '@/components/app-shell/AppPageHeader';
import {
  EmptyState,
  InlineErrorState,
  SectionSkeleton,
  SelectClinicState,
} from '@/components/feedback/AppState';
import { InlineNotice } from '@/components/ops/OpsShared';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { RecordSection, RecordSectionContent } from '@/components/patients/RecordSection';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldError, fieldErrorProps } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { showToast } from '@/components/ui/toast';
import { ApiError, getErrorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useBootstrap } from '@/lib/bootstrap-context';
import {
  dataRequestTypeLabel,
  describeDataRequestDue,
  isOpenDataRequest,
  listClinicDataRequests,
  respondToDataRequest,
  type ClinicDataRequest,
} from '@/lib/data-requests';
import { formatInviteDate } from '@/lib/portal-invite';
import { cn } from '@/lib/utils';

type Closing = { request: ClinicDataRequest; status: 'COMPLETED' | 'DECLINED' } | null;

/**
 * The clinic's data rights queue. Open requests first, soonest due first, so a deadline is never
 * found by scrolling. Nkwapa records the answer; the record itself is changed on the chart.
 */
export function DataRequestsScreen() {
  const getToken = useAuth();
  const { isOnline } = useSync();
  const clinicId = useBootstrap()?.activeClinicId ?? null;
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<ClinicDataRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState<Closing>(null);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!getToken || !clinicId) return;
    setError(null);
    try {
      setRows(await listClinicDataRequests(clinicId, getToken));
    } catch (err) {
      setError(getErrorMessage(err, 'Data requests could not be loaded.'));
    }
  }, [clinicId, getToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (
    request: ClinicDataRequest,
    status: 'IN_PROGRESS' | 'COMPLETED' | 'DECLINED',
    responseNote = '',
  ) => {
    if (!getToken || !clinicId) return;
    setSaving(true);
    setNoteError(undefined);
    try {
      await respondToDataRequest(clinicId, request.id, { status, responseNote }, getToken);
      setClosing(null);
      setNote('');
      showToast({
        tone: 'success',
        title: `Marked ${statusLabel(status).toLowerCase()}`,
      });
      await load();
    } catch (err) {
      const field =
        err instanceof ApiError
          ? err.fieldErrors.find((entry) => entry.field === 'responseNote')
          : null;
      if (field) setNoteError(field.message);
      else
        showToast({
          tone: 'error',
          title: getErrorMessage(err, 'The request could not be updated.'),
        });
    } finally {
      setSaving(false);
    }
  };

  const openCount = rows?.filter((row) => isOpenDataRequest(row.status)).length ?? 0;

  const visible =
    rows?.filter((row) =>
      `${formatPersonName(row.patient)} ${row.patient.patientCode} ${dataRequestTypeLabel(row.type)}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    ) ?? [];

  return (
    <div className="space-y-6">
      <AppPageHeader
        title="Data requests"
        description="Answer patient requests within 30 days of receipt."
        hint="Patients ask from their portal profile. Make the change on the patient's chart, then record what you did here; the patient sees your note. Medical records must be kept as the law requires, so a deletion request is usually answered by removing contact details, portal access or research use, and saying why the rest stays."
      />

      {rows && !error ? (
        <AppMetricGroup variant="strip">
          <AppMetricCard
            title="Open requests"
            value={openCount}
            icon={ShieldCheck}
            detail="Received or in progress requests needing an answer."
          />
        </AppMetricGroup>
      ) : null}
      <ListSearch
        id="data-request-search"
        label="Search data requests"
        placeholder="Patient name, code or request type"
        value={query}
        onChange={setQuery}
      />
      {!isOnline ? <StaleDataNotice isOnline={false} /> : null}
      {/* Without a clinic nothing loads, and the skeleton below would spin forever. */}
      {!clinicId ? (
        <SelectClinicState surface="The data request queue" />
      ) : error ? (
        <InlineErrorState
          title="Data requests could not be loaded"
          description={error}
          onRetry={() => void load()}
        />
      ) : rows === null ? (
        <SectionSkeleton lines={4} />
      ) : visible.length === 0 ? (
        <EmptyState
          density="compact"
          titleAs="h2"
          title={rows.length ? 'No matching data requests' : 'No data requests'}
          description={
            rows.length
              ? 'Clear the search to see all requests.'
              : 'When a patient asks for a copy, a correction or a deletion, it appears here.'
          }
        />
      ) : (
        <RecordSection>
          <RecordSectionContent className="p-0">
            <ul className="divide-y divide-border" aria-label="Data requests">
              {visible.map((row) => {
                const due = describeDataRequestDue(row);
                const open = isOpenDataRequest(row.status);
                return (
                  <li
                    key={row.id}
                    className="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <p className="font-medium text-foreground">
                          {dataRequestTypeLabel(row.type)}
                        </p>
                        <Link
                          href={`/patients/${row.patient.id}`}
                          className="text-sm text-primary underline-offset-4 hover:underline"
                        >
                          {formatPersonName(row.patient, 'short')} · {row.patient.patientCode}
                        </Link>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {statusLabel(row.status)}
                        </span>
                        {' · '}Received {formatInviteDate(row.createdAt)}
                        {due ? (
                          <span className={cn(due.overdue && 'font-medium text-destructive')}>
                            {' · '}
                            {due.label}
                          </span>
                        ) : null}
                        {row.respondedBy ? ` · Answered by ${row.respondedBy.displayName}` : ''}
                      </p>
                      {row.details ? (
                        <p className="whitespace-pre-line text-sm leading-6 text-foreground">
                          &ldquo;{row.details}&rdquo;
                        </p>
                      ) : null}
                      {row.responseNote ? (
                        <p className="whitespace-pre-line text-sm leading-6 text-muted-foreground">
                          Answer: {row.responseNote}
                        </p>
                      ) : null}
                    </div>
                    {open ? (
                      <div className="flex flex-wrap gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className={
                            row.type === 'DELETION'
                              ? 'border-warning bg-warning-surface text-warning-ink hover:border-warning-ink hover:bg-warning-surface'
                              : undefined
                          }
                          disabled={saving}
                          onClick={() => setClosing({ request: row, status: 'COMPLETED' })}
                        >
                          {row.type === 'DELETION' ? (
                            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                          ) : null}
                          Complete
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={saving}
                              aria-label={`More actions for ${formatPersonName(row.patient, 'short')}`}
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {row.status === 'RECEIVED' ? (
                              <DropdownMenuItem onSelect={() => void save(row, 'IN_PROGRESS')}>
                                Start
                              </DropdownMenuItem>
                            ) : null}
                            <DropdownMenuItem
                              onSelect={() => setClosing({ request: row, status: 'DECLINED' })}
                            >
                              Decline
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </RecordSectionContent>
        </RecordSection>
      )}

      <Dialog
        open={closing !== null}
        onOpenChange={(next) => {
          if (!next) {
            setClosing(null);
            setNote('');
            setNoteError(undefined);
          }
        }}
      >
        <DialogContent variant="form">
          <DialogHeader>
            <DialogTitle>
              {closing?.status === 'DECLINED' ? 'Decline request' : 'Complete request'}
            </DialogTitle>
            <DialogDescription>
              The patient sees this in their portal. Say what was done, or what cannot be done and
              why.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {closing?.status === 'DECLINED' ? (
              <InlineNotice tone="warning">
                A decline still has to be explained. If part of the request can be met, do that and
                complete it instead.
              </InlineNotice>
            ) : null}
            <Label htmlFor="data-request-note">Note to the patient</Label>
            <Textarea
              id="data-request-note"
              rows={4}
              maxLength={2000}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                setNoteError(undefined);
              }}
              {...fieldErrorProps('data-request-note', noteError)}
            />
            <FieldError id="data-request-note" message={noteError} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setClosing(null)} disabled={saving}>
              Cancel
            </Button>
            <Button
              variant={closing?.request.type === 'DELETION' ? 'outline' : 'default'}
              className={
                closing?.request.type === 'DELETION'
                  ? 'border-warning bg-warning-surface text-warning-ink hover:border-warning-ink hover:bg-warning-surface'
                  : undefined
              }
              disabled={saving || note.trim().length === 0}
              onClick={() => closing && void save(closing.request, closing.status, note)}
            >
              {closing?.request.type === 'DELETION' ? (
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              ) : null}
              {saving ? 'Saving…' : closing?.status === 'DECLINED' ? 'Decline' : 'Complete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
