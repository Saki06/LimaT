import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { resolveTenantMutationScope } from '../utils/tenantAccess';

class AcademicError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
class ResponseAlreadySent extends Error {}

type Work = (req: AuthenticatedRequest, tenantId: string) => Promise<unknown>;

async function execute(req: Request, res: Response, work: Work): Promise<void> {
  try {
    const authenticated = req as AuthenticatedRequest;
    const selected = await resolveTenantMutationScope(req, res);
    if (!selected) throw new ResponseAlreadySent();
    const data = await work(authenticated, selected.tenantId);
    res.status(200).json({ success: true, data });
  } catch (error: any) {
    if (error instanceof ResponseAlreadySent || res.headersSent) return;
    if (error instanceof AcademicError) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    if (error?.code === 'P2002') {
      res.status(409).json({ success: false, message: 'A matching academic record already exists.' });
      return;
    }
    if (error?.code === 'P2003' || error?.code === 'P2025') {
      res.status(400).json({ success: false, message: 'The referenced academic record is invalid.' });
      return;
    }
    console.error('Academic request failed:', error);
    res.status(500).json({ success: false, message: 'The academic request could not be completed.' });
  }
}

function bad(status: number, message: string): never { throw new AcademicError(status, message); }
function id(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 128) bad(400, 'A valid record ID is required.');
  return value.trim();
}
function text(value: unknown, label: string, max = 120): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) bad(400, `${label} is required.`);
  return value.trim();
}
function date(value: unknown, label: string): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) bad(400, `${label} must be a date in YYYY-MM-DD format.`);
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) bad(400, `${label} is invalid.`);
  return parsed;
}
function dateTime(value: unknown, label: string): Date {
  if (typeof value !== 'string' || value.length > 64) bad(400, `${label} must be a valid date and time.`);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) bad(400, `${label} must be a valid date and time.`);
  return parsed;
}
function finite(value: unknown, label: string, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < min || n > max) bad(400, `${label} must be between ${min} and ${max}.`);
  return n;
}
function integer(value: unknown, label: string, min: number, max: number): number {
  const n = finite(value, label, min, max);
  if (!Number.isInteger(n)) bad(400, `${label} must be a whole number.`);
  return n;
}
function pageArgs(req: Request) {
  const page = Math.max(1, Math.min(100000, Number(req.query.page) || 1));
  const pageSize = Math.max(1, Math.min(100, Number(req.query.pageSize) || 25));
  return { skip: (page - 1) * pageSize, take: pageSize, page, pageSize };
}
function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}
function minutesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

async function assertNoTimetableConflict(input: {
  tenantId: string; academicYearId: string; termId: string | null; dayOfWeek: number;
  startMinute: number; endMinute: number; sectionId: string; teacherId: string;
  room: string | null; effectiveFrom: Date | null; effectiveUntil: Date | null;
  excludeId?: string;
}, db: any) {
  const entries = await db.timetableEntry.findMany({ where: {
    tenantId: input.tenantId,
    academicYearId: input.academicYearId,
    isActive: true,
    ...(input.termId ? { OR: [{ termId: input.termId }, { termId: null }] } : {}),
    dayOfWeek: input.dayOfWeek,
    ...(input.excludeId ? { id: { not: input.excludeId } } : {}),
  } });
  const conflicting = entries.some((entry: any) => {
    const dateConflict = (!input.effectiveFrom || !entry.effectiveUntil || input.effectiveFrom <= entry.effectiveUntil)
      && (!input.effectiveUntil || !entry.effectiveFrom || entry.effectiveFrom <= input.effectiveUntil);
    return dateConflict && minutesOverlap(input.startMinute, input.endMinute, entry.startMinute, entry.endMinute)
      && (entry.sectionId === input.sectionId || entry.teacherId === input.teacherId
        || (!!input.room && entry.room?.toLocaleLowerCase() === input.room.toLocaleLowerCase()));
  });
  if (conflicting) bad(409, 'This timetable slot conflicts with the class, teacher, or room schedule.');
}

async function tenantProfile(model: 'studentProfile' | 'teacherProfile' | 'parentProfile', req: AuthenticatedRequest, tenantId: string) {
  const profile = await (prisma[model] as any).findFirst({
    where: { userId: req.user?.userId, user: { tenantId, role: model === 'studentProfile' ? 'STUDENT' : model === 'teacherProfile' ? 'TEACHER' : 'PARENT' } },
    select: { id: true },
  });
  if (!profile) bad(403, 'The authenticated account has no matching profile in this organization.');
  return profile.id as string;
}

async function requireTeacher(req: AuthenticatedRequest, tenantId: string): Promise<string> {
  if (req.user?.role !== 'TEACHER') bad(403, 'Teacher access is required.');
  return tenantProfile('teacherProfile', req, tenantId);
}
async function requireTenantRecord(model: string, recordId: string, tenantId: string, extra: Record<string, unknown> = {}) {
  const record = await (prisma as any)[model].findFirst({ where: { id: recordId, tenantId, ...extra } });
  if (!record) bad(404, 'Academic record not found in this organization.');
  return record;
}
async function requireTeacherAssignment(classId: string, teacherId: string, tenantId: string) {
  const schoolClass = await prisma.schoolClass.findFirst({
    where: { id: classId, tenantId, OR: [{ classTeacherId: teacherId }, { subjectAssignments: { some: { tenantId, teacherId } } }] },
    select: { id: true },
  });
  if (!schoolClass) bad(403, 'You are not assigned to manage this class.');
}
async function requireAcceptedParentChild(req: AuthenticatedRequest, tenantId: string, studentId: string) {
  const parentId = await tenantProfile('parentProfile', req, tenantId);
  const authorizedStudent = await prisma.studentProfile.findFirst({
    where: {
      id: studentId,
      guardianId: parentId,
      OR: [
        { linkRequests: { some: { parentId, status: 'ACCEPTED' } } },
        {
          user: { tenantId },
          linkRequests: { none: { parentId, status: { in: ['PENDING', 'REJECTED'] } } },
        },
      ],
    },
    select: { id: true },
  });
  if (!authorizedStudent) bad(404, 'No accepted parent-child relationship exists for this student.');
}
function onlyAdminOrSuper(req: AuthenticatedRequest) {
  if (!['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role || '')) bad(403, 'Administrator access is required.');
}

async function checkYearDates(tenantId: string, startDate: Date, endDate: Date, excludeId?: string, db: any = prisma) {
  if (startDate >= endDate) bad(400, 'The academic year start date must be before its end date.');
  const existing = await db.academicYear.findMany({ where: { tenantId, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true, startDate: true, endDate: true } });
  if (existing.some((row: { startDate: Date; endDate: Date }) => overlaps(startDate, endDate, row.startDate, row.endDate))) bad(409, 'Academic years for an organization cannot overlap.');
}
async function checkTermDates(tenantId: string, academicYearId: string, startDate: Date, endDate: Date, excludeId?: string, db: any = prisma) {
  const year = await db.academicYear.findFirst({ where: { id: academicYearId, tenantId } });
  if (!year) bad(404, 'Academic year not found in this organization.');
  if (startDate >= endDate || startDate < year.startDate || endDate > year.endDate) bad(400, 'The term dates must be valid and fall within the academic year.');
  const terms = await db.academicTerm.findMany({ where: { tenantId, academicYearId, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { startDate: true, endDate: true } });
  if (terms.some((row: { startDate: Date; endDate: Date }) => overlaps(startDate, endDate, row.startDate, row.endDate))) bad(409, 'Terms within an academic year cannot overlap.');
}

export const listYears = (req: Request, res: Response) => execute(req, res, async (_actor, tenantId) => {
  onlyAdminOrSuper(_actor);
  const { skip, take, page, pageSize } = pageArgs(req);
  const [data, total] = await Promise.all([
    prisma.academicYear.findMany({ where: { tenantId }, orderBy: { startDate: 'desc' }, skip, take, include: { terms: { orderBy: { startDate: 'asc' } } } }),
    prisma.academicYear.count({ where: { tenantId } }),
  ]);
  return { items: data, page, pageSize, total };
});

export const createYear = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const startDate = date(req.body.startDate, 'Start date');
  const endDate = date(req.body.endDate, 'End date');
  const isActive = req.body.isActive === true;
  return prisma.$transaction(async (tx) => {
    await checkYearDates(tenantId, startDate, endDate, undefined, tx);
    if (isActive) await tx.academicYear.updateMany({ where: { tenantId, isActive: true }, data: { isActive: false } });
    return tx.academicYear.create({ data: { tenantId, name: text(req.body.name, 'Academic year name'), startDate, endDate, isActive } });
  }, { isolationLevel: 'Serializable' });
});

export const updateYear = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const yearId = id(req.params.yearId);
  const current = await requireTenantRecord('academicYear', yearId, tenantId);
  const startDate = req.body.startDate ? date(req.body.startDate, 'Start date') : current.startDate;
  const endDate = req.body.endDate ? date(req.body.endDate, 'End date') : current.endDate;
  return prisma.$transaction(async (tx) => {
    await checkYearDates(tenantId, startDate, endDate, yearId, tx);
    const childTerms = await tx.academicTerm.findMany({ where: { tenantId, academicYearId: yearId }, select: { startDate: true, endDate: true } });
    if (childTerms.some((term) => term.startDate < startDate || term.endDate > endDate)) bad(409, 'The academic year cannot be shortened past an existing term.');
    if (req.body.isActive === true) await tx.academicYear.updateMany({ where: { tenantId, id: { not: yearId }, isActive: true }, data: { isActive: false } });
    return tx.academicYear.update({ where: { id: yearId }, data: { name: req.body.name === undefined ? current.name : text(req.body.name, 'Academic year name'), startDate, endDate, ...(typeof req.body.isActive === 'boolean' ? { isActive: req.body.isActive } : {}) } });
  }, { isolationLevel: 'Serializable' });
});

export const createTerm = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const academicYearId = id(req.params.yearId);
  const startDate = date(req.body.startDate, 'Start date');
  const endDate = date(req.body.endDate, 'End date');
  let gradingScaleId: string | null = null;
  if (req.body.gradingScaleId) {
    gradingScaleId = id(req.body.gradingScaleId);
    await requireTenantRecord('gradingScale', gradingScaleId, tenantId);
  }
  return prisma.$transaction(async (tx) => {
    await checkTermDates(tenantId, academicYearId, startDate, endDate, undefined, tx);
    const isActive = req.body.isActive === true;
    if (isActive) await tx.academicTerm.updateMany({ where: { tenantId, academicYearId, isActive: true }, data: { isActive: false } });
    return tx.academicTerm.create({ data: { tenantId, academicYearId, name: text(req.body.name, 'Term name'), startDate, endDate, isActive, gradingScaleId } });
  }, { isolationLevel: 'Serializable' });
});

