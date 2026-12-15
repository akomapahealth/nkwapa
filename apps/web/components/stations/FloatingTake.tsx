'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { dayNumberLabel } from '@/lib/ops';
import { minutesSince, patientName, type StationVisit } from '@/lib/stations';

/** How long a newly bound patient is shown before the button accepts a tap. */
export const SWITCH_SETTLE_MS = 900;

/**
 * The phone's floating "Take {patient}" control. It is bound to whoever is next in this station's
 * line right now, so the label and the claim always name the same visit. When the line changes
 * under a thumb, the button pauses briefly and says so, so a tap meant for one patient never
 * claims another. Claim locking, refusals and permissions stay with the page and the server.
 */
export function FloatingTake({
  visit,
  canClaim,
  busy,
  reason,
  error,
  onTake,
}: {
  visit: StationVisit;
  canClaim: boolean;
  busy: boolean;
  /** Why taking is unavailable right now (offline, holding a patient); shown on the button. */
  reason: string | null;
  /** The last refusal, so a lost race is explained where the volunteer is looking. */
  error: string | null;
  onTake: (visit: StationVisit) => void;
}) {
  const name = patientName(visit.patient);
  const bound = useRef(visit.id);
  const [switchedTo, setSwitchedTo] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    if (bound.current === visit.id) return;
    bound.current = visit.id;
    setSwitchedTo(visit.id);
    setAnnouncement(`Next patient is now ${name}.`);
    const timer = window.setTimeout(() => setSwitchedTo(null), SWITCH_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [visit.id, name]);

  // Reserve the control's height below the page, so the last row always scrolls clear of it.
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const observer = new ResizeObserver(([entry]) => {
      root.style.setProperty('--floating-take-height', `${Math.ceil(entry.contentRect.height)}px`);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--floating-take-height');
    };
  }, []);

  // A refusal names the patient it was about: the line may move on before it is read.
  const [refused, setRefused] = useState<{ error: string; name: string } | null>(null);
  if (error && refused?.error !== error) setRefused({ error, name });
  else if (!error && refused) setRefused(null);

  const settling = switchedTo === visit.id;
  const disabled = !canClaim || busy || settling;
  const wait = minutesSince(visit.queuedAt);
  const detail = busy
    ? 'Taking…'
    : settling
      ? 'Next patient changed'
      : (reason ??
        (visit.dayNumber
          ? `${dayNumberLabel(visit.dayNumber)} · waiting ${wait} min`
          : `Waiting ${wait} min`));

  return (
    <div
      ref={host}
      data-floating-take
      data-testid="station-floating-take"
      className="floating-take fixed inset-x-0 z-30 px-4 compact:hidden"
    >
      {refused ? (
        <p
          role="alert"
          className="mb-2 rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive shadow-sm"
        >
          <span className="font-semibold">Not taken: {refused.name}.</span> {refused.error}
        </p>
      ) : null}
      <Button
        disabled={disabled}
        aria-describedby="floating-take-detail"
        onClick={() => {
          if (!disabled) onTake(visit);
        }}
        data-switching={settling || undefined}
        className={cn(
          // Opaque in every state: a floating control must never show the page through it.
          'floating-take-button h-auto min-h-14 w-full min-w-0 justify-between gap-3 px-4 py-2.5 text-left shadow-lg disabled:opacity-100',
          disabled && !settling && !busy && 'border border-border bg-muted text-foreground',
        )}
      >
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-base font-semibold" key={visit.id}>
            Take {name}
          </span>
          <span id="floating-take-detail" className="truncate text-xs font-medium opacity-90">
            {detail}
          </span>
        </span>
        <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
      </Button>
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}
