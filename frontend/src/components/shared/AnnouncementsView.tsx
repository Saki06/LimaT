"use client";

import React, { useState, useMemo, useEffect } from "react";
import { useApp } from "@/context/AppContext";
import { useStudentMyCoursesQuery } from "@/hooks/useStudentQueries";
import { api } from "@/lib/api";
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  Trash2,
  MoreVertical,
  Eye,
  Search,
  Users,
  GraduationCap,
  AlertTriangle,
  AlertCircle,
  Megaphone,
  FileText,
  Send,
  Lock,
  Clock,
  Globe,
  RotateCw,
  X
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Announcement } from "@/types/lms";
import { CustomSelect } from "@/components/ui/custom-select";

interface EnrolledCourseItem {
  title?: string;
  packageName?: string;
  teacher?: {
    user?: {
      firstName?: string;
      lastName?: string;
    };
  };
}

// Helper function to detect audience scope
export function getAudienceCategory(targetAudience: string): "all" | "teachers" | "students" {
  const lower = (targetAudience || "").toLowerCase();
  if (lower.includes("tutor") || lower.includes("teacher") || lower.includes("coach") || lower.includes("faculty") || lower.includes("staff")) {
    return "teachers";
  }
  if (
    lower.includes("student") ||
    lower.includes("subscriber") ||
    lower.includes("candidate") ||
    lower.includes("grade") ||
    lower.includes("player") ||
    lower.includes("squad") ||
    lower.includes("batch") ||
    lower.includes("class") ||
    lower.includes("masterclass")
  ) {
    return "students";
  }
  return "all";
}

// Category detector helper
export function getAnnouncementCategory(a: Announcement): "exam" | "holiday" | "academic" | "sports" | "general" {
  const text = `${a.title} ${a.message}`.toLowerCase();
  if (text.includes("exam") || text.includes("timetable") || text.includes("hall ticket") || text.includes("admission card") || text.includes("test")) {
    return "exam";
  }
  if (text.includes("holiday") || text.includes("closed") || text.includes("closure") || text.includes("festival") || text.includes("vacation")) {
    return "holiday";
  }
  if (text.includes("sport") || text.includes("tournament") || text.includes("athletic") || text.includes("match") || text.includes("squad") || text.includes("team")) {
    return "sports";
  }
  if (text.includes("math") || text.includes("science") || text.includes("physics") || text.includes("class") || text.includes("masterclass") || text.includes("syllabus") || text.includes("revision") || text.includes("library") || text.includes("paper")) {
    return "academic";
  }
  return "general";
}

const formatAnnouncementDate = (raw?: string | null): string => {
  if (!raw) return "Just now";
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.toLowerCase() === "just now") return "Just now";
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return parsed.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
};

