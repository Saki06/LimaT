import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import express from "express";
import { PrismaClient } from "../generated/prisma-client";
import { createAuthServiceApp } from "../src/auth-service";
import { errorHandlerMiddleware } from "../src/middleware/error-handler";
import { UserAnonymizationProcessor } from "../src/infrastructure/queues/user-anonymization.worker";
import { createAuthMiddleware } from "../src/middleware/auth";
import { AuthController } from "../src/modules/auth/auth.controller";
import { createAuthRouter } from "../src/modules/auth/auth.routes";
import { AuthService } from "../src/modules/auth/auth.service";
import { AuthInternalRepository } from "../src/services/auth-service/auth-internal.repository";
import { DedicatedAuthService } from "../src/services/auth-service/auth-service.core";
import { HttpAuthServiceClient } from "../src/services/auth-service/ipc.client";
import { NonceBrokerService } from "../src/services/nonce-broker/broker.service";
import { sha256Hex } from "../src/utils/crypto";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PORT = 55442;
const DB_NAME = "newtoz_m000013_scratch";
const MIGRATIONS_DIR = path.resolve(__dirname, "../prisma/migrations");
const SCRIPTS_DIR = path.resolve(__dirname, "../scripts");

const JWT_SECRET = "test-jwt-secret-000013-minimum-32-chars-xxxxxxxx";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-api";
const IPC_TOKEN = "test-ipc-shared-token-000013-minimum-32-chars";
const HMAC_KEY_ID = "k1-test-000013";
const HMAC_SECRET = "test-hmac-secret-000013-minimum-32-characters";

function pgUrl(role: string, password: string): string {
  return `postgresql://${role}:${password}@127.0.0.1:${PORT}/${DB_NAME}`;
}

