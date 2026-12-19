import { FileAssetCategory, FileAssetEntityType, FileAssetStatus, Role } from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import { isDraftOrUnpublishedResource, shouldExcludeDraftResources } from "../resources/resources.visibility";

const FILE_ASSET_PUBLIC_SELECT = {
  id: true,
  tenantId: true,
  category: true,
  entityType: true,
  entityId: true,
  originalFileName: true,
  mimeType: true,
  sizeBytes: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class FilesRepository {
  async createPendingAsset(
    tx: PrismaTransactionClient,
    params: {
      tenantId: string;
      uploaderId: string;
      category: FileAssetCategory;
      entityType: FileAssetEntityType;
      entityId: string;
      storageKey: string;
      originalFileName: string;
      mimeType: string;
      sizeBytes: bigint;
    }
  ) {
    return tx.fileAsset.create({
      data: {
        ...params,
        status: FileAssetStatus.PENDING,
      },
      select: FILE_ASSET_PUBLIC_SELECT,
    });
  }

  async findOwnedByUploader(tx: PrismaTransactionClient, fileId: string, uploaderId: string) {
    return tx.fileAsset.findFirst({
      where: {
        id: fileId,
        uploaderId,
        deletedAt: null,
      },
      select: {
        id: true,
        tenantId: true,
        uploaderId: true,
        category: true,
        entityType: true,
        entityId: true,
        storageKey: true,
        originalFileName: true,
        mimeType: true,
        sizeBytes: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async findAccessibleByActor(
    tx: PrismaTransactionClient,
    fileId: string,
    actor: { userId: string; role: Role; verifiedTenantId: string }
  ) {
    // PAR-FILE-01: Rely on PostgreSQL FORCE RLS (`rls_file_asset_select`) for STUDENT/PARENT
    // downloads so entitled Lesson PDFs, Assignment attachments, and LibraryResources are accessible
    // without relaxing tenant isolation.
    // Phase 1 least-privilege scope for ADMIN / SUPER_ADMIN: strictly allow ONLY their own uploads
    // (e.g. own AVATAR) or explicitly authorized payment verification slips — never arbitrary private files.
    const scopeWhere =
      actor.role === Role.TEACHER
        ? { id: fileId, tenantId: actor.verifiedTenantId, deletedAt: null }
        : actor.role === Role.ADMIN || actor.role === Role.SUPER_ADMIN
          ? {
              id: fileId,
              deletedAt: null,
              OR: [
                { uploaderId: actor.userId },
                {
                  category: {
                    in: [
                      FileAssetCategory.SAAS_PAYMENT_EVIDENCE,
                      FileAssetCategory.SPORTS_PAYMENT_EVIDENCE,
                      FileAssetCategory.PACKAGE_PAYMENT_EVIDENCE,
                    ],
                  },
                },
              ],
            }
          : { id: fileId, deletedAt: null };

    return tx.fileAsset.findFirst({
      where: scopeWhere,
      select: {
        id: true,
        tenantId: true,
        uploaderId: true,
        storageKey: true,
        originalFileName: true,
        mimeType: true,
        status: true,
      },
    });
  }

  /**
   * Checks whether `fileId` is attached to a draft or unpublished LibraryResource.
   * Used to fail-closed and block STUDENT/PARENT downloads even if `rls_file_asset_select` matched.
   */
  async isDraftLibraryResourceFile(tx: PrismaTransactionClient, fileId: string): Promise<boolean> {
    const resource = await tx.libraryResource.findFirst({
      where: { fileAssetId: fileId, deletedAt: null },
      select: { metadataJson: true },
    });
    if (!resource) return false;
    return isDraftOrUnpublishedResource(resource.metadataJson);
  }

  /**
   * BUG-STUDENT-E2E-001: Checks strictly inside the caller's PG17 FORCE RLS verified transaction
   * (`newtoz_user_role`) whether the Student/Parent has verified entitlement to a LibraryResource,
   * Lesson, or Assignment referencing `fileId`. Returns the owning tenantId only when RLS proves access
   * AND (for LibraryResource) the resource is not draft/unpublished.
   */
  async findEntitledContentAssetTenant(
    tx: PrismaTransactionClient,
    fileId: string,
    actorRole: Role = Role.STUDENT
  ): Promise<string | null> {
    const resource = await tx.libraryResource.findFirst({
      where: { fileAssetId: fileId, deletedAt: null },
      select: { tenantId: true, metadataJson: true },
    });
    if (resource) {
      if (shouldExcludeDraftResources(actorRole) && isDraftOrUnpublishedResource(resource.metadataJson)) {
        return null;
      }
      return resource.tenantId;
    }

    const lesson = await tx.lesson.findFirst({
      where: { fileAssetId: fileId, deletedAt: null },
      select: { tenantId: true },
    });
    if (lesson) return lesson.tenantId;

    const assignment = await tx.assignment.findFirst({
      where: { attachmentFileAssetId: fileId, deletedAt: null },
      select: { tenantId: true },
    });
    if (assignment) return assignment.tenantId;

    return null;
  }

  async activatePendingAssetConditionally(
    tx: PrismaTransactionClient,
    params: { fileId: string; uploaderId: string; tenantId: string }
  ): Promise<number> {
    // C.1: Conditional PENDING -> AVAILABLE transition prevents concurrent confirm/cleanup overwrites
    const res = await tx.fileAsset.updateMany({
      where: {
        id: params.fileId,
        uploaderId: params.uploaderId,
        tenantId: params.tenantId,
        status: FileAssetStatus.PENDING,
        deletedAt: null,
      },
      data: {
        status: FileAssetStatus.AVAILABLE,
      },
    });
    return res.count;
  }

  // ---- Target resource lookups (all run inside verified actor tx with PostgreSQL FORCE RLS) ----

  async findAuthorizedPackageSubscriptionTarget(tx: PrismaTransactionClient, entityId: string) {
    // Case A: Existing PackageSubscription visible to verified student/parent via RLS
    const sub = await tx.packageSubscription.findFirst({
      where: { id: entityId },
      select: { id: true, tenantId: true, studentId: true, status: true },
    });
    if (sub) {
      return { kind: "SUBSCRIPTION" as const, tenantId: sub.tenantId };
    }

    // Case B: Published non-deleted Package under an ACTIVE non-deleted Tenant (pre-submission slip upload)
    const pkg = await tx.package.findFirst({
      where: {
        id: entityId,
        isPublished: true,
        deletedAt: null,
        tenant: { status: "ACTIVE", deletedAt: null },
      },
      select: { id: true, tenantId: true },
    });
    if (pkg) {
      return { kind: "PACKAGE" as const, tenantId: pkg.tenantId };
    }

    return null;
  }

  async hasActiveLinkedChildForParent(tx: PrismaTransactionClient): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ cnt: number }>>`
      SELECT pg_catalog.cardinality(security_internal.app_target_student_ids())::int AS cnt
    `;
    return (rows[0]?.cnt ?? 0) > 0;
  }

  async findAuthorizedAssignmentSubmissionTarget(tx: PrismaTransactionClient, entityId: string) {
    // Case A: Existing AssignmentSubmission owned by the verified student (enforced by RLS)
    const submission = await tx.assignmentSubmission.findFirst({
      where: { id: entityId },
      select: { id: true, tenantId: true, assignmentId: true },
    });
    if (submission) {
      return { kind: "SUBMISSION" as const, tenantId: submission.tenantId };
    }

    // Case B: Published non-deleted Assignment to which the student has active course entitlement
    // (rls_assignment_select enforces status='PUBLISHED', deleted_at IS NULL, and app_has_course_entitlement(course_id))
    const assignment = await tx.assignment.findFirst({
      where: {
        id: entityId,
        status: "PUBLISHED",
        deletedAt: null,
      },
      select: { id: true, tenantId: true },
    });
    if (assignment) {
      return { kind: "ASSIGNMENT" as const, tenantId: assignment.tenantId };
    }

    return null;
  }

  async findOwnedAssignment(tx: PrismaTransactionClient, assignmentId: string, tenantId: string) {
    return tx.assignment.findFirst({
      where: { id: assignmentId, tenantId, deletedAt: null },
      select: { id: true, tenantId: true },
    });
  }

  async findOwnedLesson(tx: PrismaTransactionClient, lessonId: string, tenantId: string) {
    return tx.lesson.findFirst({
      where: { id: lessonId, tenantId, deletedAt: null },
      select: { id: true, tenantId: true },
    });
  }

  async findOwnedLibraryResource(tx: PrismaTransactionClient, resourceId: string, tenantId: string) {
    return tx.libraryResource.findFirst({
      where: { id: resourceId, tenantId, deletedAt: null },
      select: { id: true, tenantId: true },
    });
  }

  async findOwnedTenantSubscription(tx: PrismaTransactionClient, subId: string, tenantId: string) {
    return tx.tenantSubscription.findFirst({
      where: { id: subId, tenantId },
      select: { id: true, tenantId: true },
    });
  }

  async findAuthorizedSportsPayment(tx: PrismaTransactionClient, paymentId: string) {
    return tx.sportsRegistrationPayment.findFirst({
      where: { id: paymentId },
      select: { id: true, tenantId: true },
    });
  }
}
