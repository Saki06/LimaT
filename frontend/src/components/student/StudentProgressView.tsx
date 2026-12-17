"use client";

import React, { useState, useMemo, useEffect, useCallback } from "react";
import { useApp } from "@/context/AppContext";
import { useStudentDashboardQuery, useStudentMyCoursesQuery } from "@/hooks/useStudentQueries";
import type { Course } from "@/types/lms";
import {
  Award,
  Target,
  BookOpen,
  Sparkles,
  ArrowUpRight,
  Activity,
  Check,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertCircle,
  FileText,
  Calendar,
  Clock,
  ExternalLink,
  GraduationCap
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CountdownBadge } from "@/components/shared/CountdownBadge";

interface ProgressLiveClassItem {
  id: string;
  title?: string;
  startTime?: string;
  course?: { title?: string };
}

interface ProgressEnrollmentItem {
  courseId?: string;
  course?: { id?: string };
}

interface ProgressSubscriptionItem {
  package?: {
    courses?: Array<{ courseId?: string; course?: { id?: string } }>;
  };
}

interface ProgressSyllabusLesson {
  id: string;
  title?: string;
  completedByStudentIds?: string[];
}

interface ProgressSyllabusTopic {
  id?: string;
  title?: string;
  lessons?: ProgressSyllabusLesson[];
}

interface ProgressSyllabusUnit {
  id?: string;
  title?: string;
  topics?: ProgressSyllabusTopic[];
}

interface RawEnrolledCourse {
  id: string;
  title: string;
  code?: string;
  teacherId?: string;
  teacherName?: string;
  teacher?: {
    userId?: string;
    name?: string | null;
    user?: { id?: string; firstName?: string; lastName?: string };
  };
  syllabus?: string | { units?: ProgressSyllabusUnit[] } | null;
  modules?: Array<{
    id: string;
    title: string;
    description?: string | null;
    lessons?: Array<{ id: string; title?: string }>;
  }> | null;
}

interface StudentDashboardOverview {
  student?: {
    id?: string;
    studentIdNo?: string;
    gradeLevel?: string;
    section?: string;
  };
  metrics?: {
    enrolledCoursesCount?: number;
    upcomingLiveClassesCount?: number;
    pendingAssignmentsCount?: number;
    attendanceRate?: number;
    averageScore?: number;
  };
  upcomingLiveClasses?: ProgressLiveClassItem[];
  pendingAssignments?: Array<Record<string, unknown>>;
  enrollments?: ProgressEnrollmentItem[];
  activeSubscriptions?: ProgressSubscriptionItem[];
}

