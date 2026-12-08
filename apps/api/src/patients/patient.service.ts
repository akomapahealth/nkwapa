import { FollowUpRiskService } from '../follow-up/follow-up-risk.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  type CheckInStatus,
  Encounter,
  type FollowUpTier,
  NationalIdType,
  Patient,
} from '@prisma/client';
import { linePositions } from '../ops/line-position';
import { isUniqueViolation } from '../common/prisma-errors';
import { EncounterService } from '../encounters/encounter.service';
import { ConsentService } from '../consents/consent.service';
import {
  CLINIC_DEFAULT_TIMEZONE,
  clinicDayWindow,
  encryptNationalId,
  hashNationalId,
  nationalIdLast4,
  normalizePhoneToE164,
  todayInTimeZone,
} from '@nkwapa/db';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EmailStatusService } from '../notifications/email/email-status.service';
import { resolveAppPublicUrl } from '../notifications/email/email-config';
import { effectivePortalInviteStatus } from '../common/portal-invite-lifecycle';
import {
  PatientRepository,
  PatientFindManyFilters,
  type PatientRegistrySort,
  type ScreenedFilter,
} from './patient.repository';
import {
  groupMatchingScreenings,
  parseScreenedRange,
  screenedWindow,
  type MatchingScreening,
} from './registry-screened';
import { CreatePatientDto } from './dto/create-patient.dto';
import { UpdatePatientBodyDto } from './dto/update-patient-body.dto';
import {
  hasResidentialLocationInput,
  ResidentialLocationFilters,
  ResidentialLocationInput,
  ResolvedResidentialLocation,
  resolveResidentialLocation,
} from './residential-location.util';

export interface AuditContext {
  clinicId: string;
  actorUserId: string;
  requestId?: string;
}

export interface ExistingPatientSummary {
  id: string;
  patientCode: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  nationalIdLast4: string | null;
}

export interface PatientRegistryItem {
  id: string;
  patientCode: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  phoneE164: string | null;
  email: string | null;
  nationalIdLast4: string | null;
  residentialLocationStatus: Patient['residentialLocationStatus'];
  residentialRegion: Patient['residentialRegion'];
  residentialDistrict: string | null;
  residentialCommunity: string | null;
  /** A training chart; shown to every staff member as a Demo badge. */
  isDemo: boolean;
  /** The latest encounter at the registry's clinic, as on the chart; null when never seen there. */
  lastVisitAt: Date | null;
  /** Present only when the screened date filter is active. */
  matchingScreenings?: MatchingScreening[];
  /** Present only for a reader holding FOLLOW_UP.READ with the flag on; null until computed. */
  followUpTier?: FollowUpTier | null;
  /**
   * Today's check-in at the registry's clinic, in its time zone (#414): where the patient is on
   * the line, or that they are done. Null when not checked in today (or the check-in was cancelled).
   */
  todayCheckIn?: TodayCheckIn | null;
}

export interface TodayCheckIn {
  status: CheckInStatus;
  dayNumber: number | null;
  stationName: string | null;
  holderName: string | null;
}

export interface PatientRegistryPage {
  items: PatientRegistryItem[];
  /** The clinic timezone the screened dates were read in; only with the screened filter. */
  timezone?: string;
  total?: number;
  page?: number;
  pageSize: number;
  nextCursor: string | null;
}

/** Newest invite email attempt, or null when the invite is phone-only or predates a send. */
export interface PatientPortalInviteDelivery {
  status: string;
  failureReason: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface PatientPortalInviteSummary {
  id: string;
  /**
   * What the invite actually is right now, not what the column says.
   *
   * The expiry sweep runs hourly, so a lapsed row still reads PENDING for up to an hour.
   * Showing that would promise staff a live invite the claim endpoint already refuses.
   */
  status: string;
  email: string | null;
  phoneE164: string | null;
  createdAt: string;
  expiresAt: string | null;
  claimedAt: string | null;
  cancelledAt: string | null;
  /** When the invitee, signed in, asked for a new invitation after this one lapsed (#307). */
  renewalRequestedAt: string | null;
  /** Who issued it. Staff chasing a wrong-chart invite need to know who to ask. */
  createdByName: string | null;
  /**
   * Whether there is an account behind the invitation.
   *
   * Separate from emailDelivery on purpose: a delivered invite pointing at an identity that
   * was never created is the failure this answers, and folding the two together would hide
   * it exactly as it was hidden before.
   */
  identity: {
    status: string;
    provisionedAt: string | null;
    failureReason: string | null;
  };
  emailDelivery: PatientPortalInviteDelivery | null;
}

/**
 * How many settled invites the chart carries.
 *
 * Five is enough to show a pattern — a mistyped address corrected twice, an invite
 * cancelled and reissued — without turning a chart response into an audit log. The full
 * record is in AuditEvent for anyone who needs it.
 */
export const PORTAL_INVITE_HISTORY_LIMIT = 5;

export interface PatientPortalAccessSummary {
  status: 'LINKED' | 'INVITED' | 'UNLINKED' | 'MERGED';
  linkedUserId: string | null;
  linkedKeycloakSub: string | null;
  mergedIntoPatientId: string | null;
  /** The one invite staff can act on, or null when there is none. */
  currentInvite: PatientPortalInviteSummary | null;
  /**
   * Recently settled invites — claimed, cancelled, expired.
   *
   * The chart used to be shown only pending and expired rows, so an invite cancelled
   * last week was invisible and staff had no way to tell "nobody ever invited them" from
   * "someone cancelled it". Both are answers; only one of them was reachable.
   */
  previousInvites: PatientPortalInviteSummary[];

