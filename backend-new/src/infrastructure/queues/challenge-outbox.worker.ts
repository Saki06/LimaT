import crypto from "node:crypto";
import { PrismaClient, TokenPurpose } from "../../../generated/prisma-client";
import { SECURITY_CONSTANTS } from "../../common/constants/security";
import { generateSecureToken, sha256Hex } from "../../utils/crypto";
import { EmailDeliveryAdapter } from "../../utils/email.adapter";
import { createLogger } from "../../utils/logger";
import { OutboxTokenCipher } from "../crypto/outbox-crypto";
import { AuthChallengeJobPayload } from "./queue.types";

const outboxLogger = createLogger("newtoz-challenge-outbox");

const REGISTRATION_CHALLENGE_TTL_SECONDS = 50;
const PASSWORD_RESET_TTL_SECONDS = 50;
const LEASE_TTL_SECONDS = 120;

/**
 * Generates a cryptographically secure 6-digit numeric OTP for email verification
 * (e.g. "482910"), paired with a strict 50-second expiry window.
 */
function generateNumericChallengeCode(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export interface ChallengeOutboxProcessResult {
  handled: boolean;
  delivered: boolean;
  outboxId?: string;
  messageId?: string;
}

/**
 * Isolated `newtoz_worker_role` processor for:
 *  - Encrypted registration / Solo Tutor onboarding challenges (`auth_internal.pending_registration_challenges`
 *    + `auth_internal.challenge_delivery_outbox` with AES-256-GCM ciphertext and `clock_timestamp()` leases)
 *  - Token-free `PASSWORD_RESET` and `RESEND_VERIFY` issuance & direct SMTP delivery
 *  - Periodic cleanup via `auth_internal.purge_expired_challenge_outbox()`
 *
 * Raw tokens are generated ONLY inside this worker, encrypted before DB persistence,
 * decrypted only in memory during SMTP send, wiped (`encrypted_token_ciphertext = NULL`) on SENT,
 * and NEVER logged or stored in Redis.
 */
export class ChallengeOutboxProcessor {
  private readonly leaseOwner: string;

  constructor(
    private readonly workerPrisma: PrismaClient,
    private readonly cipher: OutboxTokenCipher,
    private readonly emailAdapter: EmailDeliveryAdapter,
    leaseOwner?: string
  ) {
    this.leaseOwner = leaseOwner ?? `worker-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
  }

  async processJob(payload: AuthChallengeJobPayload): Promise<ChallengeOutboxProcessResult> {
    switch (payload.kind) {
      case "REGISTER_CHALLENGE":
        return this.processRegistrationChallenge(payload);
      case "PASSWORD_RESET":
        return this.processPasswordReset(payload.email);
      case "RESEND_VERIFY":
        return this.processResendVerification(payload.email);
    }
  }

  private async processRegistrationChallenge(payload: {
    deliveryJobId: string;
    email: string;
    intent: "STUDENT" | "PARENT" | "SOLO_TUTOR";
  }): Promise<ChallengeOutboxProcessResult> {
    const emailLower = payload.email.trim().toLowerCase();

    // Anti-enumeration: if an active/existing user already owns this email, do not create a challenge
    const existingUsers = await this.workerPrisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM public."User" WHERE pg_catalog.lower(email) = ${emailLower} LIMIT 1
    `;
    if (existingUsers.length > 0) {
      return { handled: true, delivered: false };
    }

    // Check if this exact deliveryJobId already created an outbox row (idempotent retry protection)
    const existingOutbox = await this.workerPrisma.$queryRaw<
      Array<{
        id: string;
        state: string;
      }>
    >`
      SELECT id, state FROM auth_internal.challenge_delivery_outbox
      WHERE delivery_job_id = ${payload.deliveryJobId}
      LIMIT 1
    `;

    let outboxId: string;
    if (existingOutbox.length > 0) {
      if (existingOutbox[0].state === "SENT") {
        return { handled: true, delivered: true, outboxId: existingOutbox[0].id };
      }
      outboxId = existingOutbox[0].id;
    } else {
      // Generate 6-digit numeric OTP strictly inside worker, encrypt with AES-256-GCM, persist hash + ciphertext atomically
      const rawToken = generateNumericChallengeCode();
      const tokenHash = sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + REGISTRATION_CHALLENGE_TTL_SECONDS * 1000);
      const encryptedCiphertext = this.cipher.encrypt(rawToken, {
        deliveryJobId: payload.deliveryJobId,
        emailLower,
        intent: payload.intent,
        keyVersion: this.cipher.keyVersion,
      });

      const created = await this.workerPrisma.$transaction(async (tx) => {
        // Retire any previous unconsumed challenge for this email so uq_pending_reg_one_active_per_email holds
        await tx.$executeRaw`
          UPDATE auth_internal.pending_registration_challenges
          SET consumed_at = pg_catalog.now()
          WHERE email_lower = ${emailLower} AND consumed_at IS NULL
        `;

        const chRows = await tx.$queryRaw<Array<{ id: string }>>`
          INSERT INTO auth_internal.pending_registration_challenges
            (id, email_lower, intent, token_hash, expires_at, created_at)
          VALUES
            (pg_catalog.gen_random_uuid(), ${emailLower}, ${payload.intent}, ${tokenHash}, ${expiresAt}::timestamptz, pg_catalog.now())
          RETURNING id
        `;
        const challengeId = chRows[0].id;

        const obRows = await tx.$queryRaw<Array<{ id: string }>>`
          INSERT INTO auth_internal.challenge_delivery_outbox
            (id, delivery_job_id, challenge_id, email_lower, intent, encrypted_token_ciphertext, key_version, state, attempt_count, lease_generation, expires_at, created_at, updated_at)
          VALUES
            (
              pg_catalog.gen_random_uuid(),
              ${payload.deliveryJobId},
              ${challengeId}::uuid,
              ${emailLower},
              ${payload.intent},
              ${encryptedCiphertext},
              ${this.cipher.keyVersion},
              'PENDING',
              0,
              0,
              ${expiresAt}::timestamptz,
              pg_catalog.clock_timestamp(),
              pg_catalog.clock_timestamp()
            )
          RETURNING id
        `;
        return obRows[0].id;
      });
      outboxId = created;
    }

    // Claim lease atomically using wall-clock clock_timestamp() (C4-A)
    const leaseToken = crypto.randomUUID();
    const claimed = await this.workerPrisma.$queryRaw<
      Array<{
        id: string;
        delivery_job_id: string;
        email_lower: string;
        intent: "STUDENT" | "PARENT" | "SOLO_TUTOR";
        encrypted_token_ciphertext: Buffer | null;
        key_version: string;
        lease_generation: bigint;
      }>
    >`
      UPDATE auth_internal.challenge_delivery_outbox
      SET
        state = 'SENDING',
        lease_owner = ${this.leaseOwner},
        lease_token = ${leaseToken}::uuid,
        lease_generation = lease_generation + 1,
        lease_expires_at = pg_catalog.clock_timestamp() + (${LEASE_TTL_SECONDS} || ' seconds')::interval,
        attempt_count = attempt_count + 1,
        updated_at = pg_catalog.clock_timestamp()
      WHERE id = ${outboxId}::uuid
        AND expires_at > pg_catalog.clock_timestamp()
        AND (
          state IN ('PENDING', 'FAILED')
          OR (state = 'SENDING' AND lease_expires_at <= pg_catalog.clock_timestamp())
        )
      RETURNING id, delivery_job_id, email_lower, intent, encrypted_token_ciphertext, key_version, lease_generation
    `;

    const row = claimed[0];
    if (!row || !row.encrypted_token_ciphertext) {
      return { handled: true, delivered: false, outboxId };
    }

    let decryptedToken: string;
    try {
      decryptedToken = this.cipher.decrypt(Buffer.from(row.encrypted_token_ciphertext), {
        deliveryJobId: row.delivery_job_id,
        emailLower: row.email_lower,
        intent: row.intent,
        keyVersion: row.key_version,
      });
    } catch (err) {
      await this.markFailed(row.id, leaseToken, row.lease_generation, "DECRYPT_FAILED");
      throw err;
    }

    try {
      const delivery = await this.emailAdapter.sendVerificationEmail({
        to: row.email_lower,
        firstName: row.intent === "SOLO_TUTOR" ? "Tutor" : "Learner",
        token: decryptedToken,
        expiresInMinutes: 1,
        expiresInSeconds: REGISTRATION_CHALLENGE_TTL_SECONDS,
      });

      if (!delivery.delivered) {
        const reason = delivery.reason ?? "DELIVERY_NOT_CONFIRMED";
        await this.markFailed(row.id, leaseToken, row.lease_generation, reason);
        // B1-M09: Throw so BullMQ executes exponential-backoff retry instead of silently dropping
        throw new Error(`SMTP_RETRYABLE_FAILURE: ${reason}`);
      }

      // Lease-guarded SENT transition + wipe ciphertext at rest
      await this.workerPrisma.$executeRaw`
        UPDATE auth_internal.challenge_delivery_outbox
        SET
          state = 'SENT',
          encrypted_token_ciphertext = NULL,
          sent_at = pg_catalog.clock_timestamp(),
          smtp_message_id = ${delivery.messageId ?? null},
          last_error = NULL,
          updated_at = pg_catalog.clock_timestamp()
        WHERE id = ${row.id}::uuid
          AND state = 'SENDING'
          AND lease_owner = ${this.leaseOwner}
          AND lease_token = ${leaseToken}::uuid
          AND lease_generation = ${row.lease_generation}
          AND lease_expires_at > pg_catalog.clock_timestamp()
      `;

      return { handled: true, delivered: true, outboxId: row.id, messageId: delivery.messageId };
    } catch (err) {
      const safeErr = err instanceof Error ? err.name : "SMTP_ERROR";
      await this.markFailed(row.id, leaseToken, row.lease_generation, safeErr);
      outboxLogger.warn({ outboxId: row.id, errorCode: safeErr }, "Challenge outbox delivery failed");
      throw err;
    }
  }

  private async markFailed(outboxId: string, leaseToken: string, leaseGeneration: bigint, safeError: string) {
    await this.workerPrisma.$executeRaw`
      UPDATE auth_internal.challenge_delivery_outbox
      SET
        state = 'FAILED',
        last_error = ${safeError.slice(0, 200)},
        updated_at = pg_catalog.clock_timestamp()
      WHERE id = ${outboxId}::uuid
        AND state = 'SENDING'
        AND lease_owner = ${this.leaseOwner}
        AND lease_token = ${leaseToken}::uuid
        AND lease_generation = ${leaseGeneration}
        AND lease_expires_at > pg_catalog.clock_timestamp()
    `;
  }

  private async processPasswordReset(email: string): Promise<ChallengeOutboxProcessResult> {
    const emailLower = email.trim().toLowerCase();
    const user = await this.workerPrisma.user.findFirst({
      where: { email: { equals: emailLower, mode: "insensitive" } },
      select: { id: true, tenantId: true, email: true, firstName: true, isActive: true, deletedAt: true },
    });
    if (!user || !user.isActive || user.deletedAt !== null) {
      return { handled: true, delivered: false };
    }

    let tenantId = user.tenantId;
    if (!tenantId) {
      const common = await this.workerPrisma.tenant.findFirst({
        where: { type: "PLATFORM_COMMON", status: "ACTIVE", deletedAt: null },
        select: { id: true },
      });
      tenantId = common?.id ?? null;
    }
    if (!tenantId) {
      return { handled: true, delivered: false };
    }

    const rawToken = generateSecureToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_SECONDS * 1000);

    await this.workerPrisma.$transaction(async (tx) => {
      await tx.emailVerificationToken.updateMany({
        where: { userId: user.id, purpose: TokenPurpose.PASSWORD_RESET, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      await tx.emailVerificationToken.create({
        data: {
          tenantId: tenantId!,
          userId: user.id,
          purpose: TokenPurpose.PASSWORD_RESET,
          tokenHash,
          expiresAt,
        },
      });
    });

    const delivery = await this.emailAdapter.sendPasswordResetEmail({
      to: user.email,
      firstName: user.firstName,
      token: rawToken,
      expiresInMinutes: 1,
      expiresInSeconds: PASSWORD_RESET_TTL_SECONDS,
    });
    if (!delivery.delivered) {
      // B1-M09: Throw so BullMQ retries transient SMTP failures
      throw new Error(`SMTP_RETRYABLE_FAILURE: ${delivery.reason ?? "PASSWORD_RESET_DELIVERY_FAILED"}`);
    }
    return { handled: true, delivered: true, messageId: delivery.messageId };
  }

  private async processResendVerification(email: string): Promise<ChallengeOutboxProcessResult> {
    const emailLower = email.trim().toLowerCase();
    const user = await this.workerPrisma.user.findFirst({
      where: { email: { equals: emailLower, mode: "insensitive" } },
      select: {
        id: true,
        tenantId: true,
        email: true,
        firstName: true,
        isActive: true,
        emailVerified: true,
        deletedAt: true,
      },
    });
    if (!user || !user.isActive || user.deletedAt !== null || user.emailVerified || !user.tenantId) {
      return { handled: true, delivered: false };
    }

    const rawToken = generateSecureToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + SECURITY_CONSTANTS.EMAIL_TOKEN_TTL_MINUTES * 60 * 1000);

    await this.workerPrisma.$transaction(async (tx) => {
      await tx.emailVerificationToken.updateMany({
        where: { userId: user.id, purpose: TokenPurpose.EMAIL_VERIFY, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      await tx.emailVerificationToken.create({
        data: {
          tenantId: user.tenantId!,
          userId: user.id,
          purpose: TokenPurpose.EMAIL_VERIFY,
          tokenHash,
          expiresAt,
        },
      });
    });

    const delivery = await this.emailAdapter.sendVerificationEmail({
      to: user.email,
      firstName: user.firstName,
      token: rawToken,
      expiresInMinutes: SECURITY_CONSTANTS.EMAIL_TOKEN_TTL_MINUTES,
    });
    if (!delivery.delivered) {
      // B1-M09: Throw so BullMQ retries transient SMTP failures
      throw new Error(`SMTP_RETRYABLE_FAILURE: ${delivery.reason ?? "RESEND_VERIFY_DELIVERY_FAILED"}`);
    }
    return { handled: true, delivered: true, messageId: delivery.messageId };
  }

  /**
   * Executes the approved `000004` §5.8 SECURITY DEFINER cleanup function (`newtoz_worker_role`).
   */
  async purgeExpiredOutbox(): Promise<number> {
    const rows = await this.workerPrisma.$queryRaw<Array<{ deleted: number }>>`
      SELECT auth_internal.purge_expired_challenge_outbox()::int AS deleted
    `;
    return rows[0]?.deleted ?? 0;
  }
}
