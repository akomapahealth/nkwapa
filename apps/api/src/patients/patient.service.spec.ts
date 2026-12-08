import { ConflictException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Patient } from '@prisma/client';
import { decryptNationalId, hashNationalId, nationalIdLast4 } from '@nkwapa/db';
import { PORTAL_INVITE_HISTORY_LIMIT, PatientService } from './patient.service';
import { PatientRepository } from './patient.repository';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EncounterService } from '../encounters/encounter.service';
import { ConsentService } from '../consents/consent.service';
import { EmailStatusService } from '../notifications/email/email-status.service';
import {
  IDENTITY_NOW as NOW,
  identityDay as day,
  portalInviteFixture as buildInvite,
} from '../testing/patient-identity-fixtures';

const FAKE_EMAIL_STATUS = {
  available: true,
  readiness: 'smtp' as const,
  provider: 'nodemailer',
  fromAddress: 'info@nkwapa.health',
  missingVars: [],
  reason: null,
};

const mockPatient: Patient = {
  id: 'patient-1',
  patientCode: 'NKP-2025-000001',
  primaryClinicId: 'clinic-1',
  firstName: 'John',
  middleName: null,
  lastName: 'Doe',
  dob: null,
  sex: 'UNKNOWN',
  phoneE164: null,
  altPhoneE164: null,
  altContactName: null,
  email: null,
  nationalIdType: 'OTHER',
  nationalIdCiphertext: 'encrypted',
  nationalIdHash: 'hash123',
  nationalIdLast4: '1234',
  createdByUserId: null,
  portalUserId: null,
  mergedIntoPatientId: null,
  mergedAt: null,
  mergedByUserId: null,
  residentialLocationStatus: 'NOT_RECORDED',
  residentialRegion: null,
  residentialDistrict: null,
  residentialCommunity: null,
  residentialAddressNote: null,
  residentialDigitalAddress: null,
  residentialLandmark: null,
  residentialLatitude: null,
  residentialLongitude: null,
  residentialPositionSource: null,
  residentialPositionAccuracyM: null,
  residentialPositionCapturedAt: null,
  currentRiskAssessmentId: null,
  currentRiskTier: null,
  isDemo: false,
  demoClearedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('PatientService - national_id dedup conflict', () => {
  let service: PatientService;
  let prisma: { $transaction: jest.Mock };

  beforeEach(async () => {
    const mockFindByNationalIdHash = jest.fn();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PatientService,
        {
          provide: PatientRepository,
          useValue: {
            findByNationalIdHash: mockFindByNationalIdHash,
            create: jest.fn(),
          },
        },
        {
          provide: PrismaService,
          useValue: {
            patient: { create: jest.fn() },
            patientCodeSequence: {
              upsert: jest.fn().mockResolvedValue({ year: 2025, lastNumber: 1 }),
            },
            $transaction: jest.fn((cb) => {
              const tx = {
                patientCodeSequence: {
                  upsert: jest.fn().mockResolvedValue({
                    year: 2025,
                    lastNumber: 1,
                  }),
                },
                patient: { create: jest.fn().mockResolvedValue(mockPatient) },
              };
              return cb(tx);
            }),
          },
        },
        {
          provide: AuditService,
          useValue: { logWrite: jest.fn().mockResolvedValue(undefined) },
        },
        {
          provide: EncounterService,
          useValue: { listByPatient: jest.fn().mockResolvedValue([]) },
        },
        {
          provide: ConsentService,
          useValue: { getConsentStatusForClinic: jest.fn().mockResolvedValue([]) },
        },
        {
          provide: EmailStatusService,
          useValue: { getStatus: jest.fn().mockReturnValue(FAKE_EMAIL_STATUS) },
        },
      ],
    }).compile();

    service = module.get(PatientService);
    prisma = module.get(PrismaService);
    const patientRepository = module.get(PatientRepository);
    jest.spyOn(patientRepository, 'findByNationalIdHash').mockResolvedValue(mockPatient);
  });

  it('stores a no-ID patient under their own code, with no last 4 to collide on', async () => {
    process.env.NATIONAL_ID_ENCRYPTION_KEY = 'a'.repeat(64);
    const create = jest.fn().mockResolvedValue(mockPatient);
    prisma.$transaction.mockImplementation((cb) =>
      cb({
        patientCodeSequence: { upsert: jest.fn().mockResolvedValue({ lastNumber: 42 }) },
        patient: { create },
      }),
    );

    // The repository would report a hash collision; a NONE patient must never be checked against it.
    await service.create({
      primaryClinicId: 'clinic-1',
      firstName: 'Ama',
      lastName: 'Mensah',
      nationalIdType: 'NONE',
      nationalId: '',
    });

    const { data } = create.mock.calls[0][0];
    expect(data.nationalIdType).toBe('NONE');
    expect(data.nationalIdHash).toBe(hashNationalId(data.patientCode));
    expect(decryptNationalId(data.nationalIdCiphertext)).toBe(data.patientCode);
    expect(data.nationalIdLast4).toBeNull();
  });

  it('throws ConflictException with existing patient summary when national ID already exists', async () => {
    const dto = {
      primaryClinicId: 'clinic-1',
      firstName: 'Jane',
      lastName: 'Doe',
      nationalIdType: 'OTHER' as const,
      nationalId: 'same-national-id',
      createdByUserId: 'user-1',
    };

    await expect(
      service.create(dto, {
        clinicId: 'clinic-1',
        actorUserId: 'user-1',
        requestId: 'req-1',
      }),
    ).rejects.toThrow(ConflictException);

    try {
      await service.create(dto, {
        clinicId: 'clinic-1',
        actorUserId: 'user-1',
        requestId: 'req-1',
      });
    } catch (err) {
      expect(err).toBeInstanceOf(ConflictException);
      const response = (err as ConflictException).getResponse() as {
        details?: {
          existingPatient?: {
            id: string;
            patientCode: string;
            firstName: string;
            lastName: string;
            nationalIdLast4: string | null;
          };
        };
      };
      expect(response.details?.existingPatient).toEqual({
        id: mockPatient.id,
        patientCode: mockPatient.patientCode,
        firstName: mockPatient.firstName,
        middleName: mockPatient.middleName,
        lastName: mockPatient.lastName,
        nationalIdLast4: mockPatient.nationalIdLast4,
      });
    }
  });
});

