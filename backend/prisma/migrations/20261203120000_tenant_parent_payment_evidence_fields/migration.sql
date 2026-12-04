ALTER TABLE "PackageSubscription"
  ADD COLUMN "bankName" TEXT,
  ADD COLUMN "bankBranch" TEXT,
  ADD COLUMN "depositedAt" TIMESTAMP(3);
