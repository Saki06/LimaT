import { randomUUID } from 'crypto';
import { Response } from 'express';
import { pipeline } from 'stream/promises';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { MAX_PAYMENT_EVIDENCE_SIZE } from '../middlewares/privateFileUpload.middleware';
import { markPrivateFileForDeletion, PrivateFileError, privateFileResponseHeaders, storePrivateFile } from '../services/privateFileAssets.service';
import { getPrivateObject } from '../services/privateFileStorage.service';

const slipPath = (subscriptionId: string) => `/api/packages/subscriptions/${subscriptionId}/slip`;

/** Private bank-slip upload for the authenticated student's own package checkout. */
export const checkoutPackageWithEvidence = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  let uploadedAssetId: string | undefined;
  let tenantId: string | undefined;
  try {
    const user = req.user;
    if (!user || user.role !== 'STUDENT' || !user.tenantId) {
      res.status(user ? 403 : 401).json({ success: false, message: 'Student authentication is required.' });
      return;
    }
    tenantId = user.tenantId;
    if (req.body?.slipUrl || req.body?.slipFileName) {
      res.status(400).json({ success: false, message: 'Client-supplied file URLs and filenames are not accepted.' });
      return;
    }
    const profile = await prisma.studentProfile.findFirst({ where: { userId: user.userId, user: { tenantId } }, select: { id: true } });
    if (!profile) { res.status(404).json({ success: false, message: 'Student profile not found.' }); return; }
    const packageId = String(req.params.packageId || '');
    const pkg = await prisma.package.findFirst({
      where: { id: packageId, tenantId, isPublished: true },
      include: { courses: { include: { course: { select: { tenantId: true } } } }, teacher: { include: { user: { select: { firstName: true, lastName: true } } } } },
    });
    if (!pkg || pkg.courses.some((item) => item.course.tenantId !== tenantId)) {
      res.status(404).json({ success: false, message: 'Package is not available.' }); return;
    }
    const paymentMethod = String(req.body?.paymentMethod || 'CARD').toUpperCase() === 'BANK_SLIP' ? 'BANK_SLIP' : 'CARD';
    const file = (req as any).file as Express.Multer.File | undefined;
    if (paymentMethod === 'BANK_SLIP' && !file?.buffer) {
      res.status(400).json({ success: false, message: 'A bank-slip file upload is required.' }); return;
    }
    if (paymentMethod === 'CARD') {
      const card = String(req.body?.cardNumber || '').replace(/\s+/g, '');
      if (!/^\d{15,19}$/.test(card) || !/^(0[1-9]|1[0-2])\/\d{2}$/.test(String(req.body?.cardExpiry || '').trim()) || !/^\d{3,4}$/.test(String(req.body?.cardCvc || '').trim())) {
        res.status(400).json({ success: false, message: 'Valid payment details are required.' }); return;
      }
    }
    const existing = await prisma.packageSubscription.findFirst({ where: { packageId: pkg.id, studentId: profile.id } });
    if (existing?.status === 'ACTIVE' && new Date(existing.endDate) > new Date()) {
      res.status(409).json({ success: false, message: 'An active subscription already exists.' }); return;
    }
    if (paymentMethod === 'BANK_SLIP' && existing && !['PENDING', 'EXPIRED', 'CANCELLED'].includes(existing.status)) {
      res.status(409).json({ success: false, message: 'This subscription is not eligible for payment evidence.' }); return;
    }
    const subscriptionId = existing?.id || randomUUID();
    const now = new Date();
    const endDate = new Date(now.getTime() + Math.max(1, pkg.durationDays || 30) * 86_400_000);
    const receiptNo = `REC-${now.getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const bankRefNo = typeof req.body?.bankRefNo === 'string' ? req.body.bankRefNo.trim().slice(0, 120) : '';
    let stored: Awaited<ReturnType<typeof storePrivateFile>> | null = null;
    if (paymentMethod === 'BANK_SLIP' && file) {
      stored = await storePrivateFile({
        file, tenantId, uploaderId: user.userId, category: 'PACKAGE_PAYMENT_EVIDENCE', entityType: 'PACKAGE_SUBSCRIPTION', entityId: subscriptionId,
        keyPrefix: `tenants/${tenantId}/package-payments/${subscriptionId}`, maxBytes: MAX_PAYMENT_EVIDENCE_SIZE,
        allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
      });
      uploadedAssetId = stored.assetId;
    }
    const isSlip = paymentMethod === 'BANK_SLIP';
    const subscription = await prisma.$transaction(async (tx) => {
      const data = {
        packageId: pkg.id, studentId: profile.id, startDate: now, endDate, paidAmount: Number(pkg.price || 0),
        status: isSlip ? 'PENDING' as const : 'ACTIVE' as const, paymentMethod,
        receiptNo, bankRefNo: bankRefNo || null,
        slipUrl: stored ? slipPath(subscriptionId) : null,
        slipFileName: stored?.verified.displayName || null,
        paymentNotes: isSlip ? 'Bank deposit slip submitted, awaiting approval.' : null,
      };
      const saved = existing
        ? await tx.packageSubscription.update({ where: { id: subscriptionId }, data })
        : await tx.packageSubscription.create({ data: { id: subscriptionId, ...data } });
      if (existing) {
        await tx.fileAsset.updateMany({ where: { tenantId, entityType: 'PACKAGE_SUBSCRIPTION', entityId: subscriptionId, category: 'PACKAGE_PAYMENT_EVIDENCE', status: 'AVAILABLE' }, data: { status: 'DELETE_PENDING' } });
      }
      if (stored) {
        await tx.fileAsset.update({ where: { id: stored.assetId }, data: { status: 'AVAILABLE' } });
      }
      return saved;
    });
    uploadedAssetId = undefined;
    if (!isSlip) {
      await Promise.all(pkg.courses.map((item) => prisma.enrollment.upsert({
        where: { courseId_studentId: { courseId: item.courseId, studentId: profile.id } },
        create: { courseId: item.courseId, studentId: profile.id }, update: {},
      })));
    }
    res.status(existing ? 200 : 201).json({ success: true, message: isSlip ? 'Payment evidence submitted for review.' : 'Subscribed successfully.', data: {
      id: subscription.id, receiptNo: subscription.receiptNo, packageId: pkg.id, packageName: pkg.title,
      amount: subscription.paidAmount, currency: 'LKR', paymentMethod, bankRefNo: subscription.bankRefNo,
      slipUrl: stored ? slipPath(subscription.id) : null, slipFileName: stored?.verified.displayName || null,
      status: subscription.status.toLowerCase(), date: subscription.createdAt.toISOString().slice(0, 10),
      validUntil: subscription.endDate.toISOString().slice(0, 10),
      teacherName: pkg.teacher?.user ? `${pkg.teacher.user.firstName} ${pkg.teacher.user.lastName}` : 'Tutor Specialist',
      teacherId: pkg.teacherId,
    } });
  } catch (error) {
    if (uploadedAssetId && tenantId) await markPrivateFileForDeletion(uploadedAssetId, tenantId).catch(() => undefined);
    const statusCode = error instanceof PrivateFileError ? error.statusCode : 500;
    res.status(statusCode).json({ success: false, message: error instanceof PrivateFileError ? error.message : 'Unable to save the package payment.' });
  }
};

/** Stream package payment evidence only to its student, accepted parent, or same-tenant reviewer. */
export const downloadPackagePaymentEvidence = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) { res.status(401).json({ success: false, message: 'Authentication required.' }); return; }
    let tenantId = user.tenantId;
    if (user.role === 'SUPER_ADMIN') {
      tenantId = typeof req.query.tenantId === 'string' ? req.query.tenantId : null;
      if (!tenantId) { res.status(400).json({ success: false, message: 'Select a tenant to access this file.' }); return; }
    }
    if (!tenantId) { res.status(403).json({ success: false, message: 'Tenant scope is required.' }); return; }
    const subscriptionId = String(req.params.subscriptionId || '');
    const subscription = await prisma.packageSubscription.findFirst({
      where: { id: subscriptionId, package: { tenantId }, student: { user: { tenantId, role: 'STUDENT' } } },
      include: { package: { select: { id: true, tenantId: true, teacherId: true } }, student: { select: { id: true, userId: true, guardianId: true, linkRequests: { where: { tenantId, status: 'ACCEPTED', parent: { user: { tenantId, role: 'PARENT' } } }, select: { id: true } } } } },
    });
    if (!subscription) { res.status(404).json({ success: false, message: 'File not found.' }); return; }
    let allowed = user.role === 'SUPER_ADMIN' || user.role === 'ADMIN';
    if (user.role === 'STUDENT') allowed = subscription.student.userId === user.userId;
    if (user.role === 'PARENT') {
      const parentProfile = subscription.student.guardianId
        ? await prisma.parentProfile.findFirst({ where: { userId: user.userId, id: subscription.student.guardianId }, select: { id: true } })
        : null;
      if (parentProfile) {
        const blocked = await prisma.parentStudentLinkRequest.findFirst({
          where: { parentId: parentProfile.id, studentId: subscription.student.id, status: { in: ['PENDING', 'REJECTED'] } },
          select: { id: true },
        });
        allowed = subscription.student.linkRequests.length > 0 || !blocked;
      }
    }
    if (user.role === 'TEACHER') allowed = Boolean(await prisma.teacherProfile.findFirst({ where: { userId: user.userId, id: subscription.package.teacherId, user: { tenantId } }, select: { id: true } }));
    if (!allowed) { res.status(404).json({ success: false, message: 'File not found.' }); return; }
    const asset = await prisma.fileAsset.findFirst({ where: { tenantId, category: 'PACKAGE_PAYMENT_EVIDENCE', entityType: 'PACKAGE_SUBSCRIPTION', entityId: subscription.id, status: 'AVAILABLE', deletedAt: null }, orderBy: { createdAt: 'desc' } });
    if (!asset || subscription.slipUrl !== slipPath(subscription.id)) { res.status(404).json({ success: false, message: 'File not found.' }); return; }
    const stream = await getPrivateObject(asset.storageKey);
    for (const [header, value] of Object.entries(privateFileResponseHeaders(asset.originalFilename, asset.verifiedMimeType))) res.setHeader(header, value);
    await pipeline(stream, res);
  } catch {
    if (!res.headersSent) res.status(503).json({ success: false, message: 'Payment evidence is temporarily unavailable.' });
  }
};
