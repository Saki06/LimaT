import { z } from "zod";
import {
  BracketPosition,
  BracketType,
  EventStatus,
  LocationType,
  MatchStatus,
  PaymentMethod,
  PaymentStatus,
  RegistrationStatus,
  TeamRole,
} from "../../../generated/prisma-client";
import { paginationQuerySchema, uuidSchema } from "../../common/validation/schemas";

export const sportsIdParamSchema = z.object({ id: uuidSchema }).strict();

export const listLocationsQuerySchema = z.object({
  type: z.nativeEnum(LocationType).optional(),
  parentLocationId: uuidSchema.optional(),
});

export const createDisciplineSchema = z
  .object({
    tenantId: uuidSchema.optional(),
    name: z.string().trim().min(2).max(120),
    category: z.string().trim().min(2).max(80),
    description: z.string().trim().max(2000).default(""),
    iconName: z.string().trim().max(60).default("Trophy"),
    isTeamSport: z.boolean().default(false),
  })
  .strict();

export const listEventsQuerySchema = paginationQuerySchema.extend({
  status: z.nativeEnum(EventStatus).optional(),
  sportType: z.string().trim().max(80).optional(),
});

export const createSportsEventSchema = z
  .object({
    tenantId: uuidSchema.optional(),
    disciplineId: uuidSchema.nullable().optional(),
    title: z.string().trim().min(2).max(200),
    sportType: z.string().trim().min(2).max(80),
    ageCategory: z.string().trim().max(60).nullable().optional(),
    gender: z.string().trim().max(40).nullable().optional(),
    feeLkr: z.number().nonnegative().max(1_000_000).default(0),
    maxParticipants: z.number().int().min(1).max(100_000).nullable().optional(),
    description: z.string().trim().max(4000).nullable().optional(),
    isTeamSport: z.boolean().default(false),
    venue: z.string().trim().min(2).max(200),
    startDate: z.string().datetime(),
    endDate: z.string().datetime().nullable().optional(),
    status: z.nativeEnum(EventStatus).default(EventStatus.UPCOMING),
    registrationOpenDate: z.string().datetime().nullable().optional(),
    registrationCloseDate: z.string().datetime().nullable().optional(),
  })
  .strict();

export const updateSportsEventSchema = createSportsEventSchema.omit({ tenantId: true }).partial().strict();

export const createSportsRegistrationSchema = z
  .object({
    eventId: uuidSchema,
    jerseyNumber: z.number().int().min(0).max(999).nullable().optional(),
    roleInTeam: z.string().trim().max(80).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    athleteDetails: z.record(z.unknown()).nullable().optional(),
  })
  .strict();