  /**
   * Whether an invitation email can currently reach an inbox.
   *
   * Carried here so the chart can tell staff which of two true things is happening —
   * the email is on its way, or nothing was sent and here is what to read out instead —
   * without a second request that can fail on its own.
   */
  emailChannel: {
    available: boolean;
    readiness: string;
    reason: string | null;
  };
  /** Where a patient goes to claim, when a public origin is configured. */
  claimUrl: string | null;
}

/** Ghana phone patterns: 024..., 24..., +233..., 00233... */
function looksLikeGhanaPhone(q: string): boolean {
  const s = q.trim().replace(/\s/g, '');
  return /^0?24\d{7}$/.test(s) || /^\+?23324\d{7}$/.test(s) || /^0023324\d{7}$/.test(s);
}

@Injectable()
export class PatientService {
  constructor(
    private readonly patientRepository: PatientRepository,
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly encounterService: EncounterService,
    private readonly consentService: ConsentService,
    // From the global NotificationModule. The chart needs it so it can tell staff which
    // of two true things is happening — the invitation email is on its way, or nothing
    // was sent and here is what to read out instead.
    private readonly emailStatus: EmailStatusService,
    @Optional() private readonly risk?: FollowUpRiskService,
  ) {}

  async create(dto: CreatePatientDto, auditContext?: AuditContext): Promise<Patient> {
    // A patient with no ID document has nothing to collide on; their code becomes the stored ID.
    const noId = dto.nationalIdType === 'NONE';
    const givenId = dto.nationalId?.trim() ?? '';
    if (noId && givenId) {
      throw new BadRequestException({
        code: 'NATIONAL_ID_WITH_NO_ID_TYPE',
        message: 'A patient with no ID document has no ID number. Choose the ID type instead.',
      });
    }
    if (!noId && !givenId) {
      throw new BadRequestException({
        code: 'NATIONAL_ID_REQUIRED',
        message: 'Enter the ID number, or choose "No ID document".',
      });
    }
    const existing = noId
      ? null
      : await this.patientRepository.findByNationalIdHash(hashNationalId(givenId));
    if (existing) {
      // Under `details`: the API's exception filter drops every other extra key from the body.
      throw new ConflictException({
        code: 'DUPLICATE_NATIONAL_ID',
        message: 'Patient with this national ID already exists',
        details: { existingPatient: this.toPatientSummary(existing) },
      });
    }

    const phoneE164 = dto.phoneE164
      ? (normalizePhoneToE164(dto.phoneE164, 'GH') ?? dto.phoneE164)
      : null;
    const altPhoneE164 = dto.altPhoneE164
      ? (normalizePhoneToE164(dto.altPhoneE164, 'GH') ?? dto.altPhoneE164)
      : null;
    const location = this.resolveResidentialLocation(dto);

    const year = new Date().getFullYear();
    const patient = await this.prisma.$transaction(async (tx) => {
      const row = await tx.patientCodeSequence.upsert({
        where: { year },
        create: { year, lastNumber: 1 },
        update: { lastNumber: { increment: 1 } },
      });
      const patientCode = `NKP-${year}-${String(row.lastNumber).padStart(6, '0')}`;
      const nationalId = noId ? patientCode : givenId;
      return tx.patient.create({
        data: {
          patientCode,
          primaryClinicId: dto.primaryClinicId,
          firstName: dto.firstName,
          middleName: dto.middleName ?? null,
          lastName: dto.lastName,
          dob: dto.dob,
          sex: dto.sex ?? 'UNKNOWN',
          phoneE164,
          altPhoneE164,
          altContactName: dto.altContactName || null,
          email: dto.email,
          nationalIdType: dto.nationalIdType,
          nationalIdCiphertext: encryptNationalId(nationalId),
          nationalIdHash: hashNationalId(nationalId),
          // No last 4 for a code: it would collide across years in search and duplicate review.
          nationalIdLast4: noId ? null : nationalIdLast4(nationalId),
          createdByUserId: dto.createdByUserId,
          isDemo: dto.isDemo ?? false,
          ...location,
        },
      });
    });

    if (auditContext) {
      await this.auditService.logWrite({
        clinicId: auditContext.clinicId,
        actorUserId: auditContext.actorUserId,
        action: 'PATIENT.CREATE',
        entityType: 'Patient',
        entityId: patient.id,
        afterJson: JSON.stringify(patient),
        requestId: auditContext.requestId,
      });
    }

    return patient;
  }

