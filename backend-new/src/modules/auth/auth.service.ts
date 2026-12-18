import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { Role, TokenPurpose } from "../../../generated/prisma-client";
import { SECURITY_CONSTANTS } from "../../common/constants/security";
import { AppError } from "../../common/errors/app-error";
import { generateSecureToken, hashPassword, sha256Hex, verifyPassword } from "../../utils/crypto";
import {
  EmailDeliveryAdapter,
  EmailDeliveryResult,
  UnconfiguredEmailDeliveryAdapter,
} from "../../utils/email.adapter";
import { AuthChallengeDispatcher } from "../../infrastructure/queues/auth-challenge.dispatcher";
import { AuthServiceClient } from "../../services/auth-service/ipc.client";
import { AuthRepository } from "./auth.repository";
import {
  ChangePasswordInput,
  ForgotPasswordInput,
  GoogleAuthInput,
  LoginInput,
  LogoutInput,
  RefreshInput,
  RegisterChallengeInput,
  RegisterInput,
  ResendVerificationInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from "./auth.schemas";
import { AuthTokenPair, PublicUserDto, RegisterResult } from "./auth.types";

const PASSWORD_RESET_TOKEN_TTL_SECONDS = 50;

export interface AuthServiceOptions {
  /**
   * Optional legacy repository (injected ONLY by pre-Phase-A.5 integration tests).
   * Standalone `api-user` NEVER passes `userPrisma` here.
   */
  repository?: AuthRepository;
  /**
   * Authenticated IPC client to dedicated `auth-service` (`newtoz_auth_role`).
   */
  authServiceClient?: AuthServiceClient;
  authChallengeDispatcher?: AuthChallengeDispatcher;
  jwtSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
  emailAdapter?: EmailDeliveryAdapter;
}

function toPublicUserDto(user: {
  id: string;
  tenantId: string | null;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  isActive: boolean;
  emailVerified: boolean;
}): PublicUserDto {
  return {
    id: user.id,
    tenantId: user.tenantId,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    isActive: user.isActive,
    emailVerified: user.emailVerified,
  };
}

export class AuthService {
  private readonly repo?: AuthRepository;
  private readonly authServiceClient?: AuthServiceClient;
  private readonly authChallengeDispatcher?: AuthChallengeDispatcher;
  private readonly jwtSecret: string;
  private readonly jwtIssuer: string;
  private readonly jwtAudience: string;
  private readonly emailAdapter: EmailDeliveryAdapter;

  constructor(options: AuthServiceOptions) {
    this.repo = options.repository;
    this.authServiceClient = options.authServiceClient;
    this.authChallengeDispatcher = options.authChallengeDispatcher;
    this.jwtSecret = options.jwtSecret;
    this.jwtIssuer = options.jwtIssuer;
    this.jwtAudience = options.jwtAudience;
    this.emailAdapter = options.emailAdapter ?? new UnconfiguredEmailDeliveryAdapter();
  }

  /**
   * Step 1 of challenge-first registration: enqueues a token-free job for the isolated worker
   * to create an encrypted outbox challenge. Always returns generic `{ accepted: true }` to prevent enumeration.
   */
  async requestRegistrationChallenge(input: RegisterChallengeInput): Promise<{ accepted: true }> {
    if (!this.authChallengeDispatcher) {
      throw AppError.serviceUnavailable(
        "Registration challenge delivery service is not configured",
        "AUTH_CHALLENGE_UNAVAILABLE"
      );
    }
    await this.authChallengeDispatcher.enqueueRegistrationChallenge({
      email: input.email,
      intent: input.role,
    });
    return { accepted: true };
  }

  private requireLegacyRepository(operation: string): AuthRepository {
    if (!this.repo) {
      throw AppError.serviceUnavailable(
        `Authentication flow '${operation}' is not yet wired to dedicated auth-service; direct userPrisma fallback is disabled`,
        "AUTH_SERVICE_FLOW_NOT_IMPLEMENTED"
      );
    }
    return this.repo;
  }

  signAccessToken(user: { id: string; role: Role; tenantId: string | null; tokenVersion: number }): string {
    return jwt.sign(
      {
        sub: user.id,
        role: user.role,
        tenantId: user.tenantId,
        tokenVersion: user.tokenVersion,
      },
      this.jwtSecret,
      {
        algorithm: "HS256",
        issuer: this.jwtIssuer,
        audience: this.jwtAudience,
        expiresIn: SECURITY_CONSTANTS.ACCESS_TOKEN_TTL_SECONDS,
      }
    );
  }

  async register(
    input: RegisterInput
  ): Promise<
    RegisterResult & {
      studentProfileId: string | null;
      parentProfileId: string | null;
      emailDelivery: EmailDeliveryResult;
      rawVerificationToken: string;
    }
  > {
    if (input.role !== "STUDENT" && input.role !== "PARENT") {
      throw AppError.badRequest(
        "Ordinary registration supports STUDENT and PARENT roles only",
        "INVALID_REGISTRATION_ROLE"
      );
    }

    // Primary challenge-first path via dedicated auth-service (`auth_internal.complete_user_registration`)
    if (this.authServiceClient) {
      if (!input.challengeToken) {
        throw AppError.badRequest(
          "A valid challengeToken from POST /api/v1/auth/register/challenge is required",
          "CHALLENGE_TOKEN_REQUIRED"
        );
      }
      const completed = await this.authServiceClient.completeRegistration({
        challengeToken: input.challengeToken,
        password: input.password,
        firstName: input.firstName,
        lastName: input.lastName,
      });
      return {
        user: completed.user,
        studentProfileId: completed.studentProfileId,
        parentProfileId: completed.parentProfileId,
        verificationRequired: !completed.user.emailVerified,
        emailDelivery: { delivered: true, provider: "challenge-outbox" },
        rawVerificationToken: "",
      };
    }

    const repo = this.requireLegacyRepository("register");
    if (!input.email) {
      throw AppError.badRequest("Email is required", "VALIDATION_ERROR");
    }
    const existing = await repo.findUserByEmailLower(input.email);
    if (existing) {
      throw AppError.conflict("Unable to complete registration with the provided email", "EMAIL_CONFLICT");
    }

    const commonTenantId = await repo.findPlatformCommonTenantId();
    if (!commonTenantId) {
      throw AppError.serviceUnavailable("Platform tenant is not initialized", "TENANT_NOT_INITIALIZED");
    }

    const passwordHash = await hashPassword(input.password);
    const rawVerificationToken = generateSecureToken(32);
    const tokenHash = sha256Hex(rawVerificationToken);
    const tokenExpiresAt = new Date(Date.now() + SECURITY_CONSTANTS.EMAIL_TOKEN_TTL_MINUTES * 60 * 1000);

    const created = await repo.createUserWithProfileAndVerificationToken({
      tenantId: commonTenantId,
      email: input.email,
      passwordHash,
      firstName: input.firstName,
      lastName: input.lastName,
      role: input.role,
      tokenHash,
      tokenExpiresAt,
    });

    const emailDelivery = await this.emailAdapter.sendVerificationEmail({
      to: created.user.email,
      firstName: created.user.firstName,
      token: rawVerificationToken,
      expiresInMinutes: SECURITY_CONSTANTS.EMAIL_TOKEN_TTL_MINUTES,
    });

    return {
      user: toPublicUserDto(created.user),
      studentProfileId: created.studentProfileId,
      parentProfileId: created.parentProfileId,
      verificationRequired: true,
      emailDelivery,
      rawVerificationToken,
    };
  }

  async login(
    input: LoginInput,
    meta?: { userAgent?: string; ipAddress?: string }
  ): Promise<{ user: PublicUserDto; tokens: AuthTokenPair }> {
    if (this.authServiceClient) {
      return this.authServiceClient.login({
        email: input.email,
        password: input.password,
        userAgent: meta?.userAgent ?? null,
        ipAddress: meta?.ipAddress ?? null,
      });
    }
    if (!this.repo) {
      throw AppError.serviceUnavailable("Authentication service is not configured", "AUTH_SERVICE_UNAVAILABLE");
    }
    const repo = this.repo;
    const user = await repo.findUserByEmailLower(input.email);
    // Generic failure message for missing user, soft-deleted, inactive, or wrong password
    if (!user || !user.isActive || user.deletedAt !== null || !user.passwordHash) {
      throw AppError.unauthorized("Invalid email or password", "INVALID_CREDENTIALS");
    }

    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      throw AppError.unauthorized("Invalid email or password", "INVALID_CREDENTIALS");
    }

    await repo.updateLastLogin(user.id);
    const tokens = await this.issueTokenPair(user, crypto.randomUUID(), meta);
    return { user: toPublicUserDto(user), tokens };
  }

  async googleAuth(
    input: GoogleAuthInput,
    meta?: { userAgent?: string; ipAddress?: string }
  ): Promise<{ user: PublicUserDto; tokens: AuthTokenPair }> {
    if (!this.authServiceClient?.googleLogin) {
      throw AppError.serviceUnavailable("Google authentication service is not configured", "AUTH_SERVICE_UNAVAILABLE");
    }
    return this.authServiceClient.googleLogin({
      credential: input.credential,
      userAgent: meta?.userAgent ?? null,
      ipAddress: meta?.ipAddress ?? null,
    });
  }

  async refresh(
    input: RefreshInput,
    meta?: { userAgent?: string; ipAddress?: string }
  ): Promise<{ tokens: AuthTokenPair }> {
    // Primary path: dedicated auth-service over authenticated IPC (atomic auth_internal.rotate_refresh_token)
    if (this.authServiceClient) {
      return this.authServiceClient.refresh({
        refreshToken: input.refreshToken,
        userAgent: meta?.userAgent ?? null,
        ipAddress: meta?.ipAddress ?? null,
      });
    }

    // Fail closed in standalone api-user when authServiceClient is unconfigured (NEVER falls back to userPrisma)
    if (!this.repo) {
      throw AppError.serviceUnavailable("Authentication service is not configured", "AUTH_SERVICE_UNAVAILABLE");
    }

    const tokenHash = sha256Hex(input.refreshToken);
    const existing = await this.repo.findRefreshTokenByHash(tokenHash);

    if (!existing) {
      throw AppError.unauthorized("Invalid refresh token", "INVALID_REFRESH_TOKEN");
    }

    // Reuse / replay detection: if an already-revoked refresh token is replayed, revoke entire family & bump tokenVersion!
    if (existing.revokedAt !== null) {
      await this.repo.revokeRefreshTokenFamily(existing.familyId, existing.userId);
      throw AppError.unauthorized("Refresh token reuse detected; session revoked", "REFRESH_TOKEN_REPLAY");
    }

    if (existing.expiresAt <= new Date() || !existing.user.isActive || existing.user.deletedAt !== null) {
      await this.repo.revokeRefreshToken(existing.id);
      throw AppError.unauthorized("Refresh token expired or session invalid", "INVALID_REFRESH_TOKEN");
    }

    // Rotate refresh token within same family
    await this.repo.revokeRefreshToken(existing.id);
    const tokens = await this.issueTokenPair(existing.user, existing.familyId, meta);
    return { tokens };
  }

  async logout(rawAccessToken: string, userId: string, input: LogoutInput): Promise<void> {
    if (this.authServiceClient) {
      await this.authServiceClient.logout({
        accessToken: rawAccessToken,
        refreshToken: input.refreshToken ?? null,
      });
      return;
    }
    if (!this.repo) {
      throw AppError.serviceUnavailable("Authentication service is not configured", "AUTH_SERVICE_UNAVAILABLE");
    }
    const repo = this.repo;
    const decoded = jwt.decode(rawAccessToken) as { exp?: number } | null;
    const expiresAt = decoded?.exp
      ? new Date(decoded.exp * 1000)
      : new Date(Date.now() + SECURITY_CONSTANTS.ACCESS_TOKEN_TTL_SECONDS * 1000);

    await repo.insertRevokedAccessToken({
      tokenHash: sha256Hex(rawAccessToken),
      userId,
      expiresAt,
    });

    if (input.refreshToken) {
      const existing = await repo.findRefreshTokenByHash(sha256Hex(input.refreshToken));
      if (existing && existing.userId === userId && existing.revokedAt === null) {
        await repo.revokeRefreshToken(existing.id);
      }
    }
  }

  async verifyEmail(
    input: VerifyEmailInput
  ): Promise<{ user: PublicUserDto | { id: string; email: string; emailVerified: true } }> {
    if (this.authServiceClient) {
      const res = await this.authServiceClient.verifyEmail({ token: input.token });
      return {
        user: {
          id: res.userId,
          email: res.email,
          emailVerified: true,
        },
      };
    }
    if (!this.repo) {
      throw AppError.serviceUnavailable("Authentication service is not configured", "AUTH_SERVICE_UNAVAILABLE");
    }
    const repo = this.repo;
    const tokenHash = sha256Hex(input.token);
    const user = await repo.consumeEmailVerificationToken(tokenHash);
    if (!user) {
      throw AppError.badRequest("Invalid or expired verification token", "INVALID_VERIFICATION_TOKEN");
    }
    return { user: toPublicUserDto(user) };
  }

  /**
   * Account-enumeration-safe resend verification email.
   * Always returns a consistent generic result regardless of whether the email exists or is already verified.
   */
  async resendVerification(input: ResendVerificationInput): Promise<{ accepted: true }> {
    if (this.authChallengeDispatcher && !this.repo) {
      await this.authChallengeDispatcher.enqueueResendVerification({ email: input.email });
      return { accepted: true };
    }
    const repo = this.requireLegacyRepository("resend-verification");
    const user = await repo.findUserByEmailLower(input.email);
    if (!user || !user.isActive || user.deletedAt !== null || user.emailVerified || !user.tenantId) {
      return { accepted: true };
    }

    const rawToken = generateSecureToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + SECURITY_CONSTANTS.EMAIL_TOKEN_TTL_MINUTES * 60 * 1000);

    await repo.issueFreshPurposeToken({
      tenantId: user.tenantId,
      userId: user.id,
      purpose: TokenPurpose.EMAIL_VERIFY,
      tokenHash,
      expiresAt,
    });

    await this.emailAdapter.sendVerificationEmail({
      to: user.email,
      firstName: user.firstName,
      token: rawToken,
      expiresInMinutes: SECURITY_CONSTANTS.EMAIL_TOKEN_TTL_MINUTES,
    });

    return { accepted: true };
  }

  /**
   * Account-enumeration-safe forgot-password trigger.
   * Issues a single-use hashed PASSWORD_RESET token (30 min TTL) and dispatches via EmailDeliveryAdapter.
   */
  async forgotPassword(input: ForgotPasswordInput): Promise<{ accepted: true }> {
    if (this.authChallengeDispatcher && !this.repo) {
      await this.authChallengeDispatcher.enqueuePasswordReset({ email: input.email });
      return { accepted: true };
    }
    const repo = this.requireLegacyRepository("forgot-password");
    const user = await repo.findUserByEmailLower(input.email);
    if (!user || !user.isActive || user.deletedAt !== null) {
      return { accepted: true };
    }

    const tenantId = user.tenantId ?? (await repo.findPlatformCommonTenantId());
    if (!tenantId) {
      return { accepted: true };
    }

    const rawToken = generateSecureToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TOKEN_TTL_SECONDS * 1000);

    await repo.issueFreshPurposeToken({
      tenantId,
      userId: user.id,
      purpose: TokenPurpose.PASSWORD_RESET,
      tokenHash,
      expiresAt,
    });

    await this.emailAdapter.sendPasswordResetEmail({
      to: user.email,
      firstName: user.firstName,
      token: rawToken,
      expiresInMinutes: 1,
      expiresInSeconds: PASSWORD_RESET_TOKEN_TTL_SECONDS,
    });

    return { accepted: true };
  }

  /**
   * Atomically verifies and consumes the PASSWORD_RESET token, updates passwordHash,
   * increments tokenVersion (invalidating all existing JWTs), and revokes all refresh tokens.
   */
  async resetPassword(input: ResetPasswordInput): Promise<{ passwordReset: true }> {
    if (this.authServiceClient) {
      return this.authServiceClient.resetPassword({
        token: input.token,
        newPassword: input.newPassword,
      });
    }
    if (!this.repo) {
      throw AppError.serviceUnavailable("Authentication service is not configured", "AUTH_SERVICE_UNAVAILABLE");
    }
    const repo = this.repo;
    const tokenHash = sha256Hex(input.token);
    const newPasswordHash = await hashPassword(input.newPassword);

    const updated = await repo.consumePasswordResetTokenAndUpdatePassword(tokenHash, newPasswordHash);
    if (!updated) {
      throw AppError.badRequest("Invalid or expired password reset token", "INVALID_RESET_TOKEN");
    }

    return { passwordReset: true };
  }

  /**
   * PAR-AUTH-01: Authenticated password change via dedicated auth-service (`auth_internal.change_user_password`).
   * Never touches password_hash through newtoz_user_role.
   */
  async changePassword(userId: string, input: ChangePasswordInput): Promise<{ changed: true; tokenVersion: number }> {
    if (!this.authServiceClient) {
      throw AppError.serviceUnavailable("Authentication service is not configured", "AUTH_SERVICE_UNAVAILABLE");
    }
    if (input.newPassword === input.currentPassword) {
      throw AppError.badRequest("New password must be different from current password", "SAME_PASSWORD");
    }
    return this.authServiceClient.changePassword({
      userId,
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
    });
  }

  private async issueTokenPair(
    user: { id: string; role: Role; tenantId: string | null; tokenVersion: number },
    familyId: string,
    meta?: { userAgent?: string; ipAddress?: string }
  ): Promise<AuthTokenPair> {
    const repo = this.requireLegacyRepository("issue-token-pair");
    const accessToken = this.signAccessToken(user);
    const refreshToken = generateSecureToken(48);
    const refreshExpiresAt = new Date(Date.now() + SECURITY_CONSTANTS.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    await repo.createRefreshToken({
      userId: user.id,
      tokenHash: sha256Hex(refreshToken),
      familyId,
      expiresAt: refreshExpiresAt,
      userAgent: meta?.userAgent,
      ipAddress: meta?.ipAddress,
    });

    return {
      accessToken,
      refreshToken,
      expiresInSeconds: SECURITY_CONSTANTS.ACCESS_TOKEN_TTL_SECONDS,
    };
  }
}
