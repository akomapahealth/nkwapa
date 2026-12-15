import { Check, CornerDownRight, MapPin, SkipForward } from 'lucide-react';
import { cn } from '@/lib/utils';
import { suggestedNextStation, type ClinicStation, type StationVisit } from '@/lib/stations';

/**
 * Where this patient is in the clinic's sequence: the stop they just finished (as recorded), the
 * station they are at, and where they go next if nobody changes it. Only what the line records is
 * shown: earlier stops are not marked done, and "then" is the default, not a promise.
 */
export function JourneyPath({
  visit,
  stations,
}: {
  visit: StationVisit;
  stations: readonly ClinicStation[];
}) {
  const previous = visit.previous;
  const next = suggestedNextStation(stations, visit.station.id);
  const skipped = previous?.status === 'SKIPPED';
  const steps = [
    previous
      ? {
          key: 'previous',
          label: previous.station.name,
          note: skipped ? 'Skipped' : 'Done',
          state: skipped ? ('skipped' as const) : ('done' as const),
        }
      : null,
    { key: 'here', label: visit.station.name, note: 'Here now', state: 'here' as const },
    next ? { key: 'next', label: next.name, note: 'Then', state: 'next' as const } : null,
  ].filter((step): step is NonNullable<typeof step> => step !== null);

  const summary = [
    previous ? `${previous.station.name} ${skipped ? 'skipped' : 'done'}` : null,
    `here for ${visit.station.name}`,
    next ? `then ${next.name}` : 'review ends the session',
  ]
    .filter(Boolean)
    .join(', ');

  const icon = (state: (typeof steps)[number]['state']) =>
    state === 'done' ? (
      <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />
    ) : state === 'skipped' ? (
      <SkipForward aria-hidden="true" className="size-3" />
    ) : state === 'here' ? (
      <MapPin aria-hidden="true" className="size-3.5" />
    ) : (
      <CornerDownRight aria-hidden="true" className="size-3.5" />
    );
  const dot = (state: (typeof steps)[number]['state']) =>
    cn(
      'grid size-6 shrink-0 place-items-center rounded-full border',
      state === 'done' && 'border-primary bg-primary text-primary-foreground',
      state === 'skipped' && 'border-border bg-muted text-muted-foreground',
      state === 'here' && 'border-deep bg-secondary text-deep',
      state === 'next' && 'border-dashed border-primary/60 bg-card text-primary',
    );

  return (
    <ol aria-label={`Journey: ${summary}`} className="relative space-y-2" data-journey>
      {steps.map((step, index) => (
        <li key={step.key} className="relative flex items-center gap-3">
          {index < steps.length - 1 ? (
            <span
              aria-hidden="true"
              className="absolute left-3 top-6 h-2 w-0.5 -translate-x-1/2 bg-primary/40"
            />
          ) : null}
          <span className={dot(step.state)}>{icon(step.state)}</span>
          <span className="min-w-0 text-sm">
            <span className={cn('break-words', step.state === 'here' && 'font-semibold')}>
              {step.label}
            </span>
            <span className="ml-2 text-xs text-muted-foreground">{step.note}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
