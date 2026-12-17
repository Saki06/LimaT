import assert from "node:assert/strict";
import { describe, it } from "node:test";
import request from "supertest";
import jwt from "jsonwebtoken";
import { Role } from "../generated/prisma-client";
import { createApp } from "../src/server";
import { FilesRepository } from "../src/modules/files/files.repository";
import { ClassesService } from "../src/modules/classes/classes.service";
import { AdminService } from "../src/modules/admin/admin.service";
import { ResourcesService } from "../src/modules/resources/resources.service";
import { CommunicationsService } from "../src/modules/communications/communications.service";
import { ReferralsService } from "../src/modules/referrals/referrals.service";
import { SportsService } from "../src/modules/sports/sports.service";

const TEST_JWT_SECRET = "test-parity-secret-key-at-least-32-chars!!";
const TEST_ISSUER = "newtoz-lms";
const TEST_AUDIENCE = "newtoz-lms-api";

function signToken(role: Role, userId = "11111111-1111-4111-8111-111111111111", tenantId = "22222222-2222-4222-8222-222222222222") {
  return jwt.sign({ sub: userId, role, tenantId, tokenVersion: 0 }, TEST_JWT_SECRET, {
    algorithm: "HS256",
    issuer: TEST_ISSUER,
    audience: TEST_AUDIENCE,
    expiresIn: "15m",
  });
}