export const updateRegistrationStatusSchema = z
  .object({
    status: z.nativeEnum(RegistrationStatus),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const submitSportsPaymentSchema = z
  .object({
    registrationId: uuidSchema,
    amount: z.number().nonnegative().max(1_000_000),
    paymentMethod: z.nativeEnum(PaymentMethod).default(PaymentMethod.BANK_SLIP),
    slipFileAssetId: uuidSchema.nullable().optional(),
    bankRefNo: z.string().trim().min(3).max(120).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const attachSportsPaymentSlipSchema = z
  .object({
    slipFileAssetId: uuidSchema,
    bankRefNo: z.string().trim().min(3).max(120).nullable().optional(),
  })
  .strict();

export const reviewSportsPaymentSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT"]),
    receiptNumber: z.string().trim().max(100).optional(),
    rejectedReason: z.string().trim().max(1000).optional(),
  })
  .strict();

export const createSportsTeamSchema = z
  .object({
    tenantId: uuidSchema.optional(),
    sportName: z.string().trim().min(2).max(80),
    name: z.string().trim().min(2).max(160),
    coachName: z.string().trim().max(120).default(""),
    coachId: uuidSchema.nullable().optional(),
    trainingSchedule: z.string().trim().max(500).default(""),
  })
  .strict();

export const addTeamMemberSchema = z
  .object({
    userId: uuidSchema,
    role: z.nativeEnum(TeamRole).default(TeamRole.PLAYER),
    jerseyNumber: z.number().int().min(0).max(999).nullable().optional(),
  })
  .strict();

export const inviteTeamMemberSchema = z
  .object({
    userId: uuidSchema,
    expiresInDays: z.number().int().min(1).max(30).default(7),
  })
  .strict();

export const respondInvitationSchema = z
  .object({
    decision: z.enum(["ACCEPTED", "REJECTED", "DECLINED"]),
  })
  .strict();

export const upsertAthleteProfileSchema = z
  .object({
    dateOfBirth: z.string().datetime().nullable().optional(),
    gender: z.string().trim().max(40).nullable().optional(),
    schoolName: z.string().trim().max(200).nullable().optional(),
    province: z.string().trim().max(80).nullable().optional(),
    district: z.string().trim().max(80).nullable().optional(),
    heightCm: z.number().positive().max(300).nullable().optional(),
    weightKg: z.number().positive().max(300).nullable().optional(),
    bloodType: z.string().trim().max(10).nullable().optional(),
    emergencyContact: z.string().trim().max(120).nullable().optional(),
    sportsInterests: z.array(z.string().trim().max(80)).max(20).optional(),
    isTeamInterested: z.boolean().optional(),
    bio: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export const createTournamentSchema = z
  .object({
    tenantId: uuidSchema.optional(),
    name: z.string().trim().min(2).max(200),
    sportName: z.string().trim().min(2).max(80),
    category: z.string().trim().min(2).max(80),
    format: z.string().trim().min(2).max(80),
    startDate: z.string().datetime(),
    endDate: z.string().datetime(),
    venue: z.string().trim().min(2).max(200),
    organizer: z.string().trim().min(2).max(160),
    trophyTitle: z.string().trim().min(2).max(160),
    description: z.string().trim().min(2).max(4000),
    rules: z.string().trim().max(10_000).nullable().optional(),
  })
  .strict();

export const createBracketSchema = z
  .object({
    type: z.nativeEnum(BracketType),
    stage: z.number().int().min(1).max(20).default(1),
    stageName: z.string().trim().min(2).max(120).default("Round 1"),
  })
  .strict();

export const createBracketMatchSchema = z
  .object({
    matchNumber: z.number().int().min(1).max(1000),
    fixtureId: uuidSchema.nullable().optional(),
    team1Id: uuidSchema.nullable().optional(),
    team1Name: z.string().trim().max(160).nullable().optional(),
    team2Id: uuidSchema.nullable().optional(),
    team2Name: z.string().trim().max(160).nullable().optional(),
    position: z.nativeEnum(BracketPosition).default(BracketPosition.WINNER_BRACKET),
    scheduledAt: z.string().datetime().nullable().optional(),
    venue: z.string().trim().max(200).nullable().optional(),
  })
  .strict();

export const createFixtureSchema = z
  .object({
    tenantId: uuidSchema.optional(),
    tournamentId: uuidSchema.nullable().optional(),
    sportName: z.string().trim().min(2).max(80),
    homeTeam: z.string().trim().min(2).max(160),
    awayTeam: z.string().trim().min(2).max(160),
    homeTeamId: uuidSchema.nullable().optional(),
    awayTeamId: uuidSchema.nullable().optional(),
    homeDistrict: z.string().trim().max(80).nullable().optional(),
    awayDistrict: z.string().trim().max(80).nullable().optional(),
    competitionName: z.string().trim().min(2).max(160),
    roundName: z.string().trim().max(80).nullable().optional(),
    startTime: z.string().datetime(),
    venue: z.string().trim().min(2).max(200),
  })
  .strict();

export const updateFixtureResultSchema = z
  .object({
    status: z.nativeEnum(MatchStatus).optional(),
    homeScore: z.string().trim().max(40).nullable().optional(),
    awayScore: z.string().trim().max(40).nullable().optional(),
    outcome: z.string().trim().max(200).nullable().optional(),
  })
  .strict();

export const createLiveMatchUpdateSchema = z
  .object({
    homeScore: z.number().int().min(0).max(9999),
    awayScore: z.number().int().min(0).max(9999),
    period: z.number().int().min(1).max(20).default(1),
    periodTime: z.string().trim().max(40).nullable().optional(),
    event: z.string().trim().max(200).nullable().optional(),
    playerName: z.string().trim().max(120).nullable().optional(),
    teamId: uuidSchema.nullable().optional(),
  })
  .strict();

export const listStandingsQuerySchema = z
  .object({
    sportName: z.string().trim().min(1).max(100).optional(),
    tournamentId: uuidSchema.optional(),
  })
  .strict();

export const updateSportsTeamSchema = z
  .object({
    sportName: z.string().trim().min(2).max(100).optional(),
    name: z.string().trim().min(2).max(150).optional(),
    coachName: z.string().trim().max(150).optional(),
    coachId: uuidSchema.nullable().optional(),
    trainingSchedule: z.string().trim().max(500).optional(),
    status: z.enum(["active", "inactive", "archived", "ACTIVE", "INACTIVE", "ARCHIVED"]).optional(),
    players: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(120),
            role: z.string().trim().max(60).optional(),
            jerseyNumber: z.number().int().min(0).max(999).optional(),
          })
          .strict()
      )
      .max(100)
      .optional(),
  })
  .strict();

export const updateTournamentSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    sportName: z.string().trim().min(2).max(100).optional(),
    category: z.string().trim().min(1).max(100).optional(),
    format: z.string().trim().min(1).max(100).optional(),
    startDate: z.string().datetime().optional(),
    endDate: z.string().datetime().optional(),
    venue: z.string().trim().min(1).max(200).optional(),
    organizer: z.string().trim().min(1).max(200).optional(),
    participatingTeams: z.array(z.string().trim().min(1).max(150)).max(128).optional(),
    status: z
      .enum(["upcoming", "ongoing", "completed", "cancelled", "UPCOMING", "ONGOING", "COMPLETED", "CANCELLED"])
      .optional(),
    trophyTitle: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().min(1).max(5000).optional(),
    rules: z.string().trim().max(5000).nullable().optional(),
    currentRound: z.string().trim().max(100).nullable().optional(),
    champion: z.string().trim().max(150).nullable().optional(),
    runnerUp: z.string().trim().max(150).nullable().optional(),
    winPoints: z.number().int().min(0).max(100).optional(),
    drawPoints: z.number().int().min(0).max(100).optional(),
    lossPoints: z.number().int().min(0).max(100).optional(),
  })
  .strict();

