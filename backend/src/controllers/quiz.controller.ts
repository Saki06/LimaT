import { Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { resolveTenantMutationScope } from '../utils/tenantAccess';

type QuizActor = NonNullable<AuthenticatedRequest['user']>;
type QuizRecord = {
  id: string;
  tenantId: string;
  teacherId: string;
  courseId: string | null;
  topicName: string | null;
  status: string;
  title: string;
  instructions: string | null;
  subjectName: string | null;
  dueDate: Date | null;
  maxMarks: number | null;
  attachmentUrl: string | null;
  [key: string]: any;
};

const QUIZ_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

const parseQuizId = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const id = value.trim();
  return QUIZ_ID_PATTERN.test(id) ? id : null;
};

const parseQuizMetadata = (attachmentUrl: string | null | undefined): Record<string, any> => {
  if (!attachmentUrl) return {};
  try {
    const parsed = JSON.parse(attachmentUrl);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const formatQuizMetadata = (quiz: QuizRecord, metadata = parseQuizMetadata(quiz.attachmentUrl)) => {
  const questions = Array.isArray(metadata.questions) ? metadata.questions : [];
  return {
    id: quiz.id,
    courseId: quiz.courseId || '',
    subjectName: quiz.subjectName || 'Combined Mathematics',
    title: quiz.title,
    instructions: quiz.instructions || 'Answer all questions within the allocated time limit.',
    durationMinutes: Number(metadata.durationMinutes) || 15,
    allowRetake: metadata.allowRetake === true,
    dueDate: quiz.dueDate
      ? new Date(quiz.dueDate).toISOString().replace('T', ' ').substring(0, 16)
      : '2026-11-15 23:59',
    status: quiz.status === 'DRAFT' ? 'draft' : 'published',
    totalQuestions: questions.length,
    totalMarks: Number(quiz.maxMarks) || questions.length * 10,
    topicName: metadata.topicName || '',
  };
};

/** Public catalog projection: no questions, answer keys, attempts or learner data. */
const formatPublicQuiz = (quiz: QuizRecord) => formatQuizMetadata(quiz);

/** Student projection: only quiz-taking fields and no answer/grading metadata. */
const formatStudentQuiz = (quiz: QuizRecord, ownSubmission?: any) => {
  const metadata = parseQuizMetadata(quiz.attachmentUrl);
  const sourceQuestions = Array.isArray(metadata.questions) ? metadata.questions : [];
  const questions = sourceQuestions.map((question: any) => ({
    id: String(question?.id || ''),
    questionText: String(question?.questionText || ''),
    type: question?.type,
    ...(Array.isArray(question?.options)
      ? { options: question.options.map((option: unknown) => String(option)) }
      : {}),
  }));

  const userAttempt = ownSubmission
    ? {
        status: ownSubmission.status === 'RESULT_RELEASED' ? 'result_released' : 'submitted',
        ...(ownSubmission.status === 'RESULT_RELEASED' && ownSubmission.marksObtained != null
          ? { score: Number(ownSubmission.marksObtained) }
          : {}),
        completedAt: ownSubmission.submittedAt
          ? new Date(ownSubmission.submittedAt).toISOString().replace('T', ' ').substring(0, 16)
          : undefined,
      }
    : { status: 'available' };

  return {
    ...formatQuizMetadata(quiz, metadata),
    questions,
    userAttempt,
  };
};

/** Management projection is available only after tenant and owner authorization. */
const formatManagementQuiz = (quiz: QuizRecord) => {
  const metadata = parseQuizMetadata(quiz.attachmentUrl);
  const questions = Array.isArray(metadata.questions) ? metadata.questions : [];
  const attempts = (quiz.submissions || []).map((submission: any) => {
    const submissionData = parseQuizMetadata(submission.textContent);
    const marksObtained = submission.marksObtained == null ? 0 : Number(submission.marksObtained);
    const maxMarks = Number(quiz.maxMarks) || 100;
    const percentage = maxMarks > 0 ? Math.round((marksObtained / maxMarks) * 100) : 0;
    const grade: 'A' | 'B' | 'C' | 'S' | 'F' =
      percentage >= 75 ? 'A' : percentage >= 65 ? 'B' : percentage >= 50 ? 'C' : percentage >= 35 ? 'S' : 'F';
    const studentName = submission.student?.user
      ? `${submission.student.user.firstName} ${submission.student.user.lastName || ''}`.trim()
      : 'Student';

    return {
      id: submission.id,
      quizId: quiz.id,
      studentId: submission.studentId,
      studentName,
      studentAvatar: submission.student?.user?.avatarUrl || undefined,
      indexNo: submission.student?.studentIdNo || 'STU-001',
      classBatch: quiz.course?.title || quiz.subjectName || 'A/L Combined Mathematics',
      score: marksObtained,
      totalMarks: maxMarks,
      percentage,
      grade,
      timeSpentSeconds: Number(submissionData.timeSpentSeconds) || 0,
      submittedAt: submission.submittedAt
        ? new Date(submission.submittedAt).toISOString().replace('T', ' ').substring(0, 16)
        : new Date().toISOString().replace('T', ' ').substring(0, 16),
      answers: submissionData.answers || {},
    };
  });

  return {
    ...formatQuizMetadata(quiz, metadata),
    questions,
    attempts,
  };
};

const isQuizRecord = (record: any): record is QuizRecord =>
  Boolean(record && record.topicName === 'ONLINE_QUIZ');

const canManageQuiz = async (actor: QuizActor, quiz: QuizRecord): Promise<boolean> => {
  if (actor.role === 'SUPER_ADMIN') return true;
  if (!actor.tenantId || quiz.tenantId !== actor.tenantId) return false;
  if (actor.role === 'ADMIN') return true;
  if (actor.role !== 'TEACHER') return false;

  const teacher = await prisma.teacherProfile.findUnique({ where: { userId: actor.userId } });
  return Boolean(teacher && teacher.id === quiz.teacherId);
};

const getStudentProfile = async (actor: QuizActor) => {
  if (!actor.tenantId) return null;
  const student = await prisma.studentProfile.findUnique({
    where: { userId: actor.userId },
    include: { user: { select: { tenantId: true } } },
  });
  if (!student || student.user?.tenantId !== actor.tenantId) return null;
  return student;
};

const studentHasQuizAccess = async (studentId: string, tenantId: string, quiz: QuizRecord): Promise<boolean> => {
  if (quiz.tenantId !== tenantId) return false;

  if (quiz.courseId) {
    const enrollment = await prisma.enrollment.findFirst({
      where: {
        studentId,
        courseId: quiz.courseId,
        course: { tenantId },
      },
      select: { id: true },
    });
    if (enrollment) return true;
  }

  const packageConditions: any[] = [{ teacherId: quiz.teacherId }];
  if (quiz.courseId) packageConditions.push({ courses: { some: { courseId: quiz.courseId } } });

  const activeSubscription = await prisma.packageSubscription.findFirst({
    where: {
      studentId,
      status: 'ACTIVE',
      endDate: { gte: new Date() },
      package: { tenantId, OR: packageConditions },
    },
    select: { id: true },
  });
  return Boolean(activeSubscription);
};

const managementSubmissionsInclude = {
  course: { select: { id: true, title: true, code: true } },
  submissions: {
    include: {
      student: {
        include: {
          user: { select: { firstName: true, lastName: true, avatarUrl: true } },
        },
      },
    },
    orderBy: { submittedAt: 'desc' as const },
  },
};

/**
 * Helper to ensure a TeacherProfile exists for a user
 */
const getOrCreateTeacherProfile = async (userId: string) => {
  let profile = await prisma.teacherProfile.findUnique({
    where: { userId },
  });

  if (!profile) {
    const employeeNo = `TUTOR-${userId.substring(0, 8).toUpperCase()}`;
    profile = await prisma.teacherProfile.create({
      data: {
        userId,
        employeeNo,
        specialization: 'General Tutor',
      },
    });
  }

  return profile;
};

/**
 * Helper to ensure a StudentProfile exists for a user
 */
const getOrCreateStudentProfile = async (userId: string) => {
  let profile = await prisma.studentProfile.findUnique({
    where: { userId },
  });

  if (!profile) {
    const studentIdNo = `STU-${userId.substring(0, 8).toUpperCase()}`;
    profile = await prisma.studentProfile.create({
      data: {
        userId,
        studentIdNo,
        gradeLevel: 'Grade 12',
      },
    });
  }

  return profile;
};

/**
 * 1. Get All Quizzes
 * GET /api/quizzes
 */
export const getQuizzes = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    const { courseId, search } = req.query;
<<<<<<< HEAD
    const requestedCourseId = courseId === undefined ? undefined : parseQuizId(courseId);
    if (courseId !== undefined && !requestedCourseId) {
      res.status(400).json({ success: false, message: 'Invalid course ID' });
      return;
    }

    const filters: any[] = [{ topicName: 'ONLINE_QUIZ' }];
    if (requestedCourseId) filters.push({ courseId: requestedCourseId });
    if (typeof search === 'string' && search.trim()) {
      filters.push({
        OR: [
          { title: { contains: search.trim(), mode: 'insensitive' } },
          { subjectName: { contains: search.trim(), mode: 'insensitive' } },
        ],
=======

    const whereClause: any = {
      topicName: 'ONLINE_QUIZ',
    };

    if (user?.tenantId && user.role !== 'STUDENT') {
      whereClause.tenantId = user.tenantId;
    }

    if (user?.role === 'STUDENT') {
      whereClause.status = 'PUBLISHED';
    }

    if (courseId && typeof courseId === 'string') {
      whereClause.courseId = courseId;
    }

    if (search && typeof search === 'string') {
      whereClause.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { subjectName: { contains: search, mode: 'insensitive' } },
      ];
    }

    let studentProfileId: string | undefined;
    if (user && user.role === 'STUDENT') {
      const student = await prisma.studentProfile.findUnique({
        where: { userId: user.userId },
        select: { id: true },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
      });
    }

    if (user?.role === 'STUDENT') {
      const studentTenantId = user.tenantId;
      if (!studentTenantId) {
        res.status(404).json({ success: false, message: 'Student profile not found' });
        return;
      }
      const student = await getStudentProfile(user);
      if (!student) {
        res.status(404).json({ success: false, message: 'Student profile not found' });
        return;
      }

<<<<<<< HEAD
      const [enrollments, activeSubscriptions] = await Promise.all([
        prisma.enrollment.findMany({
          where: { studentId: student.id, course: { tenantId: studentTenantId } },
          select: { courseId: true },
        }),
        prisma.packageSubscription.findMany({
=======
      // Parallelize direct course enrollments & active package subscriptions (omitting slipUrl)
      const [enrollments, activeSubs] = await Promise.all([
        prisma.enrollment.findMany({
          where: { studentId: student.id },
          select: {
            courseId: true,
            course: { select: { teacherId: true } },
          },
        }),
        prisma.packageSubscription.findMany({
          relationLoadStrategy: 'join',
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
          where: {
            studentId: student.id,
            status: 'ACTIVE',
            endDate: { gte: new Date() },
<<<<<<< HEAD
            package: { tenantId: studentTenantId },
          },
          include: { package: { include: { courses: { select: { courseId: true } } } } },
        }),
      ]);
=======
          },
          select: {
            package: {
              select: {
                teacherId: true,
                courses: { select: { courseId: true } },
              },
            },
          },
        }),
      ]);
      const enrolledCourseIds = enrollments.map((e) => e.courseId);
      const enrolledTeacherIds = enrollments
        .map((e) => e.course?.teacherId)
        .filter((id): id is string => Boolean(id));
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11

      const allowedCourseIds = new Set<string>(enrollments.map((row: any) => row.courseId));
      const allowedTeacherIds = new Set<string>();
      for (const subscription of activeSubscriptions as any[]) {
        if (subscription.package?.teacherId) allowedTeacherIds.add(subscription.package.teacherId);
        for (const packageCourse of subscription.package?.courses || []) {
          allowedCourseIds.add(packageCourse.courseId);
        }
<<<<<<< HEAD
      }
      if (allowedCourseIds.size === 0 && allowedTeacherIds.size === 0) {
=======
        sub.package?.courses?.forEach((pc) => {
          subscribedCourseIds.push(pc.courseId);
        });
      });

      const allowedCourseIds = Array.from(new Set([...enrolledCourseIds, ...subscribedCourseIds]));
      const allowedTeacherIds = Array.from(new Set([...enrolledTeacherIds, ...subscribedTeacherIds]));

      if (allowedCourseIds.length === 0 && allowedTeacherIds.length === 0) {
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
        res.status(200).json({ success: true, data: [] });
        return;
      }

<<<<<<< HEAD
      filters.push({ tenantId: studentTenantId, status: 'PUBLISHED' });
      filters.push({
        OR: [
          ...(allowedCourseIds.size ? [{ courseId: { in: [...allowedCourseIds] } }] : []),
          ...(allowedTeacherIds.size ? [{ teacherId: { in: [...allowedTeacherIds] } }] : []),
        ],
      });
      const quizzes = await prisma.assignment.findMany({
        where: { AND: filters },
        include: {
          course: { select: { id: true, title: true, code: true } },
          submissions: {
            where: { studentId: student.id },
            select: { status: true, marksObtained: true, submittedAt: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      });
      res.status(200).json({
        success: true,
        data: quizzes.map((quiz: any) => formatStudentQuiz(quiz, quiz.submissions?.[0])),
      });
      return;
=======
      const accessConditions: any[] = [];
      if (allowedCourseIds.length > 0) {
        accessConditions.push({ courseId: { in: allowedCourseIds } });
      }
      if (allowedTeacherIds.length > 0) {
        accessConditions.push({
          AND: [{ courseId: null }, { teacherId: { in: allowedTeacherIds } }],
        });
      }

      whereClause.AND = [
        ...(whereClause.AND || []),
        { OR: accessConditions },
      ];
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
    }

    if (user && ['TEACHER', 'ADMIN', 'SUPER_ADMIN'].includes(user.role)) {
      if (user.role !== 'SUPER_ADMIN' && !user.tenantId) {
        res.status(403).json({ success: false, message: 'A tenant is required to manage quizzes.' });
        return;
      }
      if (user.tenantId) filters.push({ tenantId: user.tenantId });
      if (user.role === 'TEACHER') {
        const teacher = await prisma.teacherProfile.findUnique({ where: { userId: user.userId } });
        if (!teacher) {
          res.status(403).json({ success: false, message: 'Teacher profile is required to manage quizzes.' });
          return;
        }
        filters.push({ teacherId: teacher.id });
      }
      const quizzes = await prisma.assignment.findMany({
        where: { AND: filters },
        include: managementSubmissionsInclude,
        orderBy: { createdAt: 'desc' },
      });
      res.status(200).json({ success: true, data: quizzes.map((quiz: any) => formatManagementQuiz(quiz)) });
      return;
    }

    // Guests and other authenticated roles receive published catalog metadata only.
    filters.push({ status: 'PUBLISHED' });
    if (user?.tenantId) filters.push({ tenantId: user.tenantId });
    const quizzes = await prisma.assignment.findMany({
<<<<<<< HEAD
      where: { AND: filters },
=======
      relationLoadStrategy: 'join',
      where: whereClause,
      include: {
        course: { select: { id: true, title: true, code: true } },
        submissions: {
          ...(studentProfileId ? { where: { studentId: studentProfileId } } : {}),
          select: {
            id: true,
            studentId: true,
            status: true,
            marksObtained: true,
            submittedAt: true,
            textContent: true,
            student: {
              select: {
                studentIdNo: true,
                user: { select: { firstName: true, lastName: true, avatarUrl: true } },
              },
            },
          },
          orderBy: { submittedAt: 'desc' },
        },
      },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: quizzes.map((quiz: any) => formatPublicQuiz(quiz)) });
  } catch (error: any) {
    console.error('Error in getQuizzes:', error);
    res.status(500).json({ success: false, message: 'Unable to load quizzes.' });
  }
};

/**
 * 2. Get Single Quiz By ID
 * GET /api/quizzes/:id
 */
export const getQuizById = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = parseQuizId(req.params.id);
    if (!id) {
      res.status(400).json({ success: false, message: 'Invalid quiz ID' });
      return;
    }
    const user = req.user;
    const quiz = await prisma.assignment.findUnique({
      where: { id },
    });

    if (!isQuizRecord(quiz)) {
      res.status(404).json({ success: false, message: 'Quiz not found' });
      return;
    }

<<<<<<< HEAD
    if (user?.role === 'STUDENT') {
      const student = await getStudentProfile(user);
      if (!student) {
        res.status(404).json({ success: false, message: 'Quiz not found' });
=======
    if (user && user.role === 'STUDENT' && studentProfileId) {
      if (quiz.status !== 'PUBLISHED') {
        res.status(404).json({ success: false, message: 'Quiz not found' });
        return;
      }

      const enrollmentOr: any[] = quiz.courseId
        ? [{ courseId: quiz.courseId }]
        : [{ course: { teacherId: quiz.teacherId } }];
      const subOr: any[] = quiz.courseId
        ? [{ package: { courses: { some: { courseId: quiz.courseId } } } }]
        : [{ package: { teacherId: quiz.teacherId } }];

      const [enrollment, activeSub] = await Promise.all([
        prisma.enrollment.findFirst({
          where: { studentId: studentProfileId, OR: enrollmentOr },
          select: { id: true },
        }),
        prisma.packageSubscription.findFirst({
          where: {
            studentId: studentProfileId,
            status: 'ACTIVE',
            endDate: { gte: new Date() },
            OR: subOr,
          },
          select: { id: true },
        }),
      ]);

      if (!enrollment && !activeSub) {
        res.status(403).json({ success: false, message: 'You do not have access to this quiz' });
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
        return;
      }
      if (
        quiz.status !== 'PUBLISHED' ||
        !(await studentHasQuizAccess(student.id, user.tenantId!, quiz))
      ) {
        const sameTenant = quiz.tenantId === user.tenantId;
        res.status(sameTenant ? 403 : 404).json({
          success: false,
          message: sameTenant ? 'You do not have access to this quiz.' : 'Quiz not found',
        });
        return;
      }
      const ownSubmission = await prisma.assignmentSubmission.findUnique({
        where: { assignmentId_studentId: { assignmentId: quiz.id, studentId: student.id } },
        select: { status: true, marksObtained: true, submittedAt: true },
      });
      res.status(200).json({ success: true, data: formatStudentQuiz(quiz, ownSubmission || undefined) });
      return;
    }

    if (user && ['TEACHER', 'ADMIN', 'SUPER_ADMIN'].includes(user.role)) {
      if (!(await canManageQuiz(user, quiz))) {
        res.status(404).json({ success: false, message: 'Quiz not found' });
        return;
      }
      const managedQuiz = await prisma.assignment.findUnique({
        where: { id },
        include: managementSubmissionsInclude,
      });
      res.status(200).json({ success: true, data: formatManagementQuiz(managedQuiz as any) });
      return;
    }

    if (
      quiz.status !== 'PUBLISHED' ||
      (user?.tenantId && quiz.tenantId !== user.tenantId)
    ) {
      res.status(404).json({ success: false, message: 'Quiz not found' });
      return;
    }
    res.status(200).json({ success: true, data: formatPublicQuiz(quiz) });
  } catch (error: any) {
    console.error('Error in getQuizById:', error);
    res.status(500).json({ success: false, message: 'Unable to load quiz.' });
  }
};

/**
 * 3. Create a New Quiz
 * POST /api/quizzes
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const createQuiz = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }
    if (!['TEACHER', 'ADMIN', 'SUPER_ADMIN'].includes(user.role)) {
      res.status(403).json({ success: false, message: 'Forbidden' });
      return;
    }

    const {
      title,
      instructions,
      courseId,
      subjectName,
      durationMinutes = 15,
      allowRetake = false,
      dueDate,
      status = 'published',
      totalMarks,
      questions = [],
      topicName,
      teacherId: requestedTeacherId,
    } = req.body;

    if (typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ success: false, message: 'Quiz title is required' });
      return;
    }
    if (!Array.isArray(questions)) {
      res.status(400).json({ success: false, message: 'Quiz questions must be an array.' });
      return;
    }

    const numericDuration = Number(durationMinutes);
    if (!Number.isFinite(numericDuration) || numericDuration <= 0 || numericDuration > 600) {
      res.status(400).json({ success: false, message: 'Quiz durationMinutes must be a positive number (1-600 minutes).' });
      return;
    }

    const tenantScope = await resolveTenantMutationScope(req, res);
    if (!tenantScope) return;
    const { tenantId } = tenantScope;

    let teacher;
    if (user.role === 'SUPER_ADMIN' && user.tenantId !== tenantId) {
      const selectedTeacherId = parseQuizId(requestedTeacherId);
      if (!selectedTeacherId) {
        res.status(400).json({ success: false, message: 'Select a teacher belonging to the selected organization.' });
        return;
      }
      teacher = await prisma.teacherProfile.findFirst({
        where: { id: selectedTeacherId, user: { tenantId } },
      });
    } else {
      if (user.tenantId !== tenantId) {
        res.status(403).json({ success: false, message: 'Not authorized for this organization.' });
        return;
      }
      teacher = await getOrCreateTeacherProfile(user.userId);
    }
    if (!teacher) {
      res.status(404).json({ success: false, message: 'Teacher profile not found' });
      return;
    }

    let finalCourseId: string | null = null;
    let resolvedSubject = subjectName;

    if (courseId !== undefined && courseId !== null && courseId !== '') {
      const requestedCourseId = parseQuizId(courseId);
      if (!requestedCourseId) {
        res.status(400).json({ success: false, message: 'Invalid course ID' });
        return;
      }
      const course = await prisma.course.findUnique({ where: { id: requestedCourseId } });
      if (!course || course.tenantId !== tenantId) {
        res.status(404).json({ success: false, message: 'Course not found' });
        return;
      }
      if (user.role === 'TEACHER' && course.teacherId !== teacher.id) {
        res.status(403).json({ success: false, message: 'You cannot create a quiz for this course.' });
        return;
      }
      finalCourseId = course.id;
      if (!resolvedSubject) resolvedSubject = course.title;
    }

    const calculatedMarks =
      Number(totalMarks) ||
      questions.reduce((sum: number, q: any) => sum + (Number(q?.marks) || 10), 0) || 100;

    const metadataJson = JSON.stringify({
      durationMinutes: Number(durationMinutes) || 15,
      allowRetake: Boolean(allowRetake),
      questions: Array.isArray(questions) ? questions : [],
      topicName: topicName ? String(topicName).trim() : undefined,
    });

    let parsedDueDate: Date | null = null;
    if (dueDate) {
      const d = new Date(dueDate);
      if (!isNaN(d.getTime())) parsedDueDate = d;
    }

    const quiz = await prisma.assignment.create({
      data: {
        tenantId,
        teacherId: teacher.id,
        courseId: finalCourseId,
        subjectName: resolvedSubject || 'Combined Mathematics',
        title: title.trim(),
        instructions:
          instructions?.trim() || 'Answer all questions within the allocated time limit.',
        topicName: 'ONLINE_QUIZ',
        dueDate: parsedDueDate,
        maxMarks: calculatedMarks,
        status: status === 'draft' ? 'DRAFT' : 'PUBLISHED',
        attachmentName: 'QUIZ_CONFIG',
        attachmentUrl: metadataJson,
      },
      include: {
        course: { select: { id: true, title: true, code: true } },
        submissions: true,
      },
    });

    res.status(201).json({
      success: true,
      message: 'Quiz created successfully',
      data: formatManagementQuiz(quiz),
    });
  } catch (error: any) {
    console.error('Error in createQuiz:', error);
    res.status(500).json({ success: false, message: 'Unable to create quiz.' });
  }
};

/**
 * 4. Update an Existing Quiz
 * PUT /api/quizzes/:id
 */
export const updateQuiz = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }
    const id = parseQuizId(req.params.id);
    if (!id) {
      res.status(400).json({ success: false, message: 'Invalid quiz ID' });
      return;
    }
    const {
      title,
      instructions,
      courseId,
      subjectName,
      durationMinutes,
      allowRetake,
      dueDate,
      status,
      totalMarks,
      questions,
      topicName,
    } = req.body;

    const existing = await prisma.assignment.findUnique({ where: { id } });
    if (!isQuizRecord(existing) || !(await canManageQuiz(user, existing))) {
      res.status(404).json({ success: false, message: 'Quiz not found' });
      return;
    }

    if (title !== undefined && (typeof title !== 'string' || !title.trim())) {
      res.status(400).json({ success: false, message: 'Quiz title is required' });
      return;
    }
    if (questions !== undefined && !Array.isArray(questions)) {
      res.status(400).json({ success: false, message: 'Quiz questions must be an array.' });
      return;
    }
    const existingMeta = parseQuizMetadata(existing.attachmentUrl);

    const updatedQuestions = questions !== undefined ? questions : existingMeta.questions || [];
    const updatedDuration =
      durationMinutes !== undefined ? Number(durationMinutes) : existingMeta.durationMinutes || 15;
    if (!Number.isFinite(updatedDuration) || updatedDuration <= 0 || updatedDuration > 600) {
      res.status(400).json({ success: false, message: 'Quiz durationMinutes must be a positive number (1-600 minutes).' });
      return;
    }
    const updatedAllowRetake =
      allowRetake !== undefined
        ? Boolean(allowRetake)
        : existingMeta.allowRetake === true;
    const updatedTopicName =
      topicName !== undefined
        ? (topicName ? String(topicName).trim() : '')
        : existingMeta.topicName;

    const metadataJson = JSON.stringify({
      durationMinutes: updatedDuration,
      allowRetake: updatedAllowRetake,
      questions: updatedQuestions,
      topicName: updatedTopicName,
    });

    const updateData: any = {
      attachmentUrl: metadataJson,
    };

    if (title !== undefined) updateData.title = title.trim();
    if (instructions !== undefined) updateData.instructions = instructions.trim();
    if (courseId !== undefined) {
      if (courseId === null || courseId === '') {
        updateData.courseId = null;
      } else {
        const requestedCourseId = parseQuizId(courseId);
        if (!requestedCourseId) {
          res.status(400).json({ success: false, message: 'Invalid course ID' });
          return;
        }
        const course = await prisma.course.findUnique({ where: { id: requestedCourseId } });
        if (!course || course.tenantId !== existing.tenantId) {
          res.status(404).json({ success: false, message: 'Course not found' });
          return;
        }
        if (user.role === 'TEACHER' && course.teacherId !== existing.teacherId) {
          res.status(403).json({ success: false, message: 'You cannot move this quiz to that course.' });
          return;
        }
        updateData.courseId = course.id;
      }
    }
    if (subjectName !== undefined) updateData.subjectName = subjectName;
    if (status !== undefined) updateData.status = status === 'draft' ? 'DRAFT' : 'PUBLISHED';
    if (totalMarks !== undefined) {
      updateData.maxMarks = Number(totalMarks);
    } else if (questions !== undefined) {
      updateData.maxMarks = updatedQuestions.reduce(
        (sum: number, q: any) => sum + (Number(q.marks) || 10),
        0
      );
    }

    if (dueDate !== undefined) {
      const d = new Date(dueDate);
      updateData.dueDate = !isNaN(d.getTime()) ? d : null;
    }

    const updated = await prisma.assignment.update({
      where: { id },
      data: updateData,
      include: {
        course: { select: { id: true, title: true, code: true } },
        submissions: {
          include: {
            student: {
              include: {
                user: { select: { firstName: true, lastName: true, avatarUrl: true } },
              },
            },
          },
        },
      },
    });

    res.status(200).json({
      success: true,
      message: 'Quiz updated successfully',
      data: formatManagementQuiz(updated),
    });
  } catch (error: any) {
    console.error('Error in updateQuiz:', error);
    res.status(500).json({ success: false, message: 'Unable to update quiz.' });
  }
};

