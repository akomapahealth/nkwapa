import { explainAssessment, followUpTierMeanings } from './follow-up-explain';
import { DEFAULT_FOLLOW_UP_CONFIG } from './follow-up-stratification';

const snapshot = {
  ageYears: 56,
  sex: 'FEMALE',
  smoker: false,
  bmi: 29.46,
  readings: [
    { systolic: 150, diastolic: 95, at: '2026-11-02T10:00:00.000Z', measured: true },
    { systolic: 168, diastolic: 104, at: '2026-12-03T10:05:00.000Z', measured: true },
    { systolic: 190, diastolic: 120, at: '2026-12-04T09:00:00.000Z', measured: false },
    { systolic: 172, diastolic: 101, at: '2026-11-20T09:00:00.000Z', measured: true },
  ],
  glucose: { mgDl: 340, context: 'RANDOM', at: '2026-12-03T11:00:00.000Z' },
};

describe('explainAssessment', () => {
  it('gives the measured readings behind "high on two days", newest first, home readings left out', () => {
    const [row] = explainAssessment(
      { reasons: ['BP_PERSISTENTLY_HIGH'], cvdRiskPercent: null },
      snapshot,
    );
    expect(row).toEqual({
      reason: 'BP_PERSISTENTLY_HIGH',
      label: 'High blood pressure on two different days',
      value: '168/104 on 3 Dec 2026, 172/101 on 20 Nov 2026',
      rule: '160/100 or higher on two different days',
    });
  });

  it('shows glucose in both units against the danger line', () => {
    const [row] = explainAssessment(
      { reasons: ['DANGER_GLUCOSE_VERY_HIGH'], cvdRiskPercent: null },
      snapshot,
    );
    expect(row.value).toBe('18.9 mmol/L (340 mg/dL) on 3 Dec 2026');
    expect(row.rule).toBe('Above 18.0 mmol/L');
  });

  it('names the chart inputs with the risk', () => {
    const [row] = explainAssessment({ reasons: ['CHART_RISK'], cvdRiskPercent: 12 }, snapshot);
    expect(row.value).toBe('12% (age 56, female, does not smoke, systolic 168, BMI 29.5)');
    expect(row.rule).toBe('High 20%+, Moderate 10%+, Low-moderate 5%+');
  });

  it('uses the signed-off danger line, 180/110', () => {
    const [row] = explainAssessment(
      { reasons: ['SEVERE_BP_ASYMPTOMATIC'], cvdRiskPercent: null },
      snapshot,
    );
    expect(row.rule).toBe('180/110 or higher');
  });

  it('survives an empty or missing snapshot and ignores unknown codes', () => {
    expect(
      explainAssessment(
        { reasons: ['SEVERE_BP_ASYMPTOMATIC', 'NOT_A_RULE'], cvdRiskPercent: null },
        null,
      ),
    ).toEqual([
      {
        reason: 'SEVERE_BP_ASYMPTOMATIC',
        label: 'Very high blood pressure, no danger symptoms',
        value: null,
        rule: '180/110 or higher',
      },
    ]);
  });
});

describe('followUpTierMeanings', () => {
  it('describes every tier, with the visit rhythm from the config', () => {
    const meanings = followUpTierMeanings();
    expect(meanings.map((m) => m.tier)).toEqual([
      'URGENT',
      'HIGH',
      'MODERATE',
      'LOW_MODERATE',
      'STABLE',
      'LOW',
      'NOT_TIERED',
    ]);
    expect(meanings.find((m) => m.tier === 'LOW')?.meaning).toBe(
      'Under 5% heart risk in 10 years. Seen every 12 months.',
    );
    expect(meanings.find((m) => m.tier === 'HIGH')?.meaning).toContain(
      'Seen every 2 months, every 3 months once at target.',
    );
    expect(DEFAULT_FOLLOW_UP_CONFIG.signedOff).not.toBeNull();
  });
});
