import { z } from "zod";
import { BillingCycle, PaymentMethod, SubscriptionStatus } from "../../../generated/prisma-client";
import { paginationQuerySchema, uuidSchema } from "../../common/validation/schemas";

// B7.1 (OPEN-B10-01): Approved printable ASCII-only bank reference rule.
// Raw input may contain ASCII whitespace (\t, \n, \x0b, \f, \r, space) plus printable ASCII (\x21-\x7e).
// All non-ASCII characters (including NBSP U+00A0, U+3000, U+200B, U+FEFF, ß, é, ﬁ) are rejected BEFORE trimming.
export const ALLOWED_RAW_BANK_REF_RE = /^[\t\n\x0b\f\r \x21-\x7e]+$/;
export const CANONICAL_BANK_REF_RE = /^[ -~]+$/;

export function canonicalizeBankRefNo(raw: string): string {
  if (!ALLOWED_RAW_BANK_REF_RE.test(raw)) {
    throw new Error("Bank reference number must contain printable ASCII characters only");
  }
  return raw
    .replace(/^[\t\n\x0b\f\r ]+|[\t\n\x0b\f\r ]+$/g, "")
    .replace(/[\t\n\x0b\f\r ]+/g, " ")
    .toUpperCase();
}

export const packageIdParamSchema = z.object({ id: uuidSchema }).strict();
export const packageCourseParamSchema = z.object({ id: uuidSchema, courseId: uuidSchema }).strict();
export const subscriptionIdParamSchema = z.object({ id: uuidSchema }).strict();

export const listPackagesQuerySchema = paginationQuerySchema.extend({
  subject: z.string().trim().max(80).optional(),
  gradeLevel: z.string().trim().max(40).optional(),
  teacherId: uuidSchema.optional(),
});

export const createPackageSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(4000).nullable().optional(),
    subject: z.string().trim().max(80).nullable().optional(),
    gradeLevel: z.string().trim().max(40).nullable().optional(),
    priceLkr: z.number().nonnegative().max(10_000_000),
    billingCycle: z.nativeEnum(BillingCycle),
    durationDays: z.number().int().min(1).max(3650).default(30),
    liveClassesPerWeek: z.number().int().min(0).max(50).default(0),
    isPublished: z.boolean().default(false),
  })
  .strict();

export const updatePackageSchema = createPackageSchema.partial().strict();

export const linkPackageCourseSchema = z
  .object({
    courseId: uuidSchema,
  })
  .strict();

export const createSubscriptionSchema = z
  .object({
    packageId: uuidSchema,
    studentId: uuidSchema.optional(),
    paidAmountLkr: z.number().nonnegative().max(10_000_000),
    paymentMethod: z.literal(PaymentMethod.BANK_SLIP).default(PaymentMethod.BANK_SLIP),
    bankRefNo: z
      .string()
      .refine((v) => ALLOWED_RAW_BANK_REF_RE.test(v), {
        message: "Bank reference number must contain printable ASCII characters only",
      })
      .transform(canonicalizeBankRefNo)
      .pipe(z.string().min(3).max(120).regex(CANONICAL_BANK_REF_RE)),
    bankName: z.string().trim().min(2).max(120).optional(),
    bankBranch: z.string().trim().min(2).max(120).optional(),
    depositedAt: z.string().datetime().optional(),
    slipFileAssetId: uuidSchema.optional(),
    paymentNotes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const listSubscriptionsQuerySchema = paginationQuerySchema.extend({
  status: z.nativeEnum(SubscriptionStatus).optional(),
  packageId: uuidSchema.optional(),
});

export const reviewSubscriptionSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT"]),
    receiptNo: z.string().trim().min(2).max(100).optional(),
    paymentNotes: z.string().trim().max(1000).optional(),
  })
  .strict();

export type ListPackagesQuery = z.infer<typeof listPackagesQuerySchema>;
export type CreatePackageInput = z.infer<typeof createPackageSchema>;
export type UpdatePackageInput = z.infer<typeof updatePackageSchema>;
export type LinkPackageCourseInput = z.infer<typeof linkPackageCourseSchema>;
export type CreateSubscriptionInput = z.infer<typeof createSubscriptionSchema>;
export type ListSubscriptionsQuery = z.infer<typeof listSubscriptionsQuerySchema>;
export type ReviewSubscriptionInput = z.infer<typeof reviewSubscriptionSchema>;
