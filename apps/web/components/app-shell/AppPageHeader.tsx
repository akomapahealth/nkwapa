'use client';

import { InfoHint } from '@/components/ui/info-hint';
import { cn } from '@/lib/utils';

export function AppPageHeader({
  context,
  breadcrumbs,
  title,
  count,
  description,
  hideDescriptionOnPhone,
  hint,
  helpTitle,
  helpText,
  actions,
  badges,
  className,
}: {
  /**
   * Facts the title cannot carry, such as the station a visit is at. Never a category label: the
   * uppercase kicker above page titles was retired in R7.1 (MASTER section 4.4).
   */
  context?: string;
  breadcrumbs?: React.ReactNode;
  title: string;
  /**
   * How many records the page lists, beside the title as in the R0 pilot ("Patients 38"). Leave
   * it out until the total is known: a guessed or loading count is worse than none.
   */
  count?: number;
  /** One short line (under ~70 characters) that changes what the reader does next. */
  description?: React.ReactNode;
  /** Drop the description below 600px, where the title already says it and space is short. */
  hideDescriptionOnPhone?: boolean;
  /** One sentence of help, shown in a bubble beside the title. */
  hint?: string;
  /** A short name for longer help; the bubble's heading when `helpText` is set. */
  helpTitle?: string;
  /**
   * Longer help, also in the bubble. A page header never expands in place: content a user must
   * read to work safely is not header help, and goes in a ProgressiveHelp in the page body.
   */
  helpText?: React.ReactNode;
  actions?: React.ReactNode;
  badges?: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        // On the canvas, not in a box. Type and space carry the hierarchy (W3 polish): a hairline
        // under the header doubled up with the group rule of the first section below it.
        'pb-1 pt-1',
        className,
      )}
    >
      {breadcrumbs ? <div className="mb-2">{breadcrumbs}</div> : null}
      {/* A short action (an icon, one button) sits on the title's row even on a phone; a longer row
          does not fit beside the title's 55% and wraps below it. */}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-3 lg:flex-nowrap lg:items-end">
        <div className="min-w-0 max-w-3xl flex-[1_1_55%]">
          {context ? <p className="text-sm text-muted-foreground">{context}</p> : null}
          {/*
            The title and its help flow as one line of text. The trigger is inline and
            `align-middle`, so it sits on the title's last line at the middle of its x-height,
            whatever the title wraps to. As a flex sibling with `items-start` and a hand-tuned
            `mt-1` it lined up with nothing, and wrapped onto a line of its own on phones.
          */}
          <div className={cn('type-page-title', context && 'mt-1')}>
            <h1 className="inline align-middle text-foreground">{title}</h1>
            {count !== undefined ? (
              // Beside the h1, not in it: the page's name stays "Patients", the total is read after.
              <span className="ml-2 align-middle font-mono text-sm font-normal tabular-nums tracking-normal text-muted-foreground">
                <span className="sr-only">Total </span>
                {count.toLocaleString('en-GB')}
              </span>
            ) : null}
            {helpText ? (
              <InfoHint label={helpTitle ?? 'How this page works'} className="ml-2">
                <div className="space-y-2">
                  {hint ? <p>{hint}</p> : null}
                  <div>{helpText}</div>
                </div>
              </InfoHint>
            ) : hint ? (
              <InfoHint label={hint} className="ml-2" />
            ) : null}
          </div>
          {description ? (
            <p
              className={cn(
                'type-body mt-1.5 max-w-2xl text-pretty text-muted-foreground',
                hideDescriptionOnPhone && 'hidden compact:block',
              )}
            >
              {description}
            </p>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 compact:gap-3 [&:has([role=group])]:basis-full compact:[&:has([role=group])]:basis-auto lg:justify-end">
          {/* Own row: in the phone column a bare tag stretched to the full width like a bar. */}
          {badges ? (
            <div className="flex basis-full flex-wrap items-center gap-2 lg:basis-auto">
              {badges}
            </div>
          ) : null}
          {actions}
        </div>
      </div>
    </section>
  );
}
