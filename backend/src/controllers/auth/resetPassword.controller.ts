import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../../config/prisma';
import { invalidateCachedAuthUser } from '../../middlewares/auth.middleware';
import {
  EMAIL_VERIFICATION_COOLDOWN_MS,
  buildAccountActivationUrl,
  constantTimeHashEquals,
  createAccountActivationToken,
  createPasswordResetCode,
  hashPasswordResetCode,
  isValidEmail,
  validatePassword,
} from './auth.utils';
import { sendAccountActivationLink, sendPasswordResetEmail } from '../../services/email.service';

const genericRequestMessage = 'If an eligible account exists for this email, instructions have been sent.';
const invalidCodeMessage = 'The reset code is invalid or expired. Request a new code and try again.';

const findEligibleUser = (email: string) => prisma.user.findFirst({
  where: { email: { equals: email, mode: 'insensitive' } },
  select: {
    id: true,
    email: true,
    firstName: true,
    isActive: true,
    emailVerified: true,
    mustChangePassword: true,
    tenantId: true,
  },
});

const tokenCooldownResponse = async (userId: string, purpose: string, res: Response): Promise<boolean> => {
  const latest = await prisma.emailVerificationToken.findFirst({
    where: { userId, purpose },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  if (!latest) return false;
  const elapsed = Date.now() - latest.createdAt.getTime();
  if (elapsed >= EMAIL_VERIFICATION_COOLDOWN_MS) return false;
  res.status(200).json({ success: true, message: genericRequestMessage });
  return true;
};

export const forgotPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const cleanEmail = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!isValidEmail(cleanEmail)) {
      res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
      return;
    }

    const user = await findEligibleUser(cleanEmail);
    if (!user || !user.isActive) {
      res.status(200).json({ success: true, message: genericRequestMessage });
      return;
    }

    if (user.mustChangePassword) {
      if (await tokenCooldownResponse(user.id, 'ACCOUNT_ACTIVATION', res)) return;
      const { rawToken } = await prisma.$transaction((tx) =>
        createAccountActivationToken(user.id, user.tenantId, tx)
      );
      await sendAccountActivationLink({
        to: user.email,
        name: user.firstName,
        activationUrl: buildAccountActivationUrl(rawToken),
      });
      res.status(200).json({ success: true, message: genericRequestMessage });
      return;
    }

    if (!user.emailVerified) {
      res.status(200).json({ success: true, message: genericRequestMessage });
      return;
    }
    if (await tokenCooldownResponse(user.id, 'PASSWORD_RESET', res)) return;

    const { code } = await prisma.$transaction((tx) =>
      createPasswordResetCode(user.id, user.tenantId, user.email, tx)
    );
    await sendPasswordResetEmail({ to: user.email, name: user.firstName, otp: code });
    res.status(200).json({ success: true, message: genericRequestMessage });
  } catch (error: any) {
    console.error('Forgot password request failed:', error?.message || 'Unknown error');
    res.status(500).json({ success: false, message: 'Unable to process the request right now.' });
  }
};

const loadResetChallenge = async (email: string, code: string) => {
  const user = await findEligibleUser(email);
  if (!user || !user.isActive || !user.emailVerified || user.mustChangePassword) return null;

  const challenge = await prisma.emailVerificationToken.findFirst({
    where: { userId: user.id, purpose: 'PASSWORD_RESET', usedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (!challenge || challenge.tenantId !== user.tenantId) return null;
  return { user, challenge, matches: constantTimeHashEquals(challenge.tokenHash, hashPasswordResetCode(email, code)) };
};

const countFailedAttempt = async (challenge: { id: string; attempts: number }) => {
  if (challenge.attempts >= 5) return 5;
  await prisma.emailVerificationToken.updateMany({
    where: { id: challenge.id, usedAt: null, attempts: { lt: 5 } },
    data: { attempts: { increment: 1 } },
  });
  return challenge.attempts + 1;
};

export const verifyResetCode = async (req: Request, res: Response): Promise<void> => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const code = typeof req.body.otp === 'string' ? req.body.otp.trim() : '';
    if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
      res.status(400).json({ success: false, message: invalidCodeMessage });
      return;
    }

    const context = await loadResetChallenge(email, code);
    if (!context || context.challenge.expiresAt <= new Date()) {
      res.status(400).json({ success: false, message: invalidCodeMessage });
      return;
    }
    if (context.challenge.attempts >= 5) {
      res.status(429).json({ success: false, message: 'Too many incorrect attempts. Request a new code.' });
      return;
    }
    if (!context.matches) {
      const attempts = await countFailedAttempt(context.challenge);
      res.status(attempts >= 5 ? 429 : 400).json({
        success: false,
        message: attempts >= 5 ? 'Too many incorrect attempts. Request a new code.' : invalidCodeMessage,
      });
      return;
    }

    res.status(200).json({ success: true, message: 'Reset code verified. Choose a new password.' });
  } catch (error: any) {
    console.error('Reset code verification failed:', error?.message || 'Unknown error');
    res.status(500).json({ success: false, message: 'Unable to verify the reset code right now.' });
  }
};

export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const code = typeof req.body.otp === 'string' ? req.body.otp.trim() : '';
    const newPassword = req.body.newPassword;
    if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
      res.status(400).json({ success: false, message: invalidCodeMessage });
      return;
    }
    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      res.status(400).json({ success: false, code: 'INVALID_PASSWORD', message: passwordError });
      return;
    }

    const context = await loadResetChallenge(email, code);
    if (!context || context.challenge.expiresAt <= new Date() || context.challenge.attempts >= 5) {
      res.status(context && context.challenge.attempts >= 5 ? 429 : 400).json({ success: false, message: invalidCodeMessage });
      return;
    }
    if (!context.matches) {
      const attempts = await countFailedAttempt(context.challenge);
      res.status(attempts >= 5 ? 429 : 400).json({ success: false, message: invalidCodeMessage });
      return;
    }

    const now = new Date();
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.$transaction(async (tx) => {
      const consumed = await tx.emailVerificationToken.updateMany({
        where: {
          id: context.challenge.id,
          userId: context.user.id,
          purpose: 'PASSWORD_RESET',
          tenantId: context.user.tenantId,
          usedAt: null,
          expiresAt: { gt: now },
          attempts: { lt: 5 },
        },
        data: { usedAt: now },
      });
      if (consumed.count !== 1) {
        throw Object.assign(new Error('Reset challenge unavailable'), { code: 'RESET_CHALLENGE_INVALID' });
      }

      const updated = await tx.user.updateMany({
        where: {
          id: context.user.id,
          tenantId: context.user.tenantId,
          isActive: true,
          emailVerified: true,
          mustChangePassword: false,
        },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      });
      if (updated.count !== 1) {
        throw Object.assign(new Error('Account changed while resetting password'), { code: 'RESET_CHALLENGE_INVALID' });
      }

      await tx.emailVerificationToken.deleteMany({
        where: {
          userId: context.user.id,
          purpose: 'PASSWORD_RESET',
          id: { not: context.challenge.id },
        },
      });
    });

    invalidateCachedAuthUser(context.user.id);
    res.status(200).json({
      success: true,
      requiresLogin: true,
      message: 'Password updated. Please sign in again.',
    });
  } catch (error: any) {
    if (error?.code === 'RESET_CHALLENGE_INVALID') {
      res.status(400).json({ success: false, message: invalidCodeMessage });
      return;
    }
    console.error('Password reset failed:', error?.message || 'Unknown error');
    res.status(500).json({ success: false, message: 'Unable to reset the password right now.' });
  }
};
