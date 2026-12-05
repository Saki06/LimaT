ALTER TABLE "StudentProfile" ADD COLUMN IF NOT EXISTS "referralCode" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "StudentProfile_referralCode_key"
  ON "StudentProfile"("referralCode");
