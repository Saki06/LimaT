import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { io as socketClient, Socket } from "socket.io-client";
import { PrismaClient, Role } from "../generated/prisma-client";
import { loadApiConfig } from "../src/config/env";
import { AuditLogEntry, AuditLogWriter } from "../src/infrastructure/audit/audit-log.service";
import { RealtimeSocketHub } from "../src/infrastructure/realtime/socket.server";
import { createApp } from "../src/server";
import { NonceBrokerService } from "../src/services/nonce-broker/broker.service";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PORT = 55445;
const DB_NAME = "newtoz_step_a2_scratch";
const RUNNER_SCRIPT = path.resolve(__dirname, "../scripts/apply-all-migrations.mjs");

const JWT_SECRET = "test-jwt-secret-step-a2-minimum-32-chars-xxxxxxx";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-api";
const HMAC_KEY_ID = "k1-step-a2";
const HMAC_SECRET = "test-hmac-secret-step-a2-minimum-32-characters";

function pgUrl(role: string, password: string): string {
  return `postgresql://${role}:${password}@127.0.0.1:${PORT}/${DB_NAME}?connection_limit=10&pool_timeout=10`;
}

function signJwt(user: { id: string; role: Role; tenantId: string | null; tokenVersion?: number }): string {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      tenantId: user.tenantId,
      tokenVersion: user.tokenVersion ?? 1,
    },
    JWT_SECRET,
    { algorithm: "HS256", issuer: JWT_ISSUER, audience: JWT_AUDIENCE, expiresIn: 3600, jwtid: crypto.randomUUID() }
  );
}

async function apiJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  token: string,
  body?: unknown
): Promise<{ status: number; json: { success?: boolean; data?: unknown; code?: string; message?: string; meta?: unknown } }> {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json()) as { success?: boolean; data?: unknown; code?: string; message?: string; meta?: unknown };
  return { status: res.status, json };
}

