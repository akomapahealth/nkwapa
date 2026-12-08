import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import {
  BloodPressureSite,
  EncounterStatus,
  ReadinessToQuit,
  ScreeningAnswer,
  TemperatureSource,
  TobaccoUseStatus,
  UserRole,
} from '@prisma/client';
import { ClinicalMeasurementsService } from './clinical-measurements.service';

const IDS = {
  clinic: '00000000-0000-4000-8000-000000000001',
  encounter: '00000000-0000-4000-8000-000000000002',
  vitals: '00000000-0000-4000-8000-000000000003',
  tobacco: '00000000-0000-4000-8000-000000000004',
  user: '00000000-0000-4000-8000-000000000005',
};

function payload(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    encounterId: IDS.encounter,
    vitalsId: IDS.vitals,
    tobaccoScreeningId: IDS.tobacco,
    vitals: {
      systolicBp: 120,
      diastolicBp: 80,
      bpSite: BloodPressureSite.LEFT_ARM,
      pulseBpm: 72,
      temperatureValue: 98.6,
      temperatureUnit: 'FAHRENHEIT',
      temperatureSource: TemperatureSource.ORAL,
      respiratoryRate: 16,
      spo2Percent: 98,
      weightKg: 70,
      heightCm: 170,
      bmi: 999,
    },
    tobacco: {
      smokingStatus: TobaccoUseStatus.NEVER,
      smokelessTobaccoStatus: TobaccoUseStatus.NOT_ASSESSED,
      passiveExposure: ScreeningAnswer.NO,
      readinessToQuit: ReadinessToQuit.NOT_APPLICABLE,
      counselingGiven: ScreeningAnswer.NO,
    },
    ...overrides,
  };
}

function createHarness(options?: {
  encounter?: { clinicId: string; status: EncounterStatus } | null;
  existingTobacco?: Record<string, unknown> | null;
}) {
  const tx = {
    encounter: {
      findUnique: jest
        .fn()
        .mockResolvedValue(
          options?.encounter === undefined
            ? { clinicId: IDS.clinic, status: EncounterStatus.DRAFT }
            : options.encounter,
        ),
    },
    vitals: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockImplementation(({ create }) => Promise.resolve(create)),
    },
    tobaccoScreening: {
      findUnique: jest.fn().mockResolvedValue(options?.existingTobacco ?? null),
      upsert: jest
        .fn()
        .mockImplementation(({ create, update }) =>
          Promise.resolve({ id: IDS.tobacco, ...(options?.existingTobacco ? update : create) }),
        ),
    },
    auditEvent: { create: jest.fn().mockResolvedValue({}) },
    syncMutation: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) =>
      callback(tx),
    ),
  };
  return { tx, prisma, service: new ClinicalMeasurementsService(prisma as never) };
}

