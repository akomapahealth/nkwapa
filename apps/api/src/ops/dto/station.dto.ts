import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsISO8601,
  IsBoolean,
  IsEnum,
  IsInt,
  Max,
  Min,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { DoctorRequestReason, DoctorRequestUrgency, StationKind } from '@prisma/client';
import { ToSanitizedString } from '../../common/validation';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class StationDayQueryDto {
  @IsOptional()
  @Matches(ISO_DATE_RE, { message: 'date must be YYYY-MM-DD' })
  date?: string;
}

/** Why a stop ended without the station's work. Required wherever a person cuts the line short. */
export class StationReasonDto {
  @ToSanitizedString({ maxLength: 500 })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

export class StationSkipDto {
  @IsUUID()
  stationId!: string;

  @ToSanitizedString({ maxLength: 500 })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

/**
 * Who is really working on the account (#227). A blank name with `isAccountHolder: false` is
 * refused by the service as SCREENER_NAME_REQUIRED, so clients get one code for it.
 */
export class ScreenerDto {
  @IsBoolean()
  isAccountHolder!: boolean;

  @IsOptional()
  @ToSanitizedString({ maxLength: 120 })
  @IsString()
  @MaxLength(120)
  name?: string;

  /** Picked from the volunteer directory (#226). The server takes the name from the contact. */
  @IsOptional()
  @IsUUID()
  volunteerContactId?: string;
}

export class CorrectPerformerDto extends ScreenerDto {
  @ToSanitizedString({ maxLength: 500 })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

export class CompleteStationVisitDto {
  /** What the next station should know. */
  @IsOptional()
  @ToSanitizedString({ maxLength: 2000, preserveNewlines: true })
  @IsString()
  @MaxLength(2000)
  handoffNote?: string;

  /** Send the patient somewhere other than the next station in order. */
  @IsOptional()
  @IsUUID()
  nextStationId?: string;

  /** Stations passed over on the way, each with its reason (e.g. "out of glucose strips"). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => StationSkipDto)
  skips?: StationSkipDto[];

  /**
   * This station is ending with nothing recorded (#424): its stop is kept as skipped, with this
   * reason, instead of done. Not for the review station, which completes the session.
   */
  @IsOptional()
  @ToSanitizedString({ maxLength: 500 })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  skipReason?: string;

  /** Complete review although a refer-today flag has no referral recorded (#415). */
  @IsOptional()
  @IsBoolean()
  acknowledgeNoReferral?: boolean;

  /** Who did this stop. Omitted by older clients: the shift's screener is used. */
  @IsOptional()
  @ValidateNested()
  @Type(() => ScreenerDto)
  screener?: ScreenerDto;
}

export class AssignStationVisitDto {
  /** The volunteer or doctor on shift who takes the patient. */
  @IsUUID()
  assigneeUserId!: string;

  /** Give the patient to a volunteer who is still with someone else (station focus). Audited. */
  @IsOptional()
  @IsBoolean()
  override?: boolean;
}

export class SetShiftStationDto {
  /** Null clears it. */
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  stationId!: string | null;
}

export class MoveCheckInDto extends StationReasonDto {
  @IsUUID()
  stationId!: string;
}

/** How many patients a station can see at once (#32). */
export const STATION_CAPACITY_MIN = 1;
export const STATION_CAPACITY_MAX = 50;

export class CreateStationDto {
  @IsEnum(StationKind)
  kind!: StationKind;

  @ToSanitizedString({ maxLength: 120 })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  /** Defaults to 1. */
  @IsOptional()
  @IsInt()
  @Min(STATION_CAPACITY_MIN)
  @Max(STATION_CAPACITY_MAX)
  capacity?: number;
}

export class UpdateStationDto {
  @IsOptional()
  @ToSanitizedString({ maxLength: 120 })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsInt()
  @Min(STATION_CAPACITY_MIN)
  @Max(STATION_CAPACITY_MAX)
  capacity?: number;
}

export class ReorderStationsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  stationIds!: string[];
}

/** A hand-off queued offline (#423). The visit is the mutation's `entityId`. */
export class StationVisitCompleteReplayPayload extends CompleteStationVisitDto {
  @Equals(1)
  schemaVersion!: 1;

  /** When the volunteer handed on, on the device. */
  @IsISO8601({ strict: true })
  occurredAt!: string;
}

/** "Ask a doctor" from a station (#418). The reason is a list, so no free text reaches a push. */
export class CreateDoctorRequestDto {
  @IsEnum(DoctorRequestUrgency)
  urgency!: DoctorRequestUrgency;

  @IsOptional()
  @IsEnum(DoctorRequestReason)
  reason?: DoctorRequestReason;
}
