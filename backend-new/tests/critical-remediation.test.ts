import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import { Role } from "../generated/prisma-client";
import { AdminService, SAAS_PLANS } from "../src/modules/admin/admin.service";
import { AdminController } from "../src/modules/admin/admin.controller";
import { createSaasSubscriptionsRouter, createSuperAdminRouter } from "../src/modules/admin/admin.routes";
import {
  attachSubscriptionSlipSchema,
  updatePlatformBankDetailsSchema,
} from "../src/modules/admin/admin.schemas";
import { SportsService } from "../src/modules/sports/sports.service";
import { attachSportsPaymentSlipSchema } from "../src/modules/sports/sports.schemas";

const testErrorHandler: express.ErrorRequestHandler = (err, _req, res, _next) => {
  const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
  res.status(status).json({ success: false, code: err?.code ?? "INTERNAL_ERROR", message: err?.message ?? "Error" });
};

function makeFakeAuth(role: Role, userId = "11111111-1111-4111-8111-111111111111", tenantId = "22222222-2222-4222-8222-222222222222") {
  return (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.auth = {
      userId,
      role,
      tenantId,
      email: "test@newtoz.lk",
    } as never;
    req.verifiedTenantId = tenantId;
    req.runVerifiedTx = async (fn) => fn({} as never, {} as never);
    next();
  };
}

test("CRIT-07: SAAS_PLANS exposes real pricing and attachSubscriptionSlip enforces ownership/workspace", async () => {
  assert.equal(SAAS_PLANS.find((p) => p.planCode === "SOLO_STARTER")?.monthlyLkr, 2500);
  assert.equal(SAAS_PLANS.find((p) => p.planCode === "SOLO_PRO")?.monthlyLkr, 5500);
  assert.equal(SAAS_PLANS.find((p) => p.planCode === "SOLO_STUDIO")?.monthlyLkr, 12000);

  const valid = attachSubscriptionSlipSchema.safeParse({
    slipFileAssetId: "33333333-3333-4333-8333-333333333333",
  });
  assert.equal(valid.success, true);

  const invalid = attachSubscriptionSlipSchema.safeParse({
    slipFileAssetId: "not-a-uuid",
  });
  assert.equal(invalid.success, false);

  const mockRepo = {
    attachSubscriptionSlip: async (_tx: unknown, subId: string, tenantId: string, slipId: string) =>
      tenantId === "tenant-owner" ? { id: subId, tenantId, slipFileAssetId: slipId } : null,
  };
  const service = new AdminService(mockRepo as never);

  const ok = await service.attachSubscriptionSlip({} as never, "sub-1", "tenant-owner", {
    slipFileAssetId: "33333333-3333-4333-8333-333333333333",
  });
  assert.equal(ok.slipFileAssetId, "33333333-3333-4333-8333-333333333333");

  await assert.rejects(
    () =>
      service.attachSubscriptionSlip({} as never, "sub-1", "tenant-other", {
        slipFileAssetId: "33333333-3333-4333-8333-333333333333",
      }),
    (err: { code?: string }) => err.code === "SAAS_SLIP_ATTACH_FAILED"
  );
});