/**
 * 5. Delete a Quiz
 * DELETE /api/quizzes/:id
 */
export const deleteQuiz = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }
    const id = parseQuizId(req.params.id);
    if (!id) {
      res.status(400).json({ success: false, message: 'Invalid quiz ID' });
      return;
    }
    const existing = await prisma.assignment.findUnique({ where: { id } });

    if (!isQuizRecord(existing) || !(await canManageQuiz(user, existing))) {
      res.status(404).json({ success: false, message: 'Quiz not found' });
      return;
    }

    await prisma.assignment.delete({ where: { id } });
    res.status(200).json({ success: true, message: 'Quiz deleted successfully' });
  } catch (error: any) {
    console.error('Error in deleteQuiz:', error);
    res.status(500).json({ success: false, message: 'Unable to delete quiz.' });
  }
};

/**
 * 6. Submit a Student Quiz Attempt & Auto-Grade
 * POST /api/quizzes/:id/attempt
 */
export const submitQuizAttempt = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const user = req.user;
    if (!user || user.role !== 'STUDENT') {
      res.status(user ? 403 : 401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = parseQuizId(req.params.id);
    if (!id) {
      res.status(400).json({ success: false, message: 'Invalid quiz ID' });
      return;
    }

    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    if (
      ['studentId', 'studentProfileId', 'submissionId', 'tenantId'].some((key) =>
        Object.prototype.hasOwnProperty.call(body, key)
      )
    ) {
      res.status(400).json({ success: false, message: 'Attempt ownership is determined by the authenticated account.' });
      return;
    }
    const answers = body.answers;
    const timeSpentSeconds = body.timeSpentSeconds === undefined ? 0 : Number(body.timeSpentSeconds);
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
      res.status(400).json({ success: false, message: 'Answers must be provided as a question-answer object.' });
      return;
    }
    if (!Number.isFinite(timeSpentSeconds) || timeSpentSeconds < 0 || timeSpentSeconds > 86_400) {
      res.status(400).json({ success: false, message: 'Invalid quiz time value.' });
      return;
    }

    const student = await getStudentProfile(user);
    if (!student) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

    const quiz = await prisma.assignment.findUnique({
      where: { id },
    });

    if (
<<<<<<< HEAD
      !isQuizRecord(quiz) ||
      quiz.tenantId !== user.tenantId
=======
      !quiz ||
      quiz.topicName !== 'ONLINE_QUIZ' ||
      (user.role !== 'STUDENT' && user.tenantId && quiz.tenantId !== user.tenantId)
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
    ) {
      res.status(404).json({ success: false, message: 'Quiz not found' });
      return;
    }
<<<<<<< HEAD
    if (quiz.status !== 'PUBLISHED') {
      res.status(404).json({ success: false, message: 'Quiz not found' });
      return;
=======

    if (user.role === 'STUDENT') {
      const studentCheck = await getOrCreateStudentProfile(user.userId);
      const enrollmentOr: any[] = quiz.courseId
        ? [{ courseId: quiz.courseId }]
        : [{ course: { teacherId: quiz.teacherId } }];
      const subOr: any[] = quiz.courseId
        ? [{ package: { courses: { some: { courseId: quiz.courseId } } } }]
        : [{ package: { teacherId: quiz.teacherId } }];
      const [enrollment, activeSub] = await Promise.all([
        prisma.enrollment.findFirst({
          where: { studentId: studentCheck.id, OR: enrollmentOr },
          select: { id: true },
        }),
        prisma.packageSubscription.findFirst({
          where: {
            studentId: studentCheck.id,
            status: 'ACTIVE',
            endDate: { gte: new Date() },
            OR: subOr,
          },
          select: { id: true },
        }),
      ]);
      if (!enrollment && !activeSub) {
        res.status(403).json({ success: false, message: 'You do not have access to this quiz' });
        return;
      }
    }

    const actualQuizId = quiz.id;

    let parsedMeta: any = {};
    try {
      if (quiz.attachmentUrl) {
        parsedMeta = JSON.parse(quiz.attachmentUrl);
      }
    } catch (e) {
      parsedMeta = {};
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
    }

    if (!(await studentHasQuizAccess(student.id, user.tenantId!, quiz))) {
      res.status(403).json({ success: false, message: 'You do not have access to this quiz.' });
      return;
    }

    const parsedMeta = parseQuizMetadata(quiz.attachmentUrl);
    const questions: any[] = Array.isArray(parsedMeta.questions) ? parsedMeta.questions : [];
    const questionIds = new Set(questions.map((question) => question?.id).filter((questionId) => typeof questionId === 'string'));
    const answerEntries = Object.entries(answers as Record<string, unknown>);
    if (answerEntries.some(([questionId]) => !questionIds.has(questionId))) {
      res.status(400).json({ success: false, message: 'An answer references an invalid question.' });
      return;
    }
    if (
      answerEntries.some(([, answer]) =>
        Array.isArray(answer)
          ? answer.some((value) => !['string', 'number'].includes(typeof value))
          : !['string', 'number', 'boolean'].includes(typeof answer)
      )
    ) {
      res.status(400).json({ success: false, message: 'Quiz answers contain an invalid value.' });
      return;
    }

    // Correct answers and marks are taken only from the persisted quiz definition.
    let score = 0;
    questions.forEach((q) => {
      const studentAns = (answers as Record<string, any>)[q.id];
      if (studentAns !== undefined && studentAns !== null && studentAns !== '') {
        const marks = Number(q.marks) || 10;
        if (q.type === 'short_answer' || q.type === 'numerical') {
          if (
            String(studentAns).trim().toLowerCase() ===
            String(q.correctAnswer).trim().toLowerCase()
          ) {
            score += marks;
          }
        } else if (q.type === 'multi_select') {
          const correctArr = Array.isArray(q.correctAnswer)
            ? q.correctAnswer.map(String).sort()
            : [String(q.correctAnswer)];
          const studentArr = Array.isArray(studentAns)
            ? (studentAns as any[]).map(String).sort()
            : [String(studentAns)];
          if (
            studentArr.length === correctArr.length &&
            studentArr.every((v, i) => v === correctArr[i])
          ) {
            score += marks;
          }
        } else {
          if (String(studentAns) === String(q.correctAnswer)) {
            score += marks;
          }
        }
      }
    });

    const totalMarks = Number(quiz.maxMarks) || questions.length * 10;
    const percentage = totalMarks > 0 ? Math.round((score / totalMarks) * 100) : 0;

    let grade: 'A' | 'B' | 'C' | 'S' | 'F' = 'F';
    if (percentage >= 75) grade = 'A';
    else if (percentage >= 65) grade = 'B';
    else if (percentage >= 50) grade = 'C';
    else if (percentage >= 35) grade = 'S';

    const existingSubmission = await prisma.assignmentSubmission.findUnique({
      where: {
        assignmentId_studentId: {
          assignmentId: quiz.id,
          studentId: student.id,
        },
      },
    });

    if (existingSubmission && !parsedMeta.allowRetake) {
      res.status(403).json({
        success: false,
        message: 'Retakes are not allowed for this quiz by your tutor.',
      });
      return;
    }

    const submissionData = {
      marksObtained: score,
      status: 'RESULT_RELEASED' as const,
      textContent: JSON.stringify({ answers, timeSpentSeconds, percentage, grade }),
      submittedAt: new Date(),
    };

    const submission = await prisma.assignmentSubmission.upsert({
      where: {
        assignmentId_studentId: {
          assignmentId: quiz.id,
          studentId: student.id,
        },
      },
      create: {
        assignmentId: quiz.id,
        studentId: student.id,
        ...submissionData,
      },
      update: {
        ...submissionData,
      },
    });

    res.status(200).json({
      success: true,
      message: 'Quiz attempt evaluated and saved successfully',
      data: {
        submissionId: submission.id,
        score,
        totalMarks,
        percentage,
        grade,
      },
    });
  } catch (error: any) {
    console.error('Error submitting quiz attempt:', error);
    res.status(500).json({ success: false, message: 'Unable to submit quiz attempt.' });
  }
};

