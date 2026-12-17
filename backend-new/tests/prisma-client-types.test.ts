import {
  PrismaClient,
  Prisma,
  Role,
  TenantType,
  AuditAction,
  SubscriptionStatus,
  FileAssetCategory,
  FileAssetEntityType,
  LinkStatus,
  EnrollmentStatus,
  LocationType,
} from "../generated/prisma-client";

// Compile-time type verification for generated greenfield Prisma Client (60 models, 37 enums)
type VerifyClientDelegates = {
  user: PrismaClient["user"];
  auditLog: PrismaClient["auditLog"];
  notificationDeliveryAttempt: PrismaClient["notificationDeliveryAttempt"];
  fileAsset: PrismaClient["fileAsset"];
  parentStudentLink: PrismaClient["parentStudentLink"];
  packageSubscription: PrismaClient["packageSubscription"];
  enrollment: PrismaClient["enrollment"];
  sportsLocation: PrismaClient["sportsLocation"];
  quizQuestion: PrismaClient["quizQuestion"];
  quizQuestionAnswer: PrismaClient["quizQuestionAnswer"];
};

// Verify composite PK where-unique types for partitioned ledgers
const _auditLogPk: Prisma.AuditLogWhereUniqueInput = {
  id_createdAt: {
    id: "00000000-0000-0000-0000-000000000001",
    createdAt: new Date("2026-12-11T00:00:00Z"),
  },
};

const _deliveryAttemptPk: Prisma.NotificationDeliveryAttemptWhereUniqueInput = {
  id_attemptedAt: {
    id: "00000000-0000-0000-0000-000000000002",
    attemptedAt: new Date("2026-12-11T00:00:00Z"),
  },
};

// Verify composite unique on FileAsset(id, tenantId)
const _fileAssetComposite: Prisma.FileAssetWhereUniqueInput = {
  id_tenantId: {
    id: "00000000-0000-0000-0000-000000000003",
    tenantId: "00000000-0000-0000-0000-000000000004",
  },
};

// Verify key greenfield enum values
const _enums = {
  role: Role.TEACHER,
  tenantType: TenantType.PLATFORM_COMMON,
  auditAction: AuditAction.USER_ANONYMIZE,
  subStatus: SubscriptionStatus.REJECTED,
  fileCategory: FileAssetCategory.PACKAGE_PAYMENT_EVIDENCE,
  fileEntity: FileAssetEntityType.PACKAGE_SUBSCRIPTION,
  linkStatus: LinkStatus.ACTIVE,
  enrollmentStatus: EnrollmentStatus.ACTIVE,
  locationType: LocationType.DISTRICT,
};

export type { VerifyClientDelegates };
export { _auditLogPk, _deliveryAttemptPk, _fileAssetComposite, _enums };
