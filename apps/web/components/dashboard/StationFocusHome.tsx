'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, MapPin } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { dayNumberLabel } from '@/lib/ops';
import {
  claimStationVisit,
  heldTooLongMinutes,
  minutesSince,
  patientName,
  setShiftStation,
  sortReviewQueue,
  type StationBoard,
  type StationVisit,
} from '@/lib/stations';
import { readStationDraft } from '@/lib/station-draft';
import { Button } from '@/components/ui/button';
import { InlineNotice } from '@/components/ops/OpsShared';
import { LineFlagChip } from '@/components/stations/LineFlags';
import { StationChoiceList } from '@/components/stations/StationChoiceList';
import { cn } from '@/lib/utils';

type BoardStation = StationBoard['stations'][number];

/** How many waiting patients the home lists before pointing to the station page. */
const WAITING_SHOWN = 4;

/**
 * A volunteer's home on shift with station focus on: their station and nothing else. Without a
 * station it asks where they are working; with one it shows the patient they are with (or the
 * next one to take) and who is waiting there. The rest of the app stays in the nav.
 */
export function StationFocusHome({
  clinicId,
  userId,
  shiftId,
  stations,
  online,
  onChanged,
}: {
  clinicId: string;
  userId: string;
  shiftId: string;
  stations: BoardStation[];
  online: boolean;
  onChanged: () => void;
}) {
  const router = useRouter();
  const getToken = useAuth();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const inFlight = useRef(false);

  const myStation = stations.find((station) => station.staff.some((m) => m.id === userId));
  const held = stations
    .flatMap((station) => station.visits)
    .find((visit) => visit.status === 'IN_PROGRESS' && visit.claimedBy?.id === userId);
  const queue = myStation
    ? (myStation.kind === 'REVIEW' ? sortReviewQueue(myStation.visits) : myStation.visits).filter(
        (visit) => visit.status === 'QUEUED',
      )
    : [];
  const beingSeen = myStation?.visits.filter((visit) => visit.status === 'IN_PROGRESS').length ?? 0;
  const next = queue[0] ?? null;

  const act = async (id: string, action: () => Promise<unknown>, after?: () => void) => {
    if (!getToken || inFlight.current) return;
    inFlight.current = true;
    setBusyId(id);
    setError(null);
    try {
      await action();
      after?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      onChanged();
    } finally {
      inFlight.current = false;
      setBusyId(null);
    }
  };
  const choose = (stationId: string | null) =>
    void act(
      stationId ?? 'none',
      () => setShiftStation(clinicId, shiftId, stationId, getToken!),
      () => {
        setChanging(false);
        onChanged();
      },
    );
  const take = (visit: StationVisit) =>
    void act(
      visit.id,
      () => claimStationVisit(clinicId, visit.id, getToken!),
      () => router.push(`/stations/visits/${visit.id}`),
    );

  if (!myStation || changing) {
    return (
      <section aria-labelledby="focus-choose" className="panel flex flex-col gap-4">
        <div>
          <h2 id="focus-choose" className="type-section-title">
            {changing ? 'Change station' : 'Where are you working today?'}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Your home shows only that station until you change it.
          </p>
        </div>
        {error ? <InlineNotice tone="error">{error}</InlineNotice> : null}
        <StationChoiceList
          stations={stations}
          currentId={myStation?.id}
          disabled={!online || busyId !== null}
          busyId={busyId}
          onChoose={choose}
        />
        {!online ? (
          <p className="text-sm text-muted-foreground">Choosing a station needs a connection.</p>
        ) : null}
        {changing ? (
          <Button variant="ghost" className="self-start" onClick={() => setChanging(false)}>
            Keep {myStation?.name}
          </Button>
        ) : null}
      </section>
    );
  }

  return (
    <section
      aria-labelledby="focus-station"
      className="panel flex flex-col gap-5"
      data-testid="station-focus"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            <MapPin aria-hidden="true" className="size-3.5" />
            Your station
          </p>
          <h2 id="focus-station" className="mt-1 break-words text-2xl font-semibold">
            {myStation.name}
          </h2>
          <p className="mt-1 text-sm tabular-nums text-muted-foreground">
            {queue.length} waiting · {beingSeen} being seen
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={!online || Boolean(held)}
          title={held ? 'Hand on or release your patient to change station.' : undefined}
          onClick={() => setChanging(true)}
        >
          Change
        </Button>
      </header>

      {error ? <InlineNotice tone="error">{error}</InlineNotice> : null}

      {held ? (
        <HeldCard clinicId={clinicId} userId={userId} visit={held} />
      ) : next ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
          <PatientLine visit={next} label="Next" />
          <Button disabled={!online || busyId !== null} onClick={() => take(next)}>
            {busyId === next.id ? 'Taking…' : 'Take patient'}
            <ArrowRight aria-hidden="true" />
          </Button>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
          Nobody is waiting. Patients appear here as soon as they are handed on.
        </p>
      )}

      {queue.length > (held ? 0 : 1) ? (
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Waiting here
          </h3>
          <ol className="mt-1 divide-y divide-border">
            {queue
              .slice(held ? 0 : 1)
              .slice(0, WAITING_SHOWN)
              .map((visit) => (
                <li key={visit.id} className="py-2.5">
                  <PatientLine visit={visit} />
                </li>
              ))}
          </ol>
        </div>
      ) : null}

      <Button asChild variant="outline" className="self-start">
        <Link href="/stations">Open {myStation.name}</Link>
      </Button>
    </section>
  );
}

