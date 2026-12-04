import { Request, Response } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../../config/prisma';
import {
  isValidEmail,
  hashToken,
  signUserToken,
  sanitizeUser,
  createEmailVerificationToken,
  createAccountActivationToken,
  buildEmailVerificationUrl,
  buildAccountActivationUrl,
  EMAIL_VERIFICATION_COOLDOWN_MS,
} from './auth.utils';
import { sendAccountActivationLink, sendEmailVerificationLink } from '../../services/email.service';

/**
 * POST /api/auth/verify-email
 * Validates a 32-byte (64-hex-char) single-use verification token, marks the user's email
 * as verified, and conditionally issues a JWT if the user and tenant are eligible for sign-in.
 */
export const verifyEmail = async (req: Request, res: Response): Promise<void> => {
  try {
    const { token } = req.body;

    if (!token || typeof token !== 'string') {
      res.status(400).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'Verification token is required.',
      });
      return;
    }

    const cleanToken = token.trim();
    if (!/^[a-fA-F0-9]{64}$/.test(cleanToken)) {
      res.status(400).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'This verification link is invalid or malformed.',
      });
      return;
    }

    const tokenHash = hashToken(cleanToken);

    const tokenRecord = await prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            tenant: true,
            studentProfile: true,
            teacherProfile: {
              select: {
                id: true,
                userId: true,
                employeeNo: true,
                specialization: true,
              },
            },
            parentProfile: true,
          },
        },
      },
    });

    if (!tokenRecord || !tokenRecord.user) {
      res.status(400).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'This verification link is invalid or has been replaced by a newer verification link.',
      });
      return;
    }

    if (tokenRecord.purpose !== 'EMAIL_VERIFICATION') {
      res.status(400).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'This verification link is invalid or has been replaced by a newer link.',
      });
      return;
    }

    if (tokenRecord.usedAt !== null) {
      res.status(400).json({
        success: false,
        code: 'TOKEN_ALREADY_USED',
        email: tokenRecord.user.email,
        message: 'This verification link has already been used. Please sign in to your account.',
      });
      return;
    }

    if (tokenRecord.expiresAt.getTime() < Date.now()) {
      res.status(400).json({
        success: false,
        code: 'TOKEN_EXPIRED',
        email: tokenRecord.user.email,
        message: 'This verification link has expired (links are valid for 15 minutes). Please request a new verification link.',
      });
      return;
    }

    // Atomically consume the token and mark the user as emailVerified
    const updatedUser = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const claimed = await tx.emailVerificationToken.updateMany({
        where: {
          id: tokenRecord.id,
          purpose: 'EMAIL_VERIFICATION',
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          usedAt: now,
        },
      });

      if (claimed.count !== 1) {
        const err: any = new Error('This verification link has already been used.');
        err.code = 'TOKEN_ALREADY_USED';
        throw err;
      }

      const verifiedUser = await tx.user.update({
        where: { id: tokenRecord.userId },
        data: {
          emailVerified: true,
          emailVerifiedAt: tokenRecord.user.emailVerifiedAt || now,
        },
        include: {
          tenant: true,
          studentProfile: true,
          teacherProfile: {
            select: {
              id: true,
              userId: true,
              employeeNo: true,
              specialization: true,
            },
          },
          parentProfile: true,
        },
      });

      // Verify referral when the referred student's email is verified