  private toPatientSummary(p: Patient): ExistingPatientSummary {
    return {
      id: p.id,
      patientCode: p.patientCode,
      firstName: p.firstName,
      middleName: p.middleName,
      lastName: p.lastName,
      nationalIdLast4: p.nationalIdLast4,
    };
  }

  /** Search patients by clinic; q can match patient_code, name, phone, national_id_last4. */
  async search(primaryClinicId: string, q: string, take = 50): Promise<PatientRegistryItem[]> {
    const trimmed = q?.trim() ?? '';
    const filters: PatientFindManyFilters = {
      primaryClinicId,
      take,
    };
    if (trimmed) {
      filters.search = trimmed;
      if (looksLikeGhanaPhone(trimmed)) {
        const normalized = normalizePhoneToE164(trimmed, 'GH');
        if (normalized) filters.phoneE164 = normalized;
      }
    }
    const items = await this.patientRepository.findMany(filters);
    const lastVisits = await this.patientRepository.findLastVisits(
      items.map((item) => item.id),
      primaryClinicId,
    );
    return items.map((item) => this.toRegistryItem(item, lastVisits));
  }

  async listRegistry(...args: Parameters<PatientService['listRegistryPage']>) {
    const page = await this.listRegistryPage(...args);
    const today = await this.todayCheckIns(
      args[0],
      page.items.map((item) => item.id),
    );
    for (const item of page.items) item.todayCheckIn = today.get(item.id) ?? null;
    return page;
  }

  /**
   * Each patient's check-in today at the clinic (#414), so the registry shows "At Glucose" or
   * "Done today" in place of a second Check in. An open check-in wins over a finished one.
   */
  private async todayCheckIns(clinicId: string, patientIds: string[]) {
    const result = new Map<string, TodayCheckIn>();
    if (!patientIds.length) return result;
    const timeZone = await this.clinicTimeZone(clinicId);
    const day = clinicDayWindow(todayInTimeZone(timeZone), timeZone);
    const checkIns = await this.prisma.patientCheckIn.findMany({
      where: {
        clinicId,
        patientId: { in: patientIds },
        status: { not: 'CANCELLED' },
        checkedInAt: { gte: day.start, lte: day.end },
      },
      select: { id: true, patientId: true, status: true, dayNumber: true },
      orderBy: { checkedInAt: 'asc' },
    });
    const positions = await linePositions(this.prisma, checkIns);
    for (const checkIn of checkIns) {
      const current = result.get(checkIn.patientId);
      if (current && current.status !== 'COMPLETED') continue;
      const position = positions.get(checkIn.id)!;
      result.set(checkIn.patientId, {
        status: checkIn.status,
        dayNumber: checkIn.dayNumber,
        stationName: position.stationName,
        holderName: position.holderName,
      });
    }
    return result;
  }