describe('PatientService - update', () => {
  let service: PatientService;
  let mockAuditLogWrite: jest.Mock;
  let mockRepoUpdate: jest.Mock;
  let mockRepoFindById: jest.Mock;

  const updatedPatient: Patient = {
    ...mockPatient,
    firstName: 'Jane',
    phoneE164: '+233241234567',
  };

  beforeEach(async () => {
    mockAuditLogWrite = jest.fn().mockResolvedValue(undefined);
    mockRepoUpdate = jest.fn().mockResolvedValue(updatedPatient);
    mockRepoFindById = jest.fn().mockResolvedValue(mockPatient);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PatientService,
        {
          provide: PatientRepository,
          useValue: {
            findByNationalIdHash: jest.fn(),
            findById: mockRepoFindById,
            update: mockRepoUpdate,
            create: jest.fn(),
            findMany: jest.fn(),
          },
        },
        {
          provide: PrismaService,
          useValue: {
            patient: { create: jest.fn() },
            patientCodeSequence: {
              upsert: jest.fn().mockResolvedValue({ year: 2025, lastNumber: 1 }),
            },
            $transaction: jest.fn((cb) =>
              cb({
                patientCodeSequence: {
                  upsert: jest.fn().mockResolvedValue({ year: 2025, lastNumber: 1 }),
                },
                patient: { create: jest.fn().mockResolvedValue(mockPatient) },
              }),
            ),
          },
        },
        {
          provide: AuditService,
          useValue: { logWrite: mockAuditLogWrite },
        },
        {
          provide: EncounterService,
          useValue: { listByPatient: jest.fn().mockResolvedValue([]) },
        },
        {
          provide: ConsentService,
          useValue: { getConsentStatusForClinic: jest.fn().mockResolvedValue([]) },
        },
        {
          provide: EmailStatusService,
          useValue: { getStatus: jest.fn().mockReturnValue(FAKE_EMAIL_STATUS) },
        },
      ],
    }).compile();

    service = module.get(PatientService);
  });

  it('updates patient and logs audit event', async () => {
    const result = await service.update(
      'patient-1',
      { firstName: 'Jane' },
      { clinicId: 'clinic-1', actorUserId: 'user-1', requestId: 'req-1' },
    );

    expect(result).toEqual(updatedPatient);
    expect(mockRepoUpdate).toHaveBeenCalledWith('patient-1', { firstName: 'Jane' });
    expect(mockAuditLogWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PATIENT.UPDATE',
        entityType: 'Patient',
        entityId: 'patient-1',
        beforeJson: JSON.stringify(mockPatient),
        afterJson: JSON.stringify(updatedPatient),
      }),
    );
  });

  it('sets and clears the middle name only when the edit sends it (#342)', async () => {
    const audit = { clinicId: 'clinic-1', actorUserId: 'user-1' };
    await service.update('patient-1', { middleName: 'Kwame Agyei' }, audit);
    expect(mockRepoUpdate).toHaveBeenLastCalledWith('patient-1', { middleName: 'Kwame Agyei' });

    await service.update('patient-1', { middleName: null }, audit);
    expect(mockRepoUpdate).toHaveBeenLastCalledWith('patient-1', { middleName: null });

    await service.update('patient-1', { firstName: 'Nana' }, audit);
    expect(mockRepoUpdate.mock.calls.at(-1)[1]).not.toHaveProperty('middleName');
  });

  it('normalizes the alternate phone and clears an emptied contact name', async () => {
    await service.update(
      'patient-1',
      { altPhoneE164: '0201234567', altContactName: '' },
      { clinicId: 'clinic-1', actorUserId: 'user-1' },
    );
    expect(mockRepoUpdate).toHaveBeenLastCalledWith('patient-1', {
      altPhoneE164: '+233201234567',
      altContactName: null,
    });
  });

  it('normalizes phone number on update', async () => {
    await service.update(
      'patient-1',
      { phoneE164: '0241234567' },
      { clinicId: 'clinic-1', actorUserId: 'user-1' },
    );

    expect(mockRepoUpdate).toHaveBeenCalledWith(
      'patient-1',
      expect.objectContaining({ phoneE164: '+233241234567' }),
    );
  });

  it('throws when patient not found', async () => {
    mockRepoFindById.mockResolvedValue(null);

    await expect(service.update('nonexistent', { firstName: 'Test' })).rejects.toThrow(
      'Patient not found',
    );
  });

  it('does not include nationalId fields in update', async () => {
    await service.update(
      'patient-1',
      { firstName: 'Updated' },
      { clinicId: 'clinic-1', actorUserId: 'user-1' },
    );

    const updateCall = mockRepoUpdate.mock.calls[0][1];
    expect(updateCall).not.toHaveProperty('nationalIdCiphertext');
    expect(updateCall).not.toHaveProperty('nationalIdHash');
    expect(updateCall).not.toHaveProperty('nationalIdLast4');
  });

  it('does not touch residential location when no location field is provided', async () => {
    await service.update(
      'patient-1',
      { firstName: 'Jane' },
      { clinicId: 'clinic-1', actorUserId: 'user-1' },
    );

    const updateCall = mockRepoUpdate.mock.calls[0][1];
    expect(updateCall).not.toHaveProperty('residentialRegion');
    expect(updateCall).not.toHaveProperty('residentialLocationStatus');
  });

  it('resolves a recorded location block on update', async () => {
    await service.update(
      'patient-1',
      {
        residentialRegion: 'GREATER_ACCRA',
        residentialDistrict: 'accra metropolitan',
        residentialCommunity: '  Osu  ',
      },
      { clinicId: 'clinic-1', actorUserId: 'user-1' },
    );

    expect(mockRepoUpdate).toHaveBeenCalledWith(
      'patient-1',
      expect.objectContaining({
        residentialLocationStatus: 'RECORDED',
        residentialRegion: 'GREATER_ACCRA',
        residentialDistrict: 'Accra Metropolitan',
        residentialCommunity: 'Osu',
      }),
    );
  });

  it('clears granular fields when location status is UNKNOWN', async () => {
    await service.update(
      'patient-1',
      {
        residentialLocationStatus: 'UNKNOWN',
        residentialRegion: 'ASHANTI',
        residentialCommunity: 'Bantama',
      },
      { clinicId: 'clinic-1', actorUserId: 'user-1' },
    );

    expect(mockRepoUpdate).toHaveBeenCalledWith(
      'patient-1',
      expect.objectContaining({
        residentialLocationStatus: 'UNKNOWN',
        residentialRegion: null,
        residentialDistrict: null,
        residentialCommunity: null,
        residentialAddressNote: null,
      }),
    );
  });
});

