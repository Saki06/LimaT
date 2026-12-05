import { Response } from 'express';
import { pipeline } from 'stream/promises';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { getPrivateObject } from '../services/privateFileStorage.service';
import { PrivateFileError, privateFileResponseHeaders, storePrivateFile, markPrivateFileForDeletion } from '../services/privateFileAssets.service';
import { MAX_ASSIGNMENT_FILE_SIZE } from '../middlewares/privateFileUpload.middleware';
import { resolveTenantMutationScope } from '../utils/tenantAccess';

const assignmentReference = (assetId: string) => `/api/assignments/files/${assetId}`;

const teacherProfileId = async (userId: string, tenantId: string) => {
  const profile = await prisma.teacherProfile.findFirst({ where: { userId, user: { tenantId, role: 'TEACHER' } }, select: { id: true } });
  return profile?.id || null;
};

const studentProfile = async (userId: string, tenantId: string) => prisma.studentProfile.findFirst({
  where: { userId, user: { tenantId, role: 'STUDENT' } }, select: { id: true },
});

const studentCanReadAssignment = async (userId: string, studentTenantId: string, assignment: { id: string; tenantId: string; courseId: string | null; teacherId: string; status: string }) => {
  if (assignment.status !== 'PUBLISHED') return false;
  const student = await studentProfile(userId, studentTenantId);
  if (!student) return false;
  const assignmentTenantId = assignment.tenantId;
  if (!assignment.courseId) {
    const subscription = await prisma.packageSubscription.findFirst({
      where: {
        studentId: student.id, status: 'ACTIVE', endDate: { gte: new Date() },
        package: { tenantId: assignmentTenantId, teacherId: assignment.teacherId },
      }, select: { id: true },
    });
    return Boolean(subscription);
  }
  const [enrollment, subscription] = await Promise.all([
    prisma.enrollment.findFirst({ where: { studentId: student.id, courseId: assignment.courseId, course: { tenantId: assignmentTenantId } }, select: { id: true } }),
    prisma.packageSubscription.findFirst({
      where: {
        studentId: student.id, status: 'ACTIVE', endDate: { gte: new Date() },
        package: { tenantId: assignmentTenantId, OR: [{ teacherId: assignment.teacherId }, { courses: { some: { courseId: assignment.courseId, course: { tenantId: assignmentTenantId } } } }] },
      }, select: { id: true },
    }),
  ]);
  return Boolean(enrollment || subscription);
};

const canManageAssignment = async (req: AuthenticatedRequest, assignment: { tenantId: string; teacherId: string }, res: Response) => {
  const user = req.user;
  if (!user || !['TEACHER', 'ADMIN', 'SUPER_ADMIN'].includes(user.role)) {
    res.status(403).json({ success: false, message: 'Assignment file access is not authorized.' });
    return false;
  }
  const scope = await resolveTenantMutationScope(req, res);
  if (!scope) return false;
  if (scope.tenantId !== assignment.tenantId) {
    res.status(404).json({ success: false, message: 'Assignment not found.' });
    return false;
  }
  if (user.role === 'TEACHER') {
    const profileId = await teacherProfileId(user.userId, scope.tenantId);
    if (!profileId || profileId !== assignment.teacherId) {
      res.status(404).json({ success: false, message: 'Assignment not found.' });
      return false;
    }
  }
  return true;
};

