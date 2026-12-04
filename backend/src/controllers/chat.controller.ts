import { Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { prisma } from '../config/prisma';
import { resolveCanonicalUserId, verifyEnrollmentBetween } from '../services/chat.service';
import { emitChatMessage, emitMessagesRead, isUserOnline } from '../config/socket';

const resolveSameTenantChatPartner = async (rawId: string, tenantId: string, role: string, currentUserId: string) => {
  const canonicalId = await resolveCanonicalUserId(rawId);
  if (canonicalId === currentUserId) return null;
  const partner = await prisma.user.findFirst({
    where: { id: canonicalId, tenantId },
    select: { id: true, role: true, firstName: true, lastName: true, avatarUrl: true, teacherProfile: { select: { id: true, title: true, specialization: true } } },
  });
  if (!partner) return null;
  const permitted = role === 'STUDENT'
    ? partner.role === 'TEACHER'
    : role === 'TEACHER'
      ? partner.role === 'STUDENT'
      : (role === 'ADMIN' && ['STUDENT', 'TEACHER'].includes(partner.role));
  return permitted ? partner : null;
};

/**
 * Check if the current user is eligible to chat with the partner
 * GET /api/chat/eligibility/:partnerId
 */
export const getChatEligibility = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const currentUserId = req.user?.userId;
    const tenantId = req.user?.tenantId;
    const userRole = req.user?.role;
    const rawPartnerId = Array.isArray(req.params.partnerId)
      ? req.params.partnerId[0]
      : req.params.partnerId;

    if (!currentUserId || !rawPartnerId || !tenantId || userRole === 'SUPER_ADMIN') {
      res.status(400).json({ success: false, message: 'Invalid partner ID.' });
      return;
    }

    const partnerUser = await resolveSameTenantChatPartner(rawPartnerId, tenantId, userRole || '', currentUserId);
    if (!partnerUser) {
      res.status(404).json({ success: false, message: 'Chat partner not found.' });
      return;
    }
    const canonicalPartnerId = partnerUser.id;

    const enrollmentPromise =
      userRole === 'ADMIN'
        ? Promise.resolve({ isEnrolled: true, packageName: 'Staff Access' })
        : userRole === 'TEACHER'
          ? verifyEnrollmentBetween(canonicalPartnerId, currentUserId, false, tenantId)
          : verifyEnrollmentBetween(currentUserId, canonicalPartnerId, false, tenantId);

    const enrollment = await enrollmentPromise;

    res.json({
      success: true,
      isEnrolled: enrollment.isEnrolled,
      partner: partnerUser,
      packageName: enrollment.packageName,
    });
  } catch (error) {
    console.error('getChatEligibility error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error checking chat eligibility.',
    });
  }
};

/**
 * Fetch messages between current user and partner
 * GET /api/chat/messages/:partnerId?after=<ISO>&skipEnrollment=1
 */
