import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import request from "supertest";
import { Role } from "../generated/prisma-client";
import { AdminController } from "../src/modules/admin/admin.controller";
import { createAdminRouter, createSuperAdminRouter } from "../src/modules/admin/admin.routes";
import { AdminRepository } from "../src/modules/admin/admin.repository";
import { AdminService } from "../src/modules/admin/admin.service";
import { FilesController } from "../src/modules/files/files.controller";
import { FilesRepository } from "../src/modules/files/files.repository";
import { createFilesRouter } from "../src/modules/files/files.routes";
import { FilesService } from "../src/modules/files/files.service";
import { StubPrivateStorageAdapter } from "../src/modules/files/storage.adapter";
import { SportsController } from "../src/modules/sports/sports.controller";
import { SportsRepository } from "../src/modules/sports/sports.repository";
import { createSportsRouter } from "../src/modules/sports/sports.routes";
import { SportsService } from "../src/modules/sports/sports.service";
import { errorHandlerMiddleware } from "../src/middleware/error-handler";

function makeAuthMiddleware(role: Role, userId = "00000000-0000-4000-8000-000000000099", tenantId: string | null = "00000000-0000-4000-8000-000000000003") {
  return (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.auth = { userId, role, tenantId, tokenVersion: 1, rawToken: "test-token" };
    next();
  };
}

test("Phase 1-F: AdminController fails closed (503) when adminPrisma is missing even if superAdminPrisma is provided", async () => {
  const fakeSuperAdminDb = {} as never;
  const controller = new AdminController(
    new AdminService(new AdminRepository()),
    undefined,
    fakeSuperAdminDb
  );
  const app = express();
  app.use(express.json());
  app.use("/api/v1/admin", createAdminRouter(controller, makeAuthMiddleware(Role.ADMIN)));
  app.use(errorHandlerMiddleware);

  const res = await request(app).get("/api/v1/admin/overview");
  assert.equal(res.status, 503);
  assert.equal(res.body.code, "ADMIN_ROLE_NOT_CONFIGURED");
});

test("Phase 1-E: FilesController fails closed (503) for ADMIN when adminPrisma is missing even if superAdminPrisma is provided", async () => {
  const filesService = new FilesService(new FilesRepository(), new StubPrivateStorageAdapter("test-bucket", "ap-south-1"), undefined);
  const fakeSuperAdminDb = {} as never;
  const controller = new FilesController(filesService, undefined, undefined, fakeSuperAdminDb);

  const verifiedActorShouldNotRun = (_req: express.Request, _res: express.Response, next: express.NextFunction) => {
    next(new Error("verifiedActorMiddleware should not run for ADMIN"));
  };

  const app = express();
  app.use(express.json());
  app.use("/api/v1/files", createFilesRouter(controller, makeAuthMiddleware(Role.ADMIN), verifiedActorShouldNotRun));
  app.use(errorHandlerMiddleware);

  const res = await request(app).get("/api/v1/files/00000000-0000-4000-8000-000000000111/presign-download");
  assert.equal(res.status, 503);
  assert.equal(res.body.code, "ADMIN_ROLE_NOT_CONFIGURED");
});

test("Phase 1-E: FilesRepository enforces least-privilege scope for ADMIN/SUPER_ADMIN (own uploads or payment slips only)", async () => {
  let capturedWhere: unknown = null;
  const fakeTx = {
    fileAsset: {
      findFirst: async (args: { where: unknown }) => {
        capturedWhere = args.where;
        return null;
      },
    },
  } as never;

  const repo = new FilesRepository();
  await repo.findAccessibleByActor(fakeTx, "00000000-0000-4000-8000-000000000222", {
    userId: "00000000-0000-4000-8000-000000000099",
    role: Role.SUPER_ADMIN,
    verifiedTenantId: "00000000-0000-4000-8000-000000000003",
  });

  const whereObj = capturedWhere as { OR?: Array<Record<string, unknown>> };
  assert.ok(Array.isArray(whereObj.OR), "SUPER_ADMIN file download must enforce explicit OR least-privilege filter");
  assert.equal(whereObj.OR?.length, 2);
  assert.deepEqual(whereObj.OR?.[0], { uploaderId: "00000000-0000-4000-8000-000000000099" });
  assert.deepEqual(whereObj.OR?.[1], {
    category: {
      in: ["SAAS_PAYMENT_EVIDENCE", "SPORTS_PAYMENT_EVIDENCE", "PACKAGE_PAYMENT_EVIDENCE"],
    },
  });
});

test("Phase 1-D: PATCH /api/v1/super-admin/profile rejects unauthorized avatarFileAssetId and unknown fields", async () => {
  const fakeSuperAdminDb = {
    fileAsset: {
      findFirst: async () => null,
    },
  } as never;
  const controller = new AdminController(
    new AdminService(new AdminRepository()),
    undefined,
    fakeSuperAdminDb
  );

  const app = express();
  app.use(express.json());
  app.use("/api/v1/super-admin", createSuperAdminRouter(controller, makeAuthMiddleware(Role.SUPER_ADMIN)));
  app.use(errorHandlerMiddleware);

  // Unknown field rejected by .strict()
  const badFieldRes = await request(app)
    .patch("/api/v1/super-admin/profile")
    .send({ title: "Chief Admin", unexpectedField: "nope" });
  assert.equal(badFieldRes.status, 400);

  // Unowned avatarFileAssetId rejected with 403
  const unownedAvatarRes = await request(app)
    .patch("/api/v1/super-admin/profile")
    .send({ avatarFileAssetId: "00000000-0000-4000-8000-000000000333" });
  assert.equal(unownedAvatarRes.status, 403);
  assert.equal(unownedAvatarRes.body.code, "AVATAR_FILE_UNAUTHORIZED");
});

test("Phase 1-A: Sports student-only routes enforce requireRoles(STUDENT) BEFORE verifiedActorMiddleware", async () => {
  let verifiedActorCalled = false;
  const spyVerifiedActor = (_req: express.Request, _res: express.Response, next: express.NextFunction) => {
    verifiedActorCalled = true;
    next();
  };
  const controller = new SportsController(new SportsService(new SportsRepository()), {} as never, undefined);

  const app = express();
  app.use(express.json());
  app.use("/api/v1/sports", createSportsRouter(controller, makeAuthMiddleware(Role.TEACHER), spyVerifiedActor));
  app.use(errorHandlerMiddleware);

  const res = await request(app).get("/api/v1/sports/registrations/me");
  assert.equal(res.status, 403);
  assert.equal(verifiedActorCalled, false, "verifiedActorMiddleware must NOT run for unauthorized role");
});
