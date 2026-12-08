'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, UserRound } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useBootstrap } from '@/lib/bootstrap-context';
import { getBootstrapActiveClinicId } from '@/lib/bootstrap-clinics';
import { db } from '@/lib/db';
import { isWebFeatureEnabled } from '@/lib/feature-flags';
import { getTodayInTimeZone } from '@/lib/ops';
import { opsCacheKey, readOpsCache } from '@/lib/ops-cache';
import { showAppNotification } from '@/lib/browser-notifications';
import {
  StationRequestError,
  fetchStationVisit,
  heldTooLongMinutes,
  patientName,
  type StationVisit,
} from '@/lib/stations';
import { useSync } from '@/app/ServiceWorkerAndSyncProvider';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';

const CHECK_MS = 60_000;

function isHeldCopy(data: unknown): data is { visit: StationVisit } {
  const visit = (data as { visit?: Partial<StationVisit> } | null)?.visit;
  return Boolean(visit?.id && visit.station && visit.patient);
}

/**
 * Station focus: a slim reminder on every page while a volunteer is still with a patient, so a
 * patient is never left half-done. It reads the visit copy this device keeps for the patient it
 * holds (#423), checks it against the server when online, and nudges once when the patient has
 * been held longer than the station's limit.
 */
export function HeldPatientBar() {
  const enabled = isWebFeatureEnabled('stationWorkflow') && isWebFeatureEnabled('stationFocus');
  const bootstrap = useBootstrap()?.bootstrap ?? null;
  const clinicId = getBootstrapActiveClinicId(bootstrap);
  const userId = bootstrap?.userId;
  const getToken = useAuth();
  const { isOnline } = useSync();
  const pathname = usePathname();
  const { showToast } = useToast();
  const [visit, setVisit] = useState<StationVisit | null>(null);
  const [, setTick] = useState(0);
  const nudged = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || !clinicId || !userId) return;
    let cancelled = false;
    const check = async () => {
      const copy = await readOpsCache(db, {
        clinicId,
        kind: 'station-visit',
        date: getTodayInTimeZone(),
        isValid: isHeldCopy,
      });
      let held = copy?.data.visit.claimedBy?.id === userId ? copy.data.visit : null;
      if (held && isOnline && getToken) {
        try {
          const live = await fetchStationVisit(clinicId, held.id, getToken);
          if (live.status !== 'IN_PROGRESS' || live.claimedBy?.id !== userId) {
            await db.ops_cache.delete(opsCacheKey(clinicId, 'station-visit')).catch(() => {});
            held = null;
          } else {
            held = live;
          }
        } catch (error) {
          // Refused (moved on, gone): forget it. Unanswered: keep the reminder.
          if (error instanceof StationRequestError) held = null;
        }
      }
      if (!cancelled) {
        setVisit(held);
        setTick((n) => n + 1);
      }
    };
    void check();
    const timer = setInterval(() => void check(), CHECK_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [enabled, clinicId, userId, isOnline, getToken, pathname]);

  const late = visit ? heldTooLongMinutes(visit) : null;
  useEffect(() => {
    if (!visit || late === null || nudged.current === visit.id) return;
    nudged.current = visit.id;
    const name = patientName(visit.patient);
    showToast({
      tone: 'warning',
      title: `${name} is still with you`,
      description: 'Finish and hand them on, or release them for someone else.',
    });
    void showAppNotification({
      title: 'A patient is still with you',
      body: 'Finish and hand them on, or release them.',
      url: `/stations/visits/${visit.id}`,
      tag: 'held-patient',
    });
  }, [visit, late, showToast]);

  // Hidden where the held patient is already on screen: the visit, the stations page, the home.
  if (!visit || [`/stations/visits/${visit.id}`, '/stations', '/dashboard'].includes(pathname))
    return null;
  return (
    <div
      role="status"
      data-testid="held-patient-bar"
      className={cn(
        'held-patient-bar flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border px-4 py-2.5 print:hidden',
        late !== null
          ? 'border-warning bg-warning-surface text-warning-ink'
          : 'border-primary/30 bg-selected',
      )}
    >
      <p className="flex min-w-0 items-center gap-2 text-sm">
        <UserRound aria-hidden="true" className="size-4 shrink-0" />
        <span className="min-w-0 break-words">
          <strong className="font-semibold">{patientName(visit.patient)}</strong> is still with you
          at {visit.station.name}
          {late !== null ? ` · ${late} min` : ''}
        </span>
      </p>
      <Link
        href={`/stations/visits/${visit.id}`}
        className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline-offset-4 hover:underline compact:min-h-9"
      >
        Continue
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </div>
  );
}
