import { Response } from 'express';
import { pipeline } from 'stream/promises';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { getPrivateObject } from '../services/privateFileStorage.service';
import { PrivateFileError, privateFileResponseHeaders, storePrivateFile, markPrivateFileForDeletion } from '../services/privateFileAssets.service';
import { MAX_PAYMENT_EVIDENCE_SIZE } from '../middlewares/privateFileUpload.middleware';
import { safeLegacyFileReference } from '../utils/legacyFileReference';

const sportsManagerRoles = new Set(['ADMIN', 'TEACHER', 'SUPER_ADMIN']);
const sportsAdminRoles = new Set(['ADMIN', 'SUPER_ADMIN']);

const getTenantId = (req: AuthenticatedRequest): string | null => req.user?.tenantId ?? null;

const requireSportsTenant = (req: AuthenticatedRequest, res: Response): string | null => {
  const tenantId = getTenantId(req);
  if (!req.user || !tenantId) {
    res.status(403).json({ success: false, message: 'A tenant account is required.' });
    return null;
  }
  return tenantId;
};

const requireSportsManager = (req: AuthenticatedRequest, res: Response): string | null => {
  if (!req.user || !sportsManagerRoles.has(req.user.role)) {
    res.status(403).json({ success: false, message: 'Sports management access is required.' });
    return null;
  }
  return requireSportsTenant(req, res);
};

const requireSportsAdmin = (req: AuthenticatedRequest, res: Response): string | null => {
  if (!req.user || !sportsAdminRoles.has(req.user.role)) {
    res.status(403).json({ success: false, message: 'Sports administration access is required.' });
    return null;
  }
  return requireSportsTenant(req, res);
};

const isPaymentReviewer = (role: string | undefined): boolean => role === 'ADMIN' || role === 'SUPER_ADMIN';
const paymentSlipPath = (paymentId: string): string => `/api/sports/payments/${paymentId}/slip`;

const canAccessRegistration = (user: AuthenticatedRequest['user'], registration: { userId: string; event?: { tenantId: string } }): boolean => {
  if (!user || !user.tenantId || registration.event?.tenantId !== user.tenantId) return false;
  if (isPaymentReviewer(user.role)) return true;
  return user.role === 'STUDENT' && registration.userId === user.userId;
};

const syncRegistrationPaymentStatus = async (
  tx: Prisma.TransactionClient,
  tenantId: string,
  registrationId: string,
): Promise<void> => {
  const registration = await tx.sportsRegistration.findFirst({
    where: { id: registrationId, event: { tenantId } },
    select: { eventFee: true },
  });
  if (!registration) throw new Error('Registration not found during payment update.');
  const [approved, pending, submitted, rejected] = await Promise.all([
    tx.sportsRegistrationPayment.aggregate({
      where: { tenantId, registrationId, status: 'APPROVED', currency: 'LKR' },
      _sum: { amount: true },
    }),
    tx.sportsRegistrationPayment.count({ where: { tenantId, registrationId, status: 'PENDING' } }),
    tx.sportsRegistrationPayment.count({ where: { tenantId, registrationId, status: 'SUBMITTED' } }),
    tx.sportsRegistrationPayment.count({ where: { tenantId, registrationId, status: 'REJECTED' } }),
  ]);
  const paid = registration.eventFee === 0 || (approved._sum.amount?.gte(registration.eventFee) ?? false);
  const paymentStatus = paid ? 'PAID' : submitted ? 'SUBMITTED' : pending ? 'PENDING' : rejected ? 'FAILED' : 'PENDING';
  await tx.sportsRegistration.updateMany({
    where: { id: registrationId, event: { tenantId } },
    data: { paymentStatus },
  });
};

/**
 * Get payment details for a specific registration
 */
