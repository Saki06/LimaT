import { Router, RequestHandler } from "express";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { FilesController } from "./files.controller";
import { fileIdParamSchema, presignUploadSchema } from "./files.schemas";

export function createFilesRouter(
  controller: FilesController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.post(
    "/presign-upload",
    authMiddleware,
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ body: presignUploadSchema }),
    controller.presignUpload
  );

  router.post(
    "/:fileId/confirm",
    authMiddleware,
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: fileIdParamSchema }),
    controller.confirmUpload
  );

  router.get(
    "/:fileId/presign-download",
    authMiddleware,
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: fileIdParamSchema }),
    controller.presignDownload
  );

  return router;
}
