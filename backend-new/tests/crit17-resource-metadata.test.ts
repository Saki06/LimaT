import test from "node:test";
import assert from "node:assert/strict";
import { Prisma, ResourceType, ResourceVisibility } from "../generated/prisma-client";
import {
  createResourceSchema,
  resourceMetadataSchema,
  updateResourceSchema,
} from "../src/modules/resources/resources.schemas";
import { ResourcesRepository } from "../src/modules/resources/resources.repository";
import { ResourcesService } from "../src/modules/resources/resources.service";

const FULL_PAST_PAPER_METADATA = {
  subject: "Combined Mathematics",
  topic: "Integration & Differential Equations",
  allowDownload: true,
  coverImage: "https://cdn.newtoz.lk/covers/al-2025-maths.jpg",
  year: 2025,
  medium: "Tamil Medium",
  examType: "G.C.E. A/L",
  paperPart: "Part II",
  markingSchemeNotes: "Official DOE marking rubric attached.",
  timeAllowedMinutes: 180,
};

test("1 & 7. Creating a past-paper resource with complete metadata passes validation and persists metadataJson", async () => {
  const parsed = createResourceSchema.parse({
    title: "2025 A/L Combined Maths Paper II",
    description: "Structured essay past paper",
    resourceType: ResourceType.PAST_PAPER,
    visibility: ResourceVisibility.PUBLIC,
    metadataJson: FULL_PAST_PAPER_METADATA,
  });

  let capturedData: Record<string, unknown> | null = null;
  const fakeTx = {
    teacherProfile: { findFirst: async () => ({ id: "teacher-1" }) },
    libraryResource: {
      create: async (args: { data: Record<string, unknown> }) => {
        capturedData = args.data;
        return { id: "res-1", ...args.data };
      },
    },
  };

  const service = new ResourcesService(new ResourcesRepository());
  const created = await service.createResource(fakeTx as never, "user-1", "tenant-1", parsed);

  assert.ok(capturedData);
  assert.deepEqual(created.metadataJson, FULL_PAST_PAPER_METADATA);
});

test("2. Updating individual metadata fields merges into existing metadataJson without dropping untouched keys", async () => {
  const updateInput = updateResourceSchema.parse({
    metadataJson: {
      year: 2026,
      markingSchemeNotes: "Updated marking notes",
    },
  });

  let capturedUpdateData: Record<string, unknown> | null = null;
  const fakeTx = {
    teacherProfile: { findFirst: async () => ({ id: "teacher-1" }) },
    libraryResource: {
      findFirst: async () => ({
        id: "res-1",
        tenantId: "tenant-1",
        teacherId: "teacher-1",
        metadataJson: FULL_PAST_PAPER_METADATA,
      }),
      update: async (args: { data: Record<string, unknown> }) => {
        capturedUpdateData = args.data;
        return { id: "res-1", ...args.data };
      },
    },
  };

  const service = new ResourcesService(new ResourcesRepository());
  const updated = await service.updateResource(fakeTx as never, "res-1", "user-1", "tenant-1", updateInput);

  assert.ok(capturedUpdateData);
  assert.deepEqual(updated.metadataJson, {
    ...FULL_PAST_PAPER_METADATA,
    year: 2026,
    markingSchemeNotes: "Updated marking notes",
  });
});

test("3. Updating unrelated fields (e.g. title) omits metadataJson in Prisma update so existing metadata is preserved", async () => {
  const updateInput = updateResourceSchema.parse({
    title: "Renamed Past Paper",
  });

  let capturedUpdateData: Record<string, unknown> | null = null;
  const fakeTx = {
    teacherProfile: { findFirst: async () => ({ id: "teacher-1" }) },
    libraryResource: {
      findFirst: async () => ({
        id: "res-1",
        tenantId: "tenant-1",
        teacherId: "teacher-1",
        metadataJson: FULL_PAST_PAPER_METADATA,
      }),
      update: async (args: { data: Record<string, unknown> }) => {
        capturedUpdateData = args.data;
        return { id: "res-1", metadataJson: FULL_PAST_PAPER_METADATA, ...args.data };
      },
    },
  };

  const service = new ResourcesService(new ResourcesRepository());
  const updated = await service.updateResource(fakeTx as never, "res-1", "user-1", "tenant-1", updateInput);

  assert.ok(capturedUpdateData);
  assert.equal("metadataJson" in (capturedUpdateData as Record<string, unknown>), false);
  assert.deepEqual(updated.metadataJson, FULL_PAST_PAPER_METADATA);
});

