import { derivePersonOutcomes, type OutcomeVisit } from './research-outcomes';

const visit = (iso: string, values: Partial<OutcomeVisit> = {}): OutcomeVisit => ({
  at: new Date(iso),
  sbp: null,
  dbp: null,
  glucoseMgDl: null,
  hba1cPercent: null,
  ...values,
});

describe('derivePersonOutcomes', () => {
  it('returns nothing for a person with no visits', () => {
    expect(derivePersonOutcomes([])).toBeNull();
  });

  it('takes the baseline from the 2-week visit, not the screening reading', () => {
    const outcomes = derivePersonOutcomes([
      visit('2026-02-20T09:00:00Z', { sbp: 170, dbp: 100 }),
      visit('2026-03-06T09:00:00Z', { sbp: 149, dbp: 92, glucoseMgDl: 216, hba1cPercent: 7.8 }),
    ])!;
    expect(outcomes).toMatchObject({
      baseline_sbp: 149,
      baseline_dbp: 92,
      htn_severity_baseline: 1,
      baseline_rbs: 12,
      baseline_hba1c: 7.8,
      entered_cohort: 1,
    });
  });

  it('scores the 6- and 12-month windows, nearest visit first', () => {
    const outcomes = derivePersonOutcomes([
      visit('2026-02-20T09:00:00Z', { sbp: 170, dbp: 100 }),
      visit('2026-03-06T09:00:00Z', { sbp: 149, dbp: 92, glucoseMgDl: 216, hba1cPercent: 7.8 }),
      // Both in the 6-month window; August 20 is nearer the target.
      visit('2026-07-25T09:00:00Z', { sbp: 150, dbp: 95 }),
      visit('2026-08-20T09:00:00Z', { sbp: 138, dbp: 86, hba1cPercent: 6.9 }),
      visit('2027-02-18T09:00:00Z', { sbp: 135, dbp: 85, glucoseMgDl: 180, hba1cPercent: 6.6 }),
    ])!;
    expect(outcomes).toMatchObject({
      retained_6m: 1,
      controlled_6m: 1,
      sbp_change_6m: -11,
      dm_controlled_6m: 1,
      retained_12m: 1,
      controlled_12m: 1,
      sbp_change_12m: -14,
      rbs_change_12m: -2,
      dm_controlled_12m: 1,
      hba1c_change_12m: -1.2,
    });
  });

  it('codes a missing window as 9 and a visit without a reading as retained only', () => {
    const outcomes = derivePersonOutcomes([
      visit('2026-02-20T09:00:00Z', { sbp: 170, dbp: 100 }),
      visit('2026-03-06T09:00:00Z', { sbp: 165, dbp: 104 }),
      visit('2026-08-20T09:00:00Z'),
    ])!;
    expect(outcomes).toMatchObject({
      htn_severity_baseline: 2,
      retained_6m: 1,
      controlled_6m: 9,
      sbp_change_6m: null,
      retained_12m: 0,
      controlled_12m: 9,
      dm_controlled_12m: 9,
    });
  });

  it('leaves a person with no 2-week visit outside the cohort', () => {
    const outcomes = derivePersonOutcomes([
      visit('2026-02-20T09:00:00Z', { sbp: 170, dbp: 100 }),
      visit('2026-05-20T09:00:00Z', { sbp: 150, dbp: 95 }),
    ])!;
    expect(outcomes).toMatchObject({ baseline_sbp: null, entered_cohort: 0 });
  });

  it.each([
    [185, 95, 3],
    [150, 112, 3],
    [175, 100, 2],
    [140, 80, 1],
    [139, 89, null],
  ])('grades a baseline of %i/%i as stage %s', (sbp, dbp, stage) => {
    const outcomes = derivePersonOutcomes([
      visit('2026-02-20T09:00:00Z'),
      visit('2026-03-06T09:00:00Z', { sbp, dbp }),
    ])!;
    expect(outcomes.htn_severity_baseline).toBe(stage);
  });
});
