import { PrismaClient } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";

export interface AuthRoleIsolationStatus {
  roleName: string;
  hasPublicUsage: boolean;
  hasSecurityInternalUsage: boolean;
  hasAuthInternalUsage: boolean;
}

export interface CompleteUserRegistrationRow {
  user_id: string;
  tenant_id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
  email_verified: boolean;
  student_profile_id: string | null;
  parent_profile_id: string | null;
}

export interface CompleteSoloTutorOnboardingRow {
  tenant_id: string;
  tenant_slug: string;
  user_id: string;
  teacher_profile_id: string;
}

export interface AuthenticateAndIssueRefreshRow {
  authenticated: boolean;
  user_id: string | null;
  tenant_id: string | null;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  role: string | null;
  email_verified: boolean | null;
  token_version: number | null;
}

export type RotateRefreshOutcome =
  | "ROTATED"
  | "REUSE_DETECTED"
  | "EXPIRED"
  | "USER_INACTIVE_OR_UNVERIFIED"
  | "TENANT_SUSPENDED"
  | "INVALID";

export interface RotateRefreshTokenRow {
  outcome: RotateRefreshOutcome;
  user_id: string | null;
  tenant_id: string | null;
  role: string | null;
  token_version: number | null;
  family_id: string | null;
}

export interface ConsumeEmailVerificationRow {
  verified: boolean;
  user_id: string | null;
  email: string | null;
}

export interface ConsumePasswordResetRow {
  reset_ok: boolean;
  user_id: string | null;
}

/**
 * Strictly scoped repository for `auth-service` operating exclusively as `newtoz_auth_role`.
 * Calls ONLY the 7 approved `auth_internal.*` SECURITY DEFINER functions from migration 000004.
 * Zero direct queries against `public.*`, `security_internal.*`, or `auth_internal` tables.
 */
export class AuthInternalRepository {
  constructor(private readonly authPrisma: PrismaClient) {}

  async verifyAuthRoleConnection(): Promise<AuthRoleIsolationStatus> {
    const rows = await this.authPrisma.$queryRaw<
      Array<{
        role_name: string;
        pub_u: boolean;
        sec_u: boolean;
        auth_u: boolean;
      }>
    >`
      SELECT
        current_user::text AS role_name,
        pg_catalog.has_schema_privilege(current_user, 'public', 'USAGE') AS pub_u,
        pg_catalog.has_schema_privilege(current_user, 'security_internal', 'USAGE') AS sec_u,
        pg_catalog.has_schema_privilege(current_user, 'auth_internal', 'USAGE') AS auth_u
    `;
    const row = rows[0];
    if (!row) {
      throw AppError.serviceUnavailable("Unable to verify auth database connection", "AUTH_DB_CHECK_FAILED");
    }
    if (row.role_name !== "newtoz_auth_role" || row.pub_u || row.sec_u || !row.auth_u) {
      throw AppError.internal(
        `AUTH_ROLE_ISOLATION_VIOLATION: role=${row.role_name}, public=${row.pub_u}, security_internal=${row.sec_u}, auth_internal=${row.auth_u}`
      );
    }
    return {
      roleName: row.role_name,
      hasPublicUsage: row.pub_u,
      hasSecurityInternalUsage: row.sec_u,
      hasAuthInternalUsage: row.auth_u,
    };
  }

  /**
   * 000004 §5.1: auth_internal.complete_user_registration(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
   */
  async completeUserRegistration(params: {
    challengeHash: string;
    plainPassword: string;
    firstName: string;
    lastName: string;
    studentIdNo: string | null;
    referralCode: string | null;
  }): Promise<CompleteUserRegistrationRow> {
    const rows = await this.authPrisma.$queryRaw<CompleteUserRegistrationRow[]>`
      SELECT * FROM auth_internal.complete_user_registration(
        ${params.challengeHash}::text,
        ${params.plainPassword}::text,
        ${params.firstName}::text,
        ${params.lastName}::text,
        ${params.studentIdNo}::text,
        ${params.referralCode}::text
      )
    `;
    const row = rows[0];
    if (!row) {
      throw AppError.internal("complete_user_registration returned no rows");
    }
    return row;
  }

  /**
   * 000004 §5.2: auth_internal.complete_solo_tutor_onboarding(TEXT x 9, TEXT[], TEXT)
   */
  async completeSoloTutorOnboarding(params: {
    challengeHash: string;
    plainPassword: string;
    firstName: string;
    lastName: string;
    studioName: string;
    slug: string;
    specialization: string | null;
    district: string | null;
    bio: string | null;
    mediums: string[];
    contactPhone: string | null;
  }): Promise<CompleteSoloTutorOnboardingRow> {
    const rows = await this.authPrisma.$queryRaw<CompleteSoloTutorOnboardingRow[]>`
      SELECT * FROM auth_internal.complete_solo_tutor_onboarding(
        ${params.challengeHash}::text,
        ${params.plainPassword}::text,
        ${params.firstName}::text,
        ${params.lastName}::text,
        ${params.studioName}::text,
        ${params.slug}::text,
        ${params.specialization}::text,
        ${params.district}::text,
        ${params.bio}::text,
        ${params.mediums}::text[],
        ${params.contactPhone}::text
      )
    `;
    const row = rows[0];
    if (!row) {
      throw AppError.internal("complete_solo_tutor_onboarding returned no rows");
    }
    return row;
  }