export const getRegistrationPayments = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    const registrationId = typeof req.params.registrationId === 'string' ? req.params.registrationId : '';
    if (!registrationId) {
      res.status(400).json({ success: false, message: 'Registration ID is required.' });
      return;
    }

    const payments = await prisma.sportsRegistrationPayment.findMany({
      where: {
        registrationId,
        tenantId,
      },
      orderBy: { createdAt: 'desc' },
    });

    const registration = await prisma.sportsRegistration.findFirst({
      where: { id: registrationId, event: { tenantId } },
      select: { userId: true, event: { select: { tenantId: true } } },
    });
    if (!registration || !canAccessRegistration(req.user, registration)) {
      res.status(404).json({ success: false, message: 'Registration not found.' });
      return;
    }

    res.status(200).json({ success: true, data: payments.map((payment) => ({
      ...payment,
      paymentSlipUrl: safeLegacyFileReference(payment.paymentSlipUrl),
    })) });
  } catch (error: any) {
    console.error('Error fetching registration payments:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Create a payment record for a registration
 */
export const createPaymentRecord = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const user = req.user;
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    const { registrationId, amount, currency, paymentMethod, bankRefNo, notes } = req.body;

    if (!registrationId || typeof registrationId !== 'string' || !registrationId.trim()) {
      res.status(400).json({ success: false, message: 'Registration ID is required.' });
      return;
    }

    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ success: false, message: 'Amount must be a positive number.' });
      return;
    }
    if ((currency !== undefined && currency !== 'LKR') ||
        (paymentMethod !== undefined && paymentMethod !== 'BANK_TRANSFER')) {
      res.status(400).json({ success: false, message: 'Only LKR bank transfer payments are supported.' });
      return;
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "SportsRegistration" WHERE "id" = ${registrationId} FOR UPDATE`;
      const registration = await tx.sportsRegistration.findFirst({
        where: { id: registrationId, event: { tenantId } },
        include: { event: { select: { tenantId: true } } },
      });
      if (!registration || !canAccessRegistration(user, registration)) return { kind: 'not_found' as const };
      if (registration.eventFee <= 0 || amount !== registration.eventFee) return { kind: 'invalid_amount' as const };
      const existing = await tx.sportsRegistrationPayment.findFirst({
        where: { tenantId, registrationId, status: { in: ['PENDING', 'SUBMITTED', 'APPROVED'] } },
        select: { id: true },
      });
      if (existing) return { kind: 'exists' as const };
      const payment = await tx.sportsRegistrationPayment.create({
        data: {
          tenantId, registrationId, amount: new Prisma.Decimal(amount), currency: 'LKR',
          paymentMethod: 'BANK_TRANSFER',
          bankRefNo: typeof bankRefNo === 'string' ? bankRefNo.trim() || null : null,
          notes: typeof notes === 'string' ? notes.trim() || null : null,
          status: 'PENDING',
        },
      });
      await syncRegistrationPaymentStatus(tx, tenantId, registrationId);
      return { kind: 'created' as const, payment };
    });
    if (result.kind === 'not_found') {
      res.status(404).json({ success: false, message: 'Registration not found.' });
      return;
    }
    if (result.kind === 'invalid_amount') {
      res.status(400).json({ success: false, message: 'Payment must match the event registration fee.' });
      return;
    }
    if (result.kind === 'exists') {
      res.status(409).json({ success: false, message: 'A payment already exists for this event registration.' });
      return;
    }
    res.status(201).json({ success: true, data: result.payment });
  } catch (error: any) {
    console.error('Error creating payment record:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Submit a payment with slip upload
 */
export const submitPaymentWithSlip = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  let uploadedAssetId: string | undefined;
  let uploadTenantId: string | undefined;
  try {
    const user = req.user;
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    const { paymentId } = req.params;
    if (!paymentId || typeof paymentId !== 'string') {
      res.status(400).json({ success: false, message: 'Payment ID is required.' });
      return;
    }

    const { bankRefNo, notes } = req.body;
    const file = (req as any).file as Express.Multer.File | undefined;
    if (req.body?.slipUrl || req.body?.slipFileName || !file?.buffer) {
      res.status(400).json({ success: false, message: 'Payment slip is required.' });
      return;
    }
    if (file.size > MAX_PAYMENT_EVIDENCE_SIZE) {
      res.status(413).json({ success: false, message: 'The file exceeds the upload limit.' });
      return;
    }

    // Verify payment exists
    const payment = await prisma.sportsRegistrationPayment.findFirst({
      where: { id: paymentId, tenantId },
      include: { registration: { include: { event: { select: { tenantId: true } } } } },
    });

    if (!payment) {
      res.status(404).json({ success: false, message: 'Payment record not found.' });
      return;
    }

    // Check user is either the registrant or an admin
    if (user?.role !== 'STUDENT' || !canAccessRegistration(user, payment.registration)) {
      res.status(404).json({ success: false, message: 'Payment record not found.' });
      return;
    }
    if (payment.status !== 'PENDING') {
      res.status(409).json({ success: false, message: 'Payment evidence can no longer be submitted.' });
      return;
    }

    const stored = await storePrivateFile({
      file,
      tenantId,
      uploaderId: user.userId,
      category: 'SPORTS_PAYMENT_EVIDENCE',
      entityType: 'SPORTS_PAYMENT',
      entityId: payment.id,
      keyPrefix: `tenants/${tenantId}/sports-payments/${payment.id}`,
      maxBytes: MAX_PAYMENT_EVIDENCE_SIZE,
      allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    });
    uploadedAssetId = stored.assetId;
    uploadTenantId = tenantId;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "SportsRegistration" WHERE "id" = ${payment.registrationId} FOR UPDATE`;
      const changed = await tx.sportsRegistrationPayment.updateMany({
        where: { id: payment.id, tenantId, status: 'PENDING', registration: { userId: user.userId, event: { tenantId } } },
        data: {
          paymentSlipUrl: paymentSlipPath(payment.id),
          paymentSlipFileName: stored.verified.displayName,
          bankRefNo: typeof bankRefNo === 'string' ? bankRefNo.trim().slice(0, 120) || null : null,
          notes: typeof notes === 'string' ? notes.trim().slice(0, 1000) || null : null,
          status: 'SUBMITTED',
          submittedAt: new Date(),
        },
      });
      if (changed.count !== 1) throw new Error('Payment changed during submission.');
      await tx.fileAsset.updateMany({
        where: { tenantId, entityType: 'SPORTS_PAYMENT', entityId: payment.id, category: 'SPORTS_PAYMENT_EVIDENCE', status: 'AVAILABLE', id: { not: stored.assetId } },
        data: { status: 'DELETE_PENDING' },
      });
      await tx.fileAsset.update({ where: { id: stored.assetId }, data: { status: 'AVAILABLE' } });
      await syncRegistrationPaymentStatus(tx, tenantId, payment.registrationId);
      return tx.sportsRegistrationPayment.findFirst({
        where: { id: payment.id, tenantId },
        select: { id: true, status: true, paymentSlipUrl: true, paymentSlipFileName: true, submittedAt: true },
      });
    });
    res.status(200).json({ success: true, data: updated });
  } catch (error: any) {
    if (uploadedAssetId && uploadTenantId) {
      await markPrivateFileForDeletion(uploadedAssetId, uploadTenantId).catch(() => undefined);
    }
    console.error('Sports payment evidence submission failed.');
    const statusCode = error instanceof PrivateFileError ? error.statusCode : 500;
    res.status(statusCode).json({ success: false, message: error instanceof PrivateFileError ? error.message : 'Unable to submit payment evidence.' });
  }
};

