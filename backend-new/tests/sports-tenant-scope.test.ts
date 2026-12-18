import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import request from "supertest";
import { Role } from "../generated/prisma-client";
import { AppError } from "../src/common/errors/app-error";
import { errorHandlerMiddleware } from "../src/middleware/error-handler";
import { SportsController } from "../src/modules/sports/sports.controller";
import { SportsRepository } from "../src/modules/sports/sports.repository";
import { createSportsRouter } from "../src/modules/sports/sports.routes";
import { SportsService } from "../src/modules/sports/sports.service";

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const TENANT_DELETED = "33333333-3333-4333-8333-333333333333";
const TENANT_NONEXISTENT = "44444444-4444-4444-8444-444444444444";
const PLATFORM_COMMON_ID = "00000000-0000-4000-8000-000000000003";
const ACTOR_USER_ID = "99999999-9999-4999-8999-999999999999";

interface TenantRow {
  id: string;
  type: "PLATFORM_COMMON" | "SOLO_TUTOR" | "SCHOOL";
  status: "ACTIVE" | "SUSPENDED" | "ARCHIVED";
  deletedAt: Date | null;
}

const CREATE_ENDPOINTS: Array<{
  name: string;
  path: string;
  basePayload: Record<string, unknown>;
}> = [
  {
    name: "Disciplines",
    path: "/api/v1/sports/disciplines",
    basePayload: {
      name: "Athletics Track",
      category: "Track & Field",
      description: "Track discipline",
      iconName: "Trophy",
      isTeamSport: false,
    },
  },
  {
    name: "Events",
    path: "/api/v1/sports/events",
    basePayload: {
      title: "100m Sprint Championship",
      sportType: "Athletics",
      venue: "Sugathadasa Stadium",
      startDate: "2026-12-20T08:00:00.000Z",
      feeLkr: 500,
      isTeamSport: false,
    },
  },
  {
    name: "Teams",
    path: "/api/v1/sports/teams",
    basePayload: {
      sportName: "Cricket",
      name: "Jaffna Falcons XI",
      coachName: "Coach Kumar",
      trainingSchedule: "Mon/Wed 4PM",
    },
  },
  {
    name: "Tournaments",
    path: "/api/v1/sports/tournaments",
    basePayload: {
      name: "National Schools Cup",
      sportName: "Football",
      category: "U-19",
      format: "Knockout",
      startDate: "2026-12-20T08:00:00.000Z",
      endDate: "2026-12-25T18:00:00.000Z",
      venue: "Colombo Racecourse",
      organizer: "Newtoz Athletics",
      trophyTitle: "Champions Trophy",
      description: "Annual national schools tournament",
    },
  },
  {
    name: "Fixtures",
    path: "/api/v1/sports/fixtures",
    basePayload: {
      sportName: "Football",
      homeTeam: "Jaffna Falcons",
      awayTeam: "Colombo Lions",
      competitionName: "National Schools Cup",
      startTime: "2026-12-21T15:00:00.000Z",
      venue: "Colombo Racecourse",
    },
  },
];

function createMockAdminPrisma(tenants: TenantRow[], capturedTenantIds: string[]) {
  const captureCreate = (entityName: string) => async (args: { data: { tenantId: string } }) => {
    capturedTenantIds.push(args.data.tenantId);
    return {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      entityName,
      ...args.data,
    };
  };

  return {
    tenant: {
      findFirst: async (args: {
        where: { id?: string; type?: string; status?: string; deletedAt?: null };
      }) => {
        const found = tenants.find((t) => {
          if (args.where.id !== undefined && t.id !== args.where.id) return false;
          if (args.where.type !== undefined && t.type !== args.where.type) return false;
          if (args.where.status !== undefined && t.status !== args.where.status) return false;
          if (args.where.deletedAt === null && t.deletedAt !== null) return false;
          return true;
        });
        return found ? { id: found.id, status: found.status } : null;
      },
    },
    sportsDiscipline: { create: captureCreate("discipline") },
    sportsEvent: { create: captureCreate("event") },
    sportsTeam: { create: captureCreate("team") },
    sportsTournament: { create: captureCreate("tournament") },
    sportsFixture: { create: captureCreate("fixture") },
  } as never;
}

