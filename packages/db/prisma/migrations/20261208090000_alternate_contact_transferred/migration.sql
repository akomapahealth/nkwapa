-- A second way to reach the patient, and transferred care as a reason follow-up stops.
ALTER TABLE "Patient" ADD COLUMN "altPhoneE164" VARCHAR(32),
ADD COLUMN "altContactName" VARCHAR(120);

ALTER TYPE "FollowUpCancelReason" ADD VALUE 'TRANSFERRED';