describe('ClinicalMeasurementsService', () => {
  it('converts temperature and derives authoritative BMI', async () => {
    const { service } = createHarness();
    const normalized = await service.validateAndNormalize(payload());

    expect(normalized.vitals.temperatureCelsius).toBe(37);
    expect(normalized.vitals.bmi).toBe(24.2);
    expect(normalized.vitals.pulseBpm).toBe(72);
  });

  it.each([
    ['partial blood pressure', { vitals: { systolicBp: 120, bpSite: BloodPressureSite.LEFT_ARM } }],
    [
      'impossible blood pressure ordering',
      {
        vitals: {
          systolicBp: 80,
          diastolicBp: 120,
          bpSite: BloodPressureSite.LEFT_ARM,
        },
      },
    ],
    [
      'missing temperature source',
      { vitals: { temperatureValue: 37, temperatureUnit: 'CELSIUS' } },
    ],
    [
      'invalid enum',
      {
        vitals: {
          systolicBp: 120,
          diastolicBp: 80,
          bpSite: 'MIDDLE_ARM',
        },
      },
    ],
    [
      'a recorded value that is not the average of the readings',
      {
        vitals: {
          systolicBp: 150,
          diastolicBp: 95,
          bpSystolicReadings: [150, 140, 138],
          bpDiastolicReadings: [95, 90, 88],
          bpSite: BloodPressureSite.LEFT_ARM,
        },
      },
    ],
    [
      'a pulse that is not the average of the pulse readings',
      {
        vitals: {
          systolicBp: 139,
          diastolicBp: 89,
          bpSystolicReadings: [150, 140, 138],
          bpDiastolicReadings: [95, 90, 88],
          pulseReadings: [90, 80, 78],
          pulseBpm: 83,
          bpSite: BloodPressureSite.LEFT_ARM,
        },
      },
    ],
    [
      'pulse for only some readings',
      {
        vitals: {
          systolicBp: 139,
          diastolicBp: 89,
          bpSystolicReadings: [150, 140, 138],
          bpDiastolicReadings: [95, 90, 88],
          pulseReadings: [80, 78],
          pulseBpm: 79,
          bpSite: BloodPressureSite.LEFT_ARM,
        },
      },
    ],
    [
      'readings without a partner',
      {
        vitals: {
          systolicBp: 139,
          diastolicBp: 89,
          bpSystolicReadings: [140, 138],
          bpDiastolicReadings: [90],
          bpSite: BloodPressureSite.LEFT_ARM,
        },
      },
    ],
  ])('rejects %s with field errors', async (_label, overrides) => {
    const { service } = createHarness();
    await expect(service.validateAndNormalize(payload(overrides))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('keeps the readings of a sitting and records their average', async () => {
    const { service } = createHarness();
    const bundle = await service.validateAndNormalize(
      payload({
        vitals: {
          systolicBp: 139,
          diastolicBp: 89,
          bpSystolicReadings: [150, 140, 138],
          bpDiastolicReadings: [95, 90, 88],
          pulseReadings: [90, 80, 78],
          pulseBpm: 79,
          bpSite: BloodPressureSite.LEFT_ARM,
        },
      }),
    );
    expect(bundle.vitals).toMatchObject({
      systolicBp: 139,
      diastolicBp: 89,
      bpSystolicReadings: [150, 140, 138],
      bpDiastolicReadings: [95, 90, 88],
      pulseReadings: [90, 80, 78],
      pulseBpm: 79,
    });
  });

  // The web client builds this payload in apps/web/lib/clinical-measurements.ts. It used to
  // send the form's default temperature unit alongside an empty temperature, which this
  // validator rejects; because a rejected sync mutation is retried rather than dropped, one
  // such save left the outbox permanently undrainable. Both shapes are pinned here.
  describe('optional temperature pairing', () => {
    it('accepts a vitals bundle with no temperature recorded at all', async () => {
      const { service } = createHarness();
      const normalized = await service.validateAndNormalize(
        payload({
          vitals: {
            systolicBp: 120,
            diastolicBp: 80,
            bpSite: BloodPressureSite.LEFT_ARM,
            temperatureValue: null,
            temperatureUnit: null,
            temperatureSource: null,
          },
        }),
      );

      expect(normalized.vitals.temperatureCelsius).toBeNull();
    });

    it('accepts an otherwise empty vitals bundle', async () => {
      const { service } = createHarness();
      const normalized = await service.validateAndNormalize(payload({ vitals: {} }));

      expect(normalized.vitals.temperatureCelsius).toBeNull();
      expect(normalized.vitals.systolicBp).toBeNull();
    });

    it('rejects a unit sent without a temperature value', async () => {
      const { service } = createHarness();
      await expect(
        service.validateAndNormalize(
          payload({ vitals: { temperatureValue: null, temperatureUnit: 'CELSIUS' } }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  it('applies a stale replay but audits and reports the overwrite', async () => {
    const { tx, prisma } = createHarness();
    const push = { alertClinicians: jest.fn(), alertOverwritten: jest.fn() };
    const service = new ClinicalMeasurementsService(prisma as never, push as never);
    tx.vitals.findUnique.mockResolvedValue({
      id: IDS.vitals,
      updatedAt: new Date('2026-09-13T12:00:00.000Z'),
    });
    (tx.auditEvent as Record<string, jest.Mock>).findMany = jest.fn().mockResolvedValue([
      {
        actorUserId: 'someone-else',
        afterJson: JSON.stringify({ updatedAt: '2026-09-13T12:00:00.000Z' }),
      },
    ]);

    const result = await service.applyBundle({
      clinicId: IDS.clinic,
      actorUserId: IDS.user,
      user: {
        user: { id: IDS.user },
        roles: [{ clinicId: IDS.clinic, role: UserRole.VOLUNTEER }],
      } as never,
      mutation: { entityType: 'encounter_vitals_bundle', idempotencyKey: 'key-1' } as never,
      payload: payload(),
      baseUpdatedAt: '2026-09-13T11:00:00.000Z',
    });

    expect(result).toEqual({ overwrote: true });
    expect(tx.vitals.upsert).toHaveBeenCalled();
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'CONFLICT_OVERWRITTEN', entityType: 'Vitals' }),
    });
    expect(push.alertOverwritten).toHaveBeenCalledWith(
      expect.objectContaining({ overwrittenUserId: 'someone-else', record: 'vitals' }),
    );
  });

  it('requires screening write permission', async () => {
    const { service } = createHarness();
    await expect(
      service.applyBundle({
        clinicId: IDS.clinic,
        actorUserId: IDS.user,
        user: {
          user: { id: IDS.user },
          roles: [{ clinicId: IDS.clinic, role: UserRole.DIRECTOR }],
        },
        mutation: {
          id: 'mutation-1',
          entityType: 'encounter_vitals_bundle',
          entityId: IDS.vitals,
          clinicId: IDS.clinic,
          operation: 'UPSERT',
          idempotencyKey: 'idempotency-1',
          payloadJson: payload(),
        },
        payload: payload(),
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects cross-clinic and finalized encounters', async () => {
    const user = {
      user: { id: IDS.user },
      roles: [{ clinicId: IDS.clinic, role: UserRole.VOLUNTEER }],
    };
    const mutation = {
      id: 'mutation-1',
      entityType: 'encounter_vitals_bundle',
      entityId: IDS.vitals,
      clinicId: IDS.clinic,
      operation: 'UPSERT' as const,
      idempotencyKey: 'idempotency-1',
      payloadJson: payload(),
    };
    const crossClinic = createHarness({
      encounter: {
        clinicId: '00000000-0000-4000-8000-000000000099',
        status: EncounterStatus.DRAFT,
      },
    });
    await expect(
      crossClinic.service.applyBundle({
        clinicId: IDS.clinic,
        actorUserId: IDS.user,
        user,
        mutation,
        payload: payload(),
      }),
    ).rejects.toThrow('active clinic');

    const finalized = createHarness({
      encounter: { clinicId: IDS.clinic, status: EncounterStatus.FINALIZED },
    });
    await expect(
      finalized.service.applyBundle({
        clinicId: IDS.clinic,
        actorUserId: IDS.user,
        user,
        mutation,
        payload: payload(),
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('writes both records, audits, and idempotency state in one transaction', async () => {
    const { service, prisma, tx } = createHarness();
    await service.applyBundle({
      clinicId: IDS.clinic,
      actorUserId: IDS.user,
      user: { user: { id: IDS.user }, roles: [{ clinicId: IDS.clinic, role: UserRole.VOLUNTEER }] },
      mutation: {
        id: 'mutation-1',
        entityType: 'encounter_vitals_bundle',
        entityId: IDS.vitals,
        clinicId: IDS.clinic,
        operation: 'UPSERT',
        idempotencyKey: 'idempotency-1',
        payloadJson: payload(),
      },
      payload: payload({ markTobaccoReviewed: true }),
    });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.vitals.upsert).toHaveBeenCalledTimes(1);
    expect(tx.tobaccoScreening.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ reviewedByUserId: IDS.user }),
      }),
    );
    expect(tx.auditEvent.create).toHaveBeenCalledTimes(2);
    expect(tx.syncMutation.create).toHaveBeenCalledTimes(1);
  });

  it('clears stale review metadata when tobacco answers change', async () => {
    const { service, tx } = createHarness({
      existingTobacco: {
        smokingStatus: TobaccoUseStatus.CURRENT,
        smokelessTobaccoStatus: TobaccoUseStatus.NOT_ASSESSED,
        passiveExposure: ScreeningAnswer.NO,
        readinessToQuit: ReadinessToQuit.NOT_READY,
        counselingGiven: ScreeningAnswer.NO,
        reviewedByUserId: IDS.user,
        reviewedAt: new Date(),
      },
    });
    await service.applyBundle({
      clinicId: IDS.clinic,
      actorUserId: IDS.user,
      user: { user: { id: IDS.user }, roles: [{ clinicId: IDS.clinic, role: UserRole.DOCTOR }] },
      mutation: {
        id: 'mutation-1',
        entityType: 'encounter_vitals_bundle',
        entityId: IDS.vitals,
        clinicId: IDS.clinic,
        operation: 'UPSERT',
        idempotencyKey: 'idempotency-1',
        payloadJson: payload(),
      },
      payload: payload(),
    });

    expect(tx.tobaccoScreening.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ reviewedByUserId: null, reviewedAt: null }),
      }),
    );
  });
  // A station line records BP and anthropometry at different stations, into the same
  // one-per-encounter Vitals row. A full-row write from either station would erase the other.
  describe('sectioned writes (schemaVersion 2)', () => {
    const volunteer = {
      user: { id: IDS.user },
      roles: [{ clinicId: IDS.clinic, role: UserRole.VOLUNTEER }],
    };

    function sectioned(sections: string[], vitals: Record<string, unknown>) {
      return {
        schemaVersion: 2,
        sections,
        encounterId: IDS.encounter,
        vitalsId: IDS.vitals,
        vitals,
      };
    }

    function apply(service: ClinicalMeasurementsService, body: Record<string, unknown>) {
      return service.applyBundle({
        clinicId: IDS.clinic,
        actorUserId: IDS.user,
        user: volunteer,
        mutation: {
          id: 'mutation-1',
          entityType: 'encounter_vitals_bundle',
          entityId: IDS.vitals,
          clinicId: IDS.clinic,
          operation: 'UPSERT',
          idempotencyKey: 'idempotency-1',
          payloadJson: body,
        },
        payload: body,
      });
    }

    describe('a stale sectioned save', () => {
      // Someone else saved after this device's 11:00 base; which columns they changed decides it.
      function staleHarness(before: Record<string, unknown>, after: Record<string, unknown>) {
        const { tx, prisma } = createHarness();
        const push = { alertClinicians: jest.fn(), alertOverwritten: jest.fn() };
        tx.vitals.findUnique.mockResolvedValue({
          id: IDS.vitals,
          updatedAt: new Date('2026-09-13T12:00:00.000Z'),
        });
        (tx.auditEvent as Record<string, jest.Mock>).findMany = jest.fn().mockResolvedValue([
          {
            actorUserId: 'someone-else',
            beforeJson: JSON.stringify(before),
            afterJson: JSON.stringify({ ...after, updatedAt: '2026-09-13T12:00:00.000Z' }),
          },
        ]);
        const service = new ClinicalMeasurementsService(prisma as never, push as never);
        const body = sectioned(['bloodPressure'], {
          systolicBp: 130,
          diastolicBp: 85,
          bpSite: BloodPressureSite.LEFT_ARM,
        });
        const run = () =>
          service.applyBundle({
            clinicId: IDS.clinic,
            actorUserId: IDS.user,
            user: volunteer,
            mutation: { entityType: 'encounter_vitals_bundle', idempotencyKey: 'k' } as never,
            payload: body,
            baseUpdatedAt: '2026-09-13T11:00:00.000Z',
          });
        return { run, push };
      }

      it('is not an overwrite when the newer save changed other sections only', async () => {
        const { run, push } = staleHarness({ weightKg: 70 }, { weightKg: 72 });
        await expect(run()).resolves.toEqual({ overwrote: false });
        expect(push.alertOverwritten).not.toHaveBeenCalled();
      });

      it('is an overwrite when the newer save changed a column this save writes', async () => {
        const { run, push } = staleHarness({ systolicBp: 120 }, { systolicBp: 150 });
        await expect(run()).resolves.toEqual({ overwrote: true });
        expect(push.alertOverwritten).toHaveBeenCalled();
      });
    });

    it('writes only the blood pressure columns', async () => {
      const { service, tx } = createHarness();
      await apply(
        service,
        sectioned(['bloodPressure'], {
          systolicBp: 130,
          diastolicBp: 85,
          bpSite: BloodPressureSite.LEFT_ARM,
        }),
      );

      const { update } = tx.vitals.upsert.mock.calls[0][0];
      expect(update).toEqual({
        systolicBp: 130,
        diastolicBp: 85,
        // A single reading clears any earlier sitting's readings.
        bpSystolicReadings: [],
        bpDiastolicReadings: [],
        // Pulse is taken with the BP since 2026-11-21.
        pulseBpm: null,
        pulseReadings: [],
        bpSite: BloodPressureSite.LEFT_ARM,
        bpSiteOther: null,
        patientPosition: null,
        patientPositionOther: null,
        cuffSize: null,
        cuffSizeOther: null,
        bpLastChecked: null,
      });
      expect(update).not.toHaveProperty('weightKg');
      expect(update).not.toHaveProperty('bmi');
      expect(tx.tobaccoScreening.upsert).not.toHaveBeenCalled();
    });

    it('keeps the waist with weight and height (research metrics)', async () => {
      const { service, tx } = createHarness();
      await apply(
        service,
        sectioned(['anthropometry'], { weightKg: 70, heightCm: 170, waistCm: 88.5 }),
      );
      expect(tx.vitals.upsert.mock.calls[0][0].update).toMatchObject({ waistCm: 88.5 });
      await expect(
        service.validateAndNormalize(sectioned(['anthropometry'], { waistCm: 20 })),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('writes anthropometry with a derived BMI and leaves blood pressure alone', async () => {
      const { service, tx } = createHarness();
      await apply(service, sectioned(['anthropometry'], { weightKg: 70, heightCm: 170 }));

      const { update } = tx.vitals.upsert.mock.calls[0][0];
      expect(update).toEqual({ weightKg: 70, heightCm: 170, bmi: 24.2, waistCm: null });
    });

    it('lets two stations record in either order without erasing each other', async () => {
      // Replay order is not guaranteed: two devices can drain their outboxes in any order.
      const bp = sectioned(['bloodPressure'], {
        systolicBp: 140,
        diastolicBp: 90,
        bpSite: BloodPressureSite.RIGHT_ARM,
      });
      const anthropometry = sectioned(['anthropometry'], { weightKg: 80, heightCm: 160 });

      for (const order of [
        [bp, anthropometry],
        [anthropometry, bp],
      ]) {
        const row: Record<string, unknown> = {};
        const { service, tx } = createHarness();
        tx.vitals.upsert.mockImplementation(({ update }) => {
          Object.assign(row, update);
          return Promise.resolve({ ...row });
        });
        for (const body of order) await apply(service, body);

        expect(row).toMatchObject({
          systolicBp: 140,
          diastolicBp: 90,
          weightKg: 80,
          heightCm: 160,
          bmi: 31.2,
        });
      }
    });

    it('still applies cross-field rules inside a section', async () => {
      const { service } = createHarness();
      await expect(
        service.validateAndNormalize(sectioned(['bloodPressure'], { systolicBp: 120 })),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.validateAndNormalize(
          sectioned(['otherVitals'], { temperatureValue: 37, temperatureUnit: 'CELSIUS' }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      [
        'no sections',
        { schemaVersion: 2, encounterId: IDS.encounter, vitalsId: IDS.vitals, vitals: {} },
      ],
      ['an unknown section', sectioned(['glucose'], {})],
      ['a value outside the named sections', sectioned(['bloodPressure'], { weightKg: 70 })],
      ['sections on a version 1 bundle', { ...payload(), sections: ['bloodPressure'] }],
    ])('rejects %s', async (_label, body) => {
      const { service } = createHarness();
      await expect(service.validateAndNormalize(body)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('accepts a null for a field outside the named sections', async () => {
      const { service } = createHarness();
      const normalized = await service.validateAndNormalize(
        sectioned(['anthropometry'], { weightKg: 70, heightCm: 170, systolicBp: null }),
      );
      expect(normalized.vitals).toEqual({ weightKg: 70, heightCm: 170, bmi: 24.2, waistCm: null });
    });

    it('keeps version 1 bundles as a full replace', async () => {
      const { service } = createHarness();
      const normalized = await service.validateAndNormalize(payload());
      expect(normalized.sections).toBeNull();
      expect(normalized.vitals).toHaveProperty('weightKg', 70);
      expect(normalized.vitals).toHaveProperty('systolicBp', 120);
    });
  });
});
