'use client';

import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { StationBoard } from '@/lib/stations';
import { cn } from '@/lib/utils';

type BoardStation = StationBoard['stations'][number];

/**
 * The open stations as a list to choose from: the Stations page's sheet and the dashboard's
 * "Where are you working?" step share it. Choosing your own station again clears it.
 */
export function StationChoiceList({
  stations,
  currentId,
  disabled,
  busyId,
  onChoose,
}: {
  stations: BoardStation[];
  currentId: string | null | undefined;
  disabled: boolean;
  busyId?: string | null;
  onChoose: (stationId: string | null) => void;
}) {
  if (!stations.length) {
    return <p className="text-sm text-muted-foreground">No stations are open.</p>;
  }
  return (
    <ul className="flex flex-col gap-2" aria-label="Stations">
      {stations.map((station) => {
        const mine = currentId === station.id;
        const waiting = station.visits.filter((visit) => visit.status === 'QUEUED').length;
        return (
          <li key={station.id}>
            <Button
              variant="outline"
              aria-pressed={mine}
              disabled={disabled}
              className={cn(
                'h-auto min-h-12 w-full justify-between gap-4 whitespace-normal py-3 text-left',
                mine && 'border-primary bg-selected',
              )}
              onClick={() => onChoose(mine ? null : station.id)}
            >
              <span className="flex min-w-0 items-center gap-2 break-words font-semibold">
                {mine ? (
                  <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />
                ) : null}
                {busyId === station.id ? 'Choosing…' : station.name}
              </span>
              <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">
                {waiting} waiting
              </span>
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