function buildTestApp(options: {
  actor: { role: Role; tenantId: string | null } | null;
  tenants?: TenantRow[];
  capturedTenantIds?: string[];
}) {
  const defaultTenants: TenantRow[] = [
    { id: PLATFORM_COMMON_ID, type: "PLATFORM_COMMON", status: "ACTIVE", deletedAt: null },
    { id: TENANT_A, type: "SCHOOL", status: "ACTIVE", deletedAt: null },
    { id: TENANT_B, type: "SCHOOL", status: "ACTIVE", deletedAt: null },
    { id: TENANT_DELETED, type: "SCHOOL", status: "ARCHIVED", deletedAt: new Date("2026-01-01T00:00:00.000Z") },
  ];
  const tenants = options.tenants ?? defaultTenants;
  const captured = options.capturedTenantIds ?? [];
  const adminPrisma = createMockAdminPrisma(tenants, captured);
  const controller = new SportsController(
    new SportsService(new SportsRepository()),
    {} as never,
    adminPrisma
  );

  const authMiddleware: express.RequestHandler = (req, _res, next) => {
    if (!options.actor) {
      next(AppError.unauthorized("Authentication required", "UNAUTHORIZED"));
      return;
    }
    req.auth = {
      userId: ACTOR_USER_ID,
      role: options.actor.role,
      tenantId: options.actor.tenantId,
      tokenVersion: 1,
      rawToken: "test-token",
    };
    next();
  };

  const noopVerifiedActor: express.RequestHandler = (_req, _res, next) => next();

  const app = express();
  app.use(express.json());
  app.use("/api/v1/sports", createSportsRouter(controller, authMiddleware, noopVerifiedActor));
  app.use(errorHandlerMiddleware);
  return { app, captured };
}

test("1. Tenant ADMIN omits tenantId -> JWT tenant is used across all 5 endpoints", async () => {
  for (const ep of CREATE_ENDPOINTS) {
    const captured: string[] = [];
    const { app } = buildTestApp({ actor: { role: Role.ADMIN, tenantId: TENANT_A }, capturedTenantIds: captured });
    const res = await request(app).post(ep.path).send(ep.basePayload);
    assert.equal(res.status, 201, `${ep.name} should succeed with 201`);
    assert.deepEqual(captured, [TENANT_A], `${ep.name} must resolve to JWT TENANT_A`);
  }
});

test("2. Tenant ADMIN supplies their own tenantId -> accepted across all 5 endpoints", async () => {
  for (const ep of CREATE_ENDPOINTS) {
    const captured: string[] = [];
    const { app } = buildTestApp({ actor: { role: Role.ADMIN, tenantId: TENANT_A }, capturedTenantIds: captured });
    const res = await request(app).post(ep.path).send({ ...ep.basePayload, tenantId: TENANT_A });
    assert.equal(res.status, 201, `${ep.name} should succeed with 201`);
    assert.deepEqual(captured, [TENANT_A], `${ep.name} must persist under TENANT_A`);
  }
});

test("3. Tenant ADMIN supplies a foreign tenantId -> HTTP 403 FORBIDDEN_TENANT_SCOPE across all 5 endpoints", async () => {
  for (const ep of CREATE_ENDPOINTS) {
    const captured: string[] = [];
    const { app } = buildTestApp({ actor: { role: Role.ADMIN, tenantId: TENANT_A }, capturedTenantIds: captured });
    const res = await request(app).post(ep.path).send({ ...ep.basePayload, tenantId: TENANT_B });
    assert.equal(res.status, 403, `${ep.name} must reject foreign tenantId with 403`);
    assert.equal(res.body.code, "FORBIDDEN_TENANT_SCOPE");
    assert.equal(captured.length, 0, `${ep.name} must not write to DB`);
  }
});

test("4. Tenant ADMIN supplies PLATFORM_COMMON tenantId -> HTTP 403 unless JWT is bound to PLATFORM_COMMON", async () => {
  for (const ep of CREATE_ENDPOINTS) {
    // Tenant A admin rejected
    const capturedDenied: string[] = [];
    const { app: appA } = buildTestApp({
      actor: { role: Role.ADMIN, tenantId: TENANT_A },
      capturedTenantIds: capturedDenied,
    });
    const deniedRes = await request(appA).post(ep.path).send({ ...ep.basePayload, tenantId: PLATFORM_COMMON_ID });
    assert.equal(deniedRes.status, 403, `${ep.name} must reject PLATFORM_COMMON for Tenant A admin`);
    assert.equal(deniedRes.body.code, "FORBIDDEN_TENANT_SCOPE");
    assert.equal(capturedDenied.length, 0);

    // Central Admin bound to PLATFORM_COMMON accepted
    const capturedAllowed: string[] = [];
    const { app: appCommon } = buildTestApp({
      actor: { role: Role.ADMIN, tenantId: PLATFORM_COMMON_ID },
      capturedTenantIds: capturedAllowed,
    });
    const allowedRes = await request(appCommon).post(ep.path).send({ ...ep.basePayload, tenantId: PLATFORM_COMMON_ID });
    assert.equal(allowedRes.status, 201, `${ep.name} must allow PLATFORM_COMMON for PLATFORM_COMMON-bound admin`);
    assert.deepEqual(capturedAllowed, [PLATFORM_COMMON_ID]);
  }
});

test("5. Tenant ADMIN with no JWT tenantId -> fails closed with HTTP 403 TENANT_CONTEXT_MISSING across all 5 endpoints", async () => {
  for (const ep of CREATE_ENDPOINTS) {
    const captured: string[] = [];
    const { app } = buildTestApp({ actor: { role: Role.ADMIN, tenantId: null }, capturedTenantIds: captured });
    const res = await request(app).post(ep.path).send(ep.basePayload);
    assert.equal(res.status, 403, `${ep.name} must fail closed for ADMIN without tenantId`);
    assert.equal(res.body.code, "TENANT_CONTEXT_MISSING");
    assert.equal(captured.length, 0);
  }
});

