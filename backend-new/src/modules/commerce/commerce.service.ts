import { AuditAction, PaymentTransactionStatus, Role, SubscriptionStatus } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { PrismaTransactionClient } from "../../database/prisma";
import { AuditLogWriter, NoopAuditLogWriter } from "../../infrastructure/audit/audit-log.service";
import { CommerceRepository } from "./commerce.repository";
import {
  ALLOWED_RAW_BANK_REF_RE,
  canonicalizeBankRefNo,
  CreatePackageInput,
  CreateSubscriptionInput,
  LinkPackageCourseInput,
  ListPackagesQuery,
  ListSubscriptionsQuery,
  ReviewSubscriptionInput,
  UpdatePackageInput,
} from "./commerce.schemas";

export class CommerceService {
  constructor(
    private readonly repo: CommerceRepository,
    private readonly auditLog: AuditLogWriter = new NoopAuditLogWriter()
  ) {}

  // ---- Public & Authenticated Package Catalog ----

  async listPackagesPublic(query: ListPackagesQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listPackagesPublic({
      skip: pg.skip,
      take: pg.take,
      subject: query.subject,
      gradeLevel: query.gradeLevel,
      teacherId: query.teacherId,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async listPackagesAuthenticated(tx: PrismaTransactionClient, query: ListPackagesQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listPackagesAuthenticated(tx, {
      skip: pg.skip,
      take: pg.take,
      subject: query.subject,
      gradeLevel: query.gradeLevel,
      teacherId: query.teacherId,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getPackageByIdPublic(id: string) {
    const pkg = await this.repo.findPackageByIdPublic(id);
    if (!pkg) {
      throw AppError.notFound("Package not found", "PACKAGE_NOT_FOUND");
    }
    return pkg;
  }

  async getPackageByIdAuthenticated(tx: PrismaTransactionClient, id: string) {
    const pkg = await this.repo.findPackageByIdAuthenticated(tx, id);
    if (!pkg) {
      throw AppError.notFound("Package not found", "PACKAGE_NOT_FOUND");
    }
    return pkg;
  }

  // ---- Teacher Package Management ----

  async createPackage(tx: PrismaTransactionClient, userId: string, tenantId: string, input: CreatePackageInput) {
    const teacherId = await this.repo.findTeacherProfileId(tx, userId, tenantId);
    if (!teacherId) {
      throw AppError.forbidden("Teacher profile required to create a package", "TEACHER_PROFILE_REQUIRED");
    }
    return this.repo.createPackage(tx, tenantId, teacherId, input);
  }

  async updatePackage(tx: PrismaTransactionClient, packageId: string, tenantId: string, input: UpdatePackageInput) {
    const owned = await this.repo.findOwnedPackage(tx, packageId, tenantId);
    if (!owned) {
      throw AppError.notFound("Package not found", "PACKAGE_NOT_FOUND");
    }
    return this.repo.updatePackage(tx, packageId, input);
  }

  async softDeletePackage(tx: PrismaTransactionClient, packageId: string, tenantId: string) {
    const owned = await this.repo.findOwnedPackage(tx, packageId, tenantId);
    if (!owned) {
      throw AppError.notFound("Package not found", "PACKAGE_NOT_FOUND");
    }
    return this.repo.softDeletePackage(tx, packageId);
  }

  async linkCourseToPackage(
    tx: PrismaTransactionClient,
    packageId: string,
    tenantId: string,
    input: LinkPackageCourseInput
  ) {
    const ownedPkg = await this.repo.findOwnedPackage(tx, packageId, tenantId);
    if (!ownedPkg) {
      throw AppError.notFound("Package not found", "PACKAGE_NOT_FOUND");
    }
    const ownedCourse = await this.repo.findOwnedCourse(tx, input.courseId, tenantId);
    if (!ownedCourse) {
      throw AppError.notFound("Course not found in your workspace", "COURSE_NOT_FOUND");
    }
    return this.repo.linkPackageCourse(tx, tenantId, packageId, input.courseId);
  }

  async unlinkCourseFromPackage(tx: PrismaTransactionClient, packageId: string, courseId: string, tenantId: string) {
    const ownedPkg = await this.repo.findOwnedPackage(tx, packageId, tenantId);
    if (!ownedPkg) {
      throw AppError.notFound("Package not found", "PACKAGE_NOT_FOUND");
    }
    const result = await this.repo.unlinkPackageCourse(tx, tenantId, packageId, courseId);
    if (result.count === 0) {
      throw AppError.notFound("Course link not found on this package", "PACKAGE_COURSE_NOT_FOUND");
    }
    return { packageId, courseId, removed: true };
  }

  // ---- Student / Parent Subscription Requests (Bank Deposit Only -> PENDING) ----

  async requestSubscription(
    tx: PrismaTransactionClient,
    actor: { userId: string; role: Role },
    input: CreateSubscriptionInput
  ) {
    const pkg = await this.repo.findPublishedPackageForSubscription(tx, input.packageId);
    if (!pkg) {
      throw AppError.notFound("Published package not found", "PACKAGE_NOT_FOUND");
    }

    if (input.paidAmountLkr < Number(pkg.priceLkr)) {
      throw AppError.badRequest("Paid amount cannot be less than the package price", "INSUFFICIENT_PAYMENT_AMOUNT");
    }

    // Resolve and strictly authorize target studentId
    let targetStudentId: string;
    if (actor.role === Role.STUDENT) {
      const ownStudentId = await this.repo.findStudentProfileId(tx, actor.userId);
      if (!ownStudentId) {
        throw AppError.forbidden("Student profile not found", "STUDENT_PROFILE_REQUIRED");
      }
      if (input.studentId && input.studentId !== ownStudentId) {
        throw AppError.forbidden("Students may only request subscriptions for themselves", "FORBIDDEN_STUDENT_SCOPE");
      }
      targetStudentId = ownStudentId;
    } else if (actor.role === Role.PARENT) {
      const linkedStudentIds = await this.repo.getTargetStudentIds(tx);
      if (linkedStudentIds.length === 0) {
        throw AppError.forbidden("Parent must have an active linked student", "NO_LINKED_STUDENTS");
      }
      if (input.studentId) {
        if (!linkedStudentIds.includes(input.studentId)) {
          throw AppError.forbidden("Target student is not an active linked child", "FORBIDDEN_STUDENT_SCOPE");
        }
        targetStudentId = input.studentId;
      } else if (linkedStudentIds.length === 1) {
        targetStudentId = linkedStudentIds[0]!;
      } else {
        throw AppError.badRequest("studentId is required when multiple children are linked", "STUDENT_ID_REQUIRED");
      }
    } else {
      throw AppError.forbidden("Only students and parents may request package subscriptions", "FORBIDDEN_ROLE");
    }

    // WBR-H03: Canonicalize bankRefNo (trim, collapse whitespace, uppercase) before locking, checking, and storage
    // so case-variant replays (e.g. "boc-2026-9999" vs "BOC-2026-9999") hit the existing DB unique index too.
    if (!ALLOWED_RAW_BANK_REF_RE.test(input.bankRefNo)) {
      throw AppError.badRequest(
        "Bank reference number must contain printable ASCII characters only",
        "INVALID_BANK_REF_NO"
      );
    }
    const canonicalBankRef = canonicalizeBankRefNo(input.bankRefNo);

    // B1-H02 & B1-M06: Acquire deterministic transaction-scoped advisory locks before duplicate checks & insert
    await this.repo.acquireSubscriptionLocks(tx, {
      studentId: targetStudentId,
      packageId: pkg.id,
      tenantId: pkg.tenantId,
      normalizedBankRefLower: canonicalBankRef.toLowerCase(),
      slipFileAssetId: input.slipFileAssetId,
    });

    // Prevent duplicate active or pending subscriptions for (studentId, packageId)
    const conflict = await this.repo.findConflictingSubscription(tx, targetStudentId, pkg.id);
    if (conflict) {
      throw AppError.conflict(
        conflict.status === SubscriptionStatus.PENDING
          ? "A pending subscription already exists for this student and package"
          : "An active subscription already exists for this student and package",
        conflict.status === SubscriptionStatus.PENDING ? "PENDING_SUBSCRIPTION_EXISTS" : "ACTIVE_SUBSCRIPTION_EXISTS"
      );
    }

    // B1-H02 & WBR-M01: App-layer duplicate check excludes REJECTED rows within caller's RLS scope.
    // NOTE: Existing 000002 index `uq_package_subscription_bank_ref` does not yet filter `status <> 'REJECTED'`,
    // so reusing an identical bankRefNo after REJECTED still triggers DB P2002 until a future approved migration updates the index.
    const bankRefConflict = await this.repo.findConflictingBankRefSubscription(tx, pkg.tenantId, canonicalBankRef);
    if (bankRefConflict) {
      throw AppError.conflict(
        "This bank deposit reference number has already been used for another subscription",
        "DUPLICATE_BANK_REF_NO"
      );
    }

    // Validate bank deposit slip FileAsset (must be uploader-owned, confirmed AVAILABLE, scoped to pkg.tenantId, and not reused)
    if (input.slipFileAssetId) {
      const slip = await this.repo.findValidatedSlipFileAsset(tx, input.slipFileAssetId, actor.userId, pkg.tenantId);
      if (!slip) {
        throw AppError.badRequest(
          "Bank deposit slip FileAsset must be uploaded, confirmed AVAILABLE, and scoped to the package tenant",
          "INVALID_SLIP_FILE_ASSET"
        );
      }
      const slipConflict = await this.repo.findConflictingSlipSubscription(tx, input.slipFileAssetId);
      if (slipConflict) {
        throw AppError.conflict(
          "This bank deposit slip has already been attached to another subscription",
          "DUPLICATE_SLIP_FILE_ASSET"
        );
      }
    }

    const startDate = new Date();
    const endDate = new Date(startDate.getTime() + pkg.durationDays * 24 * 60 * 60 * 1000);

    try {
      return await this.repo.createPendingSubscriptionWithTx(tx, {
        tenantId: pkg.tenantId,
        studentId: targetStudentId,
        packageId: pkg.id,
        submittedByUserId: actor.userId,
        paidAmountLkr: input.paidAmountLkr,
        bankRefNo: canonicalBankRef,
        bankName: input.bankName,
        bankBranch: input.bankBranch,
        depositedAt: input.depositedAt ? new Date(input.depositedAt) : undefined,
        slipFileAssetId: input.slipFileAssetId,
        paymentNotes: input.paymentNotes,
        startDate,
        endDate,
      });
    } catch (err) {
      // B7.1 / B7.2 (R2-B72-01): Prisma 6.19.3 emits column-name arrays in err.meta.target
      // (e.g. ["slip_file_asset_id"], ["tenant_id", "bank_ref_no"], ["student_id", "package_id"]).
      // Discriminate both column-name arrays and PG constraint names accurately.
      const e = err as {
        code?: string;
        message?: string;
        meta?: { target?: unknown; code?: string; constraint?: unknown };
      };
      if (e?.code === "P2002" || e?.meta?.code === "23505") {
        throw mapSubscriptionUniqueViolation(e);
      }
      throw err;
    }
  }

  async listSubscriptions(tx: PrismaTransactionClient, query: ListSubscriptionsQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listSubscriptions(tx, {
      skip: pg.skip,
      take: pg.take,
      status: query.status,
      packageId: query.packageId,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getSubscriptionById(tx: PrismaTransactionClient, id: string) {
    const sub = await this.repo.findSubscriptionById(tx, id);
    if (!sub) {
      throw AppError.notFound("Subscription not found", "SUBSCRIPTION_NOT_FOUND");
    }
    return sub;
  }

  // ---- Teacher Atomic & Idempotent Approval / Rejection ----

  async reviewSubscription(
    tx: PrismaTransactionClient,
    subscriptionId: string,
    actor: { userId: string; verifiedTenantId: string },
    input: ReviewSubscriptionInput
  ) {
    // Row-level FOR UPDATE lock prevents concurrent conflicting approvals/rejections
    const locked = await this.repo.lockOwnedSubscriptionForReview(tx, subscriptionId, actor.verifiedTenantId);
    if (!locked) {
      throw AppError.notFound("Subscription not found in your workspace", "SUBSCRIPTION_NOT_FOUND");
    }

    const targetStatus =
      input.decision === "APPROVE" ? SubscriptionStatus.ACTIVE : SubscriptionStatus.REJECTED;

    // Idempotent if already in the exact requested terminal/reviewed state
    if (locked.status === targetStatus) {
      const current = await this.repo.findSubscriptionById(tx, subscriptionId);
      return {
        subscription: current,
        alreadyProcessed: true,
      };
    }

    // Reject conflicting transitions (e.g. APPROVE after REJECT or REJECT after APPROVE)
    if (locked.status !== SubscriptionStatus.PENDING) {
      throw AppError.conflict(
        `Cannot ${input.decision.toLowerCase()} subscription in ${locked.status} state`,
        "SUBSCRIPTION_STATE_CONFLICT"
      );
    }

    const now = new Date();
    let startDate: Date | undefined;
    let endDate: Date | undefined;

    if (input.decision === "APPROVE") {
      const pkg = await this.repo.findOwnedPackage(tx, locked.package_id, actor.verifiedTenantId);
      const durationDays = pkg?.durationDays ?? 30;
      startDate = now;
      endDate = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);
    }

    const result = await this.repo.applySubscriptionReview(tx, {
      subscriptionId,
      tenantId: actor.verifiedTenantId,
      status: targetStatus,
      approvedByUserId: actor.userId,
      approvedAt: now,
      receiptNo: input.receiptNo,
      paymentNotes: input.paymentNotes,
      startDate,
      endDate,
      txStatus:
        input.decision === "APPROVE" ? PaymentTransactionStatus.SUCCEEDED : PaymentTransactionStatus.FAILED,
      amountLkr: locked.paid_amount_lkr,
    });

    // WBR-H02: Return the audit event payload to the controller so dispatch occurs ONLY AFTER
    // PostgreSQL commits the transaction (preventing phantom audit logs on rollback).
    const postCommitAuditEvent = {
      idempotencyKey: `sub_review:${subscriptionId}:${input.decision}`,
      occurredAt: now.toISOString(),
      tenantId: actor.verifiedTenantId,
      actorUserId: actor.userId,
      actorRole: Role.TEACHER,
      action: input.decision === "APPROVE" ? AuditAction.PAYMENT_APPROVE : AuditAction.PAYMENT_REJECT,
      entityType: "PackageSubscription",
      entityId: subscriptionId,
      beforeJson: { status: locked.status },
      afterJson: { status: targetStatus, receiptNo: input.receiptNo ?? null },
      metadataJson: { amountLkr: String(locked.paid_amount_lkr) },
    };

    return {
      ...result,
      alreadyProcessed: false,
      postCommitAuditEvent,
    };
  }

  /**
   * WBR-H02: Dispatch audit event strictly after business transaction commit.
   */
  async dispatchPostCommitAudit(
    event: Parameters<AuditLogWriter["record"]>[0],
    context?: { requestId?: string | null; ipAddress?: string | null }
  ): Promise<void> {
    await this.auditLog.record({
      ...event,
      requestId: context?.requestId ?? event.requestId ?? null,
      ipAddress: context?.ipAddress ?? event.ipAddress ?? null,
    });
  }
}

export { canonicalizeBankRefNo };

export function mapSubscriptionUniqueViolation(err: {
  message?: string;
  meta?: { target?: unknown; constraint?: unknown };
}): AppError {
  const targetTokens: string[] = [];
  const rawTarget = err.meta?.target;
  if (Array.isArray(rawTarget)) {
    for (const item of rawTarget) {
      if (typeof item === "string") targetTokens.push(item.toLowerCase());
    }
  } else if (typeof rawTarget === "string") {
    targetTokens.push(rawTarget.toLowerCase());
  }
  if (typeof err.meta?.constraint === "string") {
    targetTokens.push(err.meta.constraint.toLowerCase());
  }
  const combined = `${targetTokens.join(",")} ${(err.message ?? "").toLowerCase()}`;

  if (
    targetTokens.includes("slip_file_asset_id") ||
    combined.includes("slip_file_asset_id") ||
    combined.includes("uq_package_subscription_slip_asset_active")
  ) {
    return AppError.conflict(
      "This payment slip file has already been attached to another subscription",
      "DUPLICATE_SLIP_FILE_ASSET"
    );
  }

  if (
    (targetTokens.includes("student_id") && targetTokens.includes("package_id")) ||
    combined.includes("uq_package_subscription_pending_student_pkg")
  ) {
    return AppError.conflict(
      "A pending subscription already exists for this package",
      "PENDING_SUBSCRIPTION_EXISTS"
    );
  }

  if (
    targetTokens.includes("bank_ref_no") ||
    combined.includes("bank_ref_no") ||
    combined.includes("uq_package_subscription_bank_ref") ||
    targetTokens.length === 0
  ) {
    return AppError.conflict(
      "This bank deposit reference number has already been used for another subscription",
      "DUPLICATE_BANK_REF_NO"
    );
  }

  return AppError.conflict(
    "This subscription conflicts with an existing record",
    "SUBSCRIPTION_CONFLICT"
  );
}
