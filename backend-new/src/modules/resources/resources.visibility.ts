import { Role } from "../../../generated/prisma-client";

const HIDDEN_RESOURCE_STATUSES = new Set(["draft", "unpublished"]);

/**
 * Returns true if a LibraryResource's metadataJson marks it as draft or unpublished.
 * Legacy records with metadataJson === null/undefined or omitted status are treated as published.
 */
export function isDraftOrUnpublishedResource(metadataJson: unknown): boolean {
  if (!metadataJson || typeof metadataJson !== "object" || Array.isArray(metadataJson)) {
    return false;
  }
  const rawStatus = (metadataJson as Record<string, unknown>).status;
  if (typeof rawStatus !== "string") return false;
  return HIDDEN_RESOURCE_STATUSES.has(rawStatus.trim().toLowerCase());
}

/**
 * Fail-closed role check: STUDENT, PARENT, and any unrecognized role must never see draft/unpublished resources.
 * Only TEACHER (within own tenant via RLS/ownership), ADMIN, and SUPER_ADMIN may access drafts.
 */
export function shouldExcludeDraftResources(role?: Role | string | null): boolean {
  if (role === Role.TEACHER || role === Role.ADMIN || role === Role.SUPER_ADMIN) {
    return false;
  }
  return true;
}

/**
 * Safely extracts persisted past-paper / library metadata fields from metadataJson
 * for student-facing DTOs while remaining backward-compatible with null metadataJson.
 */
export function extractResourceMetadataFields(metadataJson: unknown): {
  subject: string | null;
  topic: string | null;
  allowDownload: boolean | null;
  coverImage: string | null;
  year: number | null;
  medium: string | null;
  examType: string | null;
  paperPart: string | null;
  markingSchemeNotes: string | null;
  timeAllowedMinutes: number | null;
} {
  const m =
    metadataJson && typeof metadataJson === "object" && !Array.isArray(metadataJson)
      ? (metadataJson as Record<string, unknown>)
      : {};
  return {
    subject: typeof m.subject === "string" ? m.subject : null,
    topic: typeof m.topic === "string" ? m.topic : null,
    allowDownload: typeof m.allowDownload === "boolean" ? m.allowDownload : null,
    coverImage: typeof m.coverImage === "string" ? m.coverImage : null,
    year: typeof m.year === "number" && Number.isInteger(m.year) ? m.year : null,
    medium: typeof m.medium === "string" ? m.medium : null,
    examType: typeof m.examType === "string" ? m.examType : null,
    paperPart: typeof m.paperPart === "string" ? m.paperPart : null,
    markingSchemeNotes: typeof m.markingSchemeNotes === "string" ? m.markingSchemeNotes : null,
    timeAllowedMinutes:
      typeof m.timeAllowedMinutes === "number" && Number.isInteger(m.timeAllowedMinutes)
        ? m.timeAllowedMinutes
        : null,
  };
}
