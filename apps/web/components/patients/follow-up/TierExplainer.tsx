'use client';

import { useState } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import {
  DEFAULT_FOLLOW_UP_CONFIG,
  FOLLOW_UP_ACTION_LABELS,
  FOLLOW_UP_MISSING_INPUT_LABELS,
  FOLLOW_UP_TIER_LABELS,
  type FollowUpTier,
} from '@nkwapa/db/follow-up-stratification';
import { followUpTierMeanings } from '@nkwapa/db/follow-up-explain';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { useWideSheet } from '@/components/app-shell/ListToolbar';
import type { FollowUpAssessmentRow } from '@/lib/follow-up';
import { cn } from '@/lib/utils';
import { FollowUpTierBadge } from './FollowUpTierBadge';

const MEANINGS = followUpTierMeanings();
const meaningOf = (tier: FollowUpTier) => MEANINGS.find((m) => m.tier === tier)?.meaning ?? '';
const SIGNED = DEFAULT_FOLLOW_UP_CONFIG.signedOff;

/**
 * A tier you can open: what it means, why this patient is in it (their value against the line it
 * crossed), what happens next, and the whole ladder. With only a tier (a list row), it explains
 * the tier; with the assessment (the chart), it explains this patient's.
 */
export function TierExplainer({
  tier,
  assessment,
  stale = false,
  className,
}: {
  tier: FollowUpTier | null | undefined;
  assessment?: FollowUpAssessmentRow | null;
  stale?: boolean;
  className?: string;
}) {
  const value = assessment?.tier ?? tier ?? 'NOT_TIERED';
  const label = FOLLOW_UP_TIER_LABELS[value];
  const wide = useWideSheet();
  const [open, setOpen] = useState(false);
  const evidence = assessment?.evidence ?? [];

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          aria-label={`Follow-up tier ${label}. What this means`}
          className={cn(
            'group inline-flex touch-manipulation items-center gap-1 rounded-sm transition-transform duration-fast ease-out-strong active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            className,
          )}
        >
          <FollowUpTierBadge tier={value} stale={stale} />
          <Info
            aria-hidden="true"
            className="size-3.5 text-muted-foreground transition-colors duration-150 group-hover:text-foreground"
          />
        </button>
      </SheetTrigger>
      <SheetContent
        side={wide ? 'right' : 'bottom'}
        className={cn(
          'flex flex-col gap-0 p-0 pb-[env(safe-area-inset-bottom)]',
          wide ? 'w-full sm:max-w-md' : 'max-h-[85dvh]',
        )}
      >
        <SheetHeader className="px-5 pb-4 pr-16 text-left">
          <SheetTitle className="flex flex-wrap items-center gap-2 font-body">
            Follow-up tier
            <FollowUpTierBadge tier={value} stale={stale} />
          </SheetTitle>
          <SheetDescription>{meaningOf(value)}</SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-col gap-6 overflow-y-auto px-5 pb-6">
          {evidence.length ? (
            <section aria-labelledby="tier-why">
              <h3 id="tier-why" className="text-sm font-semibold">
                Why
              </h3>
              <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
                {evidence.map((row) => (
                  <li key={row.reason} className="px-3 py-2.5">
                    <p className="break-words text-sm font-medium">{row.label}</p>
                    {row.value || row.rule ? (
                      <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm">
                        {row.value ? (
                          <>
                            <dt className="text-muted-foreground">Patient</dt>
                            <dd className="break-words font-medium tabular-nums">{row.value}</dd>
                          </>
                        ) : null}
                        {row.rule ? (
                          <>
                            <dt className="text-muted-foreground">Line</dt>
                            <dd className="break-words tabular-nums text-muted-foreground">
                              {row.rule}
                            </dd>
                          </>
                        ) : null}
                      </dl>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : assessment === null ? (
            <p className="text-sm text-muted-foreground">
              No tier yet. One is worked out after the next save to this chart.
            </p>
          ) : null}

          {assessment?.actions.length ? (
            <TextList
              id="tier-next"
              title="Next"
              items={assessment.actions.map((action) => FOLLOW_UP_ACTION_LABELS[action])}
            />
          ) : null}
          {assessment?.missing.length ? (
            <TextList
              id="tier-missing"
              title="Not recorded yet"
              items={assessment.missing.map((input) => FOLLOW_UP_MISSING_INPUT_LABELS[input])}
            />
          ) : null}
          {stale ? (
            <p className="text-sm text-muted-foreground">
              Last known tier. It updates when this device is back online.
            </p>
          ) : null}

          <details className="group/ladder" open={!assessment}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <ChevronDown
                aria-hidden="true"
                className="size-4 transition-transform duration-200 ease-out group-open/ladder:rotate-180 motion-reduce:transition-none"
              />
              How tiers work
            </summary>
            <ol className="mt-1 flex flex-col gap-2">
              {MEANINGS.map((item) => (
                <li
                  key={item.tier}
                  aria-current={item.tier === value ? 'true' : undefined}
                  className={cn(
                    'grid grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-3 rounded-md px-2 py-1.5 text-sm',
                    item.tier === value && 'bg-selected',
                  )}
                >
                  <FollowUpTierBadge tier={item.tier} className="justify-self-start" />
                  <span className="break-words text-muted-foreground">{item.meaning}</span>
                </li>
              ))}
            </ol>
          </details>

          {SIGNED ? (
            <p className="text-xs text-muted-foreground">
              Criteria signed off {SIGNED.date} by {SIGNED.by}, {SIGNED.role.toLowerCase()}.
            </p>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function TextList({ id, title, items }: { id: string; title: string; items: string[] }) {
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className="text-sm font-semibold">
        {title}
      </h3>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
        {items.map((item) => (
          <li key={item} className="break-words">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}