  private async listRegistryPage(
    primaryClinicId: string,
    q = '',
    page = 1,
    pageSize = 25,
    options?: {
      cursor?: string;
      limit?: number;
      location?: ResidentialLocationFilters;
      sort?: PatientRegistrySort;
      /** Clinic-local `YYYY-MM-DD` days a completed screening must fall on. */
      screened?: { from?: string; to?: string };
      /** Filter by follow-up tier. The caller checks FOLLOW_UP.READ. */
      riskTier?: FollowUpTier;
      /** Attach each patient's follow-up tier. The caller checks FOLLOW_UP.READ. */
      withRiskTier?: boolean;
    },
  ): Promise<PatientRegistryPage> {
    const screenedRange = parseScreenedRange(options?.screened?.from, options?.screened?.to);
    if (options?.sort?.field === 'lastScreenedAt') {
      if (!screenedRange) {
        throw new BadRequestException({
          code: 'SORT_REQUIRES_SCREENED_FILTER',
          message: 'Sorting by last screening needs a screened date filter.',
        });
      }
      if (options.cursor) {
        throw new BadRequestException({
          code: 'CURSOR_UNSUPPORTED_FOR_SORT',
          message: 'Use page and pageSize when sorting by last screening.',
        });
      }
    }
    if (options?.sort?.field === 'lastVisitAt' && options.cursor) {
      throw new BadRequestException({
        code: 'CURSOR_UNSUPPORTED_FOR_SORT',
        message: 'Use page and pageSize when sorting by last visit.',
      });
    }
    const normalizedPage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
    const normalizedPageSize = Math.min(
      100,
      Math.max(1, Number.isFinite(pageSize) ? Math.floor(pageSize) : 25),
    );
    const normalizedLimit = Math.min(
      100,
      Math.max(
        1,
        Number.isFinite(options?.limit)
          ? Math.floor(options?.limit ?? normalizedPageSize)
          : normalizedPageSize,
      ),
    );
    const trimmed = q.trim();

    const filters: PatientFindManyFilters = {
      primaryClinicId,
      cursor: options?.cursor,
      skip: options?.cursor ? undefined : (normalizedPage - 1) * normalizedPageSize,
      take: options?.cursor ? normalizedLimit : normalizedPageSize,
      residentialRegion: options?.location?.residentialRegion,
      residentialDistrict: options?.location?.residentialDistrict,
      residentialCommunity: options?.location?.residentialCommunity,
      residentialLocationStatus: options?.location?.residentialLocationStatus,
      residentialDetail: options?.location?.residentialDetail,
      sort: options?.sort,
      riskTier: options?.riskTier,
    };
    const screenedDays = screenedRange
      ? screenedWindow(screenedRange, await this.clinicTimeZone(primaryClinicId))
      : undefined;
    if (screenedDays) {
      filters.screened = {
        clinicId: primaryClinicId,
        start: screenedDays.start,
        end: screenedDays.end,
      };
    }

    if (trimmed) {
      filters.search = trimmed;
      if (looksLikeGhanaPhone(trimmed)) {
        const normalized = normalizePhoneToE164(trimmed, 'GH');
        if (normalized) {
          filters.phoneE164 = normalized;
        }
      }
    }

    if (options?.sort?.field === 'lastScreenedAt' && screenedDays && filters.screened) {
      return this.listRegistryByLastScreened(
        { ...filters, skip: undefined, take: undefined, sort: undefined },
        filters.screened,
        screenedDays.timezone,
        options.sort.direction,
        normalizedPage,
        normalizedPageSize,
      );
    }

    if (options?.sort?.field === 'lastVisitAt') {
      return this.listRegistryByLastVisit(
        { ...filters, skip: undefined, take: undefined, sort: undefined },
        primaryClinicId,
        screenedDays && filters.screened
          ? { filter: filters.screened, timezone: screenedDays.timezone }
          : undefined,
        options.sort.direction,
        normalizedPage,
        normalizedPageSize,
      );
    }

    const items = await this.patientRepository.findMany(filters);
    const total = options?.cursor
      ? undefined
      : await this.patientRepository.count({
          ...filters,
          cursor: undefined,
          skip: undefined,
          take: undefined,
        });

    const lastVisits = await this.patientRepository.findLastVisits(
      items.map((item) => item.id),
      primaryClinicId,
    );
    const mappedItems = items.map((item) => this.toRegistryItem(item, lastVisits));
    const effectivePageSize = options?.cursor ? normalizedLimit : normalizedPageSize;
    if (options?.withRiskTier && mappedItems.length > 0) {
      // Selected by name: the column is omitted from every query that does not ask for it.
      const tiers = await this.prisma.patient.findMany({
        where: { id: { in: mappedItems.map((item) => item.id) } },
        select: { id: true, currentRiskTier: true },
      });
      const byId = new Map(tiers.map((t) => [t.id, t.currentRiskTier]));
      for (const item of mappedItems) item.followUpTier = byId.get(item.id) ?? null;
    }
    if (screenedDays && filters.screened) {
      const screenings = groupMatchingScreenings(
        await this.patientRepository.findMatchingScreenings(
          mappedItems.map((item) => item.id),
          filters.screened,
        ),
        screenedDays.timezone,
      );
      for (const item of mappedItems) {
        item.matchingScreenings = screenings.get(item.id) ?? [];
      }
    }

    return {
      items: mappedItems,
      ...(screenedDays ? { timezone: screenedDays.timezone } : {}),
      total,
      page: options?.cursor ? undefined : normalizedPage,
      pageSize: effectivePageSize,
      nextCursor:
        mappedItems.length === effectivePageSize && mappedItems.length > 0
          ? (mappedItems[mappedItems.length - 1]?.id ?? null)
          : null,
    };
  }

