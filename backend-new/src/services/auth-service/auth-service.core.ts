import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { Role } from "../../../generated/prisma-client";
import { SECURITY_CONSTANTS } from "../../common/constants/security";
import { AppError } from "../../common/errors/app-error";
import { AuthTokenPair, PublicUserDto } from "../../modules/auth/auth.types";
import { generateSecureToken, sha256Hex } from "../../utils/crypto";
import { AuthInternalRepository } from "./auth-internal.repository";
import { verifyGoogleIdToken } from "./google-id-token";
import {
  InternalChangePasswordInput,
  InternalCompleteRegistrationInput,
  InternalCompleteSoloTutorInput,
  InternalGoogleLoginInput,
  InternalLoginInput,
  InternalLogoutInput,
  InternalRefreshInput,
  InternalResetPasswordInput,
  InternalVerifyEmailInput,
} from "./auth-service.schemas";

export interface DedicatedAuthServiceOptions {
  repository: AuthInternalRepository;
  jwtSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
}

const VALID_ROLES = new Set<string>(Object.values(Role));
const MAX_REVOKED_ACCESS_TTL_MS = 23 * 60 * 60 * 1000; // safely within 000004's 24h RLS check

export class DedicatedAuthService {
  private readonly repo: AuthInternalRepository;
  private readonly jwtSecret: string;
  private readonly jwtIssuer: string;
  private readonly jwtAudience: string;

  constructor(options: DedicatedAuthServiceOptions) {
    this.repo = options.repository;
    this.jwtSecret = options.jwtSecret;
    this.jwtIssuer = options.jwtIssuer;
    this.jwtAudience = options.jwtAudience;
  }

