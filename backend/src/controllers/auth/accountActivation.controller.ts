import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../../config/prisma';
import { invalidateCachedAuthUser } from '../../middlewares/auth.middleware';
import { hashToken, validatePassword } from './auth.utils';

const invalidActivationResponse = (res: Response): void => {
  res.status(400).json({
    success: false,
    code: 'INVALID_ACTIVATION',
    message: 'This account activation link is invalid, expired, or has already been used.',
  });
};

export const activateAccount = async (req: Request, res: Response): Promise<void> => {
  try {
    const { token, password } = req.body;
    if (typeof token !== 'string' || !/^[a-fA-F0-9]{64}$/.test(token.trim())) {
      invalidActivationResponse(res);
      return;
    }

    const passwordError = validatePassword(password);
    if (passwordError) {
      res.status(400).json({ success: false, code: 'INVALID_PASSWORD', message: passwordError });
      return;
    }

    const tokenRecord = await prisma.emailVerificationToken.findUnique({
      where: { tokenHash: hashToken(token.trim()) },
      include: {
        user: { select: { id: true, tenantId: true, mustChangePassword: true } },
      },
    });
    const now = new Date();
    if (
      !tokenRecord ||
      tokenRecord.purpose !== 'ACCOUNT_ACTIVATION' ||
      tokenRecord.usedAt !== null ||
      tokenRecord.expiresAt <= now ||
      !tokenRecord.user.mustChangePassword ||
      tokenRecord.tenantId !== tokenRecord.user.tenantId
    ) {
      invalidActivationResponse(res);
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.emailVerificationToken.updateMany({
        where: {
          id: tokenRecord.id,
          userId: tokenRecord.userId,
          purpose: 'ACCOUNT_ACTIVATION',
          tenantId: tokenRecord.tenantId,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) {
        throw Object.assign(new Error('Activation token unavailable'), { code: 'INVALID_ACTIVATION' });
      }

      const activated = await tx.user.updateMany({
        where: {
          id: tokenRecord.userId,
          tenantId: tokenRecord.tenantId,
          mustChangePassword: true,
        },
        data: {
          passwordHash,
          mustChangePassword: false,
          emailVerified: true,
          emailVerifiedAt: now,
          tokenVersion: { increment: 1 },
        },
      });
      if (activated.count !== 1) {
        throw Object.assign(new Error('Account activation no longer applies'), { code: 'INVALID_ACTIVATION' });
      }

      await tx.emailVerificationToken.deleteMany({
        where: {
          userId: tokenRecord.userId,
          purpose: 'ACCOUNT_ACTIVATION',
          id: { not: tokenRecord.id },
        },
      });
    });

    invalidateCachedAuthUser(tokenRecord.userId);
    res.status(200).json({
      success: true,
      message: 'Account activated. You can now sign in with your new password.',
    });
  } catch (error: any) {
    if (error?.code === 'INVALID_ACTIVATION') {
      invalidActivationResponse(res);
      return;
    }
    console.error('Account activation failed:', error?.message || 'Unknown error');
    res.status(500).json({ success: false, message: 'Unable to activate the account right now.' });
  }
};

export const changePassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as Request & { user?: { userId: string } }).user?.userId;
    const { currentPassword, newPassword } = req.body;
    if (!userId || typeof currentPassword !== 'string') {
      res.status(400).json({ success: false, message: 'Current and new passwords are required.' });
      return;
    }

    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      res.status(400).json({ success: false, code: 'INVALID_PASSWORD', message: passwordError });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true, mustChangePassword: true, tokenVersion: true },
    });
    if (!user || user.mustChangePassword || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      res.status(401).json({ success: false, message: 'Current password is incorrect.' });
      return;
    }
    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      res.status(400).json({ success: false, message: 'Choose a password different from your current password.' });
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    const changed = await prisma.user.updateMany({
      where: { id: user.id, tokenVersion: user.tokenVersion, mustChangePassword: false },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    if (changed.count !== 1) {
      res.status(409).json({ success: false, message: 'Password changed in another session. Please sign in again.' });
      return;
    }

    invalidateCachedAuthUser(user.id);
    res.status(200).json({ success: true, requiresLogin: true, message: 'Password updated. Please sign in again.' });
  } catch (error: any) {
    console.error('Password change failed:', error?.message || 'Unknown error');
    res.status(500).json({ success: false, message: 'Unable to update the password right now.' });
  }
};
