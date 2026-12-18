import { z } from "zod";

export const uuidSchema = z.string().uuid("Invalid UUID format");

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Invalid email address")
  .max(254);

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number");

export const httpUrlSchema = z
  .string()
  .trim()
  .url("Invalid URL format")
  .max(500)
  .refine(
    (val) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "URL must use http:// or https:// protocol" }
  );

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * Strict integer query parameter parser:
 * rejects NaN, non-numeric, negative, zero, decimal ("1.5"), whitespace, and out-of-range values with HTTP 400.
 */
export function strictPositiveIntQuery(defaultValue: number, maxValue: number) {
  return z
    .union([z.string(), z.number()])
    .optional()
    .transform((val, ctx) => {
      if (val === undefined) return defaultValue;
      if (typeof val === "number") {
        if (!Number.isInteger(val) || val < 1 || val > maxValue) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Must be an integer between 1 and ${maxValue}`,
          });
          return z.NEVER;
        }
        return val;
      }
      if (!/^[1-9]\d*$/.test(val)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Must be a positive integer between 1 and ${maxValue}`,
        });
        return z.NEVER;
      }
      const parsed = Number(val);
      if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maxValue) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Must be an integer between 1 and ${maxValue}`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

export const strictPaginationQuerySchema = z
  .object({
    page: strictPositiveIntQuery(1, 10_000),
    limit: strictPositiveIntQuery(20, 100),
  })
  .strict();
