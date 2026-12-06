import { prisma } from '../config/prisma';
import { cacheGet, cacheSet } from '../utils/redisCache';

const CANONICAL_ID_TTL_MS = 5 * 60_000; // 5 minutes (profile -> user ID mapping is immutable)
const ENROLLMENT_CACHE_TTL_MS = 30_000; // 30 seconds (invalidated on package/course mutations)

/**
 * Resolves a partner ID to the canonical User.id in a SINGLE DB query (with 5-min cache).
 * Accepts either User.id, TeacherProfile.id, or StudentProfile.id.
 */
export async function resolveCanonicalUserId(targetId: string): Promise<string> {
  if (!targetId || typeof targetId !== 'string') return targetId;

  const cacheKey = `chat:canonical:${targetId}`;
  const cached = await cacheGet<string>(cacheKey);
  if (cached) return cached;

  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { id: targetId },
        { teacherProfile: { id: targetId } },
        { studentProfile: { id: targetId } },
      ],
    },
    select: { id: true },
  });

  const resolved = user?.id || targetId;
  if (user?.id) {
    cacheSet(cacheKey, resolved, CANONICAL_ID_TTL_MS);
  }
  return resolved;
}

/**
 * Validates whether a student is actively enrolled with a teacher
 * in a SINGLE parallel DB round-trip (with 30-second cache).
 */
export async function verifyEnrollmentBetween(
  studentUserId: string,
  teacherUserId: string,
  bypassCache = false,
  _tenantId?: string,
): Promise<{ isEnrolled: boolean; packageName?: string }> {
  const cacheKey = `chat:enrollment:${studentUserId}:${teacherUserId}`;

  if (!bypassCache) {
    const cached = await cacheGet<{ isEnrolled: boolean; packageName?: string }>(cacheKey);
    if (cached !== undefined) {
      return cached;
    }
  }

  try {
    const [activeSub, courseEnrollment] = await Promise.all([
      prisma.packageSubscription.findFirst({
        where: {
          status: 'ACTIVE',
          endDate: { gte: new Date() },
          student: { userId: studentUserId },
          package: {
            isPublished: true,
            teacher: {
              OR: [{ userId: teacherUserId }, { id: teacherUserId }],
            },
          },
        },
        select: { package: { select: { title: true } } },
      }),
      prisma.enrollment.findFirst({
        where: {
          student: { userId: studentUserId },
          course: {
            teacher: {
              OR: [{ userId: teacherUserId }, { id: teacherUserId }],
            },
          },
        },
        select: { course: { select: { title: true } } },
      }),
    ]);

    const result: { isEnrolled: boolean; packageName?: string } = activeSub
      ? {
          isEnrolled: true,
          packageName: activeSub.package?.title || 'Active Tuition Plan',
        }
      : courseEnrollment
        ? {
            isEnrolled: true,
            packageName: courseEnrollment.course?.title || 'Enrolled Course',
          }
        : { isEnrolled: false };

    cacheSet(cacheKey, result, ENROLLMENT_CACHE_TTL_MS);
    return result;
  } catch (error) {
    console.error('Error verifying chat enrollment:', error);
    return { isEnrolled: false };
  }
}
