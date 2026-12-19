import test from "node:test";
import assert from "node:assert/strict";
import { FileAssetStatus, ResourceType, ResourceVisibility, Role } from "../generated/prisma-client";
import { ResourcesRepository } from "../src/modules/resources/resources.repository";
import { ResourcesService } from "../src/modules/resources/resources.service";
import { StudentsViewsService } from "../src/modules/students/students-views.service";
import { FilesRepository } from "../src/modules/files/files.repository";
import { FilesService } from "../src/modules/files/files.service";

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const TEACHER_1 = "33333333-3333-4333-8333-333333333333";
const TEACHER_2 = "44444444-4444-4444-8444-444444444444";

const SAMPLE_RESOURCES = [
  {
    id: "res-draft",
    tenantId: TENANT_A,
    teacherId: TEACHER_1,
    packageId: null,
    title: "Secret Draft Paper",
    description: "Not ready for students",
    resourceType: ResourceType.PAST_PAPER,
    visibility: ResourceVisibility.SUBSCRIBERS_ONLY,
    fileAssetId: "file-draft",
    metadataJson: { status: "draft", subject: "Physics", year: 2026 },
    viewCount: 0,
    downloadCount: 0,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  },
  {
    id: "res-unpub",
    tenantId: TENANT_A,
    teacherId: TEACHER_1,
    packageId: null,
    title: "Unpublished Tute",
    description: "Pulled from circulation",
    resourceType: ResourceType.TUTE,
    visibility: ResourceVisibility.SUBSCRIBERS_ONLY,
    fileAssetId: "file-unpub",
    metadataJson: { status: "unpublished", subject: "Chemistry" },
    viewCount: 0,
    downloadCount: 0,
    createdAt: new Date("2026-01-02T00:00:00Z"),
    updatedAt: new Date("2026-01-02T00:00:00Z"),
  },
  {
    id: "res-pub-sub",
    tenantId: TENANT_A,
    teacherId: TEACHER_1,
    packageId: "pkg-1",
    title: "2025 A/L Combined Maths Paper II",
    description: "Published subscriber-only past paper",
    resourceType: ResourceType.PAST_PAPER,
    visibility: ResourceVisibility.SUBSCRIBERS_ONLY,
    fileAssetId: "file-pub",
    metadataJson: {
      status: "published",
      subject: "Combined Mathematics",
      topic: "Calculus",
      allowDownload: true,
      coverImage: "https://cdn.newtoz.lk/cover.jpg",
      year: 2025,
      medium: "Tamil Medium",
      examType: "G.C.E. A/L",
      paperPart: "Part II",
      markingSchemeNotes: "Official rubric",
      timeAllowedMinutes: 180,
    },
    viewCount: 10,
    downloadCount: 4,
    createdAt: new Date("2026-01-03T00:00:00Z"),
    updatedAt: new Date("2026-01-03T00:00:00Z"),
  },
  {
    id: "res-legacy-null",
    tenantId: TENANT_A,
    teacherId: TEACHER_1,
    packageId: null,
    title: "Legacy Published Notes",
    description: "Pre-migration resource with null metadataJson",
    resourceType: ResourceType.NOTES,
    visibility: ResourceVisibility.PUBLIC,
    fileAssetId: "file-legacy",
    metadataJson: null,
    viewCount: 25,
    downloadCount: 12,
    createdAt: new Date("2026-01-04T00:00:00Z"),
    updatedAt: new Date("2026-01-04T00:00:00Z"),
  },
];

