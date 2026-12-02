import { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { resourceDirectory } from '../middlewares/resourceUpload.middleware';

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

    let tenantId = user.tenantId;
    if (!tenantId) {
      const firstTenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' } });
      tenantId = firstTenant?.id || null;
    }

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

    if (!title || !title.trim()) {
      res.status(400).json({ success: false, message: 'Resource title is required' });
      return;
    }

    if (!subject || !subject.trim()) {
      res.status(400).json({ success: false, message: 'Subject is required' });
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
      if (pkg) finalPackageId = pkg.id;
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

    const resource = await prisma.libraryResource.create({
      data: {
        tenantId,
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
        fileUrl: fileUrl || null,
        fileName: sanitizedFileName || `${title.trim().replace(/\s+/g, '_')}.pdf`,
        fileSize: fileSize || '2.4 MB',
        fileType: fileType || 'pdf',
        coverImage: coverImage || null,
        hasMarkingScheme: Boolean(hasMarkingScheme),
        markingSchemeUrl: markingSchemeUrl || null,
        markingSchemeNotes: markingSchemeNotes || null,
        timeAllowedMinutes: timeAllowedMinutes ? parseInt(timeAllowedMinutes, 10) : 180,
        visibility: resolvedVisibility,
        status: status === 'draft' ? 'draft' : 'published',
        allowDownload: allowDownload !== undefined ? Boolean(allowDownload) : true,
      },
      include: {
        teacher: {
          include: {
            user: {
              select: { firstName: true, lastName: true, avatarUrl: true, email: true },
            },
          },
        },
        package: {
          select: { id: true, title: true, price: true },
        },
      },
    });

    res.status(201).json({
      success: true,
      message: 'Library resource uploaded successfully',
      data: resource,
    });
  } catch (error: any) {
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
    if (!tenantId && user?.role !== 'SUPER_ADMIN') {
      const firstTenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' } });
      tenantId = firstTenant?.id || null;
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
    const formatted = resources.map((r) => {
      const isOwner = teacherProfile && r.teacherId === teacherProfile.id;
      const isAdmin = user && (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN');

      let isLocked = false;

      if (r.visibility === 'SUBSCRIBERS_ONLY') {
        if (isOwner || isAdmin) {
          isLocked = false;
        } else if (studentProfile) {
          // Check if student has active subscription for this resource's package or tutor
          const hasActiveSub = studentProfile.packageSubscriptions?.some((sub: any) => {
            if (r.packageId && sub.packageId === r.packageId) return true;
            if (sub.package?.teacherId === r.teacherId) return true;
            return false;
          });
          const hasEnrollment = studentProfile.enrollments?.some((enr: any) => {
            if (enr.course?.teacherId === r.teacherId) return true;
            return false;
          });
          isLocked = !hasActiveSub && !hasEnrollment;
        } else {
          // Not subscribed or unauthenticated
          isLocked = true;
        }
      }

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
        fileUrl: isLocked ? null : r.fileUrl,
        fileName: r.fileName || 'Resource.pdf',
        fileSize: r.fileSize || '2.0 MB',
        fileType: r.fileType || 'pdf',
        coverImage: r.coverImage || undefined,
        hasMarkingScheme: r.hasMarkingScheme,
        markingSchemeUrl: isLocked ? null : r.markingSchemeUrl,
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
        isOwner: Boolean(isOwner),
        createdAt: r.createdAt.toISOString(),
      };
    });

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

    const resource = await prisma.libraryResource.findUnique({
      where: { id },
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

    // Prevent access to resources from another tenant
if (
  user?.role !== 'SUPER_ADMIN' &&
  user?.tenantId &&
  resource.tenantId !== user.tenantId
) {
  res.status(404).json({
    success: false,
    message: 'Resource not found',
  });
  return;
}

// Guests must not access resources without tenant context.
// Public access will require an explicitly validated tenant scope.
if (!user) {
  res.status(401).json({
    success: false,
    message: 'Authentication required to view this resource.',
  });
  return;
}

// Only the resource owner, tenant admin, or super admin
// may view unpublished resources.
if (resource.status !== 'published') {
  const isSuperAdmin = user.role === 'SUPER_ADMIN';
  const isTenantAdmin = user.role === 'ADMIN';

  let isOwner = false;

  if (user.role === 'TEACHER') {
    const teacher = await prisma.teacherProfile.findUnique({
      where: { userId: user.userId },
      select: { id: true },
    });

    isOwner = teacher?.id === resource.teacherId;
  }

  if (!isSuperAdmin && !isTenantAdmin && !isOwner) {
    res.status(404).json({
      success: false,
      message: 'Resource not found',
    });
    return;
  }
}

    let isLocked = false;
    let isOwner = false;

    if (user) {
      if (user.role === 'TEACHER') {
        const teacher = await prisma.teacherProfile.findUnique({ where: { userId: user.userId } });
        isOwner = teacher?.id === resource.teacherId;
      }

      if (
  resource.visibility === 'SUBSCRIBERS_ONLY' &&
  !isOwner &&
  user.role !== 'ADMIN' &&
  user.role !== 'SUPER_ADMIN'
) {
        const student = await getStudentProfile(user.userId);
        const hasSub = student?.packageSubscriptions?.some((sub: any) => {
          if (resource.packageId && sub.packageId === resource.packageId) return true;
          if (sub.package?.teacherId === resource.teacherId) return true;
          return false;
        });
        const hasEnrollment = student?.enrollments?.some((enr: any) => {
          if (enr.course?.teacherId === resource.teacherId) return true;
          return false;
        });
        isLocked = !hasSub && !hasEnrollment;
      }
    } else if (resource.visibility === 'SUBSCRIBERS_ONLY') {
      isLocked = true;
    }

    res.status(200).json({
      success: true,
      data: {
        ...resource,
        fileUrl: isLocked ? null : resource.fileUrl,
        markingSchemeUrl: isLocked ? null : resource.markingSchemeUrl,
        markingSchemeNotes: isLocked ? null : resource.markingSchemeNotes,
        isLocked,
        isOwner,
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
    const existing = await prisma.libraryResource.findUnique({ where: { id } });

    if (!existing) {
      res.status(404).json({ success: false, message: 'Resource not found' });
      return;
    }

    // Prevent cross-tenant resource updates
    if (
      user.role !== 'SUPER_ADMIN' &&
      user.tenantId &&
      existing.tenantId &&
      existing.tenantId !== user.tenantId
    ) {
      res.status(403).json({
        success: false,
        message: 'Forbidden: Resource does not belong to your tenant.',
      });
      return;
    }

    // Check ownership if teacher
    if (user.role === 'TEACHER') {
      const teacher = await prisma.teacherProfile.findUnique({ where: { userId: user.userId } });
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

    let resolvedVisibility: any = existing.visibility;
    if (visibility !== undefined) {
      resolvedVisibility =
        visibility?.toUpperCase() === 'SUBSCRIBERS_ONLY' || visibility?.toUpperCase() === 'PRIVATE'
          ? 'SUBSCRIBERS_ONLY'
          : 'PUBLIC';
    }

    const updated = await prisma.libraryResource.update({
      where: { id },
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
        fileUrl: fileUrl !== undefined ? fileUrl : existing.fileUrl,
        fileName: fileName !== undefined ? fileName : existing.fileName,
        fileSize: fileSize !== undefined ? fileSize : existing.fileSize,
        coverImage: coverImage !== undefined ? coverImage : existing.coverImage,
        hasMarkingScheme: hasMarkingScheme !== undefined ? Boolean(hasMarkingScheme) : existing.hasMarkingScheme,
        markingSchemeUrl: markingSchemeUrl !== undefined ? markingSchemeUrl : existing.markingSchemeUrl,
        markingSchemeNotes: markingSchemeNotes !== undefined ? markingSchemeNotes : existing.markingSchemeNotes,
        timeAllowedMinutes:
          timeAllowedMinutes !== undefined ? parseInt(timeAllowedMinutes, 10) : existing.timeAllowedMinutes,
        visibility: resolvedVisibility,
        packageId: packageId !== undefined ? packageId : existing.packageId,
        status: status !== undefined ? status : existing.status,
        allowDownload: allowDownload !== undefined ? Boolean(allowDownload) : existing.allowDownload,
      },
    });

    res.status(200).json({
      success: true,
      message: 'Resource updated successfully',
      data: updated,
    });
  } catch (error: any) {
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
    const existing = await prisma.libraryResource.findUnique({ where: { id } });

    if (!existing) {
      res.status(404).json({ success: false, message: 'Resource not found' });
      return;
    }

    // Prevent cross-tenant resource deletion
    if (
      user.role !== 'SUPER_ADMIN' &&
      user.tenantId &&
      existing.tenantId &&
      existing.tenantId !== user.tenantId
    ) {
      res.status(403).json({
        success: false,
        message: 'Forbidden: Resource does not belong to your tenant.',
      });
      return;
    }

    if (user.role === 'TEACHER') {
      const teacher = await prisma.teacherProfile.findUnique({ where: { userId: user.userId } });
      if (!teacher || teacher.id !== existing.teacherId) {
        res.status(403).json({ success: false, message: 'Forbidden: You can only delete your own uploads' });
        return;
      }
    }

    await prisma.libraryResource.delete({ where: { id } });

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
export const recordResourceView = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    await prisma.libraryResource.update({
      where: { id },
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
export const recordResourceDownload = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    await prisma.libraryResource.update({
      where: { id },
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
export const uploadResourceFileController = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ success: false, message: 'No file uploaded' });
      return;
    }
    const sizeMb = (req.file.size / (1024 * 1024)).toFixed(1);
    const fileUrl = `/api/resources/files/${req.file.filename}`;
    res.status(200).json({
      success: true,
      data: {
        fileUrl,
        fileName: req.file.originalname,
        fileSize: `${sizeMb} MB`,
        fileType: path.extname(req.file.originalname).replace('.', '').toUpperCase() || 'PDF',
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || 'File upload error' });
  }
};

/**
 * 9. Download / Stream Resource File
 * GET /api/resources/files/:filename
 */
export const downloadResourceFileController = async (req: Request, res: Response): Promise<void> => {
  try {
    const filename = req.params.filename;
    if (typeof filename !== 'string') {
      res.status(400).json({ success: false, message: 'Invalid filename' });
      return;
    }
    const safeFilename = path.basename(filename);
    const filePath = path.join(resourceDirectory, safeFilename);

    if (!fs.existsSync(filePath)) {
      res.status(404).json({ success: false, message: 'File not found on server' });
      return;
    }

    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(filePath, safeFilename);
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || 'Failed to download file' });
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