export const getChatMessages = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const currentUserId = req.user?.userId;
    const tenantId = req.user?.tenantId;
    const userRole = req.user?.role;
    const rawPartnerId = Array.isArray(req.params.partnerId)
      ? req.params.partnerId[0]
      : req.params.partnerId;

    if (!currentUserId || !rawPartnerId || !tenantId || userRole === 'SUPER_ADMIN') {
      res.status(400).json({ success: false, message: 'Invalid partner ID.' });
      return;
    }

    const afterParam = typeof req.query.after === 'string' ? req.query.after : undefined;
    const afterDate = afterParam ? new Date(afterParam) : undefined;
    const validAfterDate =
      afterDate && !Number.isNaN(afterDate.getTime()) ? afterDate : undefined;
    const partner = await resolveSameTenantChatPartner(rawPartnerId, tenantId, userRole || '', currentUserId);
    if (!partner) {
      res.status(404).json({ success: false, message: 'Chat partner not found.' });
      return;
    }
    const canonicalPartnerId = partner.id;

    const enrollmentPromise: Promise<{ isEnrolled: boolean; packageName?: string }> =
      userRole !== 'STUDENT' && userRole !== 'TEACHER'
        ? Promise.resolve({ isEnrolled: true, packageName: undefined })
        : userRole === 'STUDENT'
          ? verifyEnrollmentBetween(currentUserId, canonicalPartnerId, false, tenantId)
          : verifyEnrollmentBetween(canonicalPartnerId, currentUserId, false, tenantId);

    const messagesPromise = prisma.chatMessage.findMany({
      where: {
        OR: [
          { senderId: currentUserId, receiverId: canonicalPartnerId },
          { senderId: canonicalPartnerId, receiverId: currentUserId },
        ],
        ...(validAfterDate ? { createdAt: { gt: validAfterDate } } : {}),
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
      select: {
        id: true,
        senderId: true,
        receiverId: true,
        message: true,
        readAt: true,
        createdAt: true,
      },
    });

    const partnerProfilePromise = Promise.resolve({ avatarUrl: partner.avatarUrl });

    // Run enrollment verification, message query, and partner avatar lookup IN PARALLEL
    const [enrollment, messages, partnerProfile] = await Promise.all([
      enrollmentPromise,
      messagesPromise,
      partnerProfilePromise,
    ]);

    if (!enrollment.isEnrolled && (userRole === 'STUDENT' || userRole === 'TEACHER')) {
      res.status(403).json({ success: false, message: 'Chat is available only for an active same-organization enrollment.' });
      return;
    }

    // Non-blocking read receipt update — only fires if unread messages from partner exist
    const hasUnreadFromPartner = messages.some(
      (m) => m.senderId === canonicalPartnerId && m.readAt === null
    );
    if (hasUnreadFromPartner) {
      prisma.chatMessage
        .updateMany({
          where: {
            senderId: canonicalPartnerId,
            receiverId: currentUserId,
            readAt: null,
          },
          data: { readAt: new Date() },
        })
        .then(() => {
          emitMessagesRead(currentUserId, canonicalPartnerId);
        })
        .catch(() => {
          // Non-critical background update
        });
    }

    res.json({
      success: true,
      partnerUserId: canonicalPartnerId,
      partnerOnline: isUserOnline(canonicalPartnerId),
      ...(partnerProfile ? { partnerAvatarUrl: partnerProfile.avatarUrl } : {}),
      isEnrolled: enrollment.isEnrolled,
      ...(enrollment.packageName ? { packageName: enrollment.packageName } : {}),
      data: messages,
    });
  } catch (error) {
    console.error('getChatMessages error:', error);
    res.status(500).json({ success: false, message: 'Failed to retrieve messages.' });
  }
};

/**
 * Send a message to a tutor or student
 * POST /api/chat/send
 */
export const sendChatMessage = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const currentUserId = req.user?.userId;
    const userRole = req.user?.role;
    const tenantId = req.user?.tenantId;
    const { receiverId, message } = req.body;

    if (!currentUserId || !tenantId || userRole === 'SUPER_ADMIN') {
      res.status(401).json({ success: false, message: 'Unauthorized.' });
      return;
    }

    if (!receiverId || typeof receiverId !== 'string') {
      res.status(400).json({ success: false, message: 'Receiver ID is required.' });
      return;
    }

    const trimmedMsg = typeof message === 'string' ? message.trim() : '';
    if (!trimmedMsg) {
      res.status(400).json({ success: false, message: 'Message cannot be empty.' });
      return;
    }

    if (trimmedMsg.length > 2000) {
      res.status(400).json({
        success: false,
        message: 'Message cannot exceed 2000 characters.',
      });
      return;
    }

    const receiver = await resolveSameTenantChatPartner(receiverId, tenantId, userRole || '', currentUserId);
    if (!receiver) {
      res.status(404).json({ success: false, message: 'Chat partner not found.' });
      return;
    }
    const canonicalReceiverId = receiver.id;

    // Gating check: If student sending to tutor, require active enrollment
    if (userRole === 'STUDENT') {
      let enrollment = await verifyEnrollmentBetween(currentUserId, canonicalReceiverId, false, tenantId);
      // If cached as not enrolled, double-check live DB once so freshly enrolled students aren't blocked
      if (!enrollment.isEnrolled) {
        enrollment = await verifyEnrollmentBetween(currentUserId, canonicalReceiverId, true, tenantId);
      }
      if (!enrollment.isEnrolled) {
        res.status(403).json({
          success: false,
          isEnrolled: false,
          message:
            'Direct tutor messaging is only available for students enrolled in an active tuition plan.',
        });
        return;
      }
    }
    if (userRole === 'TEACHER') {
      let enrollment = await verifyEnrollmentBetween(canonicalReceiverId, currentUserId, false, tenantId);
      if (!enrollment.isEnrolled) enrollment = await verifyEnrollmentBetween(canonicalReceiverId, currentUserId, true, tenantId);
      if (!enrollment.isEnrolled) {
        res.status(403).json({ success: false, message: 'Chat is available only for an active same-organization enrollment.' });
        return;
      }
    }
    if (!['STUDENT', 'TEACHER', 'ADMIN'].includes(userRole || '')) {
      res.status(403).json({ success: false, message: 'Chat access is not available.' });
      return;
    }

    const newMessage = await prisma.chatMessage.create({
      data: {
        senderId: currentUserId,
        receiverId: canonicalReceiverId,
        message: trimmedMsg,
      },
      select: {
        id: true,
        senderId: true,
        receiverId: true,
        message: true,
        readAt: true,
        createdAt: true,
      },
    });

    // Broadcast instantly to connected WebSocket clients
    emitChatMessage(currentUserId, canonicalReceiverId, {
      ...newMessage,
      readAt: newMessage.readAt ? newMessage.readAt.toISOString() : null,
      createdAt: newMessage.createdAt.toISOString(),
    });

    res.status(201).json({
      success: true,
      data: newMessage,
    });
  } catch (error) {
    console.error('sendChatMessage error:', error);
    res.status(500).json({ success: false, message: 'Failed to send message.' });
  }
};

