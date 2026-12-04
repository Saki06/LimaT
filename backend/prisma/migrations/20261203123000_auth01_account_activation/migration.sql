-- AUTH-01: Add account activation state and purpose-scoped, tenant-bound one-time tokens.
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "tokenVersion" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "EmailVerificationToken"
  ADD COLUMN IF NOT EXISTS "purpose" TEXT NOT NULL DEFAULT 'EMAIL_VERIFICATION',
  ADD COLUMN IF NOT EXISTS "tenantId" TEXT,
  ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "EmailVerificationToken_userId_purpose_createdAt_idx"
  ON "EmailVerificationToken"("userId", "purpose", "createdAt");
DROP INDEX IF EXISTS "EmailVerificationToken_userId_idx";

-- Provisioned student/staff/admin accounts cannot continue using credentials that may
-- have been issued by the historical shared-password workflow. They must complete the
-- authenticated email activation/password-setup flow. Parents were self-provisioned and
-- are not included in the known fixed-password workflow.
UPDATE "User"
SET "mustChangePassword" = true,
    "tokenVersion" = "tokenVersion" + 1
WHERE "role" IN ('STUDENT', 'TEACHER', 'ADMIN', 'SUPER_ADMIN');
