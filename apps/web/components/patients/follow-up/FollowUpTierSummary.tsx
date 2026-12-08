'use client';

import type { FollowUpAssessmentRow } from '@/lib/follow-up';
import { TierExplainer } from './TierExplainer';

/**
 * The tier in the chart header (#336). Opening it shows why: each rule that fired with this
 * patient's value and the line it crossed, what happens next, and how the tiers work.
 */
export function FollowUpTierSummary({
  assessment,
  stale,
}: {
  assessment: FollowUpAssessmentRow | null;
  stale: boolean;
}) {
  return (
    <span className="inline-flex items-center" data-testid="follow-up-tier">
      <TierExplainer tier={assessment?.tier} assessment={assessment} stale={stale} />
    </span>
  );
}