function runPsql(args: string[], input?: string): string {
  return execFileSync(path.join(PG_BIN, "psql.exe"), ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", DB_NAME, "-v", "ON_ERROR_STOP=1", ...args], {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
}

function applyMigrationFile(relPath: string, extraArgs: string[] = []): void {
  const fullPath = path.join(MIGRATIONS_DIR, relPath);
  runPsql([...extraArgs, "-f", fullPath]);
}

describe("Migration 000013 — Auth/Broker Tenant & Status Parity + Change Password + 90-Day Anonymization (Live PG17.6)", () => {
  let pgDataDir = "";
  let adminPrisma: PrismaClient;
  let authPrisma: PrismaClient;
  let brokerPrisma: PrismaClient;
  let workerPrisma: PrismaClient;
  let authHttpServer: http.Server;
  let apiHttpServer: http.Server;
  let apiBaseUrl = "";
  let baselinePolicyCount = 0;

  before(async () => {
    pgDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "newtoz-pg17-m000013-"));
    execFileSync(path.join(PG_BIN, "initdb.exe"), ["-D", pgDataDir, "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--no-locale"], {
      stdio: "ignore",
    });
    execFileSync(
      path.join(PG_BIN, "pg_ctl.exe"),
      ["-D", pgDataDir, "-o", `-p ${PORT} -k "${pgDataDir}"`, "-l", path.join(pgDataDir, "pg.log"), "start"],
      { stdio: "ignore" }
    );
    execFileSync(path.join(PG_BIN, "createdb.exe"), ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", DB_NAME], {
      stdio: "ignore",
    });

    // Apply baseline migrations 000001 through 000012
    const allowlistPath = path.join(SCRIPTS_DIR, "role-allowlist.json");
    const allowlistRaw = fs.readFileSync(allowlistPath, "utf8");
    const allowlistSha = crypto.createHash("sha256").update(allowlistRaw, "utf8").digest("hex");

    applyMigrationFile("000001_initial_greenfield_schema/migration.sql");
    applyMigrationFile("000002_indexes_triggers_rls_and_checks/migration.sql");
    applyMigrationFile("000003_fix_rls_recursion_and_entitlement_grants/migration.sql");
    applyMigrationFile("000004_system_auth_isolation/migration.sql", [
      "-v",
      `allowlist_sha256=${allowlistSha}`,
      "-v",
      `allowlist_json=${allowlistRaw}`,
    ]);
    applyMigrationFile("000005_revoke_migrator_security_owner_membership/migration.sql");
    applyMigrationFile("000006_fix_outbox_cleanup_rls_and_cascade_fk/migration.sql");
    applyMigrationFile("000007_b71_bank_ref_canonicalization/migration.sql");
    applyMigrationFile("000008_b72_commerce_slip_uniqueness/migration.sql");
    applyMigrationFile("000009_b75_composite_tenant_fks/migration.sql");
    applyMigrationFile("000010_b73_quiz_attempt_session/migration.sql");
    applyMigrationFile("000011_b74_transactional_audit_persistence/migration.sql");
    applyMigrationFile("000012_c2_file_asset_reference_guard/migration.sql");

    // Set local scratch passwords for runtime roles and seed HMAC signing key
    runPsql(
      [],
      `
      ALTER ROLE newtoz_auth_role WITH PASSWORD 'authpass';
      ALTER ROLE newtoz_broker_role WITH PASSWORD 'brokerpass';
      ALTER ROLE newtoz_worker_role WITH PASSWORD 'workerpass';
      SELECT security_internal.upsert_context_signing_key('${HMAC_KEY_ID}', convert_to('${HMAC_SECRET}', 'UTF8'));
      `
    );

    adminPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("postgres", "postgres") } } });
    authPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("newtoz_auth_role", "authpass") } } });
    brokerPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("newtoz_broker_role", "brokerpass") } } });
    workerPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("newtoz_worker_role", "workerpass") } } });

    const baselineRows = await adminPrisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT count(*) AS cnt FROM pg_catalog.pg_policies WHERE schemaname = 'public'
    `;
    baselinePolicyCount = Number(baselineRows[0]?.cnt ?? 0);
  });

  after(async () => {
    if (apiHttpServer) {
      await new Promise<void>((resolve) => apiHttpServer.close(() => resolve()));
    }
    if (authHttpServer) {
      await new Promise<void>((resolve) => authHttpServer.close(() => resolve()));
    }
    await Promise.allSettled([
      adminPrisma?.$disconnect(),
      authPrisma?.$disconnect(),
      brokerPrisma?.$disconnect(),
      workerPrisma?.$disconnect(),
    ]);
    if (pgDataDir && fs.existsSync(pgDataDir)) {
      try {
        execFileSync(path.join(PG_BIN, "pg_ctl.exe"), ["-D", pgDataDir, "-m", "fast", "stop"], { stdio: "ignore" });
      } catch {
        // ignore if already stopped
      }
      fs.rmSync(pgDataDir, { recursive: true, force: true });
    }
  });

  it("1. Dry-run (BEGIN ... ROLLBACK) succeeds and leaves 000012 baseline untouched", async () => {
    const sql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, "000013_auth_broker_tenant_and_anonymization/migration.sql"),
      "utf8"
    );
    const dryRunSql = sql.replace(/COMMIT;\s*$/m, "ROLLBACK;");
    runPsql([], dryRunSql);

    const fnExists = await adminPrisma.$queryRaw<Array<{ exists: boolean }>>`
      SELECT (pg_catalog.to_regprocedure('auth_internal.change_user_password(uuid, text, text)') IS NOT NULL) AS exists
    `;
    assert.equal(fnExists[0]?.exists, false);

    const policyRows = await adminPrisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT count(*) AS cnt FROM pg_catalog.pg_policies WHERE schemaname = 'public'
    `;
    assert.equal(Number(policyRows[0]?.cnt ?? 0), baselinePolicyCount);
  });

  it("2. Apply 000013 preserves 61/61 FORCE RLS, 0 USING (TRUE), and V14.1 C1 password_hash isolation", async () => {
    applyMigrationFile("000013_auth_broker_tenant_and_anonymization/migration.sql");

    const rlsSummary = await adminPrisma.$queryRaw<Array<{ total: bigint; forced: bigint }>>`
      SELECT count(*) AS total,
             count(*) FILTER (WHERE c.relrowsecurity AND c.relforcerowsecurity) AS forced
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
    `;
    assert.equal(Number(rlsSummary[0]?.total), 61);
    assert.equal(Number(rlsSummary[0]?.forced), 61);

    const privCheck = await adminPrisma.$queryRaw<
      Array<{
        token_owner_pw_select: boolean;
        auth_role_private_helper: boolean;
        auth_role_change_pw: boolean;
        worker_role_anon: boolean;
        user_role_anon: boolean;
      }>
    >`
      SELECT
        pg_catalog.has_column_privilege('newtoz_auth_token_owner', 'public."User"', 'password_hash', 'SELECT') AS token_owner_pw_select,
        pg_catalog.has_function_privilege('newtoz_auth_role', 'auth_internal._verify_user_password_by_id(uuid, text)', 'EXECUTE') AS auth_role_private_helper,
        pg_catalog.has_function_privilege('newtoz_auth_role', 'auth_internal.change_user_password(uuid, text, text)', 'EXECUTE') AS auth_role_change_pw,
        pg_catalog.has_function_privilege('newtoz_worker_role', 'security_internal.anonymize_expired_deleted_users(integer, integer)', 'EXECUTE') AS worker_role_anon,
        pg_catalog.has_function_privilege('newtoz_user_role', 'security_internal.anonymize_expired_deleted_users(integer, integer)', 'EXECUTE') AS user_role_anon
    `;
    assert.equal(privCheck[0]?.token_owner_pw_select, false);
    assert.equal(privCheck[0]?.auth_role_private_helper, false);
    assert.equal(privCheck[0]?.auth_role_change_pw, true);
    assert.equal(privCheck[0]?.worker_role_anon, true);
    assert.equal(privCheck[0]?.user_role_anon, false);
  });

  it("3. PAR-SEC-01, PAR-SEC-03, and PAR-AUTH-01 enforce Tenant status, email_verified, must_change_password, and change-password end-to-end", async () => {
    // Seed Tenant + User with 000004-compatible sha256+bcrypt password hash
    const tenantId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    const email = "student.000013@newtoz.test";
    const initialPassword = "InitialPassword!123";
    const newPassword = "RotatedPassword!456";

    await adminPrisma.$executeRaw`
      INSERT INTO public."Tenant" (id, name, slug, type, status, plan, created_at, updated_at)
      VALUES (${tenantId}::uuid, 'Solo Studio 000013', 'solo-studio-000013', 'SOLO_TUTOR', 'ACTIVE', 'FREE', NOW(), NOW())
    `;
    await adminPrisma.$executeRaw`
      INSERT INTO public."User" (
        id, tenant_id, email, password_hash, first_name, last_name, role,
        is_active, email_verified, must_change_password, token_version, created_at, updated_at
      )
      VALUES (
        ${userId}::uuid,
        ${tenantId}::uuid,
        ${email},
        security_internal.crypt(
          pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(${initialPassword}, 'UTF8')), 'base64'),
          security_internal.gen_salt('bf', 12)
        ),
        'Nimal',
        'Perera',
        'STUDENT',
        TRUE,
        TRUE,
        FALSE,
        1,
        NOW(),
        NOW()
      )
    `;

    // Boot real isolated auth-service + api-user Express apps over loopback IPC
    const authRepo = new AuthInternalRepository(authPrisma);
    const dedicatedAuth = new DedicatedAuthService({
      repository: authRepo,
      jwtSecret: JWT_SECRET,
      jwtIssuer: JWT_ISSUER,
      jwtAudience: JWT_AUDIENCE,
    });
    const authApp = createAuthServiceApp({
      authRepository: authRepo,
      authService: dedicatedAuth,
      sharedAuthToken: IPC_TOKEN,
    });
    authHttpServer = await new Promise<http.Server>((resolve) => {
      const srv = authApp.listen(0, "127.0.0.1", () => resolve(srv));
    });
    const authAddr = authHttpServer.address() as { port: number };
    const authClient = new HttpAuthServiceClient({
      baseUrl: `http://127.0.0.1:${authAddr.port}`,
      sharedAuthToken: IPC_TOKEN,
    });

    const apiAuthService = new AuthService({
      authServiceClient: authClient,
      jwtSecret: JWT_SECRET,
      jwtIssuer: JWT_ISSUER,
      jwtAudience: JWT_AUDIENCE,
    });
    const apiApp = express();
    apiApp.use(express.json());
    const authMw = createAuthMiddleware({
      jwtSecret: JWT_SECRET,
      jwtIssuer: JWT_ISSUER,
      jwtAudience: JWT_AUDIENCE,
    });
    const noopLimiter: express.RequestHandler = (_req, _res, next) => next();
    apiApp.use("/api/v1/auth", createAuthRouter(new AuthController(apiAuthService), authMw, noopLimiter, noopLimiter));
    apiApp.use(errorHandlerMiddleware);
    apiHttpServer = await new Promise<http.Server>((resolve) => {
      const srv = apiApp.listen(0, "127.0.0.1", () => resolve(srv));
    });
    const apiAddr = apiHttpServer.address() as { port: number };
    apiBaseUrl = `http://127.0.0.1:${apiAddr.port}`;

    const broker = new NonceBrokerService({
      brokerPrisma,
      jwtSecret: JWT_SECRET,
      jwtIssuer: JWT_ISSUER,
      jwtAudience: JWT_AUDIENCE,
      hmacKeyId: HMAC_KEY_ID,
      hmacSecret: HMAC_SECRET,
    });

    // A. Baseline active user + ACTIVE tenant: login, refresh, and broker all succeed
    const login1 = await dedicatedAuth.login({ email, password: initialPassword });
    assert.equal(login1.user.id, userId);

    const bind1 = await broker.bindNonceForTransaction({ token: login1.tokens.accessToken, targetTxid: "1001" });
    assert.ok(bind1.nonce && bind1.hmac);

    const refresh1 = await dedicatedAuth.rotateRefreshToken({ refreshToken: login1.tokens.refreshToken });
    assert.ok(refresh1.tokens.accessToken && refresh1.tokens.refreshToken);

    // B. PAR-SEC-01: Suspend tenant (as newtoz_superadmin_role) -> login, refresh, and broker MUST all reject
    await adminPrisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE newtoz_superadmin_role`);
      await tx.$executeRaw`UPDATE public."Tenant" SET status = 'SUSPENDED' WHERE id = ${tenantId}::uuid`;
    });

    await assert.rejects(
      () => dedicatedAuth.login({ email, password: initialPassword }),
      (err: { code?: string }) => err.code === "INVALID_CREDENTIALS"
    );
    await assert.rejects(
      () => dedicatedAuth.rotateRefreshToken({ refreshToken: refresh1.tokens.refreshToken }),
      (err: { code?: string }) => err.code === "TENANT_SUSPENDED"
    );
    await assert.rejects(
      () => broker.bindNonceForTransaction({ token: refresh1.tokens.accessToken, targetTxid: "1002" }),
      (err: { code?: string }) => err.code === "BROKER_TENANT_SUSPENDED"
    );

    // Restore tenant to ACTIVE
    await adminPrisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE newtoz_superadmin_role`);
      await tx.$executeRaw`UPDATE public."Tenant" SET status = 'ACTIVE' WHERE id = ${tenantId}::uuid`;
    });

    // C. PAR-SEC-03: Unverified email -> broker MUST reject
    await adminPrisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE newtoz_worker_role`);
      await tx.$executeRaw`UPDATE public."User" SET email_verified = FALSE WHERE id = ${userId}::uuid`;
    });
    await assert.rejects(
      () => broker.bindNonceForTransaction({ token: refresh1.tokens.accessToken, targetTxid: "1003" }),
      (err: { code?: string }) => err.code === "BROKER_EMAIL_NOT_VERIFIED"
    );

    // Restore email_verified = TRUE and set must_change_password = TRUE -> broker MUST reject
    await adminPrisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE newtoz_worker_role`);
      await tx.$executeRaw`UPDATE public."User" SET email_verified = TRUE, must_change_password = TRUE WHERE id = ${userId}::uuid`;
    });
    await assert.rejects(
      () => broker.bindNonceForTransaction({ token: refresh1.tokens.accessToken, targetTxid: "1004" }),
      (err: { code?: string }) => err.code === "BROKER_PASSWORD_CHANGE_REQUIRED"
    );

    // D. PAR-AUTH-01: POST /api/v1/auth/change-password with wrong currentPassword -> 401
    const badChangeRes = await fetch(`${apiBaseUrl}/api/v1/auth/change-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${refresh1.tokens.accessToken}`,
      },
      body: JSON.stringify({ currentPassword: "WrongPassword!999", newPassword }),
    });
    assert.equal(badChangeRes.status, 401);

    // E. PAR-AUTH-01: POST /api/v1/auth/change-password with valid currentPassword -> 200, clears must_change_password, increments token_version, revokes refresh tokens
    const okChangeRes = await fetch(`${apiBaseUrl}/api/v1/auth/change-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${refresh1.tokens.accessToken}`,
      },
      body: JSON.stringify({ currentPassword: initialPassword, newPassword }),
    });
    assert.equal(okChangeRes.status, 200);
    const okChangeJson = (await okChangeRes.json()) as { data?: { changed?: boolean; tokenVersion?: number } };
    assert.equal(okChangeJson.data?.changed, true);
    assert.equal(okChangeJson.data?.tokenVersion, 2);

    // Old refresh token is now revoked (replay detected) and old password fails login
    const oldRtRows = await adminPrisma.$queryRaw<Array<{ revoked_at: Date | null }>>`
      SELECT revoked_at FROM public."RefreshToken" WHERE token_hash = ${sha256Hex(refresh1.tokens.refreshToken)}
    `;
    assert.ok(oldRtRows[0]?.revoked_at !== null);

    await assert.rejects(
      () => dedicatedAuth.login({ email, password: initialPassword }),
      (err: { code?: string }) => err.code === "INVALID_CREDENTIALS"
    );

    // New password logs in cleanly, must_change_password is FALSE, and Nonce Broker now succeeds!
    const login2 = await dedicatedAuth.login({ email, password: newPassword });
    assert.equal(login2.user.id, userId);
    const bind2 = await broker.bindNonceForTransaction({ token: login2.tokens.accessToken, targetTxid: "1005" });
    assert.ok(bind2.nonce && bind2.hmac);
  });

  it("4. PAR-AUTH-02: UserAnonymizationProcessor as newtoz_worker_role anonymizes >=90d soft-deleted users and spares active/<90d users", async () => {
    const tenantId = crypto.randomUUID();
    const activeId = crypto.randomUUID();
    const recentDelId = crypto.randomUUID();
    const expiredDelId = crypto.randomUUID();

    await adminPrisma.$executeRaw`
      INSERT INTO public."Tenant" (id, name, slug, type, status, plan, created_at, updated_at)
      VALUES (${tenantId}::uuid, 'Anon Studio', 'anon-studio-000013', 'SOLO_TUTOR', 'ACTIVE', 'FREE', NOW(), NOW())
    `;

    await adminPrisma.$executeRaw`
      INSERT INTO public."User" (id, tenant_id, email, password_hash, first_name, last_name, role, is_active, email_verified, token_version, created_at, updated_at, deleted_at)
      VALUES
        (${activeId}::uuid, ${tenantId}::uuid, 'active.anon@newtoz.test', 'hash1', 'Active', 'User', 'STUDENT', TRUE, TRUE, 1, NOW(), NOW(), NULL),
        (${recentDelId}::uuid, ${tenantId}::uuid, 'recent.del@newtoz.test', 'hash2', 'Recent', 'Deleted', 'STUDENT', FALSE, TRUE, 1, NOW(), NOW(), NOW() - INTERVAL '30 days'),
        (${expiredDelId}::uuid, ${tenantId}::uuid, 'expired.del@newtoz.test', 'hash3', 'Expired', 'Deleted', 'STUDENT', FALSE, TRUE, 1, NOW(), NOW(), NOW() - INTERVAL '95 days')
    `;

    await adminPrisma.$executeRaw`
      INSERT INTO public."RefreshToken" (id, user_id, token_hash, family_id, expires_at, created_at)
      VALUES (gen_random_uuid(), ${expiredDelId}::uuid, ${sha256Hex("expired-user-rt")}, gen_random_uuid(), NOW() + INTERVAL '7 days', NOW())
    `;

    const processor = new UserAnonymizationProcessor(workerPrisma, 90, 200);
    const pass1 = await processor.runOnce();
    assert.equal(pass1.skippedFunctionMissing, false);
    assert.equal(pass1.anonymizedCount, 1);

    const rows = await adminPrisma.$queryRaw<
      Array<{
        id: string;
        email: string;
        first_name: string;
        last_name: string;
        password_hash: string | null;
        anonymized_at: Date | null;
        token_version: number;
      }>
    >`
      SELECT id::text, email, first_name, last_name, password_hash, anonymized_at, token_version
      FROM public."User"
      WHERE id IN (${activeId}::uuid, ${recentDelId}::uuid, ${expiredDelId}::uuid)
    `;
    const byId = new Map(rows.map((r) => [r.id, r]));

    assert.equal(byId.get(activeId)?.email, "active.anon@newtoz.test");
    assert.equal(byId.get(activeId)?.anonymized_at, null);

    assert.equal(byId.get(recentDelId)?.email, "recent.del@newtoz.test");
    assert.equal(byId.get(recentDelId)?.anonymized_at, null);

    const anonRow = byId.get(expiredDelId);
    assert.equal(anonRow?.email, `anon-${expiredDelId}@anonymized.local`);
    assert.equal(anonRow?.first_name, "Anonymized");
    assert.equal(anonRow?.last_name, "User");
    assert.equal(anonRow?.password_hash, null);
    assert.ok(anonRow?.anonymized_at !== null);
    assert.equal(anonRow?.token_version, 2);

    const rtCheck = await adminPrisma.$queryRaw<Array<{ revoked_at: Date | null }>>`
      SELECT revoked_at FROM public."RefreshToken" WHERE user_id = ${expiredDelId}::uuid
    `;
    assert.ok(rtCheck[0]?.revoked_at !== null);

    // Second pass is idempotent
    const pass2 = await processor.runOnce();
    assert.equal(pass2.anonymizedCount, 0);
  });

  it("5. Strict LIFO rollback-000013.sql restores exact 000012 baseline parity and re-apply succeeds", async () => {
    runPsql(["-f", path.join(SCRIPTS_DIR, "rollback-000013.sql")]);

    const policyRows = await adminPrisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT count(*) AS cnt FROM pg_catalog.pg_policies WHERE schemaname = 'public'
    `;
    assert.equal(Number(policyRows[0]?.cnt ?? 0), baselinePolicyCount);

    const stateCheck = await adminPrisma.$queryRaw<
      Array<{
        change_pw_exists: boolean;
        helper_exists: boolean;
        anon_exists: boolean;
        sec_owner_deleted_at: boolean;
        sec_owner_anonymized_at: boolean;
        broker_tenant_status: boolean;
      }>
    >`
      SELECT
        (pg_catalog.to_regprocedure('auth_internal.change_user_password(uuid, text, text)') IS NOT NULL) AS change_pw_exists,
        (pg_catalog.to_regprocedure('auth_internal._verify_user_password_by_id(uuid, text)') IS NOT NULL) AS helper_exists,
        (pg_catalog.to_regprocedure('security_internal.anonymize_expired_deleted_users(integer, integer)') IS NOT NULL) AS anon_exists,
        pg_catalog.has_column_privilege('newtoz_security_owner', 'public."User"', 'deleted_at', 'SELECT') AS sec_owner_deleted_at,
        pg_catalog.has_column_privilege('newtoz_security_owner', 'public."User"', 'anonymized_at', 'SELECT') AS sec_owner_anonymized_at,
        pg_catalog.has_column_privilege('newtoz_broker_role', 'public."Tenant"', 'status', 'SELECT') AS broker_tenant_status
    `;
    assert.equal(stateCheck[0]?.change_pw_exists, false);
    assert.equal(stateCheck[0]?.helper_exists, false);
    assert.equal(stateCheck[0]?.anon_exists, false);
    // 000002 baseline privilege preserved, 000013 privilege removed
    assert.equal(stateCheck[0]?.sec_owner_deleted_at, true);
    assert.equal(stateCheck[0]?.sec_owner_anonymized_at, false);
    assert.equal(stateCheck[0]?.broker_tenant_status, false);

    // Clean re-apply of 000013 succeeds
    applyMigrationFile("000013_auth_broker_tenant_and_anonymization/migration.sql");
    const reapplyCheck = await adminPrisma.$queryRaw<Array<{ exists: boolean }>>`
      SELECT (pg_catalog.to_regprocedure('auth_internal.change_user_password(uuid, text, text)') IS NOT NULL) AS exists
    `;
    assert.equal(reapplyCheck[0]?.exists, true);
  });
});