export const updateTerm = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const termId = id(req.params.termId);
  const current = await requireTenantRecord('academicTerm', termId, tenantId);
  const startDate = req.body.startDate ? date(req.body.startDate, 'Start date') : current.startDate;
  const endDate = req.body.endDate ? date(req.body.endDate, 'End date') : current.endDate;
  let gradingScaleId = current.gradingScaleId;
  if (req.body.gradingScaleId !== undefined) {
    gradingScaleId = req.body.gradingScaleId === null ? null : id(req.body.gradingScaleId);
    if (gradingScaleId) await requireTenantRecord('gradingScale', gradingScaleId, tenantId);
  }
  return prisma.$transaction(async (tx) => {
    await checkTermDates(tenantId, current.academicYearId, startDate, endDate, termId, tx);
    if (req.body.isActive === true) await tx.academicTerm.updateMany({ where: { tenantId, academicYearId: current.academicYearId, id: { not: termId }, isActive: true }, data: { isActive: false } });
    return tx.academicTerm.update({ where: { id: termId }, data: { name: req.body.name === undefined ? current.name : text(req.body.name, 'Term name'), startDate, endDate, gradingScaleId, ...(typeof req.body.isActive === 'boolean' ? { isActive: req.body.isActive } : {}) } });
  }, { isolationLevel: 'Serializable' });
});

export const listTerms = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const academicYearId = id(req.params.yearId);
  await requireTenantRecord('academicYear', academicYearId, tenantId);
  return prisma.academicTerm.findMany({ where: { tenantId, academicYearId }, orderBy: { startDate: 'asc' }, include: { gradingScale: { include: { bands: true } } } });
});

export const listClasses = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const { skip, take, page, pageSize } = pageArgs(req);
  const where: any = { tenantId, ...(req.query.academicYearId ? { academicYearId: id(req.query.academicYearId) } : {}) };
  const [items, total] = await Promise.all([
    prisma.schoolClass.findMany({ where, orderBy: [{ gradeLevel: 'asc' }, { name: 'asc' }], skip, take, include: { sections: { where: { tenantId } }, subjectAssignments: { where: { tenantId, schoolClass: { tenantId }, subject: { tenantId }, teacher: { user: { tenantId, role: 'TEACHER' } } }, include: { subject: true, teacher: { include: { user: { select: { firstName: true, lastName: true } } } } } }, _count: { select: { studentAssignments: true, subjectAssignments: true } } } }),
    prisma.schoolClass.count({ where }),
  ]);
  return { items, page, pageSize, total };
});

export const createClass = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const academicYearId = id(req.body.academicYearId);
  await requireTenantRecord('academicYear', academicYearId, tenantId);
  const classTeacherId = req.body.classTeacherId ? id(req.body.classTeacherId) : null;
  if (classTeacherId) await requireTenantRecord('teacherProfile', classTeacherId, tenantId, { user: { role: 'TEACHER', tenantId } });
  return prisma.schoolClass.create({ data: { tenantId, academicYearId, name: text(req.body.name, 'Class name'), gradeLevel: text(req.body.gradeLevel, 'Grade level'), classTeacherId } });
});

export const updateClass = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const classId = id(req.params.classId);
  const current = await requireTenantRecord('schoolClass', classId, tenantId);
  const classTeacherId = req.body.classTeacherId === undefined ? current.classTeacherId : req.body.classTeacherId === null ? null : id(req.body.classTeacherId);
  if (classTeacherId) await requireTenantRecord('teacherProfile', classTeacherId, tenantId, { user: { role: 'TEACHER', tenantId } });
  return prisma.schoolClass.update({ where: { id: classId }, data: { name: req.body.name === undefined ? current.name : text(req.body.name, 'Class name'), gradeLevel: req.body.gradeLevel === undefined ? current.gradeLevel : text(req.body.gradeLevel, 'Grade level'), classTeacherId } });
});

export const createSection = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const classId = id(req.params.classId);
  await requireTenantRecord('schoolClass', classId, tenantId);
  return prisma.schoolSection.create({ data: { tenantId, classId, name: text(req.body.name, 'Section name') } });
});

export const createSubject = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const code = text(req.body.code, 'Subject code', 32).toUpperCase();
  return prisma.academicSubject.create({ data: { tenantId, code, name: text(req.body.name, 'Subject name'), description: typeof req.body.description === 'string' ? req.body.description.trim() : null } });
});

export const updateSubject = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const subjectId = id(req.params.subjectId);
  const current = await requireTenantRecord('academicSubject', subjectId, tenantId);
  return prisma.academicSubject.update({ where: { id: subjectId }, data: { code: req.body.code === undefined ? current.code : text(req.body.code, 'Subject code', 32).toUpperCase(), name: req.body.name === undefined ? current.name : text(req.body.name, 'Subject name'), description: req.body.description === undefined ? current.description : typeof req.body.description === 'string' ? req.body.description.trim() : null } });
});

export const createGradingScale = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const bands = req.body.bands;
  if (!Array.isArray(bands) || bands.length === 0 || bands.length > 30) bad(400, 'A grading scale must contain 1 to 30 grade bands.');
  const normalized = bands.map((band: any) => ({ label: text(band.label, 'Grade label', 16), minimumPercent: finite(band.minimumPercent, 'Minimum percentage', 0, 100), maximumPercent: finite(band.maximumPercent, 'Maximum percentage', 0, 100), description: typeof band.description === 'string' ? band.description.trim().slice(0, 200) : null }));
  if (normalized.some((band: any) => band.minimumPercent > band.maximumPercent)) bad(400, 'A grade band minimum cannot exceed its maximum.');
  const sorted = [...normalized].sort((a: any, b: any) => a.minimumPercent - b.minimumPercent);
  if (sorted.some((band: any, index: number) => index > 0 && sorted[index - 1].maximumPercent >= band.minimumPercent)) bad(400, 'Grade bands must not overlap.');
  return prisma.gradingScale.create({ data: { tenantId, name: text(req.body.name, 'Grading scale name'), bands: { create: normalized } }, include: { bands: true } });
});

export const listSubjects = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const { skip, take, page, pageSize } = pageArgs(req);
  const where = { tenantId, ...(req.query.search ? { OR: [{ name: { contains: String(req.query.search).slice(0, 80), mode: 'insensitive' as const } }, { code: { contains: String(req.query.search).slice(0, 32), mode: 'insensitive' as const } }] } : {}) };
  const [items, total] = await Promise.all([prisma.academicSubject.findMany({ where, orderBy: { name: 'asc' }, skip, take }), prisma.academicSubject.count({ where })]);
  return { items, page, pageSize, total };
});

export const assignSubject = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const academicYearId = id(req.body.academicYearId);
  const classId = id(req.body.classId);
  const subjectId = id(req.body.subjectId);
  const teacherId = id(req.body.teacherId);
  await Promise.all([
    requireTenantRecord('academicYear', academicYearId, tenantId),
    requireTenantRecord('schoolClass', classId, tenantId, { academicYearId }),
    requireTenantRecord('academicSubject', subjectId, tenantId),
    requireTenantRecord('teacherProfile', teacherId, tenantId, { user: { tenantId, role: 'TEACHER' } }),
  ]);
  return prisma.classSubjectAssignment.create({ data: { tenantId, academicYearId, classId, subjectId, teacherId }, include: { schoolClass: true, subject: true, teacher: { include: { user: { select: { firstName: true, lastName: true } } } } } });
});

export const assignStudent = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const studentId = id(req.body.studentId);
  const academicYearId = id(req.body.academicYearId);
  const classId = id(req.body.classId);
  const sectionId = id(req.body.sectionId);
  const startDate = date(req.body.startDate || new Date().toISOString().slice(0, 10), 'Start date');
  const [student, year, schoolClass, section] = await Promise.all([
    requireTenantRecord('studentProfile', studentId, tenantId, { user: { tenantId, role: 'STUDENT' } }),
    requireTenantRecord('academicYear', academicYearId, tenantId),
    requireTenantRecord('schoolClass', classId, tenantId, { academicYearId }),
    requireTenantRecord('schoolSection', sectionId, tenantId, { classId }),
  ]);
  void student; void schoolClass; void section;
  if (startDate < year.startDate || startDate > year.endDate) bad(400, 'Student class assignments must fall within the academic year.');
  return prisma.$transaction(async (tx) => {
    const existing = await tx.schoolClassAssignment.findFirst({ where: { tenantId, studentId, academicYearId, endDate: null }, orderBy: { startDate: 'desc' } });
    if (existing && existing.startDate >= startDate) bad(409, 'The new class assignment must start after the current assignment.');
    if (existing) await tx.schoolClassAssignment.update({ where: { id: existing.id }, data: { endDate: new Date(startDate.getTime() - 86400000) } });
    return tx.schoolClassAssignment.create({ data: { tenantId, studentId, academicYearId, classId, sectionId, startDate, assignedById: actor.user!.userId } });
  });
});

export const listStudentClassAssignments = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const where: any = {
    tenantId,
    student: { user: { tenantId, role: 'STUDENT' } },
    academicYear: { tenantId },
    schoolClass: { tenantId },
    section: { tenantId, schoolClass: { tenantId } },
  };
  if (req.query.studentId) {
    const studentId = id(req.query.studentId);
    await requireTenantRecord('studentProfile', studentId, tenantId, { user: { tenantId, role: 'STUDENT' } });
    where.studentId = studentId;
  }
  if (req.query.academicYearId) {
    const academicYearId = id(req.query.academicYearId);
    await requireTenantRecord('academicYear', academicYearId, tenantId);
    where.academicYearId = academicYearId;
  }
  if (req.query.classId) {
    const classId = id(req.query.classId);
    await requireTenantRecord('schoolClass', classId, tenantId);
    where.classId = classId;
  }
  if (req.query.sectionId) {
    const sectionId = id(req.query.sectionId);
    await requireTenantRecord('schoolSection', sectionId, tenantId);
    where.sectionId = sectionId;
  }
  if (req.query.active === 'true') where.endDate = null;
  if (req.query.active === 'false') where.endDate = { not: null };
  const { skip, take, page, pageSize } = pageArgs(req);
  const [items, total] = await Promise.all([
    prisma.schoolClassAssignment.findMany({
      where, orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }], skip, take,
      include: {
        student: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } } },
        academicYear: true, schoolClass: true, section: true,
      },
    }),
    prisma.schoolClassAssignment.count({ where }),
  ]);
  return { items, page, pageSize, total };
});