/** Stream payment evidence only to the registrant or a same-tenant payment reviewer. */
export const downloadPaymentSlip = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;
    const paymentId = typeof req.params.paymentId === 'string' ? req.params.paymentId : '';
    const payment = await prisma.sportsRegistrationPayment.findFirst({
      where: { id: paymentId, tenantId },
      include: { registration: { include: { event: { select: { tenantId: true } } } } },
    });
    if (!payment || !canAccessRegistration(req.user, payment.registration)) {
      res.status(404).json({ success: false, message: 'File not found.' });
      return;
    }
    const asset = await prisma.fileAsset.findFirst({
      where: {
        tenantId,
        entityType: 'SPORTS_PAYMENT',
        entityId: payment.id,
        category: 'SPORTS_PAYMENT_EVIDENCE',
        status: 'AVAILABLE',
        deletedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!asset || payment.paymentSlipUrl !== paymentSlipPath(payment.id)) {
      res.status(404).json({ success: false, message: 'File not found.' });
      return;
    }
    const stream = await getPrivateObject(asset.storageKey);
    for (const [header, value] of Object.entries(privateFileResponseHeaders(asset.originalFilename, asset.verifiedMimeType))) res.setHeader(header, value);
    await pipeline(stream, res);
  } catch {
    if (!res.headersSent) res.status(503).json({ success: false, message: 'Payment evidence is temporarily unavailable.' });
  }
};