export function StudentProgressView() {
  const {
    currentUser,
    authUser,
    courses,
    assignments,
    submissions,
    quizzes,
    t,
    setCurrentView,
    setSelectedCourseId,
    setSelectedAssignmentId
  } = useApp();

  const [expandedSubject, setExpandedSubject] = useState<string | null>(null);
  const studentUserId = currentUser?.id || authUser?.id;

  // Reuse shared React Query caches (eliminates duplicate /students/dashboard, /students/my-courses, and /assignments calls)
  const dashboardQuery = useStudentDashboardQuery(studentUserId, true);
  const myCoursesQuery = useStudentMyCoursesQuery(studentUserId, true);

  const dashboardData = (dashboardQuery.data ?? null) as StudentDashboardOverview | null;
  const isCoursesLoaded = myCoursesQuery.isFetched;
  const liveAssignments = assignments;

  const enrolledCourses = useMemo<Course[]>(() => {
    const rawCourses = myCoursesQuery.data;
    if (!Array.isArray(rawCourses) || rawCourses.length === 0) return [];
    const studentKey = String(studentUserId || "student");
    let storedCompleted: string[] = [];
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(`lms_completed_lessons_${studentKey}`);
        if (raw) storedCompleted = JSON.parse(raw);
        if (!Array.isArray(storedCompleted)) storedCompleted = [];
      } catch {}
    }

    return (rawCourses as RawEnrolledCourse[]).map((c) => {
      let syllabusObj: { units?: ProgressSyllabusUnit[] } | null = null;
      if (typeof c.syllabus === "string") {
        try {
          syllabusObj = JSON.parse(c.syllabus);
        } catch {
          syllabusObj = null;
        }
      } else if (c.syllabus && typeof c.syllabus === "object") {
        syllabusObj = c.syllabus;
      }
      const units: ProgressSyllabusUnit[] =
        Array.isArray(syllabusObj?.units) && syllabusObj.units.length > 0
          ? syllabusObj.units
          : Array.isArray(c.modules) && c.modules.length > 0
            ? c.modules.map((m) => ({
                id: m.id,
                title: m.title,
                topics: [
                  {
                    id: `${m.id}_topic_1`,
                    title: "Lessons & Materials",
                    lessons: (Array.isArray(m.lessons) ? m.lessons : []).map((l) => ({
                      id: l.id,
                      title: l.title,
                      completedByStudentIds: [],
                    })),
                  },
                ],
              }))
            : [];
      let totalLessons = 0;
      let completedLessons = 0;
      units.forEach((u) => {
        (u.topics || []).forEach((t) => {
          (t.lessons || []).forEach((l) => {
            totalLessons += 1;
            const completedList = Array.isArray(l.completedByStudentIds) ? l.completedByStudentIds : [];
            if (completedList.includes(studentKey) || storedCompleted.includes(l.id)) {
              completedLessons += 1;
            }
          });
        });
      });
      const teacherName = c.teacher?.user
        ? `${c.teacher.user.firstName} ${c.teacher.user.lastName || ""}`.trim()
        : c.teacher?.name?.trim() || c.teacherName || "Assigned Tutor";

      return {
        id: c.id,
        subjectId: c.id,
        title: c.title,
        code: c.code || "",
        teacherId: c.teacher?.userId || c.teacher?.user?.id || c.teacherId || "tutor",
        teacherName,
        gradeName: "Active Batch",
        className: "Online Cohort",
        bannerColor: "#0d5c4d",
        units: units as unknown as Course["units"],
        totalLessons,
        completedLessons,
        syllabusLoaded: true,
      };
    });
  }, [myCoursesQuery.data, studentUserId]);

  // Fallback to filtering context courses by dashboardData enrollments while loading
  const effectiveEnrolledCourses = useMemo(() => {
    if (isCoursesLoaded && enrolledCourses.length > 0) {
      return enrolledCourses;
    }
    if (dashboardData?.enrollments && dashboardData.enrollments.length > 0) {
      const enrolledIds = new Set(dashboardData.enrollments.map((e) => e.courseId || e.course?.id));
      (dashboardData.activeSubscriptions || []).forEach((s) => {
        (s.package?.courses || []).forEach((pc) => {
          if (pc.courseId) enrolledIds.add(pc.courseId);
          if (pc.course?.id) enrolledIds.add(pc.course.id);
        });
      });
      const matched = (courses || []).filter((c) => enrolledIds.has(c.id));
      if (matched.length > 0) return matched;
    }
    return enrolledCourses.length > 0 ? enrolledCourses : [];
  }, [isCoursesLoaded, enrolledCourses, dashboardData, courses]);

  // Set default expanded subject to first enrolled course
  useEffect(() => {
    if (!expandedSubject && effectiveEnrolledCourses && effectiveEnrolledCourses.length > 0) {
      let cancelled = false;
      const firstId = effectiveEnrolledCourses[0].id;
      Promise.resolve().then(() => {
        if (!cancelled) setExpandedSubject(firstId);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [effectiveEnrolledCourses, expandedSubject]);

  // =========================================================================
  // 1. REAL ASSESSMENT SCORES & SUBMISSIONS
  // =========================================================================
  const currentStudentId = currentUser?.id || authUser?.userId || authUser?.id;

  const isSubmissionCompleted = (sub?: { status?: string } | null) => {
    if (!sub) return false;
    const st = String(sub.status || "").toLowerCase().trim();
    return st === "submitted" || st === "marked" || st === "result_released";
  };

  const assignmentsSource = useMemo(() => {
    return liveAssignments.length > 0 ? liveAssignments : (assignments || []);
  }, [liveAssignments, assignments]);

  const realSubmissionsList = useMemo(() => {
    const list: Array<{
      id: string;
      title: string;
      courseId?: string;
      subjectName?: string;
      marksObtained?: number;
      maxMarks: number;
      status: string;
      percentage: number;
      submittedAt?: string;
      teacherFeedback?: string;
      type: "assignment" | "quiz";
    }> = [];

    const seenIds = new Set<string>();

    // 1. From assignments (pure written coursework - filter out online quizzes)
    assignmentsSource.forEach((asg) => {
      if (asg.topicName === "ONLINE_QUIZ") return;

      const sub = asg.mySubmission || (submissions || []).find(
        (s) => s.assignmentId === asg.id && (!s.studentId || s.studentId === currentStudentId)
      );
      if (sub && isSubmissionCompleted(sub)) {
        seenIds.add(asg.id);
        const marks = typeof sub.marksObtained === "number" ? sub.marksObtained : undefined;
        const max = asg.maxMarks || 100;
        const pct = marks !== undefined ? Math.round((marks / max) * 100) : 0;
        list.push({
          id: asg.id,
          title: asg.title,
          courseId: asg.courseId,
          subjectName: asg.subjectName || "Written Homework",
          marksObtained: marks,
          maxMarks: max,
          status: String(sub.status || "submitted").toLowerCase(),
          percentage: pct,
          submittedAt: typeof sub.submittedAt === "string" ? sub.submittedAt : typeof sub.markedAt === "string" ? sub.markedAt : undefined,
          teacherFeedback: typeof sub.teacherFeedback === "string" ? sub.teacherFeedback : undefined,
          type: "assignment"
        });
      }
    });

    // 2. From quizzes (online quizzes only - prevent duplicate entry)
    (quizzes || []).forEach((q) => {
      if (seenIds.has(q.id)) return;
      seenIds.add(q.id);

      const att = q.userAttempt;
      if (att && isSubmissionCompleted(att)) {
        const marks = typeof att.score === "number" ? att.score : undefined;
        const max = (q as { maxMarks?: number }).maxMarks || 50;
        const pct = marks !== undefined ? Math.round((marks / max) * 100) : 0;
        const attMeta = att as { submittedAt?: string; completedAt?: string };
        list.push({
          id: q.id,
          title: q.title,
          courseId: q.courseId,
          subjectName: q.subjectName || "Online Quiz",
          marksObtained: marks,
          maxMarks: max,
          status: String(att.status || "submitted").toLowerCase(),
          percentage: pct,
          submittedAt: attMeta.submittedAt || attMeta.completedAt,
          type: "quiz"
        });
      }
    });

    return list;
  }, [assignmentsSource, submissions, quizzes, currentStudentId]);

  const gradedSubmissions = useMemo(() => {
    return realSubmissionsList.filter((s) => s.marksObtained !== undefined);
  }, [realSubmissionsList]);

  // Real average assessment score
  const averageSubmissionScore = useMemo(() => {
    if (gradedSubmissions.length === 0) {
      return dashboardData?.metrics?.averageScore ?? 0;
    }
    const sum = gradedSubmissions.reduce((acc, curr) => acc + curr.percentage, 0);
    return Math.round(sum / gradedSubmissions.length);
  }, [gradedSubmissions, dashboardData?.metrics?.averageScore]);

  // Grade badge helper
  const getGradeInfo = (percentage: number) => {
    if (percentage >= 75) return { grade: "A", label: "Distinction", color: "bg-emerald-50 text-emerald-800 border-emerald-300" };
    if (percentage >= 65) return { grade: "B", label: "Very Good", color: "bg-blue-50 text-blue-800 border-blue-300" };
    if (percentage >= 55) return { grade: "C", label: "Credit Pass", color: "bg-amber-50 text-amber-800 border-amber-300" };
    if (percentage >= 35) return { grade: "S", label: "Simple Pass", color: "bg-slate-100 text-slate-800 border-slate-300" };
    return { grade: "F", label: "Needs Retake", color: "bg-rose-50 text-rose-800 border-rose-300" };
  };

  // =========================================================================
  // 2. REAL CURRICULUM SYLLABUS COMPLETION (ONLY ENROLLED COURSES)
  // =========================================================================
  const { totalAllLessons, totalCompletedLessons, overallCurriculumPct } = useMemo(() => {
    let allLessons = 0;
    let completed = 0;

    (effectiveEnrolledCourses || []).forEach((c) => {
      const t = c.totalLessons || 0;
      const comp = c.completedLessons || 0;
      allLessons += t;
      completed += comp;
    });

    const pct = allLessons > 0 ? Math.round((completed / allLessons) * 100) : 0;
    return {
      totalAllLessons: allLessons,
      totalCompletedLessons: completed,
      overallCurriculumPct: pct
    };
  }, [effectiveEnrolledCourses]);

  // =========================================================================
  // 3. ENROLLED SUBJECTS BREAKDOWN (CLEAN SUBJECT CARDS)
  // =========================================================================
  const subjectCardsData = useMemo(() => {
    if (!effectiveEnrolledCourses || effectiveEnrolledCourses.length === 0) return [];

    return effectiveEnrolledCourses.map((c) => {
      // Find all graded submissions for this specific enrolled course
      const courseSubmissions = gradedSubmissions.filter(
        (s) => s.courseId === c.id || (s.subjectName && c.title.toLowerCase().includes(s.subjectName.toLowerCase()))
      );

      let studentAvgScore: number | null = null;
      if (courseSubmissions.length > 0) {
        const sum = courseSubmissions.reduce((acc, curr) => acc + curr.percentage, 0);
        studentAvgScore = Math.round(sum / courseSubmissions.length);
      }

      const totalLessons = c.totalLessons || 0;
      const completedLessons = c.completedLessons || 0;
      const lessonPct = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;

      return {
        id: c.id,
        title: c.title,
        code: c.code,
        teacherName: c.teacherName || "Assigned Tutor",
        totalLessons,
        completedLessons,
        lessonPct,
        studentAvgScore,
        gradedTasksCount: courseSubmissions.length
      };
    });
  }, [effectiveEnrolledCourses, gradedSubmissions]);

  // =========================================================================
  // 4. REAL ACTION PLAN (DERIVED FROM ACTUAL PENDING WORK)
  // =========================================================================
  const recommendedGoals = useMemo(() => {
    const goals: Array<{
      id: string;
      title: string;
      subject: string;
      tag: string;
      dueDate: string;
      rawDueDate?: string;
      actionView: string;
      targetId?: string;
    }> = [];

    // 1. Pending written assignments
    assignmentsSource.forEach((asg) => {
      if (asg.status && String(asg.status).toLowerCase() === "draft") return;
      if (asg.topicName === "ONLINE_QUIZ") return;

      const sub = asg.mySubmission || (submissions || []).find(
        (s) => s.assignmentId === asg.id && (!s.studentId || s.studentId === currentStudentId)
      );
      const isPending = !isSubmissionCompleted(sub);
      const isPastDue = asg.dueDate ? new Date(asg.dueDate).getTime() <= Date.now() : false;

      if (isPending && !isPastDue) {
        goals.push({
          id: asg.id,
          title: `Submit: ${asg.title}`,
          subject: asg.subjectName || "Coursework",
          tag: "Pending Homework",
          dueDate: asg.dueDate ? String(asg.dueDate).split("T")[0].split(" ")[0] : "Due Soon",
          rawDueDate: asg.dueDate,
          actionView: "assignments",
          targetId: asg.id
        });
      }
    });

    // 2. Uncompleted quizzes
    (quizzes || []).forEach((q) => {
      const isDone = q.userAttempt && isSubmissionCompleted(q.userAttempt);
      const isPastDue = q.dueDate ? new Date(q.dueDate).getTime() <= Date.now() : false;
      if (!isDone && !isPastDue) {
        goals.push({
          id: q.id,
          title: `Attempt: ${q.title}`,
          subject: q.subjectName || "Quiz Arena",
          tag: "Chapter Check",
          dueDate: q.dueDate ? String(q.dueDate).split("T")[0].split(" ")[0] : "Available Now",
          rawDueDate: q.dueDate,
          actionView: "quizzes",
          targetId: q.id
        });
      }
    });

    // 3. Upcoming live classes
    (dashboardData?.upcomingLiveClasses || []).forEach((c) => {
      goals.push({
        id: c.id,
        title: `Attend: ${c.title || "Live Masterclass"}`,
        subject: c.course?.title || "Live Session",
        tag: "Live Masterclass",
        dueDate: c.startTime ? new Date(c.startTime).toLocaleDateString() : "Scheduled",
        actionView: "live_schedule"
      });
    });

    return goals.slice(0, 3);
  }, [assignmentsSource, submissions, quizzes, dashboardData?.upcomingLiveClasses, currentStudentId]);

  const handleGoToCourse = (courseId: string) => {
    setSelectedCourseId(courseId);
    setCurrentView("courses");
  };

  const studentProgressKey = authUser?.id || authUser?.userId || currentUser?.id || "student";
  const [storedCompletedLessonIds, setStoredCompletedLessonIds] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    try {
      const raw = localStorage.getItem(`lms_completed_lessons_${studentProgressKey}`);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return new Set(arr);
      }
    } catch {}
    return new Set();
  });

  const studentProfile = authUser?.studentProfile as {
    studentIdNo?: string;
    indexNumber?: string;
    gradeLevel?: string;
  } | null | undefined;
  const authUserExt = authUser as { studentIdNo?: string; grade?: string } | null | undefined;
  const currentUserExt = currentUser as { studentIdNo?: string } | null | undefined;
  const studentIdDisplay =
    dashboardData?.student?.studentIdNo ||
    studentProfile?.studentIdNo ||
    studentProfile?.indexNumber ||
    authUserExt?.studentIdNo ||
    currentUserExt?.studentIdNo ||
    (currentUser?.id ? `STU-${currentUser.id.slice(0, 6).toUpperCase()}` : "STU-0001");

  const gradeLevelDisplay =
    dashboardData?.student?.gradeLevel ||
    studentProfile?.gradeLevel ||
    authUserExt?.grade ||
    currentUser?.grade ||
    "Active Term";

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* 1. Header Banner */}
      <div className="bg-gradient-to-r from-[#064E3B] via-[#047857] to-[#059669] rounded-2xl p-4 sm:p-8 text-white shadow-md relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-8 -translate-y-8 w-64 h-64 bg-white/5 rounded-full pointer-events-none blur-2xl" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-6">
          <div className="space-y-1.5 sm:space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
              <span className="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-white/15 text-[10px] sm:text-xs font-extrabold text-white tracking-wide backdrop-blur-sm whitespace-nowrap">
                ID: {studentIdDisplay}
              </span>
              <span className="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-white/15 text-[10px] sm:text-xs font-bold text-white/95 tracking-wide backdrop-blur-sm whitespace-nowrap">
                {String(gradeLevelDisplay)}
              </span>
              <span className="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-white/15 text-[10px] sm:text-xs font-bold text-white/95 tracking-wide backdrop-blur-sm whitespace-nowrap">
                {new Date().getFullYear()}
              </span>
            </div>
            <h1 className="text-lg sm:text-3xl font-black tracking-tight leading-snug">
              {t.nav.progress || "Student Progress"} &amp; Analytics
            </h1>
            <p className="text-emerald-100 text-[11px] sm:text-sm max-w-2xl leading-relaxed">
              Track your real course syllabus completion, evaluated test marks, homework transcripts, and upcoming study tasks.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 sm:gap-3 shrink-0 w-full md:w-auto">
            <button
              type="button"
              onClick={() => setCurrentView("results")}
              className="h-8 sm:h-10 px-2.5 sm:px-4 rounded-lg sm:rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/25 text-[11px] sm:text-xs font-bold cursor-pointer inline-flex items-center justify-center whitespace-nowrap transition-colors"
            >
              Exam Results →
            </button>
            <button
              type="button"
              onClick={() => setCurrentView("courses")}
              className="h-8 sm:h-10 px-2.5 sm:px-4 rounded-lg sm:rounded-xl bg-white text-[#064E3B] hover:bg-emerald-50 text-[11px] sm:text-xs font-black shadow-sm cursor-pointer inline-flex items-center justify-center whitespace-nowrap transition-colors"
            >
              Resume Learning
            </button>
          </div>
        </div>
      </div>

      {/* 2. Top Executive Metrics (2 Clean Essential Cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Metric 1: Overall Syllabus Progress */}
        <Card className="border-[#E2E8F0] bg-white p-5 shadow-2xs hover:border-[#059669]/30 transition-all rounded-2xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Curriculum Progress</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center font-bold">
              <Target className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-[#0F172A]">{overallCurriculumPct}%</span>
              <Badge
                variant={overallCurriculumPct >= 80 ? "emeraldOutline" : overallCurriculumPct >= 50 ? "default" : "warning"}
                className="text-[10px] font-bold"
              >
                {overallCurriculumPct >= 80 ? "Ahead" : overallCurriculumPct >= 50 ? "On Track" : "In Progress"}
              </Badge>
            </div>
            <p className="text-xs text-slate-500 mt-1 font-medium">
              {totalCompletedLessons} of {totalAllLessons} lessons completed across {effectiveEnrolledCourses?.length || 0} enrolled course{effectiveEnrolledCourses?.length === 1 ? "" : "s"}
            </p>
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden mt-3">
              <div
                className="bg-[#059669] h-full rounded-full transition-all duration-700"
                style={{ width: `${Math.min(100, overallCurriculumPct)}%` }}
              />
            </div>
          </div>
        </Card>

        {/* Metric 2: Assessment Accuracy & Evaluated Marks */}
        <Card className="border-[#E2E8F0] bg-white p-5 shadow-2xs hover:border-[#059669]/30 transition-all rounded-2xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Assessment Accuracy</span>
            <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center font-bold">
              <Award className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-[#0F172A]">
                {gradedSubmissions.length > 0 ? `${averageSubmissionScore}%` : "—"}
              </span>
              <span className="text-xs font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-full">
                {gradedSubmissions.length > 0 ? `${gradedSubmissions.length} Evaluated` : "Awaiting Evaluation"}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 font-medium">
              {realSubmissionsList.length > 0
                ? `${realSubmissionsList.length} total coursework & quizzes submitted`
                : "No assessments submitted yet"}
            </p>
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden mt-3">
              <div
                className="bg-sky-600 h-full rounded-full transition-all duration-700"
                style={{ width: `${Math.min(100, averageSubmissionScore)}%` }}
              />
            </div>
          </div>
        </Card>
      </div>

      {/* 3. Enrolled Courses Overview (Replaces the cryptic bar chart with clear human-readable course cards) */}
      <div className="space-y-4">
        <div className="space-y-0.5">
          <h2 className="text-lg font-black text-[#0F172A] flex items-start sm:items-center gap-2 leading-snug">
            <Activity className="w-5 h-5 text-[#059669] shrink-0 mt-0.5 sm:mt-0" />
            <span>Enrolled Subject Performance &amp; Progress</span>
          </h2>
          <p className="text-xs text-slate-500">
            Real-time syllabus completion and evaluated marks for your active enrolled courses.
          </p>
        </div>

        {subjectCardsData.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {subjectCardsData.map((subj) => {
              const grade = subj.studentAvgScore !== null ? getGradeInfo(subj.studentAvgScore) : null;
              return (
                <Card key={subj.id} className="border-[#E2E8F0] bg-white rounded-2xl p-4 sm:p-5 shadow-2xs hover:border-[#059669]/40 transition-all flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-base font-extrabold text-[#0F172A] leading-snug">
                          {subj.title}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5 font-medium">
                          Tutor: <span className="font-bold text-slate-700">{subj.teacherName}</span>
                        </p>
                      </div>

                      {grade && (
                        <span className={`px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg sm:rounded-xl text-[10px] sm:text-xs font-black border ${grade.color} shrink-0 whitespace-nowrap`}>
                          Grade {grade.grade}
                        </span>
                      )}
                    </div>

                    {/* Progress & Scores Breakdown */}
                    <div className="grid grid-cols-2 gap-3 sm:gap-4 mt-4 pt-3 border-t border-[#E2E8F0]">
                      <div className="flex flex-col justify-between min-w-0">
                        <div className="flex items-baseline justify-between gap-1 text-[11px] sm:text-xs mb-1.5">
                          <span className="text-slate-500 font-semibold truncate">Syllabus</span>
                          <span className="font-black text-[#059669] whitespace-nowrap shrink-0">{subj.lessonPct}%</span>
                        </div>
                        <div>
                          <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                            <div className="bg-[#059669] h-full rounded-full" style={{ width: `${subj.lessonPct}%` }} />
                          </div>
                          <span className="text-[10px] text-slate-400 mt-1 block truncate">
                            {subj.completedLessons} of {subj.totalLessons} lessons done
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col justify-between min-w-0">
                        <div className="flex items-baseline justify-between gap-1 text-[11px] sm:text-xs mb-1.5">
                          <span className="text-slate-500 font-semibold truncate">Assessment</span>
                          <span className="font-black text-[#0F172A] whitespace-nowrap shrink-0">
                            {subj.studentAvgScore !== null ? `${subj.studentAvgScore}%` : "No tests"}
                          </span>
                        </div>
                        <div>
                          <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                            <div
                              className="bg-sky-600 h-full rounded-full"
                              style={{ width: `${subj.studentAvgScore || 0}%` }}
                            />
                          </div>
                          <span className="text-[10px] text-slate-400 mt-1 block truncate">
                            {subj.gradedTasksCount > 0 ? `${subj.gradedTasksCount} evaluated` : "Pending assignments"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 sm:mt-4 pt-2.5 sm:pt-3 border-t border-[#E2E8F0] flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 font-medium">
                      Curriculum Track
                    </span>
                    <button
                      type="button"
                      onClick={() => handleGoToCourse(subj.id)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-[#E2E8F0] bg-white hover:border-[#059669] hover:bg-emerald-50/40 text-[#064E3B] text-[11px] sm:text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <span>Study Course</span>
                      <ArrowUpRight className="w-3 h-3 shrink-0" />
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <div className="p-8 text-center bg-white rounded-2xl border border-dashed border-[#E2E8F0] space-y-2">
            <BookOpen className="h-8 w-8 text-slate-300 mx-auto" />
            <p className="text-xs font-bold text-slate-700">No Enrolled Courses Found</p>
            <p className="text-xs text-slate-500">Enroll in curriculum subjects to see your performance metrics.</p>
          </div>
        )}
      </div>

      {/* 4. Real Evaluated Assessments & Grade History Table (What Real Students Actually Care About!) */}
      <Card className="border-[#E2E8F0] bg-white rounded-2xl shadow-2xs overflow-hidden">
        <CardHeader className="p-4 sm:p-5 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base font-black text-[#0F172A] flex items-start sm:items-center gap-2 leading-snug">
              <FileText className="w-5 h-5 text-[#059669] shrink-0 mt-0.5 sm:mt-0" />
              <span>Evaluated Coursework &amp; Test Marks History</span>
            </CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              Verified teacher scores, marks breakdown, and released results.
            </p>
          </div>
          <Badge variant="emeraldOutline" className="text-xs font-bold px-3 py-1 whitespace-nowrap shrink-0 self-start sm:self-auto">
            {gradedSubmissions.length} Evaluated Record{gradedSubmissions.length === 1 ? "" : "s"}
          </Badge>
        </CardHeader>

        <CardContent className="p-0">
          {gradedSubmissions.length > 0 ? (
            <>
              {/* Mobile Card View (< md) — zero horizontal scroll, clean aligned layout */}
              <div className="md:hidden divide-y divide-[#E2E8F0]">
                {gradedSubmissions.map((sub) => {
                  const grade = getGradeInfo(sub.percentage);
                  return (
                    <div key={sub.id} className="p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase whitespace-nowrap shrink-0 ${
                          sub.type === "quiz" ? "bg-amber-50 text-amber-700 border border-amber-200" : "bg-sky-50 text-sky-700 border border-sky-200"
                        }`}>
                          {sub.type === "quiz" ? "Online Quiz" : "Coursework"}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Result Released
                        </span>
                      </div>

                      <div className="space-y-0.5">
                        <h4 className="font-extrabold text-[#0F172A] text-sm leading-snug">
                          {sub.title}
                        </h4>
                        <p className="text-xs text-slate-500 font-medium">
                          {sub.subjectName}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 py-2.5">
                        <div className="font-black text-[#0F172A] text-sm leading-tight">
                          {sub.marksObtained} <span className="text-xs font-normal text-slate-400">/ {sub.maxMarks}</span>
                        </div>
                        <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full whitespace-nowrap">
                          {sub.percentage}% Marks
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (sub.type === "quiz") {
                            setCurrentView("results");
                          } else {
                            setSelectedAssignmentId(sub.id);
                            setCurrentView("assignments");
                          }
                        }}
                        className="w-full h-8 inline-flex items-center justify-center text-xs font-bold cursor-pointer text-[#064E3B] border border-emerald-200 bg-white hover:bg-emerald-50 rounded-lg transition-colors"
                      >
                        View Submission
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View (>= md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-slate-500 font-bold uppercase text-[10px] tracking-wider border-b border-[#E2E8F0]">
                    <tr>
                      <th className="p-4 pl-6">Assessment Title</th>
                      <th className="p-4">Subject</th>
                      <th className="p-4 whitespace-nowrap">Format</th>
                      <th className="p-4 whitespace-nowrap">Marks Obtained</th>
                      <th className="p-4 whitespace-nowrap">Grade / Standing</th>
                      <th className="p-4 whitespace-nowrap">Status</th>
                      <th className="p-4 pr-6 text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] text-slate-700">
                    {gradedSubmissions.map((sub) => {
                      const grade = getGradeInfo(sub.percentage);
                      return (
                        <tr key={sub.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="p-4 pl-6 font-extrabold text-[#0F172A] max-w-[240px]">
                            {sub.title}
                          </td>
                          <td className="p-4 text-slate-600 font-medium">
                            {sub.subjectName}
                          </td>
                          <td className="p-4 whitespace-nowrap">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase whitespace-nowrap ${
                              sub.type === "quiz" ? "bg-amber-50 text-amber-700 border border-amber-200" : "bg-sky-50 text-sky-700 border border-sky-200"
                            }`}>
                              {sub.type === "quiz" ? "Online Quiz" : "Coursework"}
                            </span>
                          </td>
                          <td className="p-4 whitespace-nowrap">
                            <div className="font-black text-[#0F172A] text-sm">
                              {sub.marksObtained} <span className="text-xs font-normal text-slate-400">/ {sub.maxMarks}</span>
                            </div>
                            <span className="text-[10px] font-bold text-emerald-700">{sub.percentage}% Marks</span>
                          </td>
                          <td className="p-4 whitespace-nowrap">
                            <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-black border whitespace-nowrap ${grade.color}`}>
                              Grade {grade.grade} ({grade.label})
                            </span>
                          </td>
                          <td className="p-4 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Result Released
                            </span>
                          </td>
                          <td className="p-4 pr-6 text-right whitespace-nowrap">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                if (sub.type === "quiz") {
                                  setCurrentView("results");
                                } else {
                                  setSelectedAssignmentId(sub.id);
                                  setCurrentView("assignments");
                                }
                              }}
                              className="text-xs font-bold h-7 px-2.5 cursor-pointer text-[#064E3B] border-emerald-200 hover:bg-emerald-50 whitespace-nowrap"
                            >
                              View Submission
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="p-8 text-center space-y-2">
              <CheckCircle2 className="h-8 w-8 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-700">No Evaluated Submissions Yet</p>
              <p className="text-xs text-slate-500">Once your teacher evaluates your homework or quizzes, your marks transcripts will appear here.</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 5. Detailed Subject-wise Syllabus Progress & Chapters */}
      <div className="space-y-4">
        <div className="space-y-0.5">
          <h2 className="text-lg font-black text-[#0F172A] flex items-start sm:items-center gap-2 leading-snug">
            <BookOpen className="w-5 h-5 text-[#059669] shrink-0 mt-0.5 sm:mt-0" />
            <span>Subject Syllabus Progress &amp; Chapters</span>
          </h2>
          <p className="text-xs text-slate-500">
            Real curriculum units, lesson completions, and study modules from your enrolled courses.
          </p>
        </div>

        {effectiveEnrolledCourses && effectiveEnrolledCourses.length > 0 ? (
          <div className="space-y-3">
            {effectiveEnrolledCourses.map((course, idx) => {
              const isExpanded = expandedSubject === course.id;
              const units = (course.units || []) as ProgressSyllabusUnit[];
              const allTopics = units.flatMap((u) => u.topics || []);
              const allLessons = allTopics.flatMap((t) => t.lessons || []);
              const completedCount = course.completedLessons || 0;
              const totalLessonsCount = course.totalLessons || allLessons.length;
              const progressPct = totalLessonsCount > 0
                ? Math.round((completedCount / totalLessonsCount) * 100)
                : 0;

              const iconList = ["📐", "⚡", "🧪", "💻", "📚", "🔬"];
              const courseIcon = iconList[idx % iconList.length];

              return (
                <Card
                  key={course.id}
                  className="border-[#E2E8F0] bg-white shadow-2xs overflow-hidden transition-all rounded-2xl"
                >
                  {/* Subject Summary Header */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setExpandedSubject(isExpanded ? null : course.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setExpandedSubject(isExpanded ? null : course.id);
                      }
                    }}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4 cursor-pointer hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm sm:text-base font-black text-[#0F172A] leading-snug min-w-0">{course.title}</h3>
                        <Badge
                          variant={progressPct >= 80 ? "emeraldOutline" : progressPct >= 40 ? "warning" : "outline"}
                          className="text-[10px] whitespace-nowrap shrink-0"
                        >
                          {progressPct >= 80 ? "Ahead of Schedule" : progressPct >= 40 ? "In Progress" : "Starting"}
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-500 mt-1 leading-snug">
                        Tutor: {course.teacherName || "Assigned Tutor"} &bull; {completedCount} of {totalLessonsCount} Lessons Completed
                      </p>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-6 pt-3 sm:pt-0 border-t border-slate-100 sm:border-t-0 shrink-0">
                      <div className="flex-1 sm:flex-none sm:w-36 min-w-0">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="text-slate-500 font-bold">Completion</span>
                          <span className="font-black text-[#059669]">{progressPct}%</span>
                        </div>
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                          <div
                            className="bg-[#059669] h-full rounded-full transition-all duration-700"
                            style={{ width: `${Math.min(100, progressPct)}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleGoToCourse(course.id);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-bold text-[#059669] border border-[#059669]/30 bg-white hover:bg-emerald-50 cursor-pointer h-7 sm:h-8 px-2.5 sm:px-3 rounded-lg whitespace-nowrap transition-colors"
                        >
                          <span>Study</span>
                          <ArrowUpRight className="w-3 h-3 shrink-0" />
                        </button>
                        <button
                          type="button"
                          className="text-slate-400 hover:text-slate-700 p-1 shrink-0"
                          aria-label="Toggle details"
                        >
                          {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Expandable Topic Milestones */}
                  {isExpanded && (
                    <div className="p-4 sm:p-5 pt-0 border-t border-[#E2E8F0] bg-slate-50/50 animate-in slide-in-from-top-2 duration-200">
                      <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 mb-3 pt-3">
                        Curriculum Syllabus Structure:
                      </h4>

                      {units.length > 0 ? (
                        <div className="space-y-3">
                          {units.map((unit, uIdx: number) => (
                            <div key={unit.id || uIdx} className="space-y-2">
                              <span className="text-xs font-extrabold text-[#064E3B] flex items-start sm:items-center gap-1.5 leading-snug">
                                <BookOpen className="h-3.5 w-3.5 shrink-0 mt-0.5 sm:mt-0" />
                                <span>
                                  {/^unit\s+\d+/i.test(unit.title || "")
                                    ? unit.title
                                    : `Unit ${uIdx + 1}: ${unit.title}`}
                                </span>
                              </span>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                {(unit.topics || []).map((topic, tIdx: number) => {
                                  const topicLessons = topic.lessons || [];
                                  const isTopicDone = topicLessons.length > 0 && topicLessons.every(
                                    (l) => storedCompletedLessonIds.has(l.id) || (authUser?.id && l.completedByStudentIds?.includes(authUser.id))
                                  );

                                  return (
                                    <div
                                      key={topic.id || tIdx}
                                      className="p-3 bg-white rounded-xl border border-[#E2E8F0] flex items-start sm:items-center justify-between gap-2.5"
                                    >
                                      <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                                        {isTopicDone ? (
                                          <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                                          </div>
                                        ) : (
                                          <div className="w-6 h-6 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center shrink-0 text-xs mt-0.5 sm:mt-0">
                                            ○
                                          </div>
                                        )}
                                        <div className="min-w-0">
                                          <p className="text-xs font-bold text-slate-800 leading-snug">{topic.title}</p>
                                          <span className="text-[10px] text-slate-500 font-medium block mt-0.5">
                                            {topicLessons.length} lesson{topicLessons.length === 1 ? "" : "s"} &bull; {isTopicDone ? "Mastered" : "Scheduled"}
                                          </span>
                                        </div>
                                      </div>

                                      {isTopicDone ? (
                                        <Badge variant="emeraldOutline" className="text-[10px] shrink-0 whitespace-nowrap">
                                          Completed ✓
                                        </Badge>
                                      ) : (
                                        <Badge variant="outline" className="text-[10px] shrink-0">
                                          Pending
                                        </Badge>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="p-4 rounded-xl bg-white border border-dashed border-[#E2E8F0] text-center text-xs text-slate-500">
                          Syllabus units are being scheduled by the tutor. You can access the lecture recordings in the course room.
                        </div>
                      )}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        ) : (
          <div className="p-8 text-center bg-white rounded-2xl border border-dashed border-[#E2E8F0] space-y-2">
            <p className="text-xs font-bold text-slate-700">No Enrolled Courses</p>
            <p className="text-xs text-slate-500">Your syllabus chapters will appear here once you join your subjects.</p>
          </div>
        )}
      </div>

      {/* 6. Action Plan & Real Recommended Next Steps */}
      <Card className="border-[#E2E8F0] bg-white shadow-2xs p-6 rounded-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-black text-[#0F172A] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-600" /> Recommended Study Steps for This Week
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Personalized action tasks pulled directly from your pending coursework and scheduled classes.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentView("assignments")}
            className="text-xs font-bold text-slate-700 border-slate-200 hover:bg-slate-50 cursor-pointer"
          >
            All Assignments ({realSubmissionsList.length} Submitted)
          </Button>
        </div>

        {recommendedGoals.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {recommendedGoals.map((goal) => (
              <div
                key={goal.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (goal.targetId && goal.actionView === "assignments") {
                    setSelectedAssignmentId(goal.targetId);
                  }
                  setCurrentView(goal.actionView);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    if (goal.targetId && goal.actionView === "assignments") {
                      setSelectedAssignmentId(goal.targetId);
                    }
                    setCurrentView(goal.actionView);
                  }
                }}
                className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] flex flex-col justify-between hover:border-[#059669]/40 hover:bg-white transition-all group cursor-pointer"
              >
                <div>
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase mb-2">
                    <span className="text-[#059669] truncate max-w-[150px]">{goal.subject}</span>
                    <Badge variant="warning" className="text-[9px]">{goal.tag}</Badge>
                  </div>
                  <h4 className="text-xs font-black text-[#0F172A] group-hover:text-[#059669] transition-colors leading-snug">
                    {goal.title}
                  </h4>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold mt-4 pt-3 border-t border-[#E2E8F0]">
                  <span>Timeline</span>
                  {goal.rawDueDate ? (
                    <CountdownBadge dueDate={goal.rawDueDate} />
                  ) : (
                    <span className="text-emerald-700 font-bold">{goal.dueDate}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-6 rounded-xl bg-emerald-50/50 border border-emerald-200 text-center space-y-1.5">
            <CheckCircle2 className="h-6 w-6 text-emerald-600 mx-auto" />
            <p className="text-xs font-bold text-[#0F172A]">All Caught Up!</p>
            <p className="text-xs text-slate-500">
              You have no pending assignments or quizzes at this time. Keep reviewing your completed units and watch upcoming lecture streams.
            </p>
          </div>
        )}
      </Card>
    </div>
  );
}
