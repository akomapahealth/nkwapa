import {
  GhanaRegion,
  NationalIdType,
  PatientLocationStatus,
  ResidentialPositionSource,
  Sex,
} from '@prisma/client';

/** DTO for creating patient; primaryClinicId comes from route param. */
export interface CreatePatientDto {
  primaryClinicId: string; // set by controller from :clinicId
  firstName: string;
  middleName?: string | null;
  lastName: string;
  dob?: Date;
  sex?: Sex;
  phoneE164?: string;
  altPhoneE164?: string;
  altContactName?: string;
  email?: string;
  nationalIdType: NationalIdType;
  /** Plaintext, encrypted and hashed by the service. Absent for NONE, which stores the patient code. */
  nationalId?: string;
  createdByUserId?: string;
  isDemo?: boolean;
  // Residential location (see ResidentialLocationDto); resolved by service.
  residentialLocationStatus?: PatientLocationStatus;
  residentialRegion?: GhanaRegion;
  residentialDistrict?: string;
  residentialCommunity?: string;
  residentialAddressNote?: string;
  residentialDigitalAddress?: string | null;
  residentialLandmark?: string | null;
  residentialLatitude?: number | null;
  residentialLongitude?: number | null;
  residentialPositionSource?: ResidentialPositionSource | null;
  residentialPositionAccuracyM?: number | null;
  residentialPositionCapturedAt?: string | null;
}
