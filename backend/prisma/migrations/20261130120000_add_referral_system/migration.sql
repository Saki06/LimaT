-- Referral System Migration
-- Safe, additive migration. Does not delete existing data.

DO $$ BEGIN
  CREATE TYPE "ReferralStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ReferralOfferStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'EXPIRED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ReferralAssignmentStatus" AS ENUM ('ASSIGNED', 'REDEEMED', 'EXPIRED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Referral settings per tenant
CREATE TABLE IF NOT EXISTS "ReferralSettings" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "referralProgramEnabled" BOOLEAN NOT NULL DEFAULT true,
  "rewardThreshold" INTEGER NOT NULL DEFAULT 10,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReferralSettings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReferralSettings_tenantId_key" UNIQUE ("tenantId"),
  CONSTRAINT "ReferralSettings_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

-- Student referrals
CREATE TABLE IF NOT EXISTS "StudentReferral" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "referrerStudentId" TEXT NOT NULL,
  "referredStudentId" TEXT NOT NULL,
  "referralCode" TEXT NOT NULL,
  "status" "ReferralStatus" NOT NULL DEFAULT 'PENDING',
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StudentReferral_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StudentReferral_referredStudentId_key" UNIQUE ("referredStudentId"),
  CONSTRAINT "StudentReferral_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StudentReferral_referrerStudentId_fkey"
    FOREIGN KEY ("referrerStudentId") REFERENCES "StudentProfile"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StudentReferral_referredStudentId_fkey"
    FOREIGN KEY ("referredStudentId") REFERENCES "StudentProfile"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "StudentReferral_tenantId_status_idx"
  ON "StudentReferral"("tenantId", "status");

CREATE INDEX IF NOT EXISTS "StudentReferral_referrerStudentId_status_idx"
  ON "StudentReferral"("referrerStudentId", "status");

CREATE INDEX IF NOT EXISTS "StudentReferral_tenantId_createdAt_idx"
  ON "StudentReferral"("tenantId", "createdAt");

-- Referral offers
CREATE TABLE IF NOT EXISTS "ReferralOffer" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "rewardType" TEXT NOT NULL,
  "rewardValue" TEXT,
  "status" "ReferralOfferStatus" NOT NULL DEFAULT 'ACTIVE',
  "startsAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReferralOffer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReferralOffer_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "ReferralOffer_tenantId_status_idx"
  ON "ReferralOffer"("tenantId", "status");

CREATE INDEX IF NOT EXISTS "ReferralOffer_tenantId_createdAt_idx"
  ON "ReferralOffer"("tenantId", "createdAt");

-- Referral reward assignments
CREATE TABLE IF NOT EXISTS "ReferralOfferAssignment" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "studentProfileId" TEXT NOT NULL,
  "offerId" TEXT NOT NULL,
  "assignedByUserId" TEXT,
  "status" "ReferralAssignmentStatus" NOT NULL DEFAULT 'ASSIGNED',
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "redeemedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReferralOfferAssignment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReferralOfferAssignment_studentProfileId_offerId_key"
    UNIQUE ("studentProfileId", "offerId"),
  CONSTRAINT "ReferralOfferAssignment_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReferralOfferAssignment_studentProfileId_fkey"
    FOREIGN KEY ("studentProfileId") REFERENCES "StudentProfile"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReferralOfferAssignment_offerId_fkey"
    FOREIGN KEY ("offerId") REFERENCES "ReferralOffer"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "ReferralOfferAssignment_tenantId_status_idx"
  ON "ReferralOfferAssignment"("tenantId", "status");

CREATE INDEX IF NOT EXISTS "ReferralOfferAssignment_studentProfileId_status_idx"
  ON "ReferralOfferAssignment"("studentProfileId", "status");

CREATE INDEX IF NOT EXISTS "ReferralOfferAssignment_offerId_idx"
  ON "ReferralOfferAssignment"("offerId");
