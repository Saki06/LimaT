-- Additive lifecycle state for preserving historical timetable entries.
ALTER TABLE "TimetableEntry"
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX "TimetableEntry_tenantId_isActive_academicYearId_idx"
  ON "TimetableEntry"("tenantId", "isActive", "academicYearId");