export const enrollStudentSubject = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const studentId = id(req.body.studentId);
  const classSubjectId = id(req.body.classSubjectId);
  const classSubject = await requireTenantRecord('classSubjectAssignment', classSubjectId, tenantId);
  await requireTenantRecord('studentProfile', studentId, tenantId, { user: { tenantId, role: 'STUDENT' } });
  const classAssignment = await prisma.schoolClassAssignment.findFirst({ where: { tenantId, studentId, classId: classSubject.classId, academicYearId: classSubject.academicYearId, endDate: null } });
  if (!classAssignment) bad(409, 'The student must have an active assignment to the class before subject enrollment.');
  const existing = await prisma.studentSubjectEnrollment.findFirst({ where: { tenantId, studentId, classSubjectId, withdrawnAt: null } });
  if (existing) bad(409, 'The student is already enrolled in this subject.');
  return prisma.studentSubjectEnrollment.create({ data: { tenantId, studentId, classSubjectId, enrolledAt: req.body.enrolledAt ? date(req.body.enrolledAt, 'Enrollment date') : new Date(), assignedById: actor.user!.userId } });
});

export const withdrawStudentSubject = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const enrollmentId = id(req.params.enrollmentId);
  const enrollment = await prisma.studentSubjectEnrollment.findFirst({ where: { id: enrollmentId, tenantId, withdrawnAt: null } });
  if (!enrollment) bad(404, 'Active subject enrollment not found in this organization.');
  const withdrawnAt = req.body.withdrawnAt ? date(req.body.withdrawnAt, 'Withdrawal date') : new Date();
  if (withdrawnAt < enrollment.enrolledAt) bad(400, 'Withdrawal cannot predate subject enrollment.');
  return prisma.studentSubjectEnrollment.update({ where: { id: enrollment.id }, data: { withdrawnAt } });
});

export const getAcademicDirectory = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const { skip, take, page, pageSize } = pageArgs(req);
  const teacherWhere = { user: { tenantId, role: 'TEACHER' as const, isActive: true } };
  const studentWhere = { user: { tenantId, role: 'STUDENT' as const, isActive: true } };
  const [teachers, students, teacherTotal, studentTotal] = await Promise.all([
    prisma.teacherProfile.findMany({ where: teacherWhere, orderBy: { user: { lastName: 'asc' } }, skip, take, select: { id: true, employeeNo: true, user: { select: { firstName: true, lastName: true } } } }),
    prisma.studentProfile.findMany({ where: studentWhere, orderBy: { user: { lastName: 'asc' } }, skip, take, select: { id: true, studentIdNo: true, user: { select: { firstName: true, lastName: true } } } }),
    prisma.teacherProfile.count({ where: teacherWhere }),
    prisma.studentProfile.count({ where: studentWhere }),
  ]);
  return {
    teachers: teachers.map((item) => ({ id: item.id, code: item.employeeNo, name: `${item.user.firstName} ${item.user.lastName}`.trim() })),
    students: students.map((item) => ({ id: item.id, code: item.studentIdNo, name: `${item.user.firstName} ${item.user.lastName}`.trim() })),
    page, pageSize, total: Math.max(teacherTotal, studentTotal), teacherTotal, studentTotal,
  };
});

export const createAttendanceSession = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  const teacherId = await requireTeacher(actor, tenantId);
  const classId = id(req.body.classId);
  const sectionId = id(req.body.sectionId);
  const attendanceDate = date(req.body.attendanceDate, 'Attendance date');
  const records = req.body.records;
  if (!Array.isArray(records) || records.length === 0 || records.length > 300) bad(400, 'Attendance must contain 1 to 300 student records.');
  await requireTeacherAssignment(classId, teacherId, tenantId);
  const [schoolClass, section] = await Promise.all([
    requireTenantRecord('schoolClass', classId, tenantId),
    requireTenantRecord('schoolSection', sectionId, tenantId, { classId }),
  ]);
  void schoolClass; void section;
  let classSubjectId: string | null = null;
  if (req.body.classSubjectId) {
    classSubjectId = id(req.body.classSubjectId);
    await requireTenantRecord('classSubjectAssignment', classSubjectId, tenantId, { classId, teacherId });
  }
  const scopeKey = classSubjectId || 'DAILY';
  const normalized = records.map((record: any) => ({ studentId: id(record.studentId), status: record.status, note: typeof record.note === 'string' ? record.note.trim().slice(0, 500) : null }));
  if (new Set(normalized.map((r: any) => r.studentId)).size !== normalized.length) bad(400, 'Duplicate students were supplied for attendance.');
  if (normalized.some((r: any) => !['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'].includes(r.status))) bad(400, 'Attendance status is invalid.');
  const assignedStudents = await prisma.schoolClassAssignment.findMany({ where: { tenantId, classId, sectionId, startDate: { lte: attendanceDate }, OR: [{ endDate: null }, { endDate: { gte: attendanceDate } }], student: { user: { tenantId, role: 'STUDENT' } } }, select: { studentId: true } });
  let allowed = new Set(assignedStudents.map((r) => r.studentId));
  if (classSubjectId) {
    const subjectEnrollments = await prisma.studentSubjectEnrollment.findMany({ where: { tenantId, classSubjectId, enrolledAt: { lte: attendanceDate }, OR: [{ withdrawnAt: null }, { withdrawnAt: { gte: attendanceDate } }], student: { user: { tenantId, role: 'STUDENT' } } }, select: { studentId: true } });
    if (subjectEnrollments.length > 0) {
      const enrolledIds = new Set(subjectEnrollments.map((r) => r.studentId));
      allowed = new Set([...allowed].filter((studentId) => enrolledIds.has(studentId)));
    }
  }
  if (normalized.some((r: any) => !allowed.has(r.studentId)) || normalized.length !== allowed.size) bad(400, 'Attendance must contain exactly the students assigned to this class and section on that date.');
  return prisma.$transaction(async (tx) => tx.schoolAttendanceSession.create({
    data: { tenantId, classId, sectionId, classSubjectId, attendanceDate, scopeKey, status: 'SUBMITTED', submittedByTeacherId: teacherId, submittedAt: new Date(), records: { create: normalized.map((r: any) => ({ tenantId, studentId: r.studentId, status: r.status, note: r.note })) } },
    include: { records: true },
  }));
});

export const correctAttendance = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const recordId = id(req.params.recordId);
  const nextStatus = req.body.status;
  if (!['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'].includes(nextStatus)) bad(400, 'Attendance status is invalid.');
  const reason = text(req.body.reason, 'Correction reason', 500);
  const record = await prisma.schoolAttendanceRecord.findFirst({ where: { id: recordId, tenantId, student: { user: { tenantId, role: 'STUDENT' } }, session: { tenantId, schoolClass: { tenantId }, section: { tenantId, schoolClass: { tenantId } } } } });
  if (!record) bad(404, 'Attendance record not found in this organization.');
  if (record.status === nextStatus) return record;
  return prisma.$transaction(async (tx) => {
    await tx.schoolAttendanceCorrection.create({ data: { tenantId, attendanceRecordId: record.id, changedByUserId: actor.user!.userId, previousStatus: record.status, newStatus: nextStatus, reason } });
    return tx.schoolAttendanceRecord.update({ where: { id: record.id }, data: { status: nextStatus, correctedAt: new Date(), correctedById: actor.user!.userId } });
  });
});

export const listAttendanceRecords = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const sessionWhere: any = { tenantId, status: 'SUBMITTED', schoolClass: { tenantId }, section: { tenantId, schoolClass: { tenantId } } };
  if (req.query.classId) {
    const classId = id(req.query.classId);
    await requireTenantRecord('schoolClass', classId, tenantId);
    sessionWhere.classId = classId;
  }
  if (req.query.sectionId) {
    const sectionId = id(req.query.sectionId);
    await requireTenantRecord('schoolSection', sectionId, tenantId);
    sessionWhere.sectionId = sectionId;
  }
  if (req.query.date) sessionWhere.attendanceDate = date(req.query.date, 'Attendance date');
  if (req.query.from || req.query.to) {
    const fromDate = req.query.from ? date(req.query.from, 'Start date') : undefined;
    const toDate = req.query.to ? date(req.query.to, 'End date') : undefined;
    if (fromDate && toDate && fromDate > toDate) bad(400, 'Attendance date range is invalid.');
    sessionWhere.attendanceDate = {
      ...(fromDate ? { gte: fromDate } : {}),
      ...(toDate ? { lte: toDate } : {}),
    };
  }
  const where: any = { tenantId, student: { user: { tenantId, role: 'STUDENT' } }, session: sessionWhere };
  const { skip, take, page, pageSize } = pageArgs(req);
  const [items, total] = await Promise.all([
    prisma.schoolAttendanceRecord.findMany({
      where, orderBy: [{ session: { attendanceDate: 'desc' } }, { studentId: 'asc' }], skip, take,
      include: {
        student: { include: { user: { select: { firstName: true, lastName: true, email: true } } } },
        session: { include: { schoolClass: true, section: true, classSubject: { include: { subject: true } }, records: false } },
        corrections: { where: { tenantId }, orderBy: { createdAt: 'desc' } },
      },
    }),
    prisma.schoolAttendanceRecord.count({ where }),
  ]);
  return { items, page, pageSize, total };
});

export const getAttendanceCorrections = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const recordId = id(req.params.recordId);
  const record = await prisma.schoolAttendanceRecord.findFirst({
    where: { id: recordId, tenantId, student: { user: { tenantId, role: 'STUDENT' } }, session: { tenantId, schoolClass: { tenantId }, section: { tenantId, schoolClass: { tenantId } } } },
    include: {
      student: { select: { id: true, user: { select: { id: true, firstName: true, lastName: true } } } },
      session: { include: { schoolClass: true, section: true, classSubject: { include: { subject: true } } } },
    },
  });
  if (!record) bad(404, 'Attendance record not found in this organization.');
  const { skip, take, page, pageSize } = pageArgs(req);
  const where = { tenantId, attendanceRecordId: record.id };
  const [items, total] = await Promise.all([
    prisma.schoolAttendanceCorrection.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
    prisma.schoolAttendanceCorrection.count({ where }),
  ]);
  const actorIds = [...new Set(items.map((item) => item.changedByUserId))];
  const actors = actorIds.length ? await prisma.user.findMany({ where: { id: { in: actorIds }, OR: [{ tenantId }, { role: 'SUPER_ADMIN' }] }, select: { id: true, firstName: true, lastName: true, role: true } }) : [];
  const actorById = new Map(actors.map((user) => [user.id, user]));
  return {
    record: { id: record.id, status: record.status, student: record.student, session: record.session },
    items: items.map((item) => ({ ...item, changedBy: actorById.get(item.changedByUserId) || null })),
    page, pageSize, total,
  };
});

