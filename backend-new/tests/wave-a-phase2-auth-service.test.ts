import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test, { after, before } from "node:test";
import request from "supertest";
import { AUTH_SERVICE_IPC_HEADER, RunningAuthService, startAuthServiceServer } from "../src/auth-service";
import { loadAuthServiceConfig } from "../src/config/auth-service-env";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PG_DATA =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22";
const PG_LOG =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22.log";
const PG_PORT = 55432;
const DB = "newtoz_phase22_test";

const AUTH_DB_URL = `postgresql://newtoz_auth_role@127.0.0.1:${PG_PORT}/${DB}`;
const SHARED_IPC_TOKEN = "a".repeat(48);
const JWT_SECRET = "j".repeat(48);

let running: RunningAuthService | null = null;

before(async () => {
  execFileSync(
    `${PG_BIN}\\pg_ctl.exe`,
    ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PG_PORT} -h 127.0.0.1`, "start"],
    { stdio: "ignore" }
  );

  const cfg = loadAuthServiceConfig({
    NODE_ENV: "test",
    AUTH_SERVICE_PORT: "4102",
    AUTH_SERVICE_HOST: "127.0.0.1",
    AUTH_DATABASE_URL: AUTH_DB_URL,
    JWT_SECRET,
    AUTH_SERVICE_SHARED_AUTH_TOKEN: SHARED_IPC_TOKEN,
    LOG_LEVEL: "silent",
  });
  running = await startAuthServiceServer(cfg);
});

after(async () => {
  if (running) {
    await running.stop();
    running = null;
  }
  execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-m", "fast", "stop"], { stdio: "ignore" });
});

test("Phase A.2.1 — Strict env validation rejects non-auth DB roles, cross-service secrets & unauthenticated prod IPC", () => {
  const baseEnv: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    AUTH_DATABASE_URL: AUTH_DB_URL,
    JWT_SECRET,
    AUTH_SERVICE_SHARED_AUTH_TOKEN: SHARED_IPC_TOKEN,
  };

  for (const forbiddenRole of [
    "postgres",
    "newtoz_worker_role",
    "newtoz_user_role",
    "newtoz_admin_role",
    "newtoz_superadmin_role",
    "newtoz_migrator",
    "newtoz_security_owner",
    "newtoz_auth_reg_owner",
  ]) {
    assert.throws(
      () =>
        loadAuthServiceConfig({
          ...baseEnv,
          AUTH_DATABASE_URL: `postgresql://${forbiddenRole}@127.0.0.1:${PG_PORT}/${DB}`,
        }),
      /SECURITY VIOLATION/
    );
  }

  assert.throws(
    () => loadAuthServiceConfig({ ...baseEnv, WORKER_DATABASE_URL: `postgresql://newtoz_worker_role@127.0.0.1:${PG_PORT}/${DB}` }),
    /WORKER_DATABASE_URL/
  );
  assert.throws(
    () => loadAuthServiceConfig({ ...baseEnv, DATABASE_URL: `postgresql://newtoz_user_role@127.0.0.1:${PG_PORT}/${DB}` }),
    /DATABASE_URL/
  );
  assert.throws(
    () => loadAuthServiceConfig({ ...baseEnv, CONTEXT_HMAC_SECRET: "h".repeat(48) }),
    /CONTEXT_HMAC_SECRET/
  );
  assert.throws(
    () =>
      loadAuthServiceConfig({
        NODE_ENV: "production",
        AUTH_DATABASE_URL: AUTH_DB_URL,
        JWT_SECRET,
      }),
    /requires mTLS or AUTH_SERVICE_SHARED_AUTH_TOKEN in production/
  );
});

test("Phase A.2.2 — Health and readiness endpoints verify newtoz_auth_role isolation", async () => {
  assert.ok(running);
  const h = await request(running.app).get("/health");
  assert.equal(h.status, 200);
  assert.equal(h.body.success, true);
  assert.equal(h.body.data.service, "auth-service");

  const r = await request(running.app).get("/health/ready");
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  // WBR-L03: Internal dbRole is intentionally omitted from public /health/ready response
  assert.equal("dbRole" in r.body.data, false);
  assert.equal(r.body.data.isolationVerified, true);
});

test("Phase A.2.3 — auth-service DB connection is strictly isolated to newtoz_auth_role (42501 on public & auth_internal tables)", async () => {
  assert.ok(running);
  await assert.rejects(
    () => running!.authPrisma.$queryRaw`SELECT id FROM public."User" LIMIT 1`,
    (err: unknown) => String(err).includes("42501") || String(err).includes("permission denied")
  );
  await assert.rejects(
    () => running!.authPrisma.$queryRaw`SELECT id FROM auth_internal.pending_registration_challenges LIMIT 1`,
    (err: unknown) => String(err).includes("42501") || String(err).includes("permission denied")
  );
});

test("Phase A.2.4 — Internal IPC routes reject unauthenticated or invalid token requests and accept valid shared token", async () => {
  assert.ok(running);
  const noAuth = await request(running.app).get("/internal/ping");
  assert.equal(noAuth.status, 401);
  assert.equal(noAuth.body.code, "AUTH_IPC_UNAUTHORIZED");

  const badAuth = await request(running.app)
    .get("/internal/ping")
    .set(AUTH_SERVICE_IPC_HEADER, "b".repeat(48));
  assert.equal(badAuth.status, 401);
  assert.equal(badAuth.body.code, "AUTH_IPC_UNAUTHORIZED");

  const ok = await request(running.app)
    .get("/internal/ping")
    .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.success, true);
  assert.equal(ok.body.data.role, "newtoz_auth_role");
});