test("4 & 5. Creating with null metadata and reading legacy records where metadataJson is null work safely", async () => {
  const parsedNull = createResourceSchema.parse({
    title: "Legacy Resource With Null Meta",
    resourceType: ResourceType.NOTES,
    visibility: ResourceVisibility.PUBLIC,
    metadataJson: null,
  });

  let createPayload: Record<string, unknown> | null = null;
  const fakeTx = {
    teacherProfile: { findFirst: async () => ({ id: "teacher-1" }) },
    libraryResource: {
      create: async (args: { data: Record<string, unknown> }) => {
        createPayload = args.data;
        return { id: "res-null", title: args.data.title, metadataJson: null };
      },
      findFirst: async () => ({
        id: "res-legacy",
        title: "Old Record",
        metadataJson: null,
      }),
    },
  };

  const service = new ResourcesService(new ResourcesRepository());
  const created = await service.createResource(fakeTx as never, "user-1", "tenant-1", parsedNull);
  assert.equal((createPayload as Record<string, unknown> | null)?.metadataJson, Prisma.JsonNull);
  assert.equal(created.metadataJson, null);

  const fetched = await service.getResourceById(fakeTx as never, "res-legacy");
  assert.equal(fetched.metadataJson, null);
});

test("6. Draft resource persists status='draft' in metadataJson and restricts visibility to SUBSCRIBERS_ONLY", async () => {
  const parsedDraft = createResourceSchema.parse({
    title: "Draft Physics Tute",
    resourceType: ResourceType.TUTE,
    visibility: ResourceVisibility.SUBSCRIBERS_ONLY,
    metadataJson: {
      status: "draft",
      subject: "Physics",
      topic: "Electromagnetism",
      allowDownload: false,
    },
  });

  const fakeTx = {
    teacherProfile: { findFirst: async () => ({ id: "teacher-1" }) },
    libraryResource: {
      create: async (args: { data: Record<string, unknown> }) => ({ id: "res-draft", ...args.data }),
    },
  };

  const service = new ResourcesService(new ResourcesRepository());
  const created = await service.createResource(fakeTx as never, "user-1", "tenant-1", parsedDraft);
  assert.equal(created.visibility, ResourceVisibility.SUBSCRIBERS_ONLY);
  assert.deepEqual(created.metadataJson, {
    status: "draft",
    subject: "Physics",
    topic: "Electromagnetism",
    allowDownload: false,
  });
});

test("8 & 9. Invalid metadata is rejected while omitted metadataJson remains backward-compatible", () => {
  // Backward-compatible create without metadataJson
  const legacyOk = createResourceSchema.safeParse({
    title: "Plain Resource",
    resourceType: ResourceType.BOOK,
  });
  assert.equal(legacyOk.success, true);

  // Unknown key rejected by .strict()
  const unknownKey = resourceMetadataSchema.safeParse({
    subject: "Maths",
    injectedKey: "evil",
  });
  assert.equal(unknownKey.success, false);

  // Unsafe javascript: coverImage rejected
  const unsafeCover = resourceMetadataSchema.safeParse({
    coverImage: "javascript:alert(1)",
  });
  assert.equal(unsafeCover.success, false);

  // Invalid year and timeAllowedMinutes rejected
  assert.equal(resourceMetadataSchema.safeParse({ year: 1800 }).success, false);
  assert.equal(resourceMetadataSchema.safeParse({ timeAllowedMinutes: -5 }).success, false);
});