export const uploadAssignmentAttachment = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  let uploadedAssetId: string | undefined;
  let tenantId: string | undefined;
  try {
    const user = req.user;
    if (!user) { res.status(401).json({ success: false, message: 'Authentication required.' }); return; }
    const assignmentId = String(req.params.id || '');
    const assignment = await prisma.assignment.findFirst({ where: { id: assignmentId, topicName: { not: 'ONLINE_QUIZ' } }, select: { id: true, tenantId: true, teacherId: true, attachmentUrl: true } });
    if (!assignment || !(await canManageAssignment(req, assignment, res))) {
      if (!res.headersSent) res.status(404).json({ success: false, message: 'Assignment not found.' });
      return;
    }
    const file = (req as any).file;
    if (!file?.buffer) { res.status(400).json({ success: false, message: 'An assignment file is required.' }); return; }
    tenantId = assignment.tenantId;
    const stored = await storePrivateFile({
      file, tenantId, uploaderId: user.userId, category: 'ASSIGNMENT_ATTACHMENT', entityType: 'ASSIGNMENT', entityId: assignment.id,
      keyPrefix: `tenants/${tenantId}/assignments/${assignment.id}`, maxBytes: MAX_ASSIGNMENT_FILE_SIZE,
      allowedMimeTypes: ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png', 'image/webp'],
    });
    uploadedAssetId = stored.assetId;
    await prisma.$transaction(async (tx) => {
      const current = await tx.assignment.findFirst({ where: { id: assignment.id, tenantId }, select: { attachmentUrl: true } });
      if (!current) throw new Error('Assignment changed before attachment was saved.');
      const oldAssetId = current.attachmentUrl?.startsWith('/api/assignments/files/') ? current.attachmentUrl.slice('/api/assignments/files/'.length) : null;
      const changed = await tx.assignment.updateMany({ where: { id: assignment.id, tenantId }, data: { attachmentUrl: assignmentReference(stored.assetId), attachmentName: stored.verified.displayName } });
      if (changed.count !== 1) throw new Error('Assignment changed before attachment was saved.');
      await tx.fileAsset.update({ where: { id: stored.assetId }, data: { status: 'AVAILABLE' } });
      if (oldAssetId && oldAssetId !== stored.assetId) {
        await tx.fileAsset.updateMany({ where: { id: oldAssetId, tenantId, entityType: 'ASSIGNMENT', entityId: assignment.id, status: 'AVAILABLE' }, data: { status: 'DELETE_PENDING' } });
      }
    });
    res.status(200).json({ success: true, data: { attachmentUrl: assignmentReference(stored.assetId), attachmentName: stored.verified.displayName } });
  } catch (error) {
    if (uploadedAssetId && tenantId) await markPrivateFileForDeletion(uploadedAssetId, tenantId).catch(() => undefined);
    const statusCode = error instanceof PrivateFileError ? error.statusCode : 500;
    res.status(statusCode).json({ success: false, message: error instanceof PrivateFileError ? error.message : 'The assignment file could not be saved.' });
  }
};

export const removeAssignmentAttachment = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const assignment = await prisma.assignment.findFirst({ where: { id: String(req.params.id || ''), topicName: { not: 'ONLINE_QUIZ' } }, select: { id: true, tenantId: true, teacherId: true, attachmentUrl: true } });
    if (!assignment || !(await canManageAssignment(req, assignment, res))) {
      if (!res.headersSent) res.status(404).json({ success: false, message: 'Assignment not found.' });
      return;
    }
    await prisma.$transaction(async (tx) => {
      const changed = await tx.assignment.updateMany({ where: { id: assignment.id, tenantId: assignment.tenantId, attachmentUrl: assignment.attachmentUrl }, data: { attachmentUrl: null, attachmentName: null } });
      if (changed.count !== 1) throw new Error('Assignment changed before attachment was removed.');
      if (assignment.attachmentUrl?.startsWith('/api/assignments/files/')) {
        const assetId = assignment.attachmentUrl.slice('/api/assignments/files/'.length);
        await tx.fileAsset.updateMany({ where: { id: assetId, tenantId: assignment.tenantId, entityType: 'ASSIGNMENT', entityId: assignment.id, status: 'AVAILABLE' }, data: { status: 'DELETE_PENDING' } });
      }
    });
    res.status(200).json({ success: true, data: { attachmentUrl: null, attachmentName: null } });
  } catch {
    res.status(500).json({ success: false, message: 'The assignment attachment could not be removed.' });
  }
};