test("CRIT-09: Super Admin billing bank details endpoint enforces strict RBAC (denies TEACHER/STUDENT/ADMIN)", async () => {
  const validBank = updatePlatformBankDetailsSchema.safeParse({
    bankName: "Bank of Ceylon",
    accountName: "Newtoz Education",
    accountNumber: "0011223344",
    branch: "Colombo Main",
  });
  assert.equal(validBank.success, true);

  const mockRepo = {
    getPlatformBankDetails: async () => ({
      bankName: "Bank of Ceylon",
      accountName: "Newtoz Education",
      accountNumber: "0011223344",
      branch: "Colombo Main",
      branchCode: "001",
    }),
    updatePlatformBankDetails: async (_db: unknown, input: Record<string, unknown>) => input,
  };
  const service = new AdminService(mockRepo as never);
  const controller = new AdminController(service, {} as never, {} as never);

  // TEACHER cannot PATCH /super-admin/billing/bank-details (403)
  const appTeacher = express();
  appTeacher.use(express.json());
  appTeacher.use("/super-admin", createSuperAdminRouter(controller, makeFakeAuth(Role.TEACHER)));
  appTeacher.use(testErrorHandler);
  const resTeacherPatch = await request(appTeacher)
    .patch("/super-admin/billing/bank-details")
    .send({
      bankName: "BOC",
      accountName: "Newtoz",
      accountNumber: "123456",
      branch: "Jaffna",
    });
  assert.equal(resTeacherPatch.status, 403);

  // SUPER_ADMIN can PATCH /super-admin/billing/bank-details (200)
  const appSuper = express();
  appSuper.use(express.json());
  appSuper.use("/super-admin", createSuperAdminRouter(controller, makeFakeAuth(Role.SUPER_ADMIN)));
  appSuper.use(testErrorHandler);
  const resSuperPatch = await request(appSuper)
    .patch("/super-admin/billing/bank-details")
    .send({
      bankName: "BOC",
      accountName: "Newtoz",
      accountNumber: "123456",
      branch: "Jaffna",
    });
  assert.equal(resSuperPatch.status, 200);
  assert.equal(resSuperPatch.body.data.bankName, "BOC");

  // STUDENT cannot GET /saas-subscriptions/bank-details (403)
  const appStudent = express();
  appStudent.use(
    "/saas-subscriptions",
    createSaasSubscriptionsRouter(controller, makeFakeAuth(Role.STUDENT), (_req, _res, next) => next())
  );
  appStudent.use(testErrorHandler);
  const resStudentGet = await request(appStudent).get("/saas-subscriptions/bank-details");
  assert.equal(resStudentGet.status, 403);

  // TEACHER can GET /saas-subscriptions/bank-details (200)
  const appTeacherRead = express();
  appTeacherRead.use(
    "/saas-subscriptions",
    createSaasSubscriptionsRouter(controller, makeFakeAuth(Role.TEACHER), (_req, _res, next) => next())
  );
  appTeacherRead.use(testErrorHandler);
  const resTeacherGet = await request(appTeacherRead).get("/saas-subscriptions/bank-details");
  assert.equal(resTeacherGet.status, 200);
  assert.equal(resTeacherGet.body.data.accountNumber, "0011223344");
});

test("CRIT-13: Sports payment listing & slip attachment enforce student ownership", async () => {
  const validSlip = attachSportsPaymentSlipSchema.safeParse({
    slipFileAssetId: "44444444-4444-4444-8444-444444444444",
    bankRefNo: "BOC-99881",
  });
  assert.equal(validSlip.success, true);

  const mockRepo = {
    findRegistrationById: async (_tx: unknown, regId: string) =>
      regId === "reg-1" ? { id: "reg-1", userId: "student-a", tenantId: "tenant-1" } : null,
    listPaymentsForRegistration: async () => [{ id: "pay-1", amount: 500, status: "SUBMITTED" }],
    attachPaymentSlip: async (_tx: unknown, paymentId: string, userId: string, slipId: string) =>
      userId === "student-a" ? { id: paymentId, slipFileAssetId: slipId, status: "SUBMITTED" } : null,
  };
  const service = new SportsService(mockRepo as never);

  // Owner student can list payments
  const ownPayments = await service.listPaymentsForStudentRegistration({} as never, "student-a", "reg-1");
  assert.equal(ownPayments.length, 1);

  // Another student is blocked with SPORTS_REGISTRATION_NOT_FOUND
  await assert.rejects(
    () => service.listPaymentsForStudentRegistration({} as never, "student-b", "reg-1"),
    (err: { code?: string }) => err.code === "SPORTS_REGISTRATION_NOT_FOUND"
  );

  // Another student cannot attach slip to Student A's payment
  await assert.rejects(
    () =>
      service.attachPaymentSlip({} as never, "student-b", "pay-1", {
        slipFileAssetId: "44444444-4444-4444-8444-444444444444",
      }),
    (err: { code?: string }) => err.code === "SPORTS_PAYMENT_SLIP_ATTACH_FAILED"
  );
});
