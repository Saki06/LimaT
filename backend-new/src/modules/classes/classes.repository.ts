import { LiveClassStatus } from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import { CreateClassInput, UpdateClassInput } from "./classes.schemas";

const CLASS_SELECT = {
  id: true,
  tenantId: true,
  teacherId: true,
  courseId: true,
  packageId: true,
  title: true,
  subject: true,
  platform: true,
  meetingUrl: true,
  meetingId: true,
  passcode: true,
  recordingUrl: true,
  startTime: true,
  endTime: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class ClassesRepository {
  async findOwnedCourse(tx: PrismaTransactionClient, courseId: string, tenantId: string) {
    return tx.course.findFirst({
      where: { id: courseId, tenantId, deletedAt: null },
      select: { id: true, tenantId: true },
    });
  }

  async findOwnedPackage(tx: PrismaTransactionClient, packageId: string, tenantId: string) {
    return tx.package.findFirst({
      where: { id: packageId, tenantId, deletedAt: null },
      select: { id: true, tenantId: true },
    });
  }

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

  async listClasses(
    tx: PrismaTransactionClient,
    params: { skip: number; take: number; status?: LiveClassStatus; courseId?: string }
  ) {
    const where = {
      deletedAt: null,
      ...(params.status ? { status: params.status } : {}),
      ...(params.courseId ? { courseId: params.courseId } : {}),
    };
    const [items, total] = await Promise.all([
      tx.liveClassSession.findMany({
        where,
        select: CLASS_SELECT,
        orderBy: { startTime: "asc" },
        skip: params.skip,
        take: params.take,
      }),
      tx.liveClassSession.count({ where }),
    ]);
    return { items, total };
  }

  async findById(tx: PrismaTransactionClient, id: string) {
    return tx.liveClassSession.findFirst({
      where: { id, deletedAt: null },
      select: CLASS_SELECT,
    });
  }

  async findOwnedClass(tx: PrismaTransactionClient, id: string, tenantId: string, teacherId?: string) {
    return tx.liveClassSession.findFirst({
      where: {
        id,
        tenantId,
        ...(teacherId ? { teacherId } : {}),
        deletedAt: null,
      },
      select: { id: true, tenantId: true, teacherId: true, startTime: true, endTime: true, status: true },
    });
  }

  async hasCourseEntitlement(tx: PrismaTransactionClient, courseId: string): Promise<boolean> {
    if (typeof tx.$queryRaw !== "function") {
      return true;
    }
    const rows = await tx.$queryRaw<Array<{ entitled: boolean }>>`
      SELECT security_internal.app_has_course_entitlement(${courseId}::uuid) AS entitled
    `;
    return Boolean(rows[0]?.entitled);
  }

  async hasActivePackageSubscription(
    tx: PrismaTransactionClient,
    packageId: string,
    studentId: string
  ): Promise<boolean> {
    const sub = await tx.packageSubscription.findFirst({
      where: {
        packageId,
        studentId,
        status: "ACTIVE",
        endDate: { gt: new Date() },
      },
      select: { id: true },
    });
    return Boolean(sub);
  }

  async createClass(tx: PrismaTransactionClient, tenantId: string, teacherId: string, input: CreateClassInput) {
    return tx.liveClassSession.create({
      data: {
        tenantId,
        teacherId,
        courseId: input.courseId ?? null,
        packageId: input.packageId ?? null,
        title: input.title,
        subject: input.subject ?? null,
        platform: input.platform,
        meetingUrl: input.meetingUrl,
        meetingId: input.meetingId ?? null,
        passcode: input.passcode ?? null,
        startTime: input.startTime,
        endTime: input.endTime,
        status: LiveClassStatus.SCHEDULED,
      },
      select: CLASS_SELECT,
    });
  }

  async updateClass(tx: PrismaTransactionClient, id: string, input: UpdateClassInput) {
    return tx.liveClassSession.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.subject !== undefined ? { subject: input.subject } : {}),
        ...(input.meetingUrl !== undefined ? { meetingUrl: input.meetingUrl } : {}),
        ...(input.recordingUrl !== undefined ? { recordingUrl: input.recordingUrl } : {}),
        ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
        ...(input.endTime !== undefined ? { endTime: input.endTime } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
      select: CLASS_SELECT,
    });
  }

  async softDeleteClass(tx: PrismaTransactionClient, id: string) {
    return tx.liveClassSession.update({
      where: { id },
      data: { deletedAt: new Date(), status: LiveClassStatus.CANCELLED },
      select: { id: true, status: true, deletedAt: true },
    });
  }

  async joinAttendance(tx: PrismaTransactionClient, sessionId: string, tenantId: string, studentId: string) {
    const existing = await tx.liveClassAttendance.findUnique({
      where: { sessionId_studentId: { sessionId, studentId } },
    });
    if (existing) return existing;
    return tx.liveClassAttendance.create({
      data: { tenantId, sessionId, studentId, joinedAt: new Date() },
    });
  }

  async leaveAttendance(tx: PrismaTransactionClient, sessionId: string, studentId: string) {
    const existing = await tx.liveClassAttendance.findUnique({
      where: { sessionId_studentId: { sessionId, studentId } },
    });
    if (!existing) return null;
    const leftAt = new Date();
    const durationSeconds = Math.max(0, Math.floor((leftAt.getTime() - existing.joinedAt.getTime()) / 1000));
    return tx.liveClassAttendance.update({
      where: { id: existing.id },
      data: { leftAt, durationSeconds },
    });
  }

  async listAttendance(tx: PrismaTransactionClient, sessionId: string, tenantId: string) {
    const rows = await tx.liveClassAttendance.findMany({
      where: { sessionId, tenantId },
      select: {
        id: true,
        sessionId: true,
        studentId: true,
        joinedAt: true,
        leftAt: true,
        durationSeconds: true,
      },
      orderBy: { joinedAt: "asc" },
    });

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.sessionId,
      studentId: row.studentId,
      studentUserId: null,
      studentName: `Student #${row.studentId.slice(0, 8).toUpperCase()}`,
      studentEmail: null,
      joinedAt: row.joinedAt,
      leftAt: row.leftAt,
      durationSeconds: row.durationSeconds,
    }));
  }
}
