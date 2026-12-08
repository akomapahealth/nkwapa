-- Research metrics, clinical core (2026-12-07). Re-runnable: IF NOT EXISTS and a guarded type.

DO $$
BEGIN
  CREATE TYPE "LastCheckedRecall" AS ENUM ('NEVER', 'WITHIN_12_MONTHS', 'OVER_12_MONTHS', 'UNKNOWN');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "Vitals" ADD COLUMN IF NOT EXISTS "waistCm" DOUBLE PRECISION;
ALTER TABLE "Vitals" ADD COLUMN IF NOT EXISTS "bpLastChecked" "LastCheckedRecall";
ALTER TABLE "DiabetesScreening" ADD COLUMN IF NOT EXISTS "hoursSinceMeal" INTEGER;
ALTER TABLE "DiabetesScreening" ADD COLUMN IF NOT EXISTS "glucoseLastChecked" "LastCheckedRecall";