export const getMyAttendance = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  let studentId: string;
  if (actor.user?.role === 'STUDENT') studentId = await tenantProfile('studentProfile', actor, tenantId);
  else if (actor.user?.role === 'PARENT') {
    studentId = id(req.query.studentId);
    await requireAcceptedParentChild(actor, tenantId, studentId);
  } else bad(403, 'Student or accepted parent access is required.');
  const { skip, take, page, pageSize } = pageArgs(req);
  const session: any = { status: 'SUBMITTED' };
  let year: any = null;
  let term: any = null;
  if (req.query.academicYearId) {
    year = await prisma.academicYear.findUnique({ where: { id: id(req.query.academicYearId) } });
    if (!year) bad(404, 'Academic year was not found.');
    session.schoolClass = { academicYearId: year.id };
  }
  if (req.query.termId) {
    term = await prisma.academicTerm.findUnique({ where: { id: id(req.query.termId) } });
    if (!term) bad(404, 'Academic term was not found.');
    if (year && year.id !== term.academicYearId) bad(400, 'The selected term does not belong to the selected academic year.');
    year = year || await prisma.academicYear.findUnique({ where: { id: term.academicYearId } });
    if (!year) bad(404, 'Academic year was not found.');
    session.schoolClass = { academicYearId: year.id };
  }
  const lower = req.query.from ? date(req.query.from, 'Start date') : term?.startDate || year?.startDate;
  const upper = req.query.to ? date(req.query.to, 'End date') : term?.endDate || year?.endDate;
  if (lower && upper && lower > upper) bad(400, 'Attendance date range is invalid.');
  if (req.query.date) session.attendanceDate = date(req.query.date, 'Attendance date');
  else if (lower || upper) session.attendanceDate = { ...(lower ? { gte: lower } : {}), ...(upper ? { lte: upper } : {}) };
  const where: any = { studentId, student: { user: { role: 'STUDENT' } }, session };
  const [records, total, summaryRows] = await Promise.all([
    prisma.schoolAttendanceRecord.findMany({ where, orderBy: { session: { attendanceDate: 'desc' } }, skip, take, include: { session: { include: { schoolClass: true, section: true, classSubject: { include: { subject: true } } } } } }),
    prisma.schoolAttendanceRecord.count({ where }),
    prisma.schoolAttendanceRecord.groupBy({ by: ['status'], where, _count: { _all: true } }),
  ]);
  const counts = Object.fromEntries(summaryRows.map((row) => [row.status, row._count._all]));
  return { items: records, summary: counts, page, pageSize, total };
});

export const createTimetableEntry = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const academicYearId = id(req.body.academicYearId);
  const classId = id(req.body.classId);
  const sectionId = id(req.body.sectionId);
  const classSubjectId = id(req.body.classSubjectId);
  const classSubject = await requireTenantRecord('classSubjectAssignment', classSubjectId, tenantId, { classId, academicYearId });
  const dayOfWeek = integer(req.body.dayOfWeek, 'Day of week', 0, 6);
  const startMinute = integer(req.body.startMinute, 'Start time', 0, 1439);
  const endMinute = integer(req.body.endMinute, 'End time', 1, 1440);
  if (endMinute <= startMinute) bad(400, 'Timetable end time must follow the start time.');
  await requireTenantRecord('schoolSection', sectionId, tenantId, { classId });
  await requireTenantRecord('schoolClass', classId, tenantId, { academicYearId });
  const termId = req.body.termId ? id(req.body.termId) : null;
  if (termId) await requireTenantRecord('academicTerm', termId, tenantId, { academicYearId });
  const effectiveFrom = req.body.effectiveFrom ? date(req.body.effectiveFrom, 'Effective date') : null;
  const effectiveUntil = req.body.effectiveUntil ? date(req.body.effectiveUntil, 'Effective until') : null;
  if (effectiveFrom && effectiveUntil && effectiveFrom > effectiveUntil) bad(400, 'Effective date range is invalid.');
  const academicYear = await requireTenantRecord('academicYear', academicYearId, tenantId);
  let periodStart = academicYear.startDate as Date;
  let periodEnd = academicYear.endDate as Date;
  if (termId) {
    const term = await requireTenantRecord('academicTerm', termId, tenantId, { academicYearId });
    periodStart = term.startDate;
    periodEnd = term.endDate;
  }
  if ((effectiveFrom && (effectiveFrom < periodStart || effectiveFrom > periodEnd)) || (effectiveUntil && (effectiveUntil < periodStart || effectiveUntil > periodEnd))) bad(400, 'Timetable effective dates must fall within the academic period.');
  const room = typeof req.body.room === 'string' && req.body.room.trim() ? req.body.room.trim().slice(0, 100) : null;
  return prisma.$transaction(async (tx) => {
    await assertNoTimetableConflict({ tenantId, academicYearId, termId, dayOfWeek, startMinute, endMinute, sectionId, teacherId: classSubject.teacherId, room, effectiveFrom, effectiveUntil }, tx);
    return tx.timetableEntry.create({ data: { tenantId, academicYearId, termId, classId, sectionId, classSubjectId, teacherId: classSubject.teacherId, dayOfWeek, startMinute, endMinute, room, effectiveFrom, effectiveUntil, isActive: true }, include: { schoolClass: true, section: true, classSubject: { include: { subject: true } }, teacher: { include: { user: { select: { firstName: true, lastName: true } } } } } });
  }, { isolationLevel: 'Serializable' });
});

export const listTimetableEntries = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const where: any = { tenantId, schoolClass: { tenantId }, section: { tenantId, schoolClass: { tenantId } }, classSubject: { tenantId, schoolClass: { tenantId }, subject: { tenantId } }, teacher: { user: { tenantId, role: 'TEACHER' } } };
  const requestedYearId = req.query.academicYearId ? id(req.query.academicYearId) : undefined;
  let requestedClass: any = null;
  if (req.query.academicYearId) {
    await requireTenantRecord('academicYear', requestedYearId!, tenantId);
    where.academicYearId = requestedYearId;
  }
  if (req.query.classId) {
    const classId = id(req.query.classId);
    requestedClass = await requireTenantRecord('schoolClass', classId, tenantId, requestedYearId ? { academicYearId: requestedYearId } : {});
    where.classId = classId;
  }
  if (req.query.sectionId) {
    const sectionId = id(req.query.sectionId);
    const section = await requireTenantRecord('schoolSection', sectionId, tenantId, req.query.classId ? { classId: id(req.query.classId) } : {});
    if (requestedYearId && !requestedClass) requestedClass = await requireTenantRecord('schoolClass', section.classId, tenantId, { academicYearId: requestedYearId });
    where.sectionId = sectionId;
  }
  if (req.query.termId) {
    const termId = id(req.query.termId);
    const expectedYearId = requestedYearId || requestedClass?.academicYearId;
    await requireTenantRecord('academicTerm', termId, tenantId, expectedYearId ? { academicYearId: expectedYearId } : {});
    where.OR = [{ termId }, { termId: null }];
  }
  if (req.query.includeInactive !== 'true') where.isActive = true;
  const { skip, take, page, pageSize } = pageArgs(req);
  const [items, total] = await Promise.all([
    prisma.timetableEntry.findMany({ where, orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }], skip, take, include: { schoolClass: true, section: true, classSubject: { include: { subject: true } }, teacher: { include: { user: { select: { firstName: true, lastName: true } } } } } }),
    prisma.timetableEntry.count({ where }),
  ]);
  return { items, page, pageSize, total };
});

export const updateTimetableEntry = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const entryId = id(req.params.entryId);
  const current = await requireTenantRecord('timetableEntry', entryId, tenantId);
  const academicYearId = req.body.academicYearId === undefined ? current.academicYearId : id(req.body.academicYearId);
  const classId = req.body.classId === undefined ? current.classId : id(req.body.classId);
  const sectionId = req.body.sectionId === undefined ? current.sectionId : id(req.body.sectionId);
  const classSubjectId = req.body.classSubjectId === undefined ? current.classSubjectId : id(req.body.classSubjectId);
  const termId = req.body.termId === undefined ? current.termId : req.body.termId === null || req.body.termId === '' ? null : id(req.body.termId);
  const [schoolClass, section, year, classSubject] = await Promise.all([
    requireTenantRecord('schoolClass', classId, tenantId, { academicYearId }),
    requireTenantRecord('schoolSection', sectionId, tenantId, { classId }),
    requireTenantRecord('academicYear', academicYearId, tenantId),
    requireTenantRecord('classSubjectAssignment', classSubjectId, tenantId, { classId, academicYearId }),
  ]);
  void schoolClass; void section;
  const term = termId ? await requireTenantRecord('academicTerm', termId, tenantId, { academicYearId }) : null;
  const dayOfWeek = req.body.dayOfWeek === undefined ? current.dayOfWeek : integer(req.body.dayOfWeek, 'Day of week', 0, 6);
  const startMinute = req.body.startMinute === undefined ? current.startMinute : integer(req.body.startMinute, 'Start time', 0, 1439);
  const endMinute = req.body.endMinute === undefined ? current.endMinute : integer(req.body.endMinute, 'End time', 1, 1440);
  if (endMinute <= startMinute) bad(400, 'Timetable end time must follow the start time.');
  const effectiveFrom = req.body.effectiveFrom === undefined ? current.effectiveFrom : req.body.effectiveFrom ? date(req.body.effectiveFrom, 'Effective date') : null;
  const effectiveUntil = req.body.effectiveUntil === undefined ? current.effectiveUntil : req.body.effectiveUntil ? date(req.body.effectiveUntil, 'Effective until') : null;
  if (effectiveFrom && effectiveUntil && effectiveFrom > effectiveUntil) bad(400, 'Effective date range is invalid.');
  const periodStart = term?.startDate || year.startDate;
  const periodEnd = term?.endDate || year.endDate;
  if ((effectiveFrom && (effectiveFrom < periodStart || effectiveFrom > periodEnd)) || (effectiveUntil && (effectiveUntil < periodStart || effectiveUntil > periodEnd))) bad(400, 'Timetable effective dates must fall within the academic period.');
  const room = req.body.room === undefined ? current.room : typeof req.body.room === 'string' && req.body.room.trim() ? req.body.room.trim().slice(0, 100) : null;
  const isActive = typeof req.body.isActive === 'boolean' ? req.body.isActive : current.isActive;
  return prisma.$transaction(async (tx) => {
    if (isActive) await assertNoTimetableConflict({ tenantId, academicYearId, termId, dayOfWeek, startMinute, endMinute, sectionId, teacherId: classSubject.teacherId, room, effectiveFrom, effectiveUntil, excludeId: entryId }, tx);
    return tx.timetableEntry.update({ where: { id: entryId }, data: { academicYearId, termId, classId, sectionId, classSubjectId, teacherId: classSubject.teacherId, dayOfWeek, startMinute, endMinute, room, effectiveFrom, effectiveUntil, isActive }, include: { schoolClass: true, section: true, classSubject: { include: { subject: true } }, teacher: { include: { user: { select: { firstName: true, lastName: true } } } } } });
  }, { isolationLevel: 'Serializable' });
});

