'use client';

import Link from 'next/link';
import { useState } from 'react';
import { CalendarCheck, MoreHorizontal, UserPlus } from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap-context';
import { hasPermission } from '@/lib/ops';
import { getBootstrapActiveClinicId } from '@/lib/bootstrap-clinics';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, readApiError, ApiError } from '@/lib/api';
import { useAsyncResource } from '@/lib/use-async-resource';
import { volunteersPath, type VolunteerContact } from '@/lib/volunteers';
import { RouteGuard } from '@/components/RouteGuard';
import { cn } from '@/lib/utils';
import { AppPageHeader } from '@/components/app-shell/AppPageHeader';
import { ResourceState } from '@/components/feedback/ResourceState';
import { SectionSkeleton } from '@/components/feedback/AppState';
import { InlineNotice } from '@/components/feedback/InlineNotice';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  DataTable,
  DataTableActions,
  type DataTableColumn,
  SHEET_GUTTER,
} from '@/components/ui/data-table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  FieldError,
  FieldLabel,
  fieldErrorProps,
  focusFirstInvalid,
  RequiredLegend,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { showToast } from '@/components/ui/toast';

type FormState = { displayName: string; email: string; phoneE164: string; notes: string };
type FormErrors = Partial<Record<keyof FormState, string>>;

const EMPTY_FORM: FormState = { displayName: '', email: '', phoneE164: '', notes: '' };
const FIELD_ORDER = ['volunteer-name', 'volunteer-email', 'volunteer-phone', 'volunteer-notes'];

function validate(form: FormState): FormErrors {
  const errors: FormErrors = {};
  if (!form.displayName.trim()) errors.displayName = 'Enter their name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    errors.email = 'Enter an email address, like name@example.com.';
  }
  if (form.phoneE164.trim() && !/^\+[1-9]\d{6,14}$/.test(form.phoneE164.trim())) {
    errors.phoneE164 = 'Use the international format, like +233201234567.';
  }
  return errors;
}