interface ChatContactItem {
  id: string; // canonical User.id
  profileId?: string;
  name: string;
  role: 'teacher' | 'student';
  subtitle: string;
  packageName: string;
  avatarUrl?: string | null;
  lastMessage?: string | null;
  lastMessageAt?: string | null;
  unreadCount: number;
  isOnline?: boolean;
}

/**
 * List eligible 1-on-1 chat contacts (enrolled tutors for student, enrolled students for teacher)
 * along with last message preview and unread message counts.
 * GET /api/chat/contacts
 */
export const getChatContacts = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const currentUserId = req.user?.userId;
    const userRole = req.user?.role;
    const tenantId = req.user?.tenantId;

    if (!currentUserId || !tenantId || !['STUDENT', 'TEACHER'].includes(userRole || '')) {
      res.status(401).json({ success: false, message: 'Unauthorized.' });
      return;
    }

    const contactMap = new Map<string, ChatContactItem>();

    // Always fetch recent messages involving the current user in parallel with enrollments
    const recentMessagesPromise = prisma.chatMessage.findMany({
      where: {
          OR: [
            { senderId: currentUserId, receiver: { tenantId } },
            { receiverId: currentUserId, sender: { tenantId } },
          ],
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
      select: {
        id: true,
        senderId: true,
        receiverId: true,
        message: true,
        readAt: true,
        createdAt: true,
      },
    });

    if (userRole === 'STUDENT') {
      const [activeSubs, courseEnrollments, recentMessages] = await Promise.all([
        prisma.packageSubscription.findMany({
          where: {
            status: 'ACTIVE',
            student: { userId: currentUserId, user: { tenantId } },
            package: { tenantId },
          },
          select: {
            package: {
              select: {
                title: true,
                teacher: {
                  select: {
                    id: true,
                    userId: true,
                    title: true,
                    specialization: true,
                    user: {
                      select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        avatarUrl: true,
                      },
                    },
                  },
                },
              },
            },
          },
        }),
        prisma.enrollment.findMany({
          where: {
            student: { userId: currentUserId, user: { tenantId } },
            course: { tenantId },
          },
          select: {
            course: {
              select: {
                title: true,
                teacher: {
                  select: {
                    id: true,
                    userId: true,
                    title: true,
                    specialization: true,
                    user: {
                      select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        avatarUrl: true,
                      },
                    },
                  },
                },
              },
            },
          },
        }),
        recentMessagesPromise,
      ]);

      for (const sub of activeSubs) {
        const teacher = sub.package?.teacher;
        if (!teacher?.user) continue;
        const uid = teacher.user.id;
        if (!contactMap.has(uid)) {
          contactMap.set(uid, {
            id: uid,
            profileId: teacher.id,
            name: `${teacher.user.firstName} ${teacher.user.lastName}`.trim() || 'Tutor',
            role: 'teacher',
            subtitle: teacher.specialization || teacher.title || 'Tuition Instructor',
            packageName: sub.package.title || 'Active Tuition Plan',
            avatarUrl: teacher.user.avatarUrl,
            unreadCount: 0,
          });
        }
      }

      for (const enr of courseEnrollments) {
        const teacher = enr.course?.teacher;
        if (!teacher?.user) continue;
        const uid = teacher.user.id;
        if (!contactMap.has(uid)) {
          contactMap.set(uid, {
            id: uid,
            profileId: teacher.id,
            name: `${teacher.user.firstName} ${teacher.user.lastName}`.trim() || 'Tutor',
            role: 'teacher',
            subtitle: teacher.specialization || teacher.title || 'Course Instructor',
            packageName: enr.course.title || 'Enrolled Course',
            avatarUrl: teacher.user.avatarUrl,
            unreadCount: 0,
          });
        }
      }

      // Merge last message previews & unread counts
      for (const msg of recentMessages) {
        const partnerId = msg.senderId === currentUserId ? msg.receiverId : msg.senderId;
        const contact = contactMap.get(partnerId);
        if (!contact) continue;
        if (!contact.lastMessageAt) {
          contact.lastMessage = msg.message;
          contact.lastMessageAt = msg.createdAt.toISOString();
        }
        if (msg.senderId === partnerId && msg.receiverId === currentUserId && msg.readAt === null) {
          contact.unreadCount += 1;
        }
      }
    } else if (userRole === 'TEACHER') {
      const [activeSubs, courseEnrollments, recentMessages] = await Promise.all([
        prisma.packageSubscription.findMany({
          where: {
            status: 'ACTIVE',
            package: {
              tenantId,
              teacher: { userId: currentUserId, user: { tenantId } },
            },
            student: { user: { tenantId } },
          },
          select: {
            package: { select: { title: true } },
            student: {
              select: {
                id: true,
                userId: true,
                gradeLevel: true,
                user: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    avatarUrl: true,
                  },
                },
              },
            },
          },
        }),
        prisma.enrollment.findMany({
          where: {
            course: {
              tenantId,
              teacher: { userId: currentUserId, user: { tenantId } },
            },
            student: { user: { tenantId } },
          },
          select: {
            course: { select: { title: true } },
            student: {
              select: {
                id: true,
                userId: true,
                gradeLevel: true,
                user: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    avatarUrl: true,
                  },
                },
              },
            },
          },
        }),
        recentMessagesPromise,
      ]);

      for (const sub of activeSubs) {
        const student = sub.student;
        if (!student?.user) continue;
        const uid = student.user.id;
        if (!contactMap.has(uid)) {
          contactMap.set(uid, {
            id: uid,
            profileId: student.id,
            name: `${student.user.firstName} ${student.user.lastName}`.trim() || 'Student',
            role: 'student',
            subtitle: student.gradeLevel || 'Enrolled Student',
            packageName: sub.package?.title || 'Active Tuition Plan',
            avatarUrl: student.user.avatarUrl,
            unreadCount: 0,
          });
        }
      }

      for (const enr of courseEnrollments) {
        const student = enr.student;
        if (!student?.user) continue;
        const uid = student.user.id;
        if (!contactMap.has(uid)) {
          contactMap.set(uid, {
            id: uid,
            profileId: student.id,
            name: `${student.user.firstName} ${student.user.lastName}`.trim() || 'Student',
            role: 'student',
            subtitle: student.gradeLevel || 'Enrolled Student',
            packageName: enr.course?.title || 'Enrolled Course',
            avatarUrl: student.user.avatarUrl,
            unreadCount: 0,
          });
        }
      }

      for (const msg of recentMessages) {
        const partnerId = msg.senderId === currentUserId ? msg.receiverId : msg.senderId;
        const contact = contactMap.get(partnerId);
        if (!contact) continue;
        if (!contact.lastMessageAt) {
          contact.lastMessage = msg.message;
          contact.lastMessageAt = msg.createdAt.toISOString();
        }
        if (msg.senderId === partnerId && msg.receiverId === currentUserId && msg.readAt === null) {
          contact.unreadCount += 1;
        }
      }
    } else {
      await recentMessagesPromise;
    }

    const contacts = Array.from(contactMap.values())
      .map((c) => ({
        ...c,
        isOnline: isUserOnline(c.id),
      }))
      .sort((a, b) => {
        if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
        if (a.lastMessageAt && b.lastMessageAt) {
          return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
        }
        if (a.lastMessageAt) return -1;
        if (b.lastMessageAt) return 1;
        return a.name.localeCompare(b.name);
      });

    const totalUnread = contacts.reduce((sum, c) => sum + c.unreadCount, 0);

    res.json({
      success: true,
      totalUnread,
      data: contacts,
    });
  } catch (error) {
    console.error('getChatContacts error:', error);
    res.status(500).json({ success: false, message: 'Failed to load chat contacts.' });
  }
};