export const getAcademicPeriods = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  let studentId: string;
  if (actor.user?.role === 'STUDENT') studentId = await tenantProfile('studentProfile', actor, tenantId);
  else if (actor.user?.role === 'PARENT') {
    studentId = id(req.query.studentId);
    await requireAcceptedParentChild(actor, tenantId, studentId);
  } else bad(403, 'Student or accepted parent access is required.');
  const assignments = await prisma.schoolClassAssignment.findMany({
    where: { studentId },
    orderBy: [{ academicYear: { startDate: 'desc' } }, { startDate: 'desc' }],
    select: {
      id: true, academicYearId: true, classId: true, sectionId: true, startDate: true, endDate: true,
      academicYear: { select: { id: true, name: true, startDate: true, endDate: true, isActive: true, terms: { orderBy: { startDate: 'asc' }, select: { id: true, academicYearId: true, name: true, startDate: true, endDate: true, isActive: true } } } },
      schoolClass: { select: { id: true, name: true, gradeLevel: true } },
      section: { select: { id: true, name: true } },
    },
  });
  const periods = new Map<string, any>();
  for (const assignment of assignments) {
    const period = periods.get(assignment.academicYearId) || { ...assignment.academicYear, classAssignments: [] };
    period.classAssignments.push({ id: assignment.id, classId: assignment.classId, className: assignment.schoolClass.name, gradeLevel: assignment.schoolClass.gradeLevel, sectionId: assignment.sectionId, sectionName: assignment.section.name, startDate: assignment.startDate, endDate: assignment.endDate });
    periods.set(assignment.academicYearId, period);
  }
  return [...periods.values()];
});

export const getMyTimetable = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  const isStudentOrParent = actor.user?.role === 'STUDENT' || actor.user?.role === 'PARENT';
  const where: any = isStudentOrParent
    ? { isActive: true }
    : { tenantId, isActive: true, schoolClass: { tenantId }, section: { tenantId, schoolClass: { tenantId } }, classSubject: { tenantId, schoolClass: { tenantId }, subject: { tenantId } }, teacher: { user: { tenantId, role: 'TEACHER' } } };
  let periodStart: Date | undefined;
  let periodEnd: Date | undefined;
  let requestedYearId: string | undefined;
  if (req.query.academicYearId) {
    requestedYearId = id(req.query.academicYearId);
    const year = isStudentOrParent
      ? await prisma.academicYear.findUnique({ where: { id: requestedYearId } })
      : await requireTenantRecord('academicYear', requestedYearId, tenantId);
    if (!year) bad(404, 'Academic year was not found.');
    periodStart = year.startDate;
    periodEnd = year.endDate;
    if (!year.isActive) delete where.isActive;
  }
  if (req.query.termId) {
    const term = isStudentOrParent
      ? await prisma.academicTerm.findFirst({ where: { id: id(req.query.termId), ...(requestedYearId ? { academicYearId: requestedYearId } : {}) } })
      : await requireTenantRecord('academicTerm', id(req.query.termId), tenantId, requestedYearId ? { academicYearId: requestedYearId } : {});
    if (!term) bad(404, 'Academic term was not found.');
    requestedYearId = term.academicYearId;
    periodStart = term.startDate;
    periodEnd = term.endDate;
    if (!req.query.academicYearId) {
      const year = isStudentOrParent
        ? await prisma.academicYear.findUnique({ where: { id: term.academicYearId } })
        : await requireTenantRecord('academicYear', term.academicYearId, tenantId);
      if (year && !year.isActive) delete where.isActive;
    }
    where.AND = [...(where.AND || []), { OR: [{ termId: term.id }, { termId: null }] }];
  }
  if (isStudentOrParent) {
    const studentId = actor.user?.role === 'STUDENT' ? await tenantProfile('studentProfile', actor, tenantId) : id(req.query.studentId);
    if (actor.user?.role === 'PARENT') await requireAcceptedParentChild(actor, tenantId, studentId);
    const assignmentWhere: any = { studentId, ...(requestedYearId ? { academicYearId: requestedYearId } : { endDate: null }) };
    const assignments = await prisma.schoolClassAssignment.findMany({ where: assignmentWhere, orderBy: { startDate: 'desc' }, select: { sectionId: true } });
    const sectionIds = [...new Set(assignments.map((row) => row.sectionId))];
    if (!sectionIds.length) return { items: [], page: 1, pageSize: pageArgs(req).pageSize, total: 0 };
    where.sectionId = { in: sectionIds };
  } else if (actor.user?.role === 'TEACHER') {
    where.teacherId = await requireTeacher(actor, tenantId);
  } else if (!['ADMIN', 'SUPER_ADMIN'].includes(actor.user?.role || '')) bad(403, 'Academic timetable access is not authorized.');
  if (requestedYearId) where.academicYearId = requestedYearId;
  if (periodStart || periodEnd) {
    where.AND = [...(where.AND || []), { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: periodEnd } }] }, { OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: periodStart } }] }];
  }
  const { skip, take, page, pageSize } = pageArgs(req);
  const [items, total] = await Promise.all([
    prisma.timetableEntry.findMany({ where, orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }], skip, take, include: { schoolClass: true, section: true, classSubject: { include: { subject: true } }, teacher: { include: { user: { select: { firstName: true, lastName: true } } } } } }),
    prisma.timetableEntry.count({ where }),
  ]);
  return { items, page, pageSize, total };
});

export const createAssessment = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  if (!['ADMIN', 'SUPER_ADMIN', 'TEACHER'].includes(actor.user?.role || '')) bad(403, 'Assessment management is not authorized.');
  const termId = id(req.body.termId);
  const classId = id(req.body.classId);
  const classSubjectId = id(req.body.classSubjectId);
  const [term, schoolClass] = await Promise.all([requireTenantRecord('academicTerm', termId, tenantId), requireTenantRecord('schoolClass', classId, tenantId)]);
  if (term.academicYearId !== schoolClass.academicYearId) bad(400, 'The assessment term and class must belong to the same academic year.');
  const teacherId = actor.user?.role === 'TEACHER' ? await requireTeacher(actor, tenantId) : id(req.body.teacherId);
  const classSubject = await requireTenantRecord('classSubjectAssignment', classSubjectId, tenantId, { academicYearId: term.academicYearId, classId, teacherId });
  if (req.body.sectionId) await requireTenantRecord('schoolSection', id(req.body.sectionId), tenantId, { classId });
  const maxMarks = finite(req.body.maxMarks, 'Maximum marks', 0.01, 100000);
  if (actor.user?.role === 'TEACHER' && classSubject.teacherId !== teacherId) bad(403, 'You are not assigned to this subject.');
  const scheduledAt = req.body.scheduledAt ? dateTime(req.body.scheduledAt, 'Assessment date') : null;
  if (scheduledAt && (scheduledAt < term.startDate || scheduledAt > new Date(term.endDate.getTime() + 86400000 - 1))) bad(400, 'The assessment date must fall within the academic term.');
  return prisma.academicAssessment.create({ data: { tenantId, termId, classId, sectionId: req.body.sectionId ? id(req.body.sectionId) : null, classSubjectId, teacherId, title: text(req.body.title, 'Assessment title'), assessmentType: text(req.body.assessmentType, 'Assessment type', 40), scheduledAt, maxMarks, createdById: actor.user!.userId, status: req.body.status === 'SCHEDULED' ? 'SCHEDULED' : 'DRAFT' } });
});

export const updateAssessment = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  if (!['ADMIN', 'SUPER_ADMIN', 'TEACHER'].includes(actor.user?.role || '')) bad(403, 'Assessment management is not authorized.');
  const assessmentId = id(req.params.assessmentId);
  const teacherId = actor.user?.role === 'TEACHER' ? await requireTeacher(actor, tenantId) : undefined;
  const assessment = await prisma.academicAssessment.findFirst({ where: { id: assessmentId, tenantId, ...(teacherId ? { teacherId } : {}) } });
  if (!assessment) bad(404, 'Assessment not found in this organization or teaching assignment.');
  if (!['DRAFT', 'SCHEDULED'].includes(assessment.status)) bad(409, 'Published or completed assessments cannot be rescheduled.');
  const [term, schoolClass] = await Promise.all([
    requireTenantRecord('academicTerm', assessment.termId, tenantId),
    requireTenantRecord('schoolClass', assessment.classId, tenantId),
  ]);
  if (term.academicYearId !== schoolClass.academicYearId) bad(409, 'The assessment academic relationships are inconsistent.');
  await requireTenantRecord('classSubjectAssignment', assessment.classSubjectId, tenantId, { classId: assessment.classId, academicYearId: term.academicYearId, teacherId: assessment.teacherId });
  await requireTenantRecord('teacherProfile', assessment.teacherId, tenantId, { user: { tenantId, role: 'TEACHER' } });
  if (assessment.sectionId) await requireTenantRecord('schoolSection', assessment.sectionId, tenantId, { classId: assessment.classId });
  const title = req.body.title === undefined ? assessment.title : text(req.body.title, 'Assessment title');
  const assessmentType = req.body.assessmentType === undefined ? assessment.assessmentType : text(req.body.assessmentType, 'Assessment type', 40);
  const maxMarks = req.body.maxMarks === undefined ? assessment.maxMarks : finite(req.body.maxMarks, 'Maximum marks', 0.01, 100000);
  const scheduledAt = req.body.scheduledAt === undefined ? assessment.scheduledAt : req.body.scheduledAt === null || req.body.scheduledAt === '' ? null : dateTime(req.body.scheduledAt, 'Assessment date');
  if (scheduledAt && (scheduledAt < term.startDate || scheduledAt > new Date(term.endDate.getTime() + 86400000 - 1))) bad(400, 'The assessment date must fall within the academic term.');
  return prisma.$transaction(async (tx) => {
    const editable = await tx.academicAssessment.findFirst({ where: { id: assessmentId, tenantId, status: { in: ['DRAFT', 'SCHEDULED'] }, ...(teacherId ? { teacherId } : {}) }, select: { id: true, maxMarks: true } });
    if (!editable) bad(409, 'The assessment was published or changed before this update could be saved.');
    if (maxMarks < editable.maxMarks) {
      const invalidMark = await tx.assessmentMark.findFirst({ where: { tenantId, assessmentId, marks: { gt: maxMarks } }, select: { id: true } });
      if (invalidMark) bad(409, 'Maximum marks cannot be reduced below a mark already recorded.');
    }
    const updated = await tx.academicAssessment.updateMany({ where: { id: assessmentId, tenantId, status: { in: ['DRAFT', 'SCHEDULED'] }, ...(teacherId ? { teacherId } : {}) }, data: { title, assessmentType, maxMarks, scheduledAt } });
    if (updated.count !== 1) bad(409, 'The assessment was published or changed before this update could be saved.');
    return tx.academicAssessment.findUnique({ where: { id: assessmentId }, include: { schoolClass: true, section: true, term: true, classSubject: { include: { subject: true } }, teacher: { include: { user: { select: { firstName: true, lastName: true } } } } } });
  }, { isolationLevel: 'Serializable' });
});