export const downloadAssignmentAttachment = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) { res.status(401).json({ success: false, message: 'Authentication required.' }); return; }
    const scope = await resolveTenantMutationScope(req, res);
    if (!scope) return;
    const asset = await prisma.fileAsset.findFirst({ where: { id: String(req.params.assetId || ''), category: 'ASSIGNMENT_ATTACHMENT', entityType: 'ASSIGNMENT', status: 'AVAILABLE', deletedAt: null } });
    if (!asset || !asset.entityId || !asset.tenantId) { res.status(404).json({ success: false, message: 'File not found.' }); return; }
    const assignment = await prisma.assignment.findFirst({ where: { id: asset.entityId, tenantId: asset.tenantId, attachmentUrl: assignmentReference(asset.id), topicName: { not: 'ONLINE_QUIZ' } }, select: { id: true, tenantId: true, teacherId: true, courseId: true, status: true } });
    if (!assignment) { res.status(404).json({ success: false, message: 'File not found.' }); return; }
    let allowed = (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') && asset.tenantId === scope.tenantId;
    if (user.role === 'TEACHER') allowed = asset.tenantId === scope.tenantId && (await teacherProfileId(user.userId, scope.tenantId)) === assignment.teacherId;
    if (user.role === 'STUDENT') allowed = await studentCanReadAssignment(user.userId, scope.tenantId, assignment);
    if (!allowed) { res.status(404).json({ success: false, message: 'File not found.' }); return; }
    const stream = await getPrivateObject(asset.storageKey);
    for (const [header, value] of Object.entries(privateFileResponseHeaders(asset.originalFilename, asset.verifiedMimeType))) res.setHeader(header, value);
    await pipeline(stream, res);
  } catch {
    if (!res.headersSent) res.status(503).json({ success: false, message: 'Assignment file is temporarily unavailable.' });
  }
};

export const downloadSubmissionAttachment = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) { res.status(401).json({ success: false, message: 'Authentication required.' }); return; }
    const scope = await resolveTenantMutationScope(req, res);
    if (!scope) return;
    const submission = await prisma.assignmentSubmission.findFirst({
      where: { id: String(req.params.submissionId || ''), student: { user: { role: 'STUDENT' } } },
      include: { assignment: { select: { id: true, tenantId: true, teacherId: true, courseId: true, status: true } }, student: { select: { id: true, userId: true } } },
    });
    if (!submission) { res.status(404).json({ success: false, message: 'File not found.' }); return; }
    let allowed = (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') && submission.assignment.tenantId === scope.tenantId;
    if (user.role === 'TEACHER') allowed = submission.assignment.tenantId === scope.tenantId && (await teacherProfileId(user.userId, scope.tenantId)) === submission.assignment.teacherId;
    if (user.role === 'STUDENT') allowed = submission.student.userId === user.userId;
    if (!allowed) { res.status(404).json({ success: false, message: 'File not found.' }); return; }
    const asset = await prisma.fileAsset.findFirst({ where: { tenantId: submission.assignment.tenantId, entityType: 'ASSIGNMENT_SUBMISSION', entityId: submission.id, category: 'ASSIGNMENT_SUBMISSION', status: 'AVAILABLE', deletedAt: null } });
    if (!asset || submission.fileAttachmentUrl !== `/api/assignments/submissions/${submission.id}/file`) { res.status(404).json({ success: false, message: 'File not found.' }); return; }
    const stream = await getPrivateObject(asset.storageKey);
    for (const [header, value] of Object.entries(privateFileResponseHeaders(asset.originalFilename, asset.verifiedMimeType))) res.setHeader(header, value);
    await pipeline(stream, res);
  } catch {
    if (!res.headersSent) res.status(503).json({ success: false, message: 'Submission file is temporarily unavailable.' });
  }
};
