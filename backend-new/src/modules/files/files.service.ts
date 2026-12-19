import crypto from "node:crypto";
import path from "node:path";
import { FileAssetCategory, FileAssetEntityType, FileAssetStatus, PrismaClient, Role } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { PrismaTransactionClient } from "../../database/prisma";
import { FilesRepository } from "./files.repository";
import { shouldExcludeDraftResources } from "../resources/resources.visibility";
import { PresignUploadInput } from "./files.schemas";
import { PrivateStorageAdapter } from "./storage.adapter";

export interface FileActorContext {
  userId: string;
  role: Role;
  verifiedTenantId: string;
}

const MIME_TO_ALLOWED_EXTENSIONS: Record<string, readonly string[]> = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "video/mp4": [".mp4"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": [".pptx"],
};

function validateAndResolveExtension(originalFileName: string, mimeType: string): string {
  const allowedExts = MIME_TO_ALLOWED_EXTENSIONS[mimeType.toLowerCase()];
  if (!allowedExts || allowedExts.length === 0) {
    throw AppError.badRequest("Unsupported MIME type", "UNSUPPORTED_MIME_TYPE");
  }
  const rawExt = path.extname(originalFileName).toLowerCase().trim();
  if (!rawExt || !allowedExts.includes(rawExt)) {
    throw AppError.badRequest(
      `File extension '${rawExt || "<none>"}' does not match declared MIME type '${mimeType}'`,
      "INVALID_FILE_EXTENSION"
    );
  }
  return rawExt;
}

function serializeFileAsset<T extends { sizeBytes: bigint }>(asset: T) {
  return {
    ...asset,
    sizeBytes: Number(asset.sizeBytes),
  };
}

export class FilesService {
  constructor(
    private readonly repo: FilesRepository,
    private readonly storage: PrivateStorageAdapter,
    private readonly adminPrisma?: PrismaClient
  ) {}