  async findById(id: string): Promise<Patient | null> {
    return this.patientRepository.findById(id, { resolveMerged: true });
  }

  async findByIdWithRecentEncounters(
    patientId: string,
    take = 10,
    clinicId?: string,
  ): Promise<{
    patient: Patient;
    recentEncounters: Encounter[];
    consentStatus?: Array<{ consentType: string; status: string; grantedAt?: Date }>;
    portalAccess: PatientPortalAccessSummary;
    resolvedFromPatientId: string | null;
  } | null> {
    const requestedPatient = await this.patientRepository.findById(patientId);
    const patient = await this.patientRepository.findById(patientId, { resolveMerged: true });
    if (!patient) return null;
    const recentEncounters = await this.encounterService.listByPatient(patient.id, { take });
    const portalAccess = await this.getPortalAccessSummary(patient, clinicId);
    const result: {
      patient: Patient;
      recentEncounters: Encounter[];
      consentStatus?: Array<{ consentType: string; status: string; grantedAt?: Date }>;
      portalAccess: PatientPortalAccessSummary;
      resolvedFromPatientId: string | null;
    } = {
      patient,
      recentEncounters,
      portalAccess,
      resolvedFromPatientId:
        requestedPatient && requestedPatient.id !== patient.id ? requestedPatient.id : null,
    };
    if (clinicId) {
      result.consentStatus = await this.consentService.getConsentStatusForClinic(
        patient.id,
        clinicId,
      );
    }
    return result;
  }

  async findByPatientCode(patientCode: string): Promise<Patient | null> {
    return this.patientRepository.findByPatientCode(patientCode);
  }

  async checkDuplicateNationalId(plaintext: string): Promise<boolean> {
    const hash = hashNationalId(plaintext);
    const existing = await this.patientRepository.findByNationalIdHash(hash);
    return existing !== null;
  }

  async update(
    id: string,
    dto: UpdatePatientBodyDto,
    auditContext?: AuditContext,
  ): Promise<Patient> {
    const existing = await this.patientRepository.findById(id);
    if (!existing) throw new Error('Patient not found');

    const data: Record<string, unknown> = {};
    if (dto.firstName !== undefined) data.firstName = dto.firstName;
    if (dto.isDemo !== undefined) data.isDemo = dto.isDemo;
    if (dto.middleName !== undefined) data.middleName = dto.middleName;
    if (dto.lastName !== undefined) data.lastName = dto.lastName;
    if (dto.dob !== undefined) data.dob = new Date(dto.dob);
    if (dto.sex !== undefined) data.sex = dto.sex;
    if (dto.email !== undefined) data.email = dto.email;
    if (dto.phoneE164 !== undefined) {
      data.phoneE164 = dto.phoneE164
        ? (normalizePhoneToE164(dto.phoneE164, 'GH') ?? dto.phoneE164)
        : null;
    }
    if (dto.altPhoneE164 !== undefined) {
      data.altPhoneE164 = dto.altPhoneE164
        ? (normalizePhoneToE164(dto.altPhoneE164, 'GH') ?? dto.altPhoneE164)
        : null;
    }
    if (dto.altContactName !== undefined) data.altContactName = dto.altContactName || null;

    // Residential location is resolved as a coherent block: when any location
    // field is supplied, re-apply the status invariant across all of them so a
    // partial edit can never leave region/status inconsistent.
    if (hasResidentialLocationInput(dto)) {
      Object.assign(data, this.resolveResidentialLocation(dto));
    }

    const updated = await this.patientRepository.update(id, data);

    if (auditContext) {
      await this.auditService.logWrite({
        clinicId: auditContext.clinicId,
        actorUserId: auditContext.actorUserId,
        action: 'PATIENT.UPDATE',
        entityType: 'Patient',
        entityId: id,
        beforeJson: JSON.stringify(existing),
        afterJson: JSON.stringify(updated),
        requestId: auditContext.requestId,
      });
    }

    // Age and sex pick the chart and the BP target.
    if (data.dob !== undefined || data.sex !== undefined) {
      await this.risk?.recomputeAfterCommit({
        patientId: id,
        trigger: 'PATIENT',
        actorUserId: auditContext?.actorUserId,
      });
    }
    return updated;
  }