describe("Step A.2 — Full Regression & Security Verification (All 38 Endpoints + Real Socket.IO on Live PG17.6)", () => {
  let pgDataDir = "";
  let postgresPrisma: PrismaClient;
  let userPrisma: PrismaClient;
  let brokerPrisma: PrismaClient;
  let adminPrisma: PrismaClient;
  let superAdminPrisma: PrismaClient;
  let httpServer: http.Server;
  let socketHub: RealtimeSocketHub;
  let baseUrl = "";
  const openSockets: Socket[] = [];
  const capturedAudits: AuditLogEntry[] = [];

  // Seed IDs
  const platformTenantId = crypto.randomUUID();
  const tutorTenant1Id = crypto.randomUUID();
  const tutorTenant2Id = crypto.randomUUID();

  const studentUserId = crypto.randomUUID();
  const studentProfileId = crypto.randomUUID();
  const student2UserId = crypto.randomUUID();
  const student2ProfileId = crypto.randomUUID();
  const parentUserId = crypto.randomUUID();
  const parentProfileId = crypto.randomUUID();
  const teacher1UserId = crypto.randomUUID();
  const teacher1ProfileId = crypto.randomUUID();
  const teacher2UserId = crypto.randomUUID();
  const teacher2ProfileId = crypto.randomUUID();
  const adminUserId = crypto.randomUUID();
  const superAdminUserId = crypto.randomUUID();

  const course1Id = crypto.randomUUID();
  const course2Id = crypto.randomUUID();
  const module1Id = crypto.randomUUID();
  const lesson1Id = crypto.randomUUID();
  const package1Id = crypto.randomUUID();
  const subscription1Id = crypto.randomUUID();
  const assignment1Id = crypto.randomUUID();
  const assignment2Id = crypto.randomUUID();
  const quiz1Id = crypto.randomUUID();
  const liveClass1Id = crypto.randomUUID();
  const liveClass2Id = crypto.randomUUID();
  const resource1Id = crypto.randomUUID();
  const team1Id = crypto.randomUUID();
  const tournament1Id = crypto.randomUUID();
  const fixture1Id = crypto.randomUUID();

  let studentToken = "";
  let student2Token = "";
  let parentToken = "";
  let teacher1Token = "";
  let teacher2Token = "";
  let adminToken = "";
  let superAdminToken = "";

  before(async () => {
    pgDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "newtoz-pg17-step-a2-"));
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

    const adminUrl = `postgresql://postgres:postgres@127.0.0.1:${PORT}/${DB_NAME}`;
    execFileSync(process.execPath, [RUNNER_SCRIPT, "--mode=apply", `--database-url=${adminUrl}`], { stdio: "ignore" });

    execFileSync(
      path.join(PG_BIN, "psql.exe"),
      ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", DB_NAME, "-v", "ON_ERROR_STOP=1"],
      {
        input: `
          ALTER ROLE newtoz_user_role WITH PASSWORD 'userpass';
          ALTER ROLE newtoz_broker_role WITH PASSWORD 'brokerpass';
          ALTER ROLE newtoz_admin_role WITH PASSWORD 'adminpass';
          ALTER ROLE newtoz_superadmin_role WITH PASSWORD 'superpass';
          SELECT security_internal.upsert_context_signing_key('${HMAC_KEY_ID}', convert_to('${HMAC_SECRET}', 'UTF8'));
        `,
        stdio: ["pipe", "ignore", "pipe"],
      }
    );

    postgresPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("postgres", "postgres") } } });
    userPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("newtoz_user_role", "userpass") } } });
    brokerPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("newtoz_broker_role", "brokerpass") } } });
    adminPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("newtoz_admin_role", "adminpass") } } });
    superAdminPrisma = new PrismaClient({ datasources: { db: { url: pgUrl("newtoz_superadmin_role", "superpass") } } });

    // Seed Tenants + TenantFeatureConfig + overlapping SaaS subscriptions (to test Decimal MRR dedupe)
    await postgresPrisma.$executeRaw`
      INSERT INTO public."Tenant" (id, name, slug, type, status, plan, created_at, updated_at)
      VALUES
        (${platformTenantId}::uuid, 'Newtoz Platform', 'newtoz-platform', 'PLATFORM_COMMON', 'ACTIVE', 'ENTERPRISE', NOW(), NOW()),
        (${tutorTenant1Id}::uuid, 'Studio Alpha', 'studio-alpha', 'SOLO_TUTOR', 'ACTIVE', 'PRO', NOW(), NOW()),
        (${tutorTenant2Id}::uuid, 'Studio Beta', 'studio-beta', 'SOLO_TUTOR', 'ACTIVE', 'FREE', NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."TenantFeatureConfig" (id, tenant_id, enable_bank_slip, enable_card_payment, enable_sports, enable_live_classes, enable_chat, max_students, max_storage_mb, created_at, updated_at)
      VALUES
        (gen_random_uuid(), ${platformTenantId}::uuid, TRUE, FALSE, TRUE, TRUE, TRUE, 10000, 10240, NOW(), NOW()),
        (gen_random_uuid(), ${tutorTenant1Id}::uuid, TRUE, TRUE, TRUE, TRUE, TRUE, 500, 4096, NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."TenantSubscription" (id, tenant_id, plan_code, billing_cycle, status, amount_lkr, start_date, end_date, created_at, updated_at)
      VALUES
        (gen_random_uuid(), ${tutorTenant1Id}::uuid, 'PRO', 'MONTHLY', 'ACTIVE', 15000, NOW() - INTERVAL '2 days', NOW() + INTERVAL '28 days', NOW(), NOW()),
        (gen_random_uuid(), ${tutorTenant1Id}::uuid, 'PRO', 'MONTHLY', 'ACTIVE', 10000, NOW() - INTERVAL '10 days', NOW() + INTERVAL '20 days', NOW(), NOW())
    `;

    // Seed Users & Profiles (including inactive student to verify active-only student stats)
    await postgresPrisma.$executeRaw`
      INSERT INTO public."User" (id, tenant_id, email, password_hash, first_name, last_name, role, is_active, email_verified, must_change_password, token_version, created_at, updated_at)
      VALUES
        (${studentUserId}::uuid, ${platformTenantId}::uuid, 'student1@stepa2.test', 'h', 'Kasun', 'Silva', 'STUDENT', TRUE, TRUE, FALSE, 1, NOW(), NOW()),
        (${student2UserId}::uuid, ${platformTenantId}::uuid, 'student2@stepa2.test', 'h', 'Nadeesha', 'Silva', 'STUDENT', TRUE, TRUE, FALSE, 1, NOW(), NOW()),
        (gen_random_uuid(), ${platformTenantId}::uuid, 'inactive.student@stepa2.test', 'h', 'Old', 'Student', 'STUDENT', FALSE, TRUE, FALSE, 1, NOW(), NOW()),
        (${parentUserId}::uuid, ${platformTenantId}::uuid, 'parent1@stepa2.test', 'h', 'Nihal', 'Silva', 'PARENT', TRUE, TRUE, FALSE, 1, NOW(), NOW()),
        (${teacher1UserId}::uuid, ${tutorTenant1Id}::uuid, 'teacher1@stepa2.test', 'h', 'Amara', 'Fernando', 'TEACHER', TRUE, TRUE, FALSE, 1, NOW(), NOW()),
        (${teacher2UserId}::uuid, ${tutorTenant2Id}::uuid, 'teacher2@stepa2.test', 'h', 'Ruwan', 'Perera', 'TEACHER', TRUE, TRUE, FALSE, 1, NOW(), NOW()),
        (${adminUserId}::uuid, ${platformTenantId}::uuid, 'admin1@stepa2.test', 'h', 'Central', 'Admin', 'ADMIN', TRUE, TRUE, FALSE, 1, NOW(), NOW()),
        (${superAdminUserId}::uuid, NULL, 'superadmin@stepa2.test', 'h', 'Super', 'Admin', 'SUPER_ADMIN', TRUE, TRUE, FALSE, 1, NOW(), NOW())
    `;

    await postgresPrisma.$executeRaw`
      INSERT INTO public."StudentProfile" (id, tenant_id, user_id, student_id_no, grade_level, referral_code, created_at, updated_at)
      VALUES
        (${studentProfileId}::uuid, ${platformTenantId}::uuid, ${studentUserId}::uuid, 'STU-A2-01', 'Grade 12', 'REF-A2-01', NOW(), NOW()),
        (${student2ProfileId}::uuid, ${platformTenantId}::uuid, ${student2UserId}::uuid, 'STU-A2-02', 'Grade 11', 'REF-A2-02', NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."ParentProfile" (id, tenant_id, user_id, phone_number, created_at, updated_at)
      VALUES (${parentProfileId}::uuid, ${platformTenantId}::uuid, ${parentUserId}::uuid, '+94771234567', NOW(), NOW())
    `;
    // Parent linked to BOTH student1 (Studio Alpha) and student2 (Studio Beta)
    await postgresPrisma.$executeRaw`
      INSERT INTO public."ParentStudentLink" (id, tenant_id, parent_id, student_id, status, responded_at, created_at, updated_at)
      VALUES
        (gen_random_uuid(), ${platformTenantId}::uuid, ${parentProfileId}::uuid, ${studentProfileId}::uuid, 'ACTIVE', NOW(), NOW(), NOW()),
        (gen_random_uuid(), ${platformTenantId}::uuid, ${parentProfileId}::uuid, ${student2ProfileId}::uuid, 'ACTIVE', NOW(), NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."AthleteProfile" (id, tenant_id, user_id, sports_interests, achievements, participation_history, created_at, updated_at)
      VALUES (gen_random_uuid(), ${platformTenantId}::uuid, ${studentUserId}::uuid, ARRAY['Cricket'], '[{"title":"District Gold"}]'::jsonb, '[{"event":"Inter-School 2026"}]'::jsonb, NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."TeacherProfile" (id, tenant_id, user_id, public_slug, specialization, district, is_verified, created_at, updated_at)
      VALUES
        (${teacher1ProfileId}::uuid, ${tutorTenant1Id}::uuid, ${teacher1UserId}::uuid, 'amara-physics-a2', 'Physics', 'Colombo', TRUE, NOW(), NOW()),
        (${teacher2ProfileId}::uuid, ${tutorTenant2Id}::uuid, ${teacher2UserId}::uuid, 'ruwan-maths-a2', 'Maths', 'Kandy', TRUE, NOW(), NOW())
    `;

    // Courses, Modules, Lessons, Completions, Packages, Subscriptions, Enrollments
    await postgresPrisma.$executeRaw`
      INSERT INTO public."Course" (id, tenant_id, teacher_id, title, slug, subject, grade_level, is_published, created_at, updated_at)
      VALUES
        (${course1Id}::uuid, ${tutorTenant1Id}::uuid, ${teacher1ProfileId}::uuid, 'A/L Physics 2026', 'al-physics-a2', 'Physics', 'Grade 12', TRUE, NOW(), NOW()),
        (${course2Id}::uuid, ${tutorTenant2Id}::uuid, ${teacher2ProfileId}::uuid, 'O/L Maths 2026', 'ol-maths-a2', 'Maths', 'Grade 11', TRUE, NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."CourseModule" (id, tenant_id, course_id, title, order_index, created_at, updated_at)
      VALUES (${module1Id}::uuid, ${tutorTenant1Id}::uuid, ${course1Id}::uuid, 'Mechanics', 1, NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."Lesson" (id, tenant_id, course_id, module_id, title, content_type, order_index, created_at, updated_at)
      VALUES (${lesson1Id}::uuid, ${tutorTenant1Id}::uuid, ${course1Id}::uuid, ${module1Id}::uuid, 'Newton Laws', 'TEXT', 1, NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."Enrollment" (id, tenant_id, student_id, course_id, status, enrolled_at, created_at, updated_at)
      VALUES
        (gen_random_uuid(), ${tutorTenant1Id}::uuid, ${studentProfileId}::uuid, ${course1Id}::uuid, 'ACTIVE', NOW(), NOW(), NOW()),
        (gen_random_uuid(), ${tutorTenant2Id}::uuid, ${student2ProfileId}::uuid, ${course2Id}::uuid, 'ACTIVE', NOW(), NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."StudentLessonCompletion" (id, tenant_id, student_id, course_id, lesson_id, completed_at, created_at, updated_at)
      VALUES (gen_random_uuid(), ${tutorTenant1Id}::uuid, ${studentProfileId}::uuid, ${course1Id}::uuid, ${lesson1Id}::uuid, NOW(), NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."Package" (id, tenant_id, teacher_id, title, price_lkr, billing_cycle, duration_days, is_published, created_at, updated_at)
      VALUES (${package1Id}::uuid, ${tutorTenant1Id}::uuid, ${teacher1ProfileId}::uuid, 'Physics Monthly Pass', 3500, 'MONTHLY', 30, TRUE, NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."PackageCourse" (id, tenant_id, package_id, course_id, created_at)
      VALUES (gen_random_uuid(), ${tutorTenant1Id}::uuid, ${package1Id}::uuid, ${course1Id}::uuid, NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."PackageSubscription" (id, tenant_id, student_id, package_id, status, payment_method, paid_amount_lkr, start_date, end_date, submitted_by_user_id, created_at, updated_at)
      VALUES (${subscription1Id}::uuid, ${tutorTenant1Id}::uuid, ${studentProfileId}::uuid, ${package1Id}::uuid, 'ACTIVE', 'BANK_SLIP', 3500, NOW() - INTERVAL '2 days', NOW() + INTERVAL '28 days', ${studentUserId}::uuid, NOW(), NOW())
    `;

    // Two assignments with DIFFERENT maxMarks (10 vs 100) to verify true percentage averageScore = 90%
    await postgresPrisma.$executeRaw`
      INSERT INTO public."Assignment" (id, tenant_id, course_id, teacher_id, subject_name, title, due_date, max_marks, status, created_at, updated_at)
      VALUES
        (${assignment1Id}::uuid, ${tutorTenant1Id}::uuid, ${course1Id}::uuid, ${teacher1ProfileId}::uuid, 'Physics', 'Short Quiz Sheet', NOW() + INTERVAL '2 days', 10, 'PUBLISHED', NOW(), NOW()),
        (${assignment2Id}::uuid, ${tutorTenant1Id}::uuid, ${course1Id}::uuid, ${teacher1ProfileId}::uuid, 'Physics', 'Full Essay Sheet', NOW() + INTERVAL '3 days', 100, 'PUBLISHED', NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."AssignmentSubmission" (id, tenant_id, assignment_id, student_id, text_content, status, marks_obtained, marked_at, submitted_at, created_at, updated_at)
      VALUES
        (gen_random_uuid(), ${tutorTenant1Id}::uuid, ${assignment1Id}::uuid, ${studentProfileId}::uuid, 'Ans 1', 'MARKED', 9, NOW(), NOW(), NOW(), NOW()),
        (gen_random_uuid(), ${tutorTenant1Id}::uuid, ${assignment2Id}::uuid, ${studentProfileId}::uuid, 'Ans 2', 'MARKED', 90, NOW(), NOW(), NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."Quiz" (id, tenant_id, course_id, teacher_id, title, duration_minutes, max_marks, due_date, status, created_at, updated_at)
      VALUES (${quiz1Id}::uuid, ${tutorTenant1Id}::uuid, ${course1Id}::uuid, ${teacher1ProfileId}::uuid, 'Mechanics Quiz 1', 30, 100, NOW() + INTERVAL '1 day', 'PUBLISHED', NOW(), NOW())
    `;
    // Live classes: 1 upcoming for child1 (Studio Alpha), 1 upcoming for child2 (Studio Beta), 1 cancelled for child1
    await postgresPrisma.$executeRaw`
      INSERT INTO public."LiveClassSession" (id, tenant_id, course_id, package_id, teacher_id, title, subject, platform, meeting_url, start_time, end_time, status, created_at, updated_at)
      VALUES
        (${liveClass1Id}::uuid, ${tutorTenant1Id}::uuid, ${course1Id}::uuid, ${package1Id}::uuid, ${teacher1ProfileId}::uuid, 'Alpha Live Physics', 'Physics', 'ZOOM', 'https://zoom.us/j/111', NOW() + INTERVAL '2 hours', NOW() + INTERVAL '3 hours', 'SCHEDULED', NOW(), NOW()),
        (${liveClass2Id}::uuid, ${tutorTenant2Id}::uuid, ${course2Id}::uuid, NULL, ${teacher2ProfileId}::uuid, 'Beta Live Maths', 'Maths', 'ZOOM', 'https://zoom.us/j/222', NOW() + INTERVAL '2 hours', NOW() + INTERVAL '3 hours', 'SCHEDULED', NOW(), NOW()),
        (gen_random_uuid(), ${tutorTenant1Id}::uuid, ${course1Id}::uuid, ${package1Id}::uuid, ${teacher1ProfileId}::uuid, 'Cancelled Session', 'Physics', 'ZOOM', 'https://zoom.us/j/333', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '1 hour', 'CANCELLED', NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."LibraryResource" (id, tenant_id, teacher_id, package_id, title, resource_type, visibility, view_count, download_count, created_at, updated_at)
      VALUES (${resource1Id}::uuid, ${tutorTenant1Id}::uuid, ${teacher1ProfileId}::uuid, ${package1Id}::uuid, '2025 Past Paper', 'PAST_PAPER', 'SUBSCRIBERS_ONLY', 0, 0, NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."Announcement" (id, tenant_id, author_user_id, title, content, target_audience, priority, created_at, updated_at)
      VALUES
        (gen_random_uuid(), ${platformTenantId}::uuid, ${adminUserId}::uuid, 'Platform Notice', 'Welcome', 'ALL', 'NORMAL', NOW(), NOW()),
        (gen_random_uuid(), ${tutorTenant1Id}::uuid, ${teacher1UserId}::uuid, 'Alpha Notice', 'Physics class', 'ALL', 'NORMAL', NOW(), NOW()),
        (gen_random_uuid(), ${tutorTenant2Id}::uuid, ${teacher2UserId}::uuid, 'Beta Notice', 'Maths class', 'ALL', 'NORMAL', NOW(), NOW())
    `;

    // Sports Team, Member, Invitation, Tournament, Fixture
    await postgresPrisma.$executeRaw`
      INSERT INTO public."SportsTeam" (id, tenant_id, sport_name, name, coach_name, created_at, updated_at)
      VALUES (${team1Id}::uuid, ${platformTenantId}::uuid, 'Cricket', 'Colombo Lions', 'Coach Perera', NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."SportsTeamMember" (id, tenant_id, team_id, user_id, role, is_active, joined_at)
      VALUES (gen_random_uuid(), ${platformTenantId}::uuid, ${team1Id}::uuid, ${studentUserId}::uuid, 'PLAYER', TRUE, NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."SportsTeamInvitation" (id, tenant_id, team_id, user_id, invite_code, status, expires_at, created_at, updated_at)
      VALUES (gen_random_uuid(), ${platformTenantId}::uuid, ${team1Id}::uuid, ${studentUserId}::uuid, 'INV-A2-01', 'PENDING', NOW() + INTERVAL '5 days', NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."SportsTournament" (id, tenant_id, name, sport_name, category, format, start_date, end_date, venue, organizer, trophy_title, description, win_points, draw_points, loss_points, created_at, updated_at)
      VALUES (${tournament1Id}::uuid, ${platformTenantId}::uuid, 'All Island Cup', 'Cricket', 'U19', 'LEAGUE', NOW() - INTERVAL '10 days', NOW() + INTERVAL '10 days', 'Colombo Oval', 'Newtoz Sports', 'Island Trophy', 'Annual cup', 3, 1, 0, NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."SportsFixture" (id, tenant_id, tournament_id, sport_name, home_team, away_team, competition_name, start_time, venue, status, home_score, away_score, created_at, updated_at)
      VALUES (${fixture1Id}::uuid, ${platformTenantId}::uuid, ${tournament1Id}::uuid, 'Cricket', 'Colombo Lions', 'Kandy Eagles', 'All Island Cup', NOW() - INTERVAL '1 day', 'Colombo Oval', 'COMPLETED', '210', '185', NOW(), NOW())
    `;

    studentToken = signJwt({ id: studentUserId, role: Role.STUDENT, tenantId: platformTenantId });
    student2Token = signJwt({ id: student2UserId, role: Role.STUDENT, tenantId: platformTenantId });
    parentToken = signJwt({ id: parentUserId, role: Role.PARENT, tenantId: platformTenantId });
    teacher1Token = signJwt({ id: teacher1UserId, role: Role.TEACHER, tenantId: tutorTenant1Id });
    teacher2Token = signJwt({ id: teacher2UserId, role: Role.TEACHER, tenantId: tutorTenant2Id });
    adminToken = signJwt({ id: adminUserId, role: Role.ADMIN, tenantId: platformTenantId });
    superAdminToken = signJwt({ id: superAdminUserId, role: Role.SUPER_ADMIN, tenantId: null });

    const broker = new NonceBrokerService({
      brokerPrisma,
      jwtSecret: JWT_SECRET,
      jwtIssuer: JWT_ISSUER,
      jwtAudience: JWT_AUDIENCE,
      hmacKeyId: HMAC_KEY_ID,
      hmacSecret: HMAC_SECRET,
    });

    const spyAuditWriter: AuditLogWriter = {
      async record(entry: AuditLogEntry) {
        capturedAudits.push(entry);
      },
    };

    const config = loadApiConfig({
      NODE_ENV: "test",
      PORT: "4000",
      DATABASE_URL: pgUrl("newtoz_user_role", "userpass"),
      JWT_SECRET,
      JWT_ISSUER,
      JWT_AUDIENCE,
      NONCE_BROKER_URL: "http://127.0.0.1:4020",
      CORS_ORIGIN: "http://localhost:3000",
      RATE_LIMIT_WINDOW_MS: "60000",
      RATE_LIMIT_MAX_REQUESTS: "1000",
      AUTH_RATE_LIMIT_MAX_REQUESTS: "1000",
      S3_BUCKET: "test-bucket",
      S3_REGION: "ap-south-1",
      TRUST_PROXY: "false",
      SMTP_ENABLED: "false",
    });

    const app = createApp({
      config,
      userPrisma,
      adminPrisma,
      superAdminPrisma,
      auditLogWriter: spyAuditWriter,
      brokerClient: {
        bindNonce: (input) => broker.bindNonceForTransaction(input),
      },
    });

    httpServer = http.createServer(app);
    socketHub = new RealtimeSocketHub({
      httpServer,
      allowedOrigins: new Set(["http://localhost:3000"]),
      userPrisma,
      brokerClient: {
        bindNonce: (input) => broker.bindNonceForTransaction(input),
      },
      jwtSecret: JWT_SECRET,
      jwtIssuer: JWT_ISSUER,
      jwtAudience: JWT_AUDIENCE,
    });
    if (typeof app.locals.setRealtimeHub === "function") {
      app.locals.setRealtimeHub(socketHub);
    }

    await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", () => resolve()));
    const addr = httpServer.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    for (const s of openSockets) s.disconnect();
    if (socketHub) await socketHub.close();
    await Promise.allSettled([
      postgresPrisma?.$disconnect(),
      userPrisma?.$disconnect(),
      brokerPrisma?.$disconnect(),
      adminPrisma?.$disconnect(),
      superAdminPrisma?.$disconnect(),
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

  it("1. CRITICAL: Chat eligibility blocks cross-tenant PII disclosure & real Socket.IO chat:send/typing/presence enforce enrollment + tenant isolation", async () => {
    // Enrolled Student 1 -> Teacher 1: eligible + partner returned
    const eligOk = await apiJson(baseUrl, "GET", `/api/v1/chat/eligibility/${teacher1UserId}`, studentToken);
    assert.equal(eligOk.status, 200);
    const eligOkData = eligOk.json.data as { isEnrolled: boolean; partner: { firstName: string } | null };
    assert.equal(eligOkData.isEnrolled, true);
    assert.equal(eligOkData.partner?.firstName, "Amara");

    // Unenrolled Student 1 -> Teacher 2: isEnrolled=false AND partner MUST be null (ZERO PII leak!)
    const eligDenied = await apiJson(baseUrl, "GET", `/api/v1/chat/eligibility/${teacher2UserId}`, studentToken);
    assert.equal(eligDenied.status, 200);
    const eligDeniedData = eligDenied.json.data as { isEnrolled: boolean; partner: unknown };
    assert.equal(eligDeniedData.isEnrolled, false);
    assert.equal(eligDeniedData.partner, null);

    // Probing SUPER_ADMIN UUID: ZERO PII leak!
    const probeSa = await apiJson(baseUrl, "GET", `/api/v1/chat/eligibility/${superAdminUserId}`, studentToken);
    assert.equal(probeSa.status, 200);
    assert.equal((probeSa.json.data as { isEnrolled: boolean; partner: unknown }).partner, null);

    // TEACHER calling chat/eligibility for enrolled Student 1 (proves PG GUC tenant fix + myTeacher.id)
    const teacherElig = await apiJson(baseUrl, "GET", `/api/v1/chat/eligibility/${studentUserId}`, teacher1Token);
    assert.equal(teacherElig.status, 200);
    assert.equal((teacherElig.json.data as { isEnrolled: boolean }).isEnrolled, true);

    // Connect real Socket.IO clients for Student 1, Teacher 1, and Teacher 2
    const connectSocket = (token: string) =>
      new Promise<Socket>((resolve, reject) => {
        const s = socketClient(baseUrl, { transports: ["websocket"], reconnection: false, auth: { token } });
        openSockets.push(s);
        s.once("connect", () => resolve(s));
        s.once("connect_error", reject);
      });

    const [sStudent1, sTeacher1, sTeacher2] = await Promise.all([
      connectSocket(studentToken),
      connectSocket(teacher1Token),
      connectSocket(teacher2Token),
    ]);

    // chat:presence:check across PLATFORM_COMMON student <-> SOLO_TUTOR teacher works on first chat
    const pres1 = await new Promise<{ isOnline: boolean }>((resolve) =>
      sStudent1.emit("chat:presence:check", { partnerId: teacher1UserId }, resolve)
    );
    assert.equal(pres1.isOnline, true);

    const pres2 = await new Promise<{ isOnline: boolean }>((resolve) =>
      sStudent1.emit("chat:presence:check", { partnerId: teacher2UserId }, resolve)
    );
    assert.equal(pres2.isOnline, false);

    // Real chat:send: Student 1 -> enrolled Teacher 1 with SPOOFED tenantId (tutorTenant2Id) MUST save under verified tutorTenant1Id!
    const teacher1RecvPromise = new Promise<{ content?: string; message?: string; tenantId?: string }>((resolve) =>
      sTeacher1.once("chat:message", resolve)
    );
    const sendAck1 = await new Promise<{ success: boolean; data?: { tenantId: string; content: string; message: string } }>((resolve) =>
      sStudent1.emit("chat:send", { receiverId: teacher1UserId, message: "Hello Teacher 1!", tenantId: tutorTenant2Id }, resolve)
    );
    assert.equal(sendAck1.success, true);
    assert.equal(sendAck1.data?.tenantId, tutorTenant1Id);
    assert.equal(sendAck1.data?.content, "Hello Teacher 1!");
    assert.equal(sendAck1.data?.message, "Hello Teacher 1!");

    const teacher1Recv = await teacher1RecvPromise;
    assert.equal(teacher1Recv.content, "Hello Teacher 1!");
    assert.equal(teacher1Recv.message, "Hello Teacher 1!");
    assert.equal(teacher1Recv.tenantId, tutorTenant1Id);

    // Real chat:send: Student 1 -> UNENROLLED Teacher 2 MUST be rejected
    const sendAck2 = await new Promise<{ success: boolean }>((resolve) =>
      sStudent1.emit("chat:send", { receiverId: teacher2UserId, message: "Spam!", tenantId: tutorTenant2Id }, resolve)
    );
    assert.equal(sendAck2.success, false);

    // Real chat:typing: Unauthorized typing to Teacher 2 is NEVER delivered; authorized typing to Teacher 1 IS delivered
    let teacher2GotTyping = false;
    sTeacher2.on("chat:typing", () => {
      teacher2GotTyping = true;
    });
    const teacher1TypingPromise = new Promise<{ senderId: string; isTyping: boolean }>((resolve) =>
      sTeacher1.once("chat:typing", resolve)
    );
    sStudent1.emit("chat:typing", { receiverId: teacher2UserId, isTyping: true });
    sStudent1.emit("chat:typing", { receiverId: teacher1UserId, isTyping: true });
    const t1Typing = await teacher1TypingPromise;
    assert.equal(t1Typing.senderId, studentUserId);
    assert.equal(t1Typing.isTyping, true);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(teacher2GotTyping, false);

    // REST POST /api/v1/chat/messages emits Socket.IO chat:message once & rejects unenrolled recipient
    const restDenied = await apiJson(baseUrl, "POST", "/api/v1/chat/messages", studentToken, {
      receiverId: teacher2UserId,
      content: "Unauthorized REST",
    });
    assert.equal(restDenied.status, 403);

    const restSocketPromise = new Promise<{ content?: string; message?: string }>((resolve) =>
      sTeacher1.once("chat:message", resolve)
    );
    const restOk = await apiJson(baseUrl, "POST", "/api/v1/chat/messages", studentToken, {
      receiverId: teacher1UserId,
      content: "Hello via REST!",
    });
    assert.equal(restOk.status, 201);
    const restRecv = await restSocketPromise;
    assert.equal(restRecv.content, "Hello via REST!");
    assert.equal(restRecv.message, "Hello via REST!");
  });

  it("2. HIGH & MEDIUM: Student/Teacher/Parent dashboards, resourceType/assignmentId validation, selectedChildId isolation & deadline rules", async () => {
    // Student dashboard math: 9/10 (90%) and 90/100 (90%) -> averageScore = 90 (not 49.5!)
    const sDash = await apiJson(baseUrl, "GET", "/api/v1/students/dashboard", studentToken);
    assert.equal(sDash.status, 200);
    const metrics = (sDash.json.data as { metrics: { averageScore: number; attendanceRate: number; upcomingLiveClassesCount: number } }).metrics;
    assert.equal(metrics.averageScore, 90);
    assert.equal(metrics.attendanceRate, 0); // Cancelled session excluded, future session excluded
    assert.equal(metrics.upcomingLiveClassesCount, 1);

    // students/my-resources validation: 'all' (200), lowercase 'past_paper' (200), invalid 'BOGUS' (400, NOT 500)
    assert.equal((await apiJson(baseUrl, "GET", "/api/v1/students/my-resources?resourceType=all", studentToken)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/v1/students/my-resources?resourceType=past_paper", studentToken)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/v1/students/my-resources?resourceType=BOGUS", studentToken)).status, 400);

    // assignments/teacher/submissions validation: assignmentId=all (200), invalid UUID (400, NOT 500), cross-teacher isolation
    assert.equal((await apiJson(baseUrl, "GET", "/api/v1/assignments/teacher/submissions?assignmentId=all", teacher1Token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/v1/assignments/teacher/submissions?assignmentId=not-a-uuid", teacher1Token)).status, 400);
    const t2Subs = await apiJson(baseUrl, "GET", "/api/v1/assignments/teacher/submissions", teacher2Token);
    assert.equal(t2Subs.status, 200);
    assert.equal((t2Subs.json.data as unknown[]).length, 0);

    // Teacher dashboard distinct student count (student1 has BOTH direct enrollment + package sub -> distinct count = 1, not 2!)
    const tDash = await apiJson(baseUrl, "GET", "/api/v1/teachers/me/dashboard", teacher1Token);
    assert.equal(tDash.status, 200);
    assert.equal((tDash.json.data as { kpis: { totalEnrolledStudents: number } }).kpis.totalEnrolledStudents, 1);

    // Parent dashboard multi-child selectedChildId isolation
    const pChild1 = await apiJson(baseUrl, "GET", `/api/v1/parents/dashboard?childId=${studentProfileId}`, parentToken);
    assert.equal(pChild1.status, 200);
    const pChild1Data = pChild1.json.data as { upcomingLiveSessions: Array<{ id: string }>; announcements: Array<{ title: string }> };
    assert.deepEqual(pChild1Data.upcomingLiveSessions.map((s) => s.id), [liveClass1Id]);
    assert.equal(pChild1Data.announcements.some((a) => a.title === "Beta Notice"), false);

    const pChild2 = await apiJson(baseUrl, "GET", `/api/v1/parents/dashboard?childId=${student2ProfileId}`, parentToken);
    assert.equal(pChild2.status, 200);
    const pChild2Data = pChild2.json.data as { upcomingLiveSessions: Array<{ id: string }>; announcements: Array<{ title: string }> };
    assert.deepEqual(pChild2Data.upcomingLiveSessions.map((s) => s.id), [liveClass2Id]);
    assert.equal(pChild2Data.announcements.some((a) => a.title === "Alpha Notice"), false);

    // Resource view/download: Teacher 1 succeeds via newtoz_user_role GUC; unenrolled Student 2 blocked (404) by FORCE RLS
    assert.equal((await apiJson(baseUrl, "POST", `/api/v1/resources/${resource1Id}/view`, teacher1Token)).status, 200);
    assert.equal((await apiJson(baseUrl, "POST", `/api/v1/resources/${resource1Id}/view`, student2Token)).status, 404);

    // Deadline extensions: reject past date (400), reject cross-tenant Teacher 2 (404), reject STUDENT (403)
    assert.equal(
      (await apiJson(baseUrl, "PATCH", `/api/v1/assignments/${assignment1Id}/extend-deadline`, teacher1Token, { newDueDate: "2020-01-01T00:00:00.000Z" })).status,
      400
    );
    assert.equal(
      (await apiJson(baseUrl, "PATCH", `/api/v1/quizzes/${quiz1Id}/extend-deadline`, teacher1Token, { newDueDate: "2020-01-01T00:00:00.000Z" })).status,
      400
    );
    assert.equal(
      (await apiJson(baseUrl, "PATCH", `/api/v1/quizzes/${quiz1Id}/extend-deadline`, teacher2Token, { extensionHours: 5 })).status,
      404
    );
    assert.equal(
      (await apiJson(baseUrl, "PATCH", `/api/v1/assignments/${assignment1Id}/extend-deadline`, studentToken, { extensionHours: 5 })).status,
      403
    );

    // Class status state-machine: SCHEDULED -> LIVE -> COMPLETED ok, COMPLETED -> LIVE rejected (409)
    assert.equal((await apiJson(baseUrl, "PATCH", `/api/v1/classes/${liveClass1Id}/status`, teacher1Token, { status: "LIVE" })).status, 200);
    assert.equal((await apiJson(baseUrl, "PATCH", `/api/v1/classes/${liveClass1Id}/status`, teacher1Token, { status: "COMPLETED" })).status, 200);
    assert.equal((await apiJson(baseUrl, "PATCH", `/api/v1/classes/${liveClass1Id}/status`, teacher1Token, { status: "LIVE" })).status, 409);
  });

  it("3. HIGH & MEDIUM: Super Admin stats/MRR, Tenant my-features & archive/restore audit logs, Sports UUID/soft-delete/FK/restricted-delete", async () => {
    // Super Admin stats exclude PLATFORM_COMMON (2 solo-tutor tenants, not 3), active students only (2, not 3), Decimal MRR deduped (15000)
    const tStats = await apiJson(baseUrl, "GET", "/api/v1/super-admin/statistics/tenants", superAdminToken);
    assert.equal(tStats.status, 200);
    assert.equal((tStats.json.data as { totalTenants: number }).totalTenants, 2);

    const sStats = await apiJson(baseUrl, "GET", "/api/v1/super-admin/statistics/students", superAdminToken);
    assert.equal(sStats.status, 200);
    assert.equal((sStats.json.data as { totalStudents: number }).totalStudents, 2);

    const mrr = await apiJson(baseUrl, "GET", "/api/v1/super-admin/statistics/mrr", superAdminToken);
    assert.equal(mrr.status, 200);
    assert.equal((mrr.json.data as { monthlyMrr: number; activeSubscriptions: number }).monthlyMrr, 15000);
    assert.equal((mrr.json.data as { activeSubscriptions: number }).activeSubscriptions, 1);

    // Tenant my-features for STUDENT works cleanly without superAdminPrisma fallback
    const sFeat = await apiJson(baseUrl, "GET", "/api/v1/tenants/my-features", studentToken);
    assert.equal(sFeat.status, 200);
    assert.equal((sFeat.json.data as { tenantId: string }).tenantId, platformTenantId);

    // Tenant archive + restore record Super Admin audit logs
    const beforeAuditCount = capturedAudits.length;
    assert.equal((await apiJson(baseUrl, "PATCH", `/api/v1/tenants/${tutorTenant2Id}/archive`, superAdminToken)).status, 200);
    assert.equal((await apiJson(baseUrl, "PATCH", `/api/v1/tenants/${tutorTenant2Id}/restore`, superAdminToken)).status, 200);
    const newAudits = capturedAudits.slice(beforeAuditCount);
    assert.equal(newAudits.some((a) => a.metadataJson?.lifecycleAction === "ARCHIVE"), true);
    assert.equal(newAudits.some((a) => a.metadataJson?.lifecycleAction === "RESTORE"), true);

    // Sports standings rejects invalid tournamentId UUID with 400 (NOT 500)
    assert.equal((await apiJson(baseUrl, "GET", "/api/v1/sports/standings?tournamentId=not-a-uuid", studentToken)).status, 400);

    // Soft-delete team1 -> my-teams & my-team-invitations MUST return 200 [] (NOT 500 crash!)
    assert.equal((await apiJson(baseUrl, "DELETE", `/api/v1/sports/teams/${team1Id}`, adminToken)).status, 200);
    const myTeamsAfterDel = await apiJson(baseUrl, "GET", "/api/v1/sports/my-teams", studentToken);
    assert.equal(myTeamsAfterDel.status, 200);
    assert.deepEqual(myTeamsAfterDel.json.data, []);
    const myInvAfterDel = await apiJson(baseUrl, "GET", "/api/v1/sports/my-team-invitations", studentToken);
    assert.equal(myInvAfterDel.status, 200);
    assert.deepEqual(myInvAfterDel.json.data, []);

    // Sports fixture PATCH rejects soft-deleted team1Id (400 INVALID_FIXTURE_TEAM)
    const badFixtureTeam = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${fixture1Id}`, adminToken, {
      homeTeamId: team1Id,
    });
    assert.equal(badFixtureTeam.status, 400);
    assert.equal(badFixtureTeam.json.code, "INVALID_FIXTURE_TEAM");

    // Restricted deletion: tournament with bracket -> 409; fixture with live update -> 409
    await postgresPrisma.$executeRaw`
      INSERT INTO public."TournamentBracket" (id, tenant_id, tournament_id, type, stage, stage_name, status, created_at, updated_at)
      VALUES (gen_random_uuid(), ${platformTenantId}::uuid, ${tournament1Id}::uuid, 'KNOCKOUT', 1, 'Quarter Finals', 'active', NOW(), NOW())
    `;
    const delTournBlocked = await apiJson(baseUrl, "DELETE", `/api/v1/sports/tournaments/${tournament1Id}`, adminToken);
    assert.equal(delTournBlocked.status, 409);
    assert.equal(delTournBlocked.json.code, "TOURNAMENT_HAS_BRACKETS");

    await postgresPrisma.$executeRaw`
      INSERT INTO public."LiveMatchUpdate" (id, tenant_id, fixture_id, home_score, away_score, period, updated_by, created_at)
      VALUES (gen_random_uuid(), ${platformTenantId}::uuid, ${fixture1Id}::uuid, 10, 5, 1, ${adminUserId}::uuid, NOW())
    `;
    const delFixBlocked = await apiJson(baseUrl, "DELETE", `/api/v1/sports/fixtures/${fixture1Id}`, adminToken);
    assert.equal(delFixBlocked.status, 409);
    assert.equal(delFixBlocked.json.code, "FIXTURE_HAS_DEPENDENCIES");
  });

  it("4. Step A.3.1 Fix 1 & Fix 4A/B: Socket.IO TeacherProfile.id & StudentProfile.id delivery, REST dedupe count===1, chat:read, live_class:join & chat eligibility edge cases", async () => {
    const connectSocket = (token: string) =>
      new Promise<Socket>((resolve, reject) => {
        const s = socketClient(baseUrl, { transports: ["websocket"], reconnection: false, auth: { token } });
        openSockets.push(s);
        s.once("connect", () => resolve(s));
        s.once("connect_error", reject);
      });

    const [sStudent1, sStudent2, sTeacher1, sTeacher2] = await Promise.all([
      connectSocket(studentToken),
      connectSocket(student2Token),
      connectSocket(teacher1Token),
      connectSocket(teacher2Token),
    ]);

    // Fix 1A: Student 1 sends chat:send using TeacherProfile.id -> Teacher 1 User.id socket receives it; Teacher 2 does NOT
    let teacher2LeakCount = 0;
    sTeacher2.on("chat:message", () => {
      teacher2LeakCount += 1;
    });
    const t1FromProfileId = new Promise<{ senderId: string; receiverId: string; content: string; message: string }>((resolve) =>
      sTeacher1.once("chat:message", resolve)
    );
    const ackProf1 = await new Promise<{ success: boolean; data?: { receiverId: string } }>((resolve) =>
      sStudent1.emit("chat:send", { receiverId: teacher1ProfileId, content: "Via TeacherProfile.id" }, resolve)
    );
    assert.equal(ackProf1.success, true);
    assert.equal(ackProf1.data?.receiverId, teacher1UserId);
    const recv1 = await t1FromProfileId;
    assert.equal(recv1.receiverId, teacher1UserId);
    assert.equal(recv1.content, "Via TeacherProfile.id");
    assert.equal(recv1.message, "Via TeacherProfile.id");

    // Fix 1B: Teacher 1 sends chat:send using StudentProfile.id -> Student 1 User.id socket receives it
    const s1FromProfileId = new Promise<{ senderId: string; receiverId: string; content: string; message: string }>((resolve) =>
      sStudent1.once("chat:message", resolve)
    );
    const ackProf2 = await new Promise<{ success: boolean; data?: { receiverId: string } }>((resolve) =>
      sTeacher1.emit("chat:send", { receiverId: studentProfileId, message: "Via StudentProfile.id" }, resolve)
    );
    assert.equal(ackProf2.success, true);
    assert.equal(ackProf2.data?.receiverId, studentUserId);
    const recv2 = await s1FromProfileId;
    assert.equal(recv2.receiverId, studentUserId);
    assert.equal(recv2.content, "Via StudentProfile.id");
    assert.equal(recv2.message, "Via StudentProfile.id");

    // Fix 1C: REST POST /api/v1/chat/messages with spoofed tenantId emits EXACTLY ONE Socket.IO event (no duplicates)
    let restEmitCount = 0;
    let lastRestPayload: { tenantId?: string; content?: string; message?: string } | null = null;
    const onRestMsg = (p: { tenantId?: string; content?: string; message?: string }) => {
      restEmitCount += 1;
      lastRestPayload = p;
    };
    sTeacher1.on("chat:message", onRestMsg);
    const restSpoofRes = await apiJson(baseUrl, "POST", "/api/v1/chat/messages", studentToken, {
      receiverId: teacher1UserId,
      content: "Single emit check",
      tenantId: tutorTenant2Id,
    });
    assert.equal(restSpoofRes.status, 201);
    await new Promise((r) => setTimeout(r, 150));
    sTeacher1.off("chat:message", onRestMsg);
    assert.equal(restEmitCount, 1);
    assert.equal((lastRestPayload as { tenantId?: string } | null)?.tenantId, tutorTenant1Id);
    assert.equal(teacher2LeakCount, 0);

    // Fix 4B: chat:read emits to original sender for enrolled pair
    const readEvtPromise = new Promise<{ readerId: string }>((resolve) => sStudent1.once("chat:read", resolve));
    sTeacher1.emit("chat:read", { partnerId: studentUserId });
    const readEvt = await readEvtPromise;
    assert.equal(readEvt.readerId, teacher1UserId);

    // Fix 4B: live_class:join enrolled Student 1 -> success: true; unenrolled Student 2 -> success: false
    const joinOk = await new Promise<{ success: boolean }>((resolve) =>
      sStudent1.emit("live_class:join", { classId: liveClass1Id }, resolve)
    );
    assert.equal(joinOk.success, true);
    const joinDenied = await new Promise<{ success: boolean }>((resolve) =>
      sStudent2.emit("live_class:join", { classId: liveClass1Id }, resolve)
    );
    assert.equal(joinDenied.success, false);

    // Fix 4A: Chat eligibility edge cases (PARENT, SUPER_ADMIN, self, TEACHER->unenrolled STUDENT)
    const parentElig = await apiJson(baseUrl, "GET", `/api/v1/chat/eligibility/${teacher1UserId}`, parentToken);
    assert.equal(parentElig.status, 200);
    assert.equal((parentElig.json.data as { isEnrolled: boolean; partner: unknown }).isEnrolled, false);
    assert.equal((parentElig.json.data as { partner: unknown }).partner, null);

    assert.equal((await apiJson(baseUrl, "GET", `/api/v1/chat/eligibility/${teacher1UserId}`, superAdminToken)).status, 403);
    assert.equal((await apiJson(baseUrl, "GET", `/api/v1/chat/eligibility/${studentUserId}`, studentToken)).status, 400);

    const t1Unenrolled = await apiJson(baseUrl, "GET", `/api/v1/chat/eligibility/${student2UserId}`, teacher1Token);
    assert.equal(t1Unenrolled.status, 200);
    assert.equal((t1Unenrolled.json.data as { isEnrolled: boolean; partner: unknown }).isEnrolled, false);
    assert.equal((t1Unenrolled.json.data as { partner: unknown }).partner, null);
  });

  it("5. Step A.3.1 Fix 2, Fix 3 & Fix 4C/D: Package live session endTime filter, strict pagination on all 4 routes, Student resource counters & Sports negative/RBAC tests", async () => {
    // Fix 2: Package-only course with 1 upcoming session + 1 past unclosed SCHEDULED session -> only upcoming returned
    const pkgCourseId = crypto.randomUUID();
    const upcomingSessId = crypto.randomUUID();
    const pastUnclosedSessId = crypto.randomUUID();
    await postgresPrisma.$executeRaw`
      INSERT INTO public."Course" (id, tenant_id, teacher_id, title, slug, subject, grade_level, is_published, created_at, updated_at)
      VALUES (${pkgCourseId}::uuid, ${tutorTenant1Id}::uuid, ${teacher1ProfileId}::uuid, 'Package-Only Mechanics', 'pkg-only-mech-a31', 'Physics', 'Grade 12', TRUE, NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."PackageCourse" (id, tenant_id, package_id, course_id, created_at)
      VALUES (gen_random_uuid(), ${tutorTenant1Id}::uuid, ${package1Id}::uuid, ${pkgCourseId}::uuid, NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."LiveClassSession" (id, tenant_id, course_id, package_id, teacher_id, title, subject, platform, meeting_url, start_time, end_time, status, created_at, updated_at)
      VALUES
        (${upcomingSessId}::uuid, ${tutorTenant1Id}::uuid, ${pkgCourseId}::uuid, ${package1Id}::uuid, ${teacher1ProfileId}::uuid, 'Upcoming Pkg Live', 'Physics', 'ZOOM', 'https://zoom.us/j/501', NOW() + INTERVAL '4 hours', NOW() + INTERVAL '5 hours', 'SCHEDULED', NOW(), NOW()),
        (${pastUnclosedSessId}::uuid, ${tutorTenant1Id}::uuid, ${pkgCourseId}::uuid, ${package1Id}::uuid, ${teacher1ProfileId}::uuid, 'Past Unclosed Pkg Live', 'Physics', 'ZOOM', 'https://zoom.us/j/502', NOW() - INTERVAL '4 hours', NOW() - INTERVAL '3 hours', 'SCHEDULED', NOW(), NOW())
    `;

    const myCoursesRes = await apiJson(baseUrl, "GET", "/api/v1/students/my-courses", studentToken);
    assert.equal(myCoursesRes.status, 200);
    const pkgCourse = (myCoursesRes.json.data as Array<{ id: string; enrollmentType: string; liveClasses: Array<{ id: string }> }>).find(
      (c) => c.id === pkgCourseId
    );
    assert.ok(pkgCourse);
    assert.equal(pkgCourse.enrollmentType, "PACKAGE");
    assert.deepEqual(
      pkgCourse.liveClasses.map((s) => s.id),
      [upcomingSessId]
    );

    // Fix 3: Strict pagination validation on ALL 4 endpoints
    const paginatedEndpoints: Array<{ url: string; token: string }> = [
      { url: "/api/v1/assignments/teacher/submissions", token: teacher1Token },
      { url: "/api/v1/courses/my-courses", token: teacher1Token },
      { url: "/api/v1/packages/my-packages", token: teacher1Token },
      { url: "/api/v1/tenants/archived", token: superAdminToken },
    ];
    const invalidQueries = [
      "?page=abc",
      "?limit=abc",
      "?page=-1",
      "?limit=0",
      "?page=1.5",
      "?limit=2.5",
      "?limit=101",
    ];
    for (const ep of paginatedEndpoints) {
      const defRes = await apiJson(baseUrl, "GET", ep.url, ep.token);
      assert.equal(defRes.status, 200);
      assert.equal((defRes.json.meta as { page: number }).page, 1);

      const page1Res = await apiJson(baseUrl, "GET", `${ep.url}?page=1&limit=1`, ep.token);
      assert.equal(page1Res.status, 200);
      assert.equal((page1Res.json.meta as { limit: number }).limit, 1);

      const emptyPageRes = await apiJson(baseUrl, "GET", `${ep.url}?page=99&limit=10`, ep.token);
      assert.equal(emptyPageRes.status, 200);
      assert.deepEqual(emptyPageRes.json.data, []);

      for (const badQ of invalidQueries) {
        const badRes = await apiJson(baseUrl, "GET", `${ep.url}${badQ}`, ep.token);
        assert.equal(badRes.status, 400, `Expected 400 for ${ep.url}${badQ}, got ${badRes.status}`);
      }
    }

    // Fix 4C: Enrolled Student 1 increments LibraryResource view_count & download_count in DB
    const beforeCounts = await postgresPrisma.$queryRaw<Array<{ view_count: number; download_count: number }>>`
      SELECT view_count, download_count FROM public."LibraryResource" WHERE id = ${resource1Id}::uuid
    `;
    assert.equal((await apiJson(baseUrl, "POST", `/api/v1/resources/${resource1Id}/view`, studentToken)).status, 200);
    assert.equal((await apiJson(baseUrl, "POST", `/api/v1/resources/${resource1Id}/download`, studentToken)).status, 200);
    const afterCounts = await postgresPrisma.$queryRaw<Array<{ view_count: number; download_count: number }>>`
      SELECT view_count, download_count FROM public."LibraryResource" WHERE id = ${resource1Id}::uuid
    `;
    assert.equal(afterCounts[0].view_count, beforeCounts[0].view_count + 1);
    assert.equal(afterCounts[0].download_count, beforeCounts[0].download_count + 1);

    // Fix 4D: Sports happy-path standings, negative validations & 403 RBAC checks
    const standingsRes = await apiJson(baseUrl, "GET", "/api/v1/sports/standings", studentToken);
    assert.equal(standingsRes.status, 200);
    const groups = standingsRes.json.data as Array<{ rows: Array<{ rank: number; team: string; points: number }> }>;
    assert.equal(groups[0]?.rows[0]?.rank, 1);
    assert.equal(groups[0]?.rows[0]?.team, "Colombo Lions");
    assert.equal(groups[0]?.rows[0]?.points, 3);

    const activeTeam2Id = crypto.randomUUID();
    await postgresPrisma.$executeRaw`
      INSERT INTO public."SportsTeam" (id, tenant_id, sport_name, name, coach_name, created_at, updated_at)
      VALUES (${activeTeam2Id}::uuid, ${platformTenantId}::uuid, 'Cricket', 'Galle Sharks', 'Coach Silva', NOW(), NOW())
    `;
    const badCoach = await apiJson(baseUrl, "PATCH", `/api/v1/sports/teams/${activeTeam2Id}`, adminToken, {
      coachId: crypto.randomUUID(),
    });
    assert.equal(badCoach.status, 400);
    assert.equal(badCoach.json.code, "INVALID_COACH_ID");

    const badDates = await apiJson(baseUrl, "PATCH", `/api/v1/sports/tournaments/${tournament1Id}`, adminToken, {
      startDate: "2027-06-10T00:00:00.000Z",
      endDate: "2027-06-01T00:00:00.000Z",
    });
    assert.equal(badDates.status, 400);
    assert.equal(badDates.json.code, "INVALID_TOURNAMENT_DATES");

    const sameTeams = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${fixture1Id}`, adminToken, {
      homeTeamId: activeTeam2Id,
      awayTeamId: activeTeam2Id,
    });
    assert.equal(sameTeams.status, 400);
    assert.equal(sameTeams.json.code, "SAME_FIXTURE_TEAMS");

    const badTournFk = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${fixture1Id}`, adminToken, {
      tournamentId: crypto.randomUUID(),
    });
    assert.equal(badTournFk.status, 400);
    assert.equal(badTournFk.json.code, "INVALID_TOURNAMENT_ID");

    // 403 RBAC checks on Sports admin routes for non-admin STUDENT
    assert.equal((await apiJson(baseUrl, "DELETE", `/api/v1/sports/teams/${activeTeam2Id}`, studentToken)).status, 403);
    assert.equal((await apiJson(baseUrl, "PATCH", `/api/v1/sports/tournaments/${tournament1Id}`, studentToken, { winPoints: 5 })).status, 403);
    assert.equal((await apiJson(baseUrl, "DELETE", `/api/v1/sports/tournaments/${tournament1Id}`, studentToken)).status, 403);
    assert.equal((await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${fixture1Id}`, studentToken, { venue: "X" })).status, 403);
    assert.equal((await apiJson(baseUrl, "DELETE", `/api/v1/sports/fixtures/${fixture1Id}`, studentToken)).status, 403);
  });

  it("6. Step A.3.3 Fix 1 & Fix 2: General PATCH /classes/:id state machine + ownership & Socket.IO chat:read profile-ID + tenant isolation", async () => {
    // --- Fix 1: General Class PATCH Status Transition Bypass & Ownership ---
    const freshClassId = crypto.randomUUID();
    const startTs = new Date(Date.now() + 2 * 3600_000);
    const endTs = new Date(Date.now() + 3 * 3600_000);
    await postgresPrisma.$executeRaw`
      INSERT INTO public."LiveClassSession" (id, tenant_id, teacher_id, course_id, title, platform, meeting_url, start_time, end_time, status, created_at, updated_at)
      VALUES (${freshClassId}::uuid, ${tutorTenant1Id}::uuid, ${teacher1ProfileId}::uuid, ${course1Id}::uuid, 'Step A.3.3 State Machine Class', 'ZOOM', 'https://zoom.us/j/999000111', ${startTs}, ${endTs}, 'SCHEDULED'::"LiveClassStatus", NOW(), NOW())
    `;

    // Valid non-status update via PATCH /api/v1/classes/:id succeeds
    const nonStatusUpd = await apiJson(baseUrl, "PATCH", `/api/v1/classes/${freshClassId}`, teacher1Token, {
      title: "Updated State Machine Class",
    });
    assert.equal(nonStatusUpd.status, 200);
    assert.equal((nonStatusUpd.json.data as { title: string }).title, "Updated State Machine Class");

    // Unauthorized cross-tenant Teacher 2 cannot update via either PATCH endpoint (404 under RLS + ownership)
    assert.equal(
      (await apiJson(baseUrl, "PATCH", `/api/v1/classes/${freshClassId}`, teacher2Token, { status: "LIVE" })).status,
      404
    );
    assert.equal(
      (await apiJson(baseUrl, "PATCH", `/api/v1/classes/${freshClassId}/status`, teacher2Token, { status: "LIVE" })).status,
      404
    );

    // Invalid transition SCHEDULED -> COMPLETED via general PATCH /api/v1/classes/:id MUST be rejected with 409
    const invalidGen1 = await apiJson(baseUrl, "PATCH", `/api/v1/classes/${freshClassId}`, teacher1Token, {
      status: "COMPLETED",
    });
    assert.equal(invalidGen1.status, 409);
    assert.equal(invalidGen1.json.code, "INVALID_STATUS_TRANSITION");

    // Valid transition SCHEDULED -> LIVE via general PATCH /api/v1/classes/:id succeeds
    const validGenLive = await apiJson(baseUrl, "PATCH", `/api/v1/classes/${freshClassId}`, teacher1Token, {
      status: "LIVE",
    });
    assert.equal(validGenLive.status, 200);
    assert.equal((validGenLive.json.data as { status: string }).status, "LIVE");

    // Valid transition LIVE -> COMPLETED via PATCH /api/v1/classes/:id/status succeeds
    const validStatusComp = await apiJson(baseUrl, "PATCH", `/api/v1/classes/${freshClassId}/status`, teacher1Token, {
      status: "COMPLETED",
    });
    assert.equal(validStatusComp.status, 200);
    assert.equal((validStatusComp.json.data as { status: string }).status, "COMPLETED");

    // Terminal state COMPLETED cannot revert via EITHER PATCH /classes/:id or PATCH /classes/:id/status (409)
    const terminalBypass = await apiJson(baseUrl, "PATCH", `/api/v1/classes/${freshClassId}`, teacher1Token, {
      status: "LIVE",
    });
    assert.equal(terminalBypass.status, 409);
    assert.equal(terminalBypass.json.code, "INVALID_STATUS_TRANSITION");

    const terminalStatus = await apiJson(baseUrl, "PATCH", `/api/v1/classes/${freshClassId}/status`, teacher1Token, {
      status: "SCHEDULED",
    });
    assert.equal(terminalStatus.status, 409);
    assert.equal(terminalStatus.json.code, "INVALID_STATUS_TRANSITION");

    // --- Fix 2: Socket.IO chat:read Profile-ID Resolution & Cross-Tenant Isolation ---
    const connectSocket = (token: string) =>
      new Promise<Socket>((resolve, reject) => {
        const s = socketClient(baseUrl, { auth: { token }, transports: ["websocket"], reconnection: false });
        openSockets.push(s);
        s.once("connect", () => resolve(s));
        s.once("connect_error", reject);
      });

    const t1Sock = await connectSocket(teacher1Token);
    const s1Sock = await connectSocket(studentToken);
    const t2Sock = await connectSocket(teacher2Token);

    try {
      // Teacher 1 sends unread message to Student 1
      const sendToStudent = await new Promise<{ success: boolean }>((resolve) => {
        t1Sock.emit("chat:send", { receiverId: studentProfileId, content: "Unread from Teacher 1" }, resolve);
      });
      assert.equal(sendToStudent.success, true);

      // Student 1 marks read using TeacherProfile.id + spoofed tenantId -> resolves Teacher 1 User.id & notifies Teacher 1
      const t1ReadEvent = new Promise<{ readerId: string }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Teacher 1 did not receive chat:read")), 4000);
        t1Sock.once("chat:read", (p: { readerId: string }) => {
          clearTimeout(timer);
          resolve(p);
        });
      });
      const s1ReadAck = await new Promise<{ success: boolean; count?: number; partnerUserId?: string }>((resolve) => {
        s1Sock.emit("chat:read", { partnerId: teacher1ProfileId, tenantId: tutorTenant2Id }, resolve);
      });
      assert.equal(s1ReadAck.success, true);
      assert.equal(s1ReadAck.partnerUserId, teacher1UserId);
      assert.ok((s1ReadAck.count ?? 0) >= 1);
      assert.equal((await t1ReadEvent).readerId, studentUserId);

      // Student 1 sends unread message to Teacher 1
      const sendToTeacher = await new Promise<{ success: boolean }>((resolve) => {
        s1Sock.emit("chat:send", { receiverId: teacher1ProfileId, content: "Unread from Student 1" }, resolve);
      });
      assert.equal(sendToTeacher.success, true);

      // Teacher 1 marks read using StudentProfile.id -> resolves Student 1 User.id & notifies Student 1
      const s1ReadEvent = new Promise<{ readerId: string }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Student 1 did not receive chat:read")), 4000);
        s1Sock.once("chat:read", (p: { readerId: string }) => {
          clearTimeout(timer);
          resolve(p);
        });
      });
      const t1ReadAck = await new Promise<{ success: boolean; count?: number; partnerUserId?: string }>((resolve) => {
        t1Sock.emit("chat:read", { partnerId: studentProfileId }, resolve);
      });
      assert.equal(t1ReadAck.success, true);
      assert.equal(t1ReadAck.partnerUserId, studentUserId);
      assert.ok((t1ReadAck.count ?? 0) >= 1);
      assert.equal((await s1ReadEvent).readerId, teacher1UserId);

      // Cross-tenant unauthorized Teacher 2 attempts chat:read against Student 1 -> rejected, no event emitted
      let unauthorizedReadReceived = false;
      s1Sock.on("chat:read", () => {
        unauthorizedReadReceived = true;
      });
      const unauthAck1 = await new Promise<{ success: boolean }>((resolve) => {
        t2Sock.emit("chat:read", { partnerId: studentUserId, tenantId: tutorTenant1Id }, resolve);
      });
      const unauthAck2 = await new Promise<{ success: boolean }>((resolve) => {
        t2Sock.emit("chat:read", { partnerId: studentProfileId }, resolve);
      });
      assert.equal(unauthAck1.success, false);
      assert.equal(unauthAck2.success, false);
      await new Promise((r) => setTimeout(r, 150));
      assert.equal(unauthorizedReadReceived, false);
    } finally {
      t1Sock.disconnect();
      s1Sock.disconnect();
      t2Sock.disconnect();
    }
  });

  it("7. Step A.3.3 Fix 3, Fix 4 & Fix 5: Tournament delete dependencies, Invitation expiry/deleted-team/duplicate & Fixture creation validation", async () => {
    // --- Fix 3: Tournament Deletion Dependency Validation ---
    const tournWithFixId = crypto.randomUUID();
    const tournWithBrkId = crypto.randomUUID();
    const tournCleanId = crypto.randomUUID();
    const tStart = new Date(Date.now() + 24 * 3600_000);
    const tEnd = new Date(Date.now() + 10 * 24 * 3600_000);

    for (const [tid, name] of [
      [tournWithFixId, "Fixture-Blocked Cup"],
      [tournWithBrkId, "Bracket-Blocked Cup"],
      [tournCleanId, "Clean Deletable Cup"],
    ] as const) {
      await postgresPrisma.$executeRaw`
        INSERT INTO public."SportsTournament" (id, tenant_id, name, sport_name, category, format, start_date, end_date, venue, organizer, status, trophy_title, description, created_at, updated_at)
        VALUES (${tid}::uuid, ${platformTenantId}::uuid, ${name}, 'Cricket', 'U19', 'League', ${tStart}, ${tEnd}, 'Colombo', 'Newtoz', 'upcoming', 'Cup', 'Test', NOW(), NOW())
      `;
    }

    await postgresPrisma.$executeRaw`
      INSERT INTO public."SportsFixture" (id, tenant_id, tournament_id, sport_name, home_team, away_team, competition_name, start_time, venue, status, created_at, updated_at)
      VALUES (gen_random_uuid(), ${platformTenantId}::uuid, ${tournWithFixId}::uuid, 'Cricket', 'Team X', 'Team Y', 'Fixture-Blocked Cup', ${new Date(Date.now() + 48 * 3600_000)}, 'Colombo', 'UPCOMING'::"MatchStatus", NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."TournamentBracket" (id, tenant_id, tournament_id, type, stage, stage_name, status, created_at, updated_at)
      VALUES (gen_random_uuid(), ${platformTenantId}::uuid, ${tournWithBrkId}::uuid, 'KNOCKOUT', 1, 'Round 1', 'pending', NOW(), NOW())
    `;

    const delFixTourn = await apiJson(baseUrl, "DELETE", `/api/v1/sports/tournaments/${tournWithFixId}`, adminToken);
    assert.equal(delFixTourn.status, 409);
    assert.equal(delFixTourn.json.code, "TOURNAMENT_HAS_FIXTURES");

    const delBrkTourn = await apiJson(baseUrl, "DELETE", `/api/v1/sports/tournaments/${tournWithBrkId}`, adminToken);
    assert.equal(delBrkTourn.status, 409);
    assert.equal(delBrkTourn.json.code, "TOURNAMENT_HAS_BRACKETS");

    const delCleanTourn = await apiJson(baseUrl, "DELETE", `/api/v1/sports/tournaments/${tournCleanId}`, adminToken);
    assert.equal(delCleanTourn.status, 200);
    const cleanCheck = await postgresPrisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM public."SportsTournament" WHERE id = ${tournCleanId}::uuid
    `;
    assert.equal(cleanCheck.length, 0);

    // --- Fix 4: Sports Invitation Expiry, Deleted Team, Ownership, Accepted, Declined & Duplicate ---
    const invTeamAId = crypto.randomUUID();
    const invTeamBId = crypto.randomUUID();
    const invTeamExpId = crypto.randomUUID();
    const invTeamDelId = crypto.randomUUID();
    for (const [teamId, name, deleted] of [
      [invTeamAId, "Kandy Falcons", false],
      [invTeamBId, "Matara Hawks", false],
      [invTeamExpId, "Jaffna Cobras", false],
      [invTeamDelId, "Deleted Vipers", true],
    ] as const) {
      await postgresPrisma.$executeRaw`
        INSERT INTO public."SportsTeam" (id, tenant_id, sport_name, name, coach_name, status, deleted_at, created_at, updated_at)
        VALUES (${teamId}::uuid, ${platformTenantId}::uuid, 'Cricket', ${name}, 'Coach Perera', 'active', ${deleted ? new Date() : null}, NOW(), NOW())
      `;
    }

    const invAcceptId = crypto.randomUUID();
    const invDeclineId = crypto.randomUUID();
    const invExpiredId = crypto.randomUUID();
    const invDeletedTeamId = crypto.randomUUID();
    const futureExp = new Date(Date.now() + 7 * 24 * 3600_000);
    const pastExp = new Date(Date.now() - 3600_000);

    for (const [invId, teamId, exp] of [
      [invAcceptId, invTeamAId, futureExp],
      [invDeclineId, invTeamBId, futureExp],
      [invExpiredId, invTeamExpId, pastExp],
      [invDeletedTeamId, invTeamDelId, futureExp],
    ] as const) {
      await postgresPrisma.$executeRaw`
        INSERT INTO public."SportsTeamInvitation" (id, tenant_id, team_id, user_id, invite_code, status, expires_at, created_at, updated_at)
        VALUES (${invId}::uuid, ${platformTenantId}::uuid, ${teamId}::uuid, ${studentUserId}::uuid, ${`INV-${invId.slice(0, 8)}`}, 'PENDING', ${exp}, NOW(), NOW())
      `;
    }

    // Expired invitation rejected (409 INVITATION_EXPIRED)
    const expRes = await apiJson(baseUrl, "POST", `/api/v1/sports/invitations/${invExpiredId}/respond`, studentToken, {
      decision: "ACCEPTED",
    });
    assert.equal(expRes.status, 409);
    assert.equal(expRes.json.code, "INVITATION_EXPIRED");

    // Deleted-team invitation rejected (409 INVITATION_TEAM_DELETED)
    const delTeamRes = await apiJson(baseUrl, "POST", `/api/v1/sports/invitations/${invDeletedTeamId}/respond`, studentToken, {
      decision: "ACCEPTED",
    });
    assert.equal(delTeamRes.status, 409);
    assert.equal(delTeamRes.json.code, "INVITATION_TEAM_DELETED");

    // Wrong student (Student 2) cannot respond to Student 1's invitation (404)
    const wrongOwnerRes = await apiJson(baseUrl, "POST", `/api/v1/sports/invitations/${invAcceptId}/respond`, student2Token, {
      decision: "ACCEPTED",
    });
    assert.equal(wrongOwnerRes.status, 404);

    // Valid ACCEPTED response succeeds, then duplicate response rejected (409 INVITATION_ALREADY_RESPONDED)
    const accRes = await apiJson(baseUrl, "POST", `/api/v1/sports/invitations/${invAcceptId}/respond`, studentToken, {
      decision: "ACCEPTED",
    });
    assert.equal(accRes.status, 200);
    assert.equal((accRes.json.data as { status: string }).status, "ACCEPTED");

    const dupAccRes = await apiJson(baseUrl, "POST", `/api/v1/sports/invitations/${invAcceptId}/respond`, studentToken, {
      decision: "DECLINED",
    });
    assert.equal(dupAccRes.status, 409);
    assert.equal(dupAccRes.json.code, "INVITATION_ALREADY_RESPONDED");

    // Valid DECLINED response normalizes to DB status REJECTED (per 000002 trigger), then duplicate response rejected (409 INVITATION_ALREADY_RESPONDED)
    const decRes = await apiJson(baseUrl, "POST", `/api/v1/sports/invitations/${invDeclineId}/respond`, studentToken, {
      decision: "DECLINED",
    });
    assert.equal(decRes.status, 200);
    assert.equal((decRes.json.data as { status: string }).status, "REJECTED");

    const dupDecRes = await apiJson(baseUrl, "POST", `/api/v1/sports/invitations/${invDeclineId}/respond`, studentToken, {
      decision: "ACCEPTED",
    });
    assert.equal(dupDecRes.status, 409);
    assert.equal(dupDecRes.json.code, "INVITATION_ALREADY_RESPONDED");

    // --- Fix 5: Sports Fixture Creation Validation (POST /api/v1/sports/fixtures) ---
    const inactiveTeamId = crypto.randomUUID();
    const footballTeamId = crypto.randomUUID();
    const nonPartTeamId = crypto.randomUUID();
    const completedTournId = crypto.randomUUID();
    const activeTournId = crypto.randomUUID();

    await postgresPrisma.$executeRaw`
      INSERT INTO public."SportsTeam" (id, tenant_id, sport_name, name, coach_name, status, created_at, updated_at)
      VALUES
        (${inactiveTeamId}::uuid, ${platformTenantId}::uuid, 'Cricket', 'Inactive Tigers', 'Coach A', 'inactive', NOW(), NOW()),
        (${footballTeamId}::uuid, ${platformTenantId}::uuid, 'Football', 'Colombo Strikers', 'Coach B', 'active', NOW(), NOW()),
        (${nonPartTeamId}::uuid, ${platformTenantId}::uuid, 'Cricket', 'Outside Eleven', 'Coach C', 'active', NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."SportsTournament" (id, tenant_id, name, sport_name, category, format, start_date, end_date, venue, organizer, status, participating_teams, teams_count, trophy_title, description, created_at, updated_at)
      VALUES
        (${completedTournId}::uuid, ${platformTenantId}::uuid, 'Finished Cup', 'Cricket', 'U19', 'League', ${tStart}, ${tEnd}, 'Colombo', 'Newtoz', 'completed', ARRAY[]::text[], 0, 'Cup', 'Done', NOW(), NOW()),
        (${activeTournId}::uuid, ${platformTenantId}::uuid, 'Active Premier Cup', 'Cricket', 'U19', 'League', ${tStart}, ${tEnd}, 'Colombo', 'Newtoz', 'active', ARRAY[${invTeamAId}, ${invTeamBId}]::text[], 2, 'Premier Cup', 'Active', NOW(), NOW())
    `;

    const validStartIso = new Date(tStart.getTime() + 24 * 3600_000).toISOString();
    const outOfRangeIso = new Date(tEnd.getTime() + 48 * 3600_000).toISOString();

    const baseFixturePayload = {
      tenantId: platformTenantId,
      tournamentId: activeTournId,
      sportName: "Cricket",
      homeTeam: "Kandy Falcons",
      awayTeam: "Matara Hawks",
      homeTeamId: invTeamAId,
      awayTeamId: invTeamBId,
      competitionName: "Active Premier Cup",
      startTime: validStartIso,
      venue: "Galle Stadium",
    };

    // Identical homeTeamId and awayTeamId -> 400 SAME_FIXTURE_TEAMS
    const fSame = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...baseFixturePayload,
      awayTeamId: invTeamAId,
    });
    assert.equal(fSame.status, 400);
    assert.equal(fSame.json.code, "SAME_FIXTURE_TEAMS");

    // Deleted team -> 400 INVALID_FIXTURE_TEAM
    const fDelTeam = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...baseFixturePayload,
      awayTeamId: invTeamDelId,
    });
    assert.equal(fDelTeam.status, 400);
    assert.equal(fDelTeam.json.code, "INVALID_FIXTURE_TEAM");

    // Inactive team -> 400 INACTIVE_FIXTURE_TEAM
    const fInactiveTeam = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...baseFixturePayload,
      awayTeamId: inactiveTeamId,
    });
    assert.equal(fInactiveTeam.status, 400);
    assert.equal(fInactiveTeam.json.code, "INACTIVE_FIXTURE_TEAM");

    // Non-existent tournament -> 400 INVALID_TOURNAMENT_ID
    const fBadTourn = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...baseFixturePayload,
      tournamentId: crypto.randomUUID(),
    });
    assert.equal(fBadTourn.status, 400);
    assert.equal(fBadTourn.json.code, "INVALID_TOURNAMENT_ID");

    // Completed/inactive tournament -> 400 INACTIVE_TOURNAMENT
    const fInactiveTourn = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...baseFixturePayload,
      tournamentId: completedTournId,
    });
    assert.equal(fInactiveTourn.status, 400);
    assert.equal(fInactiveTourn.json.code, "INACTIVE_TOURNAMENT");

    // startTime outside tournament dates -> 400 FIXTURE_OUTSIDE_TOURNAMENT_DATES
    const fOutDates = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...baseFixturePayload,
      startTime: outOfRangeIso,
    });
    assert.equal(fOutDates.status, 400);
    assert.equal(fOutDates.json.code, "FIXTURE_OUTSIDE_TOURNAMENT_DATES");

    // Team sport mismatch -> 400 TEAM_TOURNAMENT_SPORT_MISMATCH
    const fWrongSport = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...baseFixturePayload,
      awayTeamId: footballTeamId,
    });
    assert.equal(fWrongSport.status, 400);
    assert.equal(fWrongSport.json.code, "TEAM_TOURNAMENT_SPORT_MISMATCH");

    // Team not in participatingTeams -> 400 TEAM_NOT_IN_TOURNAMENT
    const fNotPart = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...baseFixturePayload,
      awayTeamId: nonPartTeamId,
    });
    assert.equal(fNotPart.status, 400);
    assert.equal(fNotPart.json.code, "TEAM_NOT_IN_TOURNAMENT");

    // Valid fixture creation -> 201
    const fValid = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, baseFixturePayload);
    assert.equal(fValid.status, 201);
    assert.equal((fValid.json.data as { tournamentId: string }).tournamentId, activeTournId);
  });

  it("8. Step A.3.5 Closure: updateFixture parity + sportName consistency + cross-tenant/same-tenant/expired-state & PG17 FORCE RLS catalog audit", async () => {
    // --- Seed fixtures/teams/tournaments for Fix 1 & Fix 2 ---
    const teamHomeId = crypto.randomUUID();
    const teamAwayId = crypto.randomUUID();
    const teamAltPartId = crypto.randomUUID();
    const teamOutsideId = crypto.randomUUID();
    const teamInactiveId = crypto.randomUUID();
    const teamDeletedId = crypto.randomUUID();
    const teamFootballId = crypto.randomUUID();
    const teamOtherTenantId = crypto.randomUUID();

    const tournActiveId = crypto.randomUUID();
    const tournOtherActiveId = crypto.randomUUID();
    const tournCompletedId = crypto.randomUUID();
    const tournOtherTenantId = crypto.randomUUID();

    const tStart = new Date(Date.now() + 24 * 3600_000);
    const tEnd = new Date(Date.now() + 10 * 24 * 3600_000);
    const inWindowStart = new Date(tStart.getTime() + 48 * 3600_000).toISOString();
    const outWindowStart = new Date(tEnd.getTime() + 72 * 3600_000).toISOString();

    await postgresPrisma.$executeRaw`
      INSERT INTO public."SportsTeam" (id, tenant_id, sport_name, name, coach_name, status, deleted_at, created_at, updated_at)
      VALUES
        (${teamHomeId}::uuid, ${platformTenantId}::uuid, 'Cricket', 'A35 Royal Lions', 'Coach H', 'active', NULL, NOW(), NOW()),
        (${teamAwayId}::uuid, ${platformTenantId}::uuid, 'Cricket', 'A35 Trinitians', 'Coach A', 'active', NULL, NOW(), NOW()),
        (${teamAltPartId}::uuid, ${platformTenantId}::uuid, 'Cricket', 'A35 Thomians', 'Coach T', 'active', NULL, NOW(), NOW()),
        (${teamOutsideId}::uuid, ${platformTenantId}::uuid, 'Cricket', 'A35 NonPart XI', 'Coach N', 'active', NULL, NOW(), NOW()),
        (${teamInactiveId}::uuid, ${platformTenantId}::uuid, 'Cricket', 'A35 Dormant XI', 'Coach D', 'inactive', NULL, NOW(), NOW()),
        (${teamDeletedId}::uuid, ${platformTenantId}::uuid, 'Cricket', 'A35 Deleted XI', 'Coach X', 'active', NOW(), NOW(), NOW()),
        (${teamFootballId}::uuid, ${platformTenantId}::uuid, 'Football', 'A35 City FC', 'Coach F', 'active', NULL, NOW(), NOW()),
        (${teamOtherTenantId}::uuid, ${tutorTenant1Id}::uuid, 'Cricket', 'A35 Alpha Tenant XI', 'Coach Z', 'active', NULL, NOW(), NOW())
    `;

    await postgresPrisma.$executeRaw`
      INSERT INTO public."SportsTournament" (id, tenant_id, name, sport_name, category, format, start_date, end_date, venue, organizer, status, participating_teams, teams_count, trophy_title, description, created_at, updated_at)
      VALUES
        (${tournActiveId}::uuid, ${platformTenantId}::uuid, 'A35 Super League', 'Cricket', 'U19', 'League', ${tStart}, ${tEnd}, 'SSC', 'Newtoz', 'active', ARRAY[${teamHomeId}, ${teamAwayId}, ${teamAltPartId}]::text[], 3, 'Super Cup', 'Active', NOW(), NOW()),
        (${tournOtherActiveId}::uuid, ${platformTenantId}::uuid, 'A35 Knockout Shield', 'Cricket', 'U19', 'Knockout', ${tStart}, ${tEnd}, 'PSS', 'Newtoz', 'active', ARRAY[${teamHomeId}, ${teamAwayId}, ${teamAltPartId}]::text[], 3, 'Shield', 'Active', NOW(), NOW()),
        (${tournCompletedId}::uuid, ${platformTenantId}::uuid, 'A35 Past Cup', 'Cricket', 'U19', 'League', ${tStart}, ${tEnd}, 'SSC', 'Newtoz', 'completed', ARRAY[]::text[], 0, 'Past Cup', 'Done', NOW(), NOW()),
        (${tournOtherTenantId}::uuid, ${tutorTenant1Id}::uuid, 'A35 Alpha Tenant Cup', 'Cricket', 'U19', 'League', ${tStart}, ${tEnd}, 'Alpha', 'Alpha', 'active', ARRAY[]::text[], 0, 'Alpha Cup', 'Other tenant', NOW(), NOW())
    `;

    // --- Fix 2 on POST /api/v1/sports/fixtures: sportName consistency & cross-tenant rejection ---
    const basePostPayload = {
      tenantId: platformTenantId,
      tournamentId: tournActiveId,
      sportName: "Cricket",
      homeTeam: "A35 Royal Lions",
      awayTeam: "A35 Trinitians",
      homeTeamId: teamHomeId,
      awayTeamId: teamAwayId,
      competitionName: "A35 Super League",
      startTime: inWindowStart,
      venue: "SSC Colombo",
    };

    // POST: sportName mismatch with tournament (even when team IDs omitted) -> 400 FIXTURE_TOURNAMENT_SPORT_MISMATCH
    const postSportMismatch = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...basePostPayload,
      sportName: "Football",
      homeTeamId: null,
      awayTeamId: null,
    });
    assert.equal(postSportMismatch.status, 400);
    assert.equal(postSportMismatch.json.code, "FIXTURE_TOURNAMENT_SPORT_MISMATCH");

    // POST: standalone fixture (no tournament) where team sport mismatches fixture sportName -> 400 TEAM_FIXTURE_SPORT_MISMATCH
    const postStandaloneTeamSportMismatch = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...basePostPayload,
      tournamentId: null,
      sportName: "Football",
    });
    assert.equal(postStandaloneTeamSportMismatch.status, 400);
    assert.equal(postStandaloneTeamSportMismatch.json.code, "TEAM_FIXTURE_SPORT_MISMATCH");

    // POST: cross-tenant tournament & cross-tenant team rejected -> 400
    const postTournTenantMismatch = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...basePostPayload,
      tournamentId: tournOtherTenantId,
    });
    assert.equal(postTournTenantMismatch.status, 400);
    assert.equal(postTournTenantMismatch.json.code, "TOURNAMENT_TENANT_MISMATCH");

    const postTeamTenantMismatch = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...basePostPayload,
      tournamentId: null,
      awayTeamId: teamOtherTenantId,
    });
    assert.equal(postTeamTenantMismatch.status, 400);
    assert.equal(postTeamTenantMismatch.json.code, "TEAM_TENANT_MISMATCH");

    // POST: valid tournament fixture + valid standalone fixture (case-insensitive sportName) -> 201
    const createdTournFixRes = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...basePostPayload,
      sportName: "cricket",
    });
    assert.equal(createdTournFixRes.status, 201);
    const tournFixtureId = (createdTournFixRes.json.data as { id: string }).id;

    const createdStandaloneFixRes = await apiJson(baseUrl, "POST", "/api/v1/sports/fixtures", adminToken, {
      ...basePostPayload,
      tournamentId: null,
    });
    assert.equal(createdStandaloneFixRes.status, 201);
    const standaloneFixtureId = (createdStandaloneFixRes.json.data as { id: string }).id;

    // --- Fix 1 & Fix 2 on PATCH /api/v1/sports/fixtures/:id: full merged-state parity ---
    // 1. Partial PATCH setting awayTeamId === existing.homeTeamId -> 400 SAME_FIXTURE_TEAMS
    const pSame = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      awayTeamId: teamHomeId,
    });
    assert.equal(pSame.status, 400);
    assert.equal(pSame.json.code, "SAME_FIXTURE_TEAMS");

    // 2. Partial PATCH setting awayTeamId to deleted team -> 400 INVALID_FIXTURE_TEAM
    const pDel = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      awayTeamId: teamDeletedId,
    });
    assert.equal(pDel.status, 400);
    assert.equal(pDel.json.code, "INVALID_FIXTURE_TEAM");

    // 3. Partial PATCH setting awayTeamId to inactive team -> 400 INACTIVE_FIXTURE_TEAM
    const pInactTeam = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      awayTeamId: teamInactiveId,
    });
    assert.equal(pInactTeam.status, 400);
    assert.equal(pInactTeam.json.code, "INACTIVE_FIXTURE_TEAM");

    // 4. Partial PATCH setting awayTeamId to cross-tenant team -> 400 TEAM_TENANT_MISMATCH
    const pCrossTeam = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      awayTeamId: teamOtherTenantId,
    });
    assert.equal(pCrossTeam.status, 400);
    assert.equal(pCrossTeam.json.code, "TEAM_TENANT_MISMATCH");

    // 5. Partial PATCH setting awayTeamId to non-participating team -> 400 TEAM_NOT_IN_TOURNAMENT
    const pNonPart = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      awayTeamId: teamOutsideId,
    });
    assert.equal(pNonPart.status, 400);
    assert.equal(pNonPart.json.code, "TEAM_NOT_IN_TOURNAMENT");

    // 6. Partial PATCH setting awayTeamId to Football team -> 400 TEAM_TOURNAMENT_SPORT_MISMATCH
    const pTeamSport = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      awayTeamId: teamFootballId,
    });
    assert.equal(pTeamSport.status, 400);
    assert.equal(pTeamSport.json.code, "TEAM_TOURNAMENT_SPORT_MISMATCH");

    // 7. Partial PATCH mutating sportName to Football on Cricket tournament fixture -> 400 FIXTURE_TOURNAMENT_SPORT_MISMATCH
    const pFixSport = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      sportName: "Football",
      venue: "Should Not Persist",
    });
    assert.equal(pFixSport.status, 400);
    assert.equal(pFixSport.json.code, "FIXTURE_TOURNAMENT_SPORT_MISMATCH");

    // Verify rejected PATCH did NOT partially modify DB row
    const unchangedRow = await postgresPrisma.$queryRaw<Array<{ venue: string; sport_name: string }>>`
      SELECT venue, sport_name FROM public."SportsFixture" WHERE id = ${tournFixtureId}::uuid
    `;
    assert.equal(unchangedRow[0]?.venue, "SSC Colombo");
    assert.equal(unchangedRow[0]?.sport_name, "cricket");

    // 8. Partial PATCH mutating sportName to Football on standalone fixture with Cricket teams -> 400 TEAM_FIXTURE_SPORT_MISMATCH
    const pStandaloneSport = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${standaloneFixtureId}`, adminToken, {
      sportName: "Football",
    });
    assert.equal(pStandaloneSport.status, 400);
    assert.equal(pStandaloneSport.json.code, "TEAM_FIXTURE_SPORT_MISMATCH");

    // 9. Partial PATCH setting tournamentId to completed tournament -> 400 INACTIVE_TOURNAMENT
    const pCompTourn = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      tournamentId: tournCompletedId,
    });
    assert.equal(pCompTourn.status, 400);
    assert.equal(pCompTourn.json.code, "INACTIVE_TOURNAMENT");

    // 10. Partial PATCH setting tournamentId to cross-tenant tournament -> 400 TOURNAMENT_TENANT_MISMATCH
    const pCrossTourn = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      tournamentId: tournOtherTenantId,
    });
    assert.equal(pCrossTourn.status, 400);
    assert.equal(pCrossTourn.json.code, "TOURNAMENT_TENANT_MISMATCH");

    // 11. Partial PATCH setting startTime outside existing tournament bounds -> 400 FIXTURE_OUTSIDE_TOURNAMENT_DATES
    const pOutDates = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      startTime: outWindowStart,
    });
    assert.equal(pOutDates.status, 400);
    assert.equal(pOutDates.json.code, "FIXTURE_OUTSIDE_TOURNAMENT_DATES");

    // 12. Valid partial PATCH updating awayTeamId (to participating teamAltPartId), sportName ("Cricket"), and venue -> 200
    const pValid = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      awayTeamId: teamAltPartId,
      awayTeam: "A35 Thomians",
      sportName: "Cricket",
      venue: "R. Premadasa Stadium",
    });
    assert.equal(pValid.status, 200);
    assert.equal((pValid.json.data as { venue: string }).venue, "R. Premadasa Stadium");

    // 13. Relationship integrity guards: bracket-linked tournamentId change (409) & liveMatchUpdate-linked team replacement (409)
    const bracketA35Id = crypto.randomUUID();
    await postgresPrisma.$executeRaw`
      INSERT INTO public."TournamentBracket" (id, tenant_id, tournament_id, type, stage, stage_name, status, created_at, updated_at)
      VALUES (${bracketA35Id}::uuid, ${platformTenantId}::uuid, ${tournActiveId}::uuid, 'KNOCKOUT', 1, 'Final', 'active', NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."BracketMatch" (id, tenant_id, bracket_id, fixture_id, match_number, position, status, created_at, updated_at)
      VALUES (gen_random_uuid(), ${platformTenantId}::uuid, ${bracketA35Id}::uuid, ${tournFixtureId}::uuid, 1, 'WINNER_BRACKET', 'UPCOMING', NOW(), NOW())
    `;

    const pClearBracketTourn = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      tournamentId: null,
    });
    assert.equal(pClearBracketTourn.status, 409);
    assert.equal(pClearBracketTourn.json.code, "FIXTURE_LINKED_TO_BRACKET");

    const pSwitchBracketTourn = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      tournamentId: tournOtherActiveId,
    });
    assert.equal(pSwitchBracketTourn.status, 409);
    assert.equal(pSwitchBracketTourn.json.code, "FIXTURE_LINKED_TO_BRACKET");

    await postgresPrisma.$executeRaw`
      INSERT INTO public."LiveMatchUpdate" (id, tenant_id, fixture_id, home_score, away_score, period, team_id, updated_by, created_at)
      VALUES (gen_random_uuid(), ${platformTenantId}::uuid, ${tournFixtureId}::uuid, 45, 0, 1, ${teamHomeId}::uuid, ${adminUserId}::uuid, NOW())
    `;
    const pReplaceScoredTeam = await apiJson(baseUrl, "PATCH", `/api/v1/sports/fixtures/${tournFixtureId}`, adminToken, {
      homeTeamId: teamAwayId,
    });
    assert.equal(pReplaceScoredTeam.status, 409);
    assert.equal(pReplaceScoredTeam.json.code, "FIXTURE_HAS_TEAM_UPDATES");

    // --- Same-tenant cross-teacher horizontal ownership isolation on Class PATCH ---
    const sameTenantTeacherUserId = crypto.randomUUID();
    const sameTenantTeacherProfileId = crypto.randomUUID();
    await postgresPrisma.$executeRaw`
      INSERT INTO public."User" (id, tenant_id, email, password_hash, first_name, last_name, role, is_active, email_verified, must_change_password, token_version, created_at, updated_at)
      VALUES (${sameTenantTeacherUserId}::uuid, ${tutorTenant1Id}::uuid, 'co.teacher@stepa35.test', 'h', 'Co', 'Tutor', 'TEACHER', TRUE, TRUE, FALSE, 1, NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."TeacherProfile" (id, tenant_id, user_id, public_slug, specialization, district, is_verified, created_at, updated_at)
      VALUES (${sameTenantTeacherProfileId}::uuid, ${tutorTenant1Id}::uuid, ${sameTenantTeacherUserId}::uuid, 'co-tutor-a35', 'Physics', 'Colombo', TRUE, NOW(), NOW())
    `;
    const sameTenantTeacherToken = signJwt({ id: sameTenantTeacherUserId, role: Role.TEACHER, tenantId: tutorTenant1Id });

    assert.equal(
      (await apiJson(baseUrl, "PATCH", `/api/v1/classes/${liveClass1Id}`, sameTenantTeacherToken, { title: "Hijack" })).status,
      404
    );
    assert.equal(
      (await apiJson(baseUrl, "PATCH", `/api/v1/classes/${liveClass1Id}/status`, sameTenantTeacherToken, { status: "LIVE" })).status,
      404
    );

    // --- Expired Enrollment & Expired PackageSubscription negative checks (REST + Real Socket.IO) ---
    const expStudentUserId = crypto.randomUUID();
    const expStudentProfileId = crypto.randomUUID();
    await postgresPrisma.$executeRaw`
      INSERT INTO public."User" (id, tenant_id, email, password_hash, first_name, last_name, role, is_active, email_verified, must_change_password, token_version, created_at, updated_at)
      VALUES (${expStudentUserId}::uuid, ${platformTenantId}::uuid, 'expired.student@stepa35.test', 'h', 'Expired', 'Learner', 'STUDENT', TRUE, TRUE, FALSE, 1, NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."StudentProfile" (id, tenant_id, user_id, student_id_no, grade_level, referral_code, created_at, updated_at)
      VALUES (${expStudentProfileId}::uuid, ${platformTenantId}::uuid, ${expStudentUserId}::uuid, 'STU-A35-EXP', 'Grade 12', 'REF-A35-EXP', NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."Enrollment" (id, tenant_id, student_id, course_id, status, enrolled_at, expires_at, created_at, updated_at)
      VALUES (gen_random_uuid(), ${tutorTenant1Id}::uuid, ${expStudentProfileId}::uuid, ${course1Id}::uuid, 'ACTIVE', NOW() - INTERVAL '40 days', NOW() - INTERVAL '1 hour', NOW(), NOW())
    `;
    await postgresPrisma.$executeRaw`
      INSERT INTO public."PackageSubscription" (id, tenant_id, student_id, package_id, status, payment_method, paid_amount_lkr, start_date, end_date, submitted_by_user_id, created_at, updated_at)
      VALUES (gen_random_uuid(), ${tutorTenant1Id}::uuid, ${expStudentProfileId}::uuid, ${package1Id}::uuid, 'ACTIVE', 'BANK_SLIP', 3500, NOW() - INTERVAL '32 days', NOW() - INTERVAL '1 hour', ${expStudentUserId}::uuid, NOW(), NOW())
    `;
    const expStudentToken = signJwt({ id: expStudentUserId, role: Role.STUDENT, tenantId: platformTenantId });

    const expElig = await apiJson(baseUrl, "GET", `/api/v1/chat/eligibility/${teacher1ProfileId}`, expStudentToken);
    assert.equal(expElig.status, 200);
    assert.deepEqual(expElig.json.data, { isEnrolled: false, packageName: null, partner: null });

    const expSock = await new Promise<Socket>((resolve, reject) => {
      const s = socketClient(baseUrl, { auth: { token: expStudentToken }, transports: ["websocket"], reconnection: false });
      openSockets.push(s);
      s.once("connect", () => resolve(s));
      s.once("connect_error", reject);
    });
    try {
      const expSendAck = await new Promise<{ success: boolean }>((resolve) => {
        expSock.emit("chat:send", { receiverId: teacher1ProfileId, content: "Should fail expired" }, resolve);
      });
      assert.equal(expSendAck.success, false);

      const expJoinAck = await new Promise<{ success: boolean }>((resolve) => {
        expSock.emit("live_class:join", { classId: liveClass1Id }, resolve);
      });
      assert.equal(expJoinAck.success, false);
    } finally {
      expSock.disconnect();
    }

    // --- Phase 3: Live PostgreSQL 17.6 Catalog Security & FORCE RLS Verification ---
    const rlsTables = await postgresPrisma.$queryRaw<
      Array<{ total_tables: bigint; rls_enabled: bigint; rls_forced: bigint }>
    >`
      SELECT
        COUNT(*) AS total_tables,
        COUNT(*) FILTER (WHERE c.relrowsecurity) AS rls_enabled,
        COUNT(*) FILTER (WHERE c.relforcerowsecurity) AS rls_forced
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind IN ('r', 'p')
        AND NOT c.relispartition
        AND c.relname <> '_prisma_migrations'
    `;
    const totalPublicTables = Number(rlsTables[0]?.total_tables ?? 0);
    assert.ok(totalPublicTables >= 60, `Expected >= 60 public base tables, got ${totalPublicTables}`);
    assert.equal(Number(rlsTables[0]?.rls_enabled), totalPublicTables);
    assert.equal(Number(rlsTables[0]?.rls_forced), totalPublicTables);

    const policyCountRows = await postgresPrisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*) AS cnt FROM pg_catalog.pg_policies WHERE schemaname = 'public'
    `;
    assert.ok(Number(policyCountRows[0]?.cnt) >= 254, `Expected >= 254 public RLS policies, got ${policyCountRows[0]?.cnt}`);

    const roleSecurityRows = await postgresPrisma.$queryRaw<
      Array<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean }>
    >`
      SELECT rolname, rolsuper, rolbypassrls
      FROM pg_catalog.pg_roles
      WHERE rolname IN (
        'newtoz_user_role',
        'newtoz_broker_role',
        'newtoz_admin_role',
        'newtoz_superadmin_role',
        'newtoz_auth_role',
        'newtoz_worker_role'
      )
    `;
    assert.equal(roleSecurityRows.length, 6);
    for (const r of roleSecurityRows) {
      assert.equal(r.rolsuper, false, `Role ${r.rolname} must not be superuser`);
      assert.equal(r.rolbypassrls, false, `Role ${r.rolname} must not have BYPASSRLS`);
    }

    const migratorSecOwnerMembership = await postgresPrisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*) AS cnt
      FROM pg_catalog.pg_auth_members m
      JOIN pg_catalog.pg_roles r_role ON r_role.oid = m.roleid
      JOIN pg_catalog.pg_roles r_mem ON r_mem.oid = m.member
      WHERE r_role.rolname = 'newtoz_security_owner'
        AND r_mem.rolname = 'newtoz_migrator'
    `;
    assert.equal(Number(migratorSecOwnerMembership[0]?.cnt), 0);
  });
});
