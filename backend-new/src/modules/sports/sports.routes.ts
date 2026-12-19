import { RequestHandler, Router } from "express";
import { Role } from "../../../generated/prisma-client";
import { requireRoles } from "../../middleware/rbac";
import { validateRequest } from "../../middleware/validate";
import { SportsController } from "./sports.controller";
import {
  addTeamMemberSchema,
  attachSportsPaymentSlipSchema,
  createBracketMatchSchema,
  createBracketSchema,
  createDisciplineSchema,
  createFixtureSchema,
  createLiveMatchUpdateSchema,
  createSportsEventSchema,
  createSportsRegistrationSchema,
  createSportsTeamSchema,
  createTournamentSchema,
  inviteTeamMemberSchema,
  listAdminPaymentsQuerySchema,
  listEventsQuerySchema,
  listLocationsQuerySchema,
  listStandingsQuerySchema,
  respondInvitationSchema,
  reviewSportsPaymentSchema,
  sportsIdParamSchema,
  submitSportsPaymentSchema,
  updateFixtureResultSchema,
  updateFixtureSchema,
  updateRegistrationStatusSchema,
  updateSportsEventSchema,
  updateSportsTeamSchema,
  updateTournamentSchema,
  upsertAthleteProfileSchema,
} from "./sports.schemas";

export function createSportsRouter(
  controller: SportsController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  // Public / Catalog reads
  router.get("/locations", validateRequest({ query: listLocationsQuerySchema }), controller.listLocations);
  router.get("/disciplines", controller.listDisciplines);
  router.get("/events", validateRequest({ query: listEventsQuerySchema }), controller.listEvents);
  router.get("/events/:id", validateRequest({ params: sportsIdParamSchema }), controller.getEvent);
  router.get("/teams", controller.listTeams);
  router.get("/tournaments", controller.listTournaments);
  router.get("/fixtures", controller.listFixtures);
  // Step A: Dynamic standings table computed from completed fixtures (validated tournamentId UUID)
  router.get("/standings", validateRequest({ query: listStandingsQuerySchema }), controller.listStandings);

  // Admin / SuperAdmin sports management
  router.post(
    "/disciplines",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ body: createDisciplineSchema }),
    controller.createDiscipline
  );
  router.post(
    "/events",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ body: createSportsEventSchema }),
    controller.createEvent
  );
  router.patch(
    "/events/:id",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema, body: updateSportsEventSchema }),
    controller.updateEvent
  );
  router.delete(
    "/events/:id",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema }),
    controller.softDeleteEvent
  );
  router.get(
    "/registrations",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    controller.listAllRegistrations
  );
  router.patch(
    "/registrations/:id/status",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema, body: updateRegistrationStatusSchema }),
    controller.updateRegistrationStatus
  );
  router.get(
    "/payments-admin/all",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ query: listAdminPaymentsQuerySchema }),
    controller.listAdminPayments
  );
  router.post(
    "/payments/:id/review",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema, body: reviewSportsPaymentSchema }),
    controller.reviewPayment
  );
  router.post(
    "/teams",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ body: createSportsTeamSchema }),
    controller.createTeam
  );
  router.patch(
    "/teams/:id",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema, body: updateSportsTeamSchema }),
    controller.updateTeam
  );
  router.delete(
    "/teams/:id",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema }),
    controller.softDeleteTeam
  );
  router.post(
    "/teams/:id/members",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema, body: addTeamMemberSchema }),
    controller.addTeamMember
  );
  router.post(
    "/teams/:id/invitations",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema, body: inviteTeamMemberSchema }),
    controller.inviteToTeam
  );
  router.post(
    "/tournaments",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ body: createTournamentSchema }),
    controller.createTournament
  );
  router.patch(
    "/tournaments/:id",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema, body: updateTournamentSchema }),
    controller.updateTournament
  );
  router.delete(
    "/tournaments/:id",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema }),
    controller.deleteTournament
  );
  router.post(
    "/tournaments/:id/brackets",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema, body: createBracketSchema }),
    controller.createBracket
  );
  router.post(
    "/brackets/:id/matches",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema, body: createBracketMatchSchema }),
    controller.createBracketMatch
  );
  router.post(
    "/fixtures",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ body: createFixtureSchema }),
    controller.createFixture
  );
  router.patch(
    "/fixtures/:id",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema, body: updateFixtureSchema }),
    controller.updateFixture
  );
  router.delete(
    "/fixtures/:id",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema }),
    controller.deleteFixture
  );
  router.patch(
    "/fixtures/:id/result",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema, body: updateFixtureResultSchema }),
    controller.updateFixtureResult
  );
  router.post(
    "/fixtures/:id/live-updates",
    authMiddleware,
    requireRoles(Role.ADMIN, Role.SUPER_ADMIN),
    validateRequest({ params: sportsIdParamSchema, body: createLiveMatchUpdateSchema }),
    controller.postLiveMatchUpdate
  );

  // Authenticated Student / Athlete verified-tx flows (requireRoles BEFORE verifiedActorMiddleware)
  router.post(
    "/registrations",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ body: createSportsRegistrationSchema }),
    controller.registerForEvent
  );
  router.get(
    "/registrations/me",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    controller.listMyRegistrations
  );
  router.post(
    "/payments",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ body: submitSportsPaymentSchema }),
    controller.submitPayment
  );
  router.get(
    "/payments/:id",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ params: sportsIdParamSchema }),
    controller.listRegistrationPayments
  );
  router.patch(
    "/payments/:id/slip",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ params: sportsIdParamSchema, body: attachSportsPaymentSlipSchema }),
    controller.attachPaymentSlip
  );
  router.post(
    "/invitations/:id/respond",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ params: sportsIdParamSchema, body: respondInvitationSchema }),
    controller.respondToInvitation
  );
  // Step A: Student's own active team memberships & pending team invitations
  router.get(
    "/my-teams",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    controller.getMyTeams
  );
  router.get(
    "/my-team-invitations",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    controller.getMyTeamInvitations
  );
  router.get(
    "/athlete-profile/me",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    controller.getMyAthleteProfile
  );
  router.put(
    "/athlete-profile/me",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ body: upsertAthleteProfileSchema }),
    controller.upsertMyAthleteProfile
  );

  return router;
}