describe('PatientService - create persists resolved location', () => {
  let service: PatientService;
  let txCreate: jest.Mock;

  beforeAll(() => {
    // National ID encryption requires a 32-byte key; deterministic for tests.
    process.env.NATIONAL_ID_ENCRYPTION_KEY = 'a'.repeat(64);
  });

  beforeEach(async () => {
    txCreate = jest.fn().mockResolvedValue(mockPatient);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PatientService,
        {
          provide: PatientRepository,
          useValue: { findByNationalIdHash: jest.fn().mockResolvedValue(null) },
        },
        {
          provide: PrismaService,
          useValue: {
            $transaction: jest.fn((cb) =>
              cb({
                patientCodeSequence: {
                  upsert: jest.fn().mockResolvedValue({ year: 2025, lastNumber: 1 }),
                },
                patient: { create: txCreate },
              }),
            ),
          },
        },
        { provide: AuditService, useValue: { logWrite: jest.fn().mockResolvedValue(undefined) } },
        { provide: EncounterService, useValue: { listByPatient: jest.fn() } },
        { provide: ConsentService, useValue: { getConsentStatusForClinic: jest.fn() } },
        {
          provide: EmailStatusService,
          useValue: { getStatus: jest.fn().mockReturnValue(FAKE_EMAIL_STATUS) },
        },
      ],
    }).compile();
    service = module.get(PatientService);
  });

  it('writes a resolved RECORDED location with a canonical district', async () => {
    await service.create({
      primaryClinicId: 'clinic-1',
      firstName: 'Ama',
      lastName: 'Mensah',
      nationalIdType: 'NATIONAL_ID',
      nationalId: 'GHA-1',
      residentialRegion: 'GREATER_ACCRA',
      residentialDistrict: 'accra metropolitan',
    });

    const data = txCreate.mock.calls[0][0].data;
    expect(data.residentialLocationStatus).toBe('RECORDED');
    expect(data.residentialRegion).toBe('GREATER_ACCRA');
    expect(data.residentialDistrict).toBe('Accra Metropolitan');
  });

  it('defaults to NOT_RECORDED with no fabricated location', async () => {
    await service.create({
      primaryClinicId: 'clinic-1',
      firstName: 'Kofi',
      lastName: 'Owusu',
      nationalIdType: 'NATIONAL_ID',
      nationalId: 'GHA-2',
    });

    const data = txCreate.mock.calls[0][0].data;
    expect(data.residentialLocationStatus).toBe('NOT_RECORDED');
    expect(data.residentialRegion).toBeNull();
  });
});

