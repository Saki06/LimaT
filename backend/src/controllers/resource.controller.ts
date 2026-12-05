import { Response } from 'express';
import { randomUUID } from 'crypto';
import { pipeline } from 'stream/promises';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { MAX_RESOURCE_FILE_SIZE } from '../middlewares/resourceUpload.middleware';
import { assertPrivateStorageConfigured, putPrivateObject, getPrivateObject } from '../services/privateFileStorage.service';
import { verifyFileBuffer } from '../services/fileValidation.service';
import { resolveTenantMutationScope } from '../utils/tenantAccess';
import { isSafePublicImageReference } from '../utils/publicImageReference';

const RESOURCE_FILE_PREFIX = '/api/resources/files/';
const FILE_REFERENCE_PATTERN = /^\/api\/resources\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i;
const STAGED_FILE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

class FileReferenceError extends Error {
  constructor(message = 'The uploaded file is invalid, expired, or not available to this account.') {
    super(message);
    this.name = 'FileReferenceError';
  }
}

const parseResourceFileReference = (value: unknown): string | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string') throw new FileReferenceError();
  const match = FILE_REFERENCE_PATTERN.exec(value.trim());
  if (!match) throw new FileReferenceError('Upload resource files through the secure file upload endpoint.');
  return match[1];
};

const attachStagedFile = async (
  tx: any,
  fileId: string | null | undefined,
  category: 'RESOURCE_DOCUMENT' | 'RESOURCE_MARKING_SCHEME',
  tenantId: string,
  uploaderId: string,
  resourceId: string,
): Promise<void> => {
  if (!fileId) return;
  const claimed = await tx.fileAsset.updateMany({
    where: {
      id: fileId,
      tenantId,
      uploaderId,
      category,
      status: 'STAGED',
      createdAt: { gte: new Date(Date.now() - STAGED_FILE_MAX_AGE_MS) },
    },
    data: { status: 'AVAILABLE', entityType: 'LIBRARY_RESOURCE', entityId: resourceId },
  });
  if (claimed.count !== 1) throw new FileReferenceError();
};

const getResourceEntitlement = async (resource: any, userId: string, role: string): Promise<boolean> => {
  let studentIds: string[] = [];
  if (role === 'STUDENT') {
    const student = await prisma.studentProfile.findUnique({
      where: { userId },
      select: { id: true, user: { select: { tenantId: true } } },
    });
    if (!student || student.user?.tenantId !== resource.tenantId) return false;
    studentIds = [student.id];
  } else if (role === 'PARENT') {
    const links = await prisma.parentStudentLinkRequest.findMany({
      where: {
        tenantId: resource.tenantId,
        status: 'ACCEPTED',
        parent: { userId },
        student: { user: { tenantId: resource.tenantId } },
      },
      select: { studentId: true },
    });
    studentIds = links.map((link: { studentId: string }) => link.studentId);
  }
  if (studentIds.length === 0) return false;

  const packageAccessFilter = resource.packageId
    ? { id: resource.packageId, tenantId: resource.tenantId }
    : { tenantId: resource.tenantId, teacherId: resource.teacherId };
  const courseAccessFilter = resource.packageId
    ? {
        tenantId: resource.tenantId,
        packageCourses: {
          some: {
            packageId: resource.packageId,
            package: { is: { tenantId: resource.tenantId } },
          },
        },
      }
    : { tenantId: resource.tenantId, teacherId: resource.teacherId };
  const now = new Date();
  const [subscription, enrollment] = await Promise.all([
    prisma.packageSubscription.findFirst({
      where: {
        studentId: { in: studentIds },
        status: 'ACTIVE',
        endDate: { gt: now },
        package: { is: packageAccessFilter },
      },
      select: { id: true },
    }),
    prisma.enrollment.findFirst({
      where: {
        studentId: { in: studentIds },
        course: { is: courseAccessFilter },
      },
      select: { id: true },
    }),
  ]);
  return Boolean(subscription || enrollment);
};

const resourceAccess = async (resource: any, user?: AuthenticatedRequest['user']) => {
  if (!user) {
    const allowed = resource.status === 'published' && resource.visibility === 'PUBLIC';
    return { allowed, locked: !allowed, owner: false };
  }
  if (user.role !== 'SUPER_ADMIN' && (!user.tenantId || user.tenantId !== resource.tenantId)) {
    return { allowed: false, locked: true, owner: false };
  }

  let owner = false;
  if (user.role === 'TEACHER') {
    const teacher = await prisma.teacherProfile.findUnique({
      where: { userId: user.userId },
      select: { id: true, user: { select: { tenantId: true } } },
    });
    owner = Boolean(teacher && teacher.id === resource.teacherId && teacher.user?.tenantId === resource.tenantId);
  }
  const privileged = user.role === 'SUPER_ADMIN' || user.role === 'ADMIN';
  if (resource.status !== 'published' && !privileged && !owner) {
    return { allowed: false, locked: true, owner };
  }
  if (privileged || owner || resource.visibility === 'PUBLIC') {
    return { allowed: true, locked: false, owner };
  }
  const entitled = await getResourceEntitlement(resource, user.userId, user.role);
  return { allowed: true, locked: !entitled, owner };
};

