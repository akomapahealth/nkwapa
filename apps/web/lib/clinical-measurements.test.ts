const mockVitalsPut = jest.fn().mockResolvedValue(undefined);
const mockTobaccoPut = jest.fn().mockResolvedValue(undefined);
const mockOutboxAdd = jest.fn().mockResolvedValue(undefined);
const mockTransaction = jest.fn(async (...args: unknown[]) => {
  const callback = args.at(-1) as () => Promise<void>;
  await callback();
});

jest.mock('./db', () => ({
  db: {
    vitals: { put: mockVitalsPut },
    tobacco_screenings: { put: mockTobaccoPut },
    outbox: { add: mockOutboxAdd },
    transaction: mockTransaction,
  },
}));

import {
  derivedBmi,
  saveClinicalMeasurementsOffline,
  validateClinicalMeasurements,
  type TobaccoFormValues,
  type VitalsFormValues,
} from './clinical-measurements';

const vitals: VitalsFormValues = {
  systolicBp: '120',
  diastolicBp: '80',
  bpSite: 'LEFT_ARM',
  bpSiteOther: '',
  patientPosition: 'SITTING',
  patientPositionOther: '',
  cuffSize: 'ADULT',
  cuffSizeOther: '',
  pulseBpm: '72',
  temperatureValue: '98.6',
  temperatureUnit: 'FAHRENHEIT',
  temperatureSource: 'ORAL',
  temperatureSourceOther: '',
  respiratoryRate: '16',
  spo2Percent: '98',
  weight: '70',
  height: '170',
  heightFeet: '',
  heightInches: '',
  bodyUnit: 'METRIC',
  notes: '',
};

const tobacco: TobaccoFormValues = {
  smokingStatus: 'NEVER',
  smokelessTobaccoStatus: 'NOT_ASSESSED',
  passiveExposure: 'NO',
  readinessToQuit: 'NOT_APPLICABLE',
  counselingGiven: 'NO',
};