export const updateFixtureSchema = z
  .object({
    tournamentId: uuidSchema.nullable().optional(),
    sportName: z.string().trim().min(2).max(100).optional(),
    homeTeam: z.string().trim().min(1).max(150).optional(),
    awayTeam: z.string().trim().min(1).max(150).optional(),
    homeTeamId: uuidSchema.nullable().optional(),
    awayTeamId: uuidSchema.nullable().optional(),
    homeDistrict: z.string().trim().max(100).nullable().optional(),
    awayDistrict: z.string().trim().max(100).nullable().optional(),
    competitionName: z.string().trim().min(1).max(200).optional(),
    roundName: z.string().trim().max(100).nullable().optional(),
    startTime: z.string().datetime().optional(),
    venue: z.string().trim().min(1).max(200).optional(),
    status: z.nativeEnum(MatchStatus).optional(),
  })
  .strict();

export const listAdminPaymentsQuerySchema = paginationQuerySchema.extend({
  status: z.nativeEnum(PaymentStatus).optional(),
}).strict();

export type ListAdminPaymentsQuery = z.infer<typeof listAdminPaymentsQuerySchema>;
export type CreateDisciplineInput = Omit<z.infer<typeof createDisciplineSchema>, "tenantId"> & { tenantId: string };
export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;
export type CreateSportsEventInput = Omit<z.infer<typeof createSportsEventSchema>, "tenantId"> & { tenantId: string };
export type UpdateSportsEventInput = z.infer<typeof updateSportsEventSchema>;
export type CreateSportsRegistrationInput = z.infer<typeof createSportsRegistrationSchema>;
export type UpdateRegistrationStatusInput = z.infer<typeof updateRegistrationStatusSchema>;
export type SubmitSportsPaymentInput = z.infer<typeof submitSportsPaymentSchema>;
export type AttachSportsPaymentSlipInput = z.infer<typeof attachSportsPaymentSlipSchema>;
export type ReviewSportsPaymentInput = z.infer<typeof reviewSportsPaymentSchema>;
export type CreateSportsTeamInput = Omit<z.infer<typeof createSportsTeamSchema>, "tenantId"> & { tenantId: string };
export type AddTeamMemberInput = z.infer<typeof addTeamMemberSchema>;
export type InviteTeamMemberInput = z.infer<typeof inviteTeamMemberSchema>;
export type UpsertAthleteProfileInput = z.infer<typeof upsertAthleteProfileSchema>;
export type CreateTournamentInput = Omit<z.infer<typeof createTournamentSchema>, "tenantId"> & { tenantId: string };
export type CreateBracketInput = z.infer<typeof createBracketSchema>;
export type CreateBracketMatchInput = z.infer<typeof createBracketMatchSchema>;
export type CreateFixtureInput = Omit<z.infer<typeof createFixtureSchema>, "tenantId"> & { tenantId: string };
export type UpdateFixtureInput = z.infer<typeof updateFixtureSchema>;
export type UpdateFixtureResultInput = z.infer<typeof updateFixtureResultSchema>;
export type CreateLiveMatchUpdateInput = z.infer<typeof createLiveMatchUpdateSchema>;
