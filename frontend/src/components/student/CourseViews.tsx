"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";
import { mergeUniqueById } from "@/lib/pagination";
import { queryKeys } from "@/lib/queryKeys";
import { readStudentCache, writeStudentCache } from "@/lib/studentCache";
import {
  BookOpen,
  CheckCircle2,
  Circle,
  ChevronDown,
  ChevronRight,
  FileText,
  PlayCircle,
  Layers,
  Presentation,
  Check,
  ArrowRight,
  ArrowLeft,
  FileUp,
  Download,
  ExternalLink,
  Plus,
  Package,
  Users,
  HelpCircle,
  ClipboardList,
  CheckSquare,
  Clock,
  Calendar,
  AlertCircle,
  MessageSquare
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { TutorStudentChatModal } from "@/components/chat/TutorStudentChatModal";
import { UserAvatar } from "@/components/shared/UserAvatar";
import { Lesson, Course, SyllabusUnit, Quiz, Assignment } from "@/types/lms";

interface BackendStudentCourseModuleLesson {
  id: string;
  title: string;
  contentType?: string;
  contentBody?: string | null;
  videoUrl?: string | null;
  fileAssetId?: string | null;
  durationMinutes?: number | null;
  orderIndex?: number;
  isPublished?: boolean;
}

interface BackendStudentCourseModule {
  id: string;
  title: string;
  description?: string | null;
  orderIndex?: number;
  lessons?: BackendStudentCourseModuleLesson[];
}

interface BackendStudentCourseItem {
  id: string;
  title: string;
  code?: string;
  slug?: string;
  description?: string | null;
  grade?: string | null;
  medium?: string | null;
  teacherId?: string | null;
  teacher?: {
    id?: string;
    userId?: string;
    name?: string | null;
    avatarUrl?: string | null;
    user?: { id?: string; firstName?: string; lastName?: string | null; avatarUrl?: string | null } | null;
  } | null;
  syllabus?: string | { units?: SyllabusUnit[] } | null;
  modules?: BackendStudentCourseModule[] | null;
  lessonsCount?: number | null;
  completedLessons?: number | null;
  createdAt?: string | null;
  isEnrolled?: boolean;
  progress?: number | null;
}

interface StudentPackageSubscriptionItem {
  id: string;
  status: string;
  startDate: string;
  endDate?: string | null;
  package?: {
    title?: string | null;
    description?: string | null;
    price?: number | null;
    billingCycle?: string | null;
    teacher?: {
      user?: {
        firstName?: string | null;
        lastName?: string | null;
      } | null;
    } | null;
  } | null;
}

const normalizeStr = (str?: string | null): string => {
  if (!str) return "";
  return str
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D-]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
};

const formatDisplayDateTime = (dateStr?: string | null): { date: string; time?: string } => {
  if (!dateStr) return { date: "Flexible Deadline" };
  try {
    const normalized = dateStr.includes("T") ? dateStr : dateStr.replace(" ", "T");
    const d = new Date(normalized);
    if (!isNaN(d.getTime())) {
      const datePart = d.toLocaleDateString("en-US", {
        day: "numeric",
        month: "short",
        year: "numeric"
      });
      const timePart = d.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
      });
      return { date: datePart, time: timePart };
    }
  } catch { }
  return { date: dateStr };
};

const isItemForTopic = (
  item: { title?: string; topicName?: string; instructions?: string },
  unitTitle: string,
  topicTitle: string
): boolean => {
  const normUnit = normalizeStr(unitTitle);
  const normTopic = normalizeStr(topicTitle);
  const normItemTopic = normalizeStr(item.topicName);
  const normTitle = normalizeStr(item.title);

  // Compound topic string e.g. "The Human Body • Topic 2.1 – Human Digestive System"
  if (normItemTopic.includes("•")) {
    const parts = normItemTopic.split("•").map((p) => p.trim());
    const unitPart = parts[0];
    const topicPart = parts.slice(1).join("•").trim();

    const unitMatch = normUnit.includes(unitPart) || unitPart.includes(normUnit);
    const topicMatch = normTopic.includes(topicPart) || topicPart.includes(normTopic);

    if (unitMatch && topicMatch) return true;
    if (!unitMatch && unitPart.length > 2) return false;
  }

  // Direct topic title match
  if (normItemTopic && normItemTopic !== "general topic" && normItemTopic !== "online_quiz") {
    if (normItemTopic === normTopic || normTopic.includes(normItemTopic) || normItemTopic.includes(normTopic)) {
      return true;
    }
  }

  // Title mentions topic
  if (normTitle && normTopic && (normTitle.includes(normTopic) || normTopic.includes(normTitle))) {
    return true;
  }

  return false;
};

interface SyllabusLessonLike {
  id?: string;
  title?: string;
  completedByStudentIds?: string[];
}

interface SyllabusTopicLike {
  id?: string;
  title?: string;
  lessons?: SyllabusLessonLike[];
}

interface SyllabusUnitLike {
  id?: string;
  title?: string;
  topics?: SyllabusTopicLike[];
}

const isItemForUnitOnly = (
  item: { title?: string; topicName?: string; instructions?: string },
  unit: SyllabusUnitLike,
  allUnits: SyllabusUnitLike[]
): boolean => {
  const normUnit = normalizeStr(unit.title);
  const normItemTopic = normalizeStr(item.topicName);
  const normTitle = normalizeStr(item.title);

  // If it matches ANY topic in this unit, it is topic-specific, not unit-level
  const hasTopicInThisUnit = (unit.topics || []).some((t) =>
    isItemForTopic(item, unit.title || "", t.title || "")
  );
  if (hasTopicInThisUnit) return false;

  // If it belongs to ANY topic in ANY other unit, definitely DO NOT show here!
  const belongsToOtherUnitTopic = (allUnits || []).some((otherU) =>
    otherU.id !== unit.id &&
    (otherU.topics || []).some((t) => isItemForTopic(item, otherU.title || "", t.title || ""))
  );
  if (belongsToOtherUnitTopic) return false;

  // If compound topic:
  if (normItemTopic.includes("•")) {
    const parts = normItemTopic.split("•").map((p) => p.trim());
    const unitPart = parts[0];
    const matchesOtherUnit = (allUnits || []).some((otherU) =>
      otherU.id !== unit.id &&
      (normalizeStr(otherU.title).includes(unitPart) || unitPart.includes(normalizeStr(otherU.title)))
    );
    if (matchesOtherUnit) return false;

    if (normUnit.includes(unitPart) || unitPart.includes(normUnit)) {
      return true;
    }
  }

  // Direct match to unit title
  if (normItemTopic && normItemTopic !== "general topic" && normItemTopic !== "online_quiz") {
    if (normItemTopic === normUnit || normItemTopic.includes(normUnit) || normUnit.includes(normItemTopic)) {
      return true;
    }
  }

  if (normTitle && (normTitle.includes(normUnit) || normUnit.includes(normTitle))) {
    return true;
  }

  // Never broadcast unassigned/general assessments to every unit!
  return false;
};

export function CourseViews() {
  const { authUser } = useApp();
  return <CourseViewsForUser key={authUser?.id ?? ""} userId={authUser?.id} />;
}

