-- Migration 000019: Persist teacher-configured weekly live class count on Package
-- Preserves all existing RLS policies, roles, grants, and composite tenant FKs.

ALTER TABLE "Package"
  ADD COLUMN IF NOT EXISTS "live_classes_per_week" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Package"
  DROP CONSTRAINT IF EXISTS "chk_package_live_classes_per_week_range";

ALTER TABLE "Package"
  ADD CONSTRAINT "chk_package_live_classes_per_week_range"
  CHECK ("live_classes_per_week" >= 0 AND "live_classes_per_week" <= 50);

-- Backfill existing packages from their actual active LiveClassSession count
UPDATE "Package" p
SET "live_classes_per_week" = LEAST(
  50,
  (
    SELECT COUNT(*)::int
    FROM "LiveClassSession" l
    WHERE l."package_id" = p."id"
      AND l."deleted_at" IS NULL
  )
)
WHERE p."live_classes_per_week" = 0;