  /**
   * Record, add or correct a chart's ID document (#214): a patient registered with no ID who comes
   * back with a Ghana Card, or an ID typed wrong at registration.
   *
   * The new number is checked against every chart before it is stored, exactly as registration
   * checks it, so a change can never give two charts one ID; a clash is answered with the existing
   * chart, for the duplicate review to take over. The audit keeps the type and last 4 on each side
   * and the reason, never a full number.
   */
  async changeNationalId(
    clinicId: string,
    patientId: string,
    dto: { nationalIdType: NationalIdType; nationalId?: string; reason: string },
    auditContext: AuditContext,
  ): Promise<Patient> {
    const noId = dto.nationalIdType === 'NONE';
    const givenId = dto.nationalId?.trim() ?? '';
    if (noId && givenId) {
      throw new BadRequestException({
        code: 'NATIONAL_ID_WITH_NO_ID_TYPE',
        message: 'A patient with no ID document has no ID number. Choose the ID type instead.',
      });
    }
    if (!noId && !givenId) {
      throw new BadRequestException({
        code: 'NATIONAL_ID_REQUIRED',
        message: 'Enter the ID number, or choose "No ID document".',
      });
    }

    const existing = await this.patientRepository.findById(patientId);
    if (!existing || existing.primaryClinicId !== clinicId) {
      throw new NotFoundException('Patient not found');
    }
    if (existing.mergedIntoPatientId) {
      throw new ConflictException({
        code: 'PATIENT_MERGED',
        message: 'This chart was merged into another chart. Change the ID on the current chart.',
        canonicalPatientId: existing.mergedIntoPatientId,
      });
    }

    const nationalId = noId ? existing.patientCode : givenId;
    const hash = hashNationalId(nationalId);
    const clash = await this.patientRepository.findByNationalIdHash(hash);
    if (clash && clash.id !== patientId) {
      throw new ConflictException({
        code: 'DUPLICATE_NATIONAL_ID',
        message: 'Another patient already has this national ID',
        details: { existingPatient: this.toPatientSummary(clash) },
      });
    }

    const before = {
      nationalIdType: existing.nationalIdType,
      nationalIdLast4: existing.nationalIdLast4,
    };
    const updated = await this.prisma.patient
      .update({
        where: { id: patientId },
        data: {
          nationalIdType: dto.nationalIdType,
          nationalIdCiphertext: encryptNationalId(nationalId),
          nationalIdHash: hash,
          nationalIdLast4: noId ? null : nationalIdLast4(nationalId),
        },
      })
      .catch((error: unknown) => {
        // A registration that took the same ID between the check and this write.
        if (isUniqueViolation(error)) {
          throw new ConflictException({
            code: 'DUPLICATE_NATIONAL_ID',
            message: 'Another patient already has this national ID',
          });
        }
        throw error;
      });

    await this.auditService.logWrite({
      clinicId: auditContext.clinicId,
      actorUserId: auditContext.actorUserId,
      action: 'PATIENT.NATIONAL_ID_CHANGE',
      entityType: 'Patient',
      entityId: patientId,
      beforeJson: JSON.stringify(before),
      afterJson: JSON.stringify({
        nationalIdType: updated.nationalIdType,
        nationalIdLast4: updated.nationalIdLast4,
        reason: dto.reason,
      }),
      requestId: auditContext.requestId,
    });
    return updated;
  }

  async findMany(filters: PatientFindManyFilters): Promise<Patient[]> {
    return this.patientRepository.findMany(filters);
  }

  /** Enforce the deliberate residential-location invariant. See the util. */
  resolveResidentialLocation(input: ResidentialLocationInput): ResolvedResidentialLocation {
    return resolveResidentialLocation(input);
  }

