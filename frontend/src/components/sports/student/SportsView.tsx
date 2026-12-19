
"use client";

import React, { useState } from "react";
import { useApp } from "@/context/AppContext";
import { useStaff } from "@/context/AdminContext";
import {
  Trophy,
  Calendar,
  MapPin,
  Award,
  Plus,
  Edit3,
  Search,
  Filter,
  Trash2,
  Crown,
  Sparkles,
  ClipboardCheck,
  Users,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import {
  Tournament,
  TournamentFormat,
  TournamentStatus,
  Fixture,
} from "@/types/lms";
import { SportsRegistrationWizard } from "./SportsRegistrationWizard";
import { CheckRegistrationView } from "./CheckRegistrationView";
import { AdminSportsRegistrationsDesk } from "../admin/AdminSportsRegistrationsDesk";
import { ChampionshipStandingsView } from "./ChampionshipStandingsView";
import { MatchCenterFixturesView } from "./MatchCenterFixturesView";
import {
  ChampionshipSportItem,
  StoredAthleteRegistration,
} from "@/components/sports/sportsRegistrationData";
import { api, SportsRegistration } from "@/lib/api";
import { CustomSelect } from "@/components/ui/custom-select";
import { SportsPaymentReview } from "../SportsPayments";
import { TeamInvitations } from "../TeamInvitations";
import { SportsNotifications } from "../SportsNotifications";

type SportsTab =
  | "tournaments"
  | "teams"
  | "registration"
  | "check_registration"
  | "admin_registrations"
  | "fixtures"
  | "standings"
  | "achievements";

export function SportsView({
  initialTab = "tournaments",
}: {
  initialTab?: SportsTab;
}) {
  const {
    sports,
    teams,
    championshipSports,
    fixtures,
    sportsRegistrations,
    standings,
    standingsStatus,
    tournaments = [],
    createTournament,
    updateTournament,
    deleteTournament,
    createFixture,
    updateFixture,
    deleteFixture,
    createSportsTeam,
    deleteSportsTeam,
    fetchSportsEvents,
    fetchMySportsRegistrations,
    fetchSportsOperations,
    submitChampionshipRegistration,
    updateChampionshipRegistrationStatus,
    createChampionshipSport,
    createChampionshipEvent,
    currentRole,
    currentUser,
    recordMatchResult,
    addToast,
    t,
  } = useApp();
  const sportsCoaches = useStaff().filter((member) => member.role === "coach");

  const [activeTab, setActiveTab] = useState<SportsTab>(initialTab);
  const [prevInitialTab, setPrevInitialTab] = useState<SportsTab>(initialTab);

  if (initialTab !== prevInitialTab) {
    setPrevInitialTab(initialTab);
    setActiveTab(initialTab);
  }

  const [selectedSport, setSelectedSport] = useState<string>("All");
  const [selectedStatus, setSelectedStatus] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Championship registration states
  const [adminAthleteRegistrations, setAdminAthleteRegistrations] =
    useState<StoredAthleteRegistration[]>([]);
  const [parentAchievements, setParentAchievements] = useState<Array<{
    childId: string;
    studentIdNo: string;
    name: string;
    avatarUrl: string | null;
    achievements: Array<Record<string, unknown>>;
    participationHistory: Array<Record<string, unknown>>;
    sportsInterests: string[];
  }>>([]);
  const [selectedChildId, setSelectedChildId] = useState("");
  const [parentAchievementsLoading, setParentAchievementsLoading] = useState(currentRole === "parent");
  const [parentAchievementsError, setParentAchievementsError] = useState<string | null>(null);

  React.useEffect(() => {
    if (currentRole !== "parent") return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => {
        if (cancelled) return null;
        setParentAchievementsLoading(true);
        setParentAchievementsError(null);
        return api.parents.getSportsAchievements();
      })
      .then((result: { success?: boolean; data?: unknown; message?: string } | null) => {
        if (cancelled) return;
        const rawList = Array.isArray(result?.data)
          ? (result.data as Array<Record<string, unknown>>)
          : result?.data && typeof result.data === "object" && Array.isArray((result.data as { children?: unknown[] }).children)
            ? ((result.data as { children: Array<Record<string, unknown>> }).children)
            : null;
        if (!result?.success || !rawList) {
          throw new Error(result?.message || "Unable to load child sports achievements.");
        }
        const normalized = rawList.map((row, idx) => {
          const userObj = row.user as { firstName?: string; lastName?: string } | undefined;
          const fallbackName = userObj ? `${userObj.firstName || ""} ${userObj.lastName || ""}`.trim() : "";
          const achievements = Array.isArray(row.achievements)
            ? row.achievements
            : Array.isArray(row.registrations)
              ? row.registrations
              : [];
          return {
            childId: String(row.childId || row.studentId || row.id || `child_${idx}`),
            name: String(row.name || row.studentName || fallbackName || "Student"),
            studentIdNo: String(row.studentIdNo || ""),
            avatarUrl: typeof row.avatarUrl === "string" ? row.avatarUrl : null,
            achievements: achievements as Record<string, unknown>[],
            participationHistory: Array.isArray(row.participationHistory)
              ? (row.participationHistory as Record<string, unknown>[])
              : [],
            sportsInterests: Array.isArray(row.sportsInterests)
              ? (row.sportsInterests as string[])
              : [],
          };
        });
        setParentAchievements(normalized);
        setSelectedChildId((previous) =>
          normalized.some((child) => child.childId === previous)
            ? previous
            : normalized[0]?.childId || ""
        );
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setParentAchievementsError(error instanceof Error ? error.message : "Unable to load child sports achievements.");
          addToast({
            type: "error",
            title: "Unable to Load Achievements",
            message: error instanceof Error ? error.message : "Unable to load child sports achievements.",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setParentAchievementsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentRole, addToast]);

  const athleteRegistrations =
    activeTab === "admin_registrations"
      ? adminAthleteRegistrations
      : mapRegistrationRecords(sportsRegistrations);

  React.useEffect(() => {
    if (currentRole === "parent") return;
    void Promise.all([
      fetchSportsEvents(),
      fetchSportsOperations(),
    ]).catch((error) => {
      addToast({
        type: "error",
        title: "Unable to Load Sports",
        message:
          error instanceof Error
            ? error.message
            : "An unexpected error occurred.",
      });
    });
  }, [addToast, currentRole, fetchSportsEvents, fetchSportsOperations]);

  function mapRegistrationRecords(
    records: SportsRegistration[]
  ): StoredAthleteRegistration[] {
    const mapped = new Map<string, StoredAthleteRegistration>();

    records.forEach((registration) => {
      if (
        !registration.registrationNumber ||
        !registration.athleteDetails ||
        typeof registration.athleteDetails !== "object" ||
        Array.isArray(registration.athleteDetails)
      ) {
        return;
      }

      const details = registration.athleteDetails as Record<
        string,
        unknown
      >;

      if (
        typeof details.athleteName !== "string" ||
        typeof details.firstName !== "string" ||
        typeof details.lastName !== "string" ||
        !Array.isArray(details.selectedEvents)
      ) {
        return;
      }

      const status = records.some(
        (item) =>
          item.registrationNumber === registration.registrationNumber &&
          item.status === "REJECTED"
      )
        ? "Rejected"
        : records.some(
            (item) =>
              item.registrationNumber === registration.registrationNumber &&
              item.status === "CONFIRMED"
          )
        ? "Approved"
        : "Pending";

      const selectedEvents = details.selectedEvents.filter(
        (
          item
        ): item is StoredAthleteRegistration["selectedEvents"][number] =>
          Boolean(
            item &&
              typeof item === "object" &&
              "id" in item &&
              "sportName" in item &&
              "eventName" in item &&
              "ageCategory" in item &&
              "gender" in item &&
              "fee" in item
          )
      );

      const matchingBackendIds = records
        .filter((item) => item.registrationNumber === registration.registrationNumber && item.id)
        .map((item) => item.id);

      mapped.set(registration.registrationNumber, {
        ...(details as unknown as StoredAthleteRegistration),
        id: registration.id || registration.registrationNumber,
        registrationNumber: registration.registrationNumber,
        selectedEvents,
        status,
        paymentStatus: records.filter((item) => item.registrationNumber === registration.registrationNumber)
          .every((item) => item.paymentStatus === "PAID") ? "PAID"
          : records.some((item) => item.registrationNumber === registration.registrationNumber && item.paymentStatus === "SUBMITTED") ? "SUBMITTED"
          : records.some((item) => item.registrationNumber === registration.registrationNumber && item.paymentStatus === "FAILED") ? "FAILED"
          : "PENDING",
        totalAmount: registration.totalAmount,
        ...(matchingBackendIds.length > 0 ? { backendRegistrationIds: matchingBackendIds } : {}),
      } as StoredAthleteRegistration);
    });

    return Array.from(mapped.values());
  }

  const handleNewRegistration = async (
    newRecord: StoredAthleteRegistration
  ) => {
    return await submitChampionshipRegistration({
      eventIds: newRecord.selectedEvents.map((event) => event.id),
      registrationNumber: newRecord.registrationNumber,
      athleteDetails: newRecord as unknown as Record<string, unknown>,
    });
  };

  const handleUpdateRegStatus = async (
    id: string,
    newStatus: "Confirmed" | "Pending" | "Approved" | "Rejected"
  ) => {
    const targetReg = adminAthleteRegistrations.find(
      (r) => r.id === id || r.registrationNumber === id
    ) as (StoredAthleteRegistration & { backendRegistrationIds?: string[] }) | undefined;
    const uuidIds =
      targetReg?.backendRegistrationIds && targetReg.backendRegistrationIds.length > 0
        ? targetReg.backendRegistrationIds
        : [targetReg?.id || id];

    await Promise.all(
      uuidIds.map((regUuid) => updateChampionshipRegistrationStatus(regUuid, newStatus))
    );

    setAdminAthleteRegistrations((prev) =>
      prev.map((registration) =>
        registration.id === id || registration.registrationNumber === id
          ? { ...registration, status: newStatus }
          : registration
      )
    );
  };

  React.useEffect(() => {
    if (activeTab !== "admin_registrations") return;

    api.sports
      .getRegistrations()
      .then((records) =>
        setAdminAthleteRegistrations(mapRegistrationRecords(records))
      )
      .catch((error) =>
        addToast({
          type: "error",
          title: "Unable to Load Sports Registrations",
          message:
            error instanceof Error
              ? error.message
              : "An unexpected error occurred.",
        })
      );
  }, [activeTab, addToast]);

  React.useEffect(() => {
    if (activeTab !== "check_registration") return;

    void fetchMySportsRegistrations().catch((error) =>
      addToast({
        type: "error",
        title: "Unable to Load Your Registrations",
        message:
          error instanceof Error
            ? error.message
            : "An unexpected error occurred.",
      })
    );
  }, [activeTab, addToast, fetchMySportsRegistrations]);

  const handleAddChampionshipSport = async (
    newSport: Omit<
      ChampionshipSportItem,
      "id" | "events" | "registrationStatus"
    >
  ) => {
    await createChampionshipSport(newSport);
  };

  const handleAddChampionshipEvent = async (
    sportId: string,
    newEvent: Omit<ChampionshipSportItem["events"][number], "id">
  ) => {
    await createChampionshipEvent(sportId, newEvent);
  };

  // Modal states
  const [isCreateTournamentModalOpen, setIsCreateTournamentModalOpen] =
    useState(false);
  const [isScheduleFixtureModalOpen, setIsScheduleFixtureModalOpen] =
    useState(false);
  const [selectedFixtureForScore, setSelectedFixtureForScore] = useState<
    string | null
  >(null);
  const [editingFixture, setEditingFixture] = useState<Fixture | null>(null);

  // Tournament form
  const [tournamentForm, setTournamentForm] = useState({
    name: "",
    sportName: "",
    category: "",
    format: "group_stage_knockout" as TournamentFormat,
    startDate: "",
    endDate: "",
    venue: "",
    organizer: "",
    trophyTitle: "",
    participatingTeamsInput: "",
    status: "upcoming" as TournamentStatus,
    currentRound: "",
    description: "",
    rules: "",
    winPoints: 2,
    drawPoints: 1,
    lossPoints: 0,
  });

  // Fixture form
  const [fixtureForm, setFixtureForm] = useState({
    tournamentId: "",
    competitionName: "",
    sportName: "",
    homeTeam: "",
    awayTeam: "",
    homeTeamId: "",
    awayTeamId: "",
    date: "",
    time: "",
    venue: "",
  });

  // Score recording
  const [homeScore, setHomeScore] = useState("");
  const [awayScore, setAwayScore] = useState("");
  const [outcome, setOutcome] = useState("");

  // Tournament edit state
  const [editingTournament, setEditingTournament] =
    useState<Tournament | null>(null);

  const [editTournamentForm, setEditTournamentForm] = useState({
    name: "",
    sportName: "",
    category: "",
    format: "group_stage_knockout" as TournamentFormat,
    status: "upcoming" as TournamentStatus,
    currentRound: "",
    venue: "",
    organizer: "",
    trophyTitle: "",
    champion: "",
    runnerUp: "",
    description: "",
    winPoints: 2,
    drawPoints: 1,
    lossPoints: 0,
  });

  // Populate edit form when a tournament is selected
  React.useEffect(() => {
    if (!editingTournament) return;
    let cancelled = false;

    Promise.resolve().then(() => {
      if (cancelled) return;
      setEditTournamentForm({
        name: editingTournament.name,
        sportName: editingTournament.sportName,
        category: editingTournament.category,
        format: editingTournament.format,
        status: editingTournament.status,
        currentRound: editingTournament.currentRound || "",
        venue: editingTournament.venue,
        organizer: editingTournament.organizer,
        trophyTitle: editingTournament.trophyTitle,
        champion: editingTournament.champion || "",
        runnerUp: editingTournament.runnerUp || "",
        description: editingTournament.description || "",
        winPoints: editingTournament.winPoints,
        drawPoints: editingTournament.drawPoints,
        lossPoints: editingTournament.lossPoints,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [editingTournament]);
  // Team states
  const [isCreateTeamModalOpen, setIsCreateTeamModalOpen] =
    useState(false);
  const [selectedSportForTeams, setSelectedSportForTeams] =
    useState<string>("All");
  const [teamSearchQuery, setTeamSearchQuery] = useState("");

  const [teamForm, setTeamForm] = useState({
    name: "",
    sportName: "Cricket",
    coachId: "",
    coachName: "",
    trainingSchedule: "Tue & Thu 3:30 PM - 5:30 PM",
    status: "active" as "active" | "draft" | "completed",
    playersText: "",
  });

  const isAdminOrTeacher =
    currentRole === "admin" || currentRole === "super_admin";

  const handleOpenTournamentEditor = (tournament: Tournament) => {
    setEditTournamentForm({
      name: tournament.name,
      sportName: tournament.sportName,
      category: tournament.category,
      format: tournament.format,
      status: tournament.status,
      currentRound: tournament.currentRound || "",
      venue: tournament.venue,
      organizer: tournament.organizer,
      trophyTitle: tournament.trophyTitle,
      champion: tournament.champion || "",
      runnerUp: tournament.runnerUp || "",
      description: tournament.description || "",
      winPoints: tournament.winPoints,
      drawPoints: tournament.drawPoints,
      lossPoints: tournament.lossPoints,
    });

    setEditingTournament(tournament);
  };

  // Filter tournaments
  const filteredTournaments = tournaments.filter((tr) => {
    const matchSport =
      selectedSport === "All" ||
      tr.sportName.toLowerCase().includes(selectedSport.toLowerCase());

    const matchStatus =
      selectedStatus === "All" || tr.status === selectedStatus;

    const matchSearch =
      tr.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      tr.venue.toLowerCase().includes(searchQuery.toLowerCase()) ||
      tr.trophyTitle.toLowerCase().includes(searchQuery.toLowerCase());

    return matchSport && matchStatus && matchSearch;
  });

  // Create tournament
  const handleCreateTournament = (e: React.FormEvent) => {
    e.preventDefault();

    if (
      !tournamentForm.name.trim() ||
      !tournamentForm.sportName ||
      !tournamentForm.startDate ||
      !tournamentForm.endDate ||
      !tournamentForm.venue.trim()
    ) {
      return;
    }

    const teamsArray = tournamentForm.participatingTeamsInput
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    const sportObj = sports.find(
      (s) => s.name === tournamentForm.sportName
    );

    createTournament({
      name: tournamentForm.name,
      sportId: sportObj?.id || "",
      sportName: tournamentForm.sportName,
      category: tournamentForm.category,
      format: tournamentForm.format,
      startDate: tournamentForm.startDate,
      endDate: tournamentForm.endDate,
      venue: tournamentForm.venue,
      organizer: tournamentForm.organizer,
      trophyTitle: tournamentForm.trophyTitle,
      participatingTeams: teamsArray,
      teamsCount: teamsArray.length,
      status: tournamentForm.status,
      currentRound: tournamentForm.currentRound,
      description: tournamentForm.description,
      rules: tournamentForm.rules,
      winPoints: tournamentForm.winPoints,
      drawPoints: tournamentForm.drawPoints,
      lossPoints: tournamentForm.lossPoints,
    });

    setIsCreateTournamentModalOpen(false);

    setTournamentForm({
      name: "",
      sportName: "",
      category: "",
      format: "group_stage_knockout",
      startDate: "",
      endDate: "",
      venue: "",
      organizer: "",
      trophyTitle: "",
      participatingTeamsInput: "",
      status: "upcoming",
      currentRound: "",
      description: "",
      rules: "",
      winPoints: 2,
      drawPoints: 1,
      lossPoints: 0,
    });
  };

  // Schedule or update fixture
  const handleScheduleFixture = async (e: React.FormEvent) => {
    e.preventDefault();

    if (
      !fixtureForm.competitionName.trim() ||
      !fixtureForm.sportName ||
      !fixtureForm.homeTeam.trim() ||
      !fixtureForm.awayTeam.trim() ||
      !fixtureForm.date ||
      !fixtureForm.time.trim() ||
      !fixtureForm.venue.trim()
    ) {
      return;
    }

    try {
      const fixture = {
        tournamentId: fixtureForm.tournamentId || null,
        competitionName: fixtureForm.competitionName,
        sportName: fixtureForm.sportName,
        homeTeam: fixtureForm.homeTeam,
        awayTeam: fixtureForm.awayTeam,
        homeTeamId: fixtureForm.homeTeamId || null,
        awayTeamId: fixtureForm.awayTeamId || null,
        date: fixtureForm.date,
        time: fixtureForm.time,
        venue: fixtureForm.venue,
        status: editingFixture?.status || ("scheduled" as const),
      };

      if (editingFixture) {
        await updateFixture(editingFixture.id, fixture);
      } else {
        await createFixture(fixture);
      }
    } catch {
      return;
    }

    setIsScheduleFixtureModalOpen(false);
    setEditingFixture(null);

    setFixtureForm({
      tournamentId: "",
      competitionName: "",
      sportName: "",
      homeTeam: "",
      awayTeam: "",
      homeTeamId: "",
      awayTeamId: "",
      date: "",
      time: "",
      venue: "",
    });
  };

  // Record match score
  const handleScoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedFixtureForScore) return;

    try {
      await recordMatchResult(
        selectedFixtureForScore,
        homeScore,
        awayScore,
        outcome
      );
    } catch {
      return;
    }

    setSelectedFixtureForScore(null);
    setHomeScore("");
    setAwayScore("");
    setOutcome("");
  };

  // Edit fixture
  const handleEditFixture = (fixture: Fixture) => {
    setEditingFixture(fixture);

    setFixtureForm({
      tournamentId: fixture.tournamentId || "",
      competitionName: fixture.competitionName,
      sportName: fixture.sportName,
      homeTeam: fixture.homeTeam,
      awayTeam: fixture.awayTeam,
      homeTeamId: fixture.homeTeamId || "",
      awayTeamId: fixture.awayTeamId || "",
      date: fixture.date,
      time: fixture.time,
      venue: fixture.venue,
    });

    setIsScheduleFixtureModalOpen(true);
  };
  // Update tournament
  const handleUpdateTournamentSubmit = async (
    e: React.FormEvent
  ) => {
    e.preventDefault();

    if (!editingTournament) return;

    await updateTournament(editingTournament.id, {
      name: editTournamentForm.name,
      sportName: editTournamentForm.sportName,
      category: editTournamentForm.category,
      format: editTournamentForm.format,
      status: editTournamentForm.status,
      currentRound: editTournamentForm.currentRound || undefined,
      venue: editTournamentForm.venue,
      organizer: editTournamentForm.organizer,
      trophyTitle: editTournamentForm.trophyTitle,
      champion: editTournamentForm.champion || undefined,
      runnerUp: editTournamentForm.runnerUp || undefined,
      description: editTournamentForm.description,
      winPoints: editTournamentForm.winPoints,
      drawPoints: editTournamentForm.drawPoints,
      lossPoints: editTournamentForm.lossPoints,
    });

    setEditingTournament(null);
  };

  // Create team
  const handleCreateTeamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!teamForm.name.trim() || !teamForm.sportName.trim()) return;

    const playersList = teamForm.playersText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const parts = line.split("-").map((p) => p.trim());

        return {
          id: `player_${idx + 1}`,
          name: parts[0] || `Player ${idx + 1}`,
          position: parts[1] || "Squad Player",
          grade: parts[2] || "Grade 11",
        };
      });

    const coach = sportsCoaches.find((member) => member.id === teamForm.coachId);
    await createSportsTeam({
      sportName: teamForm.sportName,
      name: teamForm.name,
      coachId: coach?.id || null,
      coachName: coach?.name || teamForm.coachName,
      trainingSchedule: teamForm.trainingSchedule,
      status: teamForm.status,
      players: playersList,
    });

    setIsCreateTeamModalOpen(false);

    setTeamForm({
      name: "",
      sportName: "Cricket",
      coachId: "",
      coachName: "",
      trainingSchedule: "Tue & Thu 3:30 PM - 5:30 PM",
      status: "active",
      playersText: "",
    });
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {currentRole !== "parent" && <>
      <SportsNotifications />
      {/* Top Banner */}
      <div className="relative overflow-hidden rounded-2xl sm:rounded-3xl bg-gradient-to-br from-foreground via-primary to-foreground text-white p-3.5 sm:px-5 sm:py-4 lg:px-6 lg:py-4 shadow-md">
        <div className="absolute right-0 top-0 translate-x-8 -translate-y-4 opacity-10 pointer-events-none">
          <Trophy className="h-72 w-72 text-white" />
        </div>

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3.5 sm:gap-6">
          <div className="min-w-0 flex-1 basis-80 space-y-1 sm:space-y-1.5 max-w-xl">
            <h1 className="text-lg sm:text-3xl font-extrabold tracking-tight text-white leading-snug">
              {t.sports.title || "Sports Operations & Tournaments"}
            </h1>

            <p className="text-xs sm:text-sm text-emerald-100/80 leading-relaxed">
              Organize sports tournaments, manage team rosters, track live
              scorecards, and monitor league standings.
            </p>
          </div>

          <div className="flex min-w-0 flex-1 basis-[36rem] flex-col sm:flex-row sm:flex-wrap sm:justify-end items-stretch sm:items-center gap-2.5 sm:gap-3">
            <div className="grid grid-cols-3 divide-x divide-white/20 bg-white/10 backdrop-blur-md rounded-xl sm:rounded-2xl py-2.5 px-2 sm:p-4 border border-white/20 text-xs shrink-0 w-full sm:w-auto">
              <div className="text-center px-2 sm:px-3">
                <p className="text-lg sm:text-xl font-extrabold text-accent leading-tight">
                  {tournaments.length}
                </p>
                <p className="text-[10px] text-emerald-200 mt-0.5">
                  Tournaments
                </p>
              </div>

              <div className="text-center px-2 sm:px-3">
                <p className="text-lg sm:text-xl font-extrabold text-white leading-tight">
                  {teams.length}
                </p>
                <p className="text-[10px] text-emerald-200 mt-0.5">Squads</p>
              </div>

              <div className="text-center px-2 sm:px-3">
                <p className="text-lg sm:text-xl font-extrabold text-sky-300 leading-tight">
                  {fixtures.length}
                </p>
                <p className="text-[10px] text-emerald-200 mt-0.5">Fixtures</p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 min-w-0">
              {isAdminOrTeacher ? (
                <>
                  <Button
                    onClick={() => setActiveTab("admin_registrations")}
                    variant="outline"
                    className="bg-white/10 hover:bg-white/20 border-white/30 text-white font-bold text-xs h-9 sm:h-10 px-3.5 rounded-xl cursor-pointer"
                  >
                    <ClipboardCheck className="h-4 w-4 mr-1 text-primary-soft-border" />
                    <span>Approvals Desk</span>
                  </Button>

                  <Button
                    onClick={() => {
                      setEditingFixture(null);
                      setIsScheduleFixtureModalOpen(true);
                    }}
                    variant="outline"
                    className="bg-white/10 hover:bg-white/20 border-white/30 text-white font-bold text-xs h-9 sm:h-10 px-3.5 rounded-xl cursor-pointer"
                  >
                    <Calendar className="h-4 w-4 mr-1 text-primary-soft-border" />
                    <span>Schedule Match</span>
                  </Button>

                  <Button
                    onClick={() => setIsCreateTournamentModalOpen(true)}
                    className="bg-accent hover:bg-[#dfa224] text-foreground font-black text-xs shadow-md flex items-center justify-center gap-1.5 h-9 sm:h-10 px-4 rounded-xl cursor-pointer"
                  >
                    <Plus className="h-4 w-4 text-foreground" />
                    <span>
                      {t.sports.createTournament || "New Tournament"}
                    </span>
                  </Button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab("registration")}
                  className="w-full sm:w-auto bg-accent hover:bg-[#dfa224] text-foreground font-black text-xs shadow-md inline-flex items-center justify-center gap-1.5 h-9 sm:h-10 px-4 rounded-xl cursor-pointer transition-colors whitespace-nowrap"
                >
                  <span>+ Register for Championship</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar border-b border-border">
        {isAdminOrTeacher ? (
          <>
            <button
              onClick={() => setActiveTab("tournaments")}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === "tournaments"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft hover:text-primary border border-slate-200"
              }`}
            >
              <Trophy className="h-4 w-4" />
              <span>Tournaments & Brackets</span>
            </button>

            <button
              onClick={() => setActiveTab("teams")}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === "teams"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft hover:text-primary border border-slate-200"
              }`}
            >
              <Users className="h-4 w-4" />
              <span>Teams & Squads</span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-black ${
                  activeTab === "teams"
                    ? "bg-white/20 text-white"
                    : "bg-emerald-100 text-primary"
                }`}
              >
                {teams.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab("admin_registrations")}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === "admin_registrations"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft hover:text-primary border border-slate-200"
              }`}
            >
              <ClipboardCheck className="h-4 w-4" />
              <span>Registrations & Approvals Desk</span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-black ${
                  activeTab === "admin_registrations"
                    ? "bg-white/20 text-white"
                    : "bg-emerald-100 text-primary"
                }`}
              >
                {athleteRegistrations.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab("fixtures")}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === "fixtures"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft hover:text-primary border border-slate-200"
              }`}
            >
              <Calendar className="h-4 w-4" />
              <span>Fixtures & Match Scoring</span>
            </button>

            <button
              onClick={() => setActiveTab("standings")}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === "standings"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft hover:text-primary border border-slate-200"
              }`}
            >
              <Award className="h-4 w-4" />
              <span>League Standings</span>
            </button>
          </>
        ) : (
          <>
            <button
              onClick={() => setActiveTab("tournaments")}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === "tournaments"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft hover:text-primary border border-slate-200"
              }`}
            >
              <Trophy className="h-4 w-4" />
              <span>Tournaments & Championships</span>
            </button>

            <button
              onClick={() => setActiveTab("teams")}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === "teams"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft hover:text-primary border border-slate-200"
              }`}
            >
              <Users className="h-4 w-4" />
              <span>Teams & Squads</span>
            </button>

            <button
              onClick={() => setActiveTab("registration")}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === "registration"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft hover:text-primary border border-slate-200"
              }`}
            >
              <Sparkles className="h-4 w-4 text-amber-500" />
              <span>Online Registration</span>
            </button>

            <button
              onClick={() => setActiveTab("check_registration")}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === "check_registration"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft hover:text-primary border border-slate-200"
              }`}
            >
              <Search className="h-4 w-4" />
              <span>Check My Registration</span>
            </button>

            <button
              onClick={() => setActiveTab("fixtures")}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === "fixtures"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft hover:text-primary border border-slate-200"
              }`}
            >
              <Calendar className="h-4 w-4" />
              <span>Fixtures & Schedule</span>
            </button>

            <button
              onClick={() => setActiveTab("standings")}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === "standings"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft hover:text-primary border border-slate-200"
              }`}
            >
              <Award className="h-4 w-4" />
              <span>League Standings</span>
            </button>
          </>
        )}
      </div>

      </>}
      {currentRole === "parent" && (
        <div className="space-y-5">
          <h1 className="text-xl font-black text-foreground">Children&apos;s Sports Achievements</h1>
          {parentAchievementsLoading ? (
            <Card className="border-border bg-white p-10 text-center">
              <p className="text-xs font-bold text-slate-500">Loading children&apos;s sports achievements...</p>
            </Card>
          ) : parentAchievementsError ? (
            <Card className="border-rose-200 bg-white p-10 text-center">
              <p role="alert" className="text-xs font-bold text-rose-700">{parentAchievementsError}</p>
            </Card>
          ) : parentAchievements.length === 0 ? (
            <Card className="border-border bg-white p-10 text-center space-y-2">
              <Award className="mx-auto h-8 w-8 text-amber-500" />
              <h2 className="text-base font-black text-foreground">No linked children found</h2>
              <p className="text-xs text-slate-500">Sports achievements are available only after a student link is approved.</p>
            </Card>
          ) : (
            <>
              {parentAchievements.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {parentAchievements.map((child) => (
                    <button
                      key={child.childId}
                      type="button"
                      onClick={() => setSelectedChildId(child.childId)}
                      className={`shrink-0 rounded-xl border px-4 py-2 text-xs font-bold transition-all ${
                        selectedChildId === child.childId
                          ? "border-primary bg-primary text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:border-primary"
                      }`}
                    >
                      {child.name}
                    </button>
                  ))}
                </div>
              )}

              {(() => {
                const child = parentAchievements.find((item) => item.childId === selectedChildId) || parentAchievements[0];
                return (
                  <div className="space-y-4">
                    <Card className="border-border bg-gradient-to-r from-white to-background">
                      <CardContent className="p-5">
                        <div className="flex items-center gap-3">
                          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-sm font-black text-white">
                            {(child.name || "Student").split(" ").filter(Boolean).map((part) => part[0]).slice(0, 2).join("").toUpperCase() || "ST"}
                          </div>
                          <div>
                            <p className="text-base font-black text-foreground">{child.name || "Student"}</p>
                            <p className="text-[11px] font-bold text-slate-500">{child.studentIdNo || ""}</p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>

                    {(child.achievements || []).length === 0 ? (
                      <Card className="border-border bg-white p-10 text-center space-y-2">
                        <Trophy className="mx-auto h-8 w-8 text-slate-300" />
                        <h3 className="text-sm font-black text-foreground">No achievements recorded</h3>
                        <p className="text-xs text-slate-500">No sports achievements have been added for {child.name}.</p>
                      </Card>
                    ) : (
                      <div className="grid gap-4 md:grid-cols-2">
                        {child.achievements.map((achievement, index) => {
                          const record = achievement as {
                            id?: string;
                            title?: string;
                            description?: string | null;
                            date?: string;
                            category?: string;
                          };
                          return (
                            <Card key={record.id || `${child.childId}-${index}`} className="border-amber-200 bg-white">
                              <CardContent className="p-5">
                                <div className="flex items-start gap-3">
                                  <div className="rounded-xl bg-amber-50 p-2.5 text-amber-700">
                                    <Trophy className="h-5 w-5" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-sm font-black text-foreground">{record.title || "Sports Achievement"}</p>
                                    {record.category && (
                                      <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-amber-700">{record.category}</p>
                                    )}
                                    {record.description && (
                                      <p className="mt-2 text-xs leading-relaxed text-slate-600">{record.description}</p>
                                    )}
                                  </div>
                                </div>
                              </CardContent>
                            </Card>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}
        </div>
      )}

      {/* TAB 1: TOURNAMENTS */}
      {activeTab === "tournaments" && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 bg-white p-3.5 sm:p-4 rounded-2xl border border-border shadow-xs">
            <div className="relative flex-1 w-full sm:max-w-md">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search tournaments, venues, trophies..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-primary bg-background"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:gap-3 w-full sm:w-auto">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5 text-xs font-bold text-slate-600 min-w-0">
                <span className="inline-flex items-center gap-1 text-[10px] sm:text-xs text-slate-500 sm:text-slate-600">
                  <Filter className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-slate-400 shrink-0" />
                  <span>Sport:</span>
                </span>
                <CustomSelect
                  value={selectedSport}
                  onChange={(e) => setSelectedSport(e.target.value)}
                  className="w-full sm:w-auto min-w-0 max-w-full px-2.5 py-2 sm:py-1.5 rounded-xl border border-slate-200 bg-background text-slate-700 text-xs font-semibold focus:outline-none"
                >
                  <option value="All">All Disciplines</option>
                  {sports.map((sp) => (
                    <option key={sp.id} value={sp.name}>
                      {sp.name}
                    </option>
                  ))}
                </CustomSelect>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5 text-xs font-bold text-slate-600 min-w-0">
                <span className="text-[10px] sm:text-xs text-slate-500 sm:text-slate-600">Status:</span>
                <CustomSelect
                  value={selectedStatus}
                  onChange={(e) => setSelectedStatus(e.target.value)}
                  className="w-full sm:w-auto min-w-0 max-w-full px-2.5 py-2 sm:py-1.5 rounded-xl border border-slate-200 bg-background text-slate-700 text-xs font-semibold focus:outline-none"
                >
                  <option value="All">All Statuses</option>
                  <option value="ongoing">Ongoing</option>
                  <option value="upcoming">Upcoming</option>
                  <option value="registration_open">Registration Open</option>
                  <option value="completed">Completed</option>
                </CustomSelect>
              </div>
            </div>
          </div>

          {filteredTournaments.length === 0 ? (
            <Card className="border-border bg-white p-12 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                <Trophy className="w-8 h-8" />
              </div>

              <div className="space-y-1 max-w-sm mx-auto">
                <h2 className="text-base font-black text-foreground">
                  No Tournaments Found
                </h2>
                <p className="text-xs text-slate-500">
                  {searchQuery || selectedSport !== "All"
                    ? "Try adjusting your filters or search keywords."
                    : "No tournaments registered in this category yet."}
                </p>
              </div>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {filteredTournaments.map((tr) => (
                <Card
                  key={tr.id}
                  className="border-border bg-white shadow-xs hover:border-primary/40 transition-all overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div className="p-4 sm:p-5 border-b border-border bg-background space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-primary-soft text-primary flex items-center justify-center shrink-0 border border-primary-soft-border shadow-xs">
                            <Trophy className="h-5 w-5 sm:h-6 sm:w-6 text-accent-hover" />
                          </div>

                          <div className="min-w-0 flex-1">
                            <h3 className="text-sm sm:text-base font-black text-foreground leading-snug break-words">
                              {tr.name}
                            </h3>

                            <p className="text-xs text-accent-hover font-bold flex items-center gap-1 mt-0.5 min-w-0">
                              <Crown className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{tr.trophyTitle}</span>
                            </p>
                          </div>
                        </div>

                        <Badge
                          variant={
                            tr.status === "ongoing"
                              ? "success"
                              : tr.status === "upcoming"
                              ? "info"
                              : tr.status === "registration_open"
                              ? "warning"
                              : "secondary"
                          }
                          className="capitalize shrink-0 whitespace-nowrap"
                        >
                          {tr.status.replace("_", " ")}
                        </Badge>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-primary text-white leading-tight">
                          {tr.sportName}
                        </span>
                        <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md whitespace-nowrap">
                          {tr.category}
                        </span>
                      </div>
                    </div>

                    <CardContent className="p-5 space-y-4 text-xs">
                      <p className="text-slate-600 text-xs leading-relaxed">
                        {tr.description}
                      </p>

                      <div className="grid grid-cols-2 gap-2 bg-background p-3 rounded-xl border border-border">
                        <div className="space-y-0.5">
                          <span className="text-[10px] text-slate-400 font-bold uppercase block">
                            Dates
                          </span>
                          <span className="font-bold text-slate-700 flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-primary" />
                            {tr.startDate} → {tr.endDate}
                          </span>
                        </div>

                        <div className="space-y-0.5">
                          <span className="text-[10px] text-slate-400 font-bold uppercase block">
                            Format
                          </span>
                          <span className="font-bold text-slate-700 capitalize">
                            {tr.format.replace(/_/g, " ")}
                          </span>
                        </div>

                        <div className="col-span-2 space-y-0.5 pt-1 border-t border-slate-100">
                          <span className="text-[10px] text-slate-400 font-bold uppercase block">
                            Host Grounds
                          </span>
                          <span className="font-bold text-slate-700 flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-slate-400" />
                            {tr.venue}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                          <span>
                            Participating Schools &amp; Teams (
                            {tr.participatingTeams?.length || 0})
                          </span>

                          {tr.currentRound && (
                            <span className="text-primary bg-primary-soft px-2 py-0.5 rounded-md font-black">
                              {tr.currentRound}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto pt-1">
                          {tr.participatingTeams?.map((tmName, idx) => (
                            <span
                              key={idx}
                              className={`text-[10px] font-bold px-2 py-1 rounded-lg border ${
                                tmName.toLowerCase().includes("st. michael")
                                  ? "bg-emerald-50 text-primary border-emerald-300 ring-1 ring-emerald-300"
                                  : "bg-white text-slate-700 border-slate-200"
                              }`}
                            >
                              {tmName}
                            </span>
                          ))}
                        </div>
                      </div>

                      {tr.champion && (
                        <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-amber-200 text-amber-900 flex items-center justify-center font-black">
                            🏆
                          </div>

                          <div>
                            <span className="text-[10px] font-black uppercase text-amber-700 block">
                              Defending Champion
                            </span>
                            <span className="text-xs font-black text-amber-950">
                              {tr.champion}
                            </span>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </div>

                  <div className="p-4 bg-background border-t border-border flex items-center justify-between gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedSport(tr.sportName);
                        setActiveTab("fixtures");
                      }}
                      className="text-xs font-bold text-primary border-primary/30 hover:bg-primary-soft"
                    >
                      View Tournament Fixtures →
                    </Button>

                    {isAdminOrTeacher && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setFixtureForm({
                              ...fixtureForm,
                              tournamentId: tr.id,
                              competitionName: tr.name,
                              sportName: tr.sportName,
                              homeTeamId: "",
                              awayTeamId: "",
                              venue: tr.venue,
                            });
                            setEditingFixture(null);
                            setIsScheduleFixtureModalOpen(true);
                          }}
                          className="text-[11px] font-bold text-slate-700 border-slate-200 hover:bg-slate-100"
                        >
                          + Add Fixture
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            handleOpenTournamentEditor(tr)
                          }
                          className="text-slate-500 hover:text-primary hover:border-primary p-2"
                          title="Edit Tournament"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => deleteTournament(tr.id)}
                          className="text-slate-400 hover:text-rose-600 hover:border-rose-300 p-2"
                          title="Delete Tournament"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: FIXTURES */}
      {activeTab === "fixtures" && (
        <MatchCenterFixturesView
          defaultFixtures={fixtures}
          isAdminOrTeacher={isAdminOrTeacher}
          onScheduleNewFixture={() => {
            setEditingFixture(null);
            setIsScheduleFixtureModalOpen(true);
          }}
          onEditFixture={handleEditFixture}
          onRecordScore={(fixtureId: string) =>
            setSelectedFixtureForScore(fixtureId)
          }
          onDeleteFixture={(fixtureId: string) =>
            deleteFixture(fixtureId)
          }
        />
      )}

      {/* TAB: TEAMS */}
      {activeTab === "teams" && (
        <div className="space-y-6">
          {(isAdminOrTeacher || currentRole === "student") && (
            <TeamInvitations manager={isAdminOrTeacher} teams={teams} />
          )}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border">
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {[
                "All",
                "Cricket",
                "Football",
                "Basketball",
                "Athletics",
                "Volleyball",
                "Badminton",
              ].map((sportName) => (
                <button
                  key={sportName}
                  onClick={() => setSelectedSportForTeams(sportName)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                    selectedSportForTeams === sportName
                      ? "bg-primary text-white shadow-xs"
                      : "bg-white text-slate-600 hover:text-primary border border-slate-200"
                  }`}
                >
                  {sportName}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative min-w-[200px]">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={teamSearchQuery}
                  onChange={(e) => setTeamSearchQuery(e.target.value)}
                  placeholder="Search squad or coach..."
                  className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-primary"
                />
              </div>

              {isAdminOrTeacher && (
                <Button
                  onClick={() => setIsCreateTeamModalOpen(true)}
                  className="bg-primary hover:bg-primary-hover text-white text-xs font-black h-9 px-3.5 rounded-xl shadow-xs shrink-0 flex items-center gap-1.5"
                >
                  <Plus className="h-4 w-4" />
                  <span>New Squad</span>
                </Button>
              )}
            </div>
          </div>

          {teams.filter((team) => {
            const matchSport =
              selectedSportForTeams === "All" ||
              team.sportName
                .toLowerCase()
                .includes(selectedSportForTeams.toLowerCase());

            const matchSearch =
              !teamSearchQuery ||
              team.name
                .toLowerCase()
                .includes(teamSearchQuery.toLowerCase()) ||
              team.coachName
                .toLowerCase()
                .includes(teamSearchQuery.toLowerCase());

            return matchSport && matchSearch;
          }).length === 0 ? (
            <div className="p-12 text-center bg-white rounded-3xl border border-dashed border-slate-200 space-y-3">
              <Users className="h-10 w-10 text-slate-300 mx-auto" />
              <p className="font-bold text-sm text-slate-700">
                No sports squads found
              </p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                {teams.length === 0
                  ? "Squads and athlete rosters will appear here once registered or created."
                  : "No squads match the selected sport filter or search query."}
              </p>

              {isAdminOrTeacher && (
                <Button
                  onClick={() => setIsCreateTeamModalOpen(true)}
                  className="bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-xl mt-2"
                >
                  + Create First Squad
                </Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {teams
                .filter((team) => {
                  const matchSport =
                    selectedSportForTeams === "All" ||
                    team.sportName
                      .toLowerCase()
                      .includes(selectedSportForTeams.toLowerCase());

                  const matchSearch =
                    !teamSearchQuery ||
                    team.name
                      .toLowerCase()
                      .includes(teamSearchQuery.toLowerCase()) ||
                    team.coachName
                      .toLowerCase()
                      .includes(teamSearchQuery.toLowerCase());

                  return matchSport && matchSearch;
                })
                .map((team) => (
                  <Card
                    key={team.id}
                    className="border-border bg-white shadow-xs overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <CardHeader className="p-5 pb-3 border-b border-border">
                        <div className="flex items-center justify-between gap-2">
                          <Badge
                            variant="success"
                            className="capitalize text-[10px]"
                          >
                            {team.status || "active squad"}
                          </Badge>

                          <span className="text-xs text-slate-500 font-bold bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200">
                            {team.players?.length ||
                              team.playersCount ||
                              0}{" "}
                            Athletes
                          </span>
                        </div>

                        <CardTitle className="text-base font-black text-foreground mt-2">
                          {team.name}
                        </CardTitle>

                        <p className="text-xs text-primary font-bold flex items-center gap-1.5 mt-0.5">
                          <Trophy className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                          <span>{team.sportName}</span>
                          {team.coachName && (
                            <span className="text-slate-400">
                              • Coach: {team.coachName}
                            </span>
                          )}
                        </p>
                      </CardHeader>

                      <CardContent className="p-5 space-y-3">
                        {team.trainingSchedule && (
                          <div className="p-2.5 rounded-xl bg-background border border-border text-[11px] text-slate-700">
                            <span className="text-[10px] font-black uppercase text-slate-400 block">
                              Training Routine
                            </span>
                            <span className="font-semibold text-slate-700">
                              {team.trainingSchedule}
                            </span>
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <span className="text-[10px] font-black uppercase text-slate-400 block">
                            Squad Roster
                          </span>

                          <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                            {team.players && team.players.length > 0 ? (
                              team.players.map((player, idx) => (
                                <div
                                  key={player.id || idx}
                                  className="flex items-center justify-between p-2 rounded-lg bg-slate-50 text-xs"
                                >
                                  <span className="font-bold text-foreground">
                                    {player.name}
                                  </span>
                                  <span className="text-[11px] text-slate-500 font-medium">
                                    {player.position}
                                  </span>
                                </div>
                              ))
                            ) : (
                              <p className="text-xs text-slate-400 italic">
                                No individual players assigned yet.
                              </p>
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </div>

                    {isAdminOrTeacher && (
                      <div className="p-3 bg-background border-t border-border flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => deleteSportsTeam(team.id)}
                          className="text-slate-400 hover:text-rose-600 hover:bg-rose-50 h-8 px-2"
                          title="Delete Squad"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </Card>
                ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: STANDINGS */}
      {activeTab === "standings" && (
        <ChampionshipStandingsView
          defaultStandings={standings}
          status={standingsStatus}
          onRetry={fetchSportsOperations}
        />
      )}

      {/* TAB: ONLINE REGISTRATION */}
      {activeTab === "registration" && (
        <SportsRegistrationWizard
          championshipSports={championshipSports}
          onRegistrationComplete={handleNewRegistration}
          onCancel={() => setActiveTab("tournaments")}
          currentUser={currentUser}
        />
      )}

      {/* TAB: CHECK REGISTRATION */}
      {activeTab === "check_registration" && (
        <CheckRegistrationView
          registrations={sportsRegistrations}
          onOpenRegister={() => setActiveTab("registration")}
        />
      )}

      {/* TAB: ADMIN REGISTRATIONS */}
      {activeTab === "admin_registrations" && (
        <>
          {currentRole === "admin" && (
            <SportsPaymentReview onChanged={async () => {
              setAdminAthleteRegistrations(mapRegistrationRecords(await api.sports.getRegistrations()));
            }} />
          )}
          <AdminSportsRegistrationsDesk
            registrations={athleteRegistrations}
            onUpdateRegistrationStatus={handleUpdateRegStatus}
            sportsList={championshipSports}
            onAddSport={handleAddChampionshipSport}
            onAddEvent={handleAddChampionshipEvent}
          />
        </>
      )}

      {/* MODAL: CREATE TOURNAMENT */}
      {isCreateTournamentModalOpen && (
        <Modal
          isOpen={isCreateTournamentModalOpen}
          onClose={() => setIsCreateTournamentModalOpen(false)}
          title="Create Inter-School Tournament / Championship 🏆"
          description="Publish a new school tournament with official rules, host grounds, and participating teams."
        >
          <form
            onSubmit={handleCreateTournament}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                Tournament Title *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. All-Island Inter-School T20 Cricket Championship 2026"
                value={tournamentForm.name}
                onChange={(e) =>
                  setTournamentForm({
                    ...tournamentForm,
                    name: e.target.value,
                  })
                }
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Sport Discipline *
                </label>
                <CustomSelect
                  required
                  value={tournamentForm.sportName}
                  onChange={(e) =>
                    setTournamentForm({
                      ...tournamentForm,
                      sportName: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                >
                  <option value="">Select a sport</option>
                  {sports.map((sp) => (
                    <option key={sp.id} value={sp.name}>
                      {sp.name}
                    </option>
                  ))}
                </CustomSelect>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Age Category / Division
                </label>
                <input
                  type="text"
                  placeholder="e.g. Under-19 Division 1 or Under-17"
                  value={tournamentForm.category}
                  onChange={(e) =>
                    setTournamentForm({
                      ...tournamentForm,
                      category: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Tournament Format
                </label>
                <CustomSelect
                  value={tournamentForm.format}
                  onChange={(e) =>
                    setTournamentForm({
                      ...tournamentForm,
                      format: e.target.value as TournamentFormat,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                >
                  <option value="group_stage_knockout">
                    Group Stage + Knockout
                  </option>
                  <option value="knockout">Pure Knockout Cup</option>
                  <option value="round_robin">Round Robin League</option>
                  <option value="league">Points League</option>
                </CustomSelect>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  required
                  value={tournamentForm.startDate}
                  onChange={(e) =>
                    setTournamentForm({
                      ...tournamentForm,
                      startDate: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  End Date
                </label>
                <input
                  type="date"
                  required
                  value={tournamentForm.endDate}
                  onChange={(e) =>
                    setTournamentForm({
                      ...tournamentForm,
                      endDate: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Host Grounds / Stadium
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Colombo Colts Grounds & College Oval"
                  value={tournamentForm.venue}
                  onChange={(e) =>
                    setTournamentForm({
                      ...tournamentForm,
                      venue: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Trophy / Shield Title
                </label>
                <input
                  type="text"
                  placeholder="e.g. Governor's Challenge Shield"
                  value={tournamentForm.trophyTitle}
                  onChange={(e) =>
                    setTournamentForm({
                      ...tournamentForm,
                      trophyTitle: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                Participating Schools &amp; Squads (Comma Separated)
              </label>
              <textarea
                rows={2}
                value={tournamentForm.participatingTeamsInput}
                onChange={(e) =>
                  setTournamentForm({
                    ...tournamentForm,
                    participatingTeamsInput: e.target.value,
                  })
                }
                placeholder="Enter school or team names, separated by commas"
                className="w-full p-3 rounded-xl bg-background border border-slate-300 text-slate-900 text-xs focus:outline-none focus:border-primary"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">
                Type team names separated by commas. Each will be
                automatically registered into the tournament bracket.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Initial Status
                </label>
                <CustomSelect
                  value={tournamentForm.status}
                  onChange={(e) =>
                    setTournamentForm({
                      ...tournamentForm,
                      status: e.target.value as TournamentStatus,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                >
                  <option value="upcoming">Upcoming</option>
                  <option value="ongoing">Ongoing</option>
                  <option value="registration_open">
                    Registration Open
                  </option>
                  <option value="completed">Completed</option>
                </CustomSelect>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Current Stage / Round
                </label>
                <input
                  type="text"
                  placeholder="e.g. Group Stage, Quarter Finals"
                  value={tournamentForm.currentRound}
                  onChange={(e) =>
                    setTournamentForm({
                      ...tournamentForm,
                      currentRound: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                Tournament Overview &amp; Regulations
              </label>
              <textarea
                rows={2}
                value={tournamentForm.description}
                onChange={(e) =>
                  setTournamentForm({
                    ...tournamentForm,
                    description: e.target.value,
                  })
                }
                placeholder="Brief summary of tournament rules, qualifications, and live stream coverage."
                className="w-full p-3 rounded-xl bg-background border border-slate-300 text-slate-900 text-xs focus:outline-none focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              {(["winPoints", "drawPoints", "lossPoints"] as const).map((field) => (
                <label key={field} className="text-xs font-bold text-slate-700">
                  {field === "winPoints" ? "Win points" : field === "drawPoints" ? "Draw points" : "Loss points"}
                  <input type="number" min={0} max={100} required value={tournamentForm[field]}
                    onChange={(e) => setTournamentForm({ ...tournamentForm, [field]: e.target.valueAsNumber })}
                    className="mt-1 w-full h-10 px-3 rounded-xl border border-slate-300" />
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsCreateTournamentModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-primary hover:bg-primary-hover text-white font-black text-xs px-5 shadow-sm"
              >
                Publish &amp; Create Tournament 🏆
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL: SCHEDULE / EDIT FIXTURE */}
      {isScheduleFixtureModalOpen && (
        <Modal
          isOpen={isScheduleFixtureModalOpen}
          onClose={() => {
            setIsScheduleFixtureModalOpen(false);
            setEditingFixture(null);
          }}
          title={
            editingFixture
              ? "Edit Match Fixture"
              : "Schedule Match Fixture"
          }
          description={
            editingFixture
              ? "Update this fixture's schedule and participating teams."
              : "Schedule a match under an existing tournament or inter-collegiate friendly."
          }
        >
          <form
            onSubmit={handleScheduleFixture}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                Tournament (Optional)
              </label>
              <CustomSelect
                value={fixtureForm.tournamentId}
                onChange={(event) => {
                  const tournament = tournaments.find(
                    (item) => item.id === event.target.value
                  );

                  setFixtureForm({
                    ...fixtureForm,
                    tournamentId: tournament?.id || "",
                    ...(tournament && tournament.sportName !== fixtureForm.sportName
                      ? { homeTeamId: "", awayTeamId: "" }
                      : {}),
                    ...(tournament
                      ? {
                          competitionName: tournament.name,
                          sportName: tournament.sportName,
                          venue: tournament.venue,
                        }
                      : {}),
                  });
                }}
                className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm"
              >
                <option value="">
                  Independent fixture / friendly
                </option>
                {tournaments.map((tournament) => (
                  <option key={tournament.id} value={tournament.id}>
                    {tournament.name}
                  </option>
                ))}
              </CustomSelect>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                Tournament / Competition Name
              </label>
              <input
                type="text"
                required
                placeholder="e.g. All-Island Inter-School Tier 1 Cricket Championship"
                value={fixtureForm.competitionName}
                onChange={(e) =>
                  setFixtureForm({
                    ...fixtureForm,
                    competitionName: e.target.value,
                  })
                }
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Home Team
                </label>
                <input
                  type="text"
                  required
                  value={fixtureForm.homeTeam}
                  onChange={(e) =>
                    setFixtureForm({
                      ...fixtureForm,
                      homeTeam: e.target.value,
                      homeTeamId: "",
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
                <CustomSelect aria-label="Link home team" value={fixtureForm.homeTeamId}
                  onChange={(e) => {
                    const team = teams.find((item) => item.id === e.target.value);
                    setFixtureForm({ ...fixtureForm, homeTeamId: team?.id || "", homeTeam: team?.name || fixtureForm.homeTeam });
                  }}>
                  <option value="">No linked team</option>
                  {teams.filter((team) => team.sportName.toLowerCase() === fixtureForm.sportName.toLowerCase())
                    .map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                </CustomSelect>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Away / Opponent Team
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Trinity Central College"
                  value={fixtureForm.awayTeam}
                  onChange={(e) =>
                    setFixtureForm({
                      ...fixtureForm,
                      awayTeam: e.target.value,
                      awayTeamId: "",
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
                <CustomSelect aria-label="Link away team" value={fixtureForm.awayTeamId}
                  onChange={(e) => {
                    const team = teams.find((item) => item.id === e.target.value);
                    setFixtureForm({ ...fixtureForm, awayTeamId: team?.id || "", awayTeam: team?.name || fixtureForm.awayTeam });
                  }}>
                  <option value="">No linked team</option>
                  {teams.filter((team) => team.sportName.toLowerCase() === fixtureForm.sportName.toLowerCase())
                    .map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                </CustomSelect>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Link a team to notify its members. Unlinked opponents will not receive team notifications.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Sport
                </label>
                <CustomSelect
                  required
                  value={fixtureForm.sportName}
                  onChange={(e) =>
                    setFixtureForm({
                      ...fixtureForm,
                      sportName: e.target.value,
                      homeTeamId: "",
                      awayTeamId: "",
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none"
                >
                  <option value="">Select a sport</option>
                  {sports.map((sp) => (
                    <option key={sp.id} value={sp.name}>
                      {sp.name}
                    </option>
                  ))}
                </CustomSelect>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Match Date
                </label>
                <input
                  type="date"
                  required
                  value={fixtureForm.date}
                  onChange={(e) =>
                    setFixtureForm({
                      ...fixtureForm,
                      date: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Start Time
                </label>
                <input
                  type="text"
                  required
                  placeholder="Enter start time"
                  value={fixtureForm.time}
                  onChange={(e) =>
                    setFixtureForm({
                      ...fixtureForm,
                      time: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                Venue &amp; Pitch
              </label>
              <input
                type="text"
                required
                placeholder="Enter venue"
                value={fixtureForm.venue}
                onChange={(e) =>
                  setFixtureForm({
                    ...fixtureForm,
                    venue: e.target.value,
                  })
                }
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsScheduleFixtureModalOpen(false);
                  setEditingFixture(null);
                }}
              >
                Cancel
              </Button>

              <Button
                type="submit"
                className="bg-primary hover:bg-primary-hover text-white font-bold"
              >
                {editingFixture ? "Save Fixture" : "Confirm Match Schedule"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL: RECORD SCORE */}
      {selectedFixtureForScore && (
        <Modal
          isOpen={Boolean(selectedFixtureForScore)}
          onClose={() => setSelectedFixtureForScore(null)}
          title="Record Official Match Result"
          description="Enter match scores and outcome to update league standings."
        >
          <form onSubmit={handleScoreSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Home Score
                </label>
                <input
                  type="text"
                  required
                  value={homeScore}
                  onChange={(e) => setHomeScore(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Away Score
                </label>
                <input
                  type="text"
                  required
                  value={awayScore}
                  onChange={(e) => setAwayScore(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                Match Outcome Summary
              </label>
              <input
                type="text"
                required
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                placeholder="e.g. St. Michael Won by 17 runs"
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSelectedFixtureForScore(null)}
              >
                Cancel
              </Button>

              <Button
                type="submit"
                className="bg-primary hover:bg-primary-hover text-white font-bold"
              >
                Publish Result
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL: EDIT TOURNAMENT */}
      {editingTournament && (
        <Modal
          isOpen={Boolean(editingTournament)}
          onClose={() => setEditingTournament(null)}
          title="Edit Tournament & Championship 🏆"
          description="Update tournament progression, round, status, or crown defending champions."
        >
          <form
            onSubmit={handleUpdateTournamentSubmit}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Tournament Name
                </label>
                <input
                  type="text"
                  required
                  value={editTournamentForm.name}
                  onChange={(e) =>
                    setEditTournamentForm({
                      ...editTournamentForm,
                      name: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Sport
                </label>
                <input
                  type="text"
                  required
                  value={editTournamentForm.sportName}
                  onChange={(e) =>
                    setEditTournamentForm({
                      ...editTournamentForm,
                      sportName: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Tournament Status
                </label>
                <CustomSelect
                  value={editTournamentForm.status}
                  onChange={(e) =>
                    setEditTournamentForm({
                      ...editTournamentForm,
                      status: e.target.value as TournamentStatus,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none"
                >
                  <option value="upcoming">Upcoming</option>
                  <option value="registration_open">Registration Open</option>
                  <option value="ongoing">Ongoing (Active)</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </CustomSelect>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Current Round
                </label>
                <input
                  type="text"
                  placeholder="e.g. Semi Finals / Finals"
                  value={editTournamentForm.currentRound}
                  onChange={(e) =>
                    setEditTournamentForm({
                      ...editTournamentForm,
                      currentRound: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Host Venue
                </label>
                <input
                  type="text"
                  value={editTournamentForm.venue}
                  onChange={(e) =>
                    setEditTournamentForm({
                      ...editTournamentForm,
                      venue: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Tournament Champion
                </label>
                <input
                  type="text"
                  placeholder="e.g. Jaffna Central College"
                  value={editTournamentForm.champion}
                  onChange={(e) =>
                    setEditTournamentForm({
                      ...editTournamentForm,
                      champion: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Runner Up
                </label>
                <input
                  type="text"
                  placeholder="e.g. St. Michael's College"
                  value={editTournamentForm.runnerUp}
                  onChange={(e) =>
                    setEditTournamentForm({
                      ...editTournamentForm,
                      runnerUp: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {(["winPoints", "drawPoints", "lossPoints"] as const).map((field) => (
                <label key={field} className="text-xs font-bold text-slate-700">
                  {field === "winPoints" ? "Win points" : field === "drawPoints" ? "Draw points" : "Loss points"}
                  <input type="number" min={0} max={100} required value={editTournamentForm[field]}
                    onChange={(e) => setEditTournamentForm({ ...editTournamentForm, [field]: e.target.valueAsNumber })}
                    className="mt-1 w-full h-10 px-3 rounded-xl border border-slate-300" />
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingTournament(null)}
              >
                Cancel
              </Button>

              <Button
                type="submit"
                className="bg-primary hover:bg-primary-hover text-white font-bold"
              >
                Save Changes
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL: CREATE TEAM */}
      {isCreateTeamModalOpen && (
        <Modal
          isOpen={isCreateTeamModalOpen}
          onClose={() => setIsCreateTeamModalOpen(false)}
          title="Create New Sports Squad 🛡️"
          description="Register a new school team squad with coach details and roster players."
        >
          <form
            onSubmit={handleCreateTeamSubmit}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Team / Squad Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Apex Academy First XI"
                  value={teamForm.name}
                  onChange={(e) =>
                    setTeamForm({
                      ...teamForm,
                      name: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Sport *
                </label>
                <CustomSelect
                  required
                  value={teamForm.sportName}
                  onChange={(e) =>
                    setTeamForm({
                      ...teamForm,
                      sportName: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none"
                >
                  <option value="Cricket">Cricket</option>
                  <option value="Football">Football</option>
                  <option value="Basketball">Basketball</option>
                  <option value="Athletics">Athletics</option>
                  <option value="Volleyball">Volleyball</option>
                  <option value="Badminton">Badminton</option>
                </CustomSelect>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Head Coach
                </label>
                {currentRole === "admin" ? (
                  <CustomSelect
                    value={teamForm.coachId}
                    onChange={(e) =>
                      setTeamForm({
                        ...teamForm,
                        coachId: e.target.value,
                      })
                    }
                    className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                  >
                    <option value="">No coach assigned</option>
                    {sportsCoaches.map((coach) => (
                      <option key={coach.id} value={coach.id}>
                        {coach.name}
                      </option>
                    ))}
                  </CustomSelect>
                ) : (
                  <input
                    type="text"
                    placeholder="Coach name"
                    value={teamForm.coachName}
                    onChange={(e) =>
                      setTeamForm({
                        ...teamForm,
                        coachName: e.target.value,
                      })
                    }
                    className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Weekly Training Schedule
                </label>
                <input
                  type="text"
                  placeholder="e.g. Mon & Wed 3:30 PM - 5:30 PM"
                  value={teamForm.trainingSchedule}
                  onChange={(e) =>
                    setTeamForm({
                      ...teamForm,
                      trainingSchedule: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                Squad Players (One per line: Name - Position - Grade)
              </label>
              <textarea
                rows={4}
                placeholder={
                  "Sathurjan Kaveen - Captain & All-Rounder - Grade 12\nNimalan Raj - Opening Batsman - Grade 11\nKabilan V. - Fast Bowler - Grade 11"
                }
                value={teamForm.playersText}
                onChange={(e) =>
                  setTeamForm({
                    ...teamForm,
                    playersText: e.target.value,
                  })
                }
                className="w-full p-3 rounded-xl bg-background border border-slate-300 text-slate-900 text-xs font-mono focus:outline-none focus:border-primary"
              />
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsCreateTeamModalOpen(false)}
              >
                Cancel
              </Button>

              <Button
                type="submit"
                className="bg-primary hover:bg-primary-hover text-white font-bold"
              >
                Create Squad 🛡️
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
