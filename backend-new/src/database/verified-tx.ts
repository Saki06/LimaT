import { PrismaClient } from "../../generated/prisma-client";
import { AppError } from "../common/errors/app-error";
import { NonceBrokerClient } from "../services/nonce-broker/ipc.client";
import { mapDatabaseError } from "./errors";
import { PrismaTransactionClient } from "./prisma";

export interface VerifiedActorTxOptions {
  prisma: PrismaClient;
  brokerClient: NonceBrokerClient;
  rawJwt: string;
  timeoutMs?: number;
}

/**
 * Central security boundary for all api-user (newtoz_user_role) protected queries.
 *
 * Connection Guarantee (Prisma 6 interactive transaction):
 *   Prisma pins a single PostgreSQL connection for the entire duration of `prisma.$transaction(async (tx) => ...)`.
 *   1. `SELECT pg_current_xact_id()::text` runs on that pinned connection.
 *   2. Dedicated Nonce Broker (separate process & newtoz_broker_role autocommit connection) verifies JWT
 *      independently and binds `(nonce, bound_txid, hmac)` into WAL-logged `security_internal.used_context_nonces`.
 *   3. `security_internal.app_set_verified_actor(nonce, hmac)` runs on the exact same pinned connection.
 *   4. `security_internal.app_context_is_valid()` is checked (fail-closed) before any business query runs.
 */
export async function withVerifiedActorTx<T>(
  options: VerifiedActorTxOptions,
  fn: (tx: PrismaTransactionClient, meta: { txid: string }) => Promise<T>
): Promise<T> {
  const { prisma, brokerClient, rawJwt, timeoutMs = 10_000 } = options;

  if (!rawJwt || rawJwt.trim().length === 0) {
    throw AppError.unauthorized("Missing authentication token", "MISSING_TOKEN");
  }

  try {
    return await prisma.$transaction(
      async (tx) => {
        // Step 1: Obtain exact 64-bit transaction ID on this pinned connection
        const txRows = await tx.$queryRaw<Array<{ txid: string }>>`
          SELECT pg_catalog.pg_current_xact_id()::text AS txid
        `;
        const txid = txRows[0]?.txid;
        if (!txid || !/^\d+$/.test(txid)) {
          throw AppError.serviceUnavailable("Unable to obtain database transaction ID", "TXID_UNAVAILABLE");
        }

        // Step 2: Request transaction-bound nonce & HMAC from dedicated Nonce Broker (separate DB role & connection)
        // Note: api-user NEVER supplies a trusted user_id; broker derives user_id strictly from verified JWT sub.
        const binding = await brokerClient.bindNonce({
          token: rawJwt,
          targetTxid: txid,
        });

        // Step 3: Activate verified actor context inside this exact pinned transaction
        await tx.$executeRaw`
          SELECT security_internal.app_set_verified_actor(${binding.nonce}::uuid, ${binding.hmac}::text)
        `;

        // Step 4: Fail-closed verification that PostgreSQL accepted the verified actor context
        const validRows = await tx.$queryRaw<Array<{ valid: boolean }>>`
          SELECT security_internal.app_context_is_valid() AS valid
        `;
        if (validRows[0]?.valid !== true) {
          throw AppError.forbidden("Verified actor context activation failed", "ACTOR_CONTEXT_INVALID");
        }

        // Step 5: Execute business queries strictly inside the verified transaction
        return await fn(tx, { txid });
      },
      { timeout: timeoutMs }
    );
  } catch (err) {
    throw mapDatabaseError(err);
  }
}
