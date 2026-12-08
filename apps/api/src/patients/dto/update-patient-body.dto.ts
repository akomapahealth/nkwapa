import { Sex } from '@prisma/client';
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { IsAllowedEmailDomain } from '../../common/email-policy';
import { ToNormalizedEmail, ToOptionalName, ToSanitizedString } from '../../common/validation';
import { ResidentialLocationDto } from './residential-location.dto';

/** Body DTO for PATCH /clinics/:clinicId/patients/:patientId. National ID is immutable. */
export class UpdatePatientBodyDto extends ResidentialLocationDto {
  @IsOptional()
  @ToSanitizedString({ maxLength: 120 })
  @IsString()
  @MaxLength(120)
  firstName?: string;

  /** Any number of middle names, separated by spaces (#342). */
  @IsOptional()
  @ToOptionalName()
  @IsString()
  @MaxLength(120)
  middleName?: string | null;

  @IsOptional()
  @ToSanitizedString({ maxLength: 120 })
  @IsString()
  @MaxLength(120)
  lastName?: string;

  @IsOptional()
  @IsDateString()
  dob?: string;

  @IsOptional()
  @IsEnum(Sex)
  sex?: Sex;

  @IsOptional()
  @ToSanitizedString({ maxLength: 32 })
  @IsString()
  @MaxLength(32)
  phoneE164?: string;

  /** A relative or neighbour who can pass on a message. */
  @IsOptional()
  @ToSanitizedString({ maxLength: 32 })
  @IsString()
  @MaxLength(32)
  altPhoneE164?: string;

  @IsOptional()
  @ToSanitizedString({ maxLength: 120 })
  @IsString()
  @MaxLength(120)
  altContactName?: string;

  @IsOptional()
  @ToNormalizedEmail()
  @IsEmail()
  @IsAllowedEmailDomain()
  @MaxLength(320)
  email?: string;

  /** A training chart. Only a holder of PATIENT.DEMO.MANAGE may set it. */
  @IsOptional()
  @IsBoolean()
  isDemo?: boolean;
}