function CourseViewsForUser({ userId }: { userId: string | undefined }) {
  const {
    selectedCourseId,
    setSelectedCourseId,
    selectedLessonId,
    setSelectedLessonId,
    markLessonComplete,
    currentUser,
    authUser,
    addToast,
    setCurrentView,
    isFeatureEnabled,
    assignments,
    quizzes
  } = useApp();

  const [isInsideSyllabus, setIsInsideSyllabus] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<"text" | "slides" | "video" | "pdf">("text");
  const [currentSlideIndex, setCurrentSlideIndex] = useState(1);
  const [expandedUnitId, setExpandedUnitId] = useState<string>("");
  const [selectedAssessment, setSelectedAssessment] = useState<{
    type: "quiz" | "assignment";
    quiz?: Quiz;
    assignment?: Assignment;
    unitTitle?: string;
    topicTitle?: string;
  } | null>(null);

  const queryClient = useQueryClient();
  // Live Backend Courses & Package Subscriptions State (with instant SWR cache)
  const [backendCourses, setBackendCourses] = useState<BackendStudentCourseItem[]>(
    () => readStudentCache<BackendStudentCourseItem[]>(userId, "courses") ?? []
  );
  const [studentPackages, setStudentPackages] = useState<StudentPackageSubscriptionItem[]>(
    () => readStudentCache<StudentPackageSubscriptionItem[]>(userId, "packages") ?? []
  );
  const [activeViewTab, setActiveViewTab] = useState<"courses" | "packages">("courses");
  const [isEnrollModalOpen, setIsEnrollModalOpen] = useState<boolean>(false);
  const [allCatalogCourses, setAllCatalogCourses] = useState<BackendStudentCourseItem[]>([]);
  const [catalogSearch, setCatalogSearch] = useState<string>("");
  const [catalogNextCursor, setCatalogNextCursor] = useState<string | null>(null);
  const [catalogHasMore, setCatalogHasMore] = useState<boolean>(false);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState<boolean>(false);
  const [isLoadingMoreCatalog, setIsLoadingMoreCatalog] = useState<boolean>(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const catalogInFlightRef = useRef<boolean>(false);
  const catalogReqSeqRef = useRef<number>(0);
  const [isEnrollingId, setIsEnrollingId] = useState<string | null>(null);
  const [isChatWithInstructorOpen, setIsChatWithInstructorOpen] = useState<boolean>(false);

  const studentProfileMeta = authUser?.studentProfile as
    | { gradeLevel?: string; section?: string }
    | null
    | undefined;
  const studentGrade = studentProfileMeta?.gradeLevel || currentUser?.grade || "Academic Curriculum";
  const studentSection = studentProfileMeta?.section || currentUser?.class;
  const studentKey = String(currentUser?.id || (authUser as { userId?: string } | null)?.userId || authUser?.id || "student");

  // Persistent completed lesson IDs from localStorage
  const [completedLessonIds, setCompletedLessonIds] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    try {
      const stored = localStorage.getItem(`lms_completed_lessons_${studentKey}`);
      if (stored) {
        const arr = JSON.parse(stored);
        if (Array.isArray(arr)) return new Set(arr);
      }
    } catch { }
    return new Set();
  });

  // Fetch student courses (shared React Query cache), subscribed packages, and completed lessons
  useEffect(() => {
    let isMounted = true;
    const fetchCoursesAndPackages = async () => {
      try {
        const [coursesData, packagesData, completedRes] = await Promise.all([
          queryClient.fetchQuery({
            queryKey: queryKeys.studentMyCourses(userId || "anon"),
            queryFn: async ({ signal }) => {
              const res = await api.students.getMyCourses(signal);
              return res?.success && Array.isArray(res.data) ? res.data : [];
            },
            staleTime: 60 * 1000,
          }),
          queryClient.fetchQuery({
            queryKey: queryKeys.studentMyPackages(userId || "anon"),
            queryFn: async () => {
              const res = await api.students.getMyPackages();
              return res?.success && Array.isArray(res.data) ? res.data : [];
            },
            staleTime: 60 * 1000,
          }),
          api.students.getCompletedLessons().catch(() => ({ success: false, data: [] as string[] })),
        ]);
        if (isMounted) {
          if (Array.isArray(coursesData)) {
            setBackendCourses(coursesData);
            writeStudentCache(userId, "courses", coursesData);
          }
          if (Array.isArray(packagesData)) {
            setStudentPackages(packagesData);
            writeStudentCache(userId, "packages", packagesData);
          }
          if (completedRes && completedRes.success && Array.isArray(completedRes.data)) {
            setCompletedLessonIds((prev) => {
              const merged = new Set([...Array.from(prev), ...completedRes.data]);
              if (typeof window !== "undefined") {
                try {
                  localStorage.setItem(
                    `lms_completed_lessons_${userId}`,
                    JSON.stringify(Array.from(merged))
                  );
                } catch { }
              }
              return merged;
            });
          }
        }
      } catch (err) {
        console.warn("Could not load student courses/packages:", err);
      }
    };
    fetchCoursesAndPackages();
    return () => {
      isMounted = false;
    };
  }, [userId]);

  const COURSES_PAGE_LIMIT = 20;

  const fetchCatalogPage = useCallback(
    async (opts: { search?: string; cursor?: string | null; append?: boolean }) => {
      if (opts.append && catalogInFlightRef.current) return;
      catalogInFlightRef.current = true;
      const reqSeq = ++catalogReqSeqRef.current;

      if (opts.append) {
        setIsLoadingMoreCatalog(true);
      } else {
        setIsLoadingCatalog(true);
        setCatalogError(null);
      }

      try {
        const res = await api.courses.getAll({
          limit: COURSES_PAGE_LIMIT,
          search: opts.search?.trim() || undefined,
          cursor: opts.append ? (opts.cursor ?? undefined) : undefined,
        });
        if (reqSeq !== catalogReqSeqRef.current) return;

        if (res?.success && Array.isArray(res.data)) {
          setAllCatalogCourses((prev) =>
            opts.append ? mergeUniqueById(prev, res.data) : res.data
          );
          setCatalogHasMore(Boolean(res.pagination?.hasMore));
          setCatalogNextCursor(res.pagination?.nextCursor ?? null);
        } else {
          setCatalogError(res?.message || "Could not load available courses.");
        }
      } catch (err) {
        if (reqSeq !== catalogReqSeqRef.current) return;
        console.warn("Could not load catalog courses:", err);
        setCatalogError("Could not load available courses. Please try again.");
      } finally {
        if (reqSeq === catalogReqSeqRef.current) {
          setIsLoadingCatalog(false);
          setIsLoadingMoreCatalog(false);
          catalogInFlightRef.current = false;
        }
      }
    },
    []
  );

  // Reset pagination & refetch when modal opens or catalog search changes
  useEffect(() => {
    if (!isEnrollModalOpen) return;
    const timer = setTimeout(() => {
      setCatalogNextCursor(null);
      setCatalogHasMore(false);
      void fetchCatalogPage({ search: catalogSearch, cursor: null, append: false });
    }, catalogSearch ? 250 : 0);
    return () => clearTimeout(timer);
  }, [isEnrollModalOpen, catalogSearch, fetchCatalogPage]);

  // Fetch catalog when opening enrollment modal
  const handleOpenEnrollModal = () => {
    setCatalogSearch("");
    setCatalogError(null);
    setIsEnrollModalOpen(true);
  };

  const handleLoadMoreCatalogCourses = () => {
    if (!catalogHasMore || !catalogNextCursor || isLoadingMoreCatalog || catalogInFlightRef.current) return;
    void fetchCatalogPage({ search: catalogSearch, cursor: catalogNextCursor, append: true });
  };

  const handleEnrollCourse = async (courseId: string) => {
    try {
      setIsEnrollingId(courseId);
      const res = await api.students.enrollCourse(courseId);
      if (res.success) {
        addToast({
          type: "success",
          title: "Course Enrollment",
          message: res.message || "Enrolled successfully in course!",
        });
        // Refresh courses
        const refreshed = await api.students.getMyCourses();
        if (refreshed.success && Array.isArray(refreshed.data)) {
          setBackendCourses(refreshed.data);
        }
        setIsEnrollModalOpen(false);
      } else {
        addToast({
          type: "error",
          title: "Enrollment Failed",
          message: res.message || "Failed to enroll in course",
        });
      }
    } catch (err: unknown) {
      addToast({
        type: "error",
        title: "Enrollment Error",
        message: err instanceof Error ? err.message : "Error enrolling in course",
      });
    } finally {
      setIsEnrollingId(null);
    }
  };

  const isLessonCompleted = useCallback(
    (lesson?: Lesson | null) => {
      if (!lesson) return false;
      if (completedLessonIds.has(lesson.id)) return true;
      const currentCompleted = Array.isArray(lesson.completedByStudentIds) ? lesson.completedByStudentIds : [];
      return Boolean(studentKey && currentCompleted.includes(studentKey));
    },
    [completedLessonIds, studentKey]
  );

  // Convert real enrolled courses from backend to frontend Course format
  const enrolledCourses: Course[] = useMemo(() => {
    if (!Array.isArray(backendCourses)) return [];
    const TOPICS_META_PREFIX = "__NEWTOZ_TOPICS_V1__:";

    const mapLessonContentType = (rawType?: string): Lesson["contentType"] => {
      const upper = (rawType || "").toUpperCase();
      if (upper === "VIDEO") return "video";
      if (upper === "PDF") return "pdf";
      if (upper === "SLIDES") return "slides";
      return "rich_text";
    };

    const buildTopicsFromModule = (m: BackendStudentCourseModule): SyllabusUnit["topics"] => {
      const mappedLessons: Lesson[] = (Array.isArray(m.lessons) ? m.lessons : []).map((l, lIdx) => {
        const mappedContentType = mapLessonContentType(l.contentType);
        const attachmentMeta = l.fileAssetId
          ? mappedContentType === "video"
            ? {
                name: `${l.title.replace(/\.(mp4|webm)$/i, "")}.mp4`,
                size: "Video Recording",
                type: "VIDEO",
                fileAssetId: l.fileAssetId,
              }
            : mappedContentType === "slides"
              ? {
                  name: `${l.title.replace(/\.(pptx|ppt|pdf)$/i, "")}.pptx`,
                  size: "Slide Deck",
                  type: "SLIDES",
                  fileAssetId: l.fileAssetId,
                }
              : {
                  name: `${l.title.replace(/\.pdf$/i, "")}.pdf`,
                  size: "PDF Document",
                  type: "PDF",
                  fileAssetId: l.fileAssetId,
                }
          : null;
        return {
          id: l.id,
          topicId: `${m.id}_topic_1`,
          title: l.title,
          description: l.contentBody || "",
          order: l.orderIndex ?? lIdx + 1,
          status: l.isPublished === false ? "draft" : "published",
          contentType: mappedContentType,
          contentBody: l.contentBody || "",
          videoUrl: l.videoUrl || undefined,
          videoDuration: l.durationMinutes ? `${l.durationMinutes} min` : undefined,
          fileAssetId: l.fileAssetId || undefined,
          attachments: attachmentMeta ? [attachmentMeta] : undefined,
          completedByStudentIds: [],
        };
      });

      if (typeof m.description === "string" && m.description.startsWith(TOPICS_META_PREFIX)) {
        try {
          const parsed = JSON.parse(m.description.slice(TOPICS_META_PREFIX.length)) as Array<{
            id?: string;
            title?: string;
            description?: string;
            order?: number;
            lessonIds?: string[];
          }>;
          if (Array.isArray(parsed) && parsed.length > 0) {
            const lessonById = new Map(mappedLessons.map((l) => [l.id, l]));
            const assignedIds = new Set<string>();
            const hydratedTopics: SyllabusUnit["topics"] = parsed.map((t, tIdx) => {
              const tId = String(t.id || `${m.id}_topic_${tIdx + 1}`);
              const tLessons: Lesson[] = [];
              if (Array.isArray(t.lessonIds)) {
                for (const lId of t.lessonIds) {
                  const found = lessonById.get(lId);
                  if (found && !assignedIds.has(found.id)) {
                    assignedIds.add(found.id);
                    tLessons.push({ ...found, topicId: tId });
                  }
                }
              }
              return {
                id: tId,
                unitId: m.id,
                title: String(t.title || `Topic ${tIdx + 1}`),
                description: String(t.description || ""),
                order: typeof t.order === "number" ? t.order : tIdx + 1,
                lessons: tLessons,
              };
            });
            const unassigned = mappedLessons.filter((l) => !assignedIds.has(l.id));
            if (unassigned.length > 0 && hydratedTopics[0]) {
              hydratedTopics[0].lessons.push(
                ...unassigned.map((l) => ({ ...l, topicId: hydratedTopics[0].id }))
              );
            }
            return hydratedTopics;
          }
        } catch {
          // Fall back to default single topic
        }
      }

      return [
        {
          id: `${m.id}_topic_1`,
          unitId: m.id,
          title: m.description?.trim() || "Lessons & Materials",
          description: m.description?.trim() || "",
          order: 1,
          lessons: mappedLessons,
        },
      ];
    };

    return backendCourses.map((c) => {
      const teacherName = c.teacher?.user
        ? `${c.teacher.user.firstName} ${c.teacher.user.lastName || ""}`.trim()
        : c.teacher?.name?.trim() || "Assigned Tutor";

      let syllabusObj: { units?: SyllabusUnit[] } | null = null;
      if (typeof c.syllabus === "string") {
        try {
          syllabusObj = JSON.parse(c.syllabus) as { units?: SyllabusUnit[] };
        } catch {
          syllabusObj = null;
        }
      } else if (c.syllabus && typeof c.syllabus === "object") {
        syllabusObj = c.syllabus;
      }

      const units: SyllabusUnit[] =
        Array.isArray(syllabusObj?.units) && syllabusObj.units.length > 0
          ? syllabusObj.units
          : Array.isArray(c.modules) && c.modules.length > 0
            ? c.modules.map((m, idx) => ({
              id: m.id,
              subjectId: c.id,
              title: m.title,
              order: m.orderIndex ?? idx + 1,
              topics: buildTopicsFromModule(m),
            }))
            : [];

      let totalLessons = 0;
      let completedLessons = 0;
      units.forEach((u) => {
        u.topics?.forEach((t) => {
          totalLessons += t.lessons?.length || 0;
          t.lessons?.forEach((l) => {
            const currentArr = Array.isArray(l.completedByStudentIds) ? [...l.completedByStudentIds] : [];
            const isDone = completedLessonIds.has(l.id) || (Boolean(studentKey) && currentArr.includes(studentKey));
            if (isDone) {
              completedLessons += 1;
              if (studentKey && !currentArr.includes(studentKey)) {
                currentArr.push(studentKey);
              }
            }
            l.completedByStudentIds = currentArr;
          });
        });
      });

      return {
        id: c.id,
        subjectId: c.id,
        title: c.title,
        code: c.code || c.slug || "",
        teacherId: c.teacher?.userId || c.teacher?.user?.id || c.teacherId || "tutor",
        teacherName,
        teacherAvatarUrl: c.teacher?.user?.avatarUrl || c.teacher?.avatarUrl || null,
        gradeName: studentGrade || "Active Batch",
        className: "Online Cohort",
        bannerColor: "#173765",
        units,
        totalLessons,
        completedLessons,
      };
    });
  }, [backendCourses, currentUser, studentGrade, completedLessonIds, studentKey]);

  const currentCourse = enrolledCourses.find((c) => c.id === selectedCourseId) || enrolledCourses[0] || null;

  // Flatten all lessons in order to calculate next and prev navigation
  const allCourseLessons: { lesson: Lesson; unitTitle: string; topicTitle: string }[] = useMemo(() => {
    const list: { lesson: Lesson; unitTitle: string; topicTitle: string }[] = [];
    if (currentCourse && currentCourse.units) {
      currentCourse.units.forEach((unit) => {
        unit.topics?.forEach((topic) => {
          topic.lessons?.forEach((lesson) => {
            list.push({
              lesson,
              unitTitle: unit.title,
              topicTitle: topic.title,
            });
          });
        });
      });
    }
    return list;
  }, [currentCourse]);

  const activeIndex = allCourseLessons.findIndex((item) => item.lesson.id === selectedLessonId);
  const currentItem = activeIndex >= 0 ? allCourseLessons[activeIndex] : (allCourseLessons[0] || null);
  const activeLesson = currentItem?.lesson;
  const activeUnitTitle = currentItem?.unitTitle;
  const activeTopicTitle = currentItem?.topicTitle;

  const prevItem = activeIndex > 0 ? allCourseLessons[activeIndex - 1] : null;
  const nextItem =
    activeIndex >= 0 && activeIndex < allCourseLessons.length - 1
      ? allCourseLessons[activeIndex + 1]
      : null;

  const isCompleted = isLessonCompleted(activeLesson);

  const handleToggleComplete = (lessonId: string) => {
    const nextSet = new Set(completedLessonIds);
    const isNowDone = !nextSet.has(lessonId);
    if (isNowDone) {
      nextSet.add(lessonId);
    } else {
      nextSet.delete(lessonId);
    }
    setCompletedLessonIds(nextSet);

    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(`lms_completed_lessons_${studentKey}`, JSON.stringify(Array.from(nextSet)));
      } catch { }
    }

    // Persist lesson completion toggle to PostgreSQL Database
    api.students.toggleLessonCompletion(lessonId, currentCourse?.id, isNowDone).catch((err) => {
      console.warn("Could not persist lesson completion toggle:", err);
    });

    if (isNowDone) {
      try {
        markLessonComplete(lessonId);
      } catch (e) {
        console.warn("markLessonComplete error:", e);
      }
    }

    // Directly update backendCourses state in CourseViews for immediate visual feedback
    setBackendCourses((prev) =>
      (prev || []).map((c) => {
        if (!c.syllabus) return c;
        let parsed: unknown = c.syllabus;
        if (typeof parsed === "string") {
          try {
            parsed = JSON.parse(parsed);
          } catch {
            return c;
          }
        }
        const parsedObj = parsed && typeof parsed === "object" ? (parsed as { units?: SyllabusUnitLike[];[key: string]: unknown }) : null;
        if (!parsedObj || !Array.isArray(parsedObj.units)) return c;
        const newUnits = (parsedObj.units || []).map((u) => ({
          ...u,
          topics: (u.topics || []).map((t) => ({
            ...t,
            lessons: (t.lessons || []).map((l) => {
              if (l.id === lessonId) {
                const currentArr = Array.isArray(l.completedByStudentIds) ? [...l.completedByStudentIds] : [];
                const hasId = currentArr.includes(studentKey);
                if (isNowDone && !hasId) currentArr.push(studentKey);
                if (!isNowDone && hasId) {
                  const idx = currentArr.indexOf(studentKey);
                  if (idx >= 0) currentArr.splice(idx, 1);
                }
                return { ...l, completedByStudentIds: currentArr };
              }
              return l;
            })
          }))
        }));
        return { ...c, syllabus: { ...parsedObj, units: newUnits } as BackendStudentCourseItem["syllabus"] };
      })
    );
  };

  const handleOpenCourse = (courseId: string) => {
    setSelectedCourseId(courseId);
    setSelectedAssessment(null);
    const targetCourse = enrolledCourses.find((c) => c.id === courseId);
    if (targetCourse?.units?.[0]?.topics?.[0]?.lessons?.[0]) {
      setSelectedLessonId(targetCourse.units[0].topics[0].lessons[0].id);
      setExpandedUnitId(targetCourse.units[0].id);
    } else if (targetCourse?.units?.[0]) {
      setSelectedLessonId(null);
      setExpandedUnitId(targetCourse.units[0].id);
    } else {
      setSelectedLessonId(null);
      setExpandedUnitId("");
    }
    setIsInsideSyllabus(true);
  };

  const [renderNowMs] = useState(() => Date.now());

  // Helper to extract embeddable URLs for YouTube, Vimeo, etc.
  const getEmbedVideoUrl = (url?: string | null): string | null => {
    if (!url || typeof url !== "string") return null;
    const trimmed = url.trim();
    try {
      if (trimmed.includes("youtube.com/watch")) {
        const urlObj = new URL(trimmed);
        const v = urlObj.searchParams.get("v");
        if (v) return `https://www.youtube.com/embed/${v}`;
      }
      if (trimmed.includes("youtu.be/")) {
        const id = trimmed.split("youtu.be/")[1]?.split("?")[0]?.split("/")[0];
        if (id) return `https://www.youtube.com/embed/${id}`;
      }
      if (trimmed.includes("youtube.com/embed/")) {
        return trimmed;
      }
      if (trimmed.includes("vimeo.com/")) {
        const id = trimmed.split("vimeo.com/")[1]?.split("?")[0]?.split("/")[0];
        if (id) return `https://player.vimeo.com/video/${id}`;
      }
    } catch {
      const ytMatch = trimmed.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/);
      if (ytMatch && ytMatch[1]) {
        return `https://www.youtube.com/embed/${ytMatch[1]}`;
      }
    }
    return null;
  };

  // Check which content formats the tutor actually provided for this active lesson
  const videoAttachment = activeLesson?.attachments?.find(
    (a) => a.type?.toLowerCase().includes("video") || a.name?.toLowerCase().match(/\.(mp4|webm|mov|mkv|avi)$/i)
  ) || (activeLesson?.contentType === "video" && activeLesson?.attachments?.[0]?.name?.toLowerCase().match(/\.(mp4|webm|mov|mkv|avi)$/i) ? activeLesson.attachments[0] : null);

  // Resolve presigned playback URLs for tutor-uploaded MinIO video lessons
  const [resolvedVideoUrls, setResolvedVideoUrls] = useState<Record<string, string>>({});
  const activeVideoFileAssetId =
    activeLesson?.contentType === "video"
      ? activeLesson.fileAssetId || activeLesson.attachments?.find((a) => a.fileAssetId)?.fileAssetId
      : undefined;

  useEffect(() => {
    if (!activeVideoFileAssetId || resolvedVideoUrls[activeVideoFileAssetId]) return;
    let cancelled = false;
    void api.files
      .presignDownload(activeVideoFileAssetId)
      .then((res) => {
        if (!cancelled && res?.downloadUrl) {
          setResolvedVideoUrls((prev) => ({ ...prev, [activeVideoFileAssetId]: res.downloadUrl }));
        }
      })
      .catch(() => {
        // Leave unresolved; fallback UI will display
      });
    return () => {
      cancelled = true;
    };
  }, [activeVideoFileAssetId, resolvedVideoUrls]);

  // If the tutor uploaded an actual video file, prioritize the uploaded video!
  const presignedVideoUrl = activeVideoFileAssetId ? resolvedVideoUrls[activeVideoFileAssetId] : null;
  const directVideoUrl =
    presignedVideoUrl ||
    videoAttachment?.url ||
    (activeLesson?.videoUrl &&
    (activeLesson.videoUrl.match(/\.(mp4|webm|mov|mkv|avi)($|\?)/i) ||
      activeLesson.videoUrl.startsWith("blob:") ||
      activeLesson.videoUrl.startsWith("data:"))
      ? activeLesson.videoUrl
      : null);
  const embedVideoUrl = !directVideoUrl && activeLesson?.videoUrl ? getEmbedVideoUrl(activeLesson.videoUrl) : null;
  const videoSourceUrl = directVideoUrl || activeLesson?.videoUrl?.trim() || "";

  const slidesAttachment = activeLesson?.attachments?.find(
    (a) => a.type?.toLowerCase().match(/(ppt|presentation|slide)/i) || a.name?.toLowerCase().match(/\.(pptx|ppt|pdf)$/i)
  ) || (activeLesson?.contentType === "slides" ? activeLesson?.attachments?.[0] : null);

  const hasPdf = Boolean(
    activeLesson?.contentType === "pdf" ||
    (activeLesson?.attachments && activeLesson.attachments.some((a) => a.type === "PDF" || a.name?.toLowerCase().endsWith(".pdf")))
  );

  const hasVideo = Boolean(
    activeLesson?.contentType === "video" ||
    (Boolean(activeLesson?.videoUrl && activeLesson.videoUrl.trim().length > 0 && !activeLesson.videoUrl.includes("example.com/placeholder"))) ||
    Boolean(videoAttachment)
  );

  const hasSlides = Boolean(
    activeLesson?.contentType === "slides" ||
    Boolean(slidesAttachment) ||
    (activeLesson?.attachments && activeLesson.attachments.some((a) => a.name?.toLowerCase().endsWith(".pptx") || a.name?.toLowerCase().endsWith(".ppt")))
  );

  const hasText = Boolean(
    activeLesson?.contentType === "rich_text" ||
    (!hasPdf && !hasVideo && !hasSlides)
  );

  const availableTabsCount = [hasPdf, hasVideo, hasSlides, hasText].filter(Boolean).length;

  useEffect(() => {
    let cancelled = false;
    if (activeLesson) {
      Promise.resolve().then(() => {
        if (cancelled) return;
        if (hasPdf && (activeLesson.contentType === "pdf" || (!hasText && !hasVideo && !hasSlides))) {
          setActiveTab("pdf");
        } else if (hasVideo && activeLesson.contentType === "video") {
          setActiveTab("video");
        } else if (hasSlides && activeLesson.contentType === "slides") {
          setActiveTab("slides");
        } else if (hasText) {
          setActiveTab("text");
        } else if (hasPdf) {
          setActiveTab("pdf");
        } else {
          setActiveTab("text");
        }
        setCurrentSlideIndex(1);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [activeLesson, hasPdf, hasVideo, hasSlides, hasText]);

  const totalStreamLessons = enrolledCourses.reduce((acc, c) => acc + c.totalLessons, 0);
  const totalStreamCompleted = enrolledCourses.reduce((acc, c) => acc + c.completedLessons, 0);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {!isInsideSyllabus ? (
        /* ================================================================= */
        /* VIEW 1: ENROLLED SUBJECTS & CONTINUE LEARNING OVERVIEW            */
        /* ================================================================= */
        <div className="space-y-6">
          {/* Top Page Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
            <div>
              <h1 className="text-2xl sm:text-3xl font-black text-foreground tracking-tight">
                My Learning
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Explore structured syllabus units, topics, and interactive lessons for all your enrolled courses.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setCurrentView("connect")}
                className="inline-flex items-center gap-1.5 bg-primary hover:bg-primary-hover text-white font-bold text-[11px] sm:text-xs shadow-xs cursor-pointer rounded-lg sm:rounded-xl h-8 sm:h-9 px-3 sm:px-4 transition-colors"
              >
                <Package className="h-3.5 w-3.5 shrink-0" />
                <span>Find Tutors</span>
              </button>
            </div>
          </div>

          {/* Sub-Tabs: Courses vs Packages */}
          <div className="flex items-center gap-1.5 sm:gap-2 border-b border-border pb-2 overflow-x-auto scrollbar-none">
            <button
              onClick={() => setActiveViewTab("courses")}
              className={`px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${activeViewTab === "courses"
                ? "bg-primary text-white shadow-xs"
                : "text-slate-600 hover:bg-primary-soft"
                }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span>Enrolled Courses ({enrolledCourses.length})</span>
            </button>
            <button
              onClick={() => setActiveViewTab("packages")}
              className={`px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${activeViewTab === "packages"
                ? "bg-primary text-white shadow-xs"
                : "text-slate-600 hover:bg-primary-soft"
                }`}
            >
              <Package className="h-3.5 w-3.5 shrink-0" />
              <span>Tuition Packages ({studentPackages.length})</span>
            </button>
          </div>

          {/* Content Switching based on activeViewTab */}
          {activeViewTab === "courses" ? (
            enrolledCourses.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {enrolledCourses.map((course) => {
                  const pct = course.totalLessons > 0 ? Math.round((course.completedLessons / course.totalLessons) * 100) : 0;
                  const totalUnits = course.units.length;
                  let totalTopics = 0;
                  course.units.forEach((u) => {
                    totalTopics += (u.topics?.length || 0);
                  });

                  return (
                    <div
                      key={course.id}
                      onClick={() => handleOpenCourse(course.id)}
                      className="rounded-3xl border border-border bg-white hover:border-primary-soft-border transition-all group overflow-hidden shadow-xs hover:shadow-lg flex flex-col justify-between cursor-pointer"
                    >
                      <div className="h-2 bg-primary" />
                      <div className="p-6 space-y-4">
                        <div className="flex items-center justify-end">
                          <span className="text-xs font-black text-primary">
                            {pct}% Completed
                          </span>
                        </div>

                        <div>
                          <h3 className="text-lg font-black text-foreground group-hover:text-primary transition-colors">
                            {course.title}
                          </h3>
                          <div className="flex items-center gap-2 mt-1.5">
                            <UserAvatar
                              src={course.teacherAvatarUrl}
                              name={course.teacherName}
                              fallbackClassName="bg-primary"
                              className="h-5 w-5 rounded-full"
                              textClassName="text-[9px] font-bold text-white"
                            />
                            <p className="text-xs text-slate-500 truncate">
                              Tutor: <span className="font-semibold text-slate-700">{course.teacherName}</span>
                            </p>
                          </div>
                        </div>

                        {/* Progress Bar */}
                        <div className="space-y-1.5">
                          <div className="w-full bg-border rounded-full h-2 overflow-hidden">
                            <div
                              className="bg-primary h-2 rounded-full transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium">
                            <span>{course.completedLessons} of {course.totalLessons} lessons finished</span>
                            <span>{Math.max(0, course.totalLessons - course.completedLessons)} remaining</span>
                          </div>
                        </div>

                        {/* Structure Indicators */}
                        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                          <div className="p-2.5 rounded-xl bg-background border border-slate-100 flex items-center gap-2">
                            <Layers className="h-4 w-4 text-primary" />
                            <div>
                              <p className="text-[10px] text-slate-400 font-bold uppercase">Syllabus</p>
                              <p className="font-bold text-foreground">{totalUnits} Units ({totalTopics} Topics)</p>
                            </div>
                          </div>

                          <div className="p-2.5 rounded-xl bg-background border border-slate-100 flex items-center gap-2">
                            <Presentation className="h-4 w-4 text-primary" />
                            <div>
                              <p className="text-[10px] text-slate-400 font-bold uppercase">Lessons</p>
                              <p className="font-bold text-foreground">{course.totalLessons} Lessons</p>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="p-4 sm:p-5 pt-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenCourse(course.id);
                          }}
                          className="w-full py-2 sm:py-3 px-3 sm:px-4 rounded-lg sm:rounded-xl bg-primary hover:bg-primary-hover text-white text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 sm:gap-2 shadow-sm transition-all group-hover:shadow-md cursor-pointer"
                        >
                          <BookOpen className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                          <span>Open Syllabus Structure</span>
                          <ArrowRight className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0 transition-transform group-hover:translate-x-1" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-12 text-center rounded-3xl border border-dashed border-primary-soft bg-background space-y-3">
                <div className="h-12 w-12 rounded-2xl bg-emerald-50 text-primary flex items-center justify-center mx-auto">
                  <BookOpen className="h-6 w-6" />
                </div>
                <h3 className="text-base font-extrabold text-foreground">No Enrolled Courses Yet</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  You are not enrolled in any curriculum courses yet. Subscribe to tutor packages to get started.
                </p>
                <div className="flex items-center justify-center gap-3 pt-2">
                  <Button
                    onClick={() => setCurrentView("connect")}
                    className="bg-primary hover:bg-primary-hover text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer px-5"
                  >
                    <Package className="h-4 w-4 mr-1.5" /> Find Tutors
                  </Button>
                </div>
              </div>
            )
          ) : (
            /* Subscribed Tuition Packages View */
            <div className="space-y-4">
              {studentPackages.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {studentPackages.map((sub) => {
                    const pkg = sub.package;
                    const teacher = pkg?.teacher?.user;
                    const teacherName = teacher ? `${teacher.firstName} ${teacher.lastName}` : "Specialist Tutor";
                    const isExpiringSoon = sub.endDate && new Date(sub.endDate).getTime() - renderNowMs < 7 * 86400000;

                    return (
                      <div
                        key={sub.id}
                        className="rounded-3xl border border-border bg-white hover:border-accent-hover/40 transition-all p-6 space-y-4 shadow-xs hover:shadow-md flex flex-col justify-between"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-accent-hover font-mono font-bold text-xs border border-amber-200">
                              LKR {pkg?.price?.toLocaleString() || "0"} / {pkg?.billingCycle?.toLowerCase() || "monthly"}
                            </span>
                            <Badge
                              variant={sub.status === "ACTIVE" ? "default" : "destructive"}
                              className="text-[10px] font-bold"
                            >
                              {sub.status}
                            </Badge>
                          </div>

                          <div>
                            <h3 className="text-lg font-black text-foreground">{pkg?.title}</h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Tutor: <span className="font-semibold text-slate-800">{teacherName}</span>
                            </p>
                          </div>

                          <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                            {pkg?.description || "Tuition package with interactive live classes, revision notes, and exam discussions."}
                          </p>

                          <div className="p-3 rounded-2xl bg-background border border-slate-100 space-y-1 text-xs">
                            <div className="flex items-center justify-between text-slate-500">
                              <span>Subscription Started:</span>
                              <span className="font-semibold text-slate-700">
                                {new Date(sub.startDate).toLocaleDateString()}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-slate-500">
                              <span>Valid Until:</span>
                              <span className={`font-semibold ${isExpiringSoon ? "text-rose-600 font-bold" : "text-emerald-700"}`}>
                                {sub.endDate ? new Date(sub.endDate).toLocaleDateString() : "Ongoing"}
                              </span>
                            </div>
                          </div>
                        </div>

                        <Button
                          onClick={() => setCurrentView("live_schedule")}
                          className="w-full bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-xl h-10 shadow-xs cursor-pointer"
                        >
                          <PlayCircle className="h-4 w-4 mr-1.5" /> Go to Live Sessions
                        </Button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-12 text-center rounded-3xl border border-dashed border-primary-soft bg-background space-y-3">
                  <div className="h-12 w-12 rounded-2xl bg-amber-50 text-accent-hover flex items-center justify-center mx-auto">
                    <Package className="h-6 w-6" />
                  </div>
                  <h3 className="text-base font-extrabold text-foreground">No Active Tuition Packages</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    You have not subscribed to any teacher tuition packages yet. Explore leading specialist educators to join live interactive masterclasses.
                  </p>
                  <Button
                    onClick={() => setCurrentView("connect")}
                    className="bg-primary hover:bg-primary-hover text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
                  >
                    <Users className="h-4 w-4 mr-1.5" /> Find &amp; Subscribe to Tutors
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Academic Stream Overview Footer */}
          <div className="p-4 sm:p-5 mb-14 sm:mb-0 rounded-2xl bg-background border border-primary-soft-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 text-xs text-slate-600">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse shrink-0 mt-1.5 sm:mt-0" />
              <span className="leading-snug">
                <strong className="text-foreground">Enrolled Curriculum:</strong> {studentGrade}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-primary font-bold pl-4 sm:pl-0">
              <span className="whitespace-nowrap">Total Lessons: {totalStreamLessons}</span>
              <span className="text-emerald-300">&bull;</span>
              <span className="whitespace-nowrap">{totalStreamCompleted} Completed ✓</span>
            </div>
          </div>
        </div>
      ) : (
        /* ================================================================= */
        /* VIEW 2: SYLLABUS STRUCTURE & LESSON READER VIEW                   */
        /* ================================================================= */
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Top Breadcrumb Navigation & Back Button */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setIsInsideSyllabus(false)}
                className="flex items-center gap-1.5 text-xs font-bold text-primary hover:text-primary-hover transition-colors cursor-pointer group"
              >
                <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
                <span>Back to All Subjects</span>
              </button>
              <div className="flex items-center justify-between gap-3 flex-wrap mt-1">
                <div>
                  <h1 className="text-xl sm:text-2xl font-black text-foreground flex items-center gap-2">
                    <span>{currentCourse?.title || "Course Syllabus"}</span>
                  </h1>
                  <p className="text-xs text-slate-500">Tutor: {currentCourse?.teacherName || "Assigned Tutor"}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Main Grid: Left Syllabus Accordion | Right Lesson Reader */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Syllabus Hierarchy (Subject -> Unit -> Topic -> Lesson) (4 Cols) */}
            <div className="lg:col-span-4 space-y-3">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-sm font-extrabold text-foreground flex items-center gap-2">
                  <Layers className="h-4 w-4 text-primary" />
                  <span>Syllabus Hierarchy</span>
                </h2>
                <span className="text-xs text-slate-500 font-semibold">
                  {currentCourse?.units?.length || 0} Units
                </span>
              </div>

              {currentCourse && currentCourse.units && currentCourse.units.length > 0 ? (
                <div className="space-y-2">
                  {currentCourse.units.map((unit) => {
                    const isExpanded = expandedUnitId === unit.id;
                    const unitLessonsCount = (unit.topics || []).reduce(
                      (acc, t) => acc + (t.lessons?.length || 0),
                      0
                    );

                    return (
                      <div
                        key={unit.id}
                        className="rounded-2xl border border-border bg-white overflow-hidden shadow-2xs transition-all"
                      >
                        <button
                          onClick={() =>
                            setExpandedUnitId((prev) => (prev === unit.id ? "" : unit.id))
                          }
                          className="w-full p-4 flex items-center justify-between text-left hover:bg-background transition-colors cursor-pointer"
                        >
                          <div className="space-y-0.5">
                            <span className="text-[10px] font-bold text-primary uppercase tracking-wider">
                              Unit {unit.order}
                            </span>
                            <h3 className="text-xs font-extrabold text-foreground leading-tight">
                              {unit.title}
                            </h3>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-slate-400 font-medium">
                              {unitLessonsCount} lessons
                            </span>
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4 text-slate-400" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-slate-400" />
                            )}
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="p-3 pt-0 space-y-3 border-t border-border bg-background">
                            {unit.topics && unit.topics.length > 0 ? (
                              unit.topics.map((topic) => (
                                <div key={topic.id} className="space-y-1 pt-2">
                                  <p className="text-[11px] font-bold text-slate-500 px-2 uppercase tracking-wide">
                                    {topic.title}
                                  </p>
                                  <div className="space-y-1">
                                    {topic.lessons && topic.lessons.length > 0 ? (
                                      topic.lessons.map((lesson) => {
                                        const isSelected = !selectedAssessment && selectedLessonId === lesson.id;
                                        const isDone = isLessonCompleted(lesson);

                                        return (
                                          <button
                                            key={lesson.id}
                                            onClick={() => {
                                              setSelectedAssessment(null);
                                              setSelectedLessonId(lesson.id);
                                            }}
                                            className={`w-full p-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${isSelected
                                              ? "bg-primary-soft text-primary shadow-2xs font-bold"
                                              : "text-slate-600 hover:bg-slate-100/70"
                                              }`}
                                          >
                                            <div className="flex items-center gap-2.5 truncate">
                                              {isDone ? (
                                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                              ) : (
                                                <Circle className="h-3.5 w-3.5 text-slate-300 shrink-0" />
                                              )}
                                              <span className="truncate">{lesson.title}</span>
                                            </div>
                                          </button>
                                        );
                                      })
                                    ) : null}

                                    {/* Topic-specific Quizzes */}
                                    {(quizzes || [])
                                      .filter((q) =>
                                        (q.courseId === currentCourse?.id || normalizeStr(q.subjectName) === normalizeStr(currentCourse?.title)) &&
                                        isItemForTopic(q, unit.title, topic.title)
                                      )
                                      .map((quiz) => {
                                        const isSelected = selectedAssessment?.type === "quiz" && selectedAssessment.quiz?.id === quiz.id;
                                        const isAttempted = quiz.userAttempt?.status === "submitted" || quiz.userAttempt?.score !== undefined;

                                        return (
                                          <button
                                            key={`quiz-${quiz.id}`}
                                            onClick={() => setSelectedAssessment({
                                              type: "quiz",
                                              quiz,
                                              unitTitle: unit.title,
                                              topicTitle: topic.title
                                            })}
                                            className={`w-full p-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${isSelected
                                              ? "bg-purple-100/90 text-purple-900 border border-purple-300 shadow-2xs font-bold"
                                              : "text-slate-700 bg-purple-50/50 hover:bg-purple-100/60 border border-purple-100/80"
                                              }`}
                                          >
                                            <div className="flex items-center gap-2 truncate">
                                              <HelpCircle className="h-3.5 w-3.5 text-purple-600 shrink-0" />
                                              <span className="truncate">{quiz.title}</span>
                                            </div>
                                            <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase shrink-0 ${isAttempted ? "bg-emerald-100 text-emerald-800" : "bg-purple-100 text-purple-800"}`}>
                                              {isAttempted ? "Done" : "Quiz"}
                                            </span>
                                          </button>
                                        );
                                      })}

                                    {/* Topic-specific Assignments */}
                                    {(assignments || [])
                                      .filter((a) =>
                                        (a.courseId === currentCourse?.id || normalizeStr(a.subjectName) === normalizeStr(currentCourse?.title)) &&
                                        isItemForTopic(a, unit.title, topic.title)
                                      )
                                      .map((assignment) => {
                                        const isSelected = selectedAssessment?.type === "assignment" && selectedAssessment.assignment?.id === assignment.id;
                                        const isSubmitted = Boolean(assignment.mySubmission);

                                        return (
                                          <button
                                            key={`asg-${assignment.id}`}
                                            onClick={() => setSelectedAssessment({
                                              type: "assignment",
                                              assignment,
                                              unitTitle: unit.title,
                                              topicTitle: topic.title
                                            })}
                                            className={`w-full p-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${isSelected
                                              ? "bg-amber-100/90 text-amber-900 border border-amber-300 shadow-2xs font-bold"
                                              : "text-slate-700 bg-amber-50/50 hover:bg-amber-100/60 border border-amber-100/80"
                                              }`}
                                          >
                                            <div className="flex items-center gap-2 truncate">
                                              <ClipboardList className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                                              <span className="truncate">{assignment.title}</span>
                                            </div>
                                            <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase shrink-0 ${isSubmitted ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                                              {isSubmitted ? "Submitted" : "Task"}
                                            </span>
                                          </button>
                                        );
                                      })}

                                    {(!topic.lessons || topic.lessons.length === 0) &&
                                      (quizzes || []).filter((q) => (q.courseId === currentCourse?.id || normalizeStr(q.subjectName) === normalizeStr(currentCourse?.title)) && isItemForTopic(q, unit.title, topic.title)).length === 0 &&
                                      (assignments || []).filter((a) => (a.courseId === currentCourse?.id || normalizeStr(a.subjectName) === normalizeStr(currentCourse?.title)) && isItemForTopic(a, unit.title, topic.title)).length === 0 && (
                                        <p className="text-[11px] text-slate-400 italic px-2 py-1">
                                          No lessons in this topic yet.
                                        </p>
                                      )}
                                  </div>
                                </div>
                              ))
                            ) : (
                              <p className="text-[11px] text-slate-400 italic p-2">
                                No topics in this unit yet.
                              </p>
                            )}

                            {/* Unit General Assessments if any */}
                            {(() => {
                              const unitQuizzes = (quizzes || []).filter((q) =>
                                (q.courseId === currentCourse?.id || normalizeStr(q.subjectName) === normalizeStr(currentCourse?.title)) &&
                                isItemForUnitOnly(q, unit, currentCourse?.units || [])
                              );
                              const unitAssignments = (assignments || []).filter((a) =>
                                (a.courseId === currentCourse?.id || normalizeStr(a.subjectName) === normalizeStr(currentCourse?.title)) &&
                                isItemForUnitOnly(a, unit, currentCourse?.units || [])
                              );

                              if (unitQuizzes.length === 0 && unitAssignments.length === 0) return null;

                              return (
                                <div className="pt-2 border-t border-slate-200/60 space-y-1">
                                  <p className="text-[10px] font-bold text-slate-400 px-2 uppercase tracking-wider">
                                    Unit Assessments &amp; Tasks
                                  </p>
                                  {unitQuizzes.map((quiz) => {
                                    const isSelected = selectedAssessment?.type === "quiz" && selectedAssessment.quiz?.id === quiz.id;
                                    const isAttempted = quiz.userAttempt?.status === "submitted" || quiz.userAttempt?.score !== undefined;
                                    return (
                                      <button
                                        key={`unit-quiz-${quiz.id}`}
                                        onClick={() => setSelectedAssessment({
                                          type: "quiz",
                                          quiz,
                                          unitTitle: unit.title,
                                          topicTitle: "Unit Assessment"
                                        })}
                                        className={`w-full p-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${isSelected
                                          ? "bg-purple-100 text-purple-900 border border-purple-300 font-bold"
                                          : "text-slate-700 bg-purple-50/50 hover:bg-purple-100/60 border border-purple-100"
                                          }`}
                                      >
                                        <div className="flex items-center gap-2 truncate">
                                          <HelpCircle className="h-3.5 w-3.5 text-purple-600 shrink-0" />
                                          <span className="truncate">{quiz.title}</span>
                                        </div>
                                        <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase shrink-0 ${isAttempted ? "bg-emerald-100 text-emerald-800" : "bg-purple-100 text-purple-800"}`}>
                                          {isAttempted ? "Done" : "Quiz"}
                                        </span>
                                      </button>
                                    );
                                  })}
                                  {unitAssignments.map((assignment) => {
                                    const isSelected = selectedAssessment?.type === "assignment" && selectedAssessment.assignment?.id === assignment.id;
                                    const isSubmitted = Boolean(assignment.mySubmission);
                                    return (
                                      <button
                                        key={`unit-asg-${assignment.id}`}
                                        onClick={() => setSelectedAssessment({
                                          type: "assignment",
                                          assignment,
                                          unitTitle: unit.title,
                                          topicTitle: "Coursework Task"
                                        })}
                                        className={`w-full p-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${isSelected
                                          ? "bg-amber-100 text-amber-900 border border-amber-300 font-bold"
                                          : "text-slate-700 bg-amber-50/50 hover:bg-amber-100/60 border border-amber-100"
                                          }`}
                                      >
                                        <div className="flex items-center gap-2 truncate">
                                          <ClipboardList className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                                          <span className="truncate">{assignment.title}</span>
                                        </div>
                                        <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase shrink-0 ${isSubmitted ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                                          {isSubmitted ? "Submitted" : "Task"}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Course-Wide Assessments (General assessments not attached to any single unit or topic) */}
                  {(() => {
                    const allUnits = currentCourse?.units || [];
                    const courseWideQuizzes = (quizzes || []).filter((q) =>
                      (q.courseId === currentCourse?.id || normalizeStr(q.subjectName) === normalizeStr(currentCourse?.title)) &&
                      !allUnits.some((u) =>
                        isItemForUnitOnly(q, u, allUnits) ||
                        (u.topics || []).some((t) => isItemForTopic(q, u.title, t.title))
                      )
                    );
                    const courseWideAssignments = (assignments || []).filter((a) =>
                      (a.courseId === currentCourse?.id || normalizeStr(a.subjectName) === normalizeStr(currentCourse?.title)) &&
                      !allUnits.some((u) =>
                        isItemForUnitOnly(a, u, allUnits) ||
                        (u.topics || []).some((t) => isItemForTopic(a, u.title, t.title))
                      )
                    );

                    if (courseWideQuizzes.length === 0 && courseWideAssignments.length === 0) return null;

                    return (
                      <div className="p-3 bg-white border border-border rounded-2xl space-y-2 shadow-2xs mt-2">
                        <p className="text-[10px] font-bold text-slate-400 px-1 uppercase tracking-wider">
                          Course-Wide Assessments &amp; Tasks
                        </p>
                        {courseWideQuizzes.map((quiz) => {
                          const isSelected = selectedAssessment?.type === "quiz" && selectedAssessment.quiz?.id === quiz.id;
                          const isAttempted = quiz.userAttempt?.status === "submitted" || quiz.userAttempt?.score !== undefined;
                          return (
                            <button
                              key={`cw-quiz-${quiz.id}`}
                              onClick={() => setSelectedAssessment({
                                type: "quiz",
                                quiz,
                                unitTitle: currentCourse?.title || "Course",
                                topicTitle: "General Assessment"
                              })}
                              className={`w-full p-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${isSelected
                                ? "bg-purple-100 text-purple-900 border border-purple-300 font-bold"
                                : "text-slate-700 bg-purple-50/50 hover:bg-purple-100/60 border border-purple-100"
                                }`}
                            >
                              <div className="flex items-center gap-2 truncate">
                                <HelpCircle className="h-3.5 w-3.5 text-purple-600 shrink-0" />
                                <span className="truncate">{quiz.title}</span>
                              </div>
                              <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase shrink-0 ${isAttempted ? "bg-emerald-100 text-emerald-800" : "bg-purple-100 text-purple-800"}`}>
                                {isAttempted ? "Done" : "Quiz"}
                              </span>
                            </button>
                          );
                        })}
                        {courseWideAssignments.map((assignment) => {
                          const isSelected = selectedAssessment?.type === "assignment" && selectedAssessment.assignment?.id === assignment.id;
                          const isSubmitted = Boolean(assignment.mySubmission);
                          return (
                            <button
                              key={`cw-asg-${assignment.id}`}
                              onClick={() => setSelectedAssessment({
                                type: "assignment",
                                assignment,
                                unitTitle: currentCourse?.title || "Course",
                                topicTitle: "General Coursework"
                              })}
                              className={`w-full p-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${isSelected
                                ? "bg-amber-100 text-amber-900 border border-amber-300 font-bold"
                                : "text-slate-700 bg-amber-50/50 hover:bg-amber-100/60 border border-amber-100"
                                }`}
                            >
                              <div className="flex items-center gap-2 truncate">
                                <ClipboardList className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                                <span className="truncate">{assignment.title}</span>
                              </div>
                              <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase shrink-0 ${isSubmitted ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                                {isSubmitted ? "Submitted" : "Task"}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-slate-500 bg-white rounded-2xl border border-dashed border-border">
                  No syllabus units published by the tutor yet.
                </div>
              )}
            </div>

            {/* Right: Rich Lesson Viewer (8 Cols) */}
            <div className="lg:col-span-8">
              {selectedAssessment ? (
                selectedAssessment.type === "quiz" && selectedAssessment.quiz ? (
                  /* INLINE COURSE QUIZ DETAILS PANEL */
                  <Card className="border-border bg-white shadow-xs overflow-hidden">
                    <CardHeader className="p-6 border-b border-border bg-background">
                      <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                        <span className="text-slate-500 font-medium">
                          {(() => {
                            const q = selectedAssessment.quiz;
                            if (q.topicName && q.topicName.includes("•")) {
                              return q.topicName;
                            }
                            const u = selectedAssessment.unitTitle || currentCourse?.title || "Course";
                            const t = q.topicName || selectedAssessment.topicTitle || "Quiz";
                            return `${u} • ${t}`;
                          })()}
                        </span>
                        <Badge variant="outline" className="text-xs font-bold bg-purple-50 text-purple-700 border-purple-200 flex items-center gap-1.5">
                          <HelpCircle className="h-3.5 w-3.5 text-purple-600" />
                          Interactive Unit Quiz
                        </Badge>
                      </div>

                      <CardTitle className="text-xl sm:text-2xl font-black text-foreground mt-2">
                        {selectedAssessment.quiz.title}
                      </CardTitle>
                    </CardHeader>

                    <CardContent className="p-6 space-y-6">
                      {/* Stat Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3.5 rounded-2xl bg-background border border-slate-200 text-center">
                          <p className="text-[10px] font-black uppercase text-black">Questions</p>
                          <p className="text-base font-black text-black mt-0.5">
                            {selectedAssessment.quiz.questions?.length || selectedAssessment.quiz.totalQuestions || 0} Qs
                          </p>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-background border border-slate-200 text-center">
                          <p className="text-[10px] font-black uppercase text-black">Time Allowed</p>
                          <p className="text-base font-black text-black mt-0.5">
                            {selectedAssessment.quiz.durationMinutes || 15} Mins
                          </p>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-background border border-slate-200 text-center">
                          <p className="text-[10px] font-black uppercase text-black">Total Marks</p>
                          <p className="text-base font-black text-black mt-0.5">
                            {selectedAssessment.quiz.totalMarks || 100} Pts
                          </p>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-background border border-slate-200 text-center flex flex-col items-center justify-center">
                          <div className="flex items-center gap-1.5 text-black mb-1">
                            <Calendar className="h-3.5 w-3.5 text-black" />
                            <span className="text-[11px] font-black uppercase tracking-wider text-black">Deadline</span>
                          </div>
                          {(() => {
                            const formatted = formatDisplayDateTime(selectedAssessment.quiz.dueDate);
                            return (
                              <div className="flex flex-col items-center">
                                <span className="text-sm font-black text-black">
                                  {formatted.date}
                                </span>
                                {formatted.time && (
                                  <span className="text-xs font-bold text-black flex items-center gap-1 mt-0.5">
                                    <Clock className="h-3 w-3 text-black" />
                                    {formatted.time}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {/* Instructions Card */}
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Quiz Instructions:</h4>
                        <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                          {selectedAssessment.quiz.instructions || "Please complete all multiple choice and short questions before the timer expires. Your score will be recorded automatically."}
                        </p>
                      </div>

                      {/* User attempt result if completed */}
                      {selectedAssessment.quiz.userAttempt?.score !== undefined && (
                        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2.5">
                            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                            <div>
                              <p className="font-bold text-emerald-900">Quiz Completed</p>
                              <p className="text-emerald-700">
                                Your Score: {selectedAssessment.quiz.userAttempt.score} / {selectedAssessment.quiz.totalMarks || 100}
                              </p>
                            </div>
                          </div>
                          <Badge className="bg-emerald-600 text-white font-bold text-xs">
                            Submitted
                          </Badge>
                        </div>
                      )}

                      {/* Action buttons */}
                      <div className="pt-2 flex items-center justify-between gap-3 flex-wrap border-t border-slate-100">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedAssessment(null)}
                          className="text-xs font-bold gap-1.5 rounded-xl border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          <span>Back to Lessons</span>
                        </Button>

                        <Button
                          size="sm"
                          onClick={() => setCurrentView("quizzes")}
                          className="bg-primary hover:bg-primary-hover text-white text-xs font-bold gap-2 px-5 py-2 rounded-xl shadow-xs cursor-pointer"
                        >
                          <span>🚀 Open in Quiz Portal &amp; Take Quiz</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ) : selectedAssessment.type === "assignment" && selectedAssessment.assignment ? (
                  /* INLINE COURSE ASSIGNMENT DETAILS PANEL */
                  <Card className="border-border bg-white shadow-xs overflow-hidden">
                    <CardHeader className="p-6 border-b border-border bg-background">
                      <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                        <span className="text-slate-500 font-medium">
                          {(() => {
                            const asg = selectedAssessment.assignment;
                            if (asg.topicName && asg.topicName.includes("•")) {
                              return asg.topicName;
                            }
                            const u = selectedAssessment.unitTitle || currentCourse?.title || "Course";
                            const t = asg.topicName || selectedAssessment.topicTitle || "Task";
                            return `${u} • ${t}`;
                          })()}
                        </span>
                        <Badge variant="outline" className="text-xs font-bold bg-amber-50 text-amber-700 border-amber-200 flex items-center gap-1.5">
                          <ClipboardList className="h-3.5 w-3.5 text-amber-600" />
                          Coursework Assignment
                        </Badge>
                      </div>

                      <CardTitle className="text-xl sm:text-2xl font-black text-foreground mt-2">
                        {selectedAssessment.assignment.title}
                      </CardTitle>
                    </CardHeader>

                    <CardContent className="p-6 space-y-6">
                      {/* Stat Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="p-3.5 rounded-2xl bg-background border border-slate-200 text-center flex flex-col items-center justify-center min-h-[75px]">
                          <div className="flex items-center gap-1.5 text-black mb-1">
                            <Calendar className="h-3.5 w-3.5 text-black" />
                            <span className="text-[11px] font-black uppercase tracking-wider text-black">Due Date</span>
                          </div>
                          {(() => {
                            const formatted = formatDisplayDateTime(selectedAssessment.assignment.dueDate);
                            return (
                              <div className="flex flex-col items-center">
                                <span className="text-sm font-black text-black">
                                  {formatted.date}
                                </span>
                                {formatted.time && (
                                  <span className="text-xs font-bold text-black flex items-center gap-1 mt-0.5">
                                    <Clock className="h-3 w-3 text-black" />
                                    {formatted.time}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                        <div className="p-3.5 rounded-2xl bg-background border border-slate-200 text-center flex flex-col items-center justify-center min-h-[75px]">
                          <div className="flex items-center gap-1.5 text-black mb-1">
                            <BookOpen className="h-3.5 w-3.5 text-black" />
                            <span className="text-[11px] font-black uppercase tracking-wider text-black">Target Topic</span>
                          </div>
                          <p className="text-xs font-bold text-black max-w-full px-2 truncate" title={selectedAssessment.assignment.topicName || currentCourse?.title}>
                            {selectedAssessment.assignment.topicName || currentCourse?.title}
                          </p>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-background border border-slate-200 text-center flex flex-col items-center justify-center min-h-[75px]">
                          <div className="flex items-center gap-1.5 text-black mb-1">
                            <CheckSquare className="h-3.5 w-3.5 text-black" />
                            <span className="text-[11px] font-black uppercase tracking-wider text-black">Status</span>
                          </div>
                          <span className={`inline-flex items-center gap-1 px-3 py-0.5 rounded-full text-xs font-bold ${selectedAssessment.assignment.mySubmission
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                            }`}>
                            {selectedAssessment.assignment.mySubmission ? "Submitted ✓" : "Pending Submission"}
                          </span>
                        </div>
                      </div>

                      {/* Instructions */}
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Assignment Instructions:</h4>
                        <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                          {selectedAssessment.assignment.instructions || "Please complete the assignment according to your syllabus requirements and submit your solution."}
                        </p>
                      </div>

                      {/* Attached Handout if any */}
                      {selectedAssessment.assignment.attachmentName && (
                        <div className="p-3.5 rounded-xl bg-background border border-border flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2">
                            <FileUp className="h-4 w-4 text-primary" />
                            <span className="font-bold text-slate-800">{selectedAssessment.assignment.attachmentName}</span>
                          </div>
                          <Badge variant="outline" className="text-[10px] text-slate-500 font-mono">
                            Assignment Handout
                          </Badge>
                        </div>
                      )}

                      {/* Submission status */}
                      {selectedAssessment.assignment.mySubmission ? (
                        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2.5">
                            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                            <div>
                              <p className="font-bold text-emerald-900">Your Submission Received</p>
                              <p className="text-emerald-700 text-[11px]">
                                Submitted on {String(selectedAssessment.assignment.mySubmission.submittedAt || "Course Record")}
                              </p>
                            </div>
                          </div>
                          <Badge className="bg-emerald-600 text-white font-bold text-xs">
                            Submitted
                          </Badge>
                        </div>
                      ) : (
                        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2.5">
                            <Clock className="h-5 w-5 text-amber-600 shrink-0" />
                            <div>
                              <p className="font-bold text-amber-900">Submission Pending</p>
                              <p className="text-amber-700 text-[11px]">
                                Complete this coursework and upload your document.
                              </p>
                            </div>
                          </div>
                          <Badge variant="outline" className="bg-white text-amber-800 border-amber-300 font-bold text-xs">
                            Due Soon
                          </Badge>
                        </div>
                      )}

                      {/* Action buttons */}
                      <div className="pt-2 flex items-center justify-between gap-3 flex-wrap border-t border-slate-100">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedAssessment(null)}
                          className="text-xs font-bold gap-1.5 rounded-xl border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          <span>Back to Lessons</span>
                        </Button>

                        <Button
                          size="sm"
                          onClick={() => setCurrentView("assignments")}
                          className="bg-primary hover:bg-primary-hover text-white text-xs font-bold gap-2 px-5 py-2 rounded-xl shadow-xs cursor-pointer"
                        >
                          <span>✍️ Open in Assignments &amp; Submit</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ) : null
              ) : activeLesson ? (
                <Card className="border-border bg-white shadow-xs overflow-hidden">
                  <CardHeader className="p-4 sm:p-6 border-b border-border bg-background">
                    <span className="text-[11px] sm:text-xs text-slate-500 font-medium leading-snug block">
                      {activeUnitTitle} &bull; {activeTopicTitle}
                    </span>

                    <div className="flex flex-wrap items-center justify-between gap-2.5 mt-1.5">
                      <CardTitle className="text-xl sm:text-2xl font-black text-foreground leading-tight min-w-0">
                        {activeLesson.title}
                      </CardTitle>

                      <div className="flex items-center gap-2 shrink-0">
                        {isCompleted ? (
                          <button
                            type="button"
                            onClick={() => handleToggleComplete(activeLesson.id)}
                            className="inline-flex items-center h-6 px-2 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 border border-emerald-300 text-[10px] font-bold gap-1 shadow-2xs cursor-pointer rounded-md transition-all whitespace-nowrap"
                            title="Click to mark as incomplete"
                          >
                            <CheckCircle2 className="h-3 w-3 text-emerald-700 shrink-0" />
                            <span>Completed</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleToggleComplete(activeLesson.id)}
                            className="inline-flex items-center h-6 px-2 bg-primary hover:bg-primary-hover text-white text-[10px] font-bold gap-1 shadow-2xs cursor-pointer rounded-md transition-all whitespace-nowrap"
                          >
                            <Check className="h-3 w-3 shrink-0" />
                            <span>Mark Complete</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Format Switcher Tabs: ONLY show formats that the tutor actually provided */}
                    {availableTabsCount > 1 ? (
                      <div className="flex items-center gap-2 pt-3.5 overflow-x-auto scrollbar-none">
                        {hasText && (
                          <button
                            onClick={() => setActiveTab("text")}
                            className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${activeTab === "text"
                              ? "bg-primary text-white shadow-2xs"
                              : "bg-border text-slate-600 hover:bg-border"
                              }`}
                          >
                            <FileText className="h-3.5 w-3.5 shrink-0" />
                            <span>Interactive Theory</span>
                          </button>
                        )}

                        {hasPdf && isFeatureEnabled("sub_syllabus_digital_books") && (
                          <button
                            onClick={() => setActiveTab("pdf")}
                            className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${activeTab === "pdf"
                              ? "bg-primary text-white shadow-2xs"
                              : "bg-border text-slate-600 hover:bg-border"
                              }`}
                          >
                            <FileUp className="h-3.5 w-3.5 shrink-0" />
                            <span>PDF &amp; Worksheets</span>
                          </button>
                        )}

                        {hasSlides && (
                          <button
                            onClick={() => setActiveTab("slides")}
                            className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${activeTab === "slides"
                              ? "bg-primary text-white shadow-2xs"
                              : "bg-border text-slate-600 hover:bg-border"
                              }`}
                          >
                            <Presentation className="h-3.5 w-3.5 shrink-0" />
                            <span>Classroom Slides</span>
                          </button>
                        )}

                        {hasVideo && isFeatureEnabled("sub_syllabus_video") && (
                          <button
                            onClick={() => setActiveTab("video")}
                            className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${activeTab === "video"
                              ? "bg-primary text-white shadow-2xs"
                              : "bg-border text-slate-600 hover:bg-border"
                              }`}
                          >
                            <PlayCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>Video Lecture</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="pt-3">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-primary-soft text-primary border border-primary-soft-border">
                          {hasPdf && <><FileUp className="h-3.5 w-3.5" /> PDF Coursework &amp; Study Material</>}
                          {hasVideo && <><PlayCircle className="h-3.5 w-3.5" /> Video Lecture</>}
                          {hasSlides && <><Presentation className="h-3.5 w-3.5" /> Slide Deck Presentation</>}
                          {hasText && <><FileText className="h-3.5 w-3.5" /> Theory Lecture Notes</>}
                        </span>
                      </div>
                    )}
                  </CardHeader>

                  <CardContent className="p-4 sm:p-6 space-y-4 sm:space-y-6">
                    {/* Content View Modes */}
                    {activeTab === "text" && (
                      <div className="prose max-w-none text-slate-700 leading-relaxed text-sm whitespace-pre-line font-sans">
                        {activeLesson.contentBody || activeLesson.description || "Lesson content will appear here."}
                      </div>
                    )}

                    {activeTab === "pdf" && isFeatureEnabled("sub_syllabus_digital_books") && (
                      <div className="rounded-2xl border border-primary-soft-border bg-background p-3 sm:p-5 space-y-3 sm:space-y-4">
                        {activeLesson.attachments && activeLesson.attachments.some((a) => a.type === "PDF" || a.name?.toLowerCase().endsWith(".pdf")) ? (
                          activeLesson.attachments
                            .filter((a) => a.type === "PDF" || a.name?.toLowerCase().endsWith(".pdf"))
                            .map((att, idx) => (
                              <div
                                key={idx}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-3.5 sm:p-4 rounded-xl bg-white border border-border shadow-xs"
                              >
                                <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                                  <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary shrink-0">
                                    <FileUp className="h-5 w-5 sm:h-6 sm:w-6" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <h4 className="text-sm font-bold text-foreground leading-snug break-words">
                                      {att.name}
                                    </h4>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                      Official Handout &bull; {att.size || "PDF Document"}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                                  {att.fileAssetId ? (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          const res = await api.files.presignDownload(att.fileAssetId!);
                                          if (res?.downloadUrl) {
                                            window.open(res.downloadUrl, "_blank", "noopener,noreferrer");
                                          }
                                        } catch (err) {
                                          addToast({
                                            type: "error",
                                            title: "Download Unavailable",
                                            message: err instanceof Error ? err.message : "Could not download lesson PDF.",
                                          });
                                        }
                                      }}
                                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0d5c4d] hover:bg-[#083e34] text-white font-bold text-xs transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                                    >
                                      <Download className="h-3.5 w-3.5 shrink-0" />
                                      <span>Download PDF</span>
                                    </button>
                                  ) : att.url ? (
                                    <a
                                      href={att.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                                    >
                                      <Download className="h-3.5 w-3.5 shrink-0" />
                                      <span>Download PDF</span>
                                    </a>
                                  ) : (
                                    <span className="text-xs text-slate-400">Attached</span>
                                  )}
                                </div>
                              </div>
                            ))
                        ) : (
                          <div className="p-5 text-center text-xs text-slate-500 bg-white rounded-xl border border-border">
                            No PDF handout uploaded for this lesson yet.
                          </div>
                        )}

                        {/* Interactive Reader / Excerpt Container */}
                        <div className="p-4 sm:p-5 rounded-xl bg-white border border-border space-y-2.5 sm:space-y-3">
                          <div className="flex items-center justify-between text-xs text-slate-500 border-b border-slate-100 pb-2">
                            <span className="font-semibold uppercase tracking-wider text-[11px] text-primary">
                              Lesson Content / Summary
                            </span>
                          </div>
                          <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                            {activeLesson.contentBody || activeLesson.description || "Course study notes and worked problems for this lesson."}
                          </div>
                        </div>
                      </div>
                    )}

                    {activeTab === "slides" && (
                      <div className="space-y-4">
                        {/* If slides attachment is a PDF */}
                        {slidesAttachment && (slidesAttachment.name?.toLowerCase().endsWith(".pdf") || slidesAttachment.type === "PDF") ? (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-purple-50/60 border border-purple-200/80 text-xs">
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <Presentation className="h-4 w-4 text-purple-600 shrink-0" />
                                <span className="font-bold text-slate-800 truncate" title={slidesAttachment.name}>{slidesAttachment.name}</span>
                                <span className="text-[10px] text-slate-500 font-mono shrink-0">({slidesAttachment.size || "PDF Slides"})</span>
                              </div>
                              {slidesAttachment.url && (
                                <a
                                  href={slidesAttachment.url}
                                  download={slidesAttachment.name}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white font-bold text-xs transition-colors shadow-2xs cursor-pointer shrink-0 whitespace-nowrap"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  <span>Download Slides</span>
                                </a>
                              )}
                            </div>
                            {slidesAttachment.url && (
                              <div className="w-full h-[620px] rounded-2xl overflow-hidden border border-primary-soft-border bg-slate-100 shadow-xs">
                                <iframe
                                  src={slidesAttachment.url}
                                  className="w-full h-full border-0"
                                  title={slidesAttachment.name || "Presentation Deck"}
                                />
                              </div>
                            )}
                          </div>
                        ) : slidesAttachment ? (
                          /* If slides attachment is PPTX / PPT */
                          <div className="space-y-4">
                            {/* PowerPoint Presentation Header Banner */}
                            <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-purple-50 via-white to-purple-50/30 border border-purple-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                                <div className="h-12 w-12 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0 shadow-2xs">
                                  <Presentation className="h-6 w-6" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                                    <h4 className="text-sm font-bold text-slate-900 truncate" title={slidesAttachment.name}>
                                      {slidesAttachment.name}
                                    </h4>
                                    <Badge variant="outline" className="text-[10px] font-bold text-purple-700 bg-purple-50 border-purple-200 shrink-0 whitespace-nowrap">
                                      PowerPoint Presentation
                                    </Badge>
                                  </div>
                                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                                    Official Lecture Slide Deck &bull; {slidesAttachment.size || "Presentation File"}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
                                {slidesAttachment.url && (
                                  <a
                                    href={slidesAttachment.url}
                                    download={slidesAttachment.name}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-2xs transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                                  >
                                    <Download className="h-4 w-4" />
                                    <span>Download Slide Deck</span>
                                  </a>
                                )}
                                {slidesAttachment.url && slidesAttachment.url.startsWith("http") && !slidesAttachment.url.includes("localhost") && (
                                  <a
                                    href={`https://view.officeapps.live.com/op/view.aspx?src=${encodeURIComponent(slidesAttachment.url)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-purple-300 bg-white hover:bg-purple-50 text-purple-700 font-bold text-xs transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                    <span>Open in Office Viewer</span>
                                  </a>
                                )}
                              </div>
                            </div>

                            {/* Public Office Online iframe if applicable */}
                            {slidesAttachment.url && slidesAttachment.url.startsWith("https://") && !slidesAttachment.url.includes("localhost") && (
                              <div className="w-full h-[580px] rounded-2xl overflow-hidden border border-purple-200 shadow-sm bg-white">
                                <iframe
                                  src={`https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(slidesAttachment.url)}`}
                                  className="w-full h-full border-0"
                                  title={slidesAttachment.name}
                                />
                              </div>
                            )}

                            {/* Presentation Topic & Lecture Summary */}
                            <div className="p-5 rounded-2xl bg-white border border-border space-y-3">
                              <div className="flex items-center justify-between text-xs text-slate-500 border-b border-slate-100 pb-2">
                                <span className="font-semibold uppercase tracking-wider text-[11px] text-primary">
                                  Slide Topics &amp; Lecture Highlights
                                </span>
                                <span className="text-slate-400">Tutor: {currentCourse?.teacherName || "Tutor"}</span>
                              </div>
                              <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                                {activeLesson.description || activeLesson.contentBody || "Download the attached slide deck above to follow along with the classroom presentation."}
                              </p>
                            </div>
                          </div>
                        ) : (
                          /* Fallback presentation card if no file attached */
                          <div className="p-6 text-center text-xs text-slate-500 bg-white rounded-xl border border-border">
                            No presentation slide deck uploaded for this lesson yet.
                          </div>
                        )}
                      </div>
                    )}

                    {activeTab === "video" && isFeatureEnabled("sub_syllabus_video") && (
                      <div className="space-y-4">
                        {directVideoUrl ? (
                          /* Direct HTML5 Video Player for tutor's uploaded video */
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-3 text-xs px-1 min-w-0">
                              <span className="font-bold text-slate-800 flex items-center gap-1.5 min-w-0 truncate">
                                <PlayCircle className="h-4 w-4 text-blue-600 shrink-0" />
                                <span className="truncate" title={videoAttachment?.name || "Uploaded Lecture Recording"}>
                                  {videoAttachment?.name || "Uploaded Lecture Recording"}
                                </span>
                              </span>
                              {videoAttachment?.url && (
                                <a
                                  href={videoAttachment.url}
                                  download={videoAttachment.name || "lecture_video.mp4"}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white font-bold text-xs transition-colors shadow-2xs cursor-pointer shrink-0 whitespace-nowrap"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  <span>Download Video</span>
                                </a>
                              )}
                            </div>
                            <div className="w-full aspect-video rounded-2xl overflow-hidden border border-primary-soft-border bg-black shadow-md flex items-center justify-center">
                              <video
                                controls
                                playsInline
                                className="w-full h-full object-contain"
                                src={directVideoUrl}
                              >
                                Your browser does not support HTML5 video playback.
                              </video>
                            </div>
                          </div>
                        ) : embedVideoUrl ? (
                          /* YouTube or Vimeo Embed Player when tutor provided a stream URL */
                          <div className="space-y-3">
                            <div className="flex items-center justify-between text-xs px-1">
                              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                                <PlayCircle className="h-4 w-4 text-rose-600" />
                                Video Lecture Stream
                              </span>
                              {activeLesson.videoDuration && (
                                <span className="text-[11px] text-slate-500 font-mono">
                                  Duration: {activeLesson.videoDuration}
                                </span>
                              )}
                            </div>
                            <div className="w-full aspect-video rounded-2xl overflow-hidden border border-primary-soft-border bg-black shadow-md">
                              <iframe
                                src={embedVideoUrl}
                                className="w-full h-full border-0"
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                allowFullScreen
                                title={activeLesson.title}
                              />
                            </div>
                          </div>
                        ) : videoSourceUrl ? (
                          /* Other External Video Link */
                          <div className="w-full aspect-video rounded-2xl overflow-hidden border border-primary-soft-border bg-slate-900 shadow-md flex flex-col items-center justify-center p-6 text-white text-center space-y-4">
                            <div className="h-16 w-16 rounded-full bg-accent flex items-center justify-center text-slate-950 shadow-lg">
                              <PlayCircle className="h-10 w-10 text-slate-950 fill-current" />
                            </div>
                            <div className="max-w-md space-y-1">
                              <p className="font-bold text-sm text-white">External Video Lecture Recording</p>
                              <p className="text-xs text-slate-300">Click below to open the video lecture stream</p>
                            </div>
                            <a
                              href={videoSourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs transition-colors shadow-xs cursor-pointer"
                            >
                              <ExternalLink className="h-4 w-4" />
                              <span>Open Lecture Video</span>
                            </a>
                          </div>
                        ) : (
                          <div className="h-48 rounded-xl bg-border border border-dashed border-primary-soft-border flex flex-col items-center justify-center text-slate-400 p-6 space-y-2">
                            <PlayCircle className="h-10 w-10 text-slate-300" />
                            <p className="text-xs font-semibold text-slate-600">No Video Recording Available</p>
                            <p className="text-[11px] text-slate-400">The tutor has not uploaded a video recording for this lesson yet.</p>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600 bg-white p-3.5 rounded-xl border border-border">
                          <span className="font-medium">
                            Tutor: {currentCourse?.teacherName || "Tutor"}
                          </span>
                          {videoSourceUrl && (
                            <a
                              href={videoSourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary-soft hover:bg-primary-soft-border text-primary font-bold border border-primary-soft-border transition-colors"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>Open Video in New Tab</span>
                            </a>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Attachments */}
                    {activeLesson.attachments && activeLesson.attachments.length > 0 && (
                      <div className="mt-4 pt-4 border-t border-border space-y-2">
                        <p className="text-xs font-extrabold text-foreground uppercase tracking-wider">
                          Attached Resources &amp; Study Materials:
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {activeLesson.attachments.map((att, i) => {
                            const isPdf = att.type === "PDF" || att.name?.toLowerCase().endsWith(".pdf");
                            const isPpt = att.name?.toLowerCase().match(/\.(pptx|ppt)$/i) || att.type?.toLowerCase().includes("presentation");
                            const isVid = att.name?.toLowerCase().match(/\.(mp4|webm|mov|mkv)$/i) || att.type?.toLowerCase().includes("video");

                            return (
                              <div
                                key={i}
                                className="flex items-center justify-between p-3 rounded-xl bg-background border border-border text-xs"
                              >
                                <div className="flex items-center gap-2 text-slate-800 font-medium">
                                  {isPdf ? (
                                    <FileUp className="h-4 w-4 text-rose-500 shrink-0" />
                                  ) : isPpt ? (
                                    <Presentation className="h-4 w-4 text-purple-600 shrink-0" />
                                  ) : isVid ? (
                                    <PlayCircle className="h-4 w-4 text-blue-500 shrink-0" />
                                  ) : (
                                    <FileText className="h-4 w-4 text-primary shrink-0" />
                                  )}
                                  <span className="truncate max-w-[200px]">{att.name}</span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-[10px] text-slate-500 font-mono font-bold">
                                    {att.size}
                                  </span>
                                  {att.url && (
                                    <a
                                      href={att.url}
                                      download={att.name}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-primary hover:text-primary-hover p-1 cursor-pointer"
                                    >
                                      <Download className="h-3.5 w-3.5" />
                                    </a>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Bottom Syllabus Progression Bar */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-4 sm:pt-6 border-t border-border">
                      {prevItem ? (
                        <button
                          type="button"
                          onClick={() => setSelectedLessonId(prevItem.lesson.id)}
                          className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border border-border bg-background hover:bg-primary-soft text-left text-xs font-bold text-slate-700 hover:text-primary transition-colors cursor-pointer min-w-0"
                        >
                          <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <div className="min-w-0 flex-1">
                            <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 leading-none">
                              Previous
                            </span>
                            <span className="block truncate mt-0.5 leading-snug">
                              {prevItem.lesson.title}
                            </span>
                          </div>
                        </button>
                      ) : (
                        <div className="hidden sm:block" />
                      )}

                      {nextItem && (
                        <button
                          type="button"
                          onClick={() => setSelectedLessonId(nextItem.lesson.id)}
                          className="w-full flex items-center justify-end gap-2 px-3 py-2.5 rounded-xl border border-primary-soft-border bg-primary-soft/70 hover:bg-primary-soft text-right text-xs font-bold text-primary hover:text-primary-hover transition-colors cursor-pointer min-w-0"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="block text-[10px] font-semibold uppercase tracking-wider text-primary/70 leading-none">
                              Next Lesson
                            </span>
                            <span className="block truncate mt-0.5 leading-snug">
                              {nextItem.lesson.title}
                            </span>
                          </div>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                        </button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <div className="p-12 text-center text-slate-400 border border-dashed border-border rounded-2xl bg-white">
                  Select a lesson from the syllabus on the left to begin learning.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Self-Enroll in Course Modal */}
      <Modal
        isOpen={isEnrollModalOpen}
        onClose={() => setIsEnrollModalOpen(false)}
        title="Enroll in Available Courses"
      >
        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          <p className="text-xs text-slate-500">
            Browse through courses offered across your institution and self-enroll to access curriculum lessons, syllabus units, and handouts.
          </p>

          <input
            type="text"
            placeholder="Search courses by title or code..."
            aria-label="Search courses by title or code"
            value={catalogSearch}
            onChange={(e) => setCatalogSearch(e.target.value)}
            className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />

          <div className="space-y-3">
            {isLoadingCatalog ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Loading available course catalog...
              </div>
            ) : catalogError ? (
              <div className="p-6 text-center text-xs text-rose-600 bg-rose-50/60 border border-rose-200 rounded-xl space-y-2">
                <p>{catalogError}</p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void fetchCatalogPage({ search: catalogSearch, cursor: null, append: false })}
                  className="text-xs font-bold cursor-pointer"
                >
                  Retry
                </Button>
              </div>
            ) : allCatalogCourses.length > 0 ? (
              <>
                {allCatalogCourses.map((catalogCourse) => {
                  const isAlreadyEnrolled = enrolledCourses.some(
                    (c) => c.id === catalogCourse.id || c.code === catalogCourse.code
                  );

                  return (
                    <div
                      key={catalogCourse.id}
                      className="p-4 rounded-2xl border border-border bg-background hover:bg-white flex items-center justify-between gap-4 transition-all"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-primary-soft text-primary font-mono font-bold text-[11px] border border-primary-soft-border">
                            {catalogCourse.code}
                          </span>
                          <h4 className="text-sm font-black text-foreground">{catalogCourse.title}</h4>
                        </div>
                        <p className="text-xs text-slate-500 line-clamp-1">
                          Tutor:{" "}
                          {catalogCourse.teacher?.user
                            ? `${catalogCourse.teacher.user.firstName} ${catalogCourse.teacher.user.lastName}`
                            : "Faculty Member"}
                        </p>
                      </div>

                      <Button
                        size="sm"
                        disabled={isAlreadyEnrolled || isEnrollingId === catalogCourse.id}
                        onClick={() => handleEnrollCourse(catalogCourse.id)}
                        className={`text-xs font-bold rounded-xl h-8.5 px-3.5 shrink-0 ${isAlreadyEnrolled
                          ? "bg-slate-100 text-slate-400 border border-slate-200"
                          : "bg-primary hover:bg-primary-hover text-white cursor-pointer"
                          }`}
                      >
                        {isEnrollingId === catalogCourse.id
                          ? "Enrolling..."
                          : isAlreadyEnrolled
                            ? "Enrolled ✓"
                            : "Enroll Now"}
                      </Button>
                    </div>
                  );
                })}
                {catalogHasMore && (
                  <div className="pt-2 flex justify-center">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isLoadingMoreCatalog}
                      onClick={handleLoadMoreCatalogCourses}
                      className="border-primary-soft-border text-primary hover:bg-primary-soft text-xs font-bold rounded-xl cursor-pointer"
                    >
                      {isLoadingMoreCatalog ? "Loading more courses..." : "Load More Courses"}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <div className="p-8 text-center text-xs text-slate-400">
                {catalogSearch
                  ? `No courses matched "${catalogSearch}".`
                  : "No available courses found."}
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* 1-on-1 Chat with Course Instructor */}
      {isChatWithInstructorOpen && currentCourse && (
        <TutorStudentChatModal
          isOpen={isChatWithInstructorOpen}
          onClose={() => setIsChatWithInstructorOpen(false)}
          teacher={{
            id: currentCourse.teacherId || "assigned_instructor",
            name: currentCourse.teacherName || "Assigned Tutor",
            title: "Course Tutor",
            subject: currentCourse.title,
            avatarColor: "bg-primary",
            initials: (currentCourse.teacherName || "TU").substring(0, 2).toUpperCase(),
            avatarUrl: currentCourse.teacherAvatarUrl || null
          }}
          student={{
            id: currentUser?.id || authUser?.id || "student_user",
            name: currentUser?.name || authUser?.name || "Student",
            grade: currentUser?.grade || "Student",
            avatarColor: "bg-emerald-700",
            initials: ((currentUser?.name || authUser?.name || "ST")).substring(0, 2).toUpperCase(),
            avatarUrl: authUser?.avatarUrl || currentUser?.avatar || null
          }}
          isEnrolled={true}
          currentUserRole="student"
          packageName={`Enrolled in ${currentCourse.title}`}
        />
      )}
    </div>
  );
}