const safeResourceFileReference = (value: string | null | undefined, resource: any): string | null => {
  if (!value) return null;
  if (FILE_REFERENCE_PATTERN.test(value)) return value;
  // Previously stored third-party links are retained only for explicitly public,
  // published resources. Private/unpublished URLs are never returned by an API.
  return resource.visibility === 'PUBLIC' && resource.status === 'published' && /^https:\/\//i.test(value)
    ? value
    : null;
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
const getStudentProfile = async (userId: string) => {
  return prisma.studentProfile.findUnique({
    relationLoadStrategy: 'join',
    where: { userId },
    select: {
      id: true,
      packageSubscriptions: {
        where: { status: 'ACTIVE' },
        select: {
          packageId: true,
          endDate: true,
          package: {
            select: { id: true, teacherId: true },
          },
        },
      },
      enrollments: {
        select: {
          courseId: true,
          course: { select: { id: true, teacherId: true } },
        },
      },
    },
  });
};

/**
 * 1. Create a New Library Resource (Past Paper, Tute, Book)
 * POST /api/resources
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const createResource = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;

    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const scope = await resolveTenantMutationScope(req, res);
    if (!scope) return;
    const tenantId = scope.tenantId;

    if (!tenantId) {
      res.status(403).json({
        success: false,
        message: 'A tenant is required to create resources.',
      });
      return;
    }

    const {
      title,
      description,
      resourceType = 'PAST_PAPER',
      subject,
      topic,
      category,
      year,
      medium,
      examType,
      paperPart,
      fileUrl,
      fileName,
      fileSize,
      fileType = 'pdf',
      coverImage,
      hasMarkingScheme = false,
      markingSchemeUrl,
      markingSchemeNotes,
      timeAllowedMinutes = 180,
      visibility = 'PUBLIC',
      packageId,
      status = 'published',
      allowDownload = true,
    } = req.body;

    if (coverImage !== undefined && !isSafePublicImageReference(coverImage)) {
      res.status(400).json({ success: false, message: 'Cover images must use an approved HTTPS image provider.' });
      return;
    }

    if (!title || !title.trim()) {
      res.status(400).json({ success: false, message: 'Resource title is required' });
      return;
    }

    if (!subject || !subject.trim()) {
      res.status(400).json({ success: false, message: 'Subject is required' });
      return;
    }

    let fileAssetId: string | null | undefined;
    let markingSchemeAssetId: string | null | undefined;
    try {
      fileAssetId = parseResourceFileReference(fileUrl);
      markingSchemeAssetId = parseResourceFileReference(markingSchemeUrl);
    } catch (error) {
      res.status(400).json({ success: false, message: (error as Error).message });
      return;
    }

    // Validate file extension, MIME type, and sanitize fileName
    const ALLOWED_EXTENSIONS = new Set([
      'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'txt', 'png', 'jpg', 'jpeg', 'webp', 'mp4',
    ]);
    const sanitizedFileName = fileName
      ? String(fileName).replace(/(\.\.[/\\])+/g, '').replace(/[/\\]/g, '').trim()
      : `${title.trim().replace(/\s+/g, '_')}.pdf`;
    const extFromName = sanitizedFileName.includes('.')
      ? sanitizedFileName.split('.').pop()?.toLowerCase() || ''
      : '';
    const resolvedExt = String(fileType || extFromName || 'pdf').toLowerCase().replace(/^\./, '');

    if (
      (extFromName && !ALLOWED_EXTENSIONS.has(extFromName)) ||
      (resolvedExt && !ALLOWED_EXTENSIONS.has(resolvedExt))
    ) {
      res.status(400).json({
        success: false,
        message: 'Unsupported file format. Allowed formats: PDF, Office documents, images (PNG/JPG/WebP), TXT, MP4.',
      });
      return;
    }

    if (typeof fileUrl === 'string' && fileUrl.trim()) {
      const trimmedUrl = fileUrl.trim();
      if (/^javascript:/i.test(trimmedUrl)) {
        res.status(400).json({ success: false, message: 'Invalid file URL scheme.' });
        return;
      }
      if (trimmedUrl.startsWith('data:')) {
        const allowedDataMime =
          /^data:(application\/pdf|image\/(png|jpeg|jpg|webp)|text\/plain|application\/vnd\.openxmlformats|application\/msword|video\/mp4);base64,/i;
        if (!allowedDataMime.test(trimmedUrl)) {
          res.status(400).json({
            success: false,
            message: 'Unsupported file MIME type. Allowed: PDF, PNG, JPEG, WebP, TXT, Office docs, MP4.',
          });
          return;
        }
      }
    }

    const teacher = await getOrCreateTeacherProfile(user.userId);
    if (!teacher) {
      res.status(404).json({ success: false, message: 'Teacher profile not found' });
      return;
    }

    // Validate packageId if provided
    let finalPackageId: string | null = null;
    if (packageId) {
      const pkg = await prisma.package.findUnique({ where: { id: packageId } });
      if (!pkg || pkg.tenantId !== tenantId) {
        res.status(400).json({ success: false, message: 'Selected package is not available in this organization.' });
        return;
      }
      finalPackageId = pkg.id;
    }

    // Map resourceType string to enum
    let resolvedType: any = 'PAST_PAPER';
    const typeUpper = (resourceType || '').toUpperCase();
    if (typeUpper === 'TUTE') resolvedType = 'TUTE';
    else if (typeUpper === 'BOOK') resolvedType = 'BOOK';

    // Map visibility string to enum
    const resolvedVisibility: any =
      visibility?.toUpperCase() === 'SUBSCRIBERS_ONLY' || visibility?.toUpperCase() === 'PRIVATE'
        ? 'SUBSCRIBERS_ONLY'
        : 'PUBLIC';

    const resource = await prisma.$transaction(async (tx) => {
      const created = await tx.libraryResource.create({
        data: {
          tenantId: tenantId!,
          teacherId: teacher.id,
          packageId: finalPackageId,
          title: title.trim(),
          description: description?.trim() || null,
          resourceType: resolvedType,
          subject: subject.trim(),
          topic: topic?.trim() || null,
          category: category?.trim() || (resolvedType === 'PAST_PAPER' ? 'Past Papers & Model Exams' : 'General Material'),
          year: year ? parseInt(year, 10) : null,
          medium: medium || 'Tamil',
          examType: examType || 'G.C.E. A/L',
          paperPart: paperPart || 'Part I & II (Combined)',
          fileUrl: fileAssetId ? `${RESOURCE_FILE_PREFIX}${fileAssetId}` : null,
          fileName: sanitizedFileName || `${title.trim().replace(/\s+/g, '_')}.pdf`,
          fileSize: fileSize || '2.4 MB',
          fileType: fileType || 'pdf',
          coverImage: coverImage || null,
          hasMarkingScheme: Boolean(hasMarkingScheme),
          markingSchemeUrl: markingSchemeAssetId ? `${RESOURCE_FILE_PREFIX}${markingSchemeAssetId}` : null,
          markingSchemeNotes: markingSchemeNotes || null,
          timeAllowedMinutes: timeAllowedMinutes ? parseInt(timeAllowedMinutes, 10) : 180,
          visibility: resolvedVisibility,
          status: status === 'draft' ? 'draft' : 'published',
          allowDownload: allowDownload !== undefined ? Boolean(allowDownload) : true,
        },
        include: {
          teacher: { include: { user: { select: { firstName: true, lastName: true, avatarUrl: true } } } },
          package: { select: { id: true, title: true, price: true } },
        },
      });
      await attachStagedFile(tx, fileAssetId, 'RESOURCE_DOCUMENT', tenantId!, user.userId, created.id);
      await attachStagedFile(tx, markingSchemeAssetId, 'RESOURCE_MARKING_SCHEME', tenantId!, user.userId, created.id);
      return created;
    });

    res.status(201).json({
      success: true,
      message: 'Library resource uploaded successfully',
      data: resource,
    });
  } catch (error: any) {
    if (error instanceof FileReferenceError) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    console.error('Error creating resource:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 2. Get All Library Resources (with Public & Subscribers-Only access control)
 * GET /api/resources
 */
export const getResources = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    const { resourceType, subject, year, medium, examType, search, mine } = req.query;

    const whereClause: any = {};

    let tenantId = user?.tenantId;
    if (user && user.role !== 'SUPER_ADMIN' && !tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    if (tenantId && user?.role !== 'SUPER_ADMIN') {
      whereClause.tenantId = tenantId;
    }

    if (!user) {
      whereClause.visibility = 'PUBLIC';
      whereClause.status = 'published';
    }

    if (resourceType && typeof resourceType === 'string') {
      const typeUpper = resourceType.toUpperCase();
      if (['PAST_PAPER', 'TUTE', 'BOOK'].includes(typeUpper)) {
        whereClause.resourceType = typeUpper;
      }
    }

    if (subject && typeof subject === 'string' && subject !== 'all') {
      whereClause.subject = { contains: subject, mode: 'insensitive' };
    }

    if (year && typeof year === 'string' && year !== 'all') {
      whereClause.year = parseInt(year, 10);
    }

    if (medium && typeof medium === 'string' && medium !== 'all') {
      whereClause.medium = { contains: medium, mode: 'insensitive' };
    }

    if (examType && typeof examType === 'string' && examType !== 'all') {
      whereClause.examType = { contains: examType, mode: 'insensitive' };
    }

    if (search && typeof search === 'string') {
  whereClause.AND = [
    {
      OR: [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { topic: { contains: search, mode: 'insensitive' } },
      ],
    },
  ];
}

    // Role-based visibility and access logic
    let teacherProfile: any = null;
    let studentProfile: any = null;

    if (user) {
      if (user.role === 'TEACHER') {
        teacherProfile = await prisma.teacherProfile.findUnique({
          where: { userId: user.userId },
          select: { id: true },
        });

        if (mine === 'true' && teacherProfile) {
          // Tutor specifically viewing ONLY their own uploaded items in their workspace desk
          whereClause.teacherId = teacherProfile.id;
        } else {
          // Teachers can see public resources and their own uploads
          whereClause.OR = teacherProfile
            ? [
                { visibility: 'PUBLIC', status: 'published' },
                { teacherId: teacherProfile.id },
              ]
            : [
                { visibility: 'PUBLIC', status: 'published' },
              ];
        }
      } else if (user.role === 'STUDENT') {
        // Only show published resources to students (studentProfile fetched in parallel below)
        whereClause.status = 'published';
      } else if (user.role === 'PARENT') {
        // Parent metadata is limited to the parent's tenant and published catalog.
        whereClause.status = 'published';
      }
    } else {
      // Unauthenticated / Public view: only show published PUBLIC items
      whereClause.visibility = 'PUBLIC';
      whereClause.status = 'published';
    }

    const [resources, resolvedStudentProfile] = await Promise.all([
      prisma.libraryResource.findMany({
        relationLoadStrategy: 'join',
        where: whereClause,
        include: {
          teacher: {
            select: {
              id: true,
              user: {
                select: { firstName: true, lastName: true, avatarUrl: true },
              },
            },
          },
          package: {
            select: { id: true, title: true, price: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      user && user.role === 'STUDENT' ? getStudentProfile(user.userId) : Promise.resolve(null),
    ]);
    studentProfile = resolvedStudentProfile;

    // Determine lock status for each resource for the current viewer
    const formatted = await Promise.all(resources.map(async (r) => {
      const access = await resourceAccess(r, user);
      const isLocked = !access.allowed || access.locked;
      const isOwner = access.owner;
      return {
        id: r.id,
        title: r.title,
        description: r.description || '',
        resourceType: r.resourceType.toLowerCase(),
        subject: r.subject,
        topic: r.topic || undefined,
        category: r.category || 'General',
        year: r.year || undefined,
        medium: r.medium || undefined,
        examType: r.examType || undefined,
        paperPart: r.paperPart || undefined,
        fileUrl: isLocked ? null : safeResourceFileReference(r.fileUrl, r),
        fileName: r.fileName || 'Resource.pdf',
        fileSize: r.fileSize || '2.0 MB',
        fileType: r.fileType || 'pdf',
        coverImage: r.coverImage || undefined,
        hasMarkingScheme: r.hasMarkingScheme,
        markingSchemeUrl: isLocked ? null : safeResourceFileReference(r.markingSchemeUrl, r),
        markingSchemeNotes: isLocked ? null : r.markingSchemeNotes,
        timeAllowedMinutes: r.timeAllowedMinutes || 180,
        visibility: r.visibility.toLowerCase(), // 'public' | 'subscribers_only'
        status: r.status,
        allowDownload: r.allowDownload,
        viewsCount: r.viewsCount,
        downloadsCount: r.downloadsCount,
        author: r.teacher?.user ? `${r.teacher.user.firstName} ${r.teacher.user.lastName}` : 'Tutor',
        authorAvatar: r.teacher?.user?.avatarUrl || undefined,
        teacherId: r.teacherId,
        packageId: r.packageId,
        packageName: r.package?.title || undefined,
        packagePrice: r.package?.price || undefined,
        isLocked,
        isOwner,
        createdAt: r.createdAt.toISOString(),
      };
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching resources:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 3. Get Single Resource by ID
 * GET /api/resources/:id
 */
export const getResourceById = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const user = req.user;

    const resource = await prisma.libraryResource.findFirst({
      where: { id, ...(user && user.role !== 'SUPER_ADMIN' ? { tenantId: user.tenantId || '' } : {}) },
      include: {
        teacher: {
          include: {
            user: {
              select: { firstName: true, lastName: true, avatarUrl: true },
            },
          },
        },
        package: true,
      },
    });

    if (!resource) {
      res.status(404).json({ success: false, message: 'Resource not found' });
      return;
    }

    const access = await resourceAccess(resource, user);
    if (!access.allowed) {
      res.status(404).json({ success: false, message: 'Resource not found' });
      return;
    }
    const isLocked = access.locked;

    res.status(200).json({
      success: true,
      data: {
        id: resource.id,
        title: resource.title,
        description: resource.description || '',
        resourceType: resource.resourceType.toLowerCase(),
        subject: resource.subject,
        topic: resource.topic || undefined,
        category: resource.category || undefined,
        year: resource.year || undefined,
        medium: resource.medium || undefined,
        examType: resource.examType || undefined,
        paperPart: resource.paperPart || undefined,
        fileUrl: isLocked ? null : safeResourceFileReference(resource.fileUrl, resource),
        fileName: resource.fileName || undefined,
        fileSize: resource.fileSize || undefined,
        fileType: resource.fileType,
        coverImage: resource.coverImage || undefined,
        hasMarkingScheme: resource.hasMarkingScheme,
        markingSchemeUrl: isLocked ? null : safeResourceFileReference(resource.markingSchemeUrl, resource),
        markingSchemeNotes: isLocked ? null : resource.markingSchemeNotes,
        timeAllowedMinutes: resource.timeAllowedMinutes,
        visibility: resource.visibility.toLowerCase(),
        status: resource.status,
        allowDownload: resource.allowDownload,
        viewsCount: resource.viewsCount,
        downloadsCount: resource.downloadsCount,
        author: resource.teacher?.user ? `${resource.teacher.user.firstName} ${resource.teacher.user.lastName}` : 'Tutor',
        authorAvatar: resource.teacher?.user?.avatarUrl || undefined,
        teacherId: resource.teacherId,
        packageId: resource.packageId,
        package: resource.package ? { id: resource.package.id, title: resource.package.title, price: resource.package.price } : null,
        isLocked,
        isOwner: access.owner,
      },
    });
  } catch (error: any) {
    console.error('Error fetching resource by id:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 4. Update Resource
 * PUT /api/resources/:id
 * Restricted to: TEACHER (owner), ADMIN, SUPER_ADMIN
 */
export const updateResource = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = req.params.id as string;
    if (user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    const resourceScope = user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId! };
    const existing = await prisma.libraryResource.findFirst({ where: { id, ...resourceScope } });

    if (!existing) {
      res.status(404).json({ success: false, message: 'Resource not found' });
      return;
    }

    // Prevent cross-tenant resource updates
    // Check ownership if teacher
    if (user.role === 'TEACHER') {
      const teacher = await prisma.teacherProfile.findFirst({ where: { userId: user.userId, user: { tenantId: existing.tenantId } } });
      if (!teacher || teacher.id !== existing.teacherId) {
        res.status(403).json({ success: false, message: 'Forbidden: You can only edit your own uploads' });
        return;
      }
    }

    const {
      title,
      description,
      resourceType,
      subject,
      topic,
      category,
      year,
      medium,
      examType,
      paperPart,
      fileUrl,
      fileName,
      fileSize,
      coverImage,
      hasMarkingScheme,
      markingSchemeUrl,
      markingSchemeNotes,
      timeAllowedMinutes,
      visibility,
      packageId,
      status,
      allowDownload,
    } = req.body;

    if (coverImage !== undefined && !isSafePublicImageReference(coverImage)) {
      res.status(400).json({ success: false, message: 'Cover images must use an approved HTTPS image provider.' });
      return;
    }

    let nextFileAssetId: string | null | undefined;
    let nextMarkingAssetId: string | null | undefined;
    try {
      nextFileAssetId = fileUrl === undefined || fileUrl === existing.fileUrl
        ? undefined
        : parseResourceFileReference(fileUrl);
      nextMarkingAssetId = markingSchemeUrl === undefined || markingSchemeUrl === existing.markingSchemeUrl
        ? undefined
        : parseResourceFileReference(markingSchemeUrl);
    } catch (error) {
      res.status(400).json({ success: false, message: (error as Error).message });
      return;
    }

    if (packageId !== undefined && packageId !== null && packageId !== '') {
      const pkg = await prisma.package.findFirst({ where: { id: String(packageId), tenantId: existing.tenantId }, select: { id: true, tenantId: true } });
      if (!pkg || pkg.tenantId !== existing.tenantId) {
        res.status(400).json({ success: false, message: 'Selected package is not available in this organization.' });
        return;
      }
    }

    let resolvedVisibility: any = existing.visibility;
    if (visibility !== undefined) {
      resolvedVisibility =
        visibility?.toUpperCase() === 'SUBSCRIBERS_ONLY' || visibility?.toUpperCase() === 'PRIVATE'
          ? 'SUBSCRIBERS_ONLY'
          : 'PUBLIC';
    }

    const updated = await prisma.$transaction(async (tx) => {
      const changed = await tx.libraryResource.updateMany({
        where: { id, tenantId: existing.tenantId },
        data: {
        title: title !== undefined ? title.trim() : existing.title,
        description: description !== undefined ? description?.trim() : existing.description,
        resourceType: resourceType ? (resourceType.toUpperCase() as any) : existing.resourceType,
        subject: subject !== undefined ? subject.trim() : existing.subject,
        topic: topic !== undefined ? topic?.trim() : existing.topic,
        category: category !== undefined ? category?.trim() : existing.category,
        year: year !== undefined ? (year ? parseInt(year, 10) : null) : existing.year,
        medium: medium !== undefined ? medium : existing.medium,
        examType: examType !== undefined ? examType : existing.examType,
        paperPart: paperPart !== undefined ? paperPart : existing.paperPart,
        fileUrl: fileUrl === undefined ? existing.fileUrl : fileUrl === existing.fileUrl
          ? existing.fileUrl
          : nextFileAssetId ? `${RESOURCE_FILE_PREFIX}${nextFileAssetId}` : null,
        fileName: fileName !== undefined ? fileName : existing.fileName,
        fileSize: fileSize !== undefined ? fileSize : existing.fileSize,
        coverImage: coverImage !== undefined ? coverImage : existing.coverImage,
        hasMarkingScheme: hasMarkingScheme !== undefined ? Boolean(hasMarkingScheme) : existing.hasMarkingScheme,
        markingSchemeUrl: markingSchemeUrl === undefined ? existing.markingSchemeUrl : markingSchemeUrl === existing.markingSchemeUrl
          ? existing.markingSchemeUrl
          : nextMarkingAssetId ? `${RESOURCE_FILE_PREFIX}${nextMarkingAssetId}` : null,
        markingSchemeNotes: markingSchemeNotes !== undefined ? markingSchemeNotes : existing.markingSchemeNotes,
        timeAllowedMinutes:
          timeAllowedMinutes !== undefined ? parseInt(timeAllowedMinutes, 10) : existing.timeAllowedMinutes,
        visibility: resolvedVisibility,
        packageId: packageId !== undefined ? packageId : existing.packageId,
        status: status !== undefined ? status : existing.status,
        allowDownload: allowDownload !== undefined ? Boolean(allowDownload) : existing.allowDownload,
        },
      });
      if (changed.count !== 1) throw new Error('Resource not found.');
      const result = await tx.libraryResource.findFirst({ where: { id, tenantId: existing.tenantId } });
      if (!result) throw new Error('Resource not found.');
      if (nextFileAssetId !== undefined) {
        await attachStagedFile(tx, nextFileAssetId, 'RESOURCE_DOCUMENT', existing.tenantId, user.userId, existing.id);
        const oldId = parseResourceFileReference(existing.fileUrl);
        if (oldId) await tx.fileAsset.updateMany({ where: { id: oldId, status: 'AVAILABLE', entityId: existing.id }, data: { status: 'DELETE_PENDING', entityId: null } });
      }
      if (nextMarkingAssetId !== undefined) {
        await attachStagedFile(tx, nextMarkingAssetId, 'RESOURCE_MARKING_SCHEME', existing.tenantId, user.userId, existing.id);
        const oldId = parseResourceFileReference(existing.markingSchemeUrl);
        if (oldId) await tx.fileAsset.updateMany({ where: { id: oldId, status: 'AVAILABLE', entityId: existing.id }, data: { status: 'DELETE_PENDING', entityId: null } });
      }
      return result;
    });

    res.status(200).json({
      success: true,
      message: 'Resource updated successfully',
      data: updated,
    });
  } catch (error: any) {
    if (error instanceof FileReferenceError) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    console.error('Error updating resource:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 5. Delete Resource
 * DELETE /api/resources/:id
 * Restricted to: TEACHER (owner), ADMIN, SUPER_ADMIN
 */
export const deleteResource = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = req.params.id as string;
    if (user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    const resourceScope = user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId! };
    const existing = await prisma.libraryResource.findFirst({ where: { id, ...resourceScope } });

    if (!existing) {
      res.status(404).json({ success: false, message: 'Resource not found' });
      return;
    }

    // Prevent cross-tenant resource deletion
    if (user.role === 'TEACHER') {
      const teacher = await prisma.teacherProfile.findFirst({ where: { userId: user.userId, user: { tenantId: existing.tenantId } } });
      if (!teacher || teacher.id !== existing.teacherId) {
        res.status(403).json({ success: false, message: 'Forbidden: You can only delete your own uploads' });
        return;
      }
    }

    await prisma.$transaction(async (tx) => {
      const deleted = await tx.libraryResource.deleteMany({ where: { id, tenantId: existing.tenantId } });
      if (deleted.count !== 1) throw new Error('Resource not found.');
      await tx.fileAsset.updateMany({
        where: { entityType: 'LIBRARY_RESOURCE', entityId: id, status: 'AVAILABLE' },
        data: { status: 'DELETE_PENDING', entityId: null },
      });
    });

    res.status(200).json({
      success: true,
      message: 'Resource deleted successfully',
    });
  } catch (error: any) {
    console.error('Error deleting resource:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 6. Record Resource View
 * POST /api/resources/:id/view
 */
export const recordResourceView = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const resource = await prisma.libraryResource.findUnique({ where: { id } });
    if (!resource || !(await resourceAccess(resource, req.user)).allowed) {
      res.status(404).json({ success: false, message: 'Resource not found.' });
      return;
    }
    await prisma.libraryResource.updateMany({
      where: { id, tenantId: resource.tenantId },
      data: { viewsCount: { increment: 1 } },
    });
    res.status(200).json({ success: true });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};



/**
 * 7. Record Resource Download
 * POST /api/resources/:id/download
 */
export const recordResourceDownload = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const resource = await prisma.libraryResource.findUnique({ where: { id } });
    const access = resource ? await resourceAccess(resource, req.user) : null;
    if (!resource || !access?.allowed || access.locked || (!resource.allowDownload && !access.owner && req.user?.role !== 'ADMIN' && req.user?.role !== 'SUPER_ADMIN')) {
      res.status(404).json({ success: false, message: 'Resource not found.' });
      return;
    }
    await prisma.libraryResource.updateMany({
      where: { id, tenantId: resource.tenantId },
      data: { downloadsCount: { increment: 1 } },
    });
    res.status(200).json({ success: true });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 8. Upload Resource File (Multipart / Binary)
 * POST /api/resources/upload-file
 */
export const uploadResourceFileController = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }
    if (!['TEACHER', 'ADMIN', 'SUPER_ADMIN'].includes(req.user.role)) {
      res.status(403).json({ success: false, message: 'Not authorized to upload resource files.' });
      return;
    }
    if (!req.file?.buffer) {
      res.status(400).json({ success: false, message: 'No file uploaded' });
      return;
    }
    if (req.file.size > MAX_RESOURCE_FILE_SIZE || req.file.buffer.byteLength > MAX_RESOURCE_FILE_SIZE) {
      res.status(413).json({ success: false, message: 'The file exceeds the 100 MB upload limit.' });
      return;
    }

    if (req.body?.category && !['RESOURCE_DOCUMENT', 'RESOURCE_MARKING_SCHEME'].includes(req.body.category)) {
      res.status(400).json({ success: false, message: 'Invalid resource file category.' });
      return;
    }
    const category = req.body?.category === 'RESOURCE_MARKING_SCHEME' ? 'RESOURCE_MARKING_SCHEME' : 'RESOURCE_DOCUMENT';
    assertPrivateStorageConfigured();
    const verified = verifyFileBuffer(req.file.buffer, req.file.originalname, req.file.mimetype);
    if (!verified) {
      res.status(400).json({ success: false, message: 'File content does not match a supported file type.' });
      return;
    }
    // A global Super Admin has no implicit tenant. Never guess a tenant from the
    // database (for example, the first active tenant); the upload must be made
    // in the context of an authenticated tenant membership.
    if (!req.user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required to upload resource files.' });
      return;
    }
    const tenantId = req.user.tenantId;

    const assetId = randomUUID();
    const storageKey = `tenants/${tenantId}/resources/${randomUUID()}`;
    await prisma.fileAsset.create({
      data: {
        id: assetId,
        tenantId,
        uploaderId: req.user.userId,
        storageKey,
        originalFilename: verified.displayName,
        verifiedMimeType: verified.mimeType,
        sizeBytes: req.file.size,
        category,
        entityType: 'LIBRARY_RESOURCE',
        status: 'PENDING',
      },
    });

    try {
      await putPrivateObject({ key: storageKey, body: req.file.buffer, contentType: verified.mimeType });
      await prisma.fileAsset.update({ where: { id: assetId }, data: { status: 'STAGED' } });
    } catch {
      // The PENDING record is retained so the cleanup/retry command can safely inspect it.
      res.status(503).json({ success: false, message: 'Private file storage is unavailable. The upload was not completed.' });
      return;
    }

    const sizeMb = (req.file.size / (1024 * 1024)).toFixed(1);
    const fileUrl = `${RESOURCE_FILE_PREFIX}${assetId}`;
    res.status(200).json({
      success: true,
      data: {
        fileUrl,
        fileName: verified.displayName,
        fileSize: `${sizeMb} MB`,
        fileType: verified.extension.replace('.', '').toUpperCase(),
      },
    });
  } catch (error: any) {
    if (error?.message?.includes('storage') || error?.message?.includes('endpoint')) {
      res.status(503).json({ success: false, message: 'Private file storage is not configured.' });
      return;
    }
    console.error('Resource file upload failed.');
    res.status(500).json({ success: false, message: 'File upload failed.' });
  }
};

/**
 * 9. Download / Stream Resource File
 * GET /api/resources/files/:filename
 */
export const downloadResourceFileController = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const fileId = req.params.filename;
    if (typeof fileId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(fileId)) {
      res.status(404).json({ success: false, message: 'File not found.' });
      return;
    }
    const asset = await prisma.fileAsset.findFirst({
      where: {
        id: fileId,
        status: 'AVAILABLE',
        category: { in: ['RESOURCE_DOCUMENT', 'RESOURCE_MARKING_SCHEME'] },
        provider: 'S3',
        deletedAt: null,
      },
    });
    if (!asset?.entityId || !asset.tenantId) {
      res.status(404).json({ success: false, message: 'File not found.' });
      return;
    }

    const reference = `${RESOURCE_FILE_PREFIX}${fileId}`;
    const resource = await prisma.libraryResource.findFirst({
      where: {
        id: asset.entityId,
        tenantId: asset.tenantId,
        OR: asset.category === 'RESOURCE_DOCUMENT'
          ? [{ fileUrl: reference }]
          : [{ markingSchemeUrl: reference }],
      },
      include: {
        teacher: { select: { id: true, user: { select: { tenantId: true } } } },
      },
    });
    if (!resource) {
      res.status(404).json({ success: false, message: 'File not found.' });
      return;
    }

    const access = await resourceAccess(resource, req.user);
    if (!access.allowed || access.locked || (!resource.allowDownload && !access.owner && req.user?.role !== 'ADMIN' && req.user?.role !== 'SUPER_ADMIN')) {
      res.status(404).json({ success: false, message: 'File not found.' });
      return;
    }

    let stream;
    try {
      stream = await getPrivateObject(asset.storageKey);
    } catch {
      res.status(503).json({ success: false, message: 'The file is temporarily unavailable.' });
      return;
    }

    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', asset.verifiedMimeType);
    res.setHeader('Content-Length', String(asset.sizeBytes));
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(asset.originalFilename)}`);
    await pipeline(stream, res);
  } catch {
    if (!res.headersSent) res.status(503).json({ success: false, message: 'The file is temporarily unavailable.' });
    else res.destroy();
  }
};

/**
 * 10. Get Saved / Bookmarked Library Resource IDs for Authenticated User
 * GET /api/resources/saved
 */
export const getSavedResourceIds = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const rows = await prisma.savedLibraryResource.findMany({
      where: { userId },
      select: { resourceId: true },
      orderBy: { savedAt: 'desc' },
    });

    res.status(200).json({
      success: true,
      data: rows.map((r) => r.resourceId),
    });
  } catch (error: any) {
    console.error('Error in getSavedResourceIds:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 11. Toggle Save / Bookmark on a Library Resource
 * POST /api/resources/:id/save
 */
export const toggleSavedResource = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    const resourceId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    if (!resourceId) {
      res.status(400).json({ success: false, message: 'Resource ID is required' });
      return;
    }

    const existingBookmark = await prisma.savedLibraryResource.findUnique({
      where: {
        userId_resourceId: {
          userId,
          resourceId,
        },
      },
    });

    let saved: boolean;
    if (existingBookmark) {
      await prisma.savedLibraryResource.delete({
        where: { id: existingBookmark.id },
      });
      saved = false;
    } else {
      // Ensure resource exists before inserting bookmark
      const resourceExists = await prisma.libraryResource.findUnique({
        where: { id: resourceId },
        select: { id: true },
      });
      if (!resourceExists) {
        res.status(404).json({ success: false, message: 'Library resource not found' });
        return;
      }
      await prisma.savedLibraryResource.create({
        data: { userId, resourceId },
      });
      saved = true;
    }

    const rows = await prisma.savedLibraryResource.findMany({
      where: { userId },
      select: { resourceId: true },
    });

    res.status(200).json({
      success: true,
      resourceId,
      saved,
      data: rows.map((r) => r.resourceId),
    });
  } catch (error: any) {
    console.error('Error in toggleSavedResource:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};