  signAccessToken(user: {
    id: string;
    role: Role;
    tenantId: string | null;
    tokenVersion: number;
  }): string {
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
        jwtid: crypto.randomUUID(),
      }
    );
  }

  /**
   * Completes challenge-first STUDENT/PARENT registration via `auth_internal.complete_user_registration(...)` (000004 §5.1).
   * Atomically consumes the challenge, creates the User (email_verified=TRUE), and provisions StudentProfile or ParentProfile.
   */
  async completeUserRegistration(input: InternalCompleteRegistrationInput): Promise<{
    user: PublicUserDto;
    studentProfileId: string | null;
    parentProfileId: string | null;
  }> {
    const challengeHash = sha256Hex(input.challengeToken);
    const suffix = crypto.randomBytes(4).toString("hex").toUpperCase();
    const studentIdNo = `STU-${suffix}`;
    const referralCode = `REF-${suffix}`;

    let row;
    try {
      row = await this.repo.completeUserRegistration({
        challengeHash,
        plainPassword: input.password,
        firstName: input.firstName,
        lastName: input.lastName,
        studentIdNo,
        referralCode,
      });
    } catch (err) {
      const msg = String(err);
      if (msg.includes("INVALID_OR_EXPIRED_CHALLENGE") || msg.includes("INVALID_REGISTRATION_INPUT")) {
        throw AppError.badRequest("Invalid or expired registration challenge", "INVALID_OR_EXPIRED_CHALLENGE");
      }
      if (msg.includes("EMAIL_CONFLICT") || msg.includes("23505")) {
        throw AppError.conflict("Unable to complete registration with the provided email", "EMAIL_CONFLICT");
      }
      if (msg.includes("PLATFORM_TENANT_NOT_INITIALIZED")) {
        throw AppError.serviceUnavailable("Platform tenant is not initialized", "TENANT_NOT_INITIALIZED");
      }
      throw err;
    }

    if (!VALID_ROLES.has(row.role)) {
      throw AppError.internal("Unexpected role returned by complete_user_registration");
    }

    return {
      user: {
        id: row.user_id,
        tenantId: row.tenant_id,
        email: row.email,
        firstName: row.first_name,
        lastName: row.last_name,
        role: row.role as Role,
        isActive: true,
        emailVerified: row.email_verified,
      },
      studentProfileId: row.student_profile_id,
      parentProfileId: row.parent_profile_id,
    };
  }

  /**
   * Completes challenge-first Solo Tutor onboarding via `auth_internal.complete_solo_tutor_onboarding(...)` (000004 §5.2).
   * Atomically consumes the SOLO_TUTOR challenge and creates Tenant, TenantFeatureConfig, User (email_verified=TRUE), and TeacherProfile.
   */
  async completeSoloTutorOnboarding(input: InternalCompleteSoloTutorInput): Promise<{
    tenantId: string;
    tenantSlug: string;
    userId: string;
    teacherProfileId: string;
  }> {
    const challengeHash = sha256Hex(input.challengeToken);

    let row;
    try {
      row = await this.repo.completeSoloTutorOnboarding({
        challengeHash,
        plainPassword: input.password,
        firstName: input.firstName,
        lastName: input.lastName,
        studioName: input.studioName,
        slug: input.slug,
        specialization: input.specialization ?? null,
        district: input.district ?? null,
        bio: input.bio ?? null,
        mediums: input.mediums,
        contactPhone: input.contactPhone ?? null,
      });
    } catch (err) {
      const msg = String(err);
      if (msg.includes("INVALID_OR_EXPIRED_CHALLENGE") || msg.includes("INVALID_ONBOARD_INPUT")) {
        throw AppError.badRequest("Invalid or expired onboarding challenge", "INVALID_OR_EXPIRED_CHALLENGE");
      }
      if (msg.includes("EMAIL_CONFLICT")) {
        throw AppError.conflict("Unable to complete onboarding with the provided email", "EMAIL_CONFLICT");
      }
      if (msg.includes("Tenant_slug_key") || msg.includes("TeacherProfile_public_slug_key") || msg.includes("23505")) {
        throw AppError.conflict("Studio slug is already taken", "SLUG_CONFLICT");
      }
      throw err;
    }

    return {
      tenantId: row.tenant_id,
      tenantSlug: row.tenant_slug,
      userId: row.user_id,
      teacherProfileId: row.teacher_profile_id,
    };
  }

  /**
   * Authenticates an active, email-verified user and atomically issues a refresh token
   * via `auth_internal.authenticate_and_issue_refresh(...)` (000004 §5.3).
   */
  async login(input: InternalLoginInput): Promise<{ user: PublicUserDto; tokens: AuthTokenPair }> {
    const newRefreshToken = generateSecureToken(48);
    const refreshTokenHash = sha256Hex(newRefreshToken);
    const familyId = crypto.randomUUID();
    const expiresAt = new Date(
      Date.now() + SECURITY_CONSTANTS.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
    );

    const row = await this.repo.authenticateAndIssueRefresh({
      email: input.email,
      plainPassword: input.password,
      refreshTokenHash,
      familyId,
      expiresAt,
      userAgent: input.userAgent ?? null,
      ipAddress: input.ipAddress ?? null,
    });

    if (
      !row.authenticated ||
      !row.user_id ||
      !row.email ||
      !row.first_name ||
      !row.last_name ||
      !row.role ||
      !VALID_ROLES.has(row.role) ||
      row.email_verified !== true ||
      row.token_version === null
    ) {
      throw AppError.unauthorized("Invalid email or password", "INVALID_CREDENTIALS");
    }

    const accessToken = this.signAccessToken({
      id: row.user_id,
      role: row.role as Role,
      tenantId: row.tenant_id,
      tokenVersion: row.token_version,
    });

    return {
      user: {
        id: row.user_id,
        tenantId: row.tenant_id,
        email: row.email,
        firstName: row.first_name,
        lastName: row.last_name,
        role: row.role as Role,
        isActive: true,
        emailVerified: true,
      },
      tokens: {
        accessToken,
        refreshToken: newRefreshToken,
        expiresInSeconds: SECURITY_CONSTANTS.ACCESS_TOKEN_TTL_SECONDS,
      },
    };
  }

  /**
   * Cryptographically verifies a Google ID token against Google's RS256 JWKS, then
   * authenticates the matching active account and issues a JWT + refresh token via
   * `auth_internal.authenticate_google_and_issue_refresh(...)` (000017).
   */
  async loginWithGoogle(input: InternalGoogleLoginInput): Promise<{ user: PublicUserDto; tokens: AuthTokenPair }> {
    const googleIdentity = await verifyGoogleIdToken(input.credential);

    const newRefreshToken = generateSecureToken(48);
    const refreshTokenHash = sha256Hex(newRefreshToken);
    const familyId = crypto.randomUUID();
    const expiresAt = new Date(
      Date.now() + SECURITY_CONSTANTS.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
    );

    const row = await this.repo.authenticateGoogleAndIssueRefresh({
      email: googleIdentity.email,
      refreshTokenHash,
      familyId,
      expiresAt,
      userAgent: input.userAgent ?? null,
      ipAddress: input.ipAddress ?? null,
    });

    if (
      !row.authenticated ||
      !row.user_id ||
      !row.email ||
      !row.first_name ||
      !row.last_name ||
      !row.role ||
      !VALID_ROLES.has(row.role) ||
      row.token_version === null
    ) {
      throw AppError.notFound(
        "No active Newtoz LMS account is registered with this Google email. Please sign up first.",
        "ACCOUNT_NOT_FOUND"
      );
    }

    const accessToken = this.signAccessToken({
      id: row.user_id,
      role: row.role as Role,
      tenantId: row.tenant_id,
      tokenVersion: row.token_version,
    });

    return {
      user: {
        id: row.user_id,
        tenantId: row.tenant_id,
        email: row.email,
        firstName: row.first_name,
        lastName: row.last_name,
        role: row.role as Role,
        isActive: true,
        emailVerified: true,
      },
      tokens: {
        accessToken,
        refreshToken: newRefreshToken,
        expiresInSeconds: SECURITY_CONSTANTS.ACCESS_TOKEN_TTL_SECONDS,
      },
    };
  }

  /**
   * Atomically rotates a refresh token via PostgreSQL `auth_internal.rotate_refresh_token(...)`
   * (row-level `FOR UPDATE` lock + family revocation + `token_version` bump on replay).
   * Never issues tokens for any outcome other than `ROTATED`.
   */
  async rotateRefreshToken(input: InternalRefreshInput): Promise<{ tokens: AuthTokenPair }> {
    const presentedTokenHash = sha256Hex(input.refreshToken);
    const newRefreshToken = generateSecureToken(48);
    const newTokenHash = sha256Hex(newRefreshToken);
    const newExpiresAt = new Date(
      Date.now() + SECURITY_CONSTANTS.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
    );

    const row = await this.repo.rotateRefreshToken({
      presentedTokenHash,
      newTokenHash,
      newExpiresAt,
      userAgent: input.userAgent ?? null,
      ipAddress: input.ipAddress ?? null,
    });

    switch (row.outcome) {
      case "ROTATED": {
        if (!row.user_id || !row.role || !VALID_ROLES.has(row.role) || row.token_version === null) {
          throw AppError.internal("Unexpected incomplete payload from rotate_refresh_token");
        }
        const accessToken = this.signAccessToken({
          id: row.user_id,
          role: row.role as Role,
          tenantId: row.tenant_id,
          tokenVersion: row.token_version,
        });
        return {
          tokens: {
            accessToken,
            refreshToken: newRefreshToken,
            expiresInSeconds: SECURITY_CONSTANTS.ACCESS_TOKEN_TTL_SECONDS,
          },
        };
      }
      case "REUSE_DETECTED":
        throw AppError.unauthorized("Refresh token reuse detected; session revoked", "REFRESH_TOKEN_REPLAY");
      case "EXPIRED":
        throw AppError.unauthorized("Refresh token expired", "REFRESH_TOKEN_EXPIRED");
      case "USER_INACTIVE_OR_UNVERIFIED":
        throw AppError.unauthorized(
          "Account is inactive or email is not verified",
          "ACCOUNT_INACTIVE_OR_UNVERIFIED"
        );
      case "TENANT_SUSPENDED":
        throw AppError.unauthorized(
          "Organization account is suspended or inactive",
          "TENANT_SUSPENDED"
        );
      case "INVALID":
      default:
        throw AppError.unauthorized("Invalid refresh token", "INVALID_REFRESH_TOKEN");
    }
  }

  /**
   * Revokes access token and optional refresh token via `auth_internal.logout_session(...)` (000004 §5.5).
   * Safe for invalid, expired, or already-revoked sessions.
   */
  async logout(input: InternalLogoutInput): Promise<{ loggedOut: true }> {
    const nowMs = Date.now();
    const decoded = jwt.decode(input.accessToken) as { exp?: number } | null;
    const rawExpMs =
      decoded && typeof decoded.exp === "number"
        ? decoded.exp * 1000
        : nowMs + SECURITY_CONSTANTS.ACCESS_TOKEN_TTL_SECONDS * 1000;
    const clampedExpMs = Math.min(rawExpMs, nowMs + MAX_REVOKED_ACCESS_TTL_MS);

    await this.repo.logoutSession({
      accessTokenHash: sha256Hex(input.accessToken),
      accessExpiresAt: new Date(clampedExpMs),
      refreshTokenHash: input.refreshToken ? sha256Hex(input.refreshToken) : null,
    });

    return { loggedOut: true };
  }

  /**
   * Atomically consumes a single-use EMAIL_VERIFY token via `auth_internal.consume_email_verification_token(...)` (000004 §5.6).
   */
  async verifyEmail(input: InternalVerifyEmailInput): Promise<{ verified: true; userId: string; email: string }> {
    const row = await this.repo.consumeEmailVerificationToken(sha256Hex(input.token));
    if (!row.verified || !row.user_id || !row.email) {
      throw AppError.badRequest("Invalid or expired verification token", "INVALID_VERIFICATION_TOKEN");
    }
    return {
      verified: true,
      userId: row.user_id,
      email: row.email,
    };
  }

  /**
   * Atomically consumes a single-use PASSWORD_RESET token, updates password hash, increments token_version,
   * and revokes all active refresh tokens via `auth_internal.consume_password_reset_token(...)` (000004 §5.7).
   */
  async resetPassword(input: InternalResetPasswordInput): Promise<{ passwordReset: true }> {
    let row;
    try {
      row = await this.repo.consumePasswordResetToken(sha256Hex(input.token), input.newPassword);
    } catch (err) {
      // Map 000004 P0002 (USER_INACTIVE_OR_DELETED) to generic safe 400 without leaking DB error details
      if (String(err).includes("USER_INACTIVE_OR_DELETED") || String(err).includes("P0002")) {
        throw AppError.badRequest("Invalid or expired password reset token", "INVALID_RESET_TOKEN");
      }
      throw err;
    }
    if (!row.reset_ok) {
      throw AppError.badRequest("Invalid or expired password reset token", "INVALID_RESET_TOKEN");
    }
    return { passwordReset: true };
  }

  /**
   * Verifies current password via isolated login_owner helper, updates password hash,
   * clears must_change_password, increments token_version, and revokes all active refresh tokens
   * via `auth_internal.change_user_password(...)` (000013 §5.4).
   */
  async changePassword(input: InternalChangePasswordInput): Promise<{ changed: true; tokenVersion: number }> {
    if (input.newPassword === input.currentPassword) {
      throw AppError.badRequest("New password must be different from current password", "SAME_PASSWORD");
    }
    const row = await this.repo.changeUserPassword({
      userId: input.userId,
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
    });
    if (!row.changed || row.token_version === null) {
      throw AppError.unauthorized("Current password is incorrect or account is not eligible", "INVALID_CURRENT_PASSWORD");
    }
    return {
      changed: true,
      tokenVersion: row.token_version,
    };
  }
}