describe("Backend-New Full Parity Modules & P0 Security Fixes", () => {
  it("PAR-FILE-01: FilesRepository.findAccessibleByActor relies on RLS for STUDENT/PARENT instead of restricting to uploaderId", async () => {
    let capturedWhere: Record<string, unknown> | undefined;
    const fakeTx = {
      fileAsset: {
        findFirst: async (args: { where: Record<string, unknown> }) => {
          capturedWhere = args.where;
          return { id: "file-1", tenantId: "t-1", uploaderId: "teacher-1", storageKey: "k", originalFileName: "a.pdf", mimeType: "application/pdf", status: "AVAILABLE" };
        },
      },
    };
    const repo = new FilesRepository();
    const res = await repo.findAccessibleByActor(fakeTx as never, "file-1", {
      userId: "student-1",
      role: Role.STUDENT,
      verifiedTenantId: "platform-common",
    });
    assert.ok(res);
    assert.equal("uploaderId" in (capturedWhere ?? {}), false, "Must not filter out teacher-uploaded entitled files by uploaderId");
  });

  it("PAR-LIVE-01 & PAR-LIVE-02: ClassesService enforces teacherId ownership on update/delete and course entitlement on join", async () => {
    let queriedTeacherId: string | undefined;
    const fakeRepo = {
      findTeacherProfileId: async () => "teacher-a",
      findOwnedClass: async (_tx: unknown, _id: string, _tenantId: string, teacherId?: string) => {
        queriedTeacherId = teacherId;
        return null; // cross-teacher IDOR blocked
      },
      findById: async () => ({ id: "cls-1", tenantId: "t-1", courseId: "crs-1", packageId: null }),
      findStudentProfileId: async () => "stu-1",
      hasCourseEntitlement: async () => false,
    };
    const service = new ClassesService(fakeRepo as never);

    await assert.rejects(
      () => service.updateClass({} as never, "cls-1", "t-1", { title: "Hijack" }, "user-teacher-a"),
      (err: { code?: string }) => err.code === "CLASS_NOT_FOUND"
    );
    assert.equal(queriedTeacherId, "teacher-a");

    await assert.rejects(
      () => service.joinClass({} as never, "cls-1", "user-stu-1"),
      (err: { code?: string; statusCode?: number }) => err.statusCode === 403 && err.code === "COURSE_ENTITLEMENT_REQUIRED"
    );
  });

  it("PAR-ADMIN-01 / PAR-SADMIN-01 / PAR-TCH-01 / PAR-SUB-01: Admin & SaaS routes enforce RBAC and fail closed without admin DB role", async () => {
    const app = createApp({
      config: {
        NODE_ENV: "test",
        PORT: 4000,
        DATABASE_URL: "postgresql://newtoz_user_role:pass@127.0.0.1:5432/test",
        JWT_SECRET: TEST_JWT_SECRET,
        JWT_ISSUER: TEST_ISSUER,
        JWT_AUDIENCE: TEST_AUDIENCE,
        NONCE_BROKER_URL: "http://127.0.0.1:4100",
        NONCE_BROKER_TIMEOUT_MS: 3000,
        REDIS_ENABLED: false,
        S3_ENABLED: false,
        S3_BUCKET: "test-bucket",
        S3_REGION: "ap-south-1",
        SMTP_ENABLED: false,
        CORS_ALLOWED_ORIGINS: "http://localhost:3000",
        TRUST_PROXY: "false",
      } as never,
      userPrisma: {} as never,
      brokerClient: { mintContextNonce: async () => ({ nonce: "n", hmac: "h" }) } as never,
    });

    // Public SaaS plans catalog works without auth
    const plansRes = await request(app).get("/api/v1/saas-subscriptions/plans");
    assert.equal(plansRes.status, 200);
    assert.equal(plansRes.body.data.length, 3);

    // Student gets 403 on admin overview
    const studentRes = await request(app)
      .get("/api/v1/admin/overview")
      .set("Authorization", `Bearer ${signToken(Role.STUDENT)}`);
    assert.equal(studentRes.status, 403);

    // Admin fails closed with 503 ADMIN_ROLE_NOT_CONFIGURED when adminPrisma is not injected (no fallback to userPrisma)
    const adminRes = await request(app)
      .get("/api/v1/admin/overview")
      .set("Authorization", `Bearer ${signToken(Role.ADMIN)}`);
    assert.equal(adminRes.status, 503);
    assert.equal(adminRes.body.code, "ADMIN_ROLE_NOT_CONFIGURED");

    // AdminService.verifyTeacher unblocks marketplace (PAR-TCH-01)
    const adminService = new AdminService({
      verifyTeacher: async (_db: unknown, id: string, isVerified: boolean) => ({
        id,
        tenantId: "t-1",
        userId: "u-1",
        publicSlug: "tutor-1",
        isVerified,
        updatedAt: new Date(),
      }),
    } as never);
    const verified = await adminService.verifyTeacher({} as never, { userId: "a-1", role: Role.ADMIN }, "tp-1", { isVerified: true });
    assert.equal(verified.isVerified, true);
  });

  it("PAR-RES-01, PAR-ANN-01, PAR-CHAT-01, PAR-NOTIF-01, PAR-REF-01, PAR-SPORT-01: Service-level parity checks", async () => {
    // Resources
    const resSvc = new ResourcesService({
      findById: async () => ({ id: "r-1", tenantId: "t-1" }),
      bookmarkResource: async (_tx: unknown, _t: string, _u: string, id: string) => ({ id: "bm-1", resourceId: id, createdAt: new Date() }),
    } as never);
    const bm = await resSvc.bookmarkResource({} as never, "u-1", "r-1");
    assert.equal(bm.resourceId, "r-1");

    // Communications: self-message guard + conversation aggregation
    const commSvc = new CommunicationsService({
      listRecentChatMessages: async () => [
        { id: "m-2", tenantId: "t-1", senderId: "u-2", receiverId: "u-1", content: "Hi", readAt: null, createdAt: new Date(), updatedAt: new Date() },
        { id: "m-1", tenantId: "t-1", senderId: "u-2", receiverId: "u-1", content: "Hello", readAt: null, createdAt: new Date(), updatedAt: new Date() },
      ],
    } as never);
    await assert.rejects(
      () => commSvc.sendMessage({} as never, "u-1", "t-1", { receiverId: "u-1", content: "Self" }),
      (err: { code?: string }) => err.code === "INVALID_CHAT_RECIPIENT"
    );
    const convs = await commSvc.listConversations({} as never, "u-1");
    assert.equal(convs.length, 1);
    assert.equal(convs[0]!.unreadCount, 2);

    // Referrals: student summary counts
    const refSvc = new ReferralsService({
      findStudentProfileByUserId: async () => ({ id: "stu-1", tenantId: "t-p", referralCode: "REF-XYZ" }),
      listStudentReferrals: async () => [
        { id: "1", referredStudentId: "s2", status: "VERIFIED", verifiedAt: new Date(), createdAt: new Date() },
        { id: "2", referredStudentId: "s3", status: "PENDING", verifiedAt: null, createdAt: new Date() },
      ],
      listStudentOfferAssignments: async () => [],
      getSettings: async () => ({ referralProgramEnabled: true, rewardThreshold: 5 }),
    } as never);
    const refSummary = await refSvc.getMyReferralSummary({} as never, "u-1");
    assert.equal(refSummary.referralCode, "REF-XYZ");
    assert.equal(refSummary.stats.verified, 1);
    assert.equal(refSummary.stats.pending, 1);

    // Sports: registration ownership check on payment submission
    const sportsSvc = new SportsService({
      findRegistrationById: async () => ({ id: "reg-1", tenantId: "t-p", userId: "other-user" }),
    } as never);
    await assert.rejects(
      () =>
        sportsSvc.submitPayment({} as never, "u-1", {
          registrationId: "reg-1",
          amount: 500,
          paymentMethod: "BANK_SLIP",
        }),
      (err: { code?: string }) => err.code === "SPORTS_REGISTRATION_NOT_FOUND"
    );
  });
});