  /**
   * Resolves and validates the authoritative tenantId for a FileAsset strictly from the
   * target database resource (under PostgreSQL FORCE RLS) and the verified actor context.
   * NEVER accepts or trusts a client-supplied tenantId.
   */
  private async resolveAuthorizedTargetTenant(
    tx: PrismaTransactionClient,
    actor: FileActorContext,
    target: { category: FileAssetCategory; entityType: FileAssetEntityType; entityId: string }
  ): Promise<string> {
    switch (target.category) {
      case FileAssetCategory.PROFILE_AVATAR: {
        if (target.entityId !== actor.userId) {
          throw AppError.forbidden("You may only upload a profile avatar for your own account", "FILE_TARGET_UNAUTHORIZED");
        }
        return actor.verifiedTenantId;
      }

      case FileAssetCategory.PACKAGE_PAYMENT_EVIDENCE: {
        if (actor.role !== Role.STUDENT && actor.role !== Role.PARENT) {
          throw AppError.forbidden("Only students and parents may upload package payment evidence", "FILE_TARGET_UNAUTHORIZED");
        }
        if (actor.role === Role.PARENT) {
          const hasChild = await this.repo.hasActiveLinkedChildForParent(tx);
          if (!hasChild) {
            throw AppError.forbidden(
              "Parent must have at least one active linked student to submit package payment evidence",
              "FILE_TARGET_UNAUTHORIZED"
            );
          }
        }
        const resolved = await this.repo.findAuthorizedPackageSubscriptionTarget(tx, target.entityId);
        if (!resolved) {
          throw AppError.forbidden(
            "Target package or subscription was not found or is not authorized",
            "FILE_TARGET_UNAUTHORIZED"
          );
        }
        return resolved.tenantId;
      }

      case FileAssetCategory.ASSIGNMENT_SUBMISSION: {
        if (actor.role !== Role.STUDENT) {
          throw AppError.forbidden("Only students may upload assignment submissions", "FILE_TARGET_UNAUTHORIZED");
        }
        const resolved = await this.repo.findAuthorizedAssignmentSubmissionTarget(tx, target.entityId);
        if (!resolved) {
          throw AppError.forbidden(
            "Target assignment or submission was not found or you are not entitled to this course",
            "FILE_TARGET_UNAUTHORIZED"
          );
        }
        return resolved.tenantId;
      }

      case FileAssetCategory.ASSIGNMENT_ATTACHMENT: {
        if (actor.role !== Role.TEACHER) {
          throw AppError.forbidden("Only teachers may upload assignment attachments", "FILE_TARGET_UNAUTHORIZED");
        }
        const assignment = await this.repo.findOwnedAssignment(tx, target.entityId, actor.verifiedTenantId);
        if (!assignment) {
          throw AppError.forbidden("Target assignment was not found in your workspace", "FILE_TARGET_UNAUTHORIZED");
        }
        return assignment.tenantId;
      }

      case FileAssetCategory.LESSON_MATERIAL: {
        if (actor.role !== Role.TEACHER) {
          throw AppError.forbidden("Only teachers may upload lesson materials", "FILE_TARGET_UNAUTHORIZED");
        }
        const lesson = await this.repo.findOwnedLesson(tx, target.entityId, actor.verifiedTenantId);
        if (!lesson) {
          throw AppError.forbidden("Target lesson was not found in your workspace", "FILE_TARGET_UNAUTHORIZED");
        }
        return lesson.tenantId;
      }

      case FileAssetCategory.LIBRARY_RESOURCE: {
        if (actor.role !== Role.TEACHER) {
          throw AppError.forbidden("Only teachers may upload library resources", "FILE_TARGET_UNAUTHORIZED");
        }
        const resource = await this.repo.findOwnedLibraryResource(tx, target.entityId, actor.verifiedTenantId);
        if (!resource) {
          throw AppError.forbidden("Target library resource was not found in your workspace", "FILE_TARGET_UNAUTHORIZED");
        }
        return resource.tenantId;
      }

      case FileAssetCategory.SAAS_PAYMENT_EVIDENCE: {
        if (actor.role !== Role.TEACHER) {
          throw AppError.forbidden("Only teachers may upload SaaS payment evidence", "FILE_TARGET_UNAUTHORIZED");
        }
        const sub = await this.repo.findOwnedTenantSubscription(tx, target.entityId, actor.verifiedTenantId);
        if (!sub) {
          throw AppError.forbidden("Target tenant subscription was not found in your workspace", "FILE_TARGET_UNAUTHORIZED");
        }
        return sub.tenantId;
      }

      case FileAssetCategory.SPORTS_PAYMENT_EVIDENCE: {
        if (actor.role !== Role.STUDENT && actor.role !== Role.PARENT) {
          throw AppError.forbidden("Only students and parents may upload sports payment evidence", "FILE_TARGET_UNAUTHORIZED");
        }
        const payment = await this.repo.findAuthorizedSportsPayment(tx, target.entityId);
        if (!payment) {
          throw AppError.forbidden("Target sports payment was not found or is not authorized", "FILE_TARGET_UNAUTHORIZED");
        }
        return payment.tenantId;
      }

      default:
        throw AppError.badRequest("Unsupported file category", "UNSUPPORTED_FILE_CATEGORY");
    }
  }

  async requestPresignedUpload(
    tx: PrismaTransactionClient,
    actor: FileActorContext,
    input: PresignUploadInput
  ) {
    const targetTenantId = await this.resolveAuthorizedTargetTenant(tx, actor, {
      category: input.category,
      entityType: input.entityType,
      entityId: input.entityId,
    });

    // B1-M03: Validate extension strictly against declared MIME type and generate storageKey server-side
    const ext = validateAndResolveExtension(input.originalFileName, input.mimeType);
    const storageKey = `tenants/${targetTenantId}/${input.category.toLowerCase()}/${crypto.randomUUID()}${ext}`;

    const asset = await this.repo.createPendingAsset(tx, {
      tenantId: targetTenantId,
      uploaderId: actor.userId,
      category: input.category,
      entityType: input.entityType,
      entityId: input.entityId,
      storageKey,
      originalFileName: input.originalFileName,
      mimeType: input.mimeType,
      sizeBytes: BigInt(input.sizeBytes),
    });

    const presigned = await this.storage.createPresignedUploadUrl({
      storageKey,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
    });

    return {
      fileAsset: serializeFileAsset(asset),
      uploadUrl: presigned.uploadUrl,
      method: presigned.method,
      expiresInSeconds: presigned.expiresInSeconds,
    };
  }