describe('PatientService - resolveResidentialLocation invariant', () => {
  const service = new PatientService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );

  it('infers NOT_RECORDED with null fields when nothing is supplied', () => {
    expect(service.resolveResidentialLocation({})).toEqual({
      residentialLocationStatus: 'NOT_RECORDED',
      residentialRegion: null,
      residentialDistrict: null,
      residentialCommunity: null,
      residentialAddressNote: null,
      residentialDigitalAddress: null,
      residentialLandmark: null,
      residentialLatitude: null,
      residentialLongitude: null,
      residentialPositionSource: null,
      residentialPositionAccuracyM: null,
      residentialPositionCapturedAt: null,
    });
  });

  it('clears the Digital Address, landmark and position when the status leaves RECORDED', () => {
    const resolved = service.resolveResidentialLocation({
      residentialLocationStatus: 'UNKNOWN',
      residentialRegion: 'VOLTA',
      residentialDigitalAddress: 'VH-123-4567',
      residentialLandmark: 'Blue kiosk',
      residentialLatitude: 6.6,
      residentialLongitude: 0.47,
    });
    expect(resolved).toMatchObject({
      residentialDigitalAddress: null,
      residentialLandmark: null,
      residentialLatitude: null,
      residentialLongitude: null,
    });
  });

  it('normalizes a Digital Address and refuses a malformed one', () => {
    expect(
      service.resolveResidentialLocation({
        residentialRegion: 'GREATER_ACCRA',
        residentialDigitalAddress: 'ga1838164',
      }).residentialDigitalAddress,
    ).toBe('GA-183-8164');
    expect(() =>
      service.resolveResidentialLocation({
        residentialRegion: 'GREATER_ACCRA',
        residentialDigitalAddress: '12345',
      }),
    ).toThrow(/GA-183-8164/);
  });

  it('leaves the new fields untouched when an older client does not send them', () => {
    const resolved = service.resolveResidentialLocation({ residentialRegion: 'VOLTA' });
    expect(resolved).not.toHaveProperty('residentialDigitalAddress');
    expect(resolved).not.toHaveProperty('residentialLatitude');
  });

  it('needs latitude and longitude together, inside Ghana', () => {
    expect(() =>
      service.resolveResidentialLocation({ residentialRegion: 'VOLTA', residentialLatitude: 6.6 }),
    ).toThrow(/both a latitude and a longitude/);
    expect(() =>
      service.resolveResidentialLocation({
        residentialRegion: 'VOLTA',
        residentialLatitude: 51.5,
        residentialLongitude: -0.12,
      }),
    ).toThrow(/outside Ghana/);
  });

  it('keeps accuracy only for a device fix and clears provenance with the position', () => {
    const device = service.resolveResidentialLocation({
      residentialRegion: 'GREATER_ACCRA',
      residentialLatitude: 5.6037,
      residentialLongitude: -0.187,
      residentialPositionSource: 'DEVICE',
      residentialPositionAccuracyM: 12.4,
      residentialPositionCapturedAt: '2026-11-15T10:00:00.000Z',
    });
    expect(device).toMatchObject({
      residentialPositionSource: 'DEVICE',
      residentialPositionAccuracyM: 12,
      residentialPositionCapturedAt: new Date('2026-11-15T10:00:00.000Z'),
    });
    const pasted = service.resolveResidentialLocation({
      residentialRegion: 'GREATER_ACCRA',
      residentialLatitude: 5.6037,
      residentialLongitude: -0.187,
      residentialPositionAccuracyM: 12,
    });
    expect(pasted).toMatchObject({
      residentialPositionSource: 'PASTED',
      residentialPositionAccuracyM: null,
    });
    const cleared = service.resolveResidentialLocation({
      residentialRegion: 'GREATER_ACCRA',
      residentialLatitude: null,
      residentialLongitude: null,
    });
    expect(cleared).toMatchObject({
      residentialLatitude: null,
      residentialPositionSource: null,
      residentialPositionCapturedAt: null,
    });
  });

  it('infers RECORDED when a region is present', () => {
    const resolved = service.resolveResidentialLocation({ residentialRegion: 'VOLTA' });
    expect(resolved.residentialLocationStatus).toBe('RECORDED');
    expect(resolved.residentialRegion).toBe('VOLTA');
  });

  it('drops a district that does not belong to the region', () => {
    const resolved = service.resolveResidentialLocation({
      residentialRegion: 'GREATER_ACCRA',
      residentialDistrict: 'Kumasi Metropolitan',
    });
    expect(resolved.residentialDistrict).toBeNull();
  });

  it('rejects RECORDED without a region', () => {
    expect(() =>
      service.resolveResidentialLocation({ residentialLocationStatus: 'RECORDED' }),
    ).toThrow();
  });
});

