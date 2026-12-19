"use client";

import React, { useState, useMemo, useEffect } from "react";
import Image from "next/image";
import { useApp } from "@/context/AppContext";
import { LibraryResource, LibraryResourceType } from "@/types/lms";
import { api, API_BASE_URL } from "@/lib/api";
import { useStudentMyPackagesQuery } from "@/hooks/useStudentQueries";
import { downloadResourceDocument, generateResourcePdfBytes, extractPdfPageCount } from "@/lib/resourceDownload";
import {
  Library,
  BookOpen,
  FileText,
  Search,
  Bookmark,
  Download,
  Eye,
  Plus,
  Sparkles,
  Clock,
  CheckCircle2,
  AlertCircle,
  FileCheck,
  Trash2,
  Edit3,
  Globe,
  Lock,
  Grid,
  List,
  ChevronRight,
  ChevronLeft,
  X,
  ZoomIn,
  ZoomOut,
  Sun,
  Moon,
  Coffee,
  Check,
  UploadCloud,
  Layers,
  GraduationCap,
  Award,
  Play,
  Pause,
  RotateCcw,
  ExternalLink
} from "lucide-react";
import { CustomSelect } from "@/components/ui/custom-select";

interface StudentPackageSub {
  status?: string;
  packageId?: string;
  package?: {
    id?: string;
    teacherId?: string;
  };
}

interface BackendLibraryItem {
  id: string;
  title: string;
  description?: string;
  resourceType?: string;
  subject: string;
  author?: string;
  teacherId?: string;
  isOwner?: boolean;
  topic?: string;
  category?: string;
  coverImage?: string;
  fileUrl?: string;
  fileType?: string;
  fileSize?: string;
  pageCount?: number;
  createdAt?: string;
  status?: LibraryResource["status"];
  visibility?: LibraryResource["visibility"];
  packageId?: string;
  packageName?: string;
  isLocked?: boolean;
  year?: number;
  medium?: LibraryResource["medium"];
  examType?: LibraryResource["examType"];
  paperPart?: LibraryResource["paperPart"];
  hasMarkingScheme?: boolean;
  markingSchemeUrl?: string;
  markingSchemeNotes?: string;
  timeAllowedMinutes?: number;
  allowDownload?: boolean;
  downloadsCount?: number;
  viewsCount?: number;
  rating?: number;
  featured?: boolean;
}

interface TutorPackageOption {
  id: string;
  title: string;
  price?: number;
  monthlyFeeLkr?: number;
  subject?: string;
}

// Comprehensive list of exam years for past papers (2027 down to 2000)
const EXAM_YEARS: number[] = Array.from({ length: 2027 - 1999 }, (_, i) => 2027 - i);

interface LibraryViewsProps {
  initialTab?: "all" | "past_papers" | "tutes" | "books" | "saved" | "manage";
}

