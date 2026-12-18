import crypto from "node:crypto";
import {
  FileAssetCategory,
  FileAssetStatus,
  PaymentMethod,
  PaymentProvider,
  PaymentTransactionStatus,
  PrismaClient,
  SubscriptionStatus,
} from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import { CreatePackageInput, UpdatePackageInput } from "./commerce.schemas";

const PACKAGE_SELECT = {
  id: true,
  tenantId: true,
  teacherId: true,
  title: true,
  description: true,
  subject: true,
  gradeLevel: true,
  priceLkr: true,
  billingCycle: true,
  durationDays: true,
  liveClassesPerWeek: true,
  isPublished: true,
  createdAt: true,
  updatedAt: true,
} as const;

const SUBSCRIPTION_SELECT = {
  id: true,
  tenantId: true,
  studentId: true,
  packageId: true,
  submittedByUserId: true,
  status: true,
  paidAmountLkr: true,
  paymentMethod: true,
  bankRefNo: true,
  bankName: true,
  bankBranch: true,
  depositedAt: true,
  slipFileAssetId: true,
  receiptNo: true,
  paymentNotes: true,
  approvedByUserId: true,
  approvedAt: true,
  startDate: true,
  endDate: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class CommerceRepository {
  constructor(private readonly userPrisma: PrismaClient) {}

  async findTeacherProfileId(tx: PrismaTransactionClient, userId: string, tenantId: string): Promise<string | null> {
    const profile = await tx.teacherProfile.findFirst({
      where: { userId, tenantId, deletedAt: null },
      select: { id: true },
    });
    return profile?.id ?? null;
  }

  async findStudentProfileId(tx: PrismaTransactionClient, userId: string): Promise<string | null> {
    const profile = await tx.studentProfile.findFirst({
      where: { userId, deletedAt: null },
      select: { id: true },
    });
    return profile?.id ?? null;
  }

  async getTargetStudentIds(tx: PrismaTransactionClient): Promise<string[]> {
    const rows = await tx.$queryRaw<Array<{ ids: string[] }>>`
      SELECT security_internal.app_target_student_ids()::text[] AS ids
    `;
    return rows[0]?.ids ?? [];
  }

  // ---- Packages (Public & Authenticated) ----

  async listPackagesPublic(params: { skip: number; take: number; subject?: string; gradeLevel?: string; teacherId?: string }) {
    const where = {
      isPublished: true,
      deletedAt: null,
      tenant: { status: "ACTIVE" as const, deletedAt: null },
      ...(params.subject ? { subject: { equals: params.subject, mode: "insensitive" as const } } : {}),
      ...(params.gradeLevel ? { gradeLevel: { equals: params.gradeLevel, mode: "insensitive" as const } } : {}),
      ...(params.teacherId ? { teacherId: params.teacherId } : {}),
    };
    const [items, total] = await Promise.all([
      this.userPrisma.package.findMany({
        where,
        select: PACKAGE_SELECT,
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      this.userPrisma.package.count({ where }),
    ]);
    return { items, total };
  }

  async listPackagesAuthenticated(
    tx: PrismaTransactionClient,
    params: { skip: number; take: number; subject?: string; gradeLevel?: string; teacherId?: string }
  ) {
    const where = {
      deletedAt: null,
      ...(params.subject ? { subject: { equals: params.subject, mode: "insensitive" as const } } : {}),
      ...(params.gradeLevel ? { gradeLevel: { equals: params.gradeLevel, mode: "insensitive" as const } } : {}),
      ...(params.teacherId ? { teacherId: params.teacherId } : {}),
    };
    const [items, total] = await Promise.all([
      tx.package.findMany({
        where,
        select: PACKAGE_SELECT,
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      tx.package.count({ where }),
    ]);
    return { items, total };
  }

  async findPackageByIdPublic(id: string) {
    return this.userPrisma.package.findFirst({
      where: {
        id,
        isPublished: true,
        deletedAt: null,
        tenant: { status: "ACTIVE", deletedAt: null },
      },
      select: {
        ...PACKAGE_SELECT,
        packageCourses: {
          select: {
            id: true,
            courseId: true,
            course: {
              select: { id: true, title: true, slug: true, subject: true, gradeLevel: true, isPublished: true },
            },
          },
        },
      },
    });
  }

  async findPackageByIdAuthenticated(tx: PrismaTransactionClient, id: string) {
    return tx.package.findFirst({
      where: { id, deletedAt: null },
      select: {
        ...PACKAGE_SELECT,
        packageCourses: {
          select: {
            id: true,
            courseId: true,
            course: {
              select: { id: true, title: true, slug: true, subject: true, gradeLevel: true, isPublished: true },
            },
          },
        },
      },
    });
  }

  async findPublishedPackageForSubscription(tx: PrismaTransactionClient, packageId: string) {
    return tx.package.findFirst({
      where: {
        id: packageId,
        isPublished: true,
        deletedAt: null,
        tenant: { status: "ACTIVE", deletedAt: null },
      },
      select: { id: true, tenantId: true, priceLkr: true, durationDays: true },
    });
  }

  async findOwnedPackage(tx: PrismaTransactionClient, packageId: string, tenantId: string) {
    return tx.package.findFirst({
      where: { id: packageId, tenantId, deletedAt: null },
      select: { id: true, tenantId: true, durationDays: true },
    });
  }

  async createPackage(tx: PrismaTransactionClient, tenantId: string, teacherId: string, input: CreatePackageInput) {
    const pkg = await tx.package.create({
      data: {
        tenantId,
        teacherId,
        title: input.title,
        description: input.description ?? null,
        subject: input.subject ?? null,
        gradeLevel: input.gradeLevel ?? null,
        priceLkr: input.priceLkr,
        billingCycle: input.billingCycle,
        durationDays: input.durationDays,
        liveClassesPerWeek: input.liveClassesPerWeek ?? 0,
        isPublished: input.isPublished,
      },
      select: PACKAGE_SELECT,
    });

    // Legacy parity: automatically create a linked Course + starter Unit 1 module so
    // Syllabus Builder immediately shows the package course right after package creation.
    const baseSlug =
      input.title
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60) || "package-course";
    const courseSlug = `${baseSlug}-${crypto.randomBytes(3).toString("hex")}`;

    const course = await tx.course.create({
      data: {
        tenantId,
        teacherId,
        title: input.title,
        slug: courseSlug,
        description: input.description?.trim() || `Syllabus & coursework for ${input.title}`,
        subject: input.subject ?? null,
        gradeLevel: input.gradeLevel ?? null,
        isPublished: input.isPublished,
      },
      select: { id: true },
    });

    await tx.courseModule.create({
      data: {
        tenantId,
        courseId: course.id,
        title: "Unit 1: Course Overview & Foundation",
        description: "Introductory module and syllabus roadmap.",
        orderIndex: 1,
        isPublished: input.isPublished,
      },
      select: { id: true },
    });

    await tx.packageCourse.create({
      data: {
        tenantId,
        packageId: pkg.id,
        courseId: course.id,
      },
      select: { id: true },
    });

    return pkg;
  }

  async updatePackage(tx: PrismaTransactionClient, packageId: string, input: UpdatePackageInput) {
    return tx.package.update({
      where: { id: packageId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.subject !== undefined ? { subject: input.subject } : {}),
        ...(input.gradeLevel !== undefined ? { gradeLevel: input.gradeLevel } : {}),
        ...(input.priceLkr !== undefined ? { priceLkr: input.priceLkr } : {}),
        ...(input.billingCycle !== undefined ? { billingCycle: input.billingCycle } : {}),
        ...(input.durationDays !== undefined ? { durationDays: input.durationDays } : {}),
        ...(input.liveClassesPerWeek !== undefined ? { liveClassesPerWeek: input.liveClassesPerWeek } : {}),
        ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
      },
      select: PACKAGE_SELECT,
    });
  }

  async softDeletePackage(tx: PrismaTransactionClient, packageId: string) {
    return tx.package.update({
      where: { id: packageId },
      data: { deletedAt: new Date(), isPublished: false },
      select: { id: true, deletedAt: true },
    });
  }

  async findOwnedCourse(tx: PrismaTransactionClient, courseId: string, tenantId: string) {
    return tx.course.findFirst({
      where: { id: courseId, tenantId, deletedAt: null },
      select: { id: true, tenantId: true },
    });
  }

  async linkPackageCourse(tx: PrismaTransactionClient, tenantId: string, packageId: string, courseId: string) {
    return tx.packageCourse.create({
      data: { tenantId, packageId, courseId },
      select: { id: true, tenantId: true, packageId: true, courseId: true, createdAt: true },
    });
  }

  async unlinkPackageCourse(tx: PrismaTransactionClient, tenantId: string, packageId: string, courseId: string) {
    return tx.packageCourse.deleteMany({
      where: { tenantId, packageId, courseId },
    });
  }

  // ---- Subscriptions & Bank Slip Evidence ----

  async findValidatedSlipFileAsset(
    tx: PrismaTransactionClient,
    fileAssetId: string,
    uploaderId: string,
    expectedTenantId: string
  ) {
    return tx.fileAsset.findFirst({
      where: {
        id: fileAssetId,
        uploaderId,
        tenantId: expectedTenantId,
        category: FileAssetCategory.PACKAGE_PAYMENT_EVIDENCE,
        status: FileAssetStatus.AVAILABLE,
        deletedAt: null,
      },
      select: { id: true, tenantId: true, status: true },
    });
  }

  async acquireSubscriptionLocks(
    tx: PrismaTransactionClient,
    params: {
      studentId: string;
      packageId: string;
      tenantId: string;
      normalizedBankRefLower: string;
      slipFileAssetId?: string;
    }
  ): Promise<void> {
    // Deterministic lock ordering (1: sub, 2: bankRef, 3: slip) prevents deadlocks under concurrency.
    const lockKeys = [
      `pkg_sub:${params.studentId}:${params.packageId}`,
      `pkg_ref:${params.tenantId}:${params.normalizedBankRefLower}`,
    ];
    if (params.slipFileAssetId) {
      lockKeys.push(`pkg_slip:${params.slipFileAssetId}`);
    }
    for (const key of lockKeys) {
      await tx.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${key}, 0))`;
    }
  }

  async findConflictingBankRefSubscription(tx: PrismaTransactionClient, tenantId: string, bankRefNo: string) {
    return tx.packageSubscription.findFirst({
      where: {
        tenantId,
        bankRefNo: { equals: bankRefNo, mode: "insensitive" },
        status: { not: SubscriptionStatus.REJECTED },
      },
      select: { id: true, status: true },
    });
  }

  async findConflictingSlipSubscription(tx: PrismaTransactionClient, slipFileAssetId: string) {
    return tx.packageSubscription.findFirst({
      where: {
        slipFileAssetId,
        status: { not: SubscriptionStatus.REJECTED },
      },
      select: { id: true, status: true },
    });
  }

  async findConflictingSubscription(tx: PrismaTransactionClient, studentId: string, packageId: string) {
    return tx.packageSubscription.findFirst({
      where: {
        studentId,
        packageId,
        OR: [
          { status: SubscriptionStatus.PENDING },
          { status: SubscriptionStatus.ACTIVE, endDate: { gte: new Date() } },
        ],
      },
      select: { id: true, status: true },
    });
  }

  async createPendingSubscriptionWithTx(
    tx: PrismaTransactionClient,
    params: {
      tenantId: string;
      studentId: string;
      packageId: string;
      submittedByUserId: string;
      paidAmountLkr: number;
      bankRefNo: string;
      bankName?: string;
      bankBranch?: string;
      depositedAt?: Date;
      slipFileAssetId?: string;
      paymentNotes?: string;
      startDate: Date;
      endDate: Date;
    }
  ) {
    const subscription = await tx.packageSubscription.create({
      data: {
        tenantId: params.tenantId,
        studentId: params.studentId,
        packageId: params.packageId,
        submittedByUserId: params.submittedByUserId,
        status: SubscriptionStatus.PENDING,
        paidAmountLkr: params.paidAmountLkr,
        paymentMethod: PaymentMethod.BANK_SLIP,
        bankRefNo: params.bankRefNo,
        bankName: params.bankName ?? null,
        bankBranch: params.bankBranch ?? null,
        depositedAt: params.depositedAt ?? null,
        slipFileAssetId: params.slipFileAssetId ?? null,
        paymentNotes: params.paymentNotes ?? null,
        startDate: params.startDate,
        endDate: params.endDate,
      },
      select: SUBSCRIPTION_SELECT,
    });

    const paymentTx = await tx.paymentTransaction.create({
      data: {
        tenantId: params.tenantId,
        packageSubscriptionId: subscription.id,
        provider: PaymentProvider.BANK_SLIP,
        amountLkr: params.paidAmountLkr,
        currency: "LKR",
        status: PaymentTransactionStatus.PENDING_REVIEW,
        metadata: {
          bankRefNo: params.bankRefNo,
          slipFileAssetId: params.slipFileAssetId ?? null,
        },
      },
      select: { id: true, status: true, provider: true, amountLkr: true, currency: true, createdAt: true },
    });

    return { subscription, paymentTransaction: paymentTx };
  }

  async listSubscriptions(
    tx: PrismaTransactionClient,
    params: { skip: number; take: number; status?: SubscriptionStatus; packageId?: string }
  ) {
    const where = {
      ...(params.status ? { status: params.status } : {}),
      ...(params.packageId ? { packageId: params.packageId } : {}),
    };
    const [items, total] = await Promise.all([
      tx.packageSubscription.findMany({
        where,
        select: SUBSCRIPTION_SELECT,
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      tx.packageSubscription.count({ where }),
    ]);
    return { items, total };
  }

  async findSubscriptionById(tx: PrismaTransactionClient, id: string) {
    return tx.packageSubscription.findFirst({
      where: { id },
      select: {
        ...SUBSCRIPTION_SELECT,
        paymentTransactions: {
          select: { id: true, provider: true, amountLkr: true, currency: true, status: true, createdAt: true, updatedAt: true },
          orderBy: { createdAt: "desc" },
        },
      },
    });
  }

  /**
   * Row-level FOR UPDATE lock serializes concurrent approval/rejection requests on the same
   * PackageSubscription within the verified teacher's tenant.
   */
  async lockOwnedSubscriptionForReview(tx: PrismaTransactionClient, subscriptionId: string, tenantId: string) {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        tenant_id: string;
        package_id: string;
        status: SubscriptionStatus;
        paid_amount_lkr: string;
        bank_ref_no: string | null;
      }>
    >`
      SELECT id::text, tenant_id::text, package_id::text, status, paid_amount_lkr::text, bank_ref_no
        FROM public."PackageSubscription"
       WHERE id = ${subscriptionId}::uuid
         AND tenant_id = ${tenantId}::uuid
       FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  async applySubscriptionReview(
    tx: PrismaTransactionClient,
    params: {
      subscriptionId: string;
      tenantId: string;
      status: SubscriptionStatus;
      approvedByUserId: string;
      approvedAt: Date;
      receiptNo?: string;
      paymentNotes?: string;
      startDate?: Date;
      endDate?: Date;
      txStatus: PaymentTransactionStatus;
      amountLkr: string;
    }
  ) {
    // Only updates approval columns permitted by Col-Rule 5
    const updated = await tx.packageSubscription.update({
      where: { id: params.subscriptionId },
      data: {
        status: params.status,
        approvedByUserId: params.approvedByUserId,
        approvedAt: params.approvedAt,
        ...(params.receiptNo !== undefined ? { receiptNo: params.receiptNo } : {}),
        ...(params.paymentNotes !== undefined ? { paymentNotes: params.paymentNotes } : {}),
        ...(params.startDate !== undefined ? { startDate: params.startDate } : {}),
        ...(params.endDate !== undefined ? { endDate: params.endDate } : {}),
      },
      select: SUBSCRIPTION_SELECT,
    });

    const existingTx = await tx.paymentTransaction.findFirst({
      where: {
        tenantId: params.tenantId,
        packageSubscriptionId: params.subscriptionId,
      },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });

    const paymentTx = existingTx
      ? await tx.paymentTransaction.update({
          where: { id: existingTx.id },
          data: { status: params.txStatus },
          select: { id: true, provider: true, amountLkr: true, currency: true, status: true, updatedAt: true },
        })
      : await tx.paymentTransaction.create({
          data: {
            tenantId: params.tenantId,
            packageSubscriptionId: params.subscriptionId,
            provider: PaymentProvider.BANK_SLIP,
            amountLkr: params.amountLkr,
            currency: "LKR",
            status: params.txStatus,
          },
          select: { id: true, provider: true, amountLkr: true, currency: true, status: true, updatedAt: true },
        });

    return { subscription: updated, paymentTransaction: paymentTx };
  }
}