  /**
   * The registry ordered by each patient's latest matching screening day, ties on `id`.
   * Prisma cannot order by an aggregate over a filtered relation, so this ranks in memory.
   * shortcut: loads every matching id for the window (one clinic's screenings over at most 366
   * days); move to a SQL CTE inside the RLS transaction if a clinic passes ~10k screenings a year.
   */
  private async listRegistryByLastScreened(
    filters: PatientFindManyFilters,
    screened: ScreenedFilter,
    timeZone: string,
    direction: 'asc' | 'desc',
    page: number,
    pageSize: number,
  ): Promise<PatientRegistryPage> {
    const ids = await this.patientRepository.findIds(filters);
    const screenings = groupMatchingScreenings(
      await this.patientRepository.findMatchingScreenings(ids, screened),
      timeZone,
    );
    const sign = direction === 'asc' ? 1 : -1;
    const pageIds = ids
      .map((id) => ({ id, last: screenings.get(id)?.[0]?.date ?? '' }))
      .sort((a, b) => sign * (a.last.localeCompare(b.last) || a.id.localeCompare(b.id)))
      .slice((page - 1) * pageSize, page * pageSize)
      .map((entry) => entry.id);
    const byId = new Map(
      (await this.patientRepository.findManyByIds(pageIds)).map((row) => [row.id, row]),
    );
    const lastVisits = await this.patientRepository.findLastVisits(pageIds, screened.clinicId);
    const items = pageIds.flatMap((id) => {
      const row = byId.get(id);
      return row
        ? [
            {
              ...this.toRegistryItem(row, lastVisits),
              matchingScreenings: screenings.get(id) ?? [],
            },
          ]
        : [];
    });
    return {
      items,
      timezone: timeZone,
      total: ids.length,
      page,
      pageSize,
      nextCursor: null,
    };
  }

  /**
   * The registry ordered by each patient's latest encounter at this clinic, ties on `id`. Never
   * seen patients come last in both directions: "oldest visit first" means oldest of those seen.
   * shortcut: ranks every matching id in memory (one clinic's registry, a groupBy over its
   * encounters); move to a SQL lateral join inside the RLS transaction past ~20k patients.
   */
  private async listRegistryByLastVisit(
    filters: PatientFindManyFilters,
    clinicId: string,
    screened: { filter: ScreenedFilter; timezone: string } | undefined,
    direction: 'asc' | 'desc',
    page: number,
    pageSize: number,
  ): Promise<PatientRegistryPage> {
    const ids = await this.patientRepository.findIds(filters);
    const lastVisits = await this.patientRepository.findLastVisits(ids, clinicId);
    const pageIds = rankByLastVisit(ids, lastVisits, direction).slice(
      (page - 1) * pageSize,
      page * pageSize,
    );
    const byId = new Map(
      (await this.patientRepository.findManyByIds(pageIds)).map((row) => [row.id, row]),
    );
    const screenings = screened
      ? groupMatchingScreenings(
          await this.patientRepository.findMatchingScreenings(pageIds, screened.filter),
          screened.timezone,
        )
      : null;
    const items = pageIds.flatMap((id) => {
      const row = byId.get(id);
      if (!row) return [];
      const item = this.toRegistryItem(row, lastVisits);
      return [screenings ? { ...item, matchingScreenings: screenings.get(id) ?? [] } : item];
    });
    return {
      items,
      ...(screened ? { timezone: screened.timezone } : {}),
      total: ids.length,
      page,
      pageSize,
      nextCursor: null,
    };
  }

  private async clinicTimeZone(clinicId: string): Promise<string> {
    const clinic = await this.prisma.clinic.findUnique({
      where: { id: clinicId },
      select: { timezone: true },
    });
    return clinic?.timezone ?? CLINIC_DEFAULT_TIMEZONE;
  }

  private toRegistryItem(patient: Patient, lastVisits: Map<string, Date>): PatientRegistryItem {
    return {
      id: patient.id,
      patientCode: patient.patientCode,
      isDemo: patient.isDemo,
      firstName: patient.firstName,
      middleName: patient.middleName,
      lastName: patient.lastName,
      phoneE164: patient.phoneE164,
      email: patient.email,
      nationalIdLast4: patient.nationalIdLast4,
      // The address note stays on the chart: the list needs the place, not the directions.
      residentialLocationStatus: patient.residentialLocationStatus,
      residentialRegion: patient.residentialRegion,
      residentialDistrict: patient.residentialDistrict,
      residentialCommunity: patient.residentialCommunity,
      lastVisitAt: lastVisits.get(patient.id) ?? null,
    };
  }

  private buildEmailChannelSummary(): PatientPortalAccessSummary['emailChannel'] {
    const status = this.emailStatus.getStatus();
    return {
      available: status.available,
      readiness: status.readiness,
      reason: status.reason,
    };
  }

