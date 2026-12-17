import { Request, Response, NextFunction } from "express";
import { ZodSchema } from "zod";
import { AppError } from "../common/errors/app-error";

export interface ValidationTargets {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

export function validateRequest(schemas: ValidationTargets) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.body) {
        const res = schemas.body.safeParse(req.body);
        if (!res.success) {
          throw AppError.badRequest("Invalid request body", "VALIDATION_ERROR", res.error.flatten().fieldErrors);
        }
        req.body = res.data;
      }
      if (schemas.query) {
        const res = schemas.query.safeParse(req.query);
        if (!res.success) {
          throw AppError.badRequest("Invalid query parameters", "VALIDATION_ERROR", res.error.flatten().fieldErrors);
        }
        req.query = res.data as Request["query"];
      }
      if (schemas.params) {
        const res = schemas.params.safeParse(req.params);
        if (!res.success) {
          throw AppError.badRequest("Invalid route parameters", "VALIDATION_ERROR", res.error.flatten().fieldErrors);
        }
        req.params = res.data as Request["params"];
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
