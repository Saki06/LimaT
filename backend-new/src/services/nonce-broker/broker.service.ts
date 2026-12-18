import crypto from "node:crypto";
import jwt, { JwtPayload } from "jsonwebtoken";
import { PrismaClient } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { hmacSha256Hex, sha256Hex } from "../../utils/crypto";

export interface BindNonceInput {
  token: string;
  targetTxid: string;
}

export interface BindNonceOutput {
  nonce: string;
  hmac: string;
  keyId: string;
  expiresInSeconds: number;
}

export interface NonceBrokerServiceOptions {
  brokerPrisma: PrismaClient;
  jwtSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
  hmacKeyId: string;
  hmacSecret: string;
}

interface VerifiedAccessJwt extends JwtPayload {
  sub: string;
  tokenVersion: number;
}

export class NonceBrokerService {
  private readonly brokerPrisma: PrismaClient;
  private readonly jwtSecret: string;
  private readonly jwtIssuer: string;
  private readonly jwtAudience: string;
  private readonly hmacKeyId: string;
  private readonly hmacSecret: string;
  private extendedStatusGrantsAvailable: boolean | null = null;

  constructor(options: NonceBrokerServiceOptions) {
    this.brokerPrisma = options.brokerPrisma;
    this.jwtSecret = options.jwtSecret;
    this.jwtIssuer = options.jwtIssuer;
    this.jwtAudience = options.jwtAudience;
    this.hmacKeyId = options.hmacKeyId;
    this.hmacSecret = options.hmacSecret;
  }

  private async hasExtendedStatusGrants(): Promise<boolean> {
    if (this.extendedStatusGrantsAvailable !== null) {
      return this.extendedStatusGrantsAvailable;
    }
    try {
      const rows = await this.brokerPrisma.$queryRaw<Array<{ ok: boolean }>>`
        SELECT (
          pg_catalog.has_column_privilege(current_user, 'public."User"', 'email_verified', 'SELECT')
          AND pg_catalog.has_column_privilege(current_user, 'public."User"', 'must_change_password', 'SELECT')
          AND pg_catalog.has_column_privilege(current_user, 'public."User"', 'tenant_id', 'SELECT')
          AND pg_catalog.has_column_privilege(current_user, 'public."Tenant"', 'status', 'SELECT')
        ) AS ok
      `;
      this.extendedStatusGrantsAvailable = Boolean(rows[0]?.ok);
    } catch {
      this.extendedStatusGrantsAvailable = false;
    }
    return this.extendedStatusGrantsAvailable;
  }

