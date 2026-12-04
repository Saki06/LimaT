ALTER TABLE "SportsFixture" ADD COLUMN "homeTeamId" TEXT;
ALTER TABLE "SportsFixture" ADD COLUMN "awayTeamId" TEXT;

CREATE INDEX "SportsFixture_homeTeamId_idx" ON "SportsFixture"("homeTeamId");
CREATE INDEX "SportsFixture_awayTeamId_idx" ON "SportsFixture"("awayTeamId");

ALTER TABLE "SportsFixture" ADD CONSTRAINT "SportsFixture_homeTeamId_fkey"
  FOREIGN KEY ("homeTeamId") REFERENCES "SportsTeam"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SportsFixture" ADD CONSTRAINT "SportsFixture_awayTeamId_fkey"
  FOREIGN KEY ("awayTeamId") REFERENCES "SportsTeam"("id") ON DELETE SET NULL ON UPDATE CASCADE;