/**
 * The portal-access block on the chart.
 *
 * Staff were shown only PENDING and EXPIRED invites and only the newest one, and the
 * "invited" label was derived from `invites.length > 0`. So a chart whose only invite
 * lapsed a month ago still read as invited, and an invite someone cancelled last week was
 * invisible — which left "nobody ever invited them" and "someone cancelled it" looking
 * identical.
 */
describe('PatientService - portal access summary', () => {
  let prisma: {
    patientAccountLink: { findUnique: jest.Mock };
    patientPortalInvite: { findMany: jest.Mock };
  };
  let service: PatientService;

  const summarise = (patient: Partial<Patient> = {}) =>
    (
      service as unknown as {
        getPortalAccessSummary: (p: Patient, clinicId?: string) => Promise<unknown>;
      }
    ).getPortalAccessSummary({ ...mockPatient, ...patient } as Patient, 'clinic-1');

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
    prisma = {
      patientAccountLink: { findUnique: jest.fn().mockResolvedValue(null) },
      patientPortalInvite: { findMany: jest.fn().mockResolvedValue([]) },
    };
    service = new PatientService(
      {} as never,
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      { getStatus: () => FAKE_EMAIL_STATUS } as unknown as EmailStatusService,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('asks for every status, not only the ones staff could already see', async () => {
    await summarise();

    expect(prisma.patientPortalInvite.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { patientId: 'patient-1', clinicId: 'clinic-1' },
      }),
    );
  });

  it('reports a live invite as the current one, with who issued it', async () => {
    prisma.patientPortalInvite.findMany.mockResolvedValue([buildInvite()]);

    const summary = await summarise();

    expect(summary).toMatchObject({
      status: 'INVITED',
      currentInvite: {
        id: 'invite-1',
        status: 'PENDING',
        createdByName: 'Nurse Adjoa',
        expiresAt: day(7).toISOString(),
      },
      previousInvites: [],
    });
  });

  // A chart whose only invite lapsed is not invited. It is unlinked, and the action staff
  // need offered is a new invite rather than a resend of a dead one.
  it('does not call a chart invited on the strength of a lapsed invite', async () => {
    prisma.patientPortalInvite.findMany.mockResolvedValue([buildInvite({ expiresAt: day(-1) })]);

    const summary = await summarise();

    expect(summary).toMatchObject({
      status: 'UNLINKED',
      currentInvite: null,
      previousInvites: [expect.objectContaining({ id: 'invite-1', status: 'EXPIRED' })],
    });
  });

  it('shows cancelled and claimed invites in history', async () => {
    prisma.patientPortalInvite.findMany.mockResolvedValue([
      buildInvite({ id: 'invite-2', status: 'CANCELLED', cancelledAt: day(-2) }),
      buildInvite({ id: 'invite-3', status: 'CLAIMED', claimedAt: day(-5) }),
    ]);

    const summary = (await summarise()) as {
      previousInvites: Array<{ id: string; status: string }>;
    };

    expect(summary.previousInvites.map((invite) => invite.status)).toEqual([
      'CANCELLED',
      'CLAIMED',
    ]);
  });

  it('caps history rather than turning the chart into an audit log', async () => {
    prisma.patientPortalInvite.findMany.mockResolvedValue(
      Array.from({ length: 8 }, (_unused, index) =>
        buildInvite({ id: `invite-${index}`, status: 'CANCELLED', cancelledAt: day(-index - 1) }),
      ),
    );

    const summary = (await summarise()) as { previousInvites: unknown[] };

    expect(summary.previousInvites).toHaveLength(PORTAL_INVITE_HISTORY_LIMIT);
  });

  it('carries email availability so the chart need not ask a second time', async () => {
    const summary = await summarise();

    expect(summary).toMatchObject({
      emailChannel: { available: true, readiness: 'smtp', reason: null },
    });
  });

  it('reports a merged chart without reaching for its invites', async () => {
    const summary = await summarise({ mergedIntoPatientId: 'patient-9' });

    expect(summary).toMatchObject({
      status: 'MERGED',
      currentInvite: null,
      previousInvites: [],
    });
    expect(prisma.patientPortalInvite.findMany).not.toHaveBeenCalled();
  });
});

