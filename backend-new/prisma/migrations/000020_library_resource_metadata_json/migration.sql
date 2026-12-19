-- Migration 000020: Add nullable metadata_json JSONB column to LibraryResource (CRIT-17)
-- Preserves all existing columns, constraints, indexes, RLS policies, roles, and grants.

ALTER TABLE "LibraryResource"
  ADD COLUMN "metadata_json" JSONB;