test("6. SUPER_ADMIN supplies an existing active tenant -> accepted across all 5 endpoints", async () => {
  for (const ep of CREATE_ENDPOINTS) {
    const captured: string[] = [];
    const { app } = buildTestApp({ actor: { role: Role.SUPER_ADMIN, tenantId: null }, capturedTenantIds: captured });
    const res = await request(app).post(ep.path).send({ ...ep.basePayload, tenantId: TENANT_B });
    assert.equal(res.status, 201, `${ep.name} must allow SUPER_ADMIN targeting active TENANT_B`);
    assert.deepEqual(captured, [TENANT_B]);
  }
});

test("7. SUPER_ADMIN supplies a nonexistent tenant -> rejected with HTTP 404 TENANT_NOT_FOUND across all 5 endpoints", async () => {
  for (const ep of CREATE_ENDPOINTS) {
    const captured: string[] = [];
    const { app } = buildTestApp({ actor: { role: Role.SUPER_ADMIN, tenantId: null }, capturedTenantIds: captured });
    const res = await request(app).post(ep.path).send({ ...ep.basePayload, tenantId: TENANT_NONEXISTENT });
    assert.equal(res.status, 404, `${ep.name} must reject nonexistent tenant`);
    assert.equal(res.body.code, "TENANT_NOT_FOUND");
    assert.equal(captured.length, 0);
  }
});

test("8. SUPER_ADMIN supplies a soft-deleted tenant -> rejected with HTTP 404 TENANT_NOT_FOUND across all 5 endpoints", async () => {
  for (const ep of CREATE_ENDPOINTS) {
    const captured: string[] = [];
    const { app } = buildTestApp({ actor: { role: Role.SUPER_ADMIN, tenantId: null }, capturedTenantIds: captured });
    const res = await request(app).post(ep.path).send({ ...ep.basePayload, tenantId: TENANT_DELETED });
    assert.equal(res.status, 404, `${ep.name} must reject soft-deleted tenant`);
    assert.equal(res.body.code, "TENANT_NOT_FOUND");
    assert.equal(captured.length, 0);
  }
});

test("9. SUPER_ADMIN omits tenantId and has no JWT tenant -> active PLATFORM_COMMON is resolved across all 5 endpoints", async () => {
  for (const ep of CREATE_ENDPOINTS) {
    const captured: string[] = [];
    const { app } = buildTestApp({ actor: { role: Role.SUPER_ADMIN, tenantId: null }, capturedTenantIds: captured });
    const res = await request(app).post(ep.path).send(ep.basePayload);
    assert.equal(res.status, 201, `${ep.name} must resolve PLATFORM_COMMON for SUPER_ADMIN`);
    assert.deepEqual(captured, [PLATFORM_COMMON_ID]);
  }
});

test("10. Active PLATFORM_COMMON is missing -> SUPER_ADMIN fails closed with HTTP 400 TENANT_CONTEXT_MISSING across all 5 endpoints", async () => {
  for (const ep of CREATE_ENDPOINTS) {
    const captured: string[] = [];
    const { app } = buildTestApp({
      actor: { role: Role.SUPER_ADMIN, tenantId: null },
      tenants: [{ id: TENANT_A, type: "SCHOOL", status: "ACTIVE", deletedAt: null }],
      capturedTenantIds: captured,
    });
    const res = await request(app).post(ep.path).send(ep.basePayload);
    assert.equal(res.status, 400, `${ep.name} must fail closed when PLATFORM_COMMON is missing`);
    assert.equal(res.body.code, "TENANT_CONTEXT_MISSING");
    assert.equal(captured.length, 0);
  }
});

test("11. STUDENT, TEACHER and PARENT are rejected with HTTP 403 FORBIDDEN_ROLE across all 5 endpoints", async () => {
  for (const role of [Role.STUDENT, Role.TEACHER, Role.PARENT]) {
    for (const ep of CREATE_ENDPOINTS) {
      const captured: string[] = [];
      const { app } = buildTestApp({ actor: { role, tenantId: TENANT_A }, capturedTenantIds: captured });
      const res = await request(app).post(ep.path).send(ep.basePayload);
      assert.equal(res.status, 403, `${role} must be rejected on ${ep.name}`);
      assert.equal(res.body.code, "FORBIDDEN_ROLE");
      assert.equal(captured.length, 0);
    }
  }
});

test("12. Unauthenticated requests are rejected with HTTP 401 UNAUTHORIZED across all 5 endpoints", async () => {
  for (const ep of CREATE_ENDPOINTS) {
    const captured: string[] = [];
    const { app } = buildTestApp({ actor: null, capturedTenantIds: captured });
    const res = await request(app).post(ep.path).send(ep.basePayload);
    assert.equal(res.status, 401, `Unauthenticated request must be rejected on ${ep.name}`);
    assert.equal(res.body.code, "UNAUTHORIZED");
    assert.equal(captured.length, 0);
  }
});