describe('PatientService - patients with no ID document (#214)', () => {
  const audit = { logWrite: jest.fn().mockResolvedValue(undefined) };
  const repo = { findById: jest.fn(), findByNationalIdHash: jest.fn() };
  const prisma = { patient: { update: jest.fn() } };
  const service = new PatientService(
    repo as never,
    prisma as never,
    audit as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const ctx = { clinicId: 'clinic-1', actorUserId: 'user-1' };
  const noIdChart = {
    ...mockPatient,
    patientCode: 'NKP-2026-000042',
    nationalIdType: 'NONE' as const,
    nationalIdLast4: null,
  };

  beforeAll(() => {
    process.env.NATIONAL_ID_ENCRYPTION_KEY = 'a'.repeat(64);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    repo.findById.mockResolvedValue(noIdChart);
    repo.findByNationalIdHash.mockResolvedValue(null);
    prisma.patient.update.mockImplementation(async ({ data }) => ({ ...noIdChart, ...data }));
  });

  it('refuses an ID number on a "No ID" registration, and a missing number on any other', async () => {
    const base = { primaryClinicId: 'clinic-1', firstName: 'A', lastName: 'B' };
    await expect(
      service.create({ ...base, nationalIdType: 'NONE', nationalId: '1234' }),
    ).rejects.toMatchObject({ response: { code: 'NATIONAL_ID_WITH_NO_ID_TYPE' } });
    await expect(
      service.create({ ...base, nationalIdType: 'NATIONAL_ID', nationalId: '  ' }),
    ).rejects.toMatchObject({ response: { code: 'NATIONAL_ID_REQUIRED' } });
  });

  it('records a Ghana Card on a "No ID" chart, auditing type, last 4 and reason only', async () => {
    const updated = await service.changeNationalId(
      'clinic-1',
      'patient-1',
      {
        nationalIdType: 'NATIONAL_ID',
        nationalId: 'GHA-123456789-0',
        reason: 'Brought their card',
      },
      ctx,
    );

    const { data } = prisma.patient.update.mock.calls[0][0];
    expect(data).toMatchObject({
      nationalIdType: 'NATIONAL_ID',
      nationalIdHash: hashNationalId('GHA-123456789-0'),
      nationalIdLast4: nationalIdLast4('GHA-123456789-0'),
    });
    expect(decryptNationalId(data.nationalIdCiphertext)).toBe('GHA-123456789-0');
    expect(updated.nationalIdType).toBe('NATIONAL_ID');

    const event = audit.logWrite.mock.calls[0][0];
    expect(event).toMatchObject({ action: 'PATIENT.NATIONAL_ID_CHANGE', entityId: 'patient-1' });
    expect(JSON.parse(event.beforeJson)).toEqual({ nationalIdType: 'NONE', nationalIdLast4: null });
    expect(JSON.parse(event.afterJson)).toEqual({
      nationalIdType: 'NATIONAL_ID',
      nationalIdLast4: data.nationalIdLast4,
      reason: 'Brought their card',
    });
    expect(`${event.beforeJson}${event.afterJson}`).not.toContain('123456789');
  });

  it('refuses an ID another chart already has, naming that chart', async () => {
    repo.findByNationalIdHash.mockResolvedValue({ ...mockPatient, id: 'other-patient' });
    await expect(
      service.changeNationalId(
        'clinic-1',
        'patient-1',
        { nationalIdType: 'NATIONAL_ID', nationalId: 'GHA-123456789-0', reason: 'Card' },
        ctx,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.patient.update).not.toHaveBeenCalled();
    expect(audit.logWrite).not.toHaveBeenCalled();
  });

  it('can set a chart back to "No ID", storing its own code', async () => {
    repo.findById.mockResolvedValue({
      ...noIdChart,
      nationalIdType: 'VOTER_ID',
      nationalIdLast4: '7777',
    });
    await service.changeNationalId(
      'clinic-1',
      'patient-1',
      { nationalIdType: 'NONE', reason: 'Card was not theirs' },
      ctx,
    );
    const { data } = prisma.patient.update.mock.calls[0][0];
    expect(data).toMatchObject({
      nationalIdType: 'NONE',
      nationalIdHash: hashNationalId('NKP-2026-000042'),
      nationalIdLast4: null,
    });
  });

  it('only changes charts at this clinic', async () => {
    repo.findById.mockResolvedValue({ ...noIdChart, primaryClinicId: 'clinic-2' });
    await expect(
      service.changeNationalId(
        'clinic-1',
        'patient-1',
        { nationalIdType: 'NATIONAL_ID', nationalId: 'GHA-123456789-0', reason: 'Card' },
        ctx,
      ),
    ).rejects.toThrow('Patient not found');
  });
});