export function AnnouncementsView() {
  const { announcements, currentRole, currentUser, createAnnouncement, updateAnnouncement, deleteAnnouncement, fetchAnnouncements, readAnnouncementIds, markAnnouncementsRead } = useApp();
  const isAdmin = currentRole === "admin" || currentRole === "super_admin";
  const isTeacher = currentRole === "teacher";
  const canManage = isAdmin || isTeacher;
  const isStudent = currentRole === "student";

  // Automatically mark visible announcements as read when user opens the All Circulars Feed page
  useEffect(() => {
    const unreadIds = announcements
      .filter((a) => !a.isRead && !readAnnouncementIds.includes(a.id))
      .map((a) => a.id);
    if (unreadIds.length > 0) {
      markAnnouncementsRead(unreadIds);
    }
  }, [announcements, readAnnouncementIds, markAnnouncementsRead]);

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [filterPriority, setFilterPriority] = useState<string>("all");
  const [filterAudience, setFilterAudience] = useState<string>("all");
  const [selectedCategory, setSelectedCategory] = useState<"all" | "exam" | "holiday" | "academic" | "sports">("all");
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Expandable cards
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // 3-dot menu dropdown state
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);

  // Editor Modal State (Create / Edit)
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState<Announcement | null>(null);
  const [draft, setDraft] = useState({
    title: "",
    message: "",
    targetAudience: "Platform-Wide (Everyone)",
    priority: "normal" as Announcement["priority"]
  });

  // Preview Modal State
  const [previewCircular, setPreviewCircular] = useState<Announcement | null>(null);

  // Delete Confirmation Modal State
  const [announcementToDelete, setAnnouncementToDelete] = useState<Announcement | null>(null);

  // Available audience choices for publishing
  const audienceOptions = [
    { value: "Platform-Wide (Everyone)", label: "Platform-Wide (Everyone)", desc: "Visible to all students, tutors, coaches & admins" },
    { value: "Tutors & Coaches", label: "Tutors & Coaches", desc: "Confidential notices, payout updates & tutor guidelines" },
    { value: "Students & Subscribers", label: "Students & Subscribers", desc: "Course materials, subscription alerts & student notices" },
    { value: "Sports Squad & Coaches", label: "Sports Squad & Coaches", desc: "Tournament fixtures, match schedules & athletic updates" },
    { value: "Parents & Guardians", label: "Parents & Guardians", desc: "Subscription invoices & progress reports" }
  ];

  // Open Create Modal
  const openCreate = () => {
    setEditingAnnouncement(null);
    setDraft({
      title: "",
      message: "",
      targetAudience: "Platform-Wide (Everyone)",
      priority: "normal"
    });
    setIsEditorOpen(true);
  };

  // Open Edit Modal
  const openEdit = (announcement: Announcement) => {
    setEditingAnnouncement(announcement);
    setDraft({
      title: announcement.title,
      message: announcement.message,
      targetAudience: announcement.targetAudience,
      priority: announcement.priority
    });
    setIsEditorOpen(true);
  };

  // Submit Save Announcement
  const saveAnnouncement = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (editingAnnouncement) {
      updateAnnouncement(editingAnnouncement.id, draft);
    } else {
      createAnnouncement(draft);
    }
    setIsEditorOpen(false);
  };

  // Toggle card expansion
  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  // Student enrolled courses (shared React Query cache — zero duplicate /students/my-courses calls)
  const myCoursesQuery = useStudentMyCoursesQuery(currentUser?.id, isStudent);
  const enrolledCourses: EnrolledCourseItem[] = useMemo(
    () => (Array.isArray(myCoursesQuery.data) ? myCoursesQuery.data : []),
    [myCoursesQuery.data]
  );

  // Student eligibility filter
  const studentEligibleAnnouncements = useMemo(() => {
    if (!isStudent) return announcements;
    const userWithProfile = currentUser as (NonNullable<typeof currentUser> & {
      studentProfile?: { gradeLevel?: string | number | null } | null;
    }) | null;
    const studentGradeStr = String(
      userWithProfile?.studentProfile?.gradeLevel ||
      userWithProfile?.grade ||
      ""
    );
    const studentGradeNum = studentGradeStr.match(/\d+/)?.[0];

    return announcements.filter((ann) => {
      const audienceCategory = getAudienceCategory(ann.targetAudience);
      if (audienceCategory === "teachers") return false;

      const audienceLower = (ann.targetAudience || "").toLowerCase();
      const contentLower = `${ann.title} ${ann.message}`.toLowerCase();

      // 1. Grade-level filtering: If target audience or title explicitly names a grade
      const gradeMatchInAudience = audienceLower.match(/grade\s*(\d+)/i) || contentLower.match(/grade\s*(\d+)/i);
      if (gradeMatchInAudience && studentGradeNum) {
        const targetGradeNum = gradeMatchInAudience[1];
        if (targetGradeNum !== studentGradeNum) {
          return false;
        }
      }

      // 2. Teacher notices filtering:
      const authorRole = (ann.authorRole || "").toUpperCase();
      const isFromTeacher =
        authorRole === "TEACHER" ||
        authorRole === "TUTOR" ||
        authorRole.includes("TUTOR") ||
        authorRole.includes("TEACHER");

      if (isFromTeacher) {
        const author = (ann.authorName || "").toLowerCase().trim();
        const isStudentOfTeacher = enrolledCourses.some((c) => {
          const tFirst = c.teacher?.user?.firstName?.toLowerCase() || "";
          const tLast = c.teacher?.user?.lastName?.toLowerCase() || "";
          const tFull = `${tFirst} ${tLast}`.trim();
          return (tFirst && author.includes(tFirst)) || (tFull && author.includes(tFull));
        });

        const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const matchesBatchTitle = (audienceStr: string, batchTitle: string): boolean => {
          const a = audienceStr.trim();
          const b = batchTitle.trim();
          if (!a || !b) return false;
          if (a === b) return true;
          const shorter = a.length <= b.length ? a : b;
          const longer = a.length <= b.length ? b : a;
          const boundaryRegex = new RegExp("(?:^|[^a-z0-9])" + escapeRegex(shorter) + "(?:$|[^a-z0-9])", "i");
          return boundaryRegex.test(longer);
        };
        const trimmedAudience = audienceLower.trim();
        const isBroadcastToAll =
          !trimmedAudience ||
          trimmedAudience === "all" ||
          trimmedAudience === "students" ||
          trimmedAudience === "all enrolled students" ||
          trimmedAudience === "all students" ||
          trimmedAudience === "students & subscribers" ||
          trimmedAudience === "platform-wide (everyone)" ||
          trimmedAudience === "everyone" ||
          trimmedAudience === "all batches";

        const isEnrolledInBatch = enrolledCourses.some((c) => {
          const cTitle = (c.title || "").toLowerCase();
          const pkgName = (c.packageName || "").toLowerCase();
          return (
            matchesBatchTitle(audienceLower, cTitle) ||
            matchesBatchTitle(audienceLower, pkgName)
          );
        });

        // Broadcast notices from RLS-authorized tutors (active enrollment/subscription already enforced by backend RLS)
        // go to all subscribed students; batch-targeted notices go only to students enrolled in that specific batch.
        if (isBroadcastToAll) {
          if (enrolledCourses.length > 0 && !isStudentOfTeacher && author) {
            // Only drop if enrolledCourses explicitly includes teacher names and none match
            const hasTeacherMetadata = enrolledCourses.some(
              (c) => Boolean(c.teacher?.user?.firstName || c.teacher?.user?.lastName)
            );
            if (hasTeacherMetadata) return false;
          }
        } else {
          if (!isEnrolledInBatch) return false;
        }
      }

      return true;
    });
  }, [announcements, isStudent, currentUser, enrolledCourses]);

  // Audience counts for admin metrics
  const totalCount = studentEligibleAnnouncements.length;
  const urgentHighCount = studentEligibleAnnouncements.filter(
    (a) => a.priority === "urgent" || a.priority === "high"
  ).length;
  const wholeSchoolCount = studentEligibleAnnouncements.filter((a) => getAudienceCategory(a.targetAudience) === "all").length;
  const teachersCount = studentEligibleAnnouncements.filter((a) => getAudienceCategory(a.targetAudience) === "teachers").length;
  const studentsCount = studentEligibleAnnouncements.filter((a) => getAudienceCategory(a.targetAudience) === "students").length;

  // Filtered announcements based on role permissions and filters
  const visibleAnnouncements = useMemo(() => {
    return studentEligibleAnnouncements.filter((ann) => {
      const audienceCategory = getAudienceCategory(ann.targetAudience);

      // Category filter
      if (selectedCategory !== "all" && getAnnouncementCategory(ann) !== selectedCategory) {
        return false;
      }

      // Priority filter
      if (filterPriority !== "all" && ann.priority !== filterPriority) {
        return false;
      }

      // Audience filter
      if (filterAudience !== "all") {
        if (filterAudience === "common" && audienceCategory !== "all") return false;
        if (filterAudience === "teachers" && audienceCategory !== "teachers") return false;
        if (filterAudience === "students" && audienceCategory !== "students") return false;
      }

      // Search keyword filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchTitle = ann.title.toLowerCase().includes(query);
        const matchMsg = (ann.message || "").toLowerCase().includes(query);
        const matchAuthor = ann.authorName.toLowerCase().includes(query);
        const matchAudience = ann.targetAudience.toLowerCase().includes(query);
        if (!matchTitle && !matchMsg && !matchAuthor && !matchAudience) {
          return false;
        }
      }

      return true;
    });
  }, [studentEligibleAnnouncements, selectedCategory, filterPriority, filterAudience, searchQuery]);

  // Category Badge Helper
  const renderCategoryBadge = (category: string) => {
    switch (category) {
      case "exam":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-300">
            📝 Examination
          </span>
        );
      case "holiday":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-purple-50 text-purple-700 border border-purple-200">
            🏖️ Holiday Notice
          </span>
        );
      case "sports":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-300">
            🏆 Sports Meet
          </span>
        );
      case "academic":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-teal-50 text-teal-800 border border-teal-200">
            📚 Academic
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200">
            📢 General
          </span>
        );
    }
  };

  // Priority Badge Helper
  const renderPriorityBadge = (priority: Announcement["priority"]) => {
    switch (priority) {
      case "urgent":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-100 text-rose-700 border border-rose-200">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-600 animate-pulse" />
            Urgent Notice
          </span>
        );
      case "high":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            High Priority
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-50 text-primary border border-emerald-200">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            Official Notice
          </span>
        );
    }
  };

  // Audience Badge Helper
  const renderAudienceBadge = (targetAudience: string) => {
    const cat = getAudienceCategory(targetAudience);
    if (cat === "teachers") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-lg text-[11px] sm:text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap max-w-full">
          <Lock className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
          <span className="truncate">Tutors & Coaches</span>
        </span>
      );
    }
    if (cat === "students") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-lg text-[11px] sm:text-xs font-bold bg-sky-50 text-sky-700 border border-sky-200 whitespace-nowrap max-w-full">
          <GraduationCap className="h-3.5 w-3.5 text-sky-600 shrink-0" />
          <span className="truncate">{targetAudience}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-lg text-[11px] sm:text-xs font-bold bg-primary-soft text-primary border border-primary-soft-border whitespace-nowrap max-w-full">
        <Globe className="h-3.5 w-3.5 text-primary shrink-0" />
        <span className="truncate">Platform-Wide</span>
      </span>
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* ============================================================ */}
      {/* 1. TOP HEADER & BROADCAST OVERVIEW STATS (MANAGEMENT VIEW)    */}
      {/* ============================================================ */}
      {canManage ? (
        <div className="space-y-5">
          {/* Header */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-4 pb-3.5 sm:pb-4 border-b border-border">
            <div>
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl sm:rounded-2xl bg-primary text-white flex items-center justify-center shadow-md shrink-0 mt-0.5">
                  <Megaphone className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-xl sm:text-2xl font-black text-foreground leading-tight">
                    {isTeacher ? "Class Notices & Announcements" : "Platform Announcements"}
                  </h1>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    {isTeacher
                      ? "Publish and review class circulars, exam updates, and notices for your students."
                      : "Broadcast platform-wide updates, tutor guidelines, student notices, and system alerts."}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <Button
                onClick={openCreate}
                className="w-full sm:w-auto justify-center bg-primary hover:bg-primary-hover text-white font-bold text-xs h-8 sm:h-9 px-3 sm:px-4 rounded-lg sm:rounded-xl shadow-sm gap-1.5 cursor-pointer transition-all active:scale-95"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>{isTeacher ? "Post Class Notice" : "Publish Announcement"}</span>
              </Button>
            </div>
          </div>

          {/* Broadcast Overview KPI Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
            {/* Card 1: Total Announcements */}
            <Card className="border-border bg-white shadow-2xs hover:shadow-xs transition-shadow h-full">
              <CardContent className="p-3 sm:p-4 flex items-center gap-2.5 sm:gap-3.5 h-full">
                <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl sm:rounded-2xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                  <FileText className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xl sm:text-2xl font-black text-foreground leading-none">{totalCount}</p>
                  <p className="text-[11px] sm:text-xs font-bold text-slate-500 mt-1 truncate">Total Notices</p>
                  <p className="hidden sm:block text-[10px] text-slate-400 mt-0.5">Active platform broadcasts</p>
                </div>
              </CardContent>
            </Card>

            {/* Card 2: High / Urgent Alerts */}
            <Card className="border-border bg-white shadow-2xs hover:shadow-xs transition-shadow h-full">
              <CardContent className="p-3 sm:p-4 flex items-center gap-2.5 sm:gap-3.5 h-full">
                <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl sm:rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                  <AlertCircle className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xl sm:text-2xl font-black text-rose-600 leading-none">{urgentHighCount}</p>
                  <p className="text-[11px] sm:text-xs font-bold text-slate-500 mt-1 truncate">Urgent Alerts</p>
                  <p className="hidden sm:block text-[10px] text-slate-400 mt-0.5">Priority broadcasts highlighted in feeds</p>
                </div>
              </CardContent>
            </Card>

            {/* Card 3: Audience Reach Breakdown */}
            <Card className="col-span-2 sm:col-span-1 border-border bg-white shadow-2xs hover:shadow-xs transition-shadow h-full">
              <CardContent className="p-3 sm:p-4 flex items-center gap-2.5 sm:gap-3.5 h-full">
                <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl sm:rounded-2xl bg-accent-soft text-accent-hover flex items-center justify-center shrink-0">
                  <Users className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] sm:text-xs font-bold text-slate-600">Audience Reach</p>
                  <div className="flex items-center gap-1.5 sm:gap-2 mt-1.5 flex-wrap">
                    <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold px-1.5 sm:px-2 py-0.5 rounded-md bg-primary-soft text-primary whitespace-nowrap">
                      <Globe className="h-3 w-3 shrink-0" /> {wholeSchoolCount} All Users
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold px-1.5 sm:px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 whitespace-nowrap">
                      <Lock className="h-3 w-3 shrink-0" /> {teachersCount} Tutors
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold px-1.5 sm:px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 whitespace-nowrap">
                      <GraduationCap className="h-3 w-3 shrink-0" /> {studentsCount} Students
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        /* Standard Header for Students & Teachers */
        <div className="flex items-start sm:items-center justify-between gap-2.5 pb-3 sm:pb-4 border-b border-border">
          <h1 className="text-lg sm:text-2xl font-black text-foreground flex items-start sm:items-center gap-2 leading-snug min-w-0">
            <Bell className="h-5 w-5 sm:h-6 sm:w-6 text-primary shrink-0 mt-0.5 sm:mt-0" />
            <span>Official Notice Board &amp; Circulars</span>
          </h1>

          <button
            type="button"
            aria-label="Refresh notice board"
            title="Refresh Board"
            onClick={async () => {
              setIsRefreshing(true);
              try {
                if (fetchAnnouncements) {
                  await fetchAnnouncements();
                }
              } finally {
                setTimeout(() => setIsRefreshing(false), 400);
              }
            }}
            className="h-8 w-8 sm:h-9 sm:w-auto sm:px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs shrink-0 transition-colors"
          >
            <RotateCw className={`h-3.5 w-3.5 shrink-0 ${isRefreshing ? "animate-spin text-primary" : "text-slate-500"}`} />
            <span className="hidden sm:inline whitespace-nowrap">Refresh Board</span>
          </button>
        </div>
      )}

      {/* ============================================================ */}
      {/* 2. SEARCH & CLEAN FILTER TOOLBAR */}
      {/* ============================================================ */}
      <div className="bg-white p-3 sm:p-4 rounded-2xl border border-border shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Keyword Search */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search announcements by title, keyword, or author..."
              className="w-full h-10 pl-10 pr-9 rounded-xl bg-background border border-border text-xs text-slate-900 focus:outline-none focus:border-primary transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear announcement search"
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Clean Dropdown Filters */}
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:gap-2.5 sm:flex-wrap w-full md:w-auto">
            {/* Category Select */}
            <CustomSelect
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as "all" | "exam" | "holiday" | "academic" | "sports")}
              containerClassName="w-full sm:w-auto shrink-0"
              className="h-10 w-full sm:w-auto min-w-0 px-3 rounded-xl border border-border bg-background text-xs font-bold text-slate-700 focus:outline-none focus:border-primary cursor-pointer"
            >
              <option value="all">All Categories</option>
              <option value="exam">Exams & Timetables</option>
              <option value="holiday">Holidays & Closures</option>
              <option value="academic">Academic Masterclasses</option>
              <option value="sports">Sports & Athletics</option>
            </CustomSelect>

            {/* Priority Select */}
            <CustomSelect
              value={filterPriority}
              onChange={(e) => setFilterPriority(e.target.value as "all" | "normal" | "high" | "urgent")}
              containerClassName="w-full sm:w-auto shrink-0"
              className="h-10 w-full sm:w-auto min-w-0 px-3 rounded-xl border border-border bg-background text-xs font-bold text-slate-700 focus:outline-none focus:border-primary cursor-pointer"
            >
              <option value="all">All Priorities</option>
              <option value="urgent">Urgent Priority</option>
              <option value="high">High Priority</option>
              <option value="normal">Normal Priority</option>
            </CustomSelect>

            {/* Audience filter: only show for admin or teacher if needed */}
            {(!isStudent || isAdmin) && (
              <CustomSelect
                value={filterAudience}
                onChange={(e) => setFilterAudience(e.target.value as "all" | "common" | "teachers" | "students")}
                containerClassName="col-span-2 sm:col-span-1 w-full sm:w-auto shrink-0"
                className="h-10 w-full sm:w-auto min-w-0 px-3 rounded-xl border border-border bg-background text-xs font-bold text-slate-700 focus:outline-none focus:border-primary cursor-pointer"
              >
                <option value="all">All Audiences</option>
                <option value="common">Platform-Wide</option>
                <option value="teachers">Tutors & Coaches</option>
                <option value="students">Students & Subscribers</option>
              </CustomSelect>
            )}

            {/* Clear Filters Reset */}
            {(searchQuery || selectedCategory !== "all" || filterPriority !== "all" || filterAudience !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSelectedCategory("all");
                  setFilterPriority("all");
                  setFilterAudience("all");
                }}
                className="col-span-2 sm:col-span-1 justify-self-start text-xs font-bold text-rose-600 hover:text-rose-700 hover:underline px-2 py-1 cursor-pointer whitespace-nowrap"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* 3. ANNOUNCEMENTS LIST / CARDS FEED */}
      {/* ============================================================ */}
      <div className="space-y-4">
        {visibleAnnouncements.length === 0 ? (
          <div className="p-12 text-center rounded-2xl bg-white border border-border shadow-2xs space-y-3">
            <div className="h-12 w-12 rounded-full bg-primary-soft text-primary flex items-center justify-center mx-auto">
              <Megaphone className="h-6 w-6" />
            </div>
            <h2 className="text-base font-bold text-foreground">No Announcements Found</h2>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              No announcements match your current search query or filter criteria. Try adjusting the audience or priority filter.
            </p>
            {isAdmin && (
              <Button onClick={openCreate} className="mt-2 bg-primary hover:bg-primary-hover text-white text-xs font-bold">
                <Plus className="h-3.5 w-3.5 mr-1" /> Create Announcement
              </Button>
            )}
          </div>
        ) : (
          visibleAnnouncements.map((ann) => {
            const safeMsg = ann.message || "";
            const isLong = safeMsg.length > 220 || safeMsg.includes("\n\n");
            const isExpanded = expandedIds[ann.id] ?? false;

            return (
              <Card
                key={ann.id}
                className="border-border bg-white shadow-xs hover:border-primary-soft-border transition-all overflow-hidden"
              >
                {/* Card Header */}
                <CardHeader className="p-4 sm:p-5 pb-3 border-b border-border space-y-2 sm:space-y-3">
                  <div className="flex items-center justify-between gap-2 sm:gap-3">
                    {/* Audience Badge (plus Category & Priority inline on sm+) */}
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                      {renderAudienceBadge(ann.targetAudience)}
                      <div className="hidden sm:contents">
                        {renderCategoryBadge(getAnnouncementCategory(ann))}
                        {renderPriorityBadge(ann.priority)}
                      </div>
                    </div>

                    {/* Right side: Timestamp & 3-Dot Action Menu */}
                    <div className="flex items-center gap-1 sm:gap-3 shrink-0">
                      <span className="text-[11px] sm:text-xs font-mono font-semibold text-slate-400 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                        <Clock className="h-3 w-3 shrink-0" />
                        {formatAnnouncementDate(ann.publishedAt)}
                      </span>

                      {/* 3-Dot Menu */}
                      <div className="relative inline-block text-left">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenActionMenuId(openActionMenuId === ann.id ? null : ann.id);
                          }}
                          className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                          title="Actions"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>

                        {/* Floating Action Dropdown */}
                        {openActionMenuId === ann.id && (
                          <>
                            <div
                              className="fixed inset-0 z-20"
                              onClick={() => setOpenActionMenuId(null)}
                            />
                            <div className="absolute right-0 top-9 z-30 w-48 rounded-xl bg-white border border-border shadow-lg py-1.5 animate-in fade-in zoom-in-95 duration-150 text-left">
                              {/* Option 1: Preview Announcement */}
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  setPreviewCircular(ann);
                                }}
                                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-bold text-slate-700 hover:text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                              >
                                <Eye className="h-3.5 w-3.5 text-primary" />
                                <span>Preview Bulletin</span>
                              </button>

                              {/* Management options: Edit & Delete */}
                              {canManage && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenActionMenuId(null);
                                      openEdit(ann);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-bold text-slate-700 hover:text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                                  >
                                    <Pencil className="h-3.5 w-3.5 text-primary" />
                                    <span>Edit Announcement</span>
                                  </button>

                                  <div className="h-px bg-slate-100 my-1" />

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenActionMenuId(null);
                                      setAnnouncementToDelete(ann);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                                    <span>Delete Announcement</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Mobile Row 2: Category & Priority side-by-side */}
                  <div className="flex sm:hidden flex-wrap items-center gap-1.5">
                    {renderCategoryBadge(getAnnouncementCategory(ann))}
                    {renderPriorityBadge(ann.priority)}
                  </div>

                  {/* Title */}
                  <CardTitle
                    className="text-lg font-black text-foreground cursor-pointer hover:text-primary transition-colors"
                    onClick={() => setPreviewCircular(ann)}
                  >
                    {ann.title}
                  </CardTitle>
                </CardHeader>

                {/* Card Body */}
                <CardContent className="p-4 sm:p-5 space-y-3.5 sm:space-y-4">
                  <div className="text-sm text-slate-700 leading-relaxed">
                    <div className={`whitespace-pre-line space-y-2 ${!isExpanded && isLong ? "line-clamp-3" : ""}`}>
                      {ann.message}
                    </div>

                    {isLong && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(ann.id)}
                        className="mt-2.5 inline-flex items-center gap-1 text-xs font-bold text-primary hover:text-primary-hover hover:underline cursor-pointer"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" /> Show Less
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" /> Read Full Announcement / Detailed Notice
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Card Footer */}
                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-border text-xs text-slate-500">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="h-7 w-7 rounded-full overflow-hidden bg-primary-soft text-primary font-bold text-xs flex items-center justify-center border border-primary-soft-border shrink-0">
                        {ann.authorAvatar ? (
                          <img src={ann.authorAvatar} alt={ann.authorName || "Author"} className="h-full w-full object-cover" />
                        ) : (
                          (ann.authorName || "E").charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="truncate">
                        <span className="font-bold text-slate-800">{ann.authorName || "Studio Educator"}</span>
                        <span className="text-[11px] text-slate-400 ml-1 font-medium">({ann.authorRole || "Educator"})</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewCircular(ann)}
                        className="text-[11px] sm:text-xs font-bold text-primary hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0" /> Official Bulletin
                      </button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>

      {/* ============================================================ */}
      {/* 4. ANNOUNCEMENT PUBLISHING MODAL (CREATE / EDIT) */}
      {/* ============================================================ */}
      <Modal
        isOpen={isEditorOpen}
        onClose={() => setIsEditorOpen(false)}
        title={editingAnnouncement ? "Edit Platform Announcement" : "Publish New Platform Announcement"}
        description="Broadcast an official platform notice, tutor update, or student bulletin."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={saveAnnouncement} className="space-y-4 pt-2">
          {/* Announcement Title */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              Announcement Title <span className="text-rose-500">*</span>
            </label>
            <input
              required
              type="text"
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder="e.g. Platform Upgrade: Interactive Whiteboard & Payout Cycle"
              className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
            />
          </div>

          {/* Target Audience & Priority Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Target Audience */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Target Audience <span className="text-rose-500">*</span>
              </label>
              <CustomSelect
                value={draft.targetAudience}
                onChange={(e) => setDraft({ ...draft, targetAudience: e.target.value })}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              >
                {audienceOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </CustomSelect>
              <p className="text-[11px] text-slate-500 mt-1">
                {audienceOptions.find((o) => o.value === draft.targetAudience)?.desc || "Designated announcement recipients"}
              </p>
            </div>

            {/* Priority Selector */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Priority Level <span className="text-rose-500">*</span>
              </label>
              <CustomSelect
                value={draft.priority}
                onChange={(e) => setDraft({ ...draft, priority: e.target.value as Announcement["priority"] })}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              >
                <option value="normal">Normal (Routine Notice)</option>
                <option value="high">High (Featured Announcement)</option>
                <option value="urgent">Urgent (Immediate Attention)</option>
              </CustomSelect>
              <div className="mt-1.5 flex items-center gap-1 text-[11px]">
                {draft.priority === "urgent" && (
                  <span className="text-rose-600 font-bold flex items-center gap-1">
                    <AlertCircle className="h-3 w-3" /> Broadcasts with prominent red urgency banner
                  </span>
                )}
                {draft.priority === "high" && (
                  <span className="text-amber-600 font-bold flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" /> Highlights on student & tutor dashboard feeds
                  </span>
                )}
                {draft.priority === "normal" && (
                  <span className="text-slate-500">Standard notice in announcement feed</span>
                )}
              </div>
            </div>
          </div>

          {/* Announcement Message */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              Official Message / Notice Content <span className="text-rose-500">*</span>
            </label>
            <textarea
              required
              rows={6}
              value={draft.message}
              onChange={(e) => setDraft({ ...draft, message: e.target.value })}
              placeholder="Draft your announcement body text with bullet points, session timings, and guidelines..."
              className="w-full p-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary leading-relaxed resize-y"
            />
          </div>

          {/* Action buttons */}
          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setIsEditorOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" className="bg-primary hover:bg-primary-hover text-white font-bold gap-2">
              <Send className="h-4 w-4" />
              {editingAnnouncement ? "Save Changes" : "Broadcast Announcement"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ============================================================ */}
      {/* 5. OFFICIAL ANNOUNCEMENT BULLETIN PREVIEW MODAL */}
      {/* ============================================================ */}
      <Modal
        isOpen={Boolean(previewCircular)}
        onClose={() => setPreviewCircular(null)}
        title="Official Announcement"
        description="Formatted official bulletin view of this platform broadcast."
        maxWidth="max-w-2xl"
      >
        {previewCircular && (
          <div className="space-y-5 pt-1">
            {/* Printable Formal Institutional Letterhead Card */}
            <div className="p-3.5 sm:p-6 rounded-2xl bg-white border-2 border-primary-soft-border shadow-xs space-y-3 sm:space-y-4 font-sans text-slate-900">
              {/* Letterhead Header */}
              <div className="text-center pb-2.5 sm:pb-4 border-b-2 border-primary relative">
                <div className="flex items-center justify-center gap-1.5 sm:gap-2 mb-1">
                  <div className="h-6 w-6 sm:h-8 sm:w-8 rounded-md sm:rounded-lg bg-primary text-white flex items-center justify-center font-black text-[11px] sm:text-sm shrink-0">
                    EP
                  </div>
                  <h2 className="text-xs sm:text-base font-black tracking-wider uppercase text-foreground leading-tight">
                    EduPlatform Network
                  </h2>
                </div>
                <p className="text-[8.5px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider sm:tracking-widest leading-snug">
                  Central Administration &amp; Academic Operations Desk
                </p>
                <div className="flex items-center justify-center text-[9px] sm:text-[10px] text-slate-400 mt-0.5 sm:mt-1">
                  <span className="whitespace-nowrap">
                    Dispatched: {formatAnnouncementDate(previewCircular.publishedAt)}
                  </span>
                </div>
              </div>

              {/* Notice Metadata Band */}
              <div className="flex items-start justify-between gap-3 text-xs py-2.5 px-3 rounded-xl bg-background border border-slate-200">
                <div className="min-w-0">
                  <span className="font-bold text-slate-500 text-[10px] uppercase block whitespace-nowrap">Addressed To:</span>
                  <span className="font-bold text-primary leading-snug block mt-0.5">{previewCircular.targetAudience}</span>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-bold text-slate-500 text-[10px] uppercase block whitespace-nowrap">Priority Rating:</span>
                  <span className="capitalize font-black text-slate-800 leading-snug block mt-0.5 whitespace-nowrap">{previewCircular.priority} Priority</span>
                </div>
              </div>

              {/* Notice Subject */}
              <div>
                <h3 className="text-sm sm:text-base font-black text-foreground leading-snug">
                  SUBJECT: {previewCircular.title.toUpperCase()}
                </h3>
              </div>

              {/* Notice Message */}
              <div className="text-sm text-slate-800 whitespace-pre-line leading-relaxed font-normal py-1">
                {previewCircular.message}
              </div>

              {/* Official Sign-off Stamp */}
              <div className="pt-3 sm:pt-4 border-t border-slate-200 flex items-start justify-between gap-2 sm:gap-3">
                <div className="min-w-0">
                  <div className="text-[10px] sm:text-xs font-mono font-bold text-primary leading-tight">Digitally Verified Notice</div>
                  <p className="text-[9px] sm:text-[10px] text-slate-500 leading-tight mt-0.5">EduPlatform Central Administration System</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-black text-[10px] sm:text-xs text-slate-900 leading-tight">{previewCircular.authorName}</p>
                  <p className="text-[9px] sm:text-[11px] text-slate-500 leading-tight mt-0.5">{previewCircular.authorRole}</p>
                </div>
              </div>
            </div>

            {/* Modal Footer Controls */}
            <div className="flex justify-end items-center gap-2 pt-2">
              {canManage && (
                <Button
                  type="button"
                  variant="outline"
                  className="text-xs font-bold"
                  onClick={() => {
                    const cur = previewCircular;
                    setPreviewCircular(null);
                    openEdit(cur);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5 mr-1" /> Edit Announcement
                </Button>
              )}
              <button
                type="button"
                className="h-8 px-3.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-[11px] sm:text-xs font-bold transition-colors cursor-pointer"
                onClick={() => setPreviewCircular(null)}
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ============================================================ */}
      {/* 6. DELETE CONFIRMATION DIALOG */}
      {/* ============================================================ */}
      <Modal
        isOpen={Boolean(announcementToDelete)}
        onClose={() => setAnnouncementToDelete(null)}
        title="Delete Platform Announcement"
        description="Are you sure you want to retract and delete this announcement from the platform?"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 pt-2">
          {announcementToDelete && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
              <p className="font-bold">{announcementToDelete.title}</p>
              <p className="text-[11px] text-rose-700 mt-1">
                Audience: {announcementToDelete.targetAudience} &bull; Priority: {announcementToDelete.priority}
              </p>
            </div>
          )}

          <p className="text-xs text-slate-500">
            This will immediately remove the notice from tutor and student boards across the platform.
          </p>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setAnnouncementToDelete(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (announcementToDelete) deleteAnnouncement(announcementToDelete.id);
                setAnnouncementToDelete(null);
              }}
              className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              Delete Announcement
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