function makeResourceTx(rows = SAMPLE_RESOURCES) {
  return {
    teacherProfile: {
      findFirst: async ({ where }: { where: { userId?: string; tenantId?: string } }) =>
        where.tenantId === TENANT_A && where.userId === "user-teacher-1"
          ? { id: TEACHER_1 }
          : where.tenantId === TENANT_A && where.userId === "user-teacher-2"
            ? { id: TEACHER_2 }
            : null,
    },
    libraryResource: {
      findMany: async () => rows,
      count: async () => rows.length,
      findFirst: async ({ where }: { where: { id?: string; fileAssetId?: string; tenantId?: string; teacherId?: string } }) => {
        return (
          rows.find((r) => {
            if (where.id && r.id !== where.id) return false;
            if (where.fileAssetId && r.fileAssetId !== where.fileAssetId) return false;
            if (where.tenantId && r.tenantId !== where.tenantId) return false;
            if (where.teacherId && r.teacherId !== where.teacherId) return false;
            return true;
          }) ?? null
        );
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({
        ...rows.find((r) => r.id === where.id),
        ...data,
      }),
    },
    savedLibraryResource: {
      findMany: async () => rows.map((r) => ({ id: `saved-${r.id}`, createdAt: r.createdAt, resource: r })),
      count: async () => rows.length,
    },
  };
}

test("1. Teacher can list and access their own draft and unpublished resources", async () => {
  const service = new ResourcesService(new ResourcesRepository());
  const tx = makeResourceTx();

  const listed = await service.listResources(tx as never, { page: 1, limit: 20 }, Role.TEACHER);
  assert.equal(listed.items.length, 4);
  assert.ok(listed.items.some((r) => r.id === "res-draft"));
  assert.ok(listed.items.some((r) => r.id === "res-unpub"));

  const draft = await service.getResourceById(tx as never, "res-draft", Role.TEACHER);
  assert.equal(draft.id, "res-draft");
});

test("2, 3, 8, 10, 11. Student cannot list or direct-fetch draft/unpublished, but CAN access published & null-metadata resources", async () => {
  const service = new ResourcesService(new ResourcesRepository());
  const tx = makeResourceTx();

  const listed = await service.listResources(tx as never, { page: 1, limit: 20 }, Role.STUDENT);
  assert.deepEqual(
    listed.items.map((r) => r.id),
    ["res-pub-sub", "res-legacy-null"]
  );
  assert.equal(listed.meta.total, 2);

  // Saved resources also exclude drafts/unpublished
  const saved = await service.listSavedResources(tx as never, "student-1", { page: 1, limit: 20 }, Role.STUDENT);
  assert.deepEqual(
    saved.items.map((s) => s.resource.id),
    ["res-pub-sub", "res-legacy-null"]
  );

  // Direct ID access to draft and unpublished returns 404 RESOURCE_NOT_FOUND
  await assert.rejects(
    () => service.getResourceById(tx as never, "res-draft", Role.STUDENT),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 404 && err.code === "RESOURCE_NOT_FOUND"
  );
  await assert.rejects(
    () => service.getResourceById(tx as never, "res-unpub", Role.STUDENT),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 404 && err.code === "RESOURCE_NOT_FOUND"
  );

  // Published subscriber-only and legacy null-metadata remain accessible
  const pub = await service.getResourceById(tx as never, "res-pub-sub", Role.STUDENT);
  assert.equal(pub.id, "res-pub-sub");
  const legacy = await service.getResourceById(tx as never, "res-legacy-null", Role.STUDENT);
  assert.equal(legacy.id, "res-legacy-null");
});

test("4, 5, 9. Linked Parent cannot list or direct-fetch draft/unpublished, but CAN access published resources", async () => {
  const service = new ResourcesService(new ResourcesRepository());
  const tx = makeResourceTx();

  const listed = await service.listResources(tx as never, { page: 1, limit: 20 }, Role.PARENT);
  assert.deepEqual(
    listed.items.map((r) => r.id),
    ["res-pub-sub", "res-legacy-null"]
  );

  await assert.rejects(
    () => service.getResourceById(tx as never, "res-draft", Role.PARENT),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 404 && err.code === "RESOURCE_NOT_FOUND"
  );
  await assert.rejects(
    () => service.getResourceById(tx as never, "res-unpub", Role.PARENT),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 404 && err.code === "RESOURCE_NOT_FOUND"
  );

  const pub = await service.getResourceById(tx as never, "res-pub-sub", Role.PARENT);
  assert.equal(pub.id, "res-pub-sub");
});

test("6 & 7. Student and Parent cannot download files attached to draft or unpublished resources (returns 404 FILE_NOT_FOUND)", async () => {
  const filesRepo = new FilesRepository();
  const tx = {
    ...makeResourceTx(),
    fileAsset: {
      findFirst: async ({ where }: { where: { id?: string } }) => ({
        id: where.id,
        tenantId: TENANT_A,
        uploaderId: "user-teacher-1",
        storageKey: "private/secret-draft.pdf",
        originalFileName: "secret-draft.pdf",
        mimeType: "application/pdf",
        status: FileAssetStatus.AVAILABLE,
      }),
    },
    lesson: { findFirst: async () => null },
    assignment: { findFirst: async () => null },
  };

  // Path A: findEntitledContentAssetTenant returns null for draft & unpublished, tenantId for published/legacy
  assert.equal(await filesRepo.findEntitledContentAssetTenant(tx as never, "file-draft", Role.STUDENT), null);
  assert.equal(await filesRepo.findEntitledContentAssetTenant(tx as never, "file-unpub", Role.PARENT), null);
  assert.equal(await filesRepo.findEntitledContentAssetTenant(tx as never, "file-pub", Role.STUDENT), TENANT_A);
  assert.equal(await filesRepo.findEntitledContentAssetTenant(tx as never, "file-legacy", Role.PARENT), TENANT_A);

  // Path B: FilesService.requestPresignedDownload blocks even when findAccessibleByActor finds the asset directly
  const mockStorage = {
    createPresignedDownloadUrl: async () => ({
      downloadUrl: "https://signed.example.com/published-resource.pdf",
      expiresInSeconds: 300,
    }),
  };
  const filesService = new FilesService(filesRepo, mockStorage as never, undefined);

  await assert.rejects(
    () =>
      filesService.requestPresignedDownload(
        tx as never,
        { userId: "student-1", role: Role.STUDENT, verifiedTenantId: TENANT_A },
        "file-draft"
      ),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 404 && err.code === "FILE_NOT_FOUND"
  );
  await assert.rejects(
    () =>
      filesService.requestPresignedDownload(
        tx as never,
        { userId: "parent-1", role: Role.PARENT, verifiedTenantId: TENANT_A },
        "file-unpub"
      ),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 404 && err.code === "FILE_NOT_FOUND"
  );

  // Published resource file download still succeeds for student
  const okDownload = await filesService.requestPresignedDownload(
    tx as never,
    { userId: "student-1", role: Role.STUDENT, verifiedTenantId: TENANT_A },
    "file-pub"
  );
  assert.equal(okDownload.downloadUrl, "https://signed.example.com/published-resource.pdf");
});

test("12 & 13. Cross-tenant access and non-owner teacher edits remain blocked", async () => {
  const service = new ResourcesService(new ResourcesRepository());
  const tx = makeResourceTx();

  // Different teacher in same tenant cannot update Teacher 1's draft
  await assert.rejects(
    () => service.updateResource(tx as never, "res-draft", "user-teacher-2", TENANT_A, { title: "Hijacked" }),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 404 && err.code === "RESOURCE_NOT_FOUND"
  );

  // Different tenant teacher cannot update Tenant A's resource
  await assert.rejects(
    () => service.updateResource(tx as never, "res-draft", "user-teacher-1", TENANT_B, { title: "Cross-tenant" }),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 403 && err.code === "TEACHER_PROFILE_REQUIRED"
  );
});

test("14. StudentsViewsService.getMyResources excludes drafts/unpublished and includes persisted metadata in DTO", async () => {
  const viewsService = new StudentsViewsService();
  const tx = {
    studentProfile: {
      findFirst: async () => ({ id: "student-profile-1", userId: "student-1", tenantId: TENANT_A }),
    },
    libraryResource: {
      findMany: async () =>
        SAMPLE_RESOURCES.map((r) => ({
          ...r,
          fileAsset: { id: r.fileAssetId, originalFileName: `${r.id}.pdf`, mimeType: "application/pdf", sizeBytes: 1024n },
          package: r.packageId ? { id: r.packageId, title: "A/L Maths Masterclass" } : null,
        })),
    },
    teacherProfile: {
      findMany: async () => [{ id: TEACHER_1, user: { firstName: "Arulnesan", lastName: "K." } }],
    },
  };

  const items = await viewsService.getMyResources(tx as never, "student-1", {});
  assert.deepEqual(
    items.map((i) => i.id),
    ["res-pub-sub", "res-legacy-null"]
  );

  const pubDto = items[0];
  assert.equal(pubDto.subject, "Combined Mathematics");
  assert.equal(pubDto.topic, "Calculus");
  assert.equal(pubDto.year, 2025);
  assert.equal(pubDto.medium, "Tamil Medium");
  assert.equal(pubDto.examType, "G.C.E. A/L");
  assert.equal(pubDto.paperPart, "Part II");
  assert.equal(pubDto.markingSchemeNotes, "Official rubric");
  assert.equal(pubDto.timeAllowedMinutes, 180);
  assert.equal(pubDto.allowDownload, true);
  assert.equal(pubDto.coverImage, "https://cdn.newtoz.lk/cover.jpg");

  // Legacy null-metadata record returns safe null defaults
  const legacyDto = items[1];
  assert.equal(legacyDto.metadataJson, null);
  assert.equal(legacyDto.subject, null);
  assert.equal(legacyDto.year, null);
});
