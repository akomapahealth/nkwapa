import { FollowUpRiskService } from '../follow-up/follow-up-risk.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import {
  BloodPressureCuffSize,
  BloodPressureSite,
  EncounterStatus,
  PatientPosition,
  ReadinessToQuit,
  ScreeningAnswer,
  SyncMutationStatus,
  SyncOperation,
  TemperatureSource,
  TobaccoUseStatus,
  LastCheckedRecall,
} from '@prisma/client';
import {
  averageBpReadings,
  computeBmi,
  isSeverelyElevated,
  toCelsius,
  VITALS_SECTION_FIELDS,
  VITALS_SECTION_INPUT_FIELDS,
  type VitalsSection,
} from '@nkwapa/db';
import { PERMISSIONS } from '../auth/constants/permissions';
import { assertPermissionAtClinic } from '../auth/clinic-roles';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import {
  EncounterVitalsBundleDto,
  type TemperatureInputUnit,
  type TobaccoScreeningInputDto,
  type VitalsInputDto,
} from './dto/encounter-vitals-bundle.dto';
import type { SyncMutationDto } from './dto/sync-mutation.dto';
import type { RequestMetadata, UserWithId } from './sync.service';
import { auditOverwrite, findOverwrittenSave, overwroteNewerSave } from './overwrite-conflict';

type NormalizedVitals = {
  systolicBp: number | null;
  diastolicBp: number | null;
  bpSystolicReadings: number[];
  bpDiastolicReadings: number[];
  pulseReadings: number[];
  bpSite: BloodPressureSite | null;
  bpSiteOther: string | null;
  patientPosition: PatientPosition | null;
  patientPositionOther: string | null;
  cuffSize: BloodPressureCuffSize | null;
  cuffSizeOther: string | null;
  pulseBpm: number | null;
  temperatureCelsius: number | null;
  temperatureSource: TemperatureSource | null;
  temperatureSourceOther: string | null;
  respiratoryRate: number | null;
  spo2Percent: number | null;
  weightKg: number | null;
  heightCm: number | null;
  bmi: number | null;
  waistCm: number | null;
  bpLastChecked: LastCheckedRecall | null;
  notes: string | null;
};

type NormalizedTobacco = {
  smokingStatus: TobaccoUseStatus;
  smokelessTobaccoStatus: TobaccoUseStatus;
  passiveExposure: ScreeningAnswer;
  readinessToQuit: ReadinessToQuit;
  counselingGiven: ScreeningAnswer;
};

export type NormalizedEncounterVitalsBundle = {
  schemaVersion: 1 | 2;
  encounterId: string;
  vitalsId: string;
  tobaccoScreeningId?: string;
  /** Null replaces the whole row (schemaVersion 1); otherwise only these groups are written. */
  sections: VitalsSection[] | null;
  /** Every column for a full replace; only the named groups' columns for a sectioned write. */
  vitals: Partial<NormalizedVitals>;
  tobacco?: NormalizedTobacco;
  markTobaccoReviewed: boolean;
};

