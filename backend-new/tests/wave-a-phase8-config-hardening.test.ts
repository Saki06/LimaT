import assert from "node:assert/strict";
import test from "node:test";
import { loadApiConfig } from "../src/config/env";
import { loadWorkerConfig } from "../src/config/worker-env";

const JWT_SECRET = "wave-a8-jwt-secret-minimum-32-characters-ok";
const QUIZ_SECRET = "wave-a8-quiz-secret-minimum-32-characters-ok";
const AUTH_IPC_TOKEN = "wave-a8-auth-ipc-shared-token-32-chars-min";
const BROKER_IPC_TOKEN = "wave-a8-broker-ipc-shared-token-32-chars";
const OUTBOX_KEY_HEX = "a".repeat(64);

function baseWorkerEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "production",
    WORKER_DATABASE_URL: "postgresql://newtoz_worker_role:secret@127.0.0.1:55432/newtoz_phase22_test",
    REDIS_URL: "rediss://127.0.0.1:6379/0",
    OUTBOX_ENCRYPTION_KEY_HEX: OUTBOX_KEY_HEX,
    SMTP_HOST: "smtp.example.com",
    SMTP_FROM: "no-reply@example.com",
    APP_BASE_URL: "https://app.example.com",
    ...overrides,
  };
}

function baseApiProdEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://newtoz_user_role:secret@127.0.0.1:55432/newtoz_phase22_test",
    REDIS_ENABLED: "true",
    REDIS_URL: "rediss://redis.internal:6379/0",
    NONCE_BROKER_URL: "https://nonce-broker.internal:8443",
    NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_IPC_TOKEN,
    AUTH_SERVICE_URL: "https://auth-service.internal:4100",
    AUTH_SERVICE_SHARED_AUTH_TOKEN: AUTH_IPC_TOKEN,
    JWT_SECRET,
    QUIZ_ATTEMPT_SIGNING_SECRET: QUIZ_SECRET,
    ...overrides,
  };
}

test("A8.1 (A7-F1) — Worker DB role accepts only newtoz_worker_role and rejects all other roles & malformed URLs", () => {
  // Correct role accepted
  const valid = loadWorkerConfig(baseWorkerEnv());
  assert.ok(valid.WORKER_DATABASE_URL.includes("newtoz_worker_role"));

  // Disallowed roles rejected via URL username allowlist (not substring denylist)
  const disallowedRoles = [
    "postgres",
    "newtoz_auth_role",
    "newtoz_user_role",
    "newtoz_admin_role",
    "newtoz_superadmin_role",
    "newtoz_migrator",
    "newtoz_security_owner",
    "newtoz_auth_reg_owner",
    "custom_other_role",
  ];
  for (const role of disallowedRoles) {
    assert.throws(
      () =>
        loadWorkerConfig(
          baseWorkerEnv({
            WORKER_DATABASE_URL: `postgresql://${role}:secret@127.0.0.1:55432/newtoz_phase22_test`,
          })
        ),
      /newtoz_worker_role/,
      `Expected worker config to reject role ${role}`
    );
  }

  // Substring trick in password/db name with wrong username must still be rejected
  assert.throws(
    () =>
      loadWorkerConfig(
        baseWorkerEnv({
          WORKER_DATABASE_URL: "postgresql://postgres:newtoz_worker_role@127.0.0.1:55432/newtoz_worker_role",
        })
      ),
    /newtoz_worker_role/
  );

  // Empty username & malformed URLs fail closed
  assert.throws(
    () => loadWorkerConfig(baseWorkerEnv({ WORKER_DATABASE_URL: "postgresql://127.0.0.1:55432/newtoz_phase22_test" })),
    /newtoz_worker_role/
  );
  assert.throws(
    () => loadWorkerConfig(baseWorkerEnv({ WORKER_DATABASE_URL: "not-a-valid-url" })),
    /valid PostgreSQL connection URL/
  );
  assert.throws(
    () => loadWorkerConfig(baseWorkerEnv({ WORKER_DATABASE_URL: "http://newtoz_worker_role@127.0.0.1:55432/db" })),
    /postgresql:\/\/ or postgres:\/\//
  );
});