  /**
   * C.1 Phase 1 (Short TX 1): Authorize uploader & target tenant and inspect current asset state.
   */
  async prepareConfirmUpload(tx: PrismaTransactionClient, actor: FileActorContext, fileId: string) {
    const asset = await this.repo.findOwnedByUploader(tx, fileId, actor.userId);
    if (!asset) {
      throw AppError.notFound("File asset not found", "FILE_NOT_FOUND");
    }

    const resolvedTenantId = await this.resolveAuthorizedTargetTenant(tx, actor, {
      category: asset.category,
      entityType: asset.entityType,
      entityId: asset.entityId,
    });
    if (resolvedTenantId !== asset.tenantId) {
      throw AppError.forbidden("File asset tenant ownership mismatch", "FILE_TENANT_MISMATCH");
    }

    if (asset.status === FileAssetStatus.AVAILABLE) {
      return {
        alreadyConfirmed: true as const,
        fileAsset: serializeFileAsset({
          id: asset.id,
          tenantId: asset.tenantId,
          category: asset.category,
          entityType: asset.entityType,
          entityId: asset.entityId,
          originalFileName: asset.originalFileName,
          mimeType: asset.mimeType,
          sizeBytes: asset.sizeBytes,
          status: asset.status,
          createdAt: asset.createdAt,
          updatedAt: asset.updatedAt,
        }),
      };
    }

    if (asset.status !== FileAssetStatus.PENDING) {
      throw AppError.conflict(`Cannot confirm file in ${asset.status} state`, "INVALID_FILE_STATE");
    }

    return {
      alreadyConfirmed: false as const,
      pendingAsset: {
        id: asset.id,
        tenantId: asset.tenantId,
        storageKey: asset.storageKey,
        sizeBytes: asset.sizeBytes,
        mimeType: asset.mimeType,
      },
    };
  }

  /**
   * C.1 Phase 2 (OUTSIDE any DB transaction): Verify S3 object with explicit 5s AbortSignal timeout.
   */
  async verifyStorageObjectForConfirm(pendingAsset: {
    storageKey: string;
    sizeBytes: bigint;
    mimeType: string;
  }): Promise<void> {
    let head: Awaited<ReturnType<PrivateStorageAdapter["headObject"]>>;
    try {
      head = await this.storage.headObject({
        storageKey: pendingAsset.storageKey,
        signal: AbortSignal.timeout(5_000),
      });
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      const name = (err as Error)?.name;
      if (name === "AbortError" || name === "TimeoutError") {
        throw AppError.serviceUnavailable("Storage object verification timed out", "STORAGE_TIMEOUT");
      }
      throw AppError.serviceUnavailable("Storage service unavailable during verification", "STORAGE_UNAVAILABLE");
    }

    if (!head.exists) {
      throw AppError.badRequest("Uploaded storage object was not found", "FILE_OBJECT_NOT_FOUND");
    }
    if (head.sizeBytes === undefined || BigInt(head.sizeBytes) !== pendingAsset.sizeBytes) {
      throw AppError.badRequest(
        "Uploaded storage object size is missing or does not match declared metadata",
        "FILE_METADATA_MISMATCH"
      );
    }
    if (!head.mimeType || head.mimeType.toLowerCase() !== pendingAsset.mimeType.toLowerCase()) {
      throw AppError.badRequest(
        "Uploaded storage object MIME type is missing or does not match declared metadata",
        "FILE_METADATA_MISMATCH"
      );
    }
  }