@Injectable()
export class ClinicalMeasurementsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly push?: PushService,
    @Optional() private readonly risk?: FollowUpRiskService,
  ) {}

  async applyBundle(params: {
    clinicId: string;
    actorUserId: string;
    user: UserWithId;
    mutation: SyncMutationDto;
    payload: Record<string, unknown>;
    metadata?: RequestMetadata;
    legacy?: boolean;
    /** `updatedAt` of the vitals row the device edited; see overwrite-conflict.ts. */
    baseUpdatedAt?: string;
  }): Promise<{ overwrote: boolean }> {
    // Scoped to the target clinic: a volunteer seat at another clinic must not authorize a
    // measurement write here. SyncService gates this too; this is the service-level backstop.
    assertPermissionAtClinic(
      params.user.roles,
      params.clinicId,
      PERMISSIONS.SCREENING_WRITE,
      'SCREENING.WRITE permission is required for clinical measurements',
    );

    const bundlePayload = params.legacy
      ? this.fromLegacyVitals(params.mutation, params.payload)
      : params.payload;
    const bundle = await this.validateAndNormalize(bundlePayload, !params.legacy);

    let severeBefore = false;
    let severeReading: string | null = null;
    let overwrittenUserId: string | null | undefined;
    let patientId: string | undefined;
    await this.prisma.$transaction(async (tx) => {
      const encounter = await tx.encounter.findUnique({
        where: { id: bundle.encounterId },
        select: { clinicId: true, status: true, patientId: true },
      });
      if (!encounter || encounter.clinicId !== params.clinicId) {
        throw new NotFoundException('Encounter not found in the active clinic');
      }
      if (encounter.status === EncounterStatus.FINALIZED) {
        throw new ConflictException({
          code: 'CONFLICT_FINALIZED',
          message: 'Cannot modify measurements for a finalized encounter',
          existingStatus: EncounterStatus.FINALIZED,
        });
      }
      patientId = encounter.patientId;

      const [existingVitals, existingTobacco] = await Promise.all([
        tx.vitals.findUnique({ where: { encounterId: bundle.encounterId } }),
        bundle.tobacco
          ? tx.tobaccoScreening.findUnique({ where: { encounterId: bundle.encounterId } })
          : Promise.resolve(null),
      ]);

      severeBefore = isSeverelyElevated(existingVitals?.systolicBp, existingVitals?.diastolicBp);
      if (
        existingVitals &&
        params.baseUpdatedAt &&
        overwroteNewerSave(existingVitals, params.baseUpdatedAt)
      ) {
        const overwritten = await findOverwrittenSave(tx, {
          clinicId: params.clinicId,
          entityType: 'Vitals',
          entityId: existingVitals.id,
          actions: ['VITALS.CREATE', 'VITALS.UPSERT'],
          actorUserId: params.actorUserId,
          baseUpdatedAt: params.baseUpdatedAt,
          // A sectioned save replaces only its own columns; a full save replaces them all.
          fields: bundle.sections ? Object.keys(bundle.vitals) : undefined,
        });
        if (overwritten) {
          overwrittenUserId = overwritten.userId;
          await auditOverwrite(tx, {
            clinicId: params.clinicId,
            actorUserId: params.actorUserId,
            entityType: 'Vitals',
            entityId: existingVitals.id,
            overwrittenUserId,
            overwrittenAt: overwritten.savedAt,
            baseUpdatedAt: params.baseUpdatedAt,
            requestId: params.mutation.idempotencyKey,
          });
        }
      }
      const vitals = await tx.vitals.upsert({
        where: { encounterId: bundle.encounterId },
        create: {
          id: bundle.vitalsId,
          clinicId: params.clinicId,
          encounterId: bundle.encounterId,
          ...bundle.vitals,
        },
        update: bundle.vitals,
      });

      let tobacco = null;
      if (bundle.tobacco && bundle.tobaccoScreeningId) {
        const answersChanged =
          !existingTobacco ||
          existingTobacco.smokingStatus !== bundle.tobacco.smokingStatus ||
          existingTobacco.smokelessTobaccoStatus !== bundle.tobacco.smokelessTobaccoStatus ||
          existingTobacco.passiveExposure !== bundle.tobacco.passiveExposure ||
          existingTobacco.readinessToQuit !== bundle.tobacco.readinessToQuit ||
          existingTobacco.counselingGiven !== bundle.tobacco.counselingGiven;
        const reviewData = bundle.markTobaccoReviewed
          ? { reviewedByUserId: params.actorUserId, reviewedAt: new Date() }
          : answersChanged
            ? { reviewedByUserId: null, reviewedAt: null }
            : {};

        tobacco = await tx.tobaccoScreening.upsert({
          where: { encounterId: bundle.encounterId },
          create: {
            id: bundle.tobaccoScreeningId,
            clinicId: params.clinicId,
            encounterId: bundle.encounterId,
            ...bundle.tobacco,
            ...reviewData,
          },
          update: { ...bundle.tobacco, ...reviewData },
        });
      }

      await tx.auditEvent.create({
        data: {
          clinicId: params.clinicId,
          actorUserId: params.actorUserId,
          action: existingVitals ? 'VITALS.UPSERT' : 'VITALS.CREATE',
          entityType: 'Vitals',
          entityId: vitals.id,
          beforeJson: existingVitals ? JSON.stringify(existingVitals) : undefined,
          afterJson: JSON.stringify(vitals),
          requestId: params.mutation.idempotencyKey,
          ipAddress: params.metadata?.ipAddress,
          userAgent: params.metadata?.userAgent,
        },
      });

      if (tobacco) {
        await tx.auditEvent.create({
          data: {
            clinicId: params.clinicId,
            actorUserId: params.actorUserId,
            action: bundle.markTobaccoReviewed
              ? 'TOBACCO_SCREENING.REVIEW'
              : existingTobacco
                ? 'TOBACCO_SCREENING.UPSERT'
                : 'TOBACCO_SCREENING.CREATE',
            entityType: 'TobaccoScreening',
            entityId: tobacco.id,
            beforeJson: existingTobacco ? JSON.stringify(existingTobacco) : undefined,
            afterJson: JSON.stringify(tobacco),
            requestId: params.mutation.idempotencyKey,
            ipAddress: params.metadata?.ipAddress,
            userAgent: params.metadata?.userAgent,
          },
        });
      }

      await tx.syncMutation.create({
        data: {
          clinicId: params.clinicId,
          entityType: params.mutation.entityType,
          entityId: params.mutation.entityId,
          operation: SyncOperation.UPSERT,
          idempotencyKey: params.mutation.idempotencyKey,
          status: SyncMutationStatus.APPLIED,
        },
      });
      if (isSeverelyElevated(vitals.systolicBp, vitals.diastolicBp)) {
        severeReading = `Blood pressure ${vitals.systolicBp ?? '?'}/${vitals.diastolicBp ?? '?'} mmHg`;
      }
    });

    // The vitals station is the first place a crisis reading appears; tell a clinician then.
    if (severeReading && !severeBefore) {
      this.push?.alertClinicians({
        clinicId: params.clinicId,
        encounterId: bundle.encounterId,
        actorUserId: params.actorUserId,
        findings: [severeReading],
      });
    }
    if (overwrittenUserId !== undefined) {
      this.push?.alertOverwritten({
        clinicId: params.clinicId,
        encounterId: bundle.encounterId,
        actorUserId: params.actorUserId,
        overwrittenUserId,
        record: 'vitals',
      });
    }
    if (patientId) {
      await this.risk?.recomputeAfterCommit({
        patientId,
        trigger: 'VITALS',
        actorUserId: params.actorUserId,
      });
    }
    return { overwrote: overwrittenUserId !== undefined };
  }

  async validateAndNormalize(
    payload: Record<string, unknown>,
    requireBloodPressureContext = true,
  ): Promise<NormalizedEncounterVitalsBundle> {
    const dto = plainToInstance(EncounterVitalsBundleDto, payload);
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
    });
    if (errors.length) this.throwValidationErrors(errors);

    const sections = this.resolveSections(dto);
    const normalized = this.normalizeVitals(dto.vitals, requireBloodPressureContext);
    const vitals = sections ? this.pickSections(normalized, sections) : normalized;
    if (dto.markTobaccoReviewed && (!dto.tobacco || !dto.tobaccoScreeningId)) {
      this.throwFieldError('markTobaccoReviewed', 'Tobacco answers are required before review');
    }
    if (dto.tobacco && !dto.tobaccoScreeningId) {
      this.throwFieldError('tobaccoScreeningId', 'A tobacco screening ID is required');
    }

    return {
      schemaVersion: dto.schemaVersion,
      encounterId: dto.encounterId,
      vitalsId: dto.vitalsId,
      tobaccoScreeningId: dto.tobaccoScreeningId,
      sections,
      vitals,
      tobacco: dto.tobacco ? this.normalizeTobacco(dto.tobacco) : undefined,
      markTobaccoReviewed: dto.markTobaccoReviewed === true,
    };
  }

  /**
   * A sectioned bundle must name its groups, and must not carry a value for any other group: a
   * value there would be silently dropped, which is worse for the volunteer than a refusal.
   */
  private resolveSections(dto: EncounterVitalsBundleDto): VitalsSection[] | null {
    if (dto.schemaVersion === 1) {
      if (dto.sections) {
        this.throwFieldError('sections', 'sections require schemaVersion 2');
      }
      return null;
    }
    if (!dto.sections?.length) {
      this.throwFieldError('sections', 'A schemaVersion 2 bundle must name the sections it writes');
    }
    const allowed = new Set<string>(
      dto.sections.flatMap((section) => VITALS_SECTION_INPUT_FIELDS[section]),
    );
    for (const [field, value] of Object.entries(dto.vitals ?? {})) {
      if (value != null && !allowed.has(field)) {
        this.throwFieldError(`vitals.${field}`, 'Field is not part of the sections being saved');
      }
    }
    return dto.sections;
  }

  private pickSections(
    vitals: NormalizedVitals,
    sections: VitalsSection[],
  ): Partial<NormalizedVitals> {
    const picked: Partial<Record<keyof NormalizedVitals, unknown>> = {};
    for (const section of sections) {
      for (const field of VITALS_SECTION_FIELDS[section]) {
        picked[field] = vitals[field];
      }
    }
    return picked as Partial<NormalizedVitals>;
  }

  private normalizeVitals(
    input: VitalsInputDto,
    requireBloodPressureContext: boolean,
  ): NormalizedVitals {
    const systolicBp = input.systolicBp ?? null;
    const diastolicBp = input.diastolicBp ?? null;
    const hasSystolic = systolicBp != null;
    const hasDiastolic = diastolicBp != null;
    if (hasSystolic !== hasDiastolic) {
      this.throwFieldError(
        'vitals.systolicBp',
        'Systolic and diastolic blood pressure are required together',
      );
    }
    if (systolicBp != null && diastolicBp != null && systolicBp <= diastolicBp) {
      this.throwFieldError(
        'vitals.systolicBp',
        'Systolic blood pressure must be greater than diastolic',
      );
    }

    const bpSystolicReadings = input.bpSystolicReadings ?? [];
    const bpDiastolicReadings = input.bpDiastolicReadings ?? [];
    if (bpSystolicReadings.length !== bpDiastolicReadings.length) {
      this.throwFieldError('vitals.bpSystolicReadings', 'Each reading needs both numbers');
    }
    if (bpSystolicReadings.length === 1) {
      this.throwFieldError('vitals.bpSystolicReadings', 'A single reading is sent as systolicBp');
    }
    if (bpSystolicReadings.length) {
      const readings = bpSystolicReadings.map((systolic, index) => ({
        systolic,
        diastolic: bpDiastolicReadings[index],
      }));
      if (readings.some((reading) => reading.systolic <= reading.diastolic)) {
        this.throwFieldError(
          'vitals.bpSystolicReadings',
          'Systolic blood pressure must be greater than diastolic in every reading',
        );
      }
      // The recorded value is recomputed here, so a client cannot store an average it made up.
      const average = averageBpReadings(readings)!;
      if (average.systolic !== systolicBp || average.diastolic !== diastolicBp) {
        this.throwFieldError(
          'vitals.systolicBp',
          `Blood pressure must be the average of the readings (${average.systolic}/${average.diastolic})`,
        );
      }
    }

    const bpSite = input.bpSite ?? null;
    const patientPosition = input.patientPosition ?? null;
    const cuffSize = input.cuffSize ?? null;
    if (requireBloodPressureContext && hasSystolic && !bpSite) {
      this.throwFieldError(
        'vitals.bpSite',
        'Blood pressure site is required with a blood pressure reading',
      );
    }
    if (!hasSystolic && (bpSite || patientPosition || cuffSize)) {
      this.throwFieldError(
        'vitals.bpSite',
        'Blood pressure context requires a blood pressure reading',
      );
    }

    const pulseBpm = input.pulseBpm ?? input.heartRate ?? null;
    if (input.pulseBpm != null && input.heartRate != null && input.pulseBpm !== input.heartRate) {
      this.throwFieldError('vitals.pulseBpm', 'pulseBpm and legacy heartRate cannot conflict');
    }
    const pulseReadings = input.pulseReadings ?? [];
    if (pulseReadings.length && pulseReadings.length !== bpSystolicReadings.length) {
      this.throwFieldError('vitals.pulseReadings', 'Give a pulse for every reading, or none');
    }
    if (pulseReadings.length) {
      const average = averageBpReadings(
        bpSystolicReadings.map((systolic, index) => ({
          systolic,
          diastolic: bpDiastolicReadings[index],
          pulse: pulseReadings[index],
        })),
      )!;
      if (average.pulse !== pulseBpm) {
        this.throwFieldError(
          'vitals.pulseBpm',
          `Pulse must be the average of the readings (${average.pulse})`,
        );
      }
    }

    const hasTemperature = input.temperatureValue != null;
    if (
      hasTemperature !== (input.temperatureUnit != null) ||
      hasTemperature !== (input.temperatureSource != null)
    ) {
      this.throwFieldError(
        'vitals.temperatureValue',
        'Temperature value, unit, and source are required together',
      );
    }
    const temperatureCelsius = hasTemperature
      ? toCelsius(input.temperatureValue as number, input.temperatureUnit as TemperatureInputUnit)
      : null;
    if (temperatureCelsius != null && (temperatureCelsius < 25 || temperatureCelsius > 45)) {
      this.throwFieldError('vitals.temperatureValue', 'Temperature must convert to 25–45 °C');
    }

    return {
      systolicBp,
      diastolicBp,
      bpSystolicReadings,
      bpDiastolicReadings,
      pulseReadings,
      bpSite,
      bpSiteOther: this.normalizeOther('vitals.bpSiteOther', bpSite, input.bpSiteOther),
      patientPosition,
      patientPositionOther: this.normalizeOther(
        'vitals.patientPositionOther',
        patientPosition,
        input.patientPositionOther,
      ),
      cuffSize,
      cuffSizeOther: this.normalizeOther('vitals.cuffSizeOther', cuffSize, input.cuffSizeOther),
      pulseBpm,
      temperatureCelsius,
      temperatureSource: input.temperatureSource ?? null,
      temperatureSourceOther: this.normalizeOther(
        'vitals.temperatureSourceOther',
        input.temperatureSource,
        input.temperatureSourceOther,
      ),
      respiratoryRate: input.respiratoryRate ?? null,
      spo2Percent: input.spo2Percent ?? null,
      weightKg: input.weightKg ?? null,
      heightCm: input.heightCm ?? null,
      bmi: computeBmi(input.weightKg, input.heightCm),
      waistCm: input.waistCm ?? null,
      bpLastChecked: input.bpLastChecked ?? null,
      notes: input.notes?.trim() || null,
    };
  }

  private normalizeTobacco(input: TobaccoScreeningInputDto): NormalizedTobacco {
    return {
      smokingStatus: input.smokingStatus,
      smokelessTobaccoStatus: input.smokelessTobaccoStatus,
      passiveExposure: input.passiveExposure,
      readinessToQuit: input.readinessToQuit,
      counselingGiven: input.counselingGiven,
    };
  }

  private normalizeOther(
    field: string,
    selected: string | null | undefined,
    detail: string | null | undefined,
  ): string | null {
    const normalized = detail?.trim() || null;
    if (selected === 'OTHER' && !normalized) {
      this.throwFieldError(field, 'Detail is required when OTHER is selected');
    }
    if (selected !== 'OTHER' && normalized) {
      this.throwFieldError(field, 'Detail is only allowed when OTHER is selected');
    }
    return selected === 'OTHER' ? normalized : null;
  }

  private fromLegacyVitals(
    mutation: SyncMutationDto,
    payload: Record<string, unknown>,
  ): Record<string, unknown> {
    const vitals = { ...payload };
    const encounterId = vitals.encounterId;
    delete vitals.encounterId;
    delete vitals.clinicId;
    return {
      schemaVersion: 1,
      encounterId,
      vitalsId: mutation.entityId,
      vitals,
    };
  }

  private throwValidationErrors(errors: ValidationError[]): never {
    const flatten = (
      items: ValidationError[],
      parent = '',
    ): Array<{ field: string; message: string }> =>
      items.flatMap((error) => {
        const field = parent ? `${parent}.${error.property}` : error.property;
        const own = Object.values(error.constraints ?? {}).map((message) => ({ field, message }));
        return [...own, ...flatten(error.children ?? [], field)];
      });
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Clinical measurement validation failed',
      fieldErrors: flatten(errors),
    });
  }

  private throwFieldError(field: string, message: string): never {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Clinical measurement validation failed',
      fieldErrors: [{ field, message }],
    });
  }
}