export const getAssessmentMarkCorrections = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  if (!['ADMIN', 'SUPER_ADMIN', 'TEACHER'].includes(actor.user?.role || '')) bad(403, 'Assessment correction history is not authorized.');
  const assessmentId = id(req.params.assessmentId);
  const teacherId = actor.user?.role === 'TEACHER' ? await requireTeacher(actor, tenantId) : undefined;
  const assessment = await prisma.academicAssessment.findFirst({
    where: { id: assessmentId, tenantId, ...(teacherId ? { teacherId } : {}), schoolClass: { tenantId }, term: { tenantId }, classSubject: { tenantId, schoolClass: { tenantId }, subject: { tenantId } } },
    include: { schoolClass: true, section: true, term: { include: { academicYear: true } }, classSubject: { include: { subject: true } }, teacher: { include: { user: { select: { firstName: true, lastName: true } } } } },
  });
  if (!assessment) bad(404, 'Assessment not found in this organization or teaching assignment.');
  const { skip, take, page, pageSize } = pageArgs(req);
  const where: any = { tenantId, assessmentMark: { tenantId, assessmentId, assessment: { tenantId }, student: { user: { tenantId, role: 'STUDENT' } } } };
  const [items, total] = await Promise.all([
        prisma.assessmentMarkCorrection.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take, include: { assessmentMark: { include: { student: { select: { id: true, user: { select: { id: true, firstName: true, lastName: true } } } } } } } }),
    prisma.assessmentMarkCorrection.count({ where }),
  ]);
  const actorIds = [...new Set(items.map((item) => item.changedByUserId))];
  const actors = actorIds.length ? await prisma.user.findMany({ where: { id: { in: actorIds }, OR: [{ tenantId }, { role: 'SUPER_ADMIN' }] }, select: { id: true, firstName: true, lastName: true, role: true } }) : [];
  const actorById = new Map(actors.map((user) => [user.id, user]));
  return { assessment, items: items.map((item) => ({ ...item, changedBy: actorById.get(item.changedByUserId) || null })), page, pageSize, total };
});

export const listAssessments = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  const isStudentOrParent = actor.user?.role === 'STUDENT' || actor.user?.role === 'PARENT';
  const where: any = isStudentOrParent
    ? {}
    : {
        tenantId,
        schoolClass: { tenantId },
        term: { tenantId, academicYear: { tenantId } },
        classSubject: { tenantId, schoolClass: { tenantId }, subject: { tenantId }, teacher: { user: { tenantId, role: 'TEACHER' } } },
        teacher: { user: { tenantId, role: 'TEACHER' } },
        OR: [{ sectionId: null }, { section: { tenantId, schoolClass: { tenantId } } }],
      };
  if (actor.user?.role === 'TEACHER') where.teacherId = await requireTeacher(actor, tenantId);
  else if (actor.user?.role === 'STUDENT') {
    const studentId = await tenantProfile('studentProfile', actor, tenantId);
    where.status = { in: ['PUBLISHED', 'COMPLETED'] };
    where.OR = [{ sectionId: null, schoolClass: { studentAssignments: { some: { studentId, endDate: null } } } }, { section: { studentAssignments: { some: { studentId, endDate: null } } } }];
  } else if (actor.user?.role === 'PARENT') {
    const studentId = id(req.query.studentId);
    await requireAcceptedParentChild(actor, tenantId, studentId);
    where.status = { in: ['PUBLISHED', 'COMPLETED'] };
    where.OR = [{ sectionId: null, schoolClass: { studentAssignments: { some: { studentId, endDate: null } } } }, { section: { studentAssignments: { some: { studentId, endDate: null } } } }];
  } else if (!['ADMIN', 'SUPER_ADMIN'].includes(actor.user?.role || '')) bad(403, 'Assessment access is not authorized.');
  if (req.query.termId) where.termId = id(req.query.termId);
  const { skip, take, page, pageSize } = pageArgs(req);
  const [items, total] = await Promise.all([prisma.academicAssessment.findMany({ where, orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'desc' }], skip, take, include: { schoolClass: true, section: true, term: true, classSubject: { include: { subject: true } }, ...(actor.user?.role === 'STUDENT' ? { marks: { where: { student: { userId: actor.user.userId } } } } : actor.user?.role === 'TEACHER' ? { marks: { where: { tenantId }, include: { student: { include: { user: { select: { firstName: true, lastName: true } } } } } } } : {}) } }), prisma.academicAssessment.count({ where })]);
  return { items, page, pageSize, total };
});

export const submitAssessmentMarks = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  const teacherId = await requireTeacher(actor, tenantId);
  const assessmentId = id(req.params.assessmentId);
  const assessment = await prisma.academicAssessment.findFirst({ where: { id: assessmentId, tenantId, teacherId, status: { in: ['DRAFT', 'SCHEDULED'] } } });
  if (!assessment) bad(404, 'An editable assessment assigned to you was not found.');
  const marks = req.body.marks;
  if (!Array.isArray(marks) || marks.length === 0 || marks.length > 300) bad(400, 'Marks must contain 1 to 300 student records.');
  if (new Set(marks.map((row: any) => row?.studentId)).size !== marks.length) bad(400, 'Duplicate students were supplied for marking.');
  const term = await requireTenantRecord('academicTerm', assessment.termId, tenantId);
  await Promise.all([
    requireTenantRecord('schoolClass', assessment.classId, tenantId, { academicYearId: term.academicYearId }),
    requireTenantRecord('classSubjectAssignment', assessment.classSubjectId, tenantId, { classId: assessment.classId, academicYearId: term.academicYearId, teacherId }),
    assessment.sectionId ? requireTenantRecord('schoolSection', assessment.sectionId, tenantId, { classId: assessment.classId }) : Promise.resolve(),
  ]);
  const active = await prisma.schoolClassAssignment.findMany({ where: { tenantId, classId: assessment.classId, ...(assessment.sectionId ? { sectionId: assessment.sectionId } : {}), startDate: { lte: term.endDate }, OR: [{ endDate: null }, { endDate: { gte: term.startDate } }], student: { user: { tenantId, role: 'STUDENT' } } }, select: { studentId: true } });
  const eligible = new Set(active.map((row) => row.studentId));
  const subjectEnrollments = await prisma.studentSubjectEnrollment.findMany({ where: { tenantId, classSubjectId: assessment.classSubjectId, enrolledAt: { lte: term.endDate }, OR: [{ withdrawnAt: null }, { withdrawnAt: { gte: term.startDate } }], student: { user: { tenantId, role: 'STUDENT' } } }, select: { studentId: true } });
  if (subjectEnrollments.length > 0) {
    const enrolledIds = new Set(subjectEnrollments.map((row) => row.studentId));
    for (const studentId of eligible) if (!enrolledIds.has(studentId)) eligible.delete(studentId);
  }
  const normalized = marks.map((row: any) => ({ studentId: id(row.studentId), marks: finite(row.marks, 'Marks', 0, assessment.maxMarks), feedback: typeof row.feedback === 'string' ? row.feedback.trim().slice(0, 2000) : null }));
  if (normalized.some((row: any) => !eligible.has(row.studentId))) bad(400, 'Marks include a student outside the assigned class or section.');
  return prisma.$transaction(async (tx) => {
    const saved = [];
    for (const row of normalized) {
      const existing = await tx.assessmentMark.findFirst({ where: { tenantId, assessmentId, studentId: row.studentId } });
      if (existing && existing.marks !== row.marks) {
        await tx.assessmentMarkCorrection.create({ data: { tenantId, assessmentMarkId: existing.id, changedByUserId: actor.user!.userId, previousMarks: existing.marks, newMarks: row.marks, reason: 'Teacher mark correction before publication' } });
      }
      saved.push(await tx.assessmentMark.upsert({ where: { assessmentId_studentId: { assessmentId, studentId: row.studentId } }, create: { tenantId, assessmentId, studentId: row.studentId, marks: row.marks, feedback: row.feedback, gradedByTeacherId: teacherId }, update: { marks: row.marks, feedback: row.feedback, gradedByTeacherId: teacherId, gradedAt: new Date() } }));
    }
    return saved;
  });
});

