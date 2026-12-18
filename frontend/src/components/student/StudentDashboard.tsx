"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { readStudentCache, writeStudentCache } from "@/lib/studentCache";
import {
  BookOpen,
  CheckCircle2,
  Calendar,
  Sparkles,
  FileText,
  Video,
  ExternalLink,
  X,
  Filter,
  ChevronRight,
  RefreshCw,
  Clock,
  Radio,
  ArrowUpRight,
  ShieldCheck,
  Award
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CountdownBadge } from "@/components/shared/CountdownBadge";
import {
  EmeraldKpiCard,
  EmeraldSectionHeader,
  EmeraldEmptyState
} from "@/components/student/StudentUI";
import { EMERALD_STYLES } from "@/components/student/studentTheme";
import type { Assignment } from "@/types/lms";

interface DashboardTeacherUser {
  firstName?: string | null;
  lastName?: string | null;
}

interface DashboardLiveClassItem {
  status?: string;
  title?: string;
  platform?: string | null;
  startTime?: string | null;
  meetingUrl?: string | null;
  course?: { title?: string } | null;
  package?: { title?: string } | null;
  teacher?: { user?: DashboardTeacherUser | null } | null;
}

function renderFormattedNoticeText(text: string): React.ReactNode {
  if (!text) return null;
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function getLivePlatformInfo(session?: DashboardLiveClassItem | null) {
  if (!session) {
    return {
      label: "Live Classroom",
      isKnown: false,
      color: "bg-emerald-50 text-emerald-800 border-emerald-200"
    };
  }

  const raw = String(session.platform || "").toUpperCase();
  const url = String(session.meetingUrl || "").toLowerCase();

  if (raw === "ZOOM" || url.includes("zoom.us")) {
    return {
      label: "Zoom",
      isKnown: true,
      color: "bg-blue-50 text-blue-700 border-blue-200"
    };
  }

  if (raw === "GOOGLE_MEET" || url.includes("meet.google.com")) {
    return {
      label: "Google Meet",
      isKnown: true,
      color: "bg-emerald-50 text-emerald-700 border-emerald-200"
    };
  }

  if (raw === "TEAMS" || raw === "MICROSOFT_TEAMS" || url.includes("teams.microsoft.com")) {
    return {
      label: "Microsoft Teams",
      isKnown: true,
      color: "bg-indigo-50 text-indigo-700 border-indigo-200"
    };
  }

  if (url.includes("youtube.com") || url.includes("youtu.be")) {
    return {
      label: "YouTube Live",
      isKnown: true,
      color: "bg-red-50 text-red-700 border-red-200"
    };
  }

  if (raw === "JITSI" || url.includes("meet.jit.si") || url.includes("jitsi")) {
    return {
      label: "In-App Studio",
      isKnown: true,
      color: "bg-teal-50 text-teal-700 border-teal-200"
    };
  }

  if (session.platform && session.platform !== "CUSTOM") {
    return {
      label: session.platform,
      isKnown: true,
      color: "bg-slate-50 text-slate-700 border-slate-200"
    };
  }

  if (session.meetingUrl) {
    return {
      label: "Live Classroom",
      isKnown: true,
      color: "bg-emerald-50 text-emerald-700 border-emerald-200"
    };
  }

  return {
    label: "Live Classroom",
    isKnown: false,
    color: "bg-emerald-50 text-emerald-700 border-emerald-200"
  };
}

interface DashboardEnrollmentItem {
  course?: {
    title?: string;
    teacher?: { user?: DashboardTeacherUser | null } | null;
  } | null;
}

interface DashboardSubscriptionItem {
  package?: {
    title?: string;
    teacher?: { user?: DashboardTeacherUser | null } | null;
  } | null;
}

interface DashboardPendingAssignmentItem {
  id: string;
  title?: string;
  subjectName?: string;
  dueDate?: string | null;
  course?: { title?: string } | null;
}

interface PendingGuardianRequest {
  id: string;
  parentId: string;
  parentName: string;
  parentEmail: string;
  parentAvatar?: string | null;
  createdAt: string;
}

interface StudentDashboardOverview {
  metrics?: {
    enrolledCoursesCount?: number;
    upcomingLiveClassesCount?: number;
    pendingAssignmentsCount?: number;
    attendanceRate?: number;
    averageScore?: number;
  };
  upcomingLiveClasses?: DashboardLiveClassItem[];
  pendingAssignments?: DashboardPendingAssignmentItem[];
  enrollments?: DashboardEnrollmentItem[];
  activeSubscriptions?: DashboardSubscriptionItem[];
  pendingGuardianRequests?: PendingGuardianRequest[];
}

export function StudentDashboard() {
  const { authUser } = useApp();
  return <StudentDashboardForUser key={authUser?.id ?? ""} userId={authUser?.id} />;
}

function StudentDashboardForUser({ userId }: { userId: string | undefined }) {
  const {
    currentUser,
    authUser,
    courses,
    assignments,
    quizzes,
    announcements,
    setCurrentView,
    setSelectedAssignmentId,
    addToast,
    activeTenant
  } = useApp();

  const tutorName = activeTenant?.adminName || activeTenant?.name || "Lead Tutor";
  const tutorSubject = activeTenant?.tagline || "A/L Combined Mathematics";
  const tutorInitials =
    tutorName
      .split(" ")
      .filter(Boolean)
      .map((n) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "T";

  const queryClient = useQueryClient();
  const [isLiveClassModalOpen, setIsLiveClassModalOpen] = useState(false);
  const [dashboardData, setDashboardData] = useState<StudentDashboardOverview | null>(
    () => readStudentCache<StudentDashboardOverview>(userId, "dashboard")
  );
  const [isLoadingDashboard, setIsLoadingDashboard] = useState<boolean>(() => !dashboardData);
  const [guardianRequests, setGuardianRequests] = useState<PendingGuardianRequest[]>([]);
  const [isRespondingGuardian, setIsRespondingGuardian] = useState<string | null>(null);
  const hasDashboardData = useRef(Boolean(dashboardData));
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  // Fetch real-time student dashboard metrics from backend (backed by shared React Query cache)
  const fetchDashboard = useCallback(async (showToast = false) => {
    try {
      if (!hasDashboardData.current) {
        setIsLoadingDashboard(true);
      }
      const dashKey = userId || "anon";
      if (showToast) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.studentDashboard(dashKey) });
      }
      const data = await queryClient.fetchQuery({
        queryKey: queryKeys.studentDashboard(dashKey),
        queryFn: async ({ signal }) => {
          const res = await api.students.getDashboardOverview(signal);
          return res && res.success && res.data ? res.data : null;
        },
        staleTime: showToast ? 0 : 60 * 1000,
      });
      if (!isMounted.current) return;
      if (data) {
        hasDashboardData.current = true;
        setDashboardData(data);
        if (Array.isArray(data.pendingGuardianRequests)) {
          setGuardianRequests(data.pendingGuardianRequests);
        }
        writeStudentCache(userId, "dashboard", data);
        if (showToast) {
          addToast({
            type: "success",
            title: "Workspace Synchronized",
            message: "Curriculum schedule and academic metrics updated."
          });
        }
      }
    } catch (err) {
      console.warn("Using offline / context student dashboard metrics:", err);
    } finally {
      if (isMounted.current) setIsLoadingDashboard(false);
    }
  }, [addToast, queryClient, userId]);

  const handleGuardianResponse = async (requestId: string, action: "ACCEPT" | "DECLINE") => {
    try {
      setIsRespondingGuardian(requestId);
      const res = await api.students.respondToGuardianRequest(requestId, action);
      if (res && res.success) {
        addToast({
          type: action === "ACCEPT" ? "success" : "info",
          title: action === "ACCEPT" ? "Guardian Connected!" : "Request Declined",
          message: res.message || (action === "ACCEPT" ? "Your guardian is now linked to your account." : "Guardian request declined.")
        });
        const remainingRequests = guardianRequests.filter((r) => r.id !== requestId);
        setGuardianRequests(remainingRequests);

        const dashKey = userId || "anon";
        if (dashboardData) {
          const updatedDashboard: StudentDashboardOverview = {
            ...dashboardData,
            pendingGuardianRequests: remainingRequests,
          };
          setDashboardData(updatedDashboard);
          writeStudentCache(userId, "dashboard", updatedDashboard);
          queryClient.setQueryData(queryKeys.studentDashboard(dashKey), updatedDashboard);
        }
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.studentDashboard(dashKey) }),
          queryClient.invalidateQueries({ queryKey: ["studentGuardianRequests", dashKey] }),
        ]);
      } else {
        addToast({
          type: "error",
          title: "Action Failed",
          message: res?.message || "Could not process guardian request."
        });
      }
    } catch (err: unknown) {
      addToast({
        type: "error",
        title: "Error",
        message: err instanceof Error ? err.message : "Failed to respond to guardian request."
      });
    } finally {
      setIsRespondingGuardian(null);
    }
  };

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchDashboard(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchDashboard]);

  const [nowMs] = useState(() => Date.now());

  // Filter out quizzes from pending homework assignments, purge any already-submitted assignments, and auto-hide past-due items
  const filteredPendingAssignments = useMemo(() => {
    const isPastDue = (dueDate?: string | null) => (dueDate ? new Date(dueDate).getTime() <= nowMs : false);

    // 1. If dashboardData is available from backend, trust it but cross-check with submission status & dueDate
    if (dashboardData && Array.isArray(dashboardData.pendingAssignments)) {
      return dashboardData.pendingAssignments
        .filter((a) => (a as { topicName?: string }).topicName !== "ONLINE_QUIZ")
        .filter((a) => !isPastDue(a.dueDate))
        .filter((a) => {
          const matching = (assignments || []).find((ca) => ca.id === a.id);
          const sub = matching?.mySubmission;
          if (sub) {
            const status = String(sub.status || "").toLowerCase();
            if (status === "submitted" || status === "marked" || status === "result_released") {
              return false;
            }
          }
          return true;
        });
    }

    // 2. Fallback to AppContext assignments only if dashboardData is not yet loaded
    return (assignments || [])
      .filter((a) => a.topicName !== "ONLINE_QUIZ")
      .filter((a) => !isPastDue(a.dueDate))
      .filter((a) => {
        const sub = a.mySubmission;
        if (!sub) return true;
        const status = String(sub.status || "").toLowerCase();
        return status !== "submitted" && status !== "marked" && status !== "result_released";
      });
  }, [dashboardData, assignments, nowMs]);

  // Compute live or fallback metrics - only use student enrollments, never entire school catalog
  const isDashboardLoading = isLoadingDashboard && !dashboardData;
  const enrolledCoursesCount =
    dashboardData?.metrics?.enrolledCoursesCount ??
    dashboardData?.enrollments?.length ??
    0;
  const upcomingLiveCount =
    dashboardData?.metrics?.upcomingLiveClassesCount ??
    (dashboardData?.upcomingLiveClasses?.length ?? 0);
  const pendingAssignmentsCount = filteredPendingAssignments.length;

  // Active live class / Next upcoming class
  const activeLiveNow = dashboardData?.upcomingLiveClasses?.find((c) => c.status === "LIVE");
  const nextUpcomingLive =
    dashboardData?.upcomingLiveClasses?.find((c) => c.status === "SCHEDULED") ||
    dashboardData?.upcomingLiveClasses?.[0];

  // Learning Feed State
  const [activeFeedFilter, setActiveFeedFilter] = useState<string>("all");
  const [selectedNotice, setSelectedNotice] = useState<{
    id?: string;
    title?: string;
    message?: string;
    authorName?: string;
    authorRole?: string;
    priority?: string;
    targetAudience?: string;
    publishedAt?: string;
  } | null>(null);

  // Split quizzes into uncompleted vs completed for this student (auto-hide expired quizzes)
  const uncompletedQuizzes = useMemo(() => {
    return (quizzes || []).filter((q) => {
      if (q.dueDate && new Date(q.dueDate).getTime() <= nowMs) return false;
      return !q.userAttempt || q.userAttempt.status === "available";
    });
  }, [quizzes, nowMs]);

  const completedQuizzes = useMemo(() => {
    return (quizzes || []).filter(
      (q) => q.userAttempt?.status === "submitted" || q.userAttempt?.status === "result_released"
    );
  }, [quizzes]);

  const feedPosts = useMemo(() => {
    const studentProfileMeta = authUser?.studentProfile as
      | { gradeLevel?: string }
      | null
      | undefined;
    const studentGradeStr = String(
      studentProfileMeta?.gradeLevel || currentUser?.grade || ""
    );
    const studentGradeNum = studentGradeStr.match(/\d+/)?.[0];

    const enrolledTeacherNames: string[] = [];
    const enrolledBatchTitles: string[] = [];

    dashboardData?.enrollments?.forEach((e) => {
      if (e.course?.teacher?.user) {
        const u = e.course.teacher.user;
        if (u.firstName) enrolledTeacherNames.push(u.firstName.toLowerCase());
        if (u.lastName) enrolledTeacherNames.push(u.lastName.toLowerCase());
        enrolledTeacherNames.push(`${u.firstName || ""} ${u.lastName || ""}`.trim().toLowerCase());
      }
      if (e.course?.title) enrolledBatchTitles.push(e.course.title.toLowerCase());
    });

    dashboardData?.activeSubscriptions?.forEach((sub) => {
      if (sub.package?.teacher?.user) {
        const u = sub.package.teacher.user;
        if (u.firstName) enrolledTeacherNames.push(u.firstName.toLowerCase());
        if (u.lastName) enrolledTeacherNames.push(u.lastName.toLowerCase());
        enrolledTeacherNames.push(`${u.firstName || ""} ${u.lastName || ""}`.trim().toLowerCase());
      }
      if (sub.package?.title) enrolledBatchTitles.push(sub.package.title.toLowerCase());
      (sub.package as { courses?: Array<{ course?: { title?: string } | null }> } | null)?.courses?.forEach(
        (pc) => {
          if (pc.course?.title) enrolledBatchTitles.push(pc.course.title.toLowerCase());
        }
      );
    });

    const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const isBroadcastToAllTeacherStudents = (audienceLower: string): boolean => {
      const trimmed = audienceLower.trim();
      return (
        !trimmed ||
        trimmed === "all" ||
        trimmed === "students" ||
        trimmed === "all enrolled students" ||
        trimmed === "all students" ||
        trimmed === "students & subscribers" ||
        trimmed === "platform-wide (everyone)" ||
        trimmed === "everyone" ||
        trimmed === "all batches"
      );
    };
    const matchesBatchTitle = (audienceLower: string, batchTitle: string): boolean => {
      const a = audienceLower.trim();
      const b = batchTitle.trim();
      if (!a || !b) return false;
      if (a === b) return true;
      const shorter = a.length <= b.length ? a : b;
      const longer = a.length <= b.length ? b : a;
      const boundaryRegex = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(shorter)}(?:$|[^a-z0-9])`, "i");
      return boundaryRegex.test(longer);
    };

    return announcements.filter((a) => {
      if (a.targetAudience === "Tutors & Coaches") return false;

      const audienceLower = (a.targetAudience || "").toLowerCase();
      const contentLower = `${a.title} ${a.message}`.toLowerCase();

      // 1. Grade-level filtering
      const gradeMatch =
        audienceLower.match(/grade\s*(\d+)/i) || contentLower.match(/grade\s*(\d+)/i);
      if (gradeMatch && studentGradeNum) {
        if (gradeMatch[1] !== studentGradeNum) return false;
      }

      // 2. Teacher notices filtering
      const authorRole = (a.authorRole || "").toUpperCase();
      const isFromTeacher =
        authorRole === "TEACHER" ||
        authorRole === "TUTOR" ||
        authorRole.includes("TUTOR") ||
        authorRole.includes("TEACHER");

      if (isFromTeacher) {
        const author = (a.authorName || "").toLowerCase().trim();
        const isStudentOfTeacher = enrolledTeacherNames.some(
          (name) => name && (author.includes(name) || name.includes(author))
        );
        const isEnrolledInBatch = enrolledBatchTitles.some((title) =>
          matchesBatchTitle(audienceLower, title)
        );

        if (isBroadcastToAllTeacherStudents(audienceLower)) {
          // Backend PG17 FORCE RLS already restricts tutor announcements to actively subscribed/enrolled tutors
          if (enrolledTeacherNames.length > 0 && author && !isStudentOfTeacher) return false;
        } else {
          if (enrolledBatchTitles.length > 0 && !isEnrolledInBatch) return false;
        }
      }

      if (activeFeedFilter === "tutor") {
        return isFromTeacher;
      }

      return true;
    });
  }, [announcements, authUser, currentUser, dashboardData, activeFeedFilter]);

  // Dynamic Time-of-day Greeting
  const currentHour = new Date().getHours();
  const greeting =
    currentHour < 12
      ? "Good Morning"
      : currentHour < 17
        ? "Good Afternoon"
        : "Good Evening";

  const studentFullName =
    currentUser?.name ||
    (authUser?.firstName
      ? (() => {
          const f = (authUser.firstName || "").trim();
          const l = (authUser.lastName || "").trim();
          return f && l && f.toLowerCase() === l.toLowerCase() ? f : `${f} ${l}`.trim();
        })()
      : "") ||
    "Student";
  const studentFirstName =
    studentFullName === "Student" ? "Student" : studentFullName.split(" ")[0] || "Student";

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-10">
      {/* =================================================================== */}
      {/* 1. WELCOME COCKPIT SECTION (Premium Emerald Treatment)              */}
      {/* =================================================================== */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-primary via-primary to-primary-hover p-4 sm:p-5 lg:p-6 text-white shadow-sm border border-emerald-900/20">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Greeting + Title + Subtitle */}
          <div>
            <span className="text-xs text-emerald-100 font-semibold inline-flex items-center mb-1">
              {greeting}, {studentFullName}
            </span>
            <h1 className="text-xl sm:text-2xl lg:text-[26px] font-black text-white tracking-tight leading-tight">
              Track Your Curriculum &amp; Excel in Your Studies
            </h1>
            <p className="text-xs sm:text-sm text-emerald-100/90 max-w-xl mt-1 leading-relaxed">
              Stay on track with today&apos;s live lectures, test your skills in the quiz arena, and complete assignments on time.
            </p>
          </div>

          {/* Single-Line Quick Actions + Refresh Button */}
          <div className="flex flex-wrap items-center gap-2 shrink-0 w-full md:w-auto">
            <Button
              onClick={() => setCurrentView("courses")}
              className="bg-white text-primary hover:bg-emerald-50 font-extrabold text-xs shadow-xs cursor-pointer h-9 px-3.5 rounded-xl transition-all active:scale-[0.98] flex-1 sm:flex-none justify-center"
            >
              <BookOpen className="h-3.5 w-3.5 mr-1.5 shrink-0" /> Continue Learning
            </Button>
            <Button
              onClick={() => setCurrentView("live_schedule")}
              className="bg-white/15 hover:bg-white/25 text-white border border-white/25 font-bold text-xs cursor-pointer backdrop-blur-xs h-9 px-3.5 rounded-xl transition-all flex-1 sm:flex-none justify-center"
            >
              <Video className="h-3.5 w-3.5 mr-1.5 shrink-0" /> Live Schedule
            </Button>
            <Button
              onClick={() => setCurrentView("quizzes")}
              className="bg-white/15 hover:bg-white/25 text-white border border-white/25 font-bold text-xs cursor-pointer backdrop-blur-xs h-9 px-3.5 rounded-xl transition-all flex-1 sm:flex-none justify-center"
            >
              <Sparkles className="h-3.5 w-3.5 mr-1.5 shrink-0" /> Quiz Arena
            </Button>
            <Button
              onClick={() => fetchDashboard(true)}
              disabled={isLoadingDashboard}
              className="bg-white/15 hover:bg-white/25 text-white border border-white/25 font-bold text-xs cursor-pointer backdrop-blur-xs h-9 w-9 p-0 rounded-xl transition-all shrink-0 flex items-center justify-center"
              title="Refresh Dashboard"
              aria-label="Refresh Dashboard"
            >
              <RefreshCw className={`h-4 w-4 ${isLoadingDashboard ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </div>

      {/* Guardian Link Requests In-App Approval Banner */}
      {guardianRequests.length > 0 && (
        <div className="space-y-3">
          {guardianRequests.map((req) => (
            <div
              key={req.id}
              className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-amber-500/15 via-emerald-500/10 to-primary/10 border-2 border-amber-400/80 p-5 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
            >
              <div className="flex items-start sm:items-center gap-3.5">
                <div className="h-12 w-12 rounded-2xl bg-primary text-white flex items-center justify-center font-black text-xl shrink-0 shadow-xs">
                  👨‍👩‍👧
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500 text-slate-950 shadow-2xs">
                      Guardian Link Request
                    </span>
                    <span className="text-xs text-amber-900 font-bold">Needs Your Approval</span>
                  </div>
                  <h2 className="text-base font-black text-foreground mt-1">
                    {req.parentName || "Parent / Guardian"}
                    {req.parentEmail ? (
                      <span className="text-xs font-semibold text-slate-600 ml-1">({req.parentEmail})</span>
                    ) : null}
                  </h2>
                  <p className="text-xs text-slate-600 font-medium">
                    Has requested to connect as your Parent / Guardian on Newtoz LMS to view your enrolled batches, live class attendance, and fee receipts.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 w-full md:w-auto shrink-0 pt-2 md:pt-0">
                <Button
                  onClick={() => handleGuardianResponse(req.id, "ACCEPT")}
                  disabled={isRespondingGuardian === req.id}
                  className="flex-1 md:flex-none bg-primary hover:bg-primary-hover text-white font-black text-xs h-10 px-4 rounded-xl cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                  <span>{isRespondingGuardian === req.id ? "Connecting..." : "Accept & Link"}</span>
                </Button>
                <Button
                  onClick={() => handleGuardianResponse(req.id, "DECLINE")}
                  disabled={isRespondingGuardian === req.id}
                  variant="outline"
                  className="flex-1 md:flex-none border-slate-300 text-slate-700 hover:bg-slate-100 font-bold text-xs h-10 px-4 rounded-xl cursor-pointer"
                >
                  <span>Decline</span>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* =================================================================== */}
      {/* 2. LEARNING OVERVIEW: 3 EXECUTIVE KPI METRIC TILES                  */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Metric 1: Enrolled Subjects */}
        <EmeraldKpiCard
          title="Enrolled Subjects"
          value={enrolledCoursesCount}
          icon={<BookOpen className="h-5 w-5" />}
          actionText="View My Courses"
          onClick={() => setCurrentView("courses")}
          isLoading={isDashboardLoading}
        />

        {/* Metric 2: Live Masterclasses */}
        <EmeraldKpiCard
          title="Live Masterclasses"
          value={upcomingLiveCount}
          icon={<Video className="h-5 w-5" />}
          actionText="Open Live Studio"
          onClick={() => setCurrentView("live_schedule")}
          isLoading={isDashboardLoading}
        />

        {/* Metric 3: Pending Homework */}
        <EmeraldKpiCard
          title="Pending Homework"
          value={pendingAssignmentsCount}
          icon={<FileText className="h-5 w-5" />}
          actionText="View Due Dates"
          onClick={() => setCurrentView("assignments")}
          isLoading={isDashboardLoading}
        />
      </div>

      {/* =================================================================== */}
      {/* 3. MAIN WORKSPACE: 2-COLUMN BALANCED DESKTOP LAYOUT                 */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (Primary Workspace - col-span-2) */}
        <div className="lg:col-span-2 space-y-6">
          {/* --------------------------------------------------------------- */}
          {/* 4. LIVE SESSION BROADCAST CARD                                   */}
          {/* --------------------------------------------------------------- */}
          {activeLiveNow ? (
            <div className="relative overflow-hidden rounded-2xl border border-rose-300 bg-white p-5 shadow-xs transition-all hover:border-rose-400">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-600"></span>
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-black uppercase tracking-wider">
                      LIVE NOW
                    </span>
                    <span className="text-xs text-rose-900/70 font-semibold">
                      Interactive Class in Progress
                    </span>
                  </div>

                  <div>
                    <h2 className="text-base sm:text-lg font-black text-foreground tracking-tight">
                      {activeLiveNow.title || activeLiveNow.course?.title || "Live Lecture Masterclass"}
                    </h2>
                    <p className="text-xs text-muted font-medium">
                      Tutor:{" "}
                      <span className="font-bold text-foreground">
                        {activeLiveNow.teacher?.user
                          ? `${activeLiveNow.teacher.user.firstName} ${activeLiveNow.teacher.user.lastName}`
                          : tutorName}
                      </span>{" "}
                      &bull; Live Broadcast
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (activeLiveNow.meetingUrl) window.open(activeLiveNow.meetingUrl, "_blank");
                    else setIsLiveClassModalOpen(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-xs transition-all hover:scale-[1.02] shrink-0 w-full sm:w-auto cursor-pointer active:scale-[0.98]"
                >
                  <Radio className="h-3.5 w-3.5 animate-pulse" />
                  <span>Join Class</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : nextUpcomingLive ? (
            <div className="relative overflow-hidden rounded-2xl border border-border bg-white p-5 shadow-2xs transition-all hover:border-primary/40">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-primary-soft text-primary border border-primary-soft-border text-[10px] font-black uppercase tracking-wider whitespace-nowrap shrink-0">
                      NEXT UP
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold whitespace-nowrap shrink-0">
                      {getLivePlatformInfo(nextUpcomingLive).label}
                    </span>
                    <span className="text-xs text-muted font-semibold flex items-center gap-1">
                      <Clock className="h-3 w-3 text-primary" />
                      {nextUpcomingLive.startTime
                        ? new Date(nextUpcomingLive.startTime).toLocaleString([], {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit"
                        })
                        : "Scheduled Session"}
                    </span>
                  </div>

                  <div>
                    <h2 className="text-base sm:text-lg font-black text-foreground tracking-tight">
                      {nextUpcomingLive.title || nextUpcomingLive.course?.title || "Curriculum Masterclass"}
                    </h2>
                    <p className="text-xs text-muted font-medium">
                      Tutor:{" "}
                      <span className="font-bold text-foreground">
                        {nextUpcomingLive.teacher?.user
                          ? `${nextUpcomingLive.teacher.user.firstName} ${nextUpcomingLive.teacher.user.lastName}`
                          : tutorName}
                      </span>{" "}
                      &bull; Studio Session
                    </p>
                  </div>
                </div>

                <Button
                  onClick={() => setCurrentView("live_schedule")}
                  className="bg-primary hover:bg-primary-hover text-white font-bold text-xs h-9 px-4 rounded-xl shrink-0 w-full sm:w-auto cursor-pointer justify-center"
                >
                  <span>View Schedule</span>
                  <ChevronRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </div>
            </div>
          ) : (
            <div className="relative overflow-hidden rounded-2xl border border-border bg-white p-4 sm:p-5 shadow-2xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted font-medium">
                      No live lectures currently broadcasting
                    </span>
                  </div>
                  <h2 className="text-base font-extrabold text-foreground">
                    Interactive Live Lectures &amp; Masterclasses
                  </h2>
                  <p className="text-xs text-muted">
                    Check your timetable for scheduled revision batches and live masterclasses.
                  </p>
                </div>
                <Button
                  onClick={() => setCurrentView("live_schedule")}
                  variant="emeraldOutline"
                  className="h-9 px-4 rounded-xl text-xs font-bold shrink-0 w-full sm:w-auto cursor-pointer justify-center"
                >
                  <Video className="h-3.5 w-3.5 mr-1.5 text-primary" />
                  <span>Live Timetable</span>
                </Button>
              </div>
            </div>
          )}

          {/* --------------------------------------------------------------- */}
          {/* 5. LEARNING FEED & TUTOR ANNOUNCEMENTS SECTION                   */}
          {/* --------------------------------------------------------------- */}
          <div className="rounded-2xl bg-white border border-border p-5 sm:p-6 space-y-4 shadow-2xs">
            {/* Header with Modern Filter Pills */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1 border-b border-border">
              <EmeraldSectionHeader
                title="Learning Feed"
                subtitle="Curriculum announcements and updates from your teachers"
              />

              {/* Modern Filter Pills */}
              <div className="flex items-center gap-1.5 bg-background p-1 rounded-xl border border-border shrink-0 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setActiveFeedFilter("all")}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex-1 sm:flex-none text-center ${activeFeedFilter === "all"
                    ? "bg-primary text-white shadow-2xs"
                    : "text-muted hover:text-foreground"
                    }`}
                >
                  All Updates
                </button>
                <button
                  type="button"
                  onClick={() => setActiveFeedFilter("tutor")}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex-1 sm:flex-none text-center ${activeFeedFilter === "tutor"
                    ? "bg-primary text-white shadow-2xs"
                    : "text-muted hover:text-foreground"
                    }`}
                >
                  Tutor Notices
                </button>
              </div>
            </div>

            {/* Announcements List (Compact Date + Heading + Author Rows) */}
            <div className="space-y-2.5">
              {feedPosts.length > 0 ? (
                <>
                  {feedPosts.slice(0, 5).map((post) => {
                    const postAuthor = post.authorName || tutorName;
                    const isImportant =
                      post.priority === "high" || post.priority === "urgent";
                    const formattedDate = post.publishedAt
                      ? new Date(post.publishedAt).toLocaleDateString("en-GB", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })
                      : "Recent";

                    return (
                      <button
                        key={post.id}
                        type="button"
                        onClick={() => setSelectedNotice(post)}
                        className="w-full text-left flex items-stretch gap-2.5 group cursor-pointer"
                      >
                        {/* Left Date Box */}
                        <div
                          className={`w-20 sm:w-24 shrink-0 rounded-xl px-2 py-2 flex flex-col items-center justify-center text-center font-extrabold text-[11px] sm:text-xs leading-tight shadow-2xs transition-colors ${isImportant
                            ? "bg-amber-500 group-hover:bg-amber-600 text-white"
                            : "bg-primary group-hover:bg-primary text-white"
                            }`}
                        >
                          <span>{formattedDate}</span>
                        </div>

                        {/* Right Heading + Author Card */}
                        <div className="flex-1 min-w-0 rounded-xl border border-border group-hover:border-primary/50 bg-background group-hover:bg-white overflow-hidden shadow-2xs transition-all">
                          <div className="bg-slate-700 group-hover:bg-foreground text-white px-3 py-1.5 flex items-center justify-between gap-2 transition-colors">
                            <h4 className="font-bold text-xs sm:text-[13px] truncate">
                              {post.title}
                            </h4>
                            {isImportant && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-400 text-foreground text-[9px] font-black uppercase tracking-wider shrink-0">
                                Important
                              </span>
                            )}
                          </div>
                          <div className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-muted font-medium">
                            <span className="truncate">
                              {postAuthor}
                              {post.authorRole ? ` • ${post.authorRole}` : ""}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-primary shrink-0">
                              View
                              <ChevronRight className="h-3 w-3" />
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setCurrentView("announcements")}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#CBD5E1] bg-white hover:bg-background text-xs font-extrabold text-primary transition-colors cursor-pointer"
                    >
                      <span>Show all notices ({feedPosts.length})</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </>
              ) : (
                <EmeraldEmptyState
                  icon={<Sparkles className="h-5 w-5" />}
                  title="No Active Announcements"
                  description="Updates and study circulars from your registered courses will appear here."
                />
              )}
            </div>
          </div>
        </div>

        {/* =================================================================== */}
        {/* Right Column (Secondary Content Rail - col-span-1)                  */}
        {/* =================================================================== */}
        <div className="space-y-6">
          {/* --------------------------------------------------------------- */}
          {/* 6. PENDING ASSIGNMENTS / HOMEWORK SECTION                         */}
          {/* --------------------------------------------------------------- */}
          <Card className="border-border bg-white rounded-2xl shadow-2xs">
            <CardHeader className="p-4 sm:p-5 pb-2 flex flex-row items-center justify-between border-b border-border">
              <CardTitle className="text-sm font-extrabold text-foreground flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                Pending Assignments
              </CardTitle>
              <Badge variant={filteredPendingAssignments.length > 0 ? "warning" : "emeraldOutline"} className="text-[10px] font-black">
                {filteredPendingAssignments.length > 0 ? `${filteredPendingAssignments.length} Due` : "0 Due"}
              </Badge>
            </CardHeader>

            <CardContent className="p-4 sm:p-5 pt-3 space-y-2.5">
              {filteredPendingAssignments.length > 0 ? (
                filteredPendingAssignments
                  .slice(0, 5)
                  .map((asg: DashboardPendingAssignmentItem | Assignment) => {
                    const dueDateStr = asg.dueDate
                      ? String(asg.dueDate).split("T")[0].split(" ")[0]
                      : "Soon";

                    return (
                      <div
                        key={asg.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setSelectedAssignmentId(asg.id);
                          setCurrentView("assignments");
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedAssignmentId(asg.id);
                            setCurrentView("assignments");
                          }
                        }}
                        className="p-3 rounded-xl bg-background border border-border hover:border-primary/50 hover:bg-emerald-50/20 cursor-pointer transition-all duration-200 group"
                      >
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-bold text-primary group-hover:text-primary-hover truncate max-w-[150px]">
                            {("course" in asg ? asg.course?.title : undefined) ||
                              asg.subjectName ||
                              "Assignment"}
                          </span>
                          <CountdownBadge dueDate={asg.dueDate} />
                        </div>
                        <p className="text-xs font-semibold text-foreground line-clamp-1 group-hover:underline">
                          {asg.title}
                        </p>
                      </div>
                    );
                  })
              ) : (
                <div className="p-5 text-center rounded-xl bg-background border border-dashed border-border">
                  <CheckCircle2 className="h-6 w-6 text-emerald-600 mx-auto mb-1.5" />
                  <p className="text-xs font-bold text-foreground">All Homework Submitted!</p>
                  <p className="text-[11px] text-muted mt-0.5">
                    No pending assignments at this time.
                  </p>
                </div>
              )}

              <Button
                size="sm"
                variant="emeraldOutline"
                onClick={() => setCurrentView("assignments")}
                className="w-full mt-1 h-8 text-xs font-bold cursor-pointer"
              >
                <span>Open Submission Desk</span>
                <ChevronRight className="h-3 w-3 ml-1" />
              </Button>
            </CardContent>
          </Card>

          {/* --------------------------------------------------------------- */}
          {/* NEXT LIVE MASTERCLASS CARD                                       */}
          {/* --------------------------------------------------------------- */}
          <Card className="border-border bg-white rounded-2xl shadow-2xs">
            <CardHeader className="p-4 sm:p-5 pb-2 flex flex-row items-center justify-between border-b border-border">
              <CardTitle className="text-sm font-extrabold text-foreground flex items-center gap-2">
                <Video className="h-4 w-4 text-primary" />
                Next Live Masterclass
              </CardTitle>
              <Badge
                variant={nextUpcomingLive ? "emeraldSoft" : "outline"}
                className={`text-[10px] font-bold ${nextUpcomingLive
                  ? getLivePlatformInfo(nextUpcomingLive).color
                  : "text-slate-500 border-slate-200"
                  }`}
              >
                {nextUpcomingLive ? getLivePlatformInfo(nextUpcomingLive).label : "Virtual Classroom"}
              </Badge>
            </CardHeader>

            <CardContent className="p-4 sm:p-5 pt-3">
              {nextUpcomingLive ? (
                <div className="p-3.5 rounded-xl bg-background border border-border space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-primary truncate max-w-[150px]">
                      {nextUpcomingLive.course?.title ||
                        nextUpcomingLive.package?.title ||
                        "Masterclass"}
                    </span>
                    <span className="text-primary font-mono font-bold text-[11px] shrink-0">
                      {nextUpcomingLive.startTime
                        ? new Date(nextUpcomingLive.startTime).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit"
                        })
                        : "Scheduled"}
                    </span>
                  </div>

                  <p className="text-xs font-bold text-foreground">
                    {nextUpcomingLive.title || "Curriculum Lecture"}
                  </p>

                  <p className="text-[11px] text-muted">
                    Tutor:{" "}
                    {nextUpcomingLive.teacher?.user
                      ? `${nextUpcomingLive.teacher.user.firstName} ${nextUpcomingLive.teacher.user.lastName}`
                      : tutorName}
                  </p>

                  <Button
                    size="sm"
                    onClick={() => {
                      if (nextUpcomingLive.meetingUrl) window.open(nextUpcomingLive.meetingUrl, "_blank");
                      else setIsLiveClassModalOpen(true);
                    }}
                    className="w-full mt-2 h-8 text-xs bg-primary hover:bg-primary-hover text-white font-bold cursor-pointer rounded-xl"
                  >
                    {nextUpcomingLive.meetingUrl ? `Join on ${getLivePlatformInfo(nextUpcomingLive).label}` : "Join Live Stream"}
                  </Button>
                </div>
              ) : (
                <div className="p-4 text-center rounded-xl bg-background border border-dashed border-border space-y-2">
                  <p className="text-xs font-bold text-foreground">No Upcoming Live Sessions</p>
                  <p className="text-[11px] text-muted">
                    Scheduled video sessions will appear here.
                  </p>
                  <Button
                    size="sm"
                    variant="emeraldOutline"
                    onClick={() => setCurrentView("live_schedule")}
                    className="w-full mt-1 h-8 text-xs font-bold cursor-pointer"
                  >
                    View Timetable
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* --------------------------------------------------------------- */}
          {/* MODEL EXAM / QUIZ ARENA COUNTDOWN CARD                          */}
          {/* --------------------------------------------------------------- */}
          <Card className="border-border bg-white rounded-2xl shadow-2xs">
            <CardHeader className="p-4 sm:p-5 pb-2 flex flex-row items-center justify-between border-b border-border">
              <CardTitle className="text-sm font-extrabold text-foreground flex items-center gap-2">
                Evaluation &amp; Quiz Arena
              </CardTitle>
              <Badge variant="emeraldOutline" className="text-[10px] font-bold">
                {uncompletedQuizzes.length > 0 ? `${uncompletedQuizzes.length} Available` : "Completed ✓"}
              </Badge>
            </CardHeader>

            <CardContent className="p-4 sm:p-5 pt-3">
              {uncompletedQuizzes.length > 0 ? (
                <div className="p-3.5 rounded-xl bg-background border border-border space-y-1.5">
                  <span className="text-[10px] font-bold text-primary uppercase tracking-wider">
                    Chapter Knowledge Check
                  </span>
                  <p className="text-xs font-bold text-foreground">{uncompletedQuizzes[0].title}</p>
                  <p className="text-[11px] text-muted leading-relaxed">
                    {uncompletedQuizzes[0].subjectName ? `${uncompletedQuizzes[0].subjectName} • ` : ""}
                    Timed diagnostic test with immediate analytics.
                  </p>
                  <Button
                    size="sm"
                    onClick={() => setCurrentView("quizzes")}
                    className="w-full mt-2 h-8 text-xs bg-primary hover:bg-primary-hover text-white font-bold cursor-pointer rounded-xl"
                  >
                    Go to Quiz Arena
                  </Button>
                </div>
              ) : completedQuizzes.length > 0 ? (
                <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2 text-center">
                  <div className="inline-flex items-center justify-center h-8 w-8 rounded-full bg-emerald-100 text-primary mx-auto">
                    <CheckCircle2 className="h-4 w-4" />
                  </div>
                  <p className="text-xs font-bold text-foreground">All Quizzes Completed!</p>
                  <p className="text-[11px] text-muted leading-relaxed">
                    You have successfully completed your chapter quizzes. Review your performance and scores anytime.
                  </p>
                  <Button
                    size="sm"
                    variant="emeraldOutline"
                    onClick={() => setCurrentView("results")}
                    className="w-full mt-1 h-8 text-xs font-bold cursor-pointer"
                  >
                    View Quiz Results
                  </Button>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-background border border-dashed border-border space-y-1.5 text-center">
                  <Award className="h-5 w-5 text-primary mx-auto mb-1" />
                  <p className="text-xs font-bold text-foreground">Quiz &amp; Mock Exams</p>
                  <p className="text-[11px] text-muted leading-relaxed">
                    Take chapter quizzes to evaluate your progress.
                  </p>
                  <Button
                    size="sm"
                    variant="emeraldOutline"
                    onClick={() => setCurrentView("quizzes")}
                    className="w-full mt-2 h-8 text-xs font-bold cursor-pointer"
                  >
                    Explore Quiz Arena
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 7. INTERACTIVE LIVE CLASSROOM MODAL                                */}
      {/* =================================================================== */}
      {isLiveClassModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
          <div className="bg-foreground text-white rounded-3xl max-w-3xl w-full border border-slate-800 shadow-2xl overflow-hidden my-auto max-h-[calc(100dvh-2rem)] flex flex-col">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/90 shrink-0">
              <div className="flex items-center gap-2.5">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500"></span>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 text-[10px] font-black uppercase">
                  LIVE BROADCAST
                </span>
                <span className="text-xs font-bold text-slate-300 truncate max-w-[200px] sm:max-w-md">
                  {tutorSubject} &mdash; Live Masterclass ({tutorName})
                </span>
              </div>
              <button
                type="button"
                aria-label="Close live broadcast modal"
                onClick={() => setIsLiveClassModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
              {/* Live Stream Viewport & Broadcast Launcher */}
              <div className="relative aspect-video rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 flex flex-col justify-between p-4 shadow-inner">
                <div className="flex items-center justify-between">
                  <span className="px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-md text-[11px] font-bold text-slate-200">
                    🔴 Live Broadcast Active
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-md text-[11px] font-medium text-emerald-400">
                    {getLivePlatformInfo(activeLiveNow || nextUpcomingLive).label} Studio
                  </span>
                </div>

                <div className="text-center space-y-2 py-6 sm:py-10">
                  <div className="h-14 w-14 sm:h-16 sm:w-16 rounded-full bg-primary text-white font-black text-xl sm:text-2xl flex items-center justify-center mx-auto shadow-lg ring-4 ring-primary/30">
                    {tutorInitials}
                  </div>
                  <div>
                    <p className="font-extrabold text-sm sm:text-base text-white">{tutorName}</p>
                    <p className="text-xs text-emerald-300">Presenting: {tutorSubject} Masterclass</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">Interactive Classroom Session</span>
                  {activeLiveNow?.meetingUrl || activeTenant?.googleMeetLink ? (
                    <a
                      href={activeLiveNow?.meetingUrl || activeTenant?.googleMeetLink || "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all shadow-md cursor-pointer"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open in {getLivePlatformInfo(activeLiveNow || nextUpcomingLive).label}
                    </a>
                  ) : (
                    <span className="text-[11px] text-slate-400 italic">
                      Live session link will be shared by tutor
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-800 bg-slate-900/60 flex items-center justify-between text-xs text-slate-400 shrink-0">
              <span>Interactive Q&amp;A open for enrolled students</span>
              <button
                type="button"
                onClick={() => setIsLiveClassModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold cursor-pointer transition-colors"
              >
                Close Window
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Notice Reader Modal */}
      {selectedNotice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => setSelectedNotice(null)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-white border border-border shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-border bg-background flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold text-sm text-foreground">
                    {selectedNotice.authorName || tutorName}
                  </span>
                  {(selectedNotice.priority === "high" || selectedNotice.priority === "urgent") && (
                    <Badge variant="destructive" className="text-[10px] font-black uppercase tracking-wider">
                      Important
                    </Badge>
                  )}
                  {selectedNotice.targetAudience && (
                    <span className="px-2 py-0.5 rounded-full bg-primary-soft text-primary border border-primary-soft-border text-[10px] font-bold">
                      {selectedNotice.targetAudience}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#64748B] font-medium mt-0.5">
                  {selectedNotice.authorRole || "Tutor"} &bull;{" "}
                  {selectedNotice.publishedAt
                    ? (() => {
                        const d = new Date(selectedNotice.publishedAt);
                        return Number.isNaN(d.getTime())
                          ? selectedNotice.publishedAt
                          : d.toLocaleString("en-GB", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                              hour12: true,
                            });
                      })()
                    : "Recently"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNotice(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer shrink-0"
                aria-label="Close notice"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-3">
              <h3 className="text-base sm:text-lg font-black text-foreground">
                {selectedNotice.title}
              </h3>
              <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                {renderFormattedNoticeText(String(selectedNotice.message || ""))}
              </div>
            </div>

            <div className="px-5 py-3 border-t border-border bg-background flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedNotice(null)}
                className="px-4 py-2 rounded-xl bg-primary hover:bg-primary text-white text-xs font-extrabold transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