function VolunteersContent() {
  const bootstrap = useBootstrap()?.bootstrap ?? null;
  const canManageAccess = hasPermission(
    bootstrap?.effectivePermissionsForActiveClinic ?? [],
    'CLINIC.MANAGE',
  );
  const clinicId = getBootstrapActiveClinicId(bootstrap) ?? '';
  const getToken = useAuth();

  const directory = useAsyncResource<{ items: VolunteerContact[] }>({
    resourceKey: clinicId,
    enabled: Boolean(clinicId),
    requiresOnline: true,
    errorMessage: 'The volunteer directory could not be loaded.',
    fetcher: async (token, signal) => {
      const response = await apiFetch(volunteersPath(clinicId), {
        getToken: token,
        activeClinicId: clinicId,
        signal,
      });
      if (!response.ok) throw await readApiError(response);
      return response.json();
    },
  });

  const [editing, setEditing] = useState<VolunteerContact | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [existingId, setExistingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const writable = directory.isOnline;

  const open = (target: VolunteerContact | 'new') => {
    setEditing(target);
    setForm(
      target === 'new'
        ? EMPTY_FORM
        : {
            displayName: target.displayName,
            email: target.email,
            phoneE164: target.phoneE164 ?? '',
            notes: target.notes ?? '',
          },
    );
    setErrors({});
    setSubmitted(false);
    setExistingId(null);
  };

  const write = async (path: string, method: string, body?: unknown) => {
    const response = await apiFetch(path, {
      method,
      getToken,
      activeClinicId: clinicId,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      const details = await response
        .clone()
        .json()
        .then((payload: { details?: { existingId?: string } }) => payload.details ?? null)
        .catch(() => null);
      const error = await readApiError(response);
      setExistingId(details?.existingId ?? null);
      throw error;
    }
    return response.json();
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusFirstInvalid(
        {
          'volunteer-name': found.displayName,
          'volunteer-email': found.email,
          'volunteer-phone': found.phoneE164,
        },
        FIELD_ORDER,
      );
      return;
    }
    setSaving(true);
    const body = {
      displayName: form.displayName.trim(),
      email: form.email.trim(),
      phoneE164: form.phoneE164.trim() || null,
      notes: form.notes.trim() || null,
    };
    try {
      if (editing === 'new') {
        await write(volunteersPath(clinicId), 'POST', body);
        showToast({ title: `${body.displayName} added`, tone: 'success' });
      } else if (editing) {
        await write(`${volunteersPath(clinicId)}/${editing.id}`, 'PATCH', body);
        showToast({ title: 'Volunteer updated', tone: 'success' });
      }
      setEditing(null);
      directory.refresh();
    } catch (error) {
      const api = error instanceof ApiError ? error : null;
      const fieldErrors: FormErrors = {};
      for (const entry of api?.fieldErrors ?? []) {
        if (
          entry.field === 'email' ||
          entry.field === 'displayName' ||
          entry.field === 'phoneE164'
        ) {
          fieldErrors[entry.field] = entry.message;
        }
      }
      if (api?.code === 'VOLUNTEER_EMAIL_EXISTS') {
        fieldErrors.email = 'Someone with this email is already in the directory.';
      }
      if (Object.keys(fieldErrors).length > 0) {
        setErrors(fieldErrors);
      } else {
        showToast({
          title: 'The volunteer could not be saved',
          description: error instanceof Error ? error.message : undefined,
          tone: 'error',
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const act = async (contact: VolunteerContact, action: string, body?: unknown, done?: string) => {
    setBusyId(contact.id);
    try {
      await write(`${volunteersPath(clinicId)}/${contact.id}/${action}`, 'POST', body);
      if (done) showToast({ title: done, tone: 'success' });
      directory.refresh();
    } catch (error) {
      showToast({
        title: 'That did not work',
        description: error instanceof Error ? error.message : undefined,
        tone: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const items = directory.data?.items ?? [];
  const openExisting = () => {
    const existing = items.find((item) => item.id === existingId);
    if (existing) open(existing);
  };

  const accountCell = (contact: VolunteerContact) =>
    contact.linkedUser ? (
      <span className="text-sm">Linked to {contact.linkedUser.displayName}</span>
    ) : contact.linkCandidate ? (
      <span className="text-sm text-muted-foreground">
        Matches {contact.linkCandidate.displayName}
      </span>
    ) : (
      <span className="text-sm text-muted-foreground">No account</span>
    );

  const actions = (contact: VolunteerContact) => (
    <DataTableActions>
      <Button size="sm" variant="outline" onClick={() => open(contact)} disabled={!writable}>
        Edit
      </Button>
      {/* One visible action per row (Hick); the account and status actions wait in a menu. */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`More actions for ${contact.displayName}`}
            disabled={!writable || busyId === contact.id}
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {contact.linkedUserId ? (
            <DropdownMenuItem
              onSelect={() => act(contact, 'unlink', undefined, 'Account unlinked')}
            >
              Unlink
            </DropdownMenuItem>
          ) : contact.linkCandidate ? (
            <DropdownMenuItem
              onSelect={() =>
                act(contact, 'link', { userId: contact.linkCandidate!.id }, 'Account linked')
              }
            >
              Link account
            </DropdownMenuItem>
          ) : null}
          {/* Plain item: Reactivate undoes it, and warning ink is kept for what cannot be undone. */}
          <DropdownMenuItem
            onSelect={() =>
              act(
                contact,
                contact.isActive ? 'deactivate' : 'reactivate',
                undefined,
                contact.isActive
                  ? `${contact.displayName} deactivated`
                  : `${contact.displayName} reactivated`,
              )
            }
          >
            {contact.isActive ? 'Deactivate' : 'Reactivate'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </DataTableActions>
  );

  const columns: DataTableColumn<VolunteerContact>[] = [
    {
      accessorKey: 'displayName',
      header: 'Name',
      cell: ({ row }) => (
        <span className="font-medium">
          {row.original.displayName}
          {!row.original.isActive ? (
            <Badge variant="draft" className="ml-2">
              Inactive
            </Badge>
          ) : null}
        </span>
      ),
    },
    { accessorKey: 'email', header: 'Email' },
    {
      accessorKey: 'phoneE164',
      header: 'Phone',
      cell: ({ row }) => row.original.phoneE164 ?? 'Not provided',
      meta: { hideOnMobile: true },
    },
    {
      id: 'account',
      header: 'Account',
      enableSorting: false,
      cell: ({ row }) => accountCell(row.original),
    },
    {
      id: 'actions',
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      cell: ({ row }) => actions(row.original),
      meta: { align: 'right' },
    },
  ];

  return (
    <div className="space-y-6">
      <AppPageHeader
        className="border-b-0 pb-0 md:pb-0"
        title="Volunteers"
        count={directory.data?.items.length}
        description={
          // Staff and access lists sign-in accounts, so the two counts rarely match: say why.
          <>
            People to schedule and email for screening days. This is not the list of sign-in
            accounts
            {canManageAccess ? (
              <>
                {', which is in '}
                <Link href="/admin/users" className="font-medium text-primary underline">
                  Staff and access
                </Link>
              </>
            ) : null}
            .
          </>
        }
        hint="Volunteers don't need a Nkwapa account to be scheduled and emailed."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href="/volunteers/events">
                <CalendarCheck aria-hidden="true" />
                Screening days
              </Link>
            </Button>
            <Button onClick={() => open('new')} disabled={!writable}>
              <UserPlus aria-hidden="true" />
              Add volunteer
            </Button>
          </div>
        }
      />

      {!writable ? (
        <InlineNotice tone="warning">
          You are offline. The directory needs a connection to change.
        </InlineNotice>
      ) : null}

      <ResourceState
        state={directory}
        skeleton={<SectionSkeleton lines={6} />}
        errorTitle="The volunteer directory could not be loaded"
        isEmpty={(data) => data.items.length === 0}
        empty={{
          title: 'No volunteers yet',
          titleAs: 'h2',
          description:
            "Add their name and email; they don't need a Nkwapa account. Staff who sign in are listed separately and don't appear here until you add them.",
          action: (
            <Button onClick={() => open('new')} disabled={!writable}>
              Add volunteer
            </Button>
          ),
        }}
      >
        {(data) => (
          <DataTable
            bleed
            caption="Volunteer directory"
            columns={columns}
            data={data.items}
            getRowId={(row) => row.id}
            isRefreshing={directory.isRefreshing}
            initialPageSize={25}
            keyboardScroll
            renderMobileRow={(contact) => (
              <div className={cn('space-y-2 border-t border-rule py-4', SHEET_GUTTER)}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{contact.displayName}</span>
                  {!contact.isActive ? <Badge variant="draft">Inactive</Badge> : null}
                </div>
                <p className="break-all text-sm text-muted-foreground">{contact.email}</p>
                {accountCell(contact)}
                <div className="[&>div]:flex-wrap [&>div]:justify-start">{actions(contact)}</div>
              </div>
            )}
          />
        )}
      </ResourceState>

      <Dialog open={editing !== null} onOpenChange={(next) => !next && setEditing(null)}>
        <DialogContent variant="form">
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? 'Add volunteer' : 'Edit volunteer'}</DialogTitle>
            <DialogDescription>
              Roster emails go to this address, whether or not they have an account.
            </DialogDescription>
          </DialogHeader>
          <form noValidate onSubmit={save} className="space-y-4 panel">
            <RequiredLegend />
            <div className="space-y-1">
              <FieldLabel htmlFor="volunteer-name" required>
                Name
              </FieldLabel>
              <Input
                id="volunteer-name"
                required
                value={form.displayName}
                maxLength={120}
                autoComplete="off"
                onChange={(event) => setForm({ ...form, displayName: event.target.value })}
                {...fieldErrorProps('volunteer-name', errors.displayName)}
              />
              <FieldError
                id="volunteer-name"
                message={errors.displayName}
                reserveSpace={submitted}
              />
            </div>
            <div className="space-y-1">
              <FieldLabel htmlFor="volunteer-email" required>
                Email
              </FieldLabel>
              <Input
                id="volunteer-email"
                required
                type="email"
                value={form.email}
                maxLength={320}
                autoComplete="off"
                onChange={(event) => {
                  setForm({ ...form, email: event.target.value });
                  setExistingId(null);
                }}
                {...fieldErrorProps('volunteer-email', errors.email)}
              />
              <FieldError id="volunteer-email" message={errors.email} reserveSpace={submitted} />
              {existingId ? (
                <Button type="button" variant="link" className="px-0" onClick={openExisting}>
                  Open existing
                </Button>
              ) : null}
            </div>
            <div className="space-y-1">
              <Label htmlFor="volunteer-phone">Phone</Label>
              <Input
                id="volunteer-phone"
                type="tel"
                value={form.phoneE164}
                placeholder="+233201234567"
                maxLength={32}
                onChange={(event) => setForm({ ...form, phoneE164: event.target.value })}
                {...fieldErrorProps('volunteer-phone', errors.phoneE164)}
              />
              <FieldError
                id="volunteer-phone"
                message={errors.phoneE164}
                reserveSpace={submitted}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="volunteer-notes">Notes</Label>
              <Textarea
                id="volunteer-notes"
                value={form.notes}
                maxLength={500}
                aria-describedby="volunteer-notes-hint"
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
              />
              <p id="volunteer-notes-hint" className="text-sm text-muted-foreground">
                Only you see this, so never write about a patient
              </p>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving || !writable}>
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function VolunteersPage() {
  return (
    <RouteGuard
      requiredPermission="VOLUNTEER.ROSTER.MANAGE"
      requiresClinic
      clinicSurface="The volunteer directory"
    >
      <VolunteersContent />
    </RouteGuard>
  );
}