export const correctAssessmentMarks = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  if (!['ADMIN', 'SUPER_ADMIN', 'TEACHER'].includes(actor.user?.role || '')) bad(403, 'Assessment mark correction is not authorized.');
  const assessmentId = id(req.params.assessmentId);
  const teacherId = actor.user?.role === 'TEACHER' ? await requireTeacher(actor, tenantId) : undefined;
  const assessment = await prisma.academicAssessment.findFirst({
    where: { id: assessmentId, tenantId, status: { in: ['PUBLISHED', 'COMPLETED'] }, ...(teacherId ? { teacherId } : {}) },
  });
  if (!assessment) bad(404, 'A published assessment assigned to you was not found.');
  const reason = text(req.body.reason, 'Correction reason', 500);
  const rows = req.body.marks;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 300) bad(400, 'Corrections must contain 1 to 300 student marks.');
  if (new Set(rows.map((row: any) => row?.studentId)).size !== rows.length) bad(400, 'Duplicate students were supplied for correction.');
  const [term, classSubject] = await Promise.all([
    requireTenantRecord('academicTerm', assessment.termId, tenantId),
    requireTenantRecord('classSubjectAssignment', assessment.classSubjectId, tenantId, { classId: assessment.classId, teacherId: assessment.teacherId }),
  ]);
  await Promise.all([
    requireTenantRecord('schoolClass', assessment.classId, tenantId, { academicYearId: term.academicYearId }),
    requireTenantRecord('teacherProfile', assessment.teacherId, tenantId, { user: { tenantId, role: 'TEACHER' } }),
    assessment.sectionId ? requireTenantRecord('schoolSection', assessment.sectionId, tenantId, { classId: assessment.classId }) : Promise.resolve(),
  ]);
  void classSubject;
  const normalized = rows.map((row: any) => ({
    studentId: id(row.studentId),
    marks: finite(row.marks, 'Marks', 0, assessment.maxMarks),
    feedback: typeof row.feedback === 'string' ? row.feedback.trim().slice(0, 2000) : null,
  }));
  const activeAssignments = await prisma.schoolClassAssignment.findMany({
    where: { tenantId, academicYearId: term.academicYearId, classId: assessment.classId, ...(assessment.sectionId ? { sectionId: assessment.sectionId } : {}), startDate: { lte: term.endDate }, OR: [{ endDate: null }, { endDate: { gte: term.startDate } }], student: { user: { tenantId, role: 'STUDENT' } } },
    select: { studentId: true },
  });
  const eligible = new Set(activeAssignments.map((assignment) => assignment.studentId));
  const enrollments = await prisma.studentSubjectEnrollment.findMany({ where: { tenantId, classSubjectId: assessment.classSubjectId, enrolledAt: { lte: term.endDate }, OR: [{ withdrawnAt: null }, { withdrawnAt: { gte: term.startDate } }], student: { user: { tenantId, role: 'STUDENT' } } }, select: { studentId: true } });
  if (enrollments.length > 0) {
    const enrolled = new Set(enrollments.map((entry) => entry.studentId));
    for (const studentId of eligible) if (!enrolled.has(studentId)) eligible.delete(studentId);
  }
  if (normalized.some((row: any) => !eligible.has(row.studentId))) bad(400, 'Corrections include a student outside the assigned class, section, or subject.');
  return prisma.$transaction(async (tx) => {
    const changed: string[] = [];
    for (const row of normalized) {
      const current = await tx.assessmentMark.findFirst({ where: { tenantId, assessmentId, studentId: row.studentId, assessment: { tenantId }, student: { user: { tenantId, role: 'STUDENT' } } } });
      if (!current) bad(404, 'An existing mark was not found for a student correction.');
      if (current.marks === row.marks && (row.feedback === null || current.feedback === row.feedback)) bad(400, 'A correction must change a mark or feedback value.');
      await tx.assessmentMarkCorrection.create({ data: { tenantId, assessmentMarkId: current.id, changedByUserId: actor.user!.userId, previousMarks: current.marks, newMarks: row.marks, reason } });
      await tx.assessmentMark.update({ where: { assessmentId_studentId: { assessmentId, studentId: row.studentId } }, data: { marks: row.marks, ...(row.feedback !== null ? { feedback: row.feedback } : {}), gradedAt: new Date() } });
      changed.push(row.studentId);
    }
    const publishedResults = await tx.termResult.findMany({ where: { tenantId, termId: assessment.termId, studentId: { in: changed }, status: 'PUBLISHED' }, include: { subjects: true } });
    for (const result of publishedResults) {
      await tx.termResultCorrection.create({ data: {
        tenantId, termResultId: result.id, changedByUserId: actor.user!.userId,
        reason: `Result withdrawn for audited regeneration after assessment correction: ${reason}`,
        beforeSnapshot: { status: result.status, totalMarks: result.totalMarks, totalMaxMarks: result.totalMaxMarks, averagePercent: result.averagePercent, subjects: result.subjects },
        afterSnapshot: { status: 'DRAFT', requiresRegeneration: true, sourceAssessmentId: assessmentId },
      } });
      await tx.termResult.update({ where: { id: result.id }, data: { status: 'DRAFT', publishedAt: null, publishedById: null } });
    }
    return { corrected: changed.length, withdrawnPublishedResults: publishedResults.length };
  }, { isolationLevel: 'Serializable' });
});

export const publishAssessment = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  if (!['ADMIN', 'SUPER_ADMIN', 'TEACHER'].includes(actor.user?.role || '')) bad(403, 'Assessment publication is not authorized.');
  const assessmentId = id(req.params.assessmentId);
  const where: any = { id: assessmentId, tenantId };
  if (actor.user?.role === 'TEACHER') where.teacherId = await requireTeacher(actor, tenantId);
  const assessment = await prisma.academicAssessment.findFirst({ where, include: { schoolClass: true, section: true } });
  if (!assessment) bad(404, 'Assessment not found in this organization.');
  const term = await requireTenantRecord('academicTerm', assessment.termId, tenantId);
  await Promise.all([
    requireTenantRecord('schoolClass', assessment.classId, tenantId, { academicYearId: term.academicYearId }),
    requireTenantRecord('classSubjectAssignment', assessment.classSubjectId, tenantId, { classId: assessment.classId, academicYearId: term.academicYearId, teacherId: assessment.teacherId }),
    requireTenantRecord('teacherProfile', assessment.teacherId, tenantId, { user: { tenantId, role: 'TEACHER' } }),
    assessment.sectionId ? requireTenantRecord('schoolSection', assessment.sectionId, tenantId, { classId: assessment.classId }) : Promise.resolve(),
  ]);
  const eligible = await prisma.schoolClassAssignment.count({ where: { tenantId, classId: assessment.classId, ...(assessment.sectionId ? { sectionId: assessment.sectionId } : {}), endDate: null } });
  if (!eligible) bad(409, 'No active students are assigned to this assessment class.');
  return prisma.academicAssessment.update({ where: { id: assessmentId }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
});

async function gradeLabel(tenantId: string, termId: string, averagePercent: number, db: any = prisma) {
  const term = await db.academicTerm.findFirst({ where: { id: termId, tenantId }, include: { gradingScale: { include: { bands: true } } } });
  const bands: Array<{ label: string; minimumPercent: number; maximumPercent: number }> = term?.gradingScale?.bands || [];
  return bands.find((band) => averagePercent >= band.minimumPercent && averagePercent <= band.maximumPercent)?.label || null;
}

export const generateTermResults = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const termId = id(req.body.termId);
  const sectionId = id(req.body.sectionId);
  const term = await requireTenantRecord('academicTerm', termId, tenantId);
  const section = await requireTenantRecord('schoolSection', sectionId, tenantId);
  const schoolClass = await requireTenantRecord('schoolClass', section.classId, tenantId, { academicYearId: term.academicYearId });
  return prisma.$transaction(async (tx) => {
    const students = await tx.schoolClassAssignment.findMany({ where: { tenantId, academicYearId: term.academicYearId, classId: schoolClass.id, sectionId, startDate: { lte: term.endDate }, OR: [{ endDate: null }, { endDate: { gte: term.startDate } }], student: { user: { tenantId, role: 'STUDENT' } } }, select: { studentId: true } });
    const assignments = await tx.classSubjectAssignment.findMany({ where: { tenantId, academicYearId: term.academicYearId, classId: schoolClass.id, schoolClass: { tenantId }, subject: { tenantId }, teacher: { user: { tenantId, role: 'TEACHER' } } }, include: { subject: true } });
    const subjectEnrollments = await tx.studentSubjectEnrollment.findMany({ where: { tenantId, classSubjectId: { in: assignments.map((a) => a.id) }, enrolledAt: { lte: term.endDate }, OR: [{ withdrawnAt: null }, { withdrawnAt: { gte: term.startDate } }], student: { user: { tenantId, role: 'STUDENT' } } }, select: { studentId: true, classSubjectId: true } });
    const enrollmentCounts = new Map<string, number>();
    const enrollmentKeys = new Set<string>();
    for (const enrollment of subjectEnrollments) {
      enrollmentCounts.set(enrollment.classSubjectId, (enrollmentCounts.get(enrollment.classSubjectId) || 0) + 1);
      enrollmentKeys.add(`${enrollment.classSubjectId}:${enrollment.studentId}`);
    }
    const assessments = await tx.academicAssessment.findMany({ where: { tenantId, termId, classId: schoolClass.id, schoolClass: { tenantId }, term: { tenantId }, classSubject: { tenantId, subject: { tenantId } }, teacher: { user: { tenantId, role: 'TEACHER' } }, OR: [{ sectionId: null }, { sectionId, section: { tenantId, schoolClass: { tenantId } } }], status: { in: ['PUBLISHED', 'COMPLETED'] } }, include: { marks: { where: { tenantId, studentId: { in: students.map((s) => s.studentId) }, student: { user: { tenantId, role: 'STUDENT' } } } } } });
    const results: any[] = [];
    for (const student of students) {
      const bySubject: any[] = [];
      for (const assignment of assignments) {
        if ((enrollmentCounts.get(assignment.id) || 0) > 0 && !enrollmentKeys.has(`${assignment.id}:${student.studentId}`)) continue;
        const subjectAssessments = assessments.filter((a) => a.classSubjectId === assignment.id);
        const marks = subjectAssessments.flatMap((a) => a.marks.filter((m) => m.studentId === student.studentId).map((m) => ({ score: m.marks, max: a.maxMarks })));
        const totalMarks = marks.reduce((sum, mark) => sum + mark.score, 0);
        const totalMaxMarks = marks.reduce((sum, mark) => sum + mark.max, 0);
        const averagePercent = totalMaxMarks ? Number(((totalMarks / totalMaxMarks) * 100).toFixed(2)) : 0;
        bySubject.push({ classSubjectId: assignment.id, totalMarks, totalMaxMarks, averagePercent, grade: totalMaxMarks ? await gradeLabel(tenantId, termId, averagePercent, tx) : null });
      }
      const totalMarks = bySubject.reduce((sum, item) => sum + item.totalMarks, 0);
      const totalMaxMarks = bySubject.reduce((sum, item) => sum + item.totalMaxMarks, 0);
      const averagePercent = totalMaxMarks ? Number(((totalMarks / totalMaxMarks) * 100).toFixed(2)) : 0;
      const prior = await tx.termResult.findFirst({ where: { tenantId, termId, studentId: student.studentId } });
      if (prior?.status === 'PUBLISHED' && actor.user?.role !== 'SUPER_ADMIN') bad(409, 'Published results require an audited correction workflow before regeneration.');
      if (prior) {
        const beforeSnapshot = { totalMarks: prior.totalMarks, totalMaxMarks: prior.totalMaxMarks, averagePercent: prior.averagePercent, subjects: await tx.termResultSubject.findMany({ where: { termResultId: prior.id } }) };
        await tx.termResultCorrection.create({ data: { tenantId, termResultId: prior.id, changedByUserId: actor.user!.userId, reason: 'Term result regenerated from published assessment marks', beforeSnapshot, afterSnapshot: { totalMarks, totalMaxMarks, averagePercent, subjects: bySubject } } });
        await tx.termResultSubject.deleteMany({ where: { termResultId: prior.id } });
        results.push(await tx.termResult.update({ where: { id: prior.id }, data: { status: 'DRAFT', totalMarks, totalMaxMarks, averagePercent, publishedAt: null, publishedById: null, subjects: { create: bySubject.map((s) => ({ ...s, gradingScaleId: term.gradingScaleId })) } }, include: { subjects: { include: { classSubject: { include: { subject: true } } } } } }));
      } else {
        results.push(await tx.termResult.create({ data: { tenantId, termId, studentId: student.studentId, classId: schoolClass.id, sectionId, totalMarks, totalMaxMarks, averagePercent, subjects: { create: bySubject.map((s) => ({ ...s, gradingScaleId: term.gradingScaleId })) } }, include: { subjects: { include: { classSubject: { include: { subject: true } } } } } }));
      }
    }
    return { generated: results.length, items: results };
  }, { isolationLevel: 'Serializable' });
});

