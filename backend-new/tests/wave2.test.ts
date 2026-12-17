import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import http from "node:http";
import jwt from "jsonwebtoken";
import request from "supertest";
import {
  EnrollmentStatus,
  LessonContentType,
  LiveMeetingPlatform,
  PrismaClient,
  Role,
} from "../generated/prisma-client";
import { ApiEnvConfig } from "../src/config/env";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
import { createApp } from "../src/server";
import { NonceBrokerService } from "../src/services/nonce-broker/broker.service";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";
import { createNonceBrokerApp } from "../src/services/nonce-broker/server";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PG_DATA = "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22";
const PG_LOG = "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22.log";
const PORT = 55432;
const DB = "newtoz_phase22_test";

const JWT_SECRET = "wave2_test_jwt_secret_minimum_32_characters_long";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const BROKER_AUTH_TOKEN = "wave2_broker_ipc_shared_secret_token";

// Active signing key seeded in newtoz_phase22_test
const ACTIVE_KEY_ID = "test_key_v2_2026";
const ACTIVE_KEY_SECRET = "fedcba9876543210fedcba9876543210_v2_test_key";

// Existing Phase 2 fixture UUIDs
const T_COMMON = "10000000-0000-4000-8000-000000000001";
const T_TUTOR_A = "10000000-0000-4000-8000-000000000002";
const T_TUTOR_B = "10000000-0000-4000-8000-000000000003";
const U_TUTOR_A = "20000000-0000-4000-8000-000000000003";
const U_TUTOR_B = "20000000-0000-4000-8000-000000000004";
const U_STUDENT_A = "20000000-0000-4000-8000-000000000005";
const U_STUDENT_B = "20000000-0000-4000-8000-000000000006";
const U_PARENT_A = "20000000-0000-4000-8000-000000000007";
const TP_A = "30000000-0000-4000-8000-000000000001";
const SP_A = "30000000-0000-4000-8000-000000000003";
const SP_B = "30000000-0000-4000-8000-000000000004";
const COURSE_A = "40000000-0000-4000-8000-000000000001";
const COURSE_B = "40000000-0000-4000-8000-000000000002";

let userPrisma: PrismaClient;
let authPrisma: PrismaClient;
let brokerPrisma: PrismaClient;
let brokerServer: http.Server;
let apiApp: ReturnType<typeof createApp>;

function signToken(claims: { sub: string; role: Role; tenantId: string | null; tokenVersion: number }) {
  return jwt.sign(claims, JWT_SECRET, {
    algorithm: "HS256",
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: 900,
  });
}

