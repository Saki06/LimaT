import { EnrollmentStatus, Prisma, Role, SubscriptionStatus } from "../../../generated/prisma-client";

export interface ChatRelationshipResult {
  isEnrolled: boolean;
  packageName: string | null;
  sharedTenantId: string | null;
  partnerUserId: string;
  partnerRole: Role | null;
  teacherProfile: {
    id: string;
    userId: string;
    tenantId: string;
    publicSlug: string;
    specialization: string | null;
  } | null;
}

/**
 * Verifies tutoring chat eligibility strictly inside a PG17 FORCE RLS verified transaction (`newtoz_user_role`).
 * Derives `sharedTenantId` from the verified TeacherProfile/enrollment — NEVER trusts client-supplied tenantId.
 */
export async function verifyChatRelationshipInTx(
  tx: Prisma.TransactionClient,
  caller: { userId: string; role: Role; tenantId: string | null },
  rawPartnerId: string
): Promise<ChatRelationshipResult> {
  const now = new Date();
  let partnerUserId = rawPartnerId;
  let partnerRole: Role | null = null;
  let teacherProfile: ChatRelationshipResult["teacherProfile"] = null;
  let studentProfile: { id: string; userId: string } | null = null;

  // Read verified tenant directly from PostgreSQL session GUC if caller.tenantId is absent
  let effectiveCallerTenantId = caller.tenantId;
  if (!effectiveCallerTenantId) {
    const gucRows = await tx.$queryRaw<Array<{ tid: string | null }>>`
      SELECT NULLIF(pg_catalog.current_setting('app.verified_tenant_id', TRUE), '') AS tid
    `;
    effectiveCallerTenantId = gucRows[0]?.tid ?? null;
  }

  teacherProfile = await tx.teacherProfile.findFirst({
    where: { OR: [{ id: rawPartnerId }, { userId: rawPartnerId }], deletedAt: null },
    select: { id: true, userId: true, tenantId: true, publicSlug: true, specialization: true },
  });
  if (teacherProfile) {
    partnerUserId = teacherProfile.userId;
    partnerRole = Role.TEACHER;
  } else {
    studentProfile = await tx.studentProfile.findFirst({
      where: { OR: [{ id: rawPartnerId }, { userId: rawPartnerId }], deletedAt: null },
      select: { id: true, userId: true },
    });
    if (studentProfile) {
      partnerUserId = studentProfile.userId;
      partnerRole = Role.STUDENT;
    }
  }

  if (partnerUserId === caller.userId || caller.role === Role.SUPER_ADMIN) {
    return {
      isEnrolled: false,
      packageName: null,
      sharedTenantId: null,
      partnerUserId,
      partnerRole,
      teacherProfile: null,
    };
  }

  if (caller.role === Role.ADMIN) {
    return {
      isEnrolled: Boolean(teacherProfile || studentProfile),
      packageName: teacherProfile || studentProfile ? "Staff Access" : null,
      sharedTenantId: teacherProfile?.tenantId ?? effectiveCallerTenantId,
      partnerUserId,
      partnerRole,
      teacherProfile,
    };
  }

  if (caller.role === Role.STUDENT && !teacherProfile) {
    // BUG-STUDENT-E2E-002: When a Solo Tutor's TeacherProfile is not yet isVerified=true,
    // PG17 FORCE RLS hides TeacherProfile from PLATFORM_COMMON students. Verify eligibility
    // strictly against the Student's own PG17-verified ACTIVE PackageSubscription.
    const myStudent = await tx.studentProfile.findFirst({
      where: { userId: caller.userId, deletedAt: null },
      select: { id: true },
    });
    if (myStudent) {
      const activeSub = await tx.packageSubscription.findFirst({
        where: {
          studentId: myStudent.id,
          status: SubscriptionStatus.ACTIVE,
          endDate: { gte: now },
          OR: [
            { approvedByUserId: rawPartnerId },
            { package: { teacherId: rawPartnerId, deletedAt: null } },
          ],
        },
        include: { package: { select: { title: true, teacherId: true, tenantId: true } } },
      });
      if (activeSub && activeSub.approvedByUserId) {
        return {
          isEnrolled: true,
          packageName: activeSub.package.title,
          sharedTenantId: activeSub.tenantId,
          partnerUserId: activeSub.approvedByUserId,
          partnerRole: Role.TEACHER,
          teacherProfile: null,
        };
      }
    }
  }

  if (caller.role === Role.STUDENT && teacherProfile) {
    const myStudent = await tx.studentProfile.findFirst({
      where: { userId: caller.userId, deletedAt: null },
      select: { id: true },
    });
    if (myStudent) {
      const activeSub = await tx.packageSubscription.findFirst({
        where: {
          studentId: myStudent.id,
          status: SubscriptionStatus.ACTIVE,
          endDate: { gte: now },
          package: { teacherId: teacherProfile.id, isPublished: true, deletedAt: null },
        },
        include: { package: { select: { title: true } } },
      });
      if (activeSub) {
        return {
          isEnrolled: true,
          packageName: activeSub.package.title,
          sharedTenantId: teacherProfile.tenantId,
          partnerUserId,
          partnerRole,
          teacherProfile,
        };
      }

      const directEnroll = await tx.enrollment.findFirst({
        where: {
          studentId: myStudent.id,
          status: EnrollmentStatus.ACTIVE,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          course: { teacherId: teacherProfile.id, deletedAt: null },
        },
        include: { course: { select: { title: true } } },
      });
      if (directEnroll) {
        return {
          isEnrolled: true,
          packageName: directEnroll.course.title,
          sharedTenantId: teacherProfile.tenantId,
          partnerUserId,
          partnerRole,
          teacherProfile,
        };
      }
    }
    return {
      isEnrolled: false,
      packageName: null,
      sharedTenantId: null,
      partnerUserId,
      partnerRole: null,
      teacherProfile: null,
    };
  }

  if (caller.role === Role.TEACHER && studentProfile && effectiveCallerTenantId) {
    const myTeacher = await tx.teacherProfile.findFirst({
      where: { userId: caller.userId, tenantId: effectiveCallerTenantId, deletedAt: null },
      select: { id: true },
    });
    if (myTeacher) {
      const activeSub = await tx.packageSubscription.findFirst({
        where: {
          tenantId: effectiveCallerTenantId,
          studentId: studentProfile.id,
          status: SubscriptionStatus.ACTIVE,
          endDate: { gte: now },
          package: { teacherId: myTeacher.id, deletedAt: null },
        },
        include: { package: { select: { title: true } } },
      });
      if (activeSub) {
        return {
          isEnrolled: true,
          packageName: activeSub.package.title,
          sharedTenantId: effectiveCallerTenantId,
          partnerUserId,
          partnerRole,
          teacherProfile: null,
        };
      }

      const directEnroll = await tx.enrollment.findFirst({
        where: {
          tenantId: effectiveCallerTenantId,
          studentId: studentProfile.id,
          status: EnrollmentStatus.ACTIVE,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          course: { teacherId: myTeacher.id, deletedAt: null },
        },
        include: { course: { select: { title: true } } },
      });
      if (directEnroll) {
        return {
          isEnrolled: true,
          packageName: directEnroll.course.title,
          sharedTenantId: effectiveCallerTenantId,
          partnerUserId,
          partnerRole,
          teacherProfile: null,
        };
      }
    }
  }

  return {
    isEnrolled: false,
    packageName: null,
    sharedTenantId: null,
    partnerUserId,
    partnerRole: null,
    teacherProfile: null,
  };
}