export const publishTermResults = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const termId = id(req.params.termId);
  const sectionId = id(req.params.sectionId);
  return prisma.$transaction(async (tx) => {
    const term = await tx.academicTerm.findFirst({ where: { id: termId, tenantId } });
    if (!term) bad(404, 'Academic record not found in this organization.');
    const section = await tx.schoolSection.findFirst({ where: { id: sectionId, tenantId } });
    if (!section) bad(404, 'Academic record not found in this organization.');
    const schoolClass = await tx.schoolClass.findFirst({ where: { id: section.classId, tenantId, academicYearId: term.academicYearId } });
    if (!schoolClass) bad(409, 'The section must belong to a class in the selected academic year.');
    const published = await tx.termResult.updateMany({ where: { tenantId, termId, sectionId, classId: schoolClass.id, status: 'DRAFT' }, data: { status: 'PUBLISHED', publishedAt: new Date(), publishedById: actor.user!.userId } });
    if (published.count === 0) bad(409, 'No draft results are available to publish for this section and term.');
    return { published: published.count };
  }, { isolationLevel: 'Serializable' });
});

export const getMyResults = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  let studentId: string;
  if (actor.user?.role === 'STUDENT') studentId = await tenantProfile('studentProfile', actor, tenantId);
  else if (actor.user?.role === 'PARENT') {
    studentId = id(req.query.studentId);
    await requireAcceptedParentChild(actor, tenantId, studentId);
  } else bad(403, 'Student or accepted parent access is required.');
  const { skip, take, page, pageSize } = pageArgs(req);
  const where: any = { studentId, status: 'PUBLISHED', student: { user: { role: 'STUDENT' } } };
  if (req.query.academicYearId) {
    const academicYearId = id(req.query.academicYearId);
    const year = await prisma.academicYear.findUnique({ where: { id: academicYearId } });
    if (!year) bad(404, 'Academic year was not found.');
    where.term = { academicYearId };
  }
  if (req.query.termId) {
    const term = await prisma.academicTerm.findFirst({ where: { id: id(req.query.termId), ...(req.query.academicYearId ? { academicYearId: id(req.query.academicYearId) } : {}) } });
    if (!term) bad(404, 'Academic term was not found.');
    where.termId = term.id;
    where.term = { academicYearId: term.academicYearId };
  }
  const [items, total] = await Promise.all([
    prisma.termResult.findMany({
      where, orderBy: { publishedAt: 'desc' }, skip, take,
      include: {
        term: { include: { academicYear: true } }, schoolClass: true, section: true,
        subjects: { include: { classSubject: { include: { subject: true } } } },
      },
    }),
    prisma.termResult.count({ where }),
  ]);
  return { items, page, pageSize, total };
});

export const listResults = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const termId = req.query.termId ? id(req.query.termId) : undefined;
  const sectionId = req.query.sectionId ? id(req.query.sectionId) : undefined;
  const [term, section] = await Promise.all([
    termId ? requireTenantRecord('academicTerm', termId, tenantId) : Promise.resolve(null),
    sectionId ? requireTenantRecord('schoolSection', sectionId, tenantId) : Promise.resolve(null),
  ]);
  if (section && term) {
    await requireTenantRecord('schoolClass', section.classId, tenantId, { academicYearId: term.academicYearId });
  }
  const where: any = { tenantId, student: { user: { tenantId, role: 'STUDENT' } }, term: { tenantId }, schoolClass: { tenantId }, section: { tenantId, schoolClass: { tenantId } }, ...(termId ? { termId } : {}), ...(sectionId ? { sectionId } : {}) };
  const { skip, take, page, pageSize } = pageArgs(req);
  const [items, total] = await Promise.all([prisma.termResult.findMany({ where, orderBy: [{ sectionId: 'asc' }, { averagePercent: 'desc' }], skip, take, include: { student: { include: { user: { select: { firstName: true, lastName: true, email: true } } } }, term: true, subjects: { where: { classSubject: { tenantId, schoolClass: { tenantId }, subject: { tenantId }, teacher: { user: { tenantId, role: 'TEACHER' } } } }, include: { classSubject: { include: { subject: true } } } } } }), prisma.termResult.count({ where })]);
  return { items, page, pageSize, total };
});

export const correctTermResult = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const resultId = id(req.params.resultId);
  const reason = text(req.body.reason, 'Correction reason', 500);
  const rows = req.body.subjects;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 40) bad(400, 'A result correction must include 1 to 40 subject rows.');
  if (new Set(rows.map((row: any) => row?.classSubjectId)).size !== rows.length) bad(400, 'Duplicate subjects were supplied for result correction.');
  const result = await prisma.termResult.findFirst({ where: { id: resultId, tenantId }, include: { subjects: true, term: true } });
  if (!result) bad(404, 'Term result not found in this organization.');
  const subjects: any[] = [];
  for (const row of rows) {
    const classSubjectId = id(row.classSubjectId);
    const assignment = await requireTenantRecord('classSubjectAssignment', classSubjectId, tenantId, { classId: result.classId, academicYearId: result.term.academicYearId });
    const totalMaxMarks = finite(row.totalMaxMarks, 'Maximum subject marks', 0.01, 100000);
    const totalMarks = finite(row.totalMarks, 'Subject marks', 0, totalMaxMarks);
    const averagePercent = Number(((totalMarks / totalMaxMarks) * 100).toFixed(2));
    subjects.push({ classSubjectId: assignment.id, totalMarks, totalMaxMarks, averagePercent, grade: await gradeLabel(tenantId, result.termId, averagePercent), gradingScaleId: result.term.gradingScaleId });
  }
  const totalMarks = subjects.reduce((sum, item) => sum + item.totalMarks, 0);
  const totalMaxMarks = subjects.reduce((sum, item) => sum + item.totalMaxMarks, 0);
  const averagePercent = totalMaxMarks ? Number(((totalMarks / totalMaxMarks) * 100).toFixed(2)) : 0;
  const beforeSnapshot = { status: result.status, totalMarks: result.totalMarks, totalMaxMarks: result.totalMaxMarks, averagePercent: result.averagePercent, subjects: result.subjects };
  return prisma.$transaction(async (tx) => {
    await tx.termResultCorrection.create({ data: { tenantId, termResultId: result.id, changedByUserId: actor.user!.userId, reason, beforeSnapshot, afterSnapshot: { status: result.status, totalMarks, totalMaxMarks, averagePercent, subjects } } });
    await tx.termResultSubject.deleteMany({ where: { termResultId: result.id } });
    return tx.termResult.update({ where: { id: result.id }, data: { totalMarks, totalMaxMarks, averagePercent, subjects: { create: subjects } }, include: { subjects: { include: { classSubject: { include: { subject: true } } } } } });
  });
});

export const getTermResultCorrections = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const resultId = id(req.params.resultId);
  const result = await prisma.termResult.findFirst({
    where: { id: resultId, tenantId, term: { tenantId, academicYear: { tenantId } }, student: { user: { tenantId, role: 'STUDENT' } }, schoolClass: { tenantId }, section: { tenantId, schoolClass: { tenantId } } },
    include: {
      student: { include: { user: { select: { id: true, firstName: true, lastName: true } } } },
      schoolClass: true, section: true, term: { include: { academicYear: true } },
      subjects: { where: { classSubject: { tenantId, schoolClass: { tenantId }, subject: { tenantId } } }, include: { classSubject: { include: { subject: true } } } },
    },
  });
  if (!result) bad(404, 'Term result not found in this organization.');
  const { skip, take, page, pageSize } = pageArgs(req);
  const where = { tenantId, termResultId: result.id };
  const [items, total] = await Promise.all([
    prisma.termResultCorrection.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
    prisma.termResultCorrection.count({ where }),
  ]);
  const actorIds = [...new Set(items.map((item) => item.changedByUserId))];
  const actors = actorIds.length ? await prisma.user.findMany({ where: { id: { in: actorIds }, OR: [{ tenantId }, { role: 'SUPER_ADMIN' }] }, select: { id: true, firstName: true, lastName: true, role: true } }) : [];
  const actorById = new Map(actors.map((user) => [user.id, user]));
  return { result, items: items.map((item) => ({ ...item, changedBy: actorById.get(item.changedByUserId) || null })), page, pageSize, total };
});

export const getAcademicSummary = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  onlyAdminOrSuper(actor);
  const [years, classes, subjects, activeStudents, attendance, assessments, publishedResults] = await Promise.all([
    prisma.academicYear.count({ where: { tenantId } }),
    prisma.schoolClass.count({ where: { tenantId } }),
    prisma.academicSubject.count({ where: { tenantId } }),
    prisma.schoolClassAssignment.count({ where: { tenantId, endDate: null } }),
    prisma.schoolAttendanceRecord.count({ where: { tenantId, status: { in: ['PRESENT', 'LATE'] }, session: { status: 'SUBMITTED' } } }),
    prisma.academicAssessment.count({ where: { tenantId } }),
    prisma.termResult.count({ where: { tenantId, status: 'PUBLISHED' } }),
  ]);
  return { academicYears: years, classes, subjects, activeStudentAssignments: activeStudents, presentOrLateRecords: attendance, assessments, publishedTermResults: publishedResults };
});

export const listTeacherClasses = (req: Request, res: Response) => execute(req, res, async (actor, tenantId) => {
  const teacherId = await requireTeacher(actor, tenantId);
  const where: any = { tenantId, OR: [{ classTeacherId: teacherId }, { subjectAssignments: { some: { tenantId, teacherId } } }] };
  const { skip, take, page, pageSize } = pageArgs(req);
  const [items, total] = await Promise.all([prisma.schoolClass.findMany({
    where, orderBy: [{ academicYear: { startDate: 'desc' } }, { gradeLevel: 'asc' }, { name: 'asc' }], skip, take,
    include: {
      academicYear: { include: { terms: { where: { tenantId }, orderBy: { startDate: 'asc' } } } },
      sections: {
        include: {
          studentAssignments: { where: { tenantId, startDate: { lte: new Date() }, OR: [{ endDate: null }, { endDate: { gte: new Date() } }], student: { user: { tenantId, role: 'STUDENT' } } }, include: { student: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } } } } },
        },
      },
      subjectAssignments: { where: { tenantId, teacherId, schoolClass: { tenantId }, subject: { tenantId }, teacher: { user: { tenantId, role: 'TEACHER' } } }, include: { subject: true } },
    },
  }), prisma.schoolClass.count({ where })]);
  return { items, page, pageSize, total };
});