/**
 * List all payments for a tenant (admin only)
 */
export const listTenantPayments = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsAdmin(req, res);
    if (!tenantId) return;

    const { status, page = 1, limit = 20 } = req.query;
    const pageNum = Math.max(1, Number.parseInt(String(page)) || 1);
    const limitNum = Math.min(100, Math.max(1, Number.parseInt(String(limit)) || 20));
    const skip = (pageNum - 1) * limitNum;

    const where: Prisma.SportsRegistrationPaymentWhereInput = { tenantId };
    if (typeof status === 'string' && status.trim()) {
      where.status = status.trim() as any;
    }

    const [payments, total] = await Promise.all([
      prisma.sportsRegistrationPayment.findMany({
        where,
        include: {
          registration: {
            include: {
              user: { select: { firstName: true, lastName: true, email: true } },
              event: { select: { title: true, sportType: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limitNum,
      }),
      prisma.sportsRegistrationPayment.count({ where }),
    ]);

    res.status(200).json({
      success: true,
      data: payments.map((payment) => ({
        ...payment,
        paymentSlipUrl: safeLegacyFileReference(payment.paymentSlipUrl),
      })),
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (error: any) {
    console.error('Error listing tenant payments:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Approve a payment (admin only)
 */
export const approvePayment = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const admin = req.user;
    const tenantId = requireSportsAdmin(req, res);
    if (!tenantId) return;

    const { paymentId } = req.params;
    if (!paymentId || typeof paymentId !== 'string') {
      res.status(400).json({ success: false, message: 'Payment ID is required.' });
      return;
    }

    const { receiptNumber, notes } = req.body;

    const payment = await prisma.sportsRegistrationPayment.findFirst({
      where: { id: paymentId, tenantId },
    });

    if (!payment) {
      res.status(404).json({ success: false, message: 'Payment record not found.' });
      return;
    }

    if (payment.status !== 'SUBMITTED') {
      res.status(409).json({
        success: false,
        message: `Payment cannot be approved from ${payment.status} status.`,
      });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "SportsRegistration" WHERE "id" = ${payment.registrationId} FOR UPDATE`;
      const changed = await tx.sportsRegistrationPayment.updateMany({
        where: { id: paymentId, tenantId, status: 'SUBMITTED', registration: { event: { tenantId } } },
        data: {
          status: 'APPROVED',
          receiptNumber: typeof receiptNumber === 'string' && receiptNumber.trim() ? receiptNumber.trim() : null,
          notes: typeof notes === 'string' ? notes.trim() || null : null,
          approvedAt: new Date(),
          approvedBy: admin?.userId || 'system',
        },
      });
      if (changed.count !== 1) return null;
      await syncRegistrationPaymentStatus(tx, tenantId, payment.registrationId);
      const registration = await tx.sportsRegistration.findFirst({
        where: { id: payment.registrationId, event: { tenantId }, user: { tenantId } },
        select: { userId: true, event: { select: { title: true } } },
      });
      if (!registration) throw new Error('Registration not found during payment approval.');
      await tx.notification.create({ data: {
        tenantId, recipientId: registration.userId, type: 'PAYMENT_STATUS_CHANGE',
        title: 'Payment approved', message: `Your payment for ${registration.event.title} was approved.`,
        relatedEntityId: paymentId, relatedEntityType: 'PAYMENT', sentVia: 'IN_APP',
      } });
      return tx.sportsRegistrationPayment.findFirst({ where: { id: paymentId, tenantId } });
    });
    if (!updated) {
      res.status(409).json({ success: false, message: 'Payment state changed. Reload and retry.' });
      return;
    }

    res.status(200).json({ success: true, data: updated });
  } catch (error: any) {
    console.error('Error approving payment:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Reject a payment (admin only)
 */
export const rejectPayment = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsAdmin(req, res);
    if (!tenantId) return;

    const { paymentId } = req.params;
    if (!paymentId || typeof paymentId !== 'string') {
      res.status(400).json({ success: false, message: 'Payment ID is required.' });
      return;
    }

    const { rejectedReason } = req.body;
    if (!rejectedReason || typeof rejectedReason !== 'string' || !rejectedReason.trim()) {
      res.status(400).json({ success: false, message: 'Rejection reason is required.' });
      return;
    }

    const payment = await prisma.sportsRegistrationPayment.findFirst({
      where: { id: paymentId, tenantId },
    });

    if (!payment) {
      res.status(404).json({ success: false, message: 'Payment record not found.' });
      return;
    }

    if (payment.status !== 'SUBMITTED') {
      res.status(409).json({
        success: false,
        message: `Payment cannot be rejected from ${payment.status} status.`,
      });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "SportsRegistration" WHERE "id" = ${payment.registrationId} FOR UPDATE`;
      const changed = await tx.sportsRegistrationPayment.updateMany({
        where: { id: paymentId, tenantId, status: 'SUBMITTED', registration: { event: { tenantId } } },
        data: { status: 'REJECTED', rejectedReason: rejectedReason.trim(), rejectedAt: new Date() },
      });
      if (changed.count !== 1) return null;
      await syncRegistrationPaymentStatus(tx, tenantId, payment.registrationId);
      const registration = await tx.sportsRegistration.findFirst({
        where: { id: payment.registrationId, event: { tenantId }, user: { tenantId } },
        select: { userId: true, event: { select: { title: true } } },
      });
      if (!registration) throw new Error('Registration not found during payment rejection.');
      await tx.notification.create({ data: {
        tenantId, recipientId: registration.userId, type: 'PAYMENT_STATUS_CHANGE',
        title: 'Payment rejected', message: `Your payment for ${registration.event.title} was rejected. Check your registration for details.`,
        relatedEntityId: paymentId, relatedEntityType: 'PAYMENT', sentVia: 'IN_APP',
      } });
      return tx.sportsRegistrationPayment.findFirst({ where: { id: paymentId, tenantId } });
    });
    if (!updated) {
      res.status(409).json({ success: false, message: 'Payment state changed. Reload and retry.' });
      return;
    }

    res.status(200).json({ success: true, data: updated });
  } catch (error: any) {
    console.error('Error rejecting payment:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Get payment receipt (admin or payment owner)
 */
export const getPaymentReceipt = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const user = req.user;
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    const { paymentId } = req.params;
    if (!paymentId || typeof paymentId !== 'string') {
      res.status(400).json({ success: false, message: 'Payment ID is required.' });
      return;
    }

    const payment = await prisma.sportsRegistrationPayment.findFirst({
      where: { id: paymentId, tenantId },
      include: {
        registration: {
          include: {
            user: true,
            event: true,
          },
        },
      },
    });

    if (!payment) {
      res.status(404).json({ success: false, message: 'Payment record not found.' });
      return;
    }

    // Check authorization
    if (!canAccessRegistration(user, payment.registration)) {
      res.status(404).json({ success: false, message: 'Payment receipt not found.' });
      return;
    }
    if (payment.status !== 'APPROVED' || !payment.approvedAt) {
      res.status(409).json({ success: false, message: 'A receipt is available only after payment approval.' });
      return;
    }

    // Generate receipt data
    const receiptData = {
      receiptNumber: payment.receiptNumber || `RCP-${payment.id.substring(0, 8)}`,
      receiptDate: payment.approvedAt,
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
      paymentMethod: payment.paymentMethod,
      bankRefNo: payment.bankRefNo,
      studentName: `${payment.registration.user.firstName} ${payment.registration.user.lastName}`,
      studentEmail: payment.registration.user.email,
      eventName: payment.registration.event.title,
      eventDate: payment.registration.event.startDate,
      eventVenue: payment.registration.event.venue,
    };

    res.status(200).json({ success: true, data: receiptData });
  } catch (error: any) {
    console.error('Error getting payment receipt:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};