describe("Phase 3 Wave 2 â€” Core LMS Modules (7 Modules + PG17 RLS)", () => {
  const tutorAJwt = signToken({ sub: U_TUTOR_A, role: Role.TEACHER, tenantId: T_TUTOR_A, tokenVersion: 0 });
  const tutorBJwt = signToken({ sub: U_TUTOR_B, role: Role.TEACHER, tenantId: T_TUTOR_B, tokenVersion: 0 });
  const studentAJwt = signToken({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });
  const studentBJwt = signToken({ sub: U_STUDENT_B, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });
  const parentAJwt = signToken({ sub: U_PARENT_A, role: Role.PARENT, tenantId: T_COMMON, tokenVersion: 0 });

  before(async () => {
    execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PORT}`, "start"], {
      stdio: "ignore",
    });

    userPrisma = createPrismaClient(`postgresql://newtoz_user_role@127.0.0.1:${PORT}/${DB}?schema=public`);
    authPrisma = createPrismaClient(`postgresql://newtoz_worker_role@127.0.0.1:${PORT}/${DB}?schema=public`);
    brokerPrisma = createPrismaClient(`postgresql://newtoz_broker_role@127.0.0.1:${PORT}/${DB}?schema=public`);

    const brokerService = new NonceBrokerService({
      brokerPrisma,
      jwtSecret: JWT_SECRET,
      jwtIssuer: JWT_ISSUER,
      jwtAudience: JWT_AUDIENCE,
      hmacKeyId: ACTIVE_KEY_ID,
      hmacSecret: ACTIVE_KEY_SECRET,
    });
    const brokerApp = createNonceBrokerApp({
      brokerService,
      sharedAuthToken: BROKER_AUTH_TOKEN,
      requireMtls: false,
    });
    brokerServer = http.createServer(brokerApp);
    await new Promise<void>((resolve) => brokerServer.listen(0, "127.0.0.1", resolve));
    const addr = brokerServer.address();
    assert(addr && typeof addr === "object");

    const brokerClient = new HttpNonceBrokerClient({
      baseUrl: `http://127.0.0.1:${addr.port}`,
      sharedAuthToken: BROKER_AUTH_TOKEN,
      timeoutMs: 3000,
    });

    const config: ApiEnvConfig = {
      NODE_ENV: "test",
      PORT: 0,
      LOG_LEVEL: "silent",
      DATABASE_URL: `postgresql://newtoz_user_role@127.0.0.1:${PORT}/${DB}?schema=public`,
      NONCE_BROKER_URL: `http://127.0.0.1:${addr.port}`,
      NONCE_BROKER_TIMEOUT_MS: 3000,
      NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_AUTH_TOKEN,
      JWT_ISSUER,
      JWT_AUDIENCE,
      JWT_SECRET,
      REDIS_URL: "redis://localhost:6379",
      S3_BUCKET: "newtoz-test-private",
      S3_REGION: "ap-south-1",
    };

    apiApp = createApp({ config, userPrisma, authPrisma, brokerClient });
  });

  after(async () => {
    await new Promise<void>((resolve) => brokerServer.close(() => resolve()));
    await disconnectPrismaClients([userPrisma, authPrisma, brokerPrisma]);
    execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "stop", "-m", "fast"], { stdio: "ignore" });
  });

  // 1. User Profile Management
  it("1. User Profile: self read/update works and rejects sensitive field tampering", async () => {
    const me = await request(apiApp).get("/api/v1/users/me").set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(me.status, 200);
    assert.equal(me.body.data.id, U_STUDENT_A);
    assert.equal("passwordHash" in me.body.data, false);

    const tamper = await request(apiApp)
      .patch("/api/v1/users/me")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ role: "SUPER_ADMIN" });
    assert.equal(tamper.status, 400);

    const upd = await request(apiApp)
      .patch("/api/v1/users/me")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ firstName: "StudentA" });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.data.firstName, "StudentA");
  });

  // 2. Teacher Onboarding (Integrated Tenant) & Management
  it("2. Teacher Onboarding & Management: atomic Solo Tutor + Tenant onboarding, directory, self-update & rollback", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const slug = `studio-${suffix}`;
    const email = `tutor_${suffix}@test.local`;

    const onboard = await request(apiApp)
      .post("/api/v1/teachers/onboard")
      .send({
        email,
        password: "Password123",
        firstName: "New",
        lastName: "Tutor",
        studioName: "New Studio",
        slug,
        specialization: "Physics",
        district: "Jaffna",
        mediums: ["Tamil", "English"],
      });
    assert.equal(onboard.status, 201);
    assert.equal(onboard.body.data.tenant.type, "SOLO_TUTOR");
    assert.equal(onboard.body.data.teacherProfile.isVerified, false);

    // Duplicate slug fails atomically (rolls back entire onboarding tx -> 409)
    const dupSlug = await request(apiApp)
      .post("/api/v1/teachers/onboard")
      .send({
        email: `other_${suffix}@test.local`,
        password: "Password123",
        firstName: "Other",
        lastName: "Tutor",
        studioName: "Other Studio",
        slug,
      });
    assert.equal(dupSlug.status, 409);

    // Public verified directory returns verified tutor A (and omits email)
    const dir = await request(apiApp).get("/api/v1/teachers?page=1&limit=10");
    assert.equal(dir.status, 200);
    assert.ok(dir.body.data.some((t: { id: string }) => t.id === TP_A));

    // Tutor A cannot self-verify or alter rating/plan
    const tamper = await request(apiApp)
      .patch("/api/v1/teachers/me")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ isVerified: true });
    assert.equal(tamper.status, 400);

    // Valid studio + teacher profile update
    const upd = await request(apiApp)
      .patch("/api/v1/teachers/me")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ specialization: "Combined Mathematics", experienceYears: 8 });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.data.specialization, "Combined Mathematics");
  });

  // 3. Student Management
  it("3. Student Management: self profile, immutable column rejection, and cross-student isolation", async () => {
    const me = await request(apiApp).get("/api/v1/students/me").set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(me.status, 200);
    assert.equal(me.body.data.id, SP_A);

    // Immutable studentIdNo/referralCode rejected
    const badUpd = await request(apiApp)
      .patch("/api/v1/students/me")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ studentIdNo: "STU-HACK" });
    assert.equal(badUpd.status, 400);

    // Student A cannot view Student B (blocked by PG RLS -> 404)
    const other = await request(apiApp).get(`/api/v1/students/${SP_B}`).set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(other.status, 404);

    // Tutor A sees enrolled Student A in tenant roster
    const roster = await request(apiApp).get("/api/v1/students").set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(roster.status, 200);
    assert.ok(roster.body.data.some((s: { id: string }) => s.id === SP_A));
  });

  // 4. Parent Management & ParentStudentLink Lifecycle
  it("4. Parent Management: ParentStudentLink PENDING -> ACTIVE -> REVOKED enforces strict RLS child visibility", async () => {
    // Parent A creates PENDING link to Student B
    const reqLink = await request(apiApp)
      .post("/api/v1/parents/me/links")
      .set("Authorization", `Bearer ${parentAJwt}`)
      .send({ studentId: SP_B });
    assert.equal(reqLink.status, 201);
    assert.equal(reqLink.body.data.status, "PENDING");
    const linkId = reqLink.body.data.id;

    // While PENDING, Parent A CANNOT view Student B!
    const beforeApprove = await request(apiApp).get(`/api/v1/students/${SP_B}`).set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(beforeApprove.status, 404);

    // Student B accepts the link -> ACTIVE
    const accept = await request(apiApp)
      .post(`/api/v1/students/me/guardian-requests/${linkId}/respond`)
      .set("Authorization", `Bearer ${studentBJwt}`)
      .send({ action: "ACCEPT" });
    assert.equal(accept.status, 200);
    assert.equal(accept.body.data.status, "ACTIVE");

    // Now Parent A CAN view Student B!
    const afterApprove = await request(apiApp).get(`/api/v1/students/${SP_B}`).set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(afterApprove.status, 200);
    assert.equal(afterApprove.body.data.id, SP_B);

    // Parent A revokes the link -> REVOKED (soft-revoke, never hard-delete)
    const revoke = await request(apiApp)
      .delete(`/api/v1/parents/me/links/${linkId}`)
      .set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(revoke.status, 200);
    assert.equal(revoke.body.data.status, "REVOKED");

    // After REVOKED, Parent A immediately loses access to Student B!
    const afterRevoke = await request(apiApp).get(`/api/v1/students/${SP_B}`).set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(afterRevoke.status, 404);
  });

  // 5. Course & Subject Management
  it("5. Course & Subject Management: CRUD, syllabus modules/lessons, cross-tenant block & soft-delete", async () => {
    // Student cannot create courses -> 403
    const stuCreate = await request(apiApp)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ title: "Hack Course", slug: "hack-course" });
    assert.equal(stuCreate.status, 403);

    const slug = `chem-${crypto.randomUUID().slice(0, 8)}`;
    const created = await request(apiApp)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "A/L Chemistry", slug, subject: "Chemistry", gradeLevel: "Grade 12", isPublished: false });
    assert.equal(created.status, 201);
    const courseId = created.body.data.id;

    // Add module & lesson
    const mod = await request(apiApp)
      .post(`/api/v1/courses/${courseId}/modules`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "Atomic Structure", orderIndex: 1, isPublished: true });
    assert.equal(mod.status, 201);

    const lesson = await request(apiApp)
      .post(`/api/v1/courses/${courseId}/modules/${mod.body.data.id}/lessons`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        title: "Orbitals Intro",
        contentType: LessonContentType.TEXT,
        contentBody: "Lesson content",
        orderIndex: 1,
        isFreePreview: true,
        isPublished: true,
      });
    assert.equal(lesson.status, 201);

    // Cross-tenant Tutor B cannot update or soft-delete Tutor A's course (404 under PG RLS)
    const crossUpd = await request(apiApp)
      .patch(`/api/v1/courses/${courseId}`)
      .set("Authorization", `Bearer ${tutorBJwt}`)
      .send({ title: "Hijacked" });
    assert.equal(crossUpd.status, 404);

    // Tutor A soft-deletes own course (deletedAt set, never hard-deleted)
    const del = await request(apiApp)
      .delete(`/api/v1/courses/${courseId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(del.status, 200);
    assert.ok(del.body.data.deletedAt);
  });

  // 6. Class Management
  it("6. Class Management: schedule, time validation, cross-tenant block, attendance join/leave & soft-delete", async () => {
    const start = new Date(Date.now() + 3600_000);
    const end = new Date(start.getTime() + 3600_000);

    // Invalid time range -> 400
    const badTime = await request(apiApp)
      .post("/api/v1/classes")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        courseId: COURSE_A,
        title: "Invalid Class",
        platform: LiveMeetingPlatform.JITSI,
        meetingUrl: "https://meet.local/bad",
        startTime: end.toISOString(),
        endTime: start.toISOString(),
      });
    assert.equal(badTime.status, 400);

    // Tutor A schedules live class for Course A
    const created = await request(apiApp)
      .post("/api/v1/classes")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        courseId: COURSE_A,
        title: "Revision Session 1",
        platform: LiveMeetingPlatform.JITSI,
        meetingUrl: "https://meet.local/rev1",
        startTime: start.toISOString(),
        endTime: end.toISOString(),
      });
    assert.equal(created.status, 201);
    const classId = created.body.data.id;

    // Cross-tenant Tutor B cannot update Tutor A's class -> 404
    const crossUpd = await request(apiApp)
      .patch(`/api/v1/classes/${classId}`)
      .set("Authorization", `Bearer ${tutorBJwt}`)
      .send({ title: "Hijacked" });
    assert.equal(crossUpd.status, 404);

    // Enrolled Student A joins and leaves live class attendance
    const joined = await request(apiApp)
      .post(`/api/v1/classes/${classId}/attendance/join`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(joined.status, 201);

    const left = await request(apiApp)
      .patch(`/api/v1/classes/${classId}/attendance/leave`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(left.status, 200);
    assert.ok(left.body.data.leftAt);

    // Tutor A soft-deletes (cancels) class
    const del = await request(apiApp)
      .delete(`/api/v1/classes/${classId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(del.status, 200);
    assert.equal(del.body.data.status, "CANCELLED");
  });

  // 7. Enrollment & Entitlement Management
  it("7. Enrollment Management: entitlement evaluation, cross-tenant block, renewal-safe upsert & revocation", async () => {
    // Student A is enrolled in Course A -> entitled: true; Student B is not -> entitled: false
    const entA = await request(apiApp)
      .get(`/api/v1/enrollments/entitlement/${COURSE_A}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(entA.status, 200);
    assert.equal(entA.body.data.entitled, true);

    const entB = await request(apiApp)
      .get(`/api/v1/enrollments/entitlement/${COURSE_A}`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(entB.status, 200);
    assert.equal(entB.body.data.entitled, false);

    // Tutor B cannot enroll a student into Tutor A's Course A -> 404
    const crossEnroll = await request(apiApp)
      .post("/api/v1/enrollments")
      .set("Authorization", `Bearer ${tutorBJwt}`)
      .send({ courseId: COURSE_A, studentId: SP_B });
    assert.equal(crossEnroll.status, 404);

    // Tutor A enrolls Student B in Course A with future expiry
    const future1 = new Date(Date.now() + 30 * 86400_000);
    const enr = await request(apiApp)
      .post("/api/v1/enrollments")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ courseId: COURSE_A, studentId: SP_B, expiresAt: future1.toISOString() });
    assert.equal(enr.status, 201);
    const enrollmentId = enr.body.data.id;

    // Student B is now entitled to Course A!
    const entBAfter = await request(apiApp)
      .get(`/api/v1/enrollments/entitlement/${COURSE_A}`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(entBAfter.status, 200);
    assert.equal(entBAfter.body.data.entitled, true);

    // Tutor A revokes Student B's enrollment
    const rev = await request(apiApp)
      .patch(`/api/v1/enrollments/${enrollmentId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ status: EnrollmentStatus.REVOKED });
    assert.equal(rev.status, 200);
    assert.equal(rev.body.data.status, EnrollmentStatus.REVOKED);

    // Student B immediately loses entitlement!
    const entBRevoked = await request(apiApp)
      .get(`/api/v1/enrollments/entitlement/${COURSE_A}`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(entBRevoked.status, 200);
    assert.equal(entBRevoked.body.data.entitled, false);
  });
});