  private async getPortalAccessSummary(
    patient: Patient,
    clinicId?: string,
  ): Promise<PatientPortalAccessSummary> {
    const emailChannel = this.buildEmailChannelSummary();
    const claimUrl = resolveAppPublicUrl();

    if (patient.mergedIntoPatientId) {
      return {
        status: 'MERGED',
        linkedUserId: patient.portalUserId ?? null,
        linkedKeycloakSub: null,
        mergedIntoPatientId: patient.mergedIntoPatientId,
        currentInvite: null,
        previousInvites: [],
        emailChannel,
        claimUrl,
      };
    }

    const [accountLink, invites] = await Promise.all([
      this.prisma.patientAccountLink.findUnique({
        where: { patientId: patient.id },
      }),
      // Every status, not just PENDING and EXPIRED. Filtering cancelled and claimed rows
      // out is what left staff unable to tell "nobody ever invited them" from "someone
      // cancelled it", which are different answers to the question they are asking.
      this.prisma.patientPortalInvite.findMany({
        where: {
          patientId: patient.id,
          ...(clinicId ? { clinicId } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: PORTAL_INVITE_HISTORY_LIMIT + 1,
        include: {
          createdBy: { select: { displayName: true } },
          // Only the newest attempt. Staff want to know whether the invite reached the
          // patient right now, not the full resend history.
          reminders: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { status: true, failureReason: true, sentAt: true, createdAt: true },
          },
        },
      }),
    ]);

    const now = new Date();
    const summaries = invites.map((invite) => this.toPortalInviteSummary(invite, now));
    // At most one invite is live at a time: creating one cancels any predecessor, and so
    // does a claim. Anything else is history.
    const currentInvite = summaries.find((invite) => invite.status === 'PENDING') ?? null;
    const previousInvites = summaries
      .filter((invite) => invite.id !== currentInvite?.id)
      .slice(0, PORTAL_INVITE_HISTORY_LIMIT);

    // Derived from a claimable invite rather than from "any invite exists". A chart whose
    // only invite expired last month is not invited; it is unlinked, and the action staff
    // need offered is a new invite.
    const status =
      accountLink || patient.portalUserId ? 'LINKED' : currentInvite ? 'INVITED' : 'UNLINKED';

    return {
      status,
      linkedUserId: patient.portalUserId ?? null,
      linkedKeycloakSub: accountLink?.keycloakSub ?? null,
      mergedIntoPatientId: null,
      currentInvite,
      previousInvites,
      emailChannel,
      claimUrl,
    };
  }

  private toPortalInviteSummary(
    invite: {
      id: string;
      status: string;
      email: string | null;
      phoneE164: string | null;
      createdAt: Date;
      expiresAt: Date | null;
      claimedAt: Date | null;
      cancelledAt: Date | null;
      renewalRequestedAt?: Date | null;
      identityStatus?: string | null;
      identityProvisionedAt?: Date | null;
      identityFailureReason?: string | null;
      createdBy?: { displayName: string } | null;
      reminders: Array<{
        status: string;
        failureReason: string | null;
        sentAt: Date | null;
        createdAt: Date;
      }>;
    },
    now: Date,
  ): PatientPortalInviteSummary {
    const delivery = invite.reminders[0] ?? null;
    return {
      id: invite.id,
      status: effectivePortalInviteStatus(invite, now),
      email: invite.email,
      phoneE164: invite.phoneE164,
      createdAt: invite.createdAt.toISOString(),
      expiresAt: invite.expiresAt?.toISOString() ?? null,
      claimedAt: invite.claimedAt?.toISOString() ?? null,
      cancelledAt: invite.cancelledAt?.toISOString() ?? null,
      renewalRequestedAt: invite.renewalRequestedAt?.toISOString() ?? null,
      createdByName: invite.createdBy?.displayName ?? null,
      identity: {
        status: invite.identityStatus ?? 'NOT_REQUESTED',
        provisionedAt: invite.identityProvisionedAt?.toISOString() ?? null,
        failureReason: invite.identityFailureReason ?? null,
      },
      emailDelivery: delivery
        ? {
            status: delivery.status,
            failureReason: delivery.failureReason,
            sentAt: delivery.sentAt?.toISOString() ?? null,
            createdAt: delivery.createdAt.toISOString(),
          }
        : null,
    };
  }
}

/** Ids by last visit, never-seen last in both directions, ties on id so pages never overlap. */
export function rankByLastVisit(
  ids: string[],
  lastVisits: Map<string, Date>,
  direction: 'asc' | 'desc',
): string[] {
  const sign = direction === 'asc' ? 1 : -1;
  return ids
    .map((id) => ({ id, at: lastVisits.get(id)?.getTime() }))
    .sort((a, b) => {
      if (a.at === undefined || b.at === undefined) {
        if (a.at !== b.at) return a.at === undefined ? 1 : -1;
        return a.id.localeCompare(b.id);
      }
      return sign * (a.at - b.at) || a.id.localeCompare(b.id);
    })
    .map((entry) => entry.id);
}