function PatientLine({ visit, label }: { visit: StationVisit; label?: string }) {
  return (
    <div className="flex min-w-0 items-baseline gap-3">
      <span
        className="shrink-0 font-mono text-sm font-semibold tabular-nums"
        translate="no"
        aria-label={dayNumberLabel(visit.dayNumber)}
      >
        {visit.dayNumber ?? '–'}
      </span>
      <div className="min-w-0">
        <p className="break-words font-semibold">
          {label ? <span className="sr-only">{label}: </span> : null}
          {patientName(visit.patient)}
        </p>
        <p className="text-sm tabular-nums text-muted-foreground">
          Waiting {minutesSince(visit.queuedAt)} min
        </p>
        <LineFlagChip flags={visit.lineFlags} className="mt-1" />
      </div>
    </div>
  );
}

/** The patient you are with: the one thing to finish before taking anyone else. */
function HeldCard({
  clinicId,
  userId,
  visit,
}: {
  clinicId: string;
  userId: string;
  visit: StationVisit;
}) {
  const [draft, setDraft] = useState(false);
  useEffect(() => {
    void readStationDraft(clinicId, visit.id, userId).then((found) => setDraft(Boolean(found)));
  }, [clinicId, visit.id, userId]);
  const late = heldTooLongMinutes(visit);
  const minutes = visit.claimedAt ? minutesSince(visit.claimedAt) : 0;
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4',
        late !== null ? 'border-warning bg-warning-surface' : 'border-primary bg-selected',
      )}
      data-testid="station-focus-held"
    >
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          With you · {minutes} min
        </p>
        <p className="mt-1 break-words text-lg font-semibold">
          <span className="mr-2 font-mono tabular-nums" translate="no">
            {dayNumberLabel(visit.dayNumber)}
          </span>
          {patientName(visit.patient)}
        </p>
        <p className={cn('text-sm', late !== null ? 'text-warning-ink' : 'text-muted-foreground')}>
          {draft
            ? 'Unsaved answers on this device. Finish and hand on.'
            : late !== null
              ? 'Still here? Finish and hand on, or release them.'
              : 'Finish and hand on before taking anyone else.'}
        </p>
      </div>
      <Button asChild>
        <Link href={`/stations/visits/${visit.id}`}>
          Continue
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </div>
  );
}
