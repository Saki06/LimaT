import { Router, RequestHandler } from "express";
import { Role } from "../../../generated/prisma-client";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { FilesController } from "./files.controller";
import { fileIdParamSchema, presignUploadSchema } from "./files.schemas";

function createRoleAwareFileAccessMiddleware(
  verifiedActorMiddleware: RequestHandler
): RequestHandler {
  return (req, res, next) => {
    // ADMIN and SUPER_ADMIN are rejected by user-plane Nonce Broker; route them to
    // dedicated least-privilege adminPrisma / superAdminPrisma checks inside FilesController.
    // All user-plane roles (STUDENT, TEACHER, PARENT) strictly go through tenantContext + verifiedActorMiddleware.
    if (req.auth?.role === Role.ADMIN || req.auth?.role === Role.SUPER_ADMIN) {
      next();
      return;
    }
    tenantContextMiddleware(req, res, (tenantErr) => {
      if (tenantErr) {
        next(tenantErr);
        return;
      }
      verifiedActorMiddleware(req, res, next);
    });
  };
}

export function createFilesRouter(
  controller: FilesController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();
  const fileAccessMiddleware = createRoleAwareFileAccessMiddleware(verifiedActorMiddleware);

  router.post(
    "/presign-upload",
    authMiddleware,
    fileAccessMiddleware,
    validateRequest({ body: presignUploadSchema }),
    controller.presignUpload
  );

  router.post(
    "/:fileId/confirm",
    authMiddleware,
    fileAccessMiddleware,
    validateRequest({ params: fileIdParamSchema }),
    controller.confirmUpload
  );

  router.get(
    "/:fileId/presign-download",
    authMiddleware,
    fileAccessMiddleware,
    validateRequest({ params: fileIdParamSchema }),
    controller.presignDownload
  );

  return router;
}
