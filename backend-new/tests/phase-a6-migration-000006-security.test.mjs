/**
 * Newtoz LMS — Phase A.6 DB Remediation: Migration 000006 Security & Rollback Verification
 *
 * Strictly targets isolated local PostgreSQL 17.6:
 *   127.0.0.1:55432 / newtoz_phase22_test
 *
 * Verifies:
 *   - M6.0: Target DB lock + 000001-000005 SHA-256 checksums unchanged + Apply 000006
 *   - M6.1: Expired outbox cleanup deletes eligible rows via purge_expired_challenge_outbox()
 *   - M6.2: Active/unexpired outbox rows cannot be deleted by cleanup
 *   - M6.3: Actual UPDATE statements by newtoz_auth_reg_owner remain blocked (WITH CHECK FALSE)
 *   - M6.4: FK ON DELETE CASCADE succeeds when deleting parent pending_registration_challenges
 *   - M6.5: Ciphertext (encrypted_token_ciphertext) remains inaccessible to newtoz_auth_reg_owner
 *   - M6.6: Worker behavior and FOR UPDATE SKIP LOCKED concurrency remain intact
 *   - M6.7: rollback-000006.sql restores exact 12/12 post-000005 catalog snapshot + clean re-apply
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { capture12CategorySnapshot } from "../scripts/run-000004-orchestrator.mjs";
import { canonicalizeJson, EXPECTED_12_CATEGORIES } from "../scripts/run-000005-orchestrator.mjs";

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, "..");

const PSQL_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin\\psql.exe";
const DB_HOST = "127.0.0.1";
const DB_PORT = 55432;
const DB_NAME = "newtoz_phase22_test";

const MIGRATION_000006_PATH = path.join(
  BACKEND_ROOT,
  "prisma",
  "migrations",
  "000006_fix_outbox_cleanup_rls_and_cascade_fk",
  "migration.sql"
);
const ROLLBACK_000006_PATH = path.join(BACKEND_ROOT, "scripts", "rollback-000006.sql");

const EXPECTED_PREEXISTING_CHECKSUMS = {
  "000001_initial_greenfield_schema": "ced44766cb4797f0a0e36739721ed25d2f9cd9268ca93b8403098557ae79a4e1",
  "000002_indexes_triggers_rls_and_checks": "8cacbbe242ef13a93ccd8ffc64b3269e7b98e4faff5c1ce1fc04df6d63daa55a",
  "000003_fix_rls_recursion_and_entitlement_grants": "178f332fa8d573a8b0f4c161168c66000716809428a0cdb0d09cf9a34bd8899d",
  "000004_system_auth_isolation": "5454db515ac4f0434a06223b4bfb93669e7e1fcc877b68712d35af8c47216840",
  "000005_revoke_migrator_security_owner_membership": "f5dfbf6bccb9886274dfd9bba08b241396f5912adf786bf3dbae50bb890709b0",
};

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function runPsqlFile(sqlPath) {
  const res = spawnSync(
    PSQL_BIN,
    ["-h", DB_HOST, "-p", String(DB_PORT), "-U", "postgres", "-d", DB_NAME, "-v", "ON_ERROR_STOP=1", "-f", sqlPath],
    { encoding: "utf8" }
  );
  if (res.status !== 0) {
    throw new Error(`psql failed (${sqlPath}):\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
  }
  return res.stdout;
}

async function connectAs(user, password = undefined) {
  const client = new Client({
    host: DB_HOST,
    port: DB_PORT,
    database: DB_NAME,
    user,
    password,
  });
  await client.connect();
  return client;
}

async function main() {
  const superClient = await connectAs("postgres");
  let passed = 0;
  const runTag = `m6_${crypto.randomBytes(4).toString("hex")}`;

  try {
    // ------------------------------------------------------------------
    // M6.0: Strict target DB lock + 000001-000005 checksums + 12-cat pre-snapshot + Apply 000006
    // ------------------------------------------------------------------
    const { rows: [idRow] } = await superClient.query(
      "SELECT current_database() AS db, inet_server_addr()::text AS addr, inet_server_port() AS port, version() AS ver"
    );
    assert.equal(idRow.db, DB_NAME, `Refusing non-target DB: ${idRow.db}`);
    assert.equal(idRow.port, DB_PORT, `Refusing non-target port: ${idRow.port}`);
    assert.match(idRow.addr, /^127\.0\.0\.1/, `Refusing non-local addr: ${idRow.addr}`);
    assert.match(idRow.ver, /PostgreSQL 17\.6/, `Expected PG 17.6, got: ${idRow.ver}`);

    for (const [dir, expectedHash] of Object.entries(EXPECTED_PREEXISTING_CHECKSUMS)) {
      const p = path.join(BACKEND_ROOT, "prisma", "migrations", dir, "migration.sql");
      const actualHash = sha256File(p);
      assert.equal(actualHash, expectedHash, `Checksum drift in ${dir}`);
    }

    const preSnapshot = await capture12CategorySnapshot(superClient);
    assert.deepEqual(Object.keys(preSnapshot).sort(), [...EXPECTED_12_CATEGORIES].sort());

    runPsqlFile(MIGRATION_000006_PATH);
    console.log("PASS M6.0: Target DB verified, 000001-000005 checksums verified, migration 000006 applied");
    passed += 1;

    // ------------------------------------------------------------------
    // Seed test rows via worker role (realistic runtime path) + superuser timestamp aging
    // ------------------------------------------------------------------
    const workerClient = await connectAs("newtoz_worker_role");
    const workerClient2 = await connectAs("newtoz_worker_role");

    const chExpired = crypto.randomUUID();
    const outExpired = crypto.randomUUID();
    const chActive = crypto.randomUUID();
    const outActive = crypto.randomUUID();
    const chCascade = crypto.randomUUID();
    const outCascade = crypto.randomUUID();
    const chLocked = crypto.randomUUID();
    const outLocked = crypto.randomUUID();
    const chUnlocked = crypto.randomUUID();
    const outUnlocked = crypto.randomUUID();

    try {
      const insertChallengeAndOutbox = async (chId, outId, suffix) => {
        await workerClient.query(
          `INSERT INTO auth_internal.pending_registration_challenges
             (id, email_lower, intent, token_hash, expires_at)
           VALUES ($1, $2, 'STUDENT', $3, pg_catalog.now() + INTERVAL '30 minutes')`,
          [chId, `${runTag}_${suffix}@example.com`, crypto.randomBytes(32).toString("hex")]
        );
        await workerClient.query(
          `INSERT INTO auth_internal.challenge_delivery_outbox
             (id, delivery_job_id, challenge_id, email_lower, intent, encrypted_token_ciphertext, key_version, state, expires_at)
           VALUES ($1, $2, $3, $4, 'STUDENT', $5, 'v1', 'PENDING', pg_catalog.clock_timestamp() + INTERVAL '30 minutes')`,
          [outId, `${runTag}_job_${suffix}`, chId, `${runTag}_${suffix}@example.com`, Buffer.from("encrypted-payload")]
        );
      };

      await insertChallengeAndOutbox(chExpired, outExpired, "expired");
      await insertChallengeAndOutbox(chActive, outActive, "active");
      await insertChallengeAndOutbox(chCascade, outCascade, "cascade");
      await insertChallengeAndOutbox(chLocked, outLocked, "locked");
      await insertChallengeAndOutbox(chUnlocked, outUnlocked, "unlocked");

      // Age expired rows past the 1-hour expiry window (superuser bypasses RLS for test fixture aging)
      await superClient.query(
        `UPDATE auth_internal.challenge_delivery_outbox
         SET expires_at = pg_catalog.clock_timestamp() - INTERVAL '2 hours'
         WHERE id = ANY($1::uuid[])`,
        [[outExpired, outLocked, outUnlocked]]
      );
      await superClient.query(
        `UPDATE auth_internal.pending_registration_challenges
         SET expires_at = pg_catalog.now() - INTERVAL '2 hours'
         WHERE id = ANY($1::uuid[])`,
        [[chCascade]]
      );

      // ------------------------------------------------------------------
      // M6.3 (run BEFORE purging outExpired so an eligible row exists!):
      // Actual UPDATE by newtoz_auth_reg_owner must be BLOCKED by WITH CHECK (FALSE)
      // ------------------------------------------------------------------
      await superClient.query("BEGIN");
      await superClient.query("SET LOCAL ROLE newtoz_auth_reg_owner");
      let updateBlocked = false;
      try {
        await superClient.query(
          `UPDATE auth_internal.challenge_delivery_outbox
           SET updated_at = pg_catalog.clock_timestamp()
           WHERE id = $1`,
          [outExpired]
        );
      } catch (err) {
        assert.equal(err.code, "42501", `Expected SQLSTATE 42501, got ${err.code}: ${err.message}`);
        updateBlocked = true;
      } finally {
        await superClient.query("ROLLBACK");
      }
      assert.equal(updateBlocked, true, "UPDATE by newtoz_auth_reg_owner must fail with 42501");
      console.log("PASS M6.3: Actual UPDATE by newtoz_auth_reg_owner blocked (SQLSTATE 42501)");
      passed += 1;

      // ------------------------------------------------------------------
      // M6.5: Ciphertext remains inaccessible to newtoz_auth_reg_owner
      // ------------------------------------------------------------------
      const { rows: [privRow] } = await superClient.query(
        `SELECT pg_catalog.has_column_privilege(
           'newtoz_auth_reg_owner',
           'auth_internal.challenge_delivery_outbox',
           'encrypted_token_ciphertext',
           'SELECT'
         ) AS can_read_cipher`
      );
      assert.equal(privRow.can_read_cipher, false, "newtoz_auth_reg_owner must NOT have SELECT on ciphertext");

      await superClient.query("BEGIN");
      await superClient.query("SET LOCAL ROLE newtoz_auth_reg_owner");
      let cipherBlocked = false;
      try {
        await superClient.query(
          `SELECT encrypted_token_ciphertext FROM auth_internal.challenge_delivery_outbox WHERE id = $1`,
          [outExpired]
        );
      } catch (err) {
        assert.equal(err.code, "42501", `Expected SQLSTATE 42501, got ${err.code}: ${err.message}`);
        cipherBlocked = true;
      } finally {
        await superClient.query("ROLLBACK");
      }
      assert.equal(cipherBlocked, true, "Ciphertext SELECT by newtoz_auth_reg_owner must fail with 42501");
      console.log("PASS M6.5: Ciphertext inaccessible to newtoz_auth_reg_owner (SQLSTATE 42501)");
      passed += 1;

      // ------------------------------------------------------------------
      // M6.6: Worker FOR UPDATE SKIP LOCKED behavior remains intact
      //   Hold a row lock on outLocked from workerClient2; call purge from workerClient
      //   Expect outExpired + outUnlocked deleted, outLocked skipped, outActive preserved
      // ------------------------------------------------------------------
      await workerClient2.query("BEGIN");
      const { rows: lockedRows } = await workerClient2.query(
        `SELECT id FROM auth_internal.challenge_delivery_outbox WHERE id = $1 FOR UPDATE`,
        [outLocked]
      );
      assert.equal(lockedRows.length, 1, "Worker2 must acquire FOR UPDATE lock on outLocked");

      const { rows: [purgeRes] } = await workerClient.query(
        `SELECT auth_internal.purge_expired_challenge_outbox() AS deleted_count`
      );
      assert.ok(Number(purgeRes.deleted_count) >= 2, `Expected >= 2 deleted, got ${purgeRes.deleted_count}`);

      const { rows: remainingAfterPurge } = await superClient.query(
        `SELECT id FROM auth_internal.challenge_delivery_outbox WHERE id = ANY($1::uuid[])`,
        [[outExpired, outUnlocked, outLocked, outActive]]
      );
      const remainingSet = new Set(remainingAfterPurge.map((r) => r.id));

      assert.equal(remainingSet.has(outExpired), false, "M6.1: Expired outbox row must be deleted");
      assert.equal(remainingSet.has(outUnlocked), false, "M6.6: Unlocked expired outbox row must be deleted");
      assert.equal(remainingSet.has(outLocked), true, "M6.6: Locked expired row must be skipped by SKIP LOCKED");
      assert.equal(remainingSet.has(outActive), true, "M6.2: Active/unexpired outbox row must NOT be deleted");

      await workerClient2.query("ROLLBACK");

      // Now that lock is released, a second purge must delete outLocked while still preserving outActive
      const { rows: [purgeRes2] } = await workerClient.query(
        `SELECT auth_internal.purge_expired_challenge_outbox() AS deleted_count`
      );
      assert.ok(Number(purgeRes2.deleted_count) >= 1, `Expected >= 1 deleted after unlock, got ${purgeRes2.deleted_count}`);

      const { rows: remainingAfterPurge2 } = await superClient.query(
        `SELECT id FROM auth_internal.challenge_delivery_outbox WHERE id = ANY($1::uuid[])`,
        [[outLocked, outActive]]
      );
      const remainingSet2 = new Set(remainingAfterPurge2.map((r) => r.id));
      assert.equal(remainingSet2.has(outLocked), false, "Unlocked expired row must now be deleted");
      assert.equal(remainingSet2.has(outActive), true, "Active/unexpired row must still be preserved");

      console.log("PASS M6.1: Expired outbox cleanup deletes eligible rows");
      console.log("PASS M6.2: Active/unexpired outbox rows protected from cleanup");
      console.log("PASS M6.6: Worker FOR UPDATE SKIP LOCKED concurrency verified");
      passed += 3;

      // ------------------------------------------------------------------
      // M6.4: FK ON DELETE CASCADE succeeds (as newtoz_worker_role under rls_pending_reg_delete!)
      // ------------------------------------------------------------------
      const { rowCount: cascadeDelCount } = await workerClient.query(
        `DELETE FROM auth_internal.pending_registration_challenges WHERE id = $1`,
        [chCascade]
      );
      assert.equal(cascadeDelCount, 1, "Worker must delete expired parent challenge");

      const { rows: cascadeChildRows } = await superClient.query(
        `SELECT id FROM auth_internal.challenge_delivery_outbox WHERE id = $1`,
        [outCascade]
      );
      assert.equal(cascadeChildRows.length, 0, "Child outbox row must be removed by ON DELETE CASCADE");
      console.log("PASS M6.4: FK ON DELETE CASCADE succeeds for parent pending_registration_challenges");
      passed += 1;

      // Clean up all synthetic test rows (and any leftover a6_ synthetic rows if present)
      await superClient.query(
        `DELETE FROM auth_internal.pending_registration_challenges WHERE id = ANY($1::uuid[])`,
        [[chExpired, chActive, chLocked, chUnlocked]]
      );
    } finally {
      await workerClient.end();
      await workerClient2.end();
    }

    // ------------------------------------------------------------------
    // M6.7: Rollback restores exact 12/12 post-000005 catalog snapshot + clean re-apply
    // ------------------------------------------------------------------
    runPsqlFile(ROLLBACK_000006_PATH);
    const postRollbackSnapshot = await capture12CategorySnapshot(superClient);

    for (const cat of EXPECTED_12_CATEGORIES) {
      assert.equal(
        canonicalizeJson(postRollbackSnapshot[cat]),
        canonicalizeJson(preSnapshot[cat]),
        `Rollback catalog drift detected in category ${cat}`
      );
    }

    // Re-apply 000006 cleanly so database ends in remediated state
    runPsqlFile(MIGRATION_000006_PATH);
    console.log("PASS M6.7: rollback-000006.sql restored exact 12/12 post-000005 snapshot + clean re-apply succeeded");
    passed += 1;

    console.log(`\nALL MIGRATION 000006 SECURITY CHECKS PASSED (${passed}/8)`);
  } finally {
    await superClient.end();
  }
}

main().catch((err) => {
  console.error("MIGRATION 000006 SECURITY CHECK FAILED:", err);
  process.exit(1);
});