  /**
   * Independently verifies JWT (signature, iss, aud, exp, nbf, RevokedToken, User.isActive, deletedAt, tokenVersion),
   * derives user_id exclusively from verified JWT `sub`, computes `key_id:user_id:nonce:ts:target_txid` HMAC,
   * and commits `security_internal.bind_nonce_to_tx(...)` via `newtoz_broker_role` in autocommit mode.
   */
  async bindNonceForTransaction(input: BindNonceInput): Promise<BindNonceOutput> {
    if (!input.token || typeof input.token !== "string") {
      throw AppError.unauthorized("Missing JWT token", "BROKER_MISSING_TOKEN");
    }
    if (!input.targetTxid || !/^\d+$/.test(input.targetTxid)) {
      throw AppError.badRequest("Invalid target transaction ID", "BROKER_INVALID_TXID");
    }

    // 1. Independent JWT cryptographic & claim verification
    let payload: VerifiedAccessJwt;
    try {
      const decoded = jwt.verify(input.token, this.jwtSecret, {
        issuer: this.jwtIssuer,
        audience: this.jwtAudience,
        algorithms: ["HS256"],
        complete: false,
      });
      if (typeof decoded !== "object" || decoded === null || typeof decoded.sub !== "string") {
        throw new Error("Invalid JWT payload");
      }
      if (typeof decoded.tokenVersion !== "number" || !Number.isInteger(decoded.tokenVersion)) {
        throw new Error("Missing tokenVersion claim");
      }
      payload = decoded as VerifiedAccessJwt;
    } catch {
      throw AppError.unauthorized("Invalid or expired authentication token", "BROKER_INVALID_JWT");
    }

    const userId = payload.sub;
    const tokenHash = sha256Hex(input.token);

    // 2. Check RevokedToken blacklist using newtoz_broker_role (read-only)
    const revokedRows = await this.brokerPrisma.$queryRaw<Array<{ revoked: number }>>`
      SELECT 1 AS revoked
        FROM public."RevokedToken"
       WHERE token_hash = ${tokenHash}
         AND expires_at > NOW()
       LIMIT 1
    `;
    if (revokedRows.length > 0) {
      throw AppError.unauthorized("Authentication token has been revoked", "BROKER_TOKEN_REVOKED");
    }

    // 3. Check User active, non-deleted, email_verified, must_change_password, live tokenVersion, and active Tenant
    const extendedGrants = await this.hasExtendedStatusGrants();
    if (extendedGrants) {
      const userRows = await this.brokerPrisma.$queryRaw<
        Array<{
          id: string;
          is_active: boolean;
          deleted_at: Date | null;
          token_version: number;
          email_verified: boolean;
          must_change_password: boolean;
          tenant_id: string | null;
          tenant_status: string | null;
          tenant_deleted_at: Date | null;
        }>
      >`
        SELECT u.id::text,
               u.is_active,
               u.deleted_at,
               u.token_version,
               u.email_verified,
               u.must_change_password,
               u.tenant_id::text,
               t.status::text AS tenant_status,
               t.deleted_at AS tenant_deleted_at
          FROM public."User" u
          LEFT JOIN public."Tenant" t ON t.id = u.tenant_id
         WHERE u.id = ${userId}::uuid
         LIMIT 1
      `;
      const user = userRows[0];
      if (!user || !user.is_active || user.deleted_at !== null || user.token_version !== payload.tokenVersion) {
        throw AppError.unauthorized("User session is no longer valid", "BROKER_SESSION_INVALID");
      }
      if (!user.email_verified) {
        throw AppError.forbidden("Email address must be verified", "BROKER_EMAIL_NOT_VERIFIED");
      }
      if (user.must_change_password) {
        throw AppError.forbidden("Password change required before accessing resources", "BROKER_PASSWORD_CHANGE_REQUIRED");
      }
      if (user.tenant_id !== null && (user.tenant_status !== "ACTIVE" || user.tenant_deleted_at !== null)) {
        throw AppError.forbidden("Organization account is suspended or inactive", "BROKER_TENANT_SUSPENDED");
      }
    } else {
      const userRows = await this.brokerPrisma.$queryRaw<
        Array<{ id: string; is_active: boolean; deleted_at: Date | null; token_version: number }>
      >`
        SELECT id::text, is_active, deleted_at, token_version
          FROM public."User"
         WHERE id = ${userId}::uuid
         LIMIT 1
      `;
      const user = userRows[0];
      if (!user || !user.is_active || user.deleted_at !== null || user.token_version !== payload.tokenVersion) {
        throw AppError.unauthorized("User session is no longer valid", "BROKER_SESSION_INVALID");
      }
    }

    // 4. Generate CSPRNG nonce & exact transaction-bound HMAC payload: key_id:user_id:nonce:ts:target_txid
    const nonce = crypto.randomUUID();
    const ts = Math.floor(Date.now() / 1000);
    const hmacPayload = `${this.hmacKeyId}:${userId}:${nonce}:${ts}:${input.targetTxid}`;
    const hmac = hmacSha256Hex(this.hmacSecret, hmacPayload);

    // 5. Persist WAL-logged nonce binding in autocommit mode on newtoz_broker_role (outside caller's business tx)
    try {
      await this.brokerPrisma.$executeRaw`
        SELECT security_internal.bind_nonce_to_tx(
          ${this.hmacKeyId}::text,
          ${userId}::uuid,
          ${nonce}::uuid,
          ${ts}::bigint,
          ${input.targetTxid}::xid8,
          ${hmac}::text
        )
      `;
    } catch {
      throw AppError.serviceUnavailable("Failed to bind transaction nonce", "BROKER_BIND_FAILED");
    }

    return {
      nonce,
      hmac,
      keyId: this.hmacKeyId,
      expiresInSeconds: 60,
    };
  }
}
