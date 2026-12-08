'use client';

import { AlertTriangle, OctagonAlert } from 'lucide-react';
import { MG_DL_PER_MMOL_L, formatGlucose, type GlucoseUnit } from '@nkwapa/db/measurement-units';
import {
  BP_ESCALATION_DIASTOLIC,
  BP_ESCALATION_SYSTOLIC,
  BP_REPEAT_PROMPT_DIASTOLIC,
  BP_REPEAT_PROMPT_SYSTOLIC,
} from '@nkwapa/db/bp-classification';
import {
  DM_FASTING_SUSPICION_MG_DL,
  DM_RANDOM_SUSPICION_MG_DL,
} from '@nkwapa/db/diabetes-thresholds';
import { DEFAULT_FOLLOW_UP_CONFIG } from '@nkwapa/db/follow-up-stratification';
import {
  worstLineFlag,
  type LineFlag,
  type LineFlagKind,
  type RaisedLineFlag,
} from '@nkwapa/db/station-line-flags';
import { InlineNotice } from '@/components/feedback/InlineNotice';
import { Badge } from '@/components/ui/badge';
import { useClinicUnits } from '@/lib/bootstrap-context';
import { formatOpsDateTime, formatOpsTime } from '@/lib/ops';
import { cn } from '@/lib/utils';

/** Red flags carried with the patient along the line (#415): words and an icon, never colour alone. */
export const LINE_FLAG_LABELS: Record<LineFlagKind, string> = {
  REFER_TODAY: 'Refer today',
  REPEAT_AT_REVIEW: 'Repeat at review',
};

/** "BP 184/112" or "Glucose 23.3 mmol/L", in the clinic's glucose unit. */
export function lineFlagReading(flag: RaisedLineFlag, glucoseUnit: GlucoseUnit): string {
  return flag.source === 'BP'
    ? `BP ${flag.systolic}/${flag.diastolic}`
    : `Glucose ${formatGlucose(flag.glucoseMgDl, glucoseUnit) ?? '–'}`;
}

/**
 * The line a flag's reading crossed, so "Refer today" is never a bare instruction. Every number is
 * the shared rule's own constant, in the clinic's glucose unit.
 */
export function lineFlagRule(flag: RaisedLineFlag, glucoseUnit: GlucoseUnit): string {
  const g = (mgDl: number) => formatGlucose(mgDl, glucoseUnit) ?? '';
  if (flag.source === 'BP') {
    return flag.kind === 'REFER_TODAY'
      ? `${BP_ESCALATION_SYSTOLIC}/${BP_ESCALATION_DIASTOLIC} or higher, or high with a danger symptom`
      : `${BP_REPEAT_PROMPT_SYSTOLIC}/${BP_REPEAT_PROMPT_DIASTOLIC} or higher: repeat it at review`;
  }
  return flag.kind === 'REFER_TODAY'
    ? `Above ${g(DEFAULT_FOLLOW_UP_CONFIG.dangerGlucoseMmol * MG_DL_PER_MMOL_L)}, or low with symptoms`
    : `Fasting ${g(DM_FASTING_SUSPICION_MG_DL)} or other ${g(DM_RANDOM_SUSPICION_MG_DL)} and up: confirm at review`;
}

/** The hand-off note a station suggests when it raised a flag: "BP 184/112, refer today". */
export function suggestedHandoffNote(flags: readonly RaisedLineFlag[], glucoseUnit: GlucoseUnit) {
  return flags
    .map(
      (flag) =>
        `${lineFlagReading(flag, glucoseUnit)}, ${LINE_FLAG_LABELS[flag.kind].toLowerCase()}`,
    )
    .join('; ');
}

/** The worst flag on a patient as one chip, or nothing. */
export function LineFlagChip({
  flags,
  className,
  ...props
}: {
  flags: readonly LineFlag[] | null | undefined;
  className?: string;
  'aria-hidden'?: 'true';
}) {
  const worst = worstLineFlag(flags);
  if (!worst) return null;
  const Icon = worst === 'REFER_TODAY' ? OctagonAlert : AlertTriangle;
  return (
    <Badge
      data-testid="line-flag-chip"
      variant={worst === 'REFER_TODAY' ? 'destructive' : 'warning'}
      className={cn('gap-1 whitespace-nowrap', className)}
      {...props}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {LINE_FLAG_LABELS[worst]}
    </Badge>
  );
}

/**
 * Every flag on the patient with the reading that raised it, where and when: "Refer today · BP
 * 184/112 at Blood pressure, 10:42". At the top of each station visit, and the review banner.
 */
export function LineFlagsNotice({
  flags,
  timezone,
  title,
  past = false,
}: {
  flags: readonly LineFlag[] | null | undefined;
  timezone: string;
  title: string;
  /** Flags from an earlier check-in: context, not an alarm, so shown quietly and with the date. */
  past?: boolean;
}) {
  const { glucoseUnit } = useClinicUnits();
  const worst = worstLineFlag(flags);
  if (!worst || !flags) return null;
  return (
    <InlineNotice tone={past ? 'info' : worst === 'REFER_TODAY' ? 'error' : 'warning'} live={false}>
      <div
        data-testid={past ? 'last-visit-flags-notice' : 'line-flags-notice'}
        className="space-y-1.5"
      >
        <p className="font-semibold">{title}</p>
        <ul className="space-y-1">
          {[...flags]
            .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'REFER_TODAY' ? -1 : 1))
            .map((flag) => (
              <li key={flag.source} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <LineFlagChip flags={[flag]} />
                <span>
                  {lineFlagReading(flag, glucoseUnit)} at {flag.stationName},{' '}
                  {past ? formatOpsDateTime(flag.at, timezone) : formatOpsTime(flag.at, timezone)}
                </span>
                <span className="basis-full text-sm opacity-80">
                  Line: {lineFlagRule(flag, glucoseUnit)}
                </span>
              </li>
            ))}
        </ul>
      </div>
    </InlineNotice>
  );
}