describe('clinical measurement offline helpers', () => {
  beforeEach(() => jest.clearAllMocks());

  it('validates relationships and derives BMI', () => {
    expect(validateClinicalMeasurements(vitals, tobacco)).toEqual({});
    expect(derivedBmi(vitals)).toBe(24.2);

    expect(validateClinicalMeasurements({ ...vitals, diastolicBp: '' }, tobacco)).toMatchObject({
      systolicBp: expect.any(String),
      diastolicBp: expect.any(String),
    });
    expect(
      validateClinicalMeasurements(
        { ...vitals, temperatureSource: '', temperatureValue: '98.6' },
        tobacco,
      ),
    ).toMatchObject({ temperatureSource: expect.any(String) });
  });

  it('writes vitals, tobacco, and one bundle mutation in a single Dexie transaction', async () => {
    const result = await saveClinicalMeasurementsOffline({
      clinicId: 'clinic-1',
      encounterId: 'encounter-1',
      vitalsId: 'vitals-1',
      tobaccoScreeningId: 'tobacco-1',
      vitals,
      tobacco,
      markTobaccoReviewed: true,
    });

    expect(result.errors).toEqual({});
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockVitalsPut).toHaveBeenCalledWith(
      expect.objectContaining({ temperatureCelsius: 37, bmi: 24.2 }),
    );
    expect(mockTobaccoPut).toHaveBeenCalledWith(expect.objectContaining({ reviewPending: true }));
    expect(mockOutboxAdd).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: 'encounter_vitals_bundle' }),
    );
  });

  describe('temperature is queued in a shape the server will accept', () => {
    // apps/api/src/sync/clinical-measurements.service.ts requires temperature value, unit,
    // and source to be all present or all absent. Sending the form's default unit next to an
    // empty temperature produced a mutation the server rejected with VALIDATION_ERROR on
    // every retry. lib/sync.ts only removes an outbox row on APPLIED, so that one bad
    // mutation made the queue permanently undrainable and the pending counter never cleared.
    const queuedVitals = () => {
      const call = mockOutboxAdd.mock.calls.at(-1)?.[0] as { payloadJson: string };
      return (JSON.parse(call.payloadJson) as { vitals: Record<string, unknown> }).vitals;
    };

    it('omits the unit when no temperature was recorded', async () => {
      await saveClinicalMeasurementsOffline({
        clinicId: 'clinic-1',
        encounterId: 'encounter-1',
        vitalsId: 'vitals-1',
        tobaccoScreeningId: 'tobacco-1',
        vitals: { ...vitals, temperatureValue: '', temperatureSource: '' },
        tobacco,
      });

      const queued = queuedVitals();
      expect(queued.temperatureValue).toBeNull();
      expect(queued.temperatureUnit).toBeNull();
      expect(queued.temperatureSource).toBeNull();
    });

    it('keeps value, unit, and source together when a temperature was recorded', async () => {
      await saveClinicalMeasurementsOffline({
        clinicId: 'clinic-1',
        encounterId: 'encounter-1',
        vitalsId: 'vitals-1',
        tobaccoScreeningId: 'tobacco-1',
        vitals,
        tobacco,
      });

      const queued = queuedVitals();
      expect(queued.temperatureValue).toBe(98.6);
      expect(queued.temperatureUnit).toBe('FAHRENHEIT');
      expect(queued.temperatureSource).toBe('ORAL');
    });

    it('queues an otherwise empty vitals form with every optional field absent', async () => {
      const empty: VitalsFormValues = {
        systolicBp: '',
        diastolicBp: '',
        bpSite: '',
        bpSiteOther: '',
        patientPosition: '',
        patientPositionOther: '',
        cuffSize: '',
        cuffSizeOther: '',
        pulseBpm: '',
        temperatureValue: '',
        temperatureUnit: 'CELSIUS',
        temperatureSource: '',
        temperatureSourceOther: '',
        respiratoryRate: '',
        spo2Percent: '',
        weight: '',
        height: '',
        heightFeet: '',
        heightInches: '',
        bodyUnit: 'METRIC',
        notes: '',
      };

      const result = await saveClinicalMeasurementsOffline({
        clinicId: 'clinic-1',
        encounterId: 'encounter-1',
        vitalsId: 'vitals-1',
        tobaccoScreeningId: 'tobacco-1',
        vitals: empty,
        tobacco,
      });

      expect(result.errors).toEqual({});
      const queued = queuedVitals();
      // Each paired group must be wholly absent, matching the server's pairing rules.
      expect(queued.systolicBp).toBeNull();
      expect(queued.diastolicBp).toBeNull();
      expect(queued.temperatureValue).toBeNull();
      expect(queued.temperatureUnit).toBeNull();
      expect(queued.temperatureSource).toBeNull();
    });
  });
  // A station records only its own group into the shared Vitals row (#167).
  describe('in a clinic that records lb and feet and inches', () => {
    const us: VitalsFormValues = {
      ...vitals,
      bodyUnit: 'US',
      weight: '154.3',
      height: '',
      heightFeet: '5',
      heightInches: '7',
    };

    it('queues weight and height in kg and cm, and derives BMI from them', async () => {
      const result = await saveClinicalMeasurementsOffline({
        clinicId: 'clinic-1',
        encounterId: 'encounter-1',
        vitalsId: 'vitals-1',
        tobaccoScreeningId: 'tobacco-1',
        vitals: us,
        tobacco,
        sections: ['anthropometry'],
      });

      const payload = JSON.parse(String(result.outbox?.payloadJson)) as {
        vitals: Record<string, unknown>;
      };
      expect(payload.vitals).toMatchObject({ weightKg: 69.99, heightCm: 170.18 });
      expect(derivedBmi(us)).toBe(24.2);
    });

    it('keeps an unedited stored weight and height exactly', () => {
      const shown = { ...us, weight: '154.3', heightFeet: '5', heightInches: '6.9' };
      expect(derivedBmi({ ...shown, stored: { weightKg: 70, heightCm: 170 } })).toBe(
        derivedBmi({ ...vitals }),
      );
    });

    it('reports a bad height on the anthropometry station', async () => {
      const result = await saveClinicalMeasurementsOffline({
        clinicId: 'clinic-1',
        encounterId: 'encounter-1',
        vitalsId: 'vitals-1',
        tobaccoScreeningId: 'tobacco-1',
        vitals: { ...us, heightInches: '13' },
        tobacco,
        sections: ['anthropometry'],
      });
      expect(result.errors).toHaveProperty('height');
    });
  });

  describe('sectioned saves', () => {
    it('queues a schemaVersion 2 bundle carrying only the blood pressure fields', async () => {
      const result = await saveClinicalMeasurementsOffline({
        clinicId: 'clinic-1',
        encounterId: 'encounter-1',
        vitalsId: 'vitals-1',
        tobaccoScreeningId: 'tobacco-1',
        vitals,
        tobacco,
        sections: ['bloodPressure'],
      });

      const payload = JSON.parse(String(result.outbox?.payloadJson)) as Record<string, unknown>;
      expect(payload).toMatchObject({ schemaVersion: 2, sections: ['bloodPressure'] });
      expect(payload).not.toHaveProperty('tobacco');
      expect(Object.keys(payload.vitals as object).sort()).toEqual(
        [
          'bpLastChecked',
          'bpSite',
          'bpSiteOther',
          'bpSystolicReadings',
          'bpDiastolicReadings',
          'cuffSize',
          'cuffSizeOther',
          'diastolicBp',
          'patientPosition',
          'patientPositionOther',
          'pulseBpm',
          'pulseReadings',
          'systolicBp',
        ].sort(),
      );
      expect(mockTobaccoPut).not.toHaveBeenCalled();
    });

    it('sends the pulse of each reading only when every reading has one', async () => {
      const save = (bpReadings: VitalsFormValues['bpReadings']) =>
        saveClinicalMeasurementsOffline({
          clinicId: 'clinic-1',
          encounterId: 'encounter-1',
          vitalsId: 'vitals-1',
          tobaccoScreeningId: 'tobacco-1',
          vitals: { ...vitals, systolicBp: '141', diastolicBp: '90', pulseBpm: '80', bpReadings },
          tobacco,
          sections: ['bloodPressure'],
        });
      const sent = async (bpReadings: VitalsFormValues['bpReadings']) =>
        JSON.parse(String((await save(bpReadings)).outbox?.payloadJson)).vitals;

      const full = [
        { systolic: 160, diastolic: 100, pulse: 96 },
        { systolic: 142, diastolic: 91, pulse: 81 },
        { systolic: 139, diastolic: 88, pulse: 78 },
      ];
      expect(await sent(full)).toMatchObject({ pulseBpm: 80, pulseReadings: [96, 81, 78] });
      const partial = [{ systolic: 160, diastolic: 100 }, full[1], full[2]];
      expect(await sent(partial)).toMatchObject({ pulseBpm: 80, pulseReadings: [] });
    });

    it('keeps the other groups of the local copy when anthropometry is saved', async () => {
      const result = await saveClinicalMeasurementsOffline({
        clinicId: 'clinic-1',
        encounterId: 'encounter-1',
        vitalsId: 'vitals-1',
        tobaccoScreeningId: 'tobacco-1',
        vitals: { ...vitals, systolicBp: '', diastolicBp: '', bpSite: '' },
        tobacco,
        sections: ['anthropometry'],
        existingVitals: {
          id: 'vitals-1',
          clinicId: 'clinic-1',
          encounterId: 'encounter-1',
          systolicBp: 140,
          diastolicBp: 90,
          bpSite: 'LEFT_ARM',
          createdAt: '2026-10-07T08:00:00.000Z',
        },
      });

      expect(result.vitalsRecord).toMatchObject({
        systolicBp: 140,
        diastolicBp: 90,
        weightKg: 70,
        heightCm: 170,
        bmi: 24.2,
      });
      expect(JSON.parse(String(result.outbox?.payloadJson)).vitals).toEqual({
        weightKg: 70,
        heightCm: 170,
        waistCm: null,
      });
    });

    it('ignores validation errors from groups it is not saving', async () => {
      const result = await saveClinicalMeasurementsOffline({
        clinicId: 'clinic-1',
        encounterId: 'encounter-1',
        vitalsId: 'vitals-1',
        tobaccoScreeningId: 'tobacco-1',
        vitals: { ...vitals, systolicBp: '120', diastolicBp: '' },
        tobacco,
        sections: ['anthropometry'],
      });
      expect(result.errors).toEqual({});
    });
  });
});
