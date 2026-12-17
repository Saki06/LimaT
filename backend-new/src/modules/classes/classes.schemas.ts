import { z } from "zod";
import { LiveClassStatus, LiveMeetingPlatform } from "../../../generated/prisma-client";
import { httpUrlSchema, paginationQuerySchema, uuidSchema } from "../../common/validation/schemas";

export const classIdParamSchema = z.object({ id: uuidSchema }).strict();
export const listClassesQuerySchema = paginationQuerySchema.extend({
  status: z.nativeEnum(LiveClassStatus).optional(),
  courseId: uuidSchema.optional(),
});

export const createClassSchema = z
  .object({
    courseId: uuidSchema.nullable().optional(),
    packageId: uuidSchema.nullable().optional(),
    title: z.string().trim().min(2).max(160),
    subject: z.string().trim().max(80).nullable().optional(),
    platform: z.nativeEnum(LiveMeetingPlatform),
    meetingUrl: httpUrlSchema,
    meetingId: z.string().trim().max(120).nullable().optional(),
    passcode: z.string().trim().max(64).nullable().optional(),
    startTime: z.coerce.date(),
    endTime: z.coerce.date(),
  })
  .strict()
  .refine((d) => d.endTime > d.startTime, {
    message: "endTime must be after startTime",
    path: ["endTime"],
  });

export const updateClassSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    subject: z.string().trim().max(80).nullable().optional(),
    meetingUrl: httpUrlSchema.optional(),
    recordingUrl: httpUrlSchema.nullable().optional(),
    startTime: z.coerce.date().optional(),
    endTime: z.coerce.date().optional(),
    status: z.nativeEnum(LiveClassStatus).optional(),
  })
  .strict();

export type ListClassesQuery = z.infer<typeof listClassesQuerySchema>;
export type CreateClassInput = z.infer<typeof createClassSchema>;
export type UpdateClassInput = z.infer<typeof updateClassSchema>;