export function LibraryViews({ initialTab = "all" }: LibraryViewsProps) {
  const {
    currentRole,
    currentUser,
    authUser,
    libraryResources,
    savedResourceIds,
    toggleSaveResource,
    createLibraryResource,
    updateLibraryResource,
    deleteLibraryResource,
    recordResourceView,
    recordResourceDownload,
    t,
    addToast
  } = useApp();

  // Active library navigation tab
  const [activeTab, setActiveTab] = useState<"all" | "past_papers" | "tutes" | "books" | "saved" | "manage">(initialTab);

  useEffect(() => {
    let cancelled = false;
    if (initialTab) {
      Promise.resolve().then(() => {
        if (!cancelled) {
          setActiveTab(initialTab);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [initialTab]);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSubject, setSelectedSubject] = useState<string>("all");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedType, setSelectedType] = useState<"all" | "book" | "tute" | "past_paper">("all");
  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [selectedMedium, setSelectedMedium] = useState<string>("all");
  const [selectedExamType, setSelectedExamType] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"recent" | "popular" | "rating" | "title">("recent");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const handleTabSelect = (tab: "all" | "past_papers" | "tutes" | "books" | "saved" | "manage") => {
    setActiveTab(tab);
    setSelectedType("all");
    setSelectedYear("all");
    setSelectedMedium("all");
    setSelectedExamType("all");
  };

  // Modals & Viewers
  const [selectedBook, setSelectedBook] = useState<LibraryResource | null>(null);
  const [selectedTute, setSelectedTute] = useState<LibraryResource | null>(null);
  const [selectedPastPaper, setSelectedPastPaper] = useState<LibraryResource | null>(null);
  const [detectedPastPaperPages, setDetectedPastPaperPages] = useState<number | null>(null);
  const [pastPaperTab, setPastPaperTab] = useState<"question_paper" | "marking_scheme" | "timed_practice">("question_paper");
  const [practiceTimeRemaining, setPracticeTimeRemaining] = useState<number>(10800); // 3 Hours
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(false);
  const [activeReaderResource, setActiveReaderResource] = useState<LibraryResource | null>(null);
  const [activeViewerResource, setActiveViewerResource] = useState<LibraryResource | null>(null);

  // Dynamic real page count detection for past paper modal
  useEffect(() => {
    let isSubscribed = true;
    if (!selectedPastPaper) {
      Promise.resolve().then(() => {
        if (isSubscribed) setDetectedPastPaperPages(null);
      });
      return () => {
        isSubscribed = false;
      };
    }

    const isPdf =
      selectedPastPaper.fileType?.toLowerCase() === "pdf" ||
      selectedPastPaper.fileName?.toLowerCase().endsWith(".pdf") ||
      (selectedPastPaper.fileUrl && (selectedPastPaper.fileUrl.startsWith("data:application/pdf") || selectedPastPaper.fileUrl.includes(".pdf")));

    if (selectedPastPaper.fileUrl && isPdf) {
      extractPdfPageCount(selectedPastPaper.fileUrl)
        .then((count) => {
          if (isSubscribed) {
            if (count && count > 0) {
              setDetectedPastPaperPages(count);
            } else if (selectedPastPaper.pageCount && selectedPastPaper.pageCount !== 18) {
              setDetectedPastPaperPages(selectedPastPaper.pageCount);
            } else {
              setDetectedPastPaperPages(null);
            }
          }
        })
        .catch(() => {
          if (isSubscribed) {
            setDetectedPastPaperPages(
              selectedPastPaper.pageCount && selectedPastPaper.pageCount !== 18
                ? selectedPastPaper.pageCount
                : null
            );
          }
        });
    } else {
      Promise.resolve().then(() => {
        if (isSubscribed) {
          setDetectedPastPaperPages(
            selectedPastPaper.pageCount && selectedPastPaper.pageCount !== 18
              ? selectedPastPaper.pageCount
              : null
          );
        }
      });
    }

    return () => {
      isSubscribed = false;
    };
  }, [selectedPastPaper]);

  // Locked Resource Access Modal & Active Subscriptions for Students
  const [lockedResourceModal, setLockedResourceModal] = useState<LibraryResource | null>(null);
  const [extraSubscribedPackageIds, setExtraSubscribedPackageIds] = useState<string[]>([]);

  // Load student's active subscriptions via shared React Query cache (deduplicated with CourseViews)
  const studentLibUserId = authUser?.id || (authUser as { userId?: string } | null)?.userId || currentUser?.id;
  const studentPackagesQuery = useStudentMyPackagesQuery(studentLibUserId, currentRole === "student");

  const subscribedPackageIds = useMemo(() => {
    const activeIds: string[] = [...extraSubscribedPackageIds];
    if (currentRole === "student" && Array.isArray(studentPackagesQuery.data)) {
      (studentPackagesQuery.data as StudentPackageSub[]).forEach((sub) => {
        if (sub.status === "ACTIVE") {
          if (sub.packageId) activeIds.push(sub.packageId);
          if (sub.package?.id) activeIds.push(sub.package.id);
          if (sub.package?.teacherId) activeIds.push(sub.package.teacherId);
        }
      });
    }
    return activeIds;
  }, [currentRole, studentPackagesQuery.data, extraSubscribedPackageIds]);

  // Teacher Upload & Management states
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [editingResource, setEditingResource] = useState<LibraryResource | null>(null);
  const [managementFilter, setManagementFilter] = useState<
    "all" | "public" | "subscribers_only" | "published" | "draft" | "unpublished"
  >("all");
  const [resourceToDelete, setResourceToDelete] = useState<LibraryResource | null>(null);

  // Reader Settings State
  const [readerTheme, setReaderTheme] = useState<"light" | "sepia" | "dark">("light");
  const [readerFontSize, setReaderFontSize] = useState<"small" | "medium" | "large">("medium");
  const [readerCurrentChapterIndex, setReaderCurrentChapterIndex] = useState(0);
  const [readerIsSidebarOpen] = useState(true);

  // Viewer Settings State
  const [, setViewerCurrentPage] = useState(1);
  const [viewerZoom, setViewerZoom] = useState(100);
  const [authenticatedViewerUrl, setAuthenticatedViewerUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const fileUrl = activeViewerResource?.fileUrl;
    const isPrivateApiFile = typeof fileUrl === 'string' && /^\/api\/resources\/files\/[0-9a-f-]{36}$/i.test(fileUrl);
    Promise.resolve().then(() => {
      if (active) setAuthenticatedViewerUrl(null);
    });
    if (!isPrivateApiFile || !fileUrl) {
      return () => {
        active = false;
      };
    }
    let objectUrl: string | null = null;
    api.resources.getFileBlob(fileUrl).then((blob) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setAuthenticatedViewerUrl(objectUrl);
    }).catch(() => {
      if (active) setAuthenticatedViewerUrl(null);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeViewerResource?.fileUrl]);

  const viewerDocumentUrl = useMemo(() => {
    if (!activeViewerResource) return null;
    if (activeViewerResource.fileUrl) {
      if (/^\/api\/resources\/files\/[0-9a-f-]{36}$/i.test(activeViewerResource.fileUrl)) return authenticatedViewerUrl;
      if (
        activeViewerResource.fileUrl.startsWith("http") ||
        activeViewerResource.fileUrl.startsWith("data:") ||
        activeViewerResource.fileUrl.startsWith("blob:")
      ) {
        return activeViewerResource.fileUrl;
      }
      return null;
    }
    return null;
  }, [activeViewerResource, authenticatedViewerUrl]);

  // Live Backend Resources Fetching
  const [backendResources, setBackendResources] = useState<LibraryResource[]>([]);

  useEffect(() => {
    async function loadBackendResources() {
      try {
        let res: { success?: boolean; data?: BackendLibraryItem[] } | null = null;
        if (currentRole === "student" && api.students?.getMyLibraryResources) {
          res = await api.students.getMyLibraryResources({
            resourceType: initialTab === "past_papers" ? "PAST_PAPER" : undefined,
          });
        }
        if (!res || !res.success || !Array.isArray(res.data)) {
          res = await api.resources.getAll({
            resourceType: initialTab === "past_papers" ? "PAST_PAPER" : undefined,
          });
        }

        if (res?.success && Array.isArray(res.data)) {
          const mapped: LibraryResource[] = res.data.map((item: BackendLibraryItem) => ({
            id: item.id,
            title: item.title,
            description: item.description || "",
            resourceType: (item.resourceType?.toLowerCase() === "past_paper"
              ? "past_paper"
              : item.resourceType?.toLowerCase() === "book"
                ? "book"
                : "tute") as LibraryResourceType,
            subject: item.subject,
            author: item.author || (item as BackendLibraryItem & { teacherName?: string | null }).teacherName || "Certified Tutor",
            teacherId: item.teacherId,
            isOwner: item.isOwner || false,
            topic: item.topic || "Core Curriculum",
            category:
              item.category ||
              (item.resourceType?.toLowerCase() === "past_paper"
                ? "Past Papers & Model Exams"
                : "Advanced Level"),
            coverImage:
              item.coverImage ||
              "https://images.unsplash.com/photo-1635070041078-e363dbe005cb?w=600&auto=format&fit=crop&q=80",
            fileUrl: item.fileUrl,
            fileType: item.fileType || "PDF",
            fileSize: item.fileSize || "2.4 MB",
            pageCount: item.pageCount || undefined,
            uploadedDate: item.createdAt ? item.createdAt.split("T")[0] : "2026-10-15",
            status: item.status || "published",
            visibility: item.visibility || "public",
            packageId: item.packageId,
            packageName: item.packageName,
            isLocked: item.isLocked || false,
            year: item.year,
            medium: item.medium || "Tamil",
            examType: item.examType || "G.C.E. Advanced Level",
            paperPart: item.paperPart || "Complete Set (Paper I + II)",
            hasMarkingScheme: Boolean(item.hasMarkingScheme),
            markingSchemeUrl: item.markingSchemeUrl,
            markingSchemeNotes: item.markingSchemeNotes,
            timeAllowedMinutes: item.timeAllowedMinutes || 180,
            allowDownload: item.allowDownload !== false,
            downloadsCount: item.downloadsCount || 0,
            viewsCount: item.viewsCount || 1,
            rating: item.rating || 4.9,
            featured: item.featured || false,
          }));
          setBackendResources(mapped);
        }
      } catch (err) {
        console.warn("Could not load backend library resources:", err);
      }
    }
    loadBackendResources();
  }, [currentRole, initialTab]);

  const combinedResources = useMemo(() => {
    if (backendResources.length === 0) return libraryResources;
    const existingIds = new Set(backendResources.map((b) => b.id));
    return [...backendResources, ...libraryResources.filter((r) => !existingIds.has(r.id))];
  }, [backendResources, libraryResources]);

  // Quick subjects & categories from data
  const availableSubjects = useMemo(() => {
    const subs = new Set<string>();
    combinedResources.forEach((r) => subs.add(r.subject));
    return Array.from(subs);
  }, [combinedResources]);

  const availableCategories = useMemo(() => {
    const cats = new Set<string>();
    combinedResources.forEach((r) => cats.add(r.category));
    return Array.from(cats);
  }, [combinedResources]);

  // Filtered resources for Student View
  const filteredResources = useMemo(() => {
    return combinedResources.filter((resource) => {
      // Must be published for students (or drafts/unpublished can show if teacher is viewing general library)
      if (currentRole === "student" && resource.status !== "published") {
        return false;
      }

      // Tab filter
      if (activeTab === "books" && resource.resourceType !== "book") return false;
      if (activeTab === "tutes" && resource.resourceType !== "tute") return false;
      if (activeTab === "past_papers" && resource.resourceType !== "past_paper") return false;
      if (activeTab === "saved" && !savedResourceIds.includes(resource.id)) return false;

      // Year filter (for past papers)
      if (selectedYear !== "all" && resource.year && resource.year.toString() !== selectedYear) return false;

      // Medium filter (for past papers)
      if (selectedMedium !== "all" && resource.medium && resource.medium !== selectedMedium && resource.medium !== "Trilingual") return false;

      // Exam Type filter (for past papers)
      if (selectedExamType !== "all" && resource.examType && resource.examType !== selectedExamType) return false;

      // Subject filter
      if (selectedSubject !== "all" && resource.subject !== selectedSubject) return false;

      // Category filter
      if (selectedCategory !== "all" && resource.category !== selectedCategory) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = resource.title.toLowerCase().includes(q);
        const matchesAuthor = resource.author.toLowerCase().includes(q);
        const matchesSubject = resource.subject.toLowerCase().includes(q);
        const matchesDesc = resource.description.toLowerCase().includes(q);
        const matchesTopic = resource.topic?.toLowerCase().includes(q) ?? false;
        const matchesYear = resource.year ? resource.year.toString().includes(q) : false;
        if (!matchesTitle && !matchesAuthor && !matchesSubject && !matchesDesc && !matchesTopic && !matchesYear) {
          return false;
        }
      }

      return true;
    }).sort((a, b) => {
      if (sortBy === "popular") return b.viewsCount + b.downloadsCount - (a.viewsCount + a.downloadsCount);
      if (sortBy === "rating") return (b.rating || 0) - (a.rating || 0);
      if (sortBy === "title") return a.title.localeCompare(b.title);
      // default: recent
      return new Date(b.uploadedDate).getTime() - new Date(a.uploadedDate).getTime();
    });
  }, [
    combinedResources,
    currentRole,
    initialTab,
    activeTab,
    selectedType,
    selectedYear,
    selectedMedium,
    selectedExamType,
    selectedSubject,
    selectedCategory,
    searchQuery,
    savedResourceIds,
    sortBy
  ]);

  // Featured / Popular resources for showcase
  const popularResources = useMemo(() => {
    return [...combinedResources]
      .filter((r) => r.status === "published")
      .sort((a, b) => b.viewsCount + b.downloadsCount - (a.viewsCount + a.downloadsCount))
      .slice(0, 3);
  }, [combinedResources]);

  // Filter resources uploaded by this specific teacher (or all if admin)
  const myTeacherResources = useMemo(() => {
    if (currentRole === "admin" || currentRole === "super_admin") {
      return combinedResources;
    }
    const teacherName = (currentUser.name || "").toLowerCase().trim();
    return combinedResources.filter((r) => {
      const author = (r.author || "").toLowerCase().trim();
      return (
        r.isOwner === true ||
        (r.teacherId && r.teacherId === currentUser.id) ||
        author === teacherName ||
        author.includes(teacherName) ||
        teacherName.includes(author)
      );
    });
  }, [combinedResources, currentUser.name, currentUser.id, currentRole]);

  // Teacher Management filtered resources
  const teacherManagedResources = useMemo(() => {
    return myTeacherResources.filter((r) => {
      if (managementFilter === "public") return r.visibility === "public" || !r.visibility;
      if (managementFilter === "subscribers_only") return r.visibility === "subscribers_only" || r.visibility === "private";
      if (managementFilter === "published") return r.status === "published";
      if (managementFilter === "draft") return r.status === "draft";
      if (managementFilter === "unpublished") return r.status === "unpublished";
      return true;
    });
  }, [myTeacherResources, managementFilter]);

  // Check if current user has unlocked access to this resource
  const isResourceUnlocked = (res: LibraryResource): boolean => {
    // 1. Admins have complete access to everything
    if (currentRole === "admin" || currentRole === "super_admin") return true;

    // 2. Public resources are accessible to everyone (all students, all tutors)
    if (!res.visibility || res.visibility === "public") return true;

    // 3. The teacher/author who uploaded this resource always has full access
    if (currentRole === "teacher") {
      const teacherName = (currentUser.name || "").toLowerCase().trim();
      const author = (res.author || "").toLowerCase().trim();
      if (
        res.isOwner ||
        (res.teacherId && res.teacherId === currentUser.id) ||
        author === teacherName ||
        author.includes(teacherName) ||
        teacherName.includes(author)
      ) {
        return true;
      }
    }

    // 4. Students check against active tuition package subscriptions
    if (res.packageId && subscribedPackageIds.includes(res.packageId)) {
      return true;
    }
    if (res.teacherId && subscribedPackageIds.includes(res.teacherId)) {
      return true;
    }

    // 5. Backend access control flags (if already resolved)
    if (res.isLocked === false && (res.visibility === "subscribers_only" || res.visibility === "private")) {
      return true;
    }
    if (res.isLocked === true) {
      return false;
    }

    return false;
  };

  // Practice Countdown Timer Effect
  React.useEffect(() => {
    let cancelled = false;
    let interval: ReturnType<typeof setInterval> | undefined;
    if (isTimerRunning && practiceTimeRemaining > 0) {
      interval = setInterval(() => {
        setPracticeTimeRemaining((prev) => {
          if (prev <= 1) {
            setIsTimerRunning(false);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else if (practiceTimeRemaining === 0 && isTimerRunning) {
      Promise.resolve().then(() => {
        if (!cancelled) {
          setIsTimerRunning(false);
        }
      });
    }
    return () => {
      cancelled = true;
      if (interval !== undefined) clearInterval(interval);
    };
  }, [isTimerRunning, practiceTimeRemaining]);

  const formatTimer = (totalSeconds: number) => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  };

  // Open Resource Details or direct reader (Checks subscriber permission)
  const handleOpenResource = (res: LibraryResource) => {
    if (!isResourceUnlocked(res)) {
      setLockedResourceModal(res);
      return;
    }
    recordResourceView(res.id);
    if (res.resourceType === "book") {
      setSelectedBook(res);
    } else if (res.resourceType === "past_paper") {
      setSelectedPastPaper(res);
      setPastPaperTab("question_paper");
      setPracticeTimeRemaining((res.timeAllowedMinutes || 180) * 60);
      setIsTimerRunning(false);
    } else {
      setSelectedTute(res);
    }
  };

  // Download Resource with Subscriber Check
  const handleDownloadResource = async (res: LibraryResource) => {
    if (!isResourceUnlocked(res)) {
      setLockedResourceModal(res);
      return;
    }
    if (!res.allowDownload) {
      addToast({
        type: "warning",
        title: "Download Restricted",
        message: "This resource is protected and can only be read online."
      });
      return;
    }

    try {
      const downloaded = await downloadResourceDocument(res);
      if (!downloaded) {
        addToast({ type: "error", title: t.common.fileDownloadFailedTitle, message: t.common.fileDownloadFailed });
        return;
      }
      recordResourceDownload(res.id);
    } catch {
      addToast({ type: "error", title: t.common.fileDownloadFailedTitle, message: t.common.fileDownloadFailed });
    }
  };

  // Launch Reader
  const handleLaunchReader = (res: LibraryResource) => {
    setSelectedBook(null);
    setSelectedTute(null);
    setSelectedPastPaper(null);
    setActiveReaderResource(res);
    setReaderCurrentChapterIndex(0);
  };

  // Launch Viewer
  const handleLaunchViewer = (res: LibraryResource) => {
    setSelectedBook(null);
    setSelectedTute(null);
    setSelectedPastPaper(null);
    setActiveViewerResource(res);
    setViewerCurrentPage(1);
    setViewerZoom(100);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Header */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-foreground via-primary to-primary-hover text-white p-3.5 sm:px-5 sm:py-4 lg:px-6 lg:py-4 shadow-md">
        <div className="absolute right-0 top-0 translate-x-12 -translate-y-8 opacity-10 pointer-events-none">
          <Library className="h-80 w-80 text-white" />
        </div>

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-6">
          <div className="space-y-1 sm:space-y-2 max-w-2xl">
            <h1 className="text-lg sm:text-3xl font-extrabold tracking-tight text-white leading-snug">
              {activeTab === "past_papers"
                ? "Study Library → Past Papers"
                : currentRole === "teacher"
                  ? "Teacher Workspace → Study Library"
                  : currentRole === "admin"
                    ? "Admin Control → Study Library"
                    : "Student Workspace → Study Library"}
            </h1>
            <p className="text-xs sm:text-sm text-emerald-100/80 leading-relaxed">
              {activeTab === "past_papers"
                ? "Official G.C.E. Advanced Level & Ordinary Level past exam papers, questions, and resources."
                : "Explore textbooks, curriculum study packs, revision tutes, and past examination papers in one unified study space."}
            </p>
          </div>

          {/* Quick Action Badges & Role Controls */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 w-full md:w-auto">
            <div className="grid grid-cols-4 divide-x divide-white/20 bg-white/10 backdrop-blur-md rounded-xl py-2 px-1 sm:p-3 border border-white/15 text-xs w-full sm:w-auto">
              <div className="flex flex-col items-center justify-start text-center px-1 sm:px-3">
                <p className="text-base sm:text-lg font-bold text-white leading-tight">
                  {combinedResources.length}
                </p>
                <p className="text-[9px] sm:text-[10px] text-emerald-200 leading-tight mt-0.5 whitespace-nowrap">
                  <span className="sm:hidden">Total</span>
                  <span className="hidden sm:inline">Total Items</span>
                </p>
              </div>
              <div className="flex flex-col items-center justify-start text-center px-1 sm:px-3">
                <p className="text-base sm:text-lg font-bold text-accent leading-tight">
                  {combinedResources.filter((r) => r.resourceType === "past_paper").length}
                </p>
                <p className="text-[9px] sm:text-[10px] text-emerald-200 leading-tight mt-0.5 whitespace-nowrap">
                  <span className="sm:hidden">Papers</span>
                  <span className="hidden sm:inline">Past Papers</span>
                </p>
              </div>
              <div className="flex flex-col items-center justify-start text-center px-1 sm:px-3">
                <p className="text-base sm:text-lg font-bold text-sky-300 leading-tight">
                  {combinedResources.filter((r) => r.resourceType === "tute").length}
                </p>
                <p className="text-[9px] sm:text-[10px] text-emerald-200 leading-tight mt-0.5 whitespace-nowrap">Tutes</p>
              </div>
              <div className="flex flex-col items-center justify-start text-center px-1 sm:px-3">
                <p className="text-base sm:text-lg font-bold text-purple-200 leading-tight">
                  {combinedResources.filter((r) => r.resourceType === "book").length}
                </p>
                <p className="text-[9px] sm:text-[10px] text-emerald-200 leading-tight mt-0.5 whitespace-nowrap">Books</p>
              </div>
            </div>

            {/* Teacher / Author Management Button */}
            {(currentRole === "teacher" || currentRole === "admin") && (
              <button
                onClick={() => {
                  setEditingResource(null);
                  setIsUploadModalOpen(true);
                }}
                className="flex items-center justify-center gap-2 px-4 py-2 sm:py-2.5 rounded-xl bg-accent hover:bg-accent-pressed text-foreground font-bold text-xs shadow-md transition-all hover:scale-[1.02] active:scale-[0.98] whitespace-nowrap"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>Upload Resource</span>
              </button>
            )}
          </div>
        </div>

        {/* Navigation Tabs Bar */}
        <div className="mt-2.5 sm:mt-4 pt-2.5 sm:pt-3 border-t border-white/15 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto scrollbar-none bg-black/20 backdrop-blur-md p-1 rounded-xl border border-white/10 min-w-0 flex-1 sm:flex-initial">
            <button
              onClick={() => handleTabSelect("all")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 ${activeTab === "all"
                ? "bg-white text-primary shadow-xs"
                : "text-emerald-100 hover:text-white hover:bg-white/10"
                }`}
            >
              All Resources ({combinedResources.filter((r) => r.status === "published").length})
            </button>
            <button
              onClick={() => handleTabSelect("past_papers")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${activeTab === "past_papers"
                ? "bg-white text-primary shadow-xs"
                : "text-emerald-100 hover:text-white hover:bg-white/10"
                }`}
            >
              <Award className="h-3.5 w-3.5 shrink-0" />
              <span>Past Papers ({combinedResources.filter((r) => r.resourceType === "past_paper" && r.status === "published").length})</span>
            </button>
            <button
              onClick={() => handleTabSelect("tutes")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${activeTab === "tutes"
                ? "bg-white text-primary shadow-xs"
                : "text-emerald-100 hover:text-white hover:bg-white/10"
                }`}
            >
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span>Tutes / Study Packs ({combinedResources.filter((r) => r.resourceType === "tute" && r.status === "published").length})</span>
            </button>
            <button
              onClick={() => handleTabSelect("books")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${activeTab === "books"
                ? "bg-white text-primary shadow-xs"
                : "text-emerald-100 hover:text-white hover:bg-white/10"
                }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span>Books ({combinedResources.filter((r) => r.resourceType === "book" && r.status === "published").length})</span>
            </button>
            <button
              onClick={() => handleTabSelect("saved")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${activeTab === "saved"
                ? "bg-white text-primary shadow-xs"
                : "text-emerald-100 hover:text-white hover:bg-white/10"
                }`}
            >
              <Bookmark className="h-3.5 w-3.5 shrink-0" />
              <span>My Saved ({savedResourceIds.length})</span>
            </button>

            {/* Author / Teacher Management Tab */}
            {(currentRole === "teacher" || currentRole === "admin") && (
              <button
                onClick={() => handleTabSelect("manage")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${activeTab === "manage"
                  ? "bg-accent text-foreground shadow-xs"
                  : "text-accent hover:bg-accent/20"
                  }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span>Teacher Management</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              onClick={() => setViewMode("grid")}
              className={`p-1.5 rounded-lg transition-colors ${viewMode === "grid" ? "bg-white/20 text-white" : "text-white/60 hover:text-white"
                }`}
              title="Grid View"
            >
              <Grid className="h-4 w-4" />
            </button>
            <button
              onClick={() => setViewMode("list")}
              className={`p-1.5 rounded-lg transition-colors ${viewMode === "list" ? "bg-white/20 text-white" : "text-white/60 hover:text-white"
                }`}
              title="List View"
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* RENDER VIEW: TEACHER MANAGEMENT OR STUDENT DISCOVERY */}
      {activeTab === "manage" ? (
        /* TEACHER/AUTHOR LIBRARY MANAGEMENT SECTION */
        <div className="space-y-6">
          {/* Management KPI Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl p-4 border border-border shadow-xs">
              <div className="flex items-center justify-between text-slate-500 mb-1">
                <span className="text-xs font-semibold">Total Resources</span>
                <Library className="h-4 w-4 text-primary" />
              </div>
              <p className="text-2xl font-extrabold text-foreground">{myTeacherResources.length}</p>
              <p className="text-[11px] text-slate-400 mt-1">
                {myTeacherResources.filter((r) => r.status === "published").length} live in catalog
              </p>
            </div>

            <div className="bg-white rounded-xl p-4 border border-border shadow-xs">
              <div className="flex items-center justify-between text-slate-500 mb-1">
                <span className="text-xs font-semibold">🌐 Public (Free for All)</span>
                <Globe className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-extrabold text-foreground">
                {myTeacherResources.filter((r) => r.visibility === "public" || !r.visibility).length}
              </p>
              <p className="text-[11px] text-emerald-600 font-semibold mt-1">Open to all students &amp; tutors</p>
            </div>

            <div className="bg-white rounded-xl p-4 border border-border shadow-xs">
              <div className="flex items-center justify-between text-slate-500 mb-1">
                <span className="text-xs font-semibold">🔒 Subscribers Only</span>
                <Lock className="h-4 w-4 text-amber-600" />
              </div>
              <p className="text-2xl font-extrabold text-foreground">
                {myTeacherResources.filter((r) => r.visibility === "subscribers_only" || r.visibility === "private").length}
              </p>
              <p className="text-[11px] text-amber-600 font-semibold mt-1">Exclusive to tuition package</p>
            </div>

            <div className="bg-white rounded-xl p-4 border border-border shadow-xs">
              <div className="flex items-center justify-between text-slate-500 mb-1">
                <span className="text-xs font-semibold">Student Engagements</span>
                <Eye className="h-4 w-4 text-blue-600" />
              </div>
              <p className="text-2xl font-extrabold text-foreground">
                {myTeacherResources.reduce((acc, curr) => acc + curr.viewsCount + curr.downloadsCount, 0).toLocaleString()}
              </p>
              <p className="text-[11px] text-blue-600 font-semibold mt-1">Total reads &amp; downloads</p>
            </div>
          </div>

          {/* Teacher Controls & Sub-tabs */}
          <div className="bg-white rounded-2xl border border-border shadow-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
              <div>
                <h2 className="text-base font-bold text-foreground">
                  Teacher &amp; Author Resource Desk
                </h2>
                <p className="text-xs text-slate-500">
                  Managing learning materials uploaded by <span className="font-semibold text-primary">{currentUser.name || "Tutor"}</span> ({myTeacherResources.length} resources)
                </p>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => {
                    setEditingResource(null);
                    setIsUploadModalOpen(true);
                  }}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-xs transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  <span>Upload Resource</span>
                </button>
              </div>
            </div>

            {/* Status & Access Filter Pills */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setManagementFilter("all")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${managementFilter === "all"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200 border border-transparent"
                  }`}
              >
                All Uploads ({myTeacherResources.length})
              </button>
              <button
                onClick={() => setManagementFilter("public")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${managementFilter === "public"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200"
                  }`}
              >
                <Globe className="h-3 w-3" />
                <span>🌐 Public ({myTeacherResources.filter((r) => r.visibility === "public" || !r.visibility).length})</span>
              </button>
              <button
                onClick={() => setManagementFilter("subscribers_only")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${managementFilter === "subscribers_only"
                  ? "bg-amber-600 text-white shadow-xs"
                  : "bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200"
                  }`}
              >
                <Lock className="h-3 w-3" />
                <span>🔒 Subscribers Only ({myTeacherResources.filter((r) => r.visibility === "subscribers_only" || r.visibility === "private").length})</span>
              </button>
              <button
                onClick={() => setManagementFilter("draft")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${managementFilter === "draft"
                  ? "bg-slate-700 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200 border border-transparent"
                  }`}
              >
                Draft ({myTeacherResources.filter((r) => r.status === "draft").length})
              </button>
            </div>

            {/* Management Table */}
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-background border-b border-border text-slate-500 font-semibold">
                  <tr>
                    <th className="py-3 px-4">Resource</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Subject &amp; Topic</th>
                    <th className="py-3 px-4">Author</th>
                    <th className="py-3 px-4">Uploaded Date</th>
                    <th className="py-3 px-4">Access Mode</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {teacherManagedResources.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center">
                        <div className="max-w-sm mx-auto space-y-3">
                          <div className="h-10 w-10 rounded-full bg-primary-soft text-primary flex items-center justify-center mx-auto">
                            <UploadCloud className="h-5 w-5" />
                          </div>
                          <p className="font-bold text-foreground text-sm">No resources in this filter</p>
                          <p className="text-xs text-slate-400">
                            Upload your past papers, tutes, or notes and control whether they are Public or Subscribers-Only.
                          </p>
                          <button
                            onClick={() => {
                              setEditingResource(null);
                              setIsUploadModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white font-bold text-xs hover:bg-primary-hover"
                          >
                            <Plus className="h-4 w-4" />
                            <span>Upload First Resource</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    teacherManagedResources.map((res) => {
                      const isPastPaper = res.resourceType === "past_paper";
                      const isBook = res.resourceType === "book";
                      const isSubOnly = res.visibility === "subscribers_only" || res.visibility === "private";

                      return (
                        <tr key={res.id} className="hover:bg-background transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <div className="h-10 w-8 rounded overflow-hidden bg-slate-100 shrink-0 shadow-xs border border-slate-200">
                                <Image
                                  src={res.coverImage}
                                  alt={res.title}
                                  width={32}
                                  height={40}
                                  unoptimized
                                  className="h-full w-full object-cover"
                                />
                              </div>
                              <div className="max-w-xs">
                                <p className="font-bold text-foreground line-clamp-1">{res.title}</p>
                                <p className="text-[11px] text-slate-400">
                                  {res.fileType} · {res.fileSize} · {res.pageCount} pgs
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${isPastPaper
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : isBook
                                  ? "bg-purple-50 text-purple-700 border border-purple-200"
                                  : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                }`}
                            >
                              {isPastPaper ? "Past Paper" : isBook ? "Book" : "Tute"}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-700">{res.subject}</p>
                            <p className="text-[11px] text-slate-400 line-clamp-1">
                              {res.topic || res.category}
                            </p>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-600">{res.author}</td>
                          <td className="py-3 px-4 text-slate-500">{res.uploadedDate}</td>
                          <td className="py-3 px-4">
                            {isSubOnly ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                                <Lock className="h-3 w-3 text-amber-600 shrink-0" />
                                <span>Subscribers Only</span>
                                {res.packageName && (
                                  <span className="text-[10px] text-amber-700 font-normal max-w-[100px] truncate" title={res.packageName}>
                                    ({res.packageName})
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                <Globe className="h-3 w-3 text-emerald-600 shrink-0" />
                                <span>Public • Free</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${res.status === "published"
                                ? "bg-primary-soft text-primary border border-primary-soft-border"
                                : res.status === "draft"
                                  ? "bg-amber-50 text-amber-700 border border-amber-200"
                                  : "bg-slate-100 text-slate-600 border border-slate-200"
                                }`}
                            >
                              {res.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {/* Preview button */}
                              <button
                                onClick={() => handleOpenResource(res)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-primary hover:bg-slate-100 transition-colors"
                                title="Preview Resource"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>

                              {/* Quick 1-Click Visibility Toggle (Public <-> Subscribers Only) */}
                              <button
                                onClick={() => {
                                  const nextVisibility = isSubOnly ? "public" : "subscribers_only";
                                  updateLibraryResource(res.id, { visibility: nextVisibility });
                                  addToast({
                                    type: "info",
                                    title: nextVisibility === "public" ? "Made Public 🌐" : "Subscribers Only 🔒",
                                    message:
                                      nextVisibility === "public"
                                        ? `"${res.title}" is now accessible to all students & tutors.`
                                        : `"${res.title}" is now restricted to your tuition subscribers.`
                                  });
                                }}
                                className={`p-1.5 rounded-lg transition-colors ${isSubOnly
                                  ? "text-amber-600 hover:bg-amber-50"
                                  : "text-emerald-600 hover:bg-emerald-50"
                                  }`}
                                title={
                                  isSubOnly
                                    ? "Click to switch to Public Access (Free for all)"
                                    : "Click to restrict to Subscribers Only (Tuition package)"
                                }
                              >
                                {isSubOnly ? <Lock className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}
                              </button>

                              {/* Publish / Unpublish Toggle */}
                              <button
                                onClick={() => {
                                  const newStatus =
                                    res.status === "published" ? "unpublished" : "published";
                                  updateLibraryResource(res.id, { status: newStatus });
                                }}
                                className={`p-1.5 rounded-lg transition-colors ${res.status === "published"
                                  ? "text-emerald-600 hover:bg-emerald-50"
                                  : "text-slate-400 hover:bg-slate-100"
                                  }`}
                                title={res.status === "published" ? "Unpublish" : "Publish"}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              </button>

                              {/* Edit */}
                              <button
                                onClick={() => {
                                  setEditingResource(res);
                                  setIsUploadModalOpen(true);
                                }}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                                title="Edit"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>

                              {/* Delete */}
                              <button
                                onClick={() => setResourceToDelete(res)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                title="Delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* STUDENT LIBRARY DISCOVERY VIEW */
        <div className="space-y-6">
          {/* SEARCH & FILTERS SECTION */}
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-border shadow-xs space-y-4">
            <div className="flex flex-col md:flex-row md:items-center gap-3">
              {/* Search Bar */}
              <div className="relative flex-1 min-w-0 md:min-w-[260px]">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search resources by title, author, subject, or keyword..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-border-strong text-xs focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-background placeholder:text-slate-400"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear library search"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Subject Filter */}
              <CustomSelect
                value={selectedSubject}
                onChange={(e) => setSelectedSubject(e.target.value)}
                containerClassName="w-full md:w-auto shrink-0"
                className="w-full md:w-auto min-w-[140px] py-2.5 px-3 rounded-xl border border-border-strong text-xs bg-white text-slate-700 font-semibold focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="all">All Subjects</option>
                {availableSubjects.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </CustomSelect>

              {/* Sort By */}
              <CustomSelect
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "recent" | "popular" | "rating" | "title")}
                containerClassName="w-full md:w-auto shrink-0"
                className="w-full md:w-auto min-w-[150px] py-2.5 px-3 rounded-xl border border-border-strong text-xs bg-white text-slate-700 font-semibold focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="recent">Recently Added</option>
                <option value="popular">Most Popular</option>
                <option value="title">Alphabetical (A-Z)</option>
              </CustomSelect>

              {(searchQuery || selectedSubject !== "all") && activeTab !== "past_papers" && (
                <button
                  onClick={() => {
                    setSearchQuery("");
                    setSelectedSubject("all");
                  }}
                  className="text-xs text-rose-600 font-bold hover:underline px-2 py-1"
                >
                  Clear filters
                </button>
              )}
            </div>

            {/* Specialized Past Paper Secondary Filter Bar */}
            {activeTab === "past_papers" && (
              <div className="pt-3 border-t border-border flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-background p-3 rounded-xl border border-border">
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-primary mr-1 shrink-0">
                    <Award className="w-3.5 h-3.5" />
                    <span>Past Paper Filters:</span>
                  </div>

                  {/* Year selector */}
                  <CustomSelect
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    containerClassName="w-auto shrink-0"
                    className="w-auto py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold focus:outline-none"
                  >
                    <option value="all">All Exam Years</option>
                    {EXAM_YEARS.map((y) => (
                      <option key={y} value={String(y)}>
                        {y}{y === 2026 ? " (Upcoming)" : y === 2025 ? " (Latest)" : ""}
                      </option>
                    ))}
                  </CustomSelect>

                  {/* Medium selector */}
                  <CustomSelect
                    value={selectedMedium}
                    onChange={(e) => setSelectedMedium(e.target.value)}
                    containerClassName="w-auto shrink-0"
                    className="w-auto py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold focus:outline-none"
                  >
                    <option value="all">All Mediums</option>
                    <option value="Tamil">தமிழ் (Tamil)</option>
                    <option value="English">English Medium</option>
                    <option value="Sinhala">සිංහල (Sinhala)</option>
                  </CustomSelect>

                  {/* Exam Type selector */}
                  <CustomSelect
                    value={selectedExamType}
                    onChange={(e) => setSelectedExamType(e.target.value)}
                    containerClassName="w-auto shrink-0"
                    className="w-auto py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold focus:outline-none"
                  >
                    <option value="all">All Exam Levels</option>
                    <option value="G.C.E. Advanced Level">G.C.E. Advanced Level (A/L)</option>
                    <option value="G.C.E. Ordinary Level">G.C.E. Ordinary Level (O/L)</option>
                    <option value="Provincial Term Test">Provincial Model Papers</option>
                  </CustomSelect>

                  {(searchQuery || selectedYear !== "all" || selectedMedium !== "all" || selectedExamType !== "all" || selectedSubject !== "all") && (
                    <button
                      onClick={() => {
                        setSearchQuery("");
                        setSelectedSubject("all");
                        setSelectedYear("all");
                        setSelectedMedium("all");
                        setSelectedExamType("all");
                      }}
                      className="text-xs text-rose-600 font-bold hover:underline ml-2"
                    >
                      Clear filters
                    </button>
                  )}
                </div>

                <span className="text-[11px] text-slate-500 font-medium">
                  Showing {filteredResources.length} Past Papers
                </span>
              </div>
            )}
          </div>

          {/* MAIN RESOURCES GRID / LIST */}
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
              <span>
                Showing {filteredResources.length} {filteredResources.length === 1 ? "resource" : "resources"}
              </span>
              <span>Sorted by {sortBy.replace("_", " ")}</span>
            </div>

            {filteredResources.length === 0 ? (
              /* EMPTY STATE */
              <div className="bg-white rounded-2xl border border-dashed border-border-strong p-12 text-center space-y-3">
                <div className="h-12 w-12 rounded-full bg-primary-soft text-primary flex items-center justify-center mx-auto">
                  <Library className="h-6 w-6" />
                </div>
                <h3 className="text-base font-bold text-foreground">No Educational Resources Found</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                  We couldn’t find any resources matching your search or filters. Try adjusting your
                  search keywords, changing subject or category.
                </p>
                <button
                  onClick={() => {
                    setSearchQuery("");
                    setSelectedSubject("all");
                    setSelectedCategory("all");
                    setSelectedType("all");
                    setActiveTab("all");
                  }}
                  className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover transition-colors"
                >
                  Clear All Filters
                </button>
              </div>
            ) : viewMode === "grid" ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                {filteredResources.map((res) => {
                  const isSaved = savedResourceIds.includes(res.id);
                  const isBook = res.resourceType === "book";
                  const isPastPaper = res.resourceType === "past_paper";
                  const isSubOnly = res.visibility === "subscribers_only" || res.visibility === "private";
                  const unlocked = isResourceUnlocked(res);

                  return (
                    <div
                      key={res.id}
                      className="group bg-white rounded-xl border border-border shadow-xs hover:shadow-md hover:border-primary-soft-border transition-all flex flex-col overflow-hidden"
                    >
                      {/* Card Cover & Badges */}
                      <div className="relative h-32 overflow-hidden bg-slate-100">
                        <Image
                          src={res.coverImage}
                          alt={res.title}
                          width={400}
                          height={250}
                          unoptimized
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />

                        {/* Subscriber Locked Overlay */}
                        {!unlocked && (
                          <div className="absolute inset-0 bg-black/40 backdrop-blur-[1.5px] flex items-center justify-center pointer-events-none">
                            <div className="px-3 py-1.5 rounded-full bg-black/70 backdrop-blur-md border border-amber-400/40 text-amber-300 text-xs font-bold flex items-center gap-1.5 shadow-lg">
                              <Lock className="h-3.5 w-3.5" />
                              <span>Subscriber Access</span>
                            </div>
                          </div>
                        )}

                        {/* Top Badges */}
                        <div className="absolute top-2 left-2.5 right-2.5 flex items-center justify-between">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`px-2.5 py-0.8 rounded-full text-[10px] font-extrabold uppercase tracking-wider backdrop-blur-md shadow-xs ${isPastPaper
                                ? "bg-amber-500/95 text-white"
                                : isBook
                                  ? "bg-purple-600/90 text-white"
                                  : "bg-primary/90 text-white"
                                }`}
                            >
                              {isPastPaper ? "Past Paper" : isBook ? "Book" : "Tute"}
                            </span>

                            {isSubOnly && !unlocked && (
                              <span className="px-2 py-0.8 rounded-full text-[10px] font-extrabold bg-amber-500/95 text-white backdrop-blur-md flex items-center gap-1 shadow-xs">
                                <Lock className="h-2.5 w-2.5" />
                                <span>Subscribers Only</span>
                              </span>
                            )}
                          </div>

                          {/* Bookmark Action */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSaveResource(res.id);
                            }}
                            className={`p-1.5 rounded-full backdrop-blur-md transition-all ${isSaved
                              ? "bg-accent text-foreground shadow-sm"
                              : "bg-black/30 hover:bg-black/50 text-white"
                              }`}
                            title={isSaved ? "Remove Bookmark" : "Save Resource"}
                          >
                            <Bookmark className={`h-3.5 w-3.5 ${isSaved ? "fill-current" : ""}`} />
                          </button>
                        </div>

                        {/* Bottom Overlay Meta */}
                        <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-white text-[10px]">
                          <span className="bg-black/40 backdrop-blur-xs px-2 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1">
                            {res.subject}
                            {res.year && <span className="text-amber-300 font-bold">• {res.year}</span>}
                          </span>
                          <span className="font-mono text-[10px] bg-black/40 backdrop-blur-xs px-2 py-0.5 rounded">
                            {res.medium ? `${res.medium} · ` : ""}{res.fileType}
                          </span>
                        </div>
                      </div>

                      {/* Card Content */}
                      <div className="p-3 flex-1 flex flex-col justify-between space-y-2">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                            <span className="line-clamp-1">{res.category}</span>
                            <span className="shrink-0">{res.uploadedDate}</span>
                          </div>

                          <h4
                            onClick={() => handleOpenResource(res)}
                            className="font-bold text-[13px] text-foreground line-clamp-2 hover:text-primary cursor-pointer transition-colors leading-snug"
                          >
                            {res.title}
                          </h4>

                          <p className="text-[11px] text-slate-600 font-semibold flex items-center gap-1.5">
                            <span className="h-4 w-4 rounded-full bg-primary-soft text-primary font-bold text-[8px] flex items-center justify-center shrink-0">
                              {res.author.charAt(0)}
                            </span>
                            <span className="line-clamp-1">{res.author}</span>
                          </p>

                          <p className="text-[11px] text-slate-500 line-clamp-2 leading-snug">
                            {res.description}
                          </p>
                        </div>

                        {/* Action Buttons */}
                        <div className="pt-1.5 border-t border-border flex items-center gap-1.5">
                          {!unlocked ? (
                            <>
                              <button
                                onClick={() => setLockedResourceModal(res)}
                                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg font-bold text-[11px] bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white shadow-xs transition-all"
                              >
                                <Lock className="h-3 w-3" />
                                <span>Subscribe to Unlock</span>
                              </button>
                              <button
                                onClick={() => setLockedResourceModal(res)}
                                className="p-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 hover:bg-amber-100 transition-colors"
                                title="Requires Active Subscription"
                              >
                                <Lock className="h-3 w-3" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                onClick={() => handleOpenResource(res)}
                                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg font-bold text-[11px] transition-colors ${isPastPaper
                                  ? "bg-accent-soft hover:bg-[#fde4af] text-accent-hover"
                                  : "bg-primary-soft hover:bg-primary-soft-border text-primary"
                                  }`}
                              >
                                {isPastPaper ? (
                                  <>
                                    <FileText className="h-3 w-3" />
                                    <span>View Past Paper</span>
                                  </>
                                ) : isBook ? (
                                  <>
                                    <BookOpen className="h-3 w-3" />
                                    <span>Read Book</span>
                                  </>
                                ) : (
                                  <>
                                    <Eye className="h-3 w-3" />
                                    <span>View Tute</span>
                                  </>
                                )}
                              </button>

                              {res.allowDownload ? (
                                <button
                                  onClick={() => handleDownloadResource(res)}
                                  className="p-1.5 rounded-lg border border-border-strong hover:bg-slate-100 text-slate-600 transition-colors"
                                  title="Download resource file"
                                >
                                  <Download className="h-3 w-3" />
                                </button>
                              ) : (
                                <span
                                  className="p-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-400 cursor-not-allowed text-[10px] font-semibold"
                                  title="Online Reading Only"
                                >
                                  <Lock className="h-3 w-3" />
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* LIST / COMPACT VIEW */
              <div className="bg-white rounded-2xl border border-border shadow-xs divide-y divide-border">
                {filteredResources.map((res) => {
                  const isSaved = savedResourceIds.includes(res.id);
                  const isBook = res.resourceType === "book";
                  const isSubOnly = res.visibility === "subscribers_only" || res.visibility === "private";
                  const unlocked = isResourceUnlocked(res);

                  return (
                    <div
                      key={res.id}
                      className="p-4 hover:bg-background transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-4">
                        <div
                          onClick={() => handleOpenResource(res)}
                          className="relative w-16 h-20 shrink-0 rounded-lg overflow-hidden bg-slate-100 shadow-xs border border-slate-200 cursor-pointer"
                        >
                          <Image
                            src={res.coverImage}
                            alt={res.title}
                            width={64}
                            height={80}
                            unoptimized
                            className="h-full w-full object-cover"
                          />
                          {!unlocked && (
                            <div className="absolute inset-0 bg-black/50 flex items-center justify-center text-amber-300">
                              <Lock className="h-4 w-4" />
                            </div>
                          )}
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${isBook
                                ? "bg-purple-100 text-purple-700"
                                : "bg-primary-soft text-primary"
                                }`}
                            >
                              {isBook ? "Book" : "Tute"}
                            </span>
                            {isSubOnly && !unlocked && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 flex items-center gap-1">
                                <Lock className="h-2.5 w-2.5" />
                                <span>Subscribers Only</span>
                              </span>
                            )}
                            <span className="text-xs font-semibold text-slate-500">{res.subject}</span>
                            <span className="text-slate-300">•</span>
                            <span className="text-xs text-slate-400">{res.category}</span>
                          </div>

                          <h4
                            onClick={() => handleOpenResource(res)}
                            className="font-bold text-sm text-foreground hover:text-primary cursor-pointer"
                          >
                            {res.title}
                          </h4>

                          <p className="text-xs text-slate-600">
                            By <span className="font-semibold">{res.author}</span> · Uploaded on{" "}
                            {res.uploadedDate}
                          </p>

                          <p className="text-xs text-slate-500 line-clamp-1 max-w-xl">
                            {res.description}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        <span className="text-xs font-mono text-slate-400 mr-2">
                          {res.fileType} ({res.fileSize})
                        </span>

                        <button
                          onClick={() => toggleSaveResource(res.id)}
                          className={`p-2 rounded-xl border transition-colors ${isSaved
                            ? "bg-accent-soft text-accent-hover border-[#fde4af]"
                            : "border-border-strong text-slate-500 hover:bg-slate-100"
                            }`}
                          title={isSaved ? "Saved" : "Save"}
                        >
                          <Bookmark className={`h-4 w-4 ${isSaved ? "fill-current" : ""}`} />
                        </button>

                        {!unlocked ? (
                          <button
                            onClick={() => setLockedResourceModal(res)}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-bold text-xs shadow-xs transition-colors"
                          >
                            <Lock className="h-3.5 w-3.5" />
                            <span>Subscribe to Unlock</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => handleOpenResource(res)}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-xs transition-colors"
                          >
                            {res.resourceType === "past_paper" ? (
                              <Award className="h-3.5 w-3.5 text-amber-300" />
                            ) : isBook ? (
                              <BookOpen className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {res.resourceType === "past_paper"
                                ? "Solve & Scheme"
                                : isBook
                                  ? "Read Book"
                                  : "View Tute"}
                            </span>
                          </button>
                        )}

                        {res.allowDownload && (
                          <button
                            onClick={() => handleDownloadResource(res)}
                            className="p-2 rounded-xl border border-border-strong hover:bg-slate-100 text-slate-600 transition-colors"
                            title="Download"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 1. BOOK DETAILS MODAL */}
      {/* ------------------------------------------------------------- */}
      {selectedBook && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-6 border-b border-border flex items-center justify-between bg-background">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-700 font-bold text-[11px] uppercase tracking-wider">
                  Book Details
                </span>
                <span className="text-xs font-semibold text-slate-500">{selectedBook.subject}</span>
              </div>
              <button
                type="button"
                aria-label="Close book details"
                onClick={() => setSelectedBook(null)}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-6">
              <div className="flex flex-col sm:flex-row gap-6">
                {/* 3D Book Cover Presentation */}
                <div className="w-36 h-48 sm:w-44 sm:h-60 rounded-xl overflow-hidden bg-slate-100 shadow-md border border-slate-200 shrink-0 mx-auto sm:mx-0">
                  <Image
                    src={selectedBook.coverImage}
                    alt={selectedBook.title}
                    width={176}
                    height={240}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                </div>

                <div className="space-y-3 flex-1">
                  <h3 className="text-lg sm:text-xl font-extrabold text-foreground leading-snug">
                    {selectedBook.title}
                  </h3>

                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-bold text-primary">{selectedBook.author}</span>
                    <span className="text-slate-300">•</span>
                    <span className="text-slate-500">Category: {selectedBook.category}</span>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-slate-500">
                    <span>{selectedBook.viewsCount} Readers</span>
                    <span>{selectedBook.downloadsCount} Downloads</span>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed pt-1">
                    {selectedBook.description}
                  </p>

                  {/* File specs table */}
                  <div className="bg-background rounded-xl p-3 grid grid-cols-3 gap-2 text-[11px] border border-border">
                    <div>
                      <p className="text-slate-400">Format</p>
                      <p className="font-bold text-foreground">{selectedBook.fileType}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">File Size</p>
                      <p className="font-bold text-foreground">{selectedBook.fileSize}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Published</p>
                      <p className="font-bold text-foreground">{selectedBook.uploadedDate}</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Table of Contents preview */}
              {selectedBook.tableOfContents && selectedBook.tableOfContents.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Table of Contents Preview
                  </h4>
                  <div className="bg-background rounded-xl border border-border divide-y divide-border max-h-36 overflow-y-auto">
                    {selectedBook.tableOfContents.map((toc, idx) => (
                      <div
                        key={idx}
                        className="px-3.5 py-2 flex items-center justify-between text-xs hover:bg-background transition-colors"
                      >
                        <span className="font-semibold text-slate-700">{toc.title}</span>
                        <span className="font-mono text-slate-400 text-[11px]">Page {toc.page}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div className="p-6 border-t border-border bg-background flex flex-wrap items-center justify-between gap-3">
              <button
                onClick={() => toggleSaveResource(selectedBook.id)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${savedResourceIds.includes(selectedBook.id)
                  ? "bg-accent-soft text-accent-hover border-[#fde4af]"
                  : "border-slate-300 text-slate-600 hover:bg-slate-100"
                  }`}
              >
                <Bookmark className="h-4 w-4" />
                <span>{savedResourceIds.includes(selectedBook.id) ? "Saved" : "Save Book"}</span>
              </button>

              <div className="flex items-center gap-3">
                {selectedBook.allowDownload && (
                  <button
                    onClick={() => handleDownloadResource(selectedBook)}
                    className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-primary text-primary hover:bg-primary-soft font-bold text-xs transition-colors"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download ({selectedBook.fileSize})</span>
                  </button>
                )}

                <button
                  onClick={() => handleLaunchReader(selectedBook)}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-md transition-all hover:scale-[1.02]"
                >
                  <BookOpen className="h-4 w-4" />
                  <span>Read Book Online</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 2. TUTE / STUDY MATERIAL DETAILS MODAL */}
      {/* ------------------------------------------------------------- */}
      {selectedTute && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-2xl w-full max-h-[90dvh] flex flex-col border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="p-3.5 sm:p-6 border-b border-border flex items-start justify-between gap-2 bg-background shrink-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px] sm:text-[11px] uppercase tracking-wider whitespace-nowrap shrink-0">
                  Tute &amp; Study Material
                </span>
                <span className="text-xs font-semibold text-slate-500 leading-snug">{selectedTute.subject}</span>
              </div>
              <button
                type="button"
                aria-label="Close study material details"
                onClick={() => setSelectedTute(null)}
                className="-mt-1 -mr-1 p-1.5 sm:p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors shrink-0 cursor-pointer"
              >
                <X className="h-4 w-4 sm:h-5 sm:w-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto flex-1 min-h-0">
              <div className="flex flex-row gap-3.5 sm:gap-5 items-start">
                <div className="w-20 h-28 sm:w-32 sm:h-44 rounded-xl overflow-hidden bg-slate-100 shadow-sm border border-slate-200 shrink-0">
                  <Image
                    src={selectedTute.coverImage}
                    alt={selectedTute.title}
                    width={128}
                    height={176}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                </div>

                <div className="space-y-1.5 sm:space-y-2.5 flex-1 min-w-0">
                  <h3 className="text-base sm:text-lg font-extrabold text-foreground leading-snug break-words">
                    {selectedTute.title}
                  </h3>

                  <div className="space-y-0.5 sm:space-y-1">
                    <p className="text-xs font-semibold text-primary">
                      Tutor/Author: <span className="font-bold">{selectedTute.author}</span>
                    </p>
                    {selectedTute.topic && (
                      <p className="text-xs text-slate-500 break-words">
                        Topic: <span className="font-medium text-slate-700">{selectedTute.topic}</span>
                      </p>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed break-words">
                    {selectedTute.description}
                  </p>
                </div>
              </div>

              <div className="bg-background rounded-xl p-2.5 sm:p-3 grid grid-cols-3 gap-2 text-[11px] border border-border">
                <div className="min-w-0">
                  <p className="text-[10px] sm:text-[11px] text-slate-400">File Type</p>
                  <p className="font-bold text-foreground truncate">{selectedTute.fileType}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] sm:text-[11px] text-slate-400">File Size</p>
                  <p className="font-bold text-foreground truncate">{selectedTute.fileSize}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] sm:text-[11px] text-slate-400">Uploaded</p>
                  <p className="font-bold text-foreground truncate">{selectedTute.uploadedDate}</p>
                </div>
              </div>

              {/* Key Highlights */}
              {selectedTute.keyHighlights && selectedTute.keyHighlights.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    What’s Included in This Tute
                  </h4>
                  <div className="space-y-1.5 bg-background p-3.5 rounded-xl border border-border">
                    {selectedTute.keyHighlights.map((hl, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs text-slate-700">
                        <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{hl}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="p-3.5 sm:p-6 border-t border-border bg-background flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 shrink-0">
              <button
                onClick={() => toggleSaveResource(selectedTute.id)}
                className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap w-full sm:w-auto cursor-pointer ${savedResourceIds.includes(selectedTute.id)
                  ? "bg-accent-soft text-accent-hover border-[#fde4af]"
                  : "border-slate-300 text-slate-600 hover:bg-slate-100"
                  }`}
              >
                <Bookmark className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>{savedResourceIds.includes(selectedTute.id) ? "Saved" : "Save Tute"}</span>
              </button>

              <div className="grid grid-cols-2 sm:flex items-center gap-2 sm:gap-3 w-full sm:w-auto">
                {selectedTute.allowDownload && (
                  <button
                    onClick={() => handleDownloadResource(selectedTute)}
                    className="flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl border border-primary text-primary hover:bg-primary-soft font-bold text-xs transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                    <span>Download Tute</span>
                  </button>
                )}

                <button
                  onClick={() => handleLaunchViewer(selectedTute)}
                  className={`flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 sm:py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-md transition-all hover:scale-[1.02] whitespace-nowrap cursor-pointer ${!selectedTute.allowDownload ? "col-span-2" : ""}`}
                >
                  <Eye className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                  <span>View Material</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 2.5 PAST PAPER & MARKING SCHEMES INTERACTIVE MODAL */}
      {/* ------------------------------------------------------------- */}
      {selectedPastPaper && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-3xl w-full border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-6">
            {/* Header */}
            <div className="p-6 border-b border-border flex items-center justify-between bg-background">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-black text-[11px] uppercase tracking-wider flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5 text-amber-700" />
                  Past Paper
                </span>
                <span className="text-xs font-bold text-slate-500">
                  {selectedPastPaper.subject} • {selectedPastPaper.year || 2025}
                </span>
                {selectedPastPaper.medium && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                    {selectedPastPaper.medium} Medium
                  </span>
                )}
              </div>
              <button
                type="button"
                aria-label="Close past paper modal"
                onClick={() => {
                  setSelectedPastPaper(null);
                  setIsTimerRunning(false);
                }}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Title & Meta Banner */}
            <div className="p-6 pb-4 bg-gradient-to-r from-primary/5 to-transparent border-b border-border flex flex-col sm:flex-row gap-4 items-start justify-between">
              <div className="space-y-1 flex-1">
                <h3 className="text-lg font-black text-foreground leading-snug">
                  {selectedPastPaper.title}
                </h3>
                <p className="text-xs text-slate-500">
                  Published by <strong className="text-slate-700">{selectedPastPaper.author}</strong>
                </p>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-4 max-h-[60vh] overflow-y-auto text-xs">
              <p className="text-slate-600 leading-relaxed">
                {selectedPastPaper.description}
              </p>

              <div className={`bg-background p-4 rounded-2xl border border-border grid grid-cols-2 ${detectedPastPaperPages ? "sm:grid-cols-3" : "sm:grid-cols-2"} gap-3 text-[11px]`}>
                <div>
                  <span className="text-slate-400 font-bold uppercase block text-[9px]">Exam Year</span>
                  <span className="font-black text-foreground text-sm">{selectedPastPaper.year || 2025}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase block text-[9px]">Language Medium</span>
                  <span className="font-black text-foreground text-sm">{selectedPastPaper.medium || "Tamil"}</span>
                </div>
                {detectedPastPaperPages ? (
                  <div>
                    <span className="text-slate-400 font-bold uppercase block text-[9px]">Total Pages</span>
                    <span className="font-black text-foreground text-sm">
                      {detectedPastPaperPages} {detectedPastPaperPages === 1 ? "Page" : "Pages"}
                    </span>
                  </div>
                ) : null}
              </div>

              {selectedPastPaper.sampleContent && selectedPastPaper.sampleContent.length > 0 ? (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Question Paper Extract:
                  </h4>
                  {selectedPastPaper.sampleContent.map((sample, idx) => (
                    <div key={idx} className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2">
                      <h5 className="font-bold text-foreground">{sample.chapterTitle}</h5>
                      <pre className="font-mono text-xs text-slate-800 whitespace-pre-wrap leading-relaxed font-sans">
                        {sample.text}
                      </pre>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-slate-600">
                  Complete question paper formatted for examinations.
                </div>
              )}
            </div>

            {/* Modal Footer Actions */}
            <div className="p-6 border-t border-border bg-background flex flex-wrap items-center justify-between gap-3">
              <button
                onClick={() => toggleSaveResource(selectedPastPaper.id)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${savedResourceIds.includes(selectedPastPaper.id)
                  ? "bg-accent-soft text-accent-hover border-[#fde4af]"
                  : "border-slate-300 text-slate-600 hover:bg-slate-100"
                  }`}
              >
                <Bookmark className="h-4 w-4" />
                <span>{savedResourceIds.includes(selectedPastPaper.id) ? "Saved" : "Save Paper"}</span>
              </button>

              <div className="flex items-center gap-3">
                {selectedPastPaper.allowDownload && (
                  <button
                    onClick={() => handleDownloadResource(selectedPastPaper)}
                    className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-primary text-primary hover:bg-primary-soft font-bold text-xs transition-colors"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download Paper</span>
                  </button>
                )}

                <button
                  onClick={() => handleLaunchViewer(selectedPastPaper)}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-md transition-all hover:scale-[1.02]"
                >
                  <Eye className="h-4 w-4" />
                  <span>Open Full PDF Viewer</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 3. INTERACTIVE DIGITAL BOOK READER MODAL */}
      {/* ------------------------------------------------------------- */}
      {activeReaderResource && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col">
          {/* Reader Top Bar */}
          <div
            className={`px-4 sm:px-6 py-3 border-b flex items-center justify-between transition-colors ${readerTheme === "dark"
              ? "bg-slate-900 border-slate-800 text-white"
              : readerTheme === "sepia"
                ? "bg-[#fbf0d9] border-[#e8d8b8] text-[#5f4b32]"
                : "bg-white border-slate-200 text-foreground"
              }`}
          >
            <div className="flex items-center gap-3">
              <button
                onClick={() => setActiveReaderResource(null)}
                className="p-1.5 rounded-lg hover:bg-black/10 transition-colors"
                title="Exit Reader"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <div>
                <h3 className="font-bold text-xs sm:text-sm line-clamp-1">
                  {activeReaderResource.title}
                </h3>
                <p className="text-[10px] opacity-75">By {activeReaderResource.author}</p>
              </div>
            </div>

            {/* Reader Controls: Theme & Font Size */}
            <div className="flex items-center gap-2 sm:gap-4">
              {/* Font Size controls */}
              <div className="flex items-center gap-1 bg-black/5 p-1 rounded-lg">
                <button
                  onClick={() => setReaderFontSize("small")}
                  className={`px-2 py-0.5 text-xs rounded font-bold ${readerFontSize === "small" ? "bg-white shadow-xs" : "opacity-60"
                    }`}
                  title="Small Text"
                >
                  A-
                </button>
                <button
                  onClick={() => setReaderFontSize("medium")}
                  className={`px-2 py-0.5 text-xs rounded font-bold ${readerFontSize === "medium" ? "bg-white shadow-xs" : "opacity-60"
                    }`}
                  title="Medium Text"
                >
                  A
                </button>
                <button
                  onClick={() => setReaderFontSize("large")}
                  className={`px-2 py-0.5 text-xs rounded font-bold ${readerFontSize === "large" ? "bg-white shadow-xs" : "opacity-60"
                    }`}
                  title="Large Text"
                >
                  A+
                </button>
              </div>

              {/* Theme switch */}
              <div className="flex items-center gap-1 bg-black/5 p-1 rounded-lg">
                <button
                  onClick={() => setReaderTheme("light")}
                  className={`p-1 rounded ${readerTheme === "light" ? "bg-white shadow-xs" : "opacity-60"}`}
                  title="Light Theme"
                >
                  <Sun className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setReaderTheme("sepia")}
                  className={`p-1 rounded ${readerTheme === "sepia" ? "bg-[#e8d8b8] shadow-xs" : "opacity-60"}`}
                  title="Sepia Theme"
                >
                  <Coffee className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setReaderTheme("dark")}
                  className={`p-1 rounded ${readerTheme === "dark" ? "bg-slate-700 text-white shadow-xs" : "opacity-60"}`}
                  title="Dark Theme"
                >
                  <Moon className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Close Button */}
              <button
                type="button"
                aria-label="Close book reader"
                onClick={() => setActiveReaderResource(null)}
                className="p-1.5 rounded-lg hover:bg-black/10 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Reader Main Layout */}
          <div className="flex-1 flex overflow-hidden">
            {/* Table of Contents Drawer */}
            {readerIsSidebarOpen && activeReaderResource.sampleContent && (
              <div
                className={`w-64 border-r overflow-y-auto hidden md:block p-4 space-y-2 shrink-0 ${readerTheme === "dark"
                  ? "bg-slate-900 border-slate-800 text-slate-300"
                  : readerTheme === "sepia"
                    ? "bg-[#f5e7c8] border-[#e8d8b8] text-[#5f4b32]"
                    : "bg-slate-50 border-slate-200 text-slate-700"
                  }`}
              >
                <h4 className="text-[11px] font-bold uppercase tracking-wider opacity-60">
                  Contents & Chapters
                </h4>
                <div className="space-y-1">
                  {(activeReaderResource.sampleContent || []).map((chapter, idx) => (
                    <button
                      key={idx}
                      onClick={() => setReaderCurrentChapterIndex(idx)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold transition-all ${readerCurrentChapterIndex === idx
                        ? "bg-primary text-white shadow-xs"
                        : "hover:bg-black/5"
                        }`}
                    >
                      <p className="line-clamp-1">{chapter.chapterTitle}</p>
                      <p className="text-[10px] opacity-75 font-mono">Page {chapter.pageNumber}</p>
                    </button>
                  ))}
                  {(!activeReaderResource.sampleContent || activeReaderResource.sampleContent.length === 0) && (
                    <p className="text-xs text-slate-400 italic p-2">Full reader view active</p>
                  )}
                </div>
              </div>
            )}

            {/* Reader Content Page View */}
            <div
              className={`flex-1 overflow-y-auto p-6 sm:p-12 flex justify-center ${readerTheme === "dark"
                ? "bg-slate-950 text-slate-200"
                : readerTheme === "sepia"
                  ? "bg-[#fbf0d9] text-[#4a3928]"
                  : "bg-background text-foreground"
                }`}
            >
              <div className="max-w-2xl w-full space-y-6">
                {activeReaderResource.sampleContent &&
                  activeReaderResource.sampleContent[readerCurrentChapterIndex] ? (
                  <>
                    <div className="border-b pb-4 border-current/10">
                      <span className="text-[11px] font-mono opacity-60">
                        CHAPTER {readerCurrentChapterIndex + 1}
                      </span>
                      <h2 className="text-xl sm:text-2xl font-bold mt-1">
                        {
                          activeReaderResource.sampleContent[readerCurrentChapterIndex]
                            .chapterTitle
                        }
                      </h2>
                    </div>

                    <div
                      className={`leading-relaxed tracking-normal font-serif ${readerFontSize === "small"
                        ? "text-sm leading-6"
                        : readerFontSize === "large"
                          ? "text-lg leading-8"
                          : "text-base leading-7"
                        }`}
                    >
                      <p className="text-justify indent-6">
                        {activeReaderResource.sampleContent[readerCurrentChapterIndex].text}
                      </p>

                      <p className="mt-4 text-justify indent-6">
                        Furthermore, detailed laboratory results and model problem solutions demonstrate
                        that applying systematic principles significantly reduces student calculation
                        errors. Key formulas should always be stated clearly with respective physical
                        units before numerical substitution.
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="text-center py-16 space-y-2 opacity-60">
                    <p className="text-sm">Sample chapter preview rendered.</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Reader Bottom Navigation Bar */}
          <div
            className={`px-6 py-3 border-t flex items-center justify-between text-xs font-semibold ${readerTheme === "dark"
              ? "bg-slate-900 border-slate-800 text-slate-400"
              : readerTheme === "sepia"
                ? "bg-[#fbf0d9] border-[#e8d8b8] text-[#5f4b32]"
                : "bg-white border-slate-200 text-slate-600"
              }`}
          >
            <button
              disabled={readerCurrentChapterIndex === 0}
              onClick={() => setReaderCurrentChapterIndex((prev) => Math.max(0, prev - 1))}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-current/20 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-black/5"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Previous Chapter</span>
            </button>

            <span>
              Chapter {readerCurrentChapterIndex + 1} of{" "}
              {activeReaderResource.sampleContent?.length || 1}
            </span>

            <button
              disabled={
                !activeReaderResource.sampleContent ||
                readerCurrentChapterIndex >= activeReaderResource.sampleContent.length - 1
              }
              onClick={() =>
                setReaderCurrentChapterIndex((prev) =>
                  Math.min(
                    (activeReaderResource.sampleContent?.length || 1) - 1,
                    prev + 1
                  )
                )
              }
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-current/20 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-black/5"
            >
              <span>Next Chapter</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 4. INTERACTIVE TUTE / STUDY MATERIAL VIEWER MODAL */}
      {/* ------------------------------------------------------------- */}
      {activeViewerResource && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col">
          {/* Top Control Bar */}
          <div className="bg-slate-900 text-white px-6 py-3 flex items-center justify-between border-b border-slate-800">
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Back from viewer"
                onClick={() => setActiveViewerResource(null)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <div>
                <h3 className="font-bold text-sm line-clamp-1">{activeViewerResource.title}</h3>
                <p className="text-[10px] text-slate-400">
                  {activeViewerResource.subject} · {activeViewerResource.topic || "Syllabus Module"}
                </p>
              </div>
            </div>

            {/* Viewer Zoom & Actions */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1 bg-slate-800 px-2 py-1 rounded-lg text-xs">
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => setViewerZoom((z) => Math.max(75, z - 25))}
                  className="p-1 hover:text-emerald-400"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="px-1 text-[11px] font-mono">{viewerZoom}%</span>
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => setViewerZoom((z) => Math.min(175, z + 25))}
                  className="p-1 hover:text-emerald-400"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>

              {viewerDocumentUrl && (
                <a
                  href={viewerDocumentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors"
                  title="Open file in separate tab"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open in Tab</span>
                </a>
              )}

              {activeViewerResource.allowDownload && (
                <button
                  onClick={() => handleDownloadResource(activeViewerResource)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </button>
              )}

              <button
                type="button"
                aria-label="Close material viewer"
                onClick={() => setActiveViewerResource(null)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Real PDF & Document Full Viewer */}
          <div className="flex-1 bg-slate-900 overflow-hidden flex flex-col items-center justify-center p-2 sm:p-4">
            {viewerDocumentUrl ? (
              activeViewerResource.fileType?.toLowerCase().includes("doc") ? (
                <div className="w-full h-full flex flex-col items-center justify-center bg-white rounded-2xl p-8 text-center space-y-4 max-w-xl mx-auto shadow-2xl">
                  <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                    <FileText className="w-8 h-8" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-800">
                    {activeViewerResource.fileName || activeViewerResource.title}
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md leading-relaxed">
                    Word document ({activeViewerResource.fileSize}). Preview via Google Docs viewer or download the original file to view and edit in Word.
                  </p>
                  <div className="flex items-center justify-center gap-3 pt-2">
                    <a
                      href={`https://docs.google.com/viewer?url=${encodeURIComponent(viewerDocumentUrl)}&embedded=true`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-2 transition-colors"
                    >
                      <ExternalLink className="w-4 h-4" /> Open in Google Docs
                    </a>
                    {activeViewerResource.allowDownload && (
                      <button
                        onClick={() => handleDownloadResource(activeViewerResource)}
                        className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs flex items-center gap-2 transition-colors"
                      >
                        <Download className="w-4 h-4" /> Download File
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <iframe
                  src={`${viewerDocumentUrl}#toolbar=1&navpanes=1`}
                  className="w-full h-full rounded-2xl bg-white border-0 shadow-2xl"
                  title={activeViewerResource.title}
                />
              )
            ) : (
              <div className="text-center text-slate-400 space-y-2">
                <FileText className="w-12 h-12 mx-auto text-slate-600 animate-pulse" />
                <p className="text-sm font-semibold">Loading document preview...</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 5. TEACHER UPLOAD & EDIT RESOURCE MODAL */}
      {/* ------------------------------------------------------------- */}
      {isUploadModalOpen && (
        <TeacherUploadModal
          resource={editingResource}
          availableSubjects={availableSubjects}
          onClose={() => {
            setIsUploadModalOpen(false);
            setEditingResource(null);
          }}
          onSave={(data, publish) => {
            if (editingResource) {
              updateLibraryResource(editingResource.id, {
                ...data,
                status: publish ? "published" : "draft"
              });
            } else {
              createLibraryResource({
                ...data,
                status: publish ? "published" : "draft"
              });
            }
            setIsUploadModalOpen(false);
            setEditingResource(null);
          }}
        />
      )}

      {/* ------------------------------------------------------------- */}
      {/* 6. DELETE CONFIRMATION MODAL */}
      {/* ------------------------------------------------------------- */}
      {resourceToDelete && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-slate-200 shadow-xl space-y-4">
            <div className="h-10 w-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-foreground">Delete Library Resource?</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Are you sure you want to permanently delete{" "}
                <span className="font-bold text-slate-700">&quot;{resourceToDelete.title}&quot;</span>? This
                will remove student access and saved bookmarks.
              </p>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setResourceToDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  deleteLibraryResource(resourceToDelete.id);
                  setResourceToDelete(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors"
              >
                Delete Resource
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 7. EXCLUSIVE SUBSCRIBER RESOURCE MODAL */}
      {/* ------------------------------------------------------------- */}
      {lockedResourceModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full border border-slate-200 shadow-2xl p-6 space-y-5 animate-in fade-in zoom-in-95 duration-150 my-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 shadow-xs">
                  <Lock className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-foreground">Exclusive Subscriber Access</h3>
                  <p className="text-[11px] text-slate-500">Reserved for enrolled tuition subscribers</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close subscriber access dialog"
                onClick={() => setLockedResourceModal(null)}
                className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Resource Preview Card */}
            <div className="p-3.5 rounded-2xl bg-background border border-border flex items-start gap-3">
              <div className="h-14 w-11 rounded-lg overflow-hidden bg-slate-200 shrink-0 border border-slate-300 shadow-xs">
                <Image
                  src={lockedResourceModal.coverImage}
                  alt={lockedResourceModal.title}
                  width={44}
                  height={56}
                  unoptimized
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[9px] font-extrabold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full uppercase">
                    {lockedResourceModal.resourceType === "past_paper"
                      ? "Past Paper & Scheme"
                      : lockedResourceModal.resourceType === "book"
                        ? "Textbook"
                        : "Revision Tute"}
                  </span>
                  <span className="text-[10px] font-bold text-slate-500">{lockedResourceModal.subject}</span>
                </div>
                <h4 className="font-bold text-xs text-foreground mt-1 line-clamp-2 leading-snug">
                  {lockedResourceModal.title}
                </h4>
                <p className="text-[11px] text-slate-500 font-semibold mt-0.5">
                  Author: <span className="text-primary font-bold">{lockedResourceModal.author}</span>
                </p>
              </div>
            </div>

            {/* Tutor Package Information Card */}
            <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-50/90 to-orange-50/90 border border-amber-200/80 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800 bg-amber-200/60 px-2 py-0.5 rounded-md">
                    Tuition Package
                  </span>
                  <h4 className="text-xs font-bold text-amber-950 mt-1">
                    {lockedResourceModal.packageName || `${lockedResourceModal.subject} Masterclass Package`}
                  </h4>
                </div>
                <div className="text-right">
                  <p className="text-lg font-black text-amber-950">
                    LKR {(lockedResourceModal.packagePrice || 3500).toLocaleString()}
                  </p>
                  <p className="text-[10px] text-amber-700 font-medium">/ month</p>
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-amber-200/70 text-xs text-amber-900">
                <div className="flex items-center gap-2 text-[11px]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>Immediate unlock for all past papers &amp; schemes by {lockedResourceModal.author}</span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>Weekly live interactive classes &amp; HD recordings</span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>Personal doubt clearing and model answer evaluation</span>
                </div>
              </div>
            </div>

            {/* Subscription CTA Action */}
            <div className="space-y-2 pt-1">
              <button
                onClick={async () => {
                  const pkgId = lockedResourceModal.packageId;
                  if (pkgId) {
                    try {
                      const res = await api.students.subscribePackage(pkgId);
                      if (res?.success) {
                        setExtraSubscribedPackageIds((prev) => [
                          ...prev,
                          pkgId,
                          lockedResourceModal.teacherId || "",
                        ]);
                        addToast({
                          type: "success",
                          title: "Package Subscribed! 🎉",
                          message: `You are now subscribed to ${lockedResourceModal.author}'s package. All exclusive materials are unlocked!`,
                        });
                        setLockedResourceModal(null);
                        return;
                      }
                    } catch (e: unknown) {
                      console.warn("Direct subscribe error:", e);
                    }
                  }
                  addToast({
                    type: "info",
                    title: "Subscription Required",
                    message: `Please subscribe to ${lockedResourceModal.author}'s package to access this exclusive material.`,
                  });
                  setLockedResourceModal(null);
                }}
                className="w-full py-3 rounded-xl bg-primary hover:bg-primary-hover text-white font-extrabold text-xs shadow-md transition-all flex items-center justify-center gap-2 hover:scale-[1.01]"
              >
                <Sparkles className="h-4 w-4 text-amber-300" />
                <span>Subscribe to Unlock Now • LKR {(lockedResourceModal.packagePrice || 3500).toLocaleString()}/mo</span>
              </button>
              <button
                onClick={() => setLockedResourceModal(null)}
                className="w-full py-2 text-center text-xs text-slate-500 hover:text-slate-700 font-semibold"
              >
                Maybe Later
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// =====================================================================
// TEACHER UPLOAD FORM COMPONENT
// =====================================================================
interface TeacherUploadModalProps {
  resource: LibraryResource | null;
  availableSubjects: string[];
  onClose: () => void;
  onSave: (data: Partial<LibraryResource> & { file?: File }, publish: boolean) => void;
}

function TeacherUploadModal({
  resource,
  availableSubjects,
  onClose,
  onSave
}: TeacherUploadModalProps) {
  const { currentUser, t } = useApp();

  const [title, setTitle] = useState(resource?.title || "");
  const [resourceType, setResourceType] = useState<LibraryResourceType>(
    resource?.resourceType || "tute"
  );
  const [subject, setSubject] = useState(resource?.subject || availableSubjects[0] || "Combined Mathematics");
  const [author, setAuthor] = useState(resource?.author || currentUser.name || "Educator");
  const [description, setDescription] = useState(resource?.description || "");
  const [topic, setTopic] = useState(resource?.topic || "");
  const [category, setCategory] = useState(resource?.category || "Advanced Level");
  const [fileType, setFileType] = useState(resource?.fileType || "PDF");
  const [fileSize, setFileSize] = useState(resource?.fileSize || "4.5 MB");
  const [pageCount, setPageCount] = useState<number | undefined>(resource?.pageCount);
  const [fileUrl, setFileUrl] = useState<string | null>(resource?.fileUrl || null);
  const [fileName, setFileName] = useState<string>(resource?.fileName || "");
  const [rawFile, setRawFile] = useState<File | null>(null);
  const [isUploadingFile, setIsUploadingFile] = useState(false);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setRawFile(file);
      setFileName(file.name);
      const ext = file.name.split(".").pop()?.toUpperCase() || "PDF";
      setFileType(ext);
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      setFileSize(`${sizeMb} MB`);
      setError(null);

      if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
        extractPdfPageCount(file).then((count) => {
          if (count && count > 0) {
            setPageCount(count);
          }
        });
      }

      // New resources do not have an entityId yet — defer MinIO upload to api.resources.create on Save (CRIT-04)
      if (!resource?.id) {
        return;
      }

      setIsUploadingFile(true);
      try {
        const uploadRes = await api.resources.uploadFile(file, "RESOURCE_DOCUMENT", resource.id);
        if (uploadRes?.success && uploadRes.data?.fileUrl) {
          setFileUrl(uploadRes.data.fileUrl);
          if (uploadRes.data.fileName) setFileName(uploadRes.data.fileName);
          if (uploadRes.data.fileSize) setFileSize(uploadRes.data.fileSize);
        } else {
          setError(t.common.fileUploadFailed);
        }
      } catch {
        setError(t.common.fileUploadNetworkError);
      } finally {
        setIsUploadingFile(false);
      }
    }
  };
  const [visibility, setVisibility] = useState<"public" | "subscribers_only" | "class_only" | "private">(
    resource?.visibility || "subscribers_only"
  );

  // Available packages for this tutor
  const [tutorPackages, setTutorPackages] = useState<TutorPackageOption[]>([]);

  const [selectedPackageId, setSelectedPackageId] = useState<string>(
    resource?.packageId || ""
  );
  const [selectedPackageName, setSelectedPackageName] = useState<string>(
    resource?.packageName || ""
  );
  const [selectedPackagePrice, setSelectedPackagePrice] = useState<number>(
    resource?.packagePrice || 0
  );

  useEffect(() => {
    api.packages
      .getMyPackages()
      .then((res) => {
        if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
          setTutorPackages(res.data);
          if (!resource?.packageId) {
            const first = res.data[0];
            setSelectedPackageId(first.id);
            setSelectedPackageName(first.title);
            setSelectedPackagePrice(first.price || first.monthlyFeeLkr || 0);
          }
        }
      })
      .catch((err) => {
        console.warn("Could not fetch tutor packages:", err);
      });
  }, [resource]);
  const [allowDownload, setAllowDownload] = useState<boolean>(
    resource ? resource.allowDownload : true
  );

  // Past paper specific fields
  const [year, setYear] = useState<number>(resource?.year || 2025);
  const [medium, setMedium] = useState<"Tamil" | "English" | "Sinhala" | "Trilingual" | "All">(
    resource?.medium || "Tamil"
  );
  const [examType, setExamType] = useState<
    "G.C.E. Advanced Level" | "G.C.E. Ordinary Level" | "Provincial Term Test" | "School Model Paper"
  >(resource?.examType || "G.C.E. Advanced Level");
  const [paperPart, setPaperPart] = useState<
    "Paper I (MCQ)" | "Paper II (Structured & Essay)" | "Complete Set (Paper I + II)" | "Marking Scheme"
  >(resource?.paperPart || "Complete Set (Paper I + II)");
  const [hasMarkingScheme, setHasMarkingScheme] = useState<boolean>(
    resource?.hasMarkingScheme ?? true
  );
  const [markingSchemeNotes, setMarkingSchemeNotes] = useState<string>(
    resource?.markingSchemeNotes || ""
  );
  const [timeAllowedMinutes, setTimeAllowedMinutes] = useState<number>(
    resource?.timeAllowedMinutes || 180
  );

  // Cover image preset picker
  const coverPresets = [
    {
      label: "Mathematics & Vectors",
      url: "https://images.unsplash.com/photo-1635070041078-e363dbe005cb?w=600&auto=format&fit=crop&q=80"
    },
    {
      label: "Physics & Waves",
      url: "https://images.unsplash.com/photo-1636466497217-26a8cbeaf0aa?w=600&auto=format&fit=crop&q=80"
    },
    {
      label: "Chemistry Lab",
      url: "https://images.unsplash.com/photo-1532094349884-543bc11b234d?w=600&auto=format&fit=crop&q=80"
    },
    {
      label: "Biology & Botany",
      url: "https://images.unsplash.com/photo-1530595467537-0b5996c41f2d?w=600&auto=format&fit=crop&q=80"
    },
    {
      label: "ICT & Computing",
      url: "https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=600&auto=format&fit=crop&q=80"
    },
    {
      label: "Literature & Arts",
      url: "https://images.unsplash.com/photo-1457369804613-52c61a468e7d?w=600&auto=format&fit=crop&q=80"
    }
  ];

  const [coverImage, setCoverImage] = useState(
    resource?.coverImage || coverPresets[0].url
  );

  // Form error validation
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (publish: boolean) => {
    if (isUploadingFile) {
      setError("Please wait for file upload to finish before saving.");
      return;
    }
    if (!title.trim()) {
      setError("Please provide a resource title.");
      return;
    }
    if (!subject.trim()) {
      setError("Please select or enter a subject.");
      return;
    }
    if (!author.trim()) {
      setError("Please specify the author/teacher name.");
      return;
    }

    const isSubOnly = visibility === "subscribers_only" || visibility === "private";

    setError(null);
    onSave(
      {
        title,
        resourceType,
        subject,
        author,
        description,
        topic: resourceType === "tute" ? topic : undefined,
        category: resourceType === "past_paper" ? "Past Papers & Model Exams" : category,
        coverImage,
        fileUrl: fileUrl || undefined,
        file: rawFile || undefined,
        fileName: fileName || `${title.trim().replace(/\s+/g, "_")}.${fileType.toLowerCase()}`,
        fileType,
        fileSize,
        pageCount: pageCount || undefined,
        visibility: isSubOnly ? "subscribers_only" : "public",
        packageId: isSubOnly ? selectedPackageId : undefined,
        packageName: isSubOnly ? selectedPackageName : undefined,
        packagePrice: isSubOnly ? selectedPackagePrice : undefined,
        teacherId: currentUser.id,
        isOwner: true,
        allowDownload,
        year: resourceType === "past_paper" ? Number(year) : undefined,
        medium: resourceType === "past_paper" ? medium : undefined,
        examType: resourceType === "past_paper" ? examType : undefined,
        paperPart: resourceType === "past_paper" ? paperPart : undefined,
        hasMarkingScheme: resourceType === "past_paper" ? hasMarkingScheme : undefined,
        markingSchemeUrl: resourceType === "past_paper" && hasMarkingScheme ? "https://www.doenets.lk" : undefined,
        markingSchemePages: resourceType === "past_paper" && hasMarkingScheme ? 8 : undefined,
        markingSchemeNotes: resourceType === "past_paper" ? markingSchemeNotes : undefined,
        timeAllowedMinutes: resourceType === "past_paper" ? Number(timeAllowedMinutes) : undefined
      },
      publish
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-xl w-full border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-6">
        {/* Header */}
        <div className="p-6 border-b border-border flex items-center justify-between bg-background">
          <div>
            <h3 className="font-extrabold text-base text-foreground">
              {resource ? "Edit Library Resource" : "Upload Educational Resource"}
            </h3>
            <p className="text-xs text-slate-500">
              Provide resource details, subject curriculum, and attach learning materials.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close upload resource modal"
            onClick={onClose}
            className="p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Resource Type Selection */}
          <div className="space-y-1.5">
            <label className="font-bold text-slate-700">Resource Type *</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setResourceType("book")}
                className={`p-3 rounded-xl border flex items-center gap-2.5 transition-all text-left ${resourceType === "book"
                  ? "bg-purple-50/70 border-purple-300 text-purple-900 shadow-xs ring-1 ring-purple-400/30"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
              >
                <BookOpen className="h-4 w-4 text-purple-600 shrink-0" />
                <div>
                  <p className="font-bold">Book / Textbook</p>
                  <p className="text-[10px] text-slate-400">Curriculum reference</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setResourceType("tute")}
                className={`p-3 rounded-xl border flex items-center gap-2.5 transition-all text-left ${resourceType === "tute"
                  ? "bg-primary-soft border-primary-soft-border text-primary shadow-xs ring-1 ring-primary/30"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
              >
                <FileText className="h-4 w-4 text-primary shrink-0" />
                <div>
                  <p className="font-bold">Tute / Material</p>
                  <p className="text-[10px] text-slate-400">Notes & cheat-sheet</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setResourceType("past_paper")}
                className={`p-3 rounded-xl border flex items-center gap-2.5 transition-all text-left ${resourceType === "past_paper"
                  ? "bg-amber-50/80 border-amber-300 text-amber-950 shadow-xs ring-1 ring-amber-400/40"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
              >
                <GraduationCap className="h-4 w-4 text-amber-600 shrink-0" />
                <div>
                  <p className="font-bold">Past Paper & Scheme</p>
                  <p className="text-[10px] text-slate-400">Exams & marking rubric</p>
                </div>
              </button>
            </div>
          </div>

          {/* Past Paper Specific Configuration Section */}
          {resourceType === "past_paper" && (
            <div className="p-3.5 rounded-2xl bg-amber-50/50 border border-amber-200/70 space-y-3 animate-in fade-in duration-150">
              <div className="flex items-center gap-2 text-amber-900 font-bold">
                <Award className="h-4 w-4 text-amber-600" />
                <span>Past Paper & Marking Scheme Details</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 text-[11px]">Exam Year *</label>
                  <CustomSelect
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-amber-200 bg-white text-xs font-semibold"
                  >
                    {EXAM_YEARS.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </CustomSelect>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-slate-700 text-[11px]">Medium *</label>
                  <CustomSelect
                    value={medium}
                    onChange={(e) => setMedium(e.target.value as "Tamil" | "English" | "Sinhala" | "Trilingual" | "All")}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-amber-200 bg-white text-xs font-semibold"
                  >
                    <option value="Tamil">Tamil (தமிழ்)</option>
                    <option value="English">English</option>
                    <option value="Sinhala">Sinhala (සිංහල)</option>
                    <option value="Trilingual">Trilingual</option>
                  </CustomSelect>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-slate-700 text-[11px]">Exam Level *</label>
                  <CustomSelect
                    value={examType}
                    onChange={(e) => setExamType(e.target.value as "G.C.E. Advanced Level" | "G.C.E. Ordinary Level" | "Provincial Term Test" | "School Model Paper")}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-amber-200 bg-white text-xs font-semibold"
                  >
                    <option value="G.C.E. Advanced Level">G.C.E. A/L</option>
                    <option value="G.C.E. Ordinary Level">G.C.E. O/L</option>
                    <option value="Provincial Term Test">Provincial / Model</option>
                    <option value="School Model Paper">School Model Paper</option>
                  </CustomSelect>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-slate-700 text-[11px]">Component</label>
                  <CustomSelect
                    value={paperPart}
                    onChange={(e) => setPaperPart(e.target.value as "Paper I (MCQ)" | "Paper II (Structured & Essay)" | "Complete Set (Paper I + II)" | "Marking Scheme")}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-amber-200 bg-white text-xs font-semibold"
                  >
                    <option value="Complete Set (Paper I + II)">Both (Paper I + II)</option>
                    <option value="Paper I (MCQ)">Paper I (MCQ)</option>
                    <option value="Paper II (Structured & Essay)">Paper II (Essay)</option>
                    <option value="Marking Scheme">Marking Scheme Only</option>
                  </CustomSelect>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <div className="flex items-center gap-2 p-2 rounded-xl bg-white border border-amber-200/80">
                  <input
                    type="checkbox"
                    id="hasSchemeCheckbox"
                    checked={hasMarkingScheme}
                    onChange={(e) => setHasMarkingScheme(e.target.checked)}
                    className="h-4 w-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                  />
                  <label htmlFor="hasSchemeCheckbox" className="text-[11px] font-bold text-slate-700 cursor-pointer">
                    Official Marking Scheme Attached
                  </label>
                </div>

                <div className="flex items-center gap-2 p-2 rounded-xl bg-white border border-amber-200/80">
                  <Clock className="h-4 w-4 text-amber-600 shrink-0" />
                  <span className="text-[11px] font-bold text-slate-700">Timer:</span>
                  <input
                    type="number"
                    value={timeAllowedMinutes}
                    onChange={(e) => setTimeAllowedMinutes(Number(e.target.value))}
                    min={30}
                    max={360}
                    step={15}
                    className="w-16 px-2 py-0.5 rounded border border-slate-200 text-xs font-bold text-center"
                  />
                  <span className="text-[11px] text-slate-500">mins (practice)</span>
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 text-[11px]">
                  Chief Examiner / Scheme Notes
                </label>
                <input
                  type="text"
                  placeholder="e.g. Department of Examinations official marking scheme with step marks and common student errors."
                  value={markingSchemeNotes}
                  onChange={(e) => setMarkingSchemeNotes(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-amber-200 bg-white text-xs"
                />
              </div>
            </div>
          )}

          {/* Title */}
          <div className="space-y-1">
            <label className="font-bold text-slate-700">Resource Title *</label>
            <input
              type="text"
              placeholder={
                resourceType === "past_paper"
                  ? "e.g. 2025 G.C.E. A/L Combined Mathematics Past Paper & Scheme"
                  : "e.g. Mechanics & Circular Motion Comprehensive Revision"
              }
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-border-strong text-xs focus:ring-2 focus:ring-primary/20 focus:border-primary bg-background"
            />
          </div>

          {/* Subject & Author */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-bold text-slate-700">Subject *</label>
              <CustomSelect
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-border-strong text-xs bg-white text-slate-700 font-semibold focus:ring-2 focus:ring-primary/20"
              >
                {availableSubjects.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
                <option value="General Science">General Science</option>
                <option value="Economics">Economics</option>
              </CustomSelect>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700">Author / Teacher *</label>
              <input
                type="text"
                placeholder={resourceType === "past_paper" ? "Department of Examinations, Sri Lanka" : "Author Name"}
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-border-strong text-xs bg-background focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          {/* Topic (for Tutes) and Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {resourceType === "tute" && (
              <div className="space-y-1">
                <label className="font-bold text-slate-700">Topic / Module</label>
                <input
                  type="text"
                  placeholder="e.g. Unit 3: Rotational Mechanics"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-border-strong text-xs bg-background focus:ring-2 focus:ring-primary/20"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="font-bold text-slate-700">Category</label>
              <CustomSelect
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-border-strong text-xs bg-white text-slate-700 font-semibold focus:ring-2 focus:ring-primary/20"
              >
                <option value="Advanced Level">Advanced Level</option>
                <option value="Ordinary Level">Ordinary Level</option>
                <option value="STEM & Computing">STEM & Computing</option>
                <option value="Tute & Problem Pack">Tute & Problem Pack</option>
                <option value="Past Papers & Model Exams">Past Papers & Model Exams</option>
                <option value="Reference & Handbook">Reference & Handbook</option>
              </CustomSelect>
            </div>
          </div>

          {/* Description */}
          <div className="space-y-1">
            <label className="font-bold text-slate-700">Description</label>
            <textarea
              rows={3}
              placeholder="Outline what students will learn, problem types covered, and study advice..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-border-strong text-xs bg-background focus:ring-2 focus:ring-primary/20"
            />
          </div>

          {/* Cover Image Selector */}
          <div className="space-y-1.5">
            <label className="font-bold text-slate-700">Cover Thumbnail</label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {coverPresets.map((preset, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Select cover ${preset.label}`}
                  onClick={() => setCoverImage(preset.url)}
                  className={`relative aspect-[3/4] rounded-lg overflow-hidden border-2 transition-all ${coverImage === preset.url
                    ? "border-primary shadow-sm ring-2 ring-primary/30"
                    : "border-transparent opacity-60 hover:opacity-100"
                    }`}
                >
                  <Image
                    src={preset.url}
                    alt={preset.label}
                    width={120}
                    height={160}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                  {coverImage === preset.url && (
                    <span className="absolute inset-0 bg-primary/30 flex items-center justify-center text-white">
                      <Check className="h-4 w-4 drop-shadow" />
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Resource File Upload Section */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-bold text-slate-700">Resource File *</label>
              {fileUrl && (
                <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-1">
                  <Check className="h-3 w-3" /> Ready for student download
                </span>
              )}
            </div>
            <label className="block border-2 border-dashed border-primary-soft-border hover:border-primary bg-background hover:bg-primary-soft rounded-xl p-4 text-center space-y-1 cursor-pointer transition-colors">
              <input
                type="file"
                accept=".pdf,.doc,.docx,.epub"
                onChange={handleFileUpload}
                disabled={isUploadingFile}
                className="hidden"
              />
              <UploadCloud className="h-6 w-6 text-primary mx-auto" />
              {isUploadingFile ? (
                <>
                  <p className="font-bold text-primary animate-pulse">Uploading {fileName} ({fileSize})...</p>
                  <p className="text-[10px] text-slate-500">Please wait while the file is attached</p>
                </>
              ) : fileUrl ? (
                <>
                  <p className="font-bold text-foreground">{fileName}</p>
                  <p className="text-[10px] text-emerald-700 font-semibold">
                    ✓ Attached &amp; Saved · {fileType} · {fileSize} · Click to replace
                  </p>
                </>
              ) : (
                <>
                  <p className="font-bold text-foreground">Click to Choose File from Device</p>
                  <p className="text-[10px] text-slate-400">
                    PDF, DOCX, or EPUB up to 100 MB
                  </p>
                </>
              )}
            </label>
            <div className="flex items-center gap-3 pt-1">
              <span className="text-[11px] text-slate-500 font-semibold">Format:</span>
              {(["PDF", "EPUB", "DOCX"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFileType(fmt)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${fileType === fmt
                    ? "bg-primary text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          {/* Access Mode & Visibility Selection */}
          <div className="space-y-3 pt-3 border-t border-border">
            <div className="flex items-center justify-between">
              <div>
                <label className="font-bold text-slate-800 text-xs">Access Mode &amp; Visibility *</label>
                <p className="text-[11px] text-slate-400">Choose who can access, view, and solve this resource</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Option 1: Public */}
              <button
                type="button"
                onClick={() => setVisibility("public")}
                className={`p-3.5 rounded-2xl border text-left flex items-start gap-3 transition-all ${visibility === "public"
                  ? "bg-emerald-50/80 border-emerald-300 text-emerald-950 shadow-xs ring-2 ring-emerald-500/20"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
              >
                <div className={`p-2 rounded-xl shrink-0 mt-0.5 ${visibility === "public" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                  <Globe className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-extrabold text-xs">🌐 Public</p>
                  <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                    Available to all students, tutors, and visitors across the academy. Free educational access.
                  </p>
                </div>
              </button>

              {/* Option 2: Subscribers Only */}
              <button
                type="button"
                onClick={() => setVisibility("subscribers_only")}
                className={`p-3.5 rounded-2xl border text-left flex items-start gap-3 transition-all ${visibility === "subscribers_only" || visibility === "private"
                  ? "bg-amber-50/80 border-amber-300 text-amber-950 shadow-xs ring-2 ring-amber-500/20"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
              >
                <div className={`p-2 rounded-xl shrink-0 mt-0.5 ${visibility === "subscribers_only" || visibility === "private" ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-500"}`}>
                  <Lock className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-extrabold text-xs">🔒 Subscribers Only</p>
                  <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                    Accessible ONLY to you and students subscribed to your tuition package. Locked for other students.
                  </p>
                </div>
              </button>
            </div>

            {/* Tuition Package Dropdown (Shown when Subscribers Only) */}
            {(visibility === "subscribers_only" || visibility === "private") && (
              <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2.5 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-amber-950 text-[11px] flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                    <span>Link to Tuition Package *</span>
                  </label>
                  <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                    LKR {selectedPackagePrice.toLocaleString()} / mo
                  </span>
                </div>
                <CustomSelect
                  value={selectedPackageId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedPackageId(id);
                    const found = tutorPackages.find((p) => p.id === id);
                    if (found) {
                      setSelectedPackageName(found.title);
                      setSelectedPackagePrice(found.price || found.monthlyFeeLkr || 0);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                >
                  {tutorPackages.length === 0 ? (
                    <option value="">General Teacher Subscription</option>
                  ) : (
                    tutorPackages.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        {pkg.title} — LKR {(pkg.price || pkg.monthlyFeeLkr || 0).toLocaleString()} / month {pkg.subject ? `(${pkg.subject})` : ""}
                      </option>
                    ))
                  )}
                </CustomSelect>
                <p className="text-[10px] text-amber-800/80 leading-relaxed">
                  Students without an active monthly subscription to this package will see a &quot;Subscribe to Unlock (LKR {selectedPackagePrice.toLocaleString()})&quot; prompt.
                </p>
              </div>
            )}

            {/* Offline Download Permission */}
            <div className="flex items-center gap-2 pt-2">
              <input
                type="checkbox"
                id="allowDownloadCheck"
                checked={allowDownload}
                onChange={(e) => setAllowDownload(e.target.checked)}
                className="h-4 w-4 text-primary rounded border-slate-300 focus:ring-primary"
              />
              <label htmlFor="allowDownloadCheck" className="text-xs font-semibold text-slate-700 cursor-pointer">
                Permit Offline Download (PDF / material files)
              </label>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-6 border-t border-border bg-background flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors"
          >
            Cancel
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleSubmit(false)}
              className="px-4 py-2.5 rounded-xl border border-border-strong bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors"
            >
              Save Draft
            </button>

            <button
              type="button"
              onClick={() => handleSubmit(true)}
              className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-md transition-all hover:scale-[1.02]"
            >
              Publish Resource
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