test("A8.2 (A7-F2) — API DB role accepts only newtoz_user_role and rejects postgres, worker, auth, privileged roles & malformed URLs", () => {
  // Correct role accepted
  const valid = loadApiConfig(baseApiProdEnv());
  assert.ok(valid.DATABASE_URL.includes("newtoz_user_role"));

  const disallowedRoles = [
    "postgres",
    "newtoz_worker_role",
    "newtoz_auth_role",
    "newtoz_admin_role",
    "newtoz_superadmin_role",
    "newtoz_migrator",
    "newtoz_security_owner",
    "newtoz_broker_role",
    "newtoz_auth_reg_owner",
  ];
  for (const role of disallowedRoles) {
    assert.throws(
      () =>
        loadApiConfig(
          baseApiProdEnv({
            DATABASE_URL: `postgresql://${role}:secret@127.0.0.1:55432/newtoz_phase22_test`,
          })
        ),
      /newtoz_user_role/,
      `Expected api config to reject role ${role}`
    );
  }

  // Substring trick in password/db name with wrong username must still be rejected
  assert.throws(
    () =>
      loadApiConfig(
        baseApiProdEnv({
          DATABASE_URL: "postgresql://postgres:newtoz_user_role@127.0.0.1:55432/newtoz_user_role",
        })
      ),
    /newtoz_user_role/
  );

  // Empty username & malformed URLs fail closed
  assert.throws(
    () => loadApiConfig(baseApiProdEnv({ DATABASE_URL: "postgresql://127.0.0.1:55432/newtoz_phase22_test" })),
    /newtoz_user_role/
  );
  assert.throws(
    () => loadApiConfig(baseApiProdEnv({ DATABASE_URL: "://broken-url" })),
    /valid PostgreSQL connection URL/
  );
  assert.throws(
    () => loadApiConfig(baseApiProdEnv({ DATABASE_URL: "mysql://newtoz_user_role@127.0.0.1:3306/db" })),
    /postgresql:\/\/ or postgres:\/\//
  );
});

test("A8.3 (A7-F3) — Production API startup enforces Nonce Broker IPC credentials (shared token OR complete mTLS)", () => {
  // Shared token accepted in production
  const withToken = loadApiConfig(baseApiProdEnv());
  assert.equal(withToken.NONCE_BROKER_SHARED_AUTH_TOKEN, BROKER_IPC_TOKEN);

  // Complete mTLS (all 3 cert paths, no shared token) accepted in production
  const withMtls = loadApiConfig(
    baseApiProdEnv({
      NONCE_BROKER_SHARED_AUTH_TOKEN: undefined,
      NONCE_BROKER_CA_CERT_PATH: "/etc/certs/broker-ca.pem",
      NONCE_BROKER_CLIENT_CERT_PATH: "/etc/certs/api-client.pem",
      NONCE_BROKER_CLIENT_KEY_PATH: "/etc/certs/api-client.key",
    })
  );
  assert.equal(withMtls.NONCE_BROKER_CA_CERT_PATH, "/etc/certs/broker-ca.pem");
  assert.equal(withMtls.NONCE_BROKER_CLIENT_CERT_PATH, "/etc/certs/api-client.pem");
  assert.equal(withMtls.NONCE_BROKER_CLIENT_KEY_PATH, "/etc/certs/api-client.key");

  // Missing both shared token and mTLS rejected in production
  assert.throws(
    () =>
      loadApiConfig(
        baseApiProdEnv({
          NONCE_BROKER_SHARED_AUTH_TOKEN: undefined,
        })
      ),
    /NONCE_BROKER_SHARED_AUTH_TOKEN or mTLS/
  );

  // Incomplete mTLS rejected (1 of 3 or 2 of 3 paths)
  assert.throws(
    () =>
      loadApiConfig(
        baseApiProdEnv({
          NONCE_BROKER_SHARED_AUTH_TOKEN: undefined,
          NONCE_BROKER_CA_CERT_PATH: "/etc/certs/broker-ca.pem",
        })
      ),
    /must all be set together/
  );
  assert.throws(
    () =>
      loadApiConfig(
        baseApiProdEnv({
          NONCE_BROKER_SHARED_AUTH_TOKEN: undefined,
          NONCE_BROKER_CA_CERT_PATH: "/etc/certs/broker-ca.pem",
          NONCE_BROKER_CLIENT_CERT_PATH: "/etc/certs/api-client.pem",
        })
      ),
    /must all be set together/
  );

  // Invalid short shared token (< 16 chars) rejected
  assert.throws(
    () =>
      loadApiConfig(
        baseApiProdEnv({
          NONCE_BROKER_SHARED_AUTH_TOKEN: "too-short",
        })
      ),
    /NONCE_BROKER_SHARED_AUTH_TOKEN/
  );

  // Incomplete mTLS also rejected in non-production environments
  assert.throws(
    () =>
      loadApiConfig({
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://newtoz_user_role@127.0.0.1:55432/newtoz_phase22_test",
        NONCE_BROKER_URL: "http://127.0.0.1:8443",
        NONCE_BROKER_CA_CERT_PATH: "/etc/certs/broker-ca.pem",
        JWT_SECRET,
      }),
    /must all be set together/
  );
});
