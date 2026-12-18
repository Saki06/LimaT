import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { io as socketClient, Socket } from "socket.io-client";
import { PrismaClient } from "../generated/prisma-client";
import { RealtimeSocketHub } from "../src/infrastructure/realtime/socket.server";
import { AuthInternalRepository } from "../src/services/auth-service/auth-internal.repository";
import { DedicatedAuthService } from "../src/services/auth-service/auth-service.core";
import { NonceBrokerService } from "../src/services/nonce-broker/broker.service";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PORT = 55443;
const DB_NAME = "newtoz_ops_load_scratch";
const RUNNER_SCRIPT = path.resolve(__dirname, "../scripts/apply-all-migrations.mjs");

const JWT_SECRET = "test-jwt-secret-ops-load-minimum-32-chars-xxxxxx";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-api";
const HMAC_KEY_ID = "k1-ops-load";
const HMAC_SECRET = "test-hmac-secret-ops-load-minimum-32-characters";

function pgUrl(role: string, password: string, poolLimit = 10): string {
  return `postgresql://${role}:${password}@127.0.0.1:${PORT}/${DB_NAME}?connection_limit=${poolLimit}&pool_timeout=10`;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

describe("Unified Ops Migration Runner & Local Concurrency Load Smoke (Live PG17.6)", () => {
  let pgDataDir = "";
  let adminPrisma: PrismaClient;
  let authPrisma: PrismaClient;
  let brokerPrisma: PrismaClient;
  let userPrisma: PrismaClient;
  let httpServer: http.Server;
  let socketHub: RealtimeSocketHub;
  const openSockets: Socket[] = [];

  before(() => {
    pgDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "newtoz-pg17-ops-load-"));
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
  });

  after(async () => {
    for (const s of openSockets) {
      s.disconnect();
    }
    if (socketHub) {
      await socketHub.close();
    } else if (httpServer) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
    await Promise.allSettled([
      adminPrisma?.$disconnect(),
      authPrisma?.$disconnect(),
      brokerPrisma?.$disconnect(),
      userPrisma?.$disconnect(),
    ]);
    if (pgDataDir && fs.existsSync(pgDataDir)) {
      try {
        execFileSync(path.join(PG_BIN, "pg_ctl.exe"), ["-D", pgDataDir, "-m", "fast", "stop"], { stdio: "ignore" });
      } catch {
        // ignore
      }
      fs.rmSync(pgDataDir, { recursive: true, force: true });
    }
  });

  it("1. apply-all-migrations.mjs dry-run, apply (000001-000013), and verify-only succeed", () => {
    const dryOut = execFileSync(process.execPath, [RUNNER_SCRIPT, "--mode=dry-run"], { encoding: "utf8" });
    const dryJson = JSON.parse(dryOut) as { migrationCount: number };
    assert.equal(dryJson.migrationCount, 13);

    const adminUrl = `postgresql://postgres:postgres@127.0.0.1:${PORT}/${DB_NAME}`;
    const applyOut = execFileSync(
      process.execPath,
      [RUNNER_SCRIPT, "--mode=apply", `--database-url=${adminUrl}`],
      { encoding: "utf8" }
    );
    assert.ok(applyOut.includes("[APPLIED] 000013_auth_broker_tenant_and_anonymization"));
    assert.ok(applyOut.includes('"status": "VERIFIED"'));

    const verifyOut = execFileSync(
      process.execPath,
      [RUNNER_SCRIPT, "--mode=verify-only", `--database-url=${adminUrl}`],
      { encoding: "utf8" }
    );
    const verifyJson = JSON.parse(verifyOut) as {
      status: string;
      forceRlsTables: string;
      usingTruePolicies: number;
    };
    assert.equal(verifyJson.status, "VERIFIED");
    assert.equal(verifyJson.forceRlsTables, "61/61");
    assert.equal(verifyJson.usingTruePolicies, 0);
  });

  it("2. Concurrent load burst: 15 parallel logins + 30 parallel Nonce Broker bindings + 15 concurrent Socket.IO clients", async () => {
    execFileSync(
      path.join(PG_BIN, "psql.exe"),
      ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", DB_NAME, "-v", "ON_ERROR_STOP=1"],
      {
        input: `
          ALTER ROLE newtoz_auth_role WITH PASSWORD 'authpass';
          ALTER ROLE newtoz_broker_role WITH PASSWORD 'brokerpass';
          ALTER ROLE newtoz_user_role WITH PASSWORD 'userpass';
          SELECT security_internal.upsert_context_signing_key('${HMAC_KEY_ID}', convert_to('${HMAC_SECRET}', 'UTF8'));
        `,
        stdio: ["pipe", "ignore", "pipe"],
      }
    );

    adminPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("postgres", "postgres", 5) } } });
    authPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("newtoz_auth_role", "authpass", 10) } } });
    brokerPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("newtoz_broker_role", "brokerpass", 15) } } });
    userPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("newtoz_user_role", "userpass", 15) } } });

    const tenantId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    const email = "loadtest.student@newtoz.test";
    const password = "LoadTestPassword!123";

    await adminPrisma.$executeRaw`
      INSERT INTO public."Tenant" (id, name, slug, type, status, plan, created_at, updated_at)
      VALUES (${tenantId}::uuid, 'Load Test Studio', 'load-test-studio', 'SOLO_TUTOR', 'ACTIVE', 'FREE', NOW(), NOW())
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
          pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(${password}, 'UTF8')), 'base64'),
          security_internal.gen_salt('bf', 10)
        ),
        'Load',
        'Tester',
        'STUDENT',
        TRUE,
        TRUE,
        FALSE,
        1,
        NOW(),
        NOW()
      )
    `;

    const dedicatedAuth = new DedicatedAuthService({
      repository: new AuthInternalRepository(authPrisma),
      jwtSecret: JWT_SECRET,
      jwtIssuer: JWT_ISSUER,
      jwtAudience: JWT_AUDIENCE,
    });
    const broker = new NonceBrokerService({
      brokerPrisma,
      jwtSecret: JWT_SECRET,
      jwtIssuer: JWT_ISSUER,
      jwtAudience: JWT_AUDIENCE,
      hmacKeyId: HMAC_KEY_ID,
      hmacSecret: HMAC_SECRET,
    });

    // A. 15 concurrent logins (bcrypt + DB insert)
    const loginLatencies: number[] = [];
    const loginResults = await Promise.all(
      Array.from({ length: 15 }, async () => {
        const start = performance.now();
        const res = await dedicatedAuth.login({ email, password });
        loginLatencies.push(performance.now() - start);
        return res;
      })
    );
    assert.equal(loginResults.length, 15);
    const accessToken = loginResults[0].tokens.accessToken;

    // B. 30 concurrent Nonce Broker bindings
    const brokerLatencies: number[] = [];
    const bindResults = await Promise.all(
      Array.from({ length: 30 }, async (_, idx) => {
        const start = performance.now();
        const res = await broker.bindNonceForTransaction({
          token: accessToken,
          targetTxid: String(50000 + idx),
        });
        brokerLatencies.push(performance.now() - start);
        return res;
      })
    );
    assert.equal(bindResults.length, 30);
    assert.equal(new Set(bindResults.map((b) => b.nonce)).size, 30);

    // C. 15 concurrent Socket.IO clients (each verified via live Nonce Broker + PG17 FORCE RLS) receiving a broadcast
    httpServer = http.createServer();
    socketHub = new RealtimeSocketHub({
      httpServer,
      allowedOrigins: new Set(["http://localhost:3000"]),
      userPrisma,
      brokerClient: {
        bindNonce: (input: { token: string; targetTxid: string }) =>
          broker.bindNonceForTransaction(input),
      },
      jwtSecret: JWT_SECRET,
      jwtIssuer: JWT_ISSUER,
      jwtAudience: JWT_AUDIENCE,
    });
    await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", () => resolve()));
    const addr = httpServer.address() as { port: number };
    const wsUrl = `http://127.0.0.1:${addr.port}`;

    const receivedPromises: Array<Promise<unknown>> = [];
    await Promise.all(
      Array.from({ length: 15 }, () => {
        return new Promise<void>((resolve, reject) => {
          const client = socketClient(wsUrl, {
            transports: ["websocket"],
            reconnection: false,
            auth: { token: accessToken },
          });
          openSockets.push(client);
          receivedPromises.push(
            new Promise<unknown>((resMsg) => {
              client.once("notification:new", (payload) => resMsg(payload));
            })
          );
          client.once("connect", () => resolve());
          client.once("connect_error", (err) => reject(err));
        });
      })
    );

    socketHub.emitUserNotification(userId, {
      id: "load-burst-1",
      type: "ANNOUNCEMENT",
      title: "Live Broadcast",
      message: "Concurrent room fan-out check",
      createdAt: new Date().toISOString(),
    });
    const received = await Promise.all(receivedPromises);
    assert.equal(received.length, 15);

    loginLatencies.sort((a, b) => a - b);
    brokerLatencies.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        loadSmoke: "PASSED",
        concurrentLogins: 15,
        loginP95Ms: Math.round(percentile(loginLatencies, 95)),
        concurrentBrokerBindings: 30,
        brokerP95Ms: Math.round(percentile(brokerLatencies, 95)),
        concurrentSocketClientsDelivered: received.length,
      })
    );
  });
});
