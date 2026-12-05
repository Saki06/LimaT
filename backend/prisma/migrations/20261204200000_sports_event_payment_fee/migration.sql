ALTER TABLE "SportsRegistration" ADD COLUMN "eventFee" INTEGER NOT NULL DEFAULT 0;

UPDATE "SportsRegistration" AS registration
SET "eventFee" = event."fee"
FROM "SportsEvent" AS event
WHERE registration."eventId" = event."id";