  /**
   * C.1 Phase 3 (Short TX 2): Conditionally transition PENDING -> AVAILABLE without racing cleanup or duplicate confirms.
   */
  async finalizeConfirmUpload(tx: PrismaTransactionClient, actor: FileActorContext, fileId: string, tenantId: string) {
    const updatedCount = await this.repo.activatePendingAssetConditionally(tx, {
      fileId,
      uploaderId: actor.userId,
      tenantId,
    });

    const current = await this.repo.findOwnedByUploader(tx, fileId, actor.userId);
    if (!current) {
      throw AppError.notFound("File asset not found", "FILE_NOT_FOUND");
    }

    // WCR-M01: Project strictly to public FileAsset fields (never expose internal storageKey or uploaderId)
    const publicAsset = serializeFileAsset({
      id: current.id,
      tenantId: current.tenantId,
      category: current.category,
      entityType: current.entityType,
      entityId: current.entityId,
      originalFileName: current.originalFileName,
      mimeType: current.mimeType,
      sizeBytes: current.sizeBytes,
      status: current.status,
      createdAt: current.createdAt,
      updatedAt: current.updatedAt,
    });

    if (updatedCount === 1) {
      return {
        fileAsset: publicAsset,
        alreadyConfirmed: false,
      };
    }

    // Concurrent request already activated it -> idempotent success
    if (current.status === FileAssetStatus.AVAILABLE) {
      return {
        fileAsset: publicAsset,
        alreadyConfirmed: true,
      };
    }

    throw AppError.conflict(`Cannot confirm file in ${current.status} state`, "INVALID_FILE_STATE");
  }

  /**
   * C.1 Orchestrator: Runs Tx1 -> external S3 headObject (NO DB TX) -> Tx2.
   */
  async confirmUploadWithRunner(
    runTx: <T>(fn: (tx: PrismaTransactionClient) => Promise<T>) => Promise<T>,
    actor: FileActorContext,
    fileId: string
  ) {
    const prep = await runTx((tx) => this.prepareConfirmUpload(tx, actor, fileId));
    if (prep.alreadyConfirmed) {
      return {
        fileAsset: prep.fileAsset,
        alreadyConfirmed: true,
      };
    }

    // External S3 network call strictly OUTSIDE any PostgreSQL transaction
    await this.verifyStorageObjectForConfirm(prep.pendingAsset);

    return runTx((tx) => this.finalizeConfirmUpload(tx, actor, fileId, prep.pendingAsset.tenantId));
  }

  async requestPresignedDownload(tx: PrismaTransactionClient, actor: FileActorContext, fileId: string) {
    let asset = await this.repo.findAccessibleByActor(tx, fileId, actor);
    if (asset && shouldExcludeDraftResources(actor.role)) {
      const attachedToDraft = await this.repo.isDraftLibraryResourceFile(tx, fileId);
      if (attachedToDraft) {
        throw AppError.notFound("File asset not found", "FILE_NOT_FOUND");
      }
    }
    if (!asset && (actor.role === Role.STUDENT || actor.role === Role.PARENT) && this.adminPrisma) {
      // BUG-STUDENT-E2E-001: Verify Student/Parent entitlement inside the caller's PG17 FORCE RLS tx first;
      // only after RLS proves access to the referencing LibraryResource/Lesson/Assignment (and non-draft status),
      // fetch FileAsset metadata.
      const entitledTenantId = await this.repo.findEntitledContentAssetTenant(tx, fileId, actor.role);
      if (entitledTenantId) {
        asset = await this.adminPrisma.fileAsset.findFirst({
          where: { id: fileId, tenantId: entitledTenantId, deletedAt: null },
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
    }
    if (!asset) {
      throw AppError.notFound("File asset not found", "FILE_NOT_FOUND");
    }
    // B1-M02: Strictly require AVAILABLE status (reject PENDING, FAILED, DELETE_PENDING, DELETED)
    if (asset.status !== FileAssetStatus.AVAILABLE) {
      throw AppError.notFound("File asset is not available for download", "FILE_UNAVAILABLE");
    }

    const presigned = await this.storage.createPresignedDownloadUrl({
      storageKey: asset.storageKey,
      originalFileName: asset.originalFileName,
      mimeType: asset.mimeType,
    });

    // Never expose raw permanent storageKey/S3 object URL — return short-lived presigned URL only
    // WCR-L04: Include owning asset.tenantId for accurate AuditLog tenant attribution
    return {
      fileId: asset.id,
      tenantId: asset.tenantId,
      originalFileName: asset.originalFileName,
      mimeType: asset.mimeType,
      downloadUrl: presigned.downloadUrl,
      expiresInSeconds: presigned.expiresInSeconds,
    };
  }
}
