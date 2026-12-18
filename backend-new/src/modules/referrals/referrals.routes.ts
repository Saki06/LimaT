import { RequestHandler, Router } from "express";
import { Role } from "../../../generated/prisma-client";
import { requireRoles } from "../../middleware/rbac";
import { validateRequest } from "../../middleware/validate";
import { ReferralsController } from "./referrals.controller";
import {
  assignReferralOfferSchema,
  createReferralOfferSchema,
  referralIdParamSchema,
  updateReferralOfferSchema,
  upsertReferralSettingsSchema,
} from "./referrals.schemas";

export function createReferralsRouter(
  controller: ReferralsController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.get("/me", authMiddleware, verifiedActorMiddleware, requireRoles(Role.STUDENT), controller.getMe);

  router.get("/admin/settings", authMiddleware, requireRoles(Role.ADMIN, Role.SUPER_ADMIN), controller.getSettings);
  router.put(
    "/admin/settings",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ body: upsertReferralSettingsSchema }),
    controller.upsertSettings
  );
  router.get("/admin/analytics", authMiddleware, requireRoles(Role.ADMIN, Role.SUPER_ADMIN), controller.getAnalytics);
  router.get("/admin/offers", authMiddleware, requireRoles(Role.ADMIN, Role.SUPER_ADMIN), controller.listOffers);
  router.post(
    "/admin/offers",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ body: createReferralOfferSchema }),
    controller.createOffer
  );
  router.patch(
    "/admin/offers/:id",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: referralIdParamSchema, body: updateReferralOfferSchema }),
    controller.updateOffer
  );
  router.post(
    "/admin/assignments",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ body: assignReferralOfferSchema }),
    controller.assignOffer
  );
  router.patch(
    "/admin/assignments/:id/redeem",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: referralIdParamSchema }),
    controller.redeemAssignment
  );

  return router;
}
