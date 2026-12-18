import crypto from "node:crypto";
import { PrismaClient, Role, TokenPurpose } from "../../../generated/prisma-client";

function generateStudentIdNo(): string {
  return `NTZ-S-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
}

function generateReferralCode(): string {
  return `NTZ-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

/**
 * AuthRepository operates strictly through the auth/worker DB client (newtoz_worker_role),
 * which holds WRK RLS policies on User, StudentProfile, ParentProfile, RefreshToken,
 * RevokedToken, and EmailVerificationToken.
 * NEVER uses newtoz_migrator, newtoz_security_owner, or newtoz_superadmin_role.
 */
export class AuthRepository {
  constructor(private readonly authPrisma: PrismaClient) {}

  async findPlatformCommonTenantId(): Promise<string | null> {
    const tenant = await this.authPrisma.tenant.findFirst({
      where: { type: "PLATFORM_COMMON", status: "ACTIVE", deletedAt: null },
      select: { id: true },
    });
    return tenant?.id ?? null;
  }

  async findUserByEmailLower(email: string) {
    return this.authPrisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    });
  }

  async findUserById(userId: string) {
    return this.authPrisma.user.findUnique({
      where: { id: userId },
    });
  }

  /**
   * Atomically creates User + Role-appropriate Profile (StudentProfile or ParentProfile)
   * + hashed EmailVerificationToken in a single PostgreSQL transaction.
   * Never creates TeacherProfile (tutors must use POST /api/v1/teachers/onboard).
   */
  async createUserWithProfileAndVerificationToken(params: {
    tenantId: string;
    email: string;
    passwordHash: string;
    firstName: string;
    lastName: string;
    role: "STUDENT" | "PARENT";
    tokenHash: string;
    tokenExpiresAt: Date;
  }) {
    return this.authPrisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          tenantId: params.tenantId,
          email: params.email,
          passwordHash: params.passwordHash,
          firstName: params.firstName,
          lastName: params.lastName,
          role: params.role === "PARENT" ? Role.PARENT : Role.STUDENT,
          isActive: true,
          emailVerified: false,
        },
      });

      let studentProfileId: string | null = null;
      let parentProfileId: string | null = null;

      if (params.role === "STUDENT") {
        const studentProfile = await tx.studentProfile.create({
          data: {
            tenantId: params.tenantId,
            userId: user.id,
            studentIdNo: generateStudentIdNo(),
            referralCode: generateReferralCode(),
          },
          select: { id: true },
        });
        studentProfileId = studentProfile.id;
      } else if (params.role === "PARENT") {
        const parentProfile = await tx.parentProfile.create({
          data: {
            tenantId: params.tenantId,
            userId: user.id,
          },
          select: { id: true },
        });
        parentProfileId = parentProfile.id;
      }

      await tx.emailVerificationToken.create({
        data: {
          tenantId: params.tenantId,
          userId: user.id,
          purpose: TokenPurpose.EMAIL_VERIFY,
          tokenHash: params.tokenHash,
          expiresAt: params.tokenExpiresAt,
        },
      });

      return { user, studentProfileId, parentProfileId };
    });
  }

  async issueFreshPurposeToken(params: {
    tenantId: string;
    userId: string;
    purpose: TokenPurpose;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void> {
    await this.authPrisma.$transaction(async (tx) => {
      // Invalidate any prior unconsumed tokens for this user + purpose to prevent replay
      await tx.emailVerificationToken.updateMany({
        where: {
          userId: params.userId,
          purpose: params.purpose,
          consumedAt: null,
        },
        data: { consumedAt: new Date() },
      });

      await tx.emailVerificationToken.create({
        data: {
          tenantId: params.tenantId,
          userId: params.userId,
          purpose: params.purpose,
          tokenHash: params.tokenHash,
          expiresAt: params.expiresAt,
        },
      });
    });
  }

  async updateLastLogin(userId: string): Promise<void> {
    await this.authPrisma.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });
  }

  async createRefreshToken(params: {
    userId: string;
    tokenHash: string;
    familyId: string;
    expiresAt: Date;
    userAgent?: string;
    ipAddress?: string;
  }) {
    return this.authPrisma.refreshToken.create({ data: params });
  }

  async findRefreshTokenByHash(tokenHash: string) {
    return this.authPrisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
  }

  async revokeRefreshToken(id: string): Promise<void> {
    await this.authPrisma.refreshToken.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
  }

  async revokeRefreshTokenFamily(familyId: string, userId: string): Promise<void> {
    await this.authPrisma.$transaction([
      this.authPrisma.refreshToken.updateMany({
        where: { familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.authPrisma.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
      }),
    ]);
  }

  async insertRevokedAccessToken(params: { tokenHash: string; userId: string; expiresAt: Date }): Promise<void> {
    await this.authPrisma.revokedToken.upsert({
      where: { tokenHash: params.tokenHash },
      create: params,
      update: {},
    });
  }

  async isAccessTokenRevoked(tokenHash: string): Promise<boolean> {
    const row = await this.authPrisma.revokedToken.findUnique({
      where: { tokenHash },
      select: { expiresAt: true },
    });
    return Boolean(row && row.expiresAt > new Date());
  }

  async consumeEmailVerificationToken(tokenHash: string) {
    return this.authPrisma.$transaction(async (tx) => {
      const record = await tx.emailVerificationToken.findUnique({
        where: { tokenHash },
      });
      if (
        !record ||
        record.purpose !== TokenPurpose.EMAIL_VERIFY ||
        record.consumedAt !== null ||
        record.expiresAt <= new Date()
      ) {
        return null;
      }

      // Atomic one-time consumption prevents concurrent replay
      const claimed = await tx.emailVerificationToken.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (claimed.count !== 1) {
        return null;
      }

      const user = await tx.user.update({
        where: { id: record.userId },
        data: { emailVerified: true },
      });

      return user;
    });
  }

  /**
   * Atomically consumes a valid single-use PASSWORD_RESET token, updates passwordHash,
   * increments User.tokenVersion (invalidating all existing JWTs via Nonce Broker),
   * and revokes all active RefreshToken rows for the user.
   */
  async consumePasswordResetTokenAndUpdatePassword(tokenHash: string, newPasswordHash: string) {
    return this.authPrisma.$transaction(async (tx) => {
      const record = await tx.emailVerificationToken.findUnique({
        where: { tokenHash },
      });
      if (
        !record ||
        record.purpose !== TokenPurpose.PASSWORD_RESET ||
        record.consumedAt !== null ||
        record.expiresAt <= new Date()
      ) {
        return null;
      }

      const user = await tx.user.findUnique({
        where: { id: record.userId },
        select: { id: true, isActive: true, deletedAt: true },
      });
      if (!user || !user.isActive || user.deletedAt !== null) {
        return null;
      }

      const claimed = await tx.emailVerificationToken.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (claimed.count !== 1) {
        return null;
      }

      // Also consume any other unused PASSWORD_RESET tokens for this user
      await tx.emailVerificationToken.updateMany({
        where: {
          userId: record.userId,
          purpose: TokenPurpose.PASSWORD_RESET,
          consumedAt: null,
        },
        data: { consumedAt: new Date() },
      });

      // Revoke all active refresh tokens
      await tx.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      // Update password hash and increment tokenVersion to invalidate all active access JWTs
      const updatedUser = await tx.user.update({
        where: { id: record.userId },
        data: {
          passwordHash: newPasswordHash,
          tokenVersion: { increment: 1 },
        },
      });

      return updatedUser;
    });
  }
}