if (verifiedUser.studentProfile?.id) {
  await tx.studentReferral.updateMany({
    where: {
      referredStudentId: verifiedUser.studentProfile.id,
      status: 'PENDING',
    },
    data: {
      status: 'VERIFIED',
      verifiedAt: now,
    },
  });
}

      // Clean up any other remaining tokens for this user
      await tx.emailVerificationToken.deleteMany({
        where: {
          userId: tokenRecord.userId,
          purpose: 'EMAIL_VERIFICATION',
          id: { not: tokenRecord.id },
        },
      });

      return verifiedUser;
    });

    // Conditional auto-login: verify account isActive and tenant eligibility
    if (!updatedUser.isActive) {
      res.status(200).json({
        success: true,
        verified: true,
        autoLogin: false,
        message: 'Your email has been verified. Your account is currently inactive or awaiting administrator approval.',
      });
      return;
    }

    if (updatedUser.mustChangePassword) {
      res.status(200).json({
        success: true,
        verified: true,
        autoLogin: false,
        requiresActivation: true,
        message: 'Your email is verified. Complete account activation to set your password.',
      });
      return;
    }

    if (updatedUser.role !== Role.SUPER_ADMIN) {
      const tenant = updatedUser.tenant;
      if (
        !updatedUser.tenantId ||
        !tenant ||
        tenant.deletedAt !== null ||
        tenant.status === 'SUSPENDED' ||
        tenant.status === 'INACTIVE'
      ) {
        res.status(200).json({
          success: true,
          verified: true,
          autoLogin: false,
          message: 'Your email has been verified. However, your organization is currently inactive or suspended.',
        });
        return;
      }
    }

    const jwtToken = signUserToken({
      userId: updatedUser.id,
      email: updatedUser.email,
      role: updatedUser.role,
      tenantId: updatedUser.tenantId,
      tokenVersion: updatedUser.tokenVersion,
      firstName: updatedUser.firstName,
      lastName: updatedUser.lastName,
    });

    res.status(200).json({
      success: true,
      verified: true,
      autoLogin: true,
      message: 'Email verified successfully! Welcome to Newtoz LMS.',
      token: jwtToken,
      user: sanitizeUser(updatedUser),
    });
  } catch (error: any) {
    if (error?.code === 'TOKEN_ALREADY_USED') {
      res.status(400).json({
        success: false,
        code: 'TOKEN_ALREADY_USED',
        message: 'This verification link has already been used. Please sign in to your account.',
      });
      return;
    }
    console.error('Verify email error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while verifying email.',
    });
  }
};

/**
 * POST /api/auth/resend-verification
 * Generates and dispatches a fresh 15-minute verification link for an unverified account,
 * enforcing a 60-second per-account cooldown and preventing email enumeration.
 */
export const resendVerificationEmail = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email } = req.body;

    if (!email || typeof email !== 'string') {
      res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.',
      });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      res.status(400).json({
        success: false,
        message: 'Please enter a valid email address.',
      });
      return;
    }

    const genericResponse = {
      success: true,
      message: 'If an unverified account exists for this email address, a new verification link has been sent.',
    };

    const user = await prisma.user.findFirst({
      where: {
        email: { equals: cleanEmail, mode: 'insensitive' },
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        role: true,
        isActive: true,
        emailVerified: true,
        mustChangePassword: true,
        tenantId: true,
      },
    });

    // Return identical generic response if user does not exist or is inactive.
    if (!user || !user.isActive) {
      res.status(200).json(genericResponse);
      return;
    }

    const isAccountActivation = user.mustChangePassword;
    if (user.emailVerified && !isAccountActivation) {
      res.status(200).json(genericResponse);
      return;
    }

    // Enforce 60-second per-account cooldown
    const latestToken = await prisma.emailVerificationToken.findFirst({
      where: { userId: user.id, purpose: isAccountActivation ? 'ACCOUNT_ACTIVATION' : 'EMAIL_VERIFICATION' },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });

    if (latestToken) {
      const elapsedMs = Date.now() - latestToken.createdAt.getTime();
      if (elapsedMs < EMAIL_VERIFICATION_COOLDOWN_MS) {
        res.status(200).json(genericResponse);
        return;
      }
    }

    if (isAccountActivation) {
      const { rawToken } = await prisma.$transaction((tx) =>
        createAccountActivationToken(user.id, user.tenantId, tx)
      );
      await sendAccountActivationLink({
        to: user.email,
        name: user.firstName,
        activationUrl: buildAccountActivationUrl(rawToken),
      });
    } else {
      const { rawToken } = await prisma.$transaction((tx) => createEmailVerificationToken(user.id, tx));
      await sendEmailVerificationLink({
        to: user.email,
        name: user.firstName,
        verificationUrl: buildEmailVerificationUrl(rawToken),
        role: user.role,
      });
    }

    res.status(200).json(genericResponse);
  } catch (error: any) {
    console.error('Resend verification email error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while sending verification email.',
    });
  }
};