/** Deadline mutation shares the assignment controller but receives quiz-specific ownership checks first. */
export const extendQuizDeadline = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const user = req.user;
    const id = parseQuizId(req.params.id);
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }
    if (!id) {
      res.status(400).json({ success: false, message: 'Invalid quiz ID' });
      return;
    }
    const quiz = await prisma.assignment.findUnique({ where: { id } });
    if (!isQuizRecord(quiz) || !(await canManageQuiz(user, quiz))) {
      res.status(404).json({ success: false, message: 'Quiz not found' });
      return;
    }

    const { extensionHours, newDueDate } = req.body || {};
    let finalDueDate: Date;
    if (newDueDate) {
      finalDueDate = new Date(newDueDate);
      if (Number.isNaN(finalDueDate.getTime())) {
        res.status(400).json({ success: false, message: 'Invalid newDueDate format' });
        return;
      }
    } else if (extensionHours !== undefined && Number.isFinite(Number(extensionHours)) && Number(extensionHours) > 0) {
      const baseTime = quiz.dueDate && new Date(quiz.dueDate) > new Date()
        ? new Date(quiz.dueDate).getTime()
        : Date.now();
      finalDueDate = new Date(baseTime + Number(extensionHours) * 60 * 60 * 1000);
    } else {
      res.status(400).json({ success: false, message: 'Please provide extensionHours or newDueDate' });
      return;
    }

    const updated = await prisma.assignment.update({
      where: { id },
      data: { dueDate: finalDueDate },
    });
    res.status(200).json({
      success: true,
      message: `Deadline extended successfully to ${finalDueDate.toISOString()}`,
      data: formatManagementQuiz(updated as any),
    });
  } catch (error) {
    console.error('Error extending quiz deadline:', error);
    res.status(500).json({ success: false, message: 'Unable to extend quiz deadline.' });
  }
};