  /**
   * 000004 §5.3: auth_internal.authenticate_and_issue_refresh(TEXT, TEXT, TEXT, UUID, TIMESTAMPTZ, TEXT, TEXT)
   */
  async authenticateAndIssueRefresh(params: {
    email: string;
    plainPassword: string;
    refreshTokenHash: string;
    familyId: string;
    expiresAt: Date;
    userAgent: string | null;
    ipAddress: string | null;
  }): Promise<AuthenticateAndIssueRefreshRow> {
    const rows = await this.authPrisma.$queryRaw<AuthenticateAndIssueRefreshRow[]>`
      SELECT * FROM auth_internal.authenticate_and_issue_refresh(
        ${params.email}::text,
        ${params.plainPassword}::text,
        ${params.refreshTokenHash}::text,
        ${params.familyId}::uuid,
        ${params.expiresAt}::timestamptz,
        ${params.userAgent}::text,
        ${params.ipAddress}::text
      )
    `;
    const row = rows[0];
    if (!row) {
      throw AppError.internal("authenticate_and_issue_refresh returned no rows");
    }
    return row;
  }

  /**
   * 000017: auth_internal.authenticate_google_and_issue_refresh(TEXT, TEXT, UUID, TIMESTAMPTZ, TEXT, TEXT)
   */
  async authenticateGoogleAndIssueRefresh(params: {
    email: string;
    refreshTokenHash: string;
    familyId: string;
    expiresAt: Date;
    userAgent: string | null;
    ipAddress: string | null;
  }): Promise<AuthenticateAndIssueRefreshRow> {
    const rows = await this.authPrisma.$queryRaw<AuthenticateAndIssueRefreshRow[]>`
      SELECT * FROM auth_internal.authenticate_google_and_issue_refresh(
        ${params.email}::text,
        ${params.refreshTokenHash}::text,
        ${params.familyId}::uuid,
        ${params.expiresAt}::timestamptz,
        ${params.userAgent}::text,
        ${params.ipAddress}::text
      )
    `;
    const row = rows[0];
    if (!row) {
      throw AppError.internal("authenticate_google_and_issue_refresh returned no rows");
    }
    return row;
  }

  /**
   * 000004 §5.4: auth_internal.rotate_refresh_token(TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT)
   */
  async rotateRefreshToken(params: {
    presentedTokenHash: string;
    newTokenHash: string;
    newExpiresAt: Date;
    userAgent: string | null;
    ipAddress: string | null;
  }): Promise<RotateRefreshTokenRow> {
    const rows = await this.authPrisma.$queryRaw<RotateRefreshTokenRow[]>`
      SELECT * FROM auth_internal.rotate_refresh_token(
        ${params.presentedTokenHash}::text,
        ${params.newTokenHash}::text,
        ${params.newExpiresAt}::timestamptz,
        ${params.userAgent}::text,
        ${params.ipAddress}::text
      )
    `;
    const row = rows[0];
    if (!row) {
      throw AppError.internal("rotate_refresh_token returned no rows");
    }
    return row;
  }

  /**
   * 000004 §5.5: auth_internal.logout_session(TEXT, TIMESTAMPTZ, TEXT)
   */
  async logoutSession(params: {
    accessTokenHash: string;
    accessExpiresAt: Date;
    refreshTokenHash: string | null;
  }): Promise<boolean> {
    const rows = await this.authPrisma.$queryRaw<Array<{ logout_session: boolean }>>`
      SELECT auth_internal.logout_session(
        ${params.accessTokenHash}::text,
        ${params.accessExpiresAt}::timestamptz,
        ${params.refreshTokenHash}::text
      ) AS logout_session
    `;
    return Boolean(rows[0]?.logout_session);
  }

  /**
   * 000004 §5.6: auth_internal.consume_email_verification_token(TEXT)
   */
  async consumeEmailVerificationToken(tokenHash: string): Promise<ConsumeEmailVerificationRow> {
    const rows = await this.authPrisma.$queryRaw<ConsumeEmailVerificationRow[]>`
      SELECT * FROM auth_internal.consume_email_verification_token(${tokenHash}::text)
    `;
    const row = rows[0];
    if (!row) {
      throw AppError.internal("consume_email_verification_token returned no rows");
    }
    return row;
  }

  /**
   * 000004 §5.7: auth_internal.consume_password_reset_token(TEXT, TEXT)
   */
  async consumePasswordResetToken(tokenHash: string, newPlainPassword: string): Promise<ConsumePasswordResetRow> {
    const rows = await this.authPrisma.$queryRaw<ConsumePasswordResetRow[]>`
      SELECT * FROM auth_internal.consume_password_reset_token(
        ${tokenHash}::text,
        ${newPlainPassword}::text
      )
    `;
    const row = rows[0];
    if (!row) {
      throw AppError.internal("consume_password_reset_token returned no rows");
    }
    return row;
  }

  /**
   * 000013 §5.4: auth_internal.change_user_password(UUID, TEXT, TEXT)
   */
  async changeUserPassword(params: {
    userId: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<{ changed: boolean; token_version: number | null }> {
    const rows = await this.authPrisma.$queryRaw<Array<{ changed: boolean; token_version: number | null }>>`
      SELECT * FROM auth_internal.change_user_password(
        ${params.userId}::uuid,
        ${params.currentPassword}::text,
        ${params.newPassword}::text
      )
    `;
    const row = rows[0];
    if (!row) {
      throw AppError.internal("change_user_password returned no rows");
    }
    return row;
  }
}
