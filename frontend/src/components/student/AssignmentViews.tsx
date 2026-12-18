"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";
import { mergeUniqueById } from "@/lib/pagination";
import type { Assignment } from "@/types/lms";
import {
  FileText,
  UploadCloud,
  Clock,
  FileCheck,
  Send,
  MessageSquare,
  Award,
  Search,
  CheckCircle2,
  AlertCircle,
  Download,
  Copy,
  Check,
  RefreshCw,
  GraduationCap,
  Paperclip,
  X,
  FileCode,
  Lock,
  Edit3
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { CountdownBadge } from "@/components/shared/CountdownBadge";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";

const submissionSchema = z.object({
  textContent: z.string().optional(),
  fileName: z.string().optional()
});

type SubmissionFormData = z.infer<typeof submissionSchema>;

interface BackendAssignmentSubmission {
  id: string;
  studentId?: string;
  status?: string;
  marksObtained?: number;
  teacherFeedback?: string;
  submittedAt?: string;
  markedAt?: string;
  textContent?: string;
  fileAttachmentName?: string;
  fileAttachmentUrl?: string;
}

interface AssignmentWithMySubmission extends Omit<Assignment, "mySubmission" | "attachmentUrl"> {
  course?: { id?: string; title?: string } | null;
  mySubmission?: BackendAssignmentSubmission | null;
  attachmentUrl?: string | null;
  teacherName?: string;
}

export function AssignmentViews() {
  const {
    assignments,
    submissions,
    currentUser,
    authUser,
    submitAssignment,
    selectedAssignmentId,
    setSelectedAssignmentId,
    addToast,
    isFeatureEnabled,
    t,
    setCurrentView
  } = useApp();

  const [backendAssignments, setBackendAssignments] = useState<AssignmentWithMySubmission[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [assignmentsHasMore, setAssignmentsHasMore] = useState(false);
  const [assignmentsNextCursor, setAssignmentsNextCursor] = useState<string | null>(null);
  const [assignmentsError, setAssignmentsError] = useState<string | null>(null);
  const assignmentsInFlightRef = useRef(false);
  const assignmentsReqSeqRef = useRef(0);
  const [activeFilter, setActiveFilter] = useState<"all" | "pending" | "submitted" | "graded">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string>("");
  const [selectedFileSize, setSelectedFileSize] = useState<string>("");
  const [selectedFileDataUrl, setSelectedFileDataUrl] = useState<string>("");
  const [selectedUploadFile, setSelectedUploadFile] = useState<File | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const [declaredHonorCode, setDeclaredHonorCode] = useState(true);

  const [isLoaded, setIsLoaded] = useState(false);
  const ASSIGNMENTS_PAGE_LIMIT = 20;

  // Load assignments from live backend API with cursor pagination
  const fetchAssignmentsPage = useCallback(
    async (opts?: { search?: string; cursor?: string | null; append?: boolean }) => {
      const append = Boolean(opts?.append);
      if (append && assignmentsInFlightRef.current) return;
      assignmentsInFlightRef.current = true;
      const reqSeq = ++assignmentsReqSeqRef.current;

      if (append) {
        setIsLoadingMore(true);
      } else {
        setIsLoading(true);
        setAssignmentsError(null);
      }

      try {
        const isStudentPortal = !append;
        let res: { success?: boolean; data?: unknown; message?: string; pagination?: { hasMore?: boolean; nextCursor?: string | null } } | null = null;
        if (isStudentPortal) {
          try {
            const myRes = await api.students.getMyAssignments();
            if (myRes?.success && Array.isArray(myRes.data)) {
              res = myRes;
            }
          } catch {
            // Fall back to generic assignments endpoint below
          }
        }
        if (!res) {
          res = await api.assignments.getAll({
            limit: ASSIGNMENTS_PAGE_LIMIT,
            search: opts?.search?.trim() || undefined,
            cursor: append ? (opts?.cursor ?? undefined) : undefined,
          });
        }
        if (reqSeq !== assignmentsReqSeqRef.current) return;

        if (res?.success && Array.isArray(res.data)) {
          type RawSubmissionPayload = {
            id?: string;
            studentId?: string;
            status?: string;
            marksObtained?: number | string | null;
            teacherFeedback?: string | null;
            submittedAt?: string | null;
            markedAt?: string | null;
            textContent?: string | null;
            fileAttachmentName?: string | null;
            fileAttachmentUrl?: string | null;
            submissionFileAssetId?: string | null;
            submissionFileAsset?: { id?: string; originalFileName?: string | null } | null;
          };
          const searchTerm = opts?.search?.trim().toLowerCase() || "";
          const normalized: AssignmentWithMySubmission[] = (
            res.data as Array<
              AssignmentWithMySubmission & {
                description?: string | null;
                attachmentFileAssetId?: string | null;
                attachmentFileAsset?: { id?: string; originalFileName?: string | null } | null;
                submission?: RawSubmissionPayload | null;
                mySubmission?: RawSubmissionPayload | null;
              }
            >
          )
            .map((a) => {
              const rawSub = a.mySubmission || a.submission || null;
              const mappedSubmission: BackendAssignmentSubmission | null = rawSub
                ? {
                    id: String(rawSub.id || ""),
                    studentId: rawSub.studentId,
                    status: String(rawSub.status || "submitted").toLowerCase(),
                    marksObtained:
                      rawSub.marksObtained !== undefined && rawSub.marksObtained !== null
                        ? Number(rawSub.marksObtained)
                        : undefined,
                    teacherFeedback: rawSub.teacherFeedback ?? undefined,
                    submittedAt: rawSub.submittedAt ?? undefined,
                    markedAt: rawSub.markedAt ?? undefined,
                    textContent: rawSub.textContent ?? undefined,
                    fileAttachmentName:
                      rawSub.fileAttachmentName ||
                      rawSub.submissionFileAsset?.originalFileName ||
                      (rawSub.submissionFileAssetId ? "Submitted Attachment" : undefined),
                    fileAttachmentUrl:
                      rawSub.fileAttachmentUrl ||
                      (rawSub.submissionFileAssetId ? `file-asset:${rawSub.submissionFileAssetId}` : undefined),
                  }
                : null;
              return {
                ...a,
                instructions: a.instructions || a.description || "",
                topicName: a.topicName || "General Topic",
                attachmentFileAssetId: a.attachmentFileAssetId || undefined,
                attachmentName:
                  a.attachmentName ||
                  a.attachmentFileAsset?.originalFileName ||
                  (a.attachmentFileAssetId ? "Assignment Brief Attachment" : undefined),
                attachmentUrl:
                  a.attachmentUrl ||
                  (a.attachmentFileAssetId ? `file-asset:${a.attachmentFileAssetId}` : undefined),
                mySubmission: mappedSubmission,
              };
            })
            .filter((a) => {
              if (!searchTerm) return true;
              return (
                (a.title || "").toLowerCase().includes(searchTerm) ||
                (a.subjectName || "").toLowerCase().includes(searchTerm) ||
                (a.topicName || "").toLowerCase().includes(searchTerm)
              );
            });
          setBackendAssignments((prev) =>
            append ? mergeUniqueById(prev, normalized) : normalized
          );
          setAssignmentsHasMore(Boolean(res.pagination?.hasMore));
          setAssignmentsNextCursor(res.pagination?.nextCursor ?? null);
          setIsLoaded(true);
        } else if (!append) {
          setAssignmentsError(res?.message || "Could not load assignments.");
        }
      } catch (err) {
        if (reqSeq !== assignmentsReqSeqRef.current) return;
        console.warn("Could not load backend assignments:", err);
        if (!append) {
          setAssignmentsError("Could not load assignments. Please try refreshing.");
        }
      } finally {
        if (reqSeq === assignmentsReqSeqRef.current) {
          setIsLoading(false);
          setIsLoadingMore(false);
          assignmentsInFlightRef.current = false;
        }
      }
    },
    []
  );

  const fetchAssignments = useCallback(async () => {
    setAssignmentsNextCursor(null);
    setAssignmentsHasMore(false);
    await fetchAssignmentsPage({ search: searchQuery, cursor: null, append: false });
  }, [fetchAssignmentsPage, searchQuery]);

  const handleLoadMoreAssignments = useCallback(() => {
    if (!assignmentsHasMore || !assignmentsNextCursor || isLoadingMore || assignmentsInFlightRef.current) {
      return;
    }
    void fetchAssignmentsPage({
      search: searchQuery,
      cursor: assignmentsNextCursor,
      append: true,
    });
  }, [assignmentsHasMore, assignmentsNextCursor, isLoadingMore, fetchAssignmentsPage, searchQuery]);

  // Reset pagination & refetch when search query changes (debounced) or on initial mount
  useEffect(() => {
    const timer = setTimeout(() => {
      setAssignmentsNextCursor(null);
      setAssignmentsHasMore(false);
      void fetchAssignmentsPage({ search: searchQuery, cursor: null, append: false });
    }, searchQuery ? 250 : 0);
    return () => clearTimeout(timer);
  }, [searchQuery, fetchAssignmentsPage]);

  const [nowMs] = useState(() => Date.now());

  // Use live backend data (excluding online quizzes & auto-removing expired coursework whose due date has passed)
  const combinedAssignments = useMemo<AssignmentWithMySubmission[]>(() => {
    const raw = isLoaded ? backendAssignments : (assignments.length > 0 ? (assignments as AssignmentWithMySubmission[]) : backendAssignments);
    return (raw || []).filter((a) => {
      if (a.topicName === "ONLINE_QUIZ") return false;
      const isPastDue = a.dueDate ? new Date(a.dueDate).getTime() <= nowMs : false;
      return !isPastDue;
    });
  }, [isLoaded, backendAssignments, assignments, nowMs]);

  const currentAssignment = useMemo(() => {
    return (
      combinedAssignments.find((a) => a.id === selectedAssignmentId) ||
      combinedAssignments[0] ||
      null
    );
  }, [combinedAssignments, selectedAssignmentId]);

  // Helper to resolve student submission for an assignment
  const getSubmissionForAssignment = useCallback((asg: AssignmentWithMySubmission | null) => {
    if (!asg) return null;
    // 1. From backend assignment's mySubmission
    if (asg.mySubmission) {
      return {
        id: asg.mySubmission.id,
        assignmentId: asg.id,
        studentId: asg.mySubmission.studentId || currentUser?.id || authUser?.userId,
        status: asg.mySubmission.status?.toLowerCase() || "submitted",
        marksObtained: asg.mySubmission.marksObtained,
        maxMarks: asg.maxMarks,
        teacherFeedback: asg.mySubmission.teacherFeedback,
        submittedAt: asg.mySubmission.submittedAt,
        markedAt: asg.mySubmission.markedAt,
        textContent: asg.mySubmission.textContent,
        fileAttachmentName: asg.mySubmission.fileAttachmentName,
        fileAttachmentUrl: asg.mySubmission.fileAttachmentUrl,
      };
    }
    // 2. From submissions in context
    const currentStudentId = currentUser?.id || authUser?.userId;
    const contextSub = submissions.find(
      (s) => s.assignmentId === asg.id && (s.studentId === currentStudentId || !s.studentId)
    );
    return contextSub || null;
  }, [currentUser?.id, authUser?.userId, submissions]);

  const currentSubmission = useMemo(() => {
    return getSubmissionForAssignment(currentAssignment);
  }, [currentAssignment, getSubmissionForAssignment]);

  // Filtered list (strictly active coursework whose due date has not passed)
  const filteredAssignments = useMemo(() => {
    return combinedAssignments.filter((asg) => {
      const sub = getSubmissionForAssignment(asg);

      // Status filter
      if (activeFilter === "pending") {
        if (sub && (sub.status === "submitted" || sub.status === "marked" || sub.status === "result_released")) {
          return false;
        }
      } else if (activeFilter === "submitted") {
        if (!sub || (sub.status !== "submitted" && sub.status !== "marked")) {
          return false;
        }
      } else if (activeFilter === "graded") {
        if (!sub || sub.status !== "result_released") {
          return false;
        }
      }

      // Search filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = asg.title?.toLowerCase().includes(q);
        const matchesSubject = asg.subjectName?.toLowerCase().includes(q);
        const matchesTopic = asg.topicName?.toLowerCase().includes(q);
        return matchesTitle || matchesSubject || matchesTopic;
      }

      return true;
    });
  }, [combinedAssignments, activeFilter, searchQuery, getSubmissionForAssignment]);

  // Metrics (only counts active unexpired coursework)
  const totalCount = combinedAssignments.length;
  const gradedCount = combinedAssignments.filter((a) => {
    const sub = getSubmissionForAssignment(a);
    return sub && sub.status === "result_released";
  }).length;
  const submittedCount = combinedAssignments.filter((a) => {
    const sub = getSubmissionForAssignment(a);
    return sub && (sub.status === "submitted" || sub.status === "marked");
  }).length;
  const pendingCount = combinedAssignments.filter((a) => {
    const sub = getSubmissionForAssignment(a);
    return !sub;
  }).length;

  // React Hook Form for submission modal
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors }
  } = useForm<SubmissionFormData>({
    resolver: zodResolver(submissionSchema),
    defaultValues: {
      textContent: currentSubmission?.textContent || "",
      fileName: ""
    }
  });

  // Keep form updated when current assignment changes
  useEffect(() => {
    if (currentSubmission?.textContent) {
      setValue("textContent", currentSubmission.textContent);
    } else {
      setValue("textContent", "");
    }
  }, [currentAssignment, currentSubmission, setValue]);

  const canEditSubmission = Boolean(
    currentSubmission &&
    currentSubmission.status !== "result_released" &&
    (!currentAssignment?.dueDate || new Date(currentAssignment.dueDate).getTime() > nowMs)
  );

  const handleOpenEditSubmission = () => {
    if (!currentSubmission) return;
    if (currentSubmission.fileAttachmentName) {
      setSelectedFileName(currentSubmission.fileAttachmentName);
      setSelectedFileSize("Attached Document");
    }
    if (currentSubmission.fileAttachmentUrl) {
      setSelectedFileDataUrl(currentSubmission.fileAttachmentUrl);
    }
    if (currentSubmission.textContent) {
      setValue("textContent", currentSubmission.textContent);
    }
    setDeclaredHonorCode(true);
    setIsSubmitModalOpen(true);
  };

  const onSubmit = async (data: SubmissionFormData) => {
    if (!currentAssignment) return;
    if (!selectedFileName && !selectedFileDataUrl && !data.textContent?.trim()) {
      addToast({
        type: "error",
        title: "File Required",
        message: "Please attach your solution document (PDF or Image) before submitting."
      });
      return;
    }
    setIsSubmitting(true);
    try {

      // Single submission entry point via AppContext (handles validation, API, and state sync)
      await submitAssignment(
        currentAssignment.id,
        data.textContent?.trim() || `Submitted solution: ${selectedFileName || "Document attached"}`,
        selectedFileName,
        selectedUploadFile || undefined
      );

      // Re-fetch fresh live assignments
      await fetchAssignments();

      setIsSubmitModalOpen(false);
      reset();
    } catch (err: unknown) {
      console.error("Submission error:", err);
      addToast({
        type: "error",
        title: "Submission Error",
        message: err instanceof Error ? err.message : "Failed to submit assignment. Please try again."
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyInstructions = () => {
    if (!currentAssignment?.instructions) return;
    navigator.clipboard.writeText(currentAssignment.instructions);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
    addToast({
      type: "success",
      title: "Instructions Copied",
      message: "Problem statement and rubric copied to your clipboard."
    });
  };

  const handleDownloadBrief = async () => {
    const fileAssetId =
      (currentAssignment as { attachmentFileAssetId?: string } | null)?.attachmentFileAssetId ||
      (currentAssignment?.attachmentUrl?.startsWith("file-asset:")
        ? currentAssignment.attachmentUrl.slice("file-asset:".length)
        : undefined);

    if (fileAssetId) {
      try {
        const res = await api.files.presignDownload(fileAssetId);
        if (res?.downloadUrl) {
          window.open(res.downloadUrl, "_blank", "noopener,noreferrer");
          return;
        }
      } catch (err) {
        addToast({
          type: "error",
          title: "Download Unavailable",
          message: err instanceof Error ? err.message : "Could not fetch assignment attachment.",
        });
        return;
      }
    }

    if (currentAssignment?.attachmentUrl && !currentAssignment.attachmentUrl.startsWith("file-asset:")) {
      void api.privateFiles.open(currentAssignment.attachmentUrl, currentAssignment.attachmentName);
    } else {
      addToast({
        type: "info",
        title: "Coursework Brief",
        message: `${currentAssignment?.attachmentName || "Assignment brief"} is attached to this coursework.`
      });
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFileName(file.name);
      setSelectedFileSize(`${(file.size / (1024 * 1024)).toFixed(1)} MB`);

      setSelectedUploadFile(file);

      addToast({
        type: "info",
        title: "File Attached",
        message: `${file.name} is ready for upload.`
      });
    }
  };

  // Helper for grade label
  const getGradeScore = (marks: number, max: number) => {
    const percent = Math.round((marks / max) * 100);
    let grade = "A";
    let color = "text-emerald-700 bg-emerald-50 border-emerald-300";
    if (percent >= 75) {
      grade = "A (Distinction)";
      color = "text-emerald-700 bg-emerald-50 border-emerald-300";
    } else if (percent >= 65) {
      grade = "B (Very Good)";
      color = "text-blue-700 bg-blue-50 border-blue-300";
    } else if (percent >= 55) {
      grade = "C (Credit)";
      color = "text-amber-700 bg-amber-50 border-amber-300";
    } else if (percent >= 35) {
      grade = "S (Simple Pass)";
      color = "text-slate-700 bg-slate-100 border-slate-300";
    } else {
      grade = "F (Repeat)";
      color = "text-rose-700 bg-rose-50 border-rose-300";
    }
    return { percent, grade, color };
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Hero Header Cockpit */}
      <div className="relative overflow-hidden rounded-2xl sm:rounded-3xl bg-gradient-to-br from-primary-hover via-primary to-primary-hover p-3 sm:px-5 sm:py-3 lg:px-6 lg:py-3 text-white shadow-xl shadow-primary/20">
        <div className="absolute -right-20 -top-20 h-64 w-64 rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="absolute -left-20 -bottom-20 h-64 w-64 rounded-full bg-teal-300/10 blur-3xl" />

        <div className="relative flex flex-col gap-2.5 sm:gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl w-full">
            <div className="flex items-start justify-between gap-2">
              <h1 className="text-lg sm:text-2xl font-black tracking-tight text-white leading-snug">
                Assignment Submissions &amp; Feedback
              </h1>
              <button
                type="button"
                aria-label="Refresh assignments"
                onClick={fetchAssignments}
                disabled={isLoading}
                className="lg:hidden h-8 w-8 rounded-xl bg-white/10 hover:bg-white/20 text-emerald-300 border border-white/20 flex items-center justify-center shrink-0 cursor-pointer transition-colors disabled:opacity-60"
                title="Refresh"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
              </button>
            </div>
            <p className="mt-0.5 text-xs sm:text-sm text-emerald-100/90 leading-snug">
              View all course assignments, submit your responses, and review teacher grading and personalized feedback.
            </p>

            {/* Metrics Bar */}
            <div className="mt-2 grid grid-cols-4 gap-1.5 sm:gap-2.5 pt-2 border-t border-white/10">
              <div className="bg-white/5 rounded-xl sm:rounded-2xl p-1.5 sm:px-3 sm:py-2 border border-white/10 text-center sm:text-left">
                <p className="text-[9px] sm:text-[11px] uppercase tracking-wider text-emerald-300/80 font-semibold truncate">
                  <span className="sm:hidden">Total</span>
                  <span className="hidden sm:inline">Total Coursework</span>
                </p>
                <p className="text-base sm:text-lg font-black text-white mt-0.5 leading-tight">
                  {totalCount} <span className="hidden sm:inline text-xs font-normal text-emerald-200">Tasks</span>
                </p>
              </div>
              <div className="bg-white/5 rounded-xl sm:rounded-2xl p-1.5 sm:px-3 sm:py-2 border border-white/10 text-center sm:text-left">
                <p className="text-[9px] sm:text-[11px] uppercase tracking-wider text-amber-300/80 font-semibold truncate">
                  <span className="sm:hidden">Pending</span>
                  <span className="hidden sm:inline">Pending Due</span>
                </p>
                <p className="text-base sm:text-lg font-black text-amber-300 mt-0.5 leading-tight">
                  {pendingCount} <span className="hidden sm:inline text-xs font-normal text-white">Pending</span>
                </p>
              </div>
              <div className="bg-white/5 rounded-xl sm:rounded-2xl p-1.5 sm:px-3 sm:py-2 border border-white/10 text-center sm:text-left">
                <p className="text-[9px] sm:text-[11px] uppercase tracking-wider text-sky-300/80 font-semibold truncate">
                  <span className="sm:hidden">Review</span>
                  <span className="hidden sm:inline">Under Review</span>
                </p>
                <p className="text-base sm:text-lg font-black text-sky-200 mt-0.5 leading-tight">
                  {submittedCount} <span className="hidden sm:inline text-xs font-normal text-white">Submitted</span>
                </p>
              </div>
              <div className="bg-white/5 rounded-xl sm:rounded-2xl p-1.5 sm:px-3 sm:py-2 border border-white/10 text-center sm:text-left">
                <p className="text-[9px] sm:text-[11px] uppercase tracking-wider text-emerald-300/80 font-semibold truncate">
                  <span className="sm:hidden">Graded</span>
                  <span className="hidden sm:inline">Certified Graded</span>
                </p>
                <p className="text-base sm:text-xl font-black text-emerald-400 mt-0.5 leading-tight">
                  {gradedCount} <span className="hidden sm:inline text-xs font-normal text-white">Released</span>
                </p>
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className={`${currentAssignment && !currentSubmission ? "flex" : "hidden lg:flex"} flex-wrap items-center gap-2.5 self-start lg:self-auto w-full lg:w-auto`}>
            <Button
              onClick={fetchAssignments}
              disabled={isLoading}
              variant="outline"
              className="hidden lg:inline-flex bg-white/10 hover:bg-white/20 text-white border-white/20 backdrop-blur-md gap-2 rounded-xl text-xs font-bold"
            >
              <RefreshCw className={`h-4 w-4 text-emerald-300 ${isLoading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>

            {currentAssignment && !currentSubmission && (
              <Button
                onClick={() => {
                  setSelectedFileName("");
                  setSelectedFileSize("");
                  setSelectedFileDataUrl("");
                  setValue("textContent", "");
                  setDeclaredHonorCode(false);
                  setIsSubmitModalOpen(true);
                }}
                className="w-full lg:w-auto justify-center bg-secondary hover:bg-primary-soft-border text-primary font-black gap-2 rounded-xl shadow-lg shadow-primary/20 text-xs cursor-pointer"
              >
                <UploadCloud className="h-4 w-4" />
                <span>Submit Coursework</span>
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Coursework Queue (5 cols) */}
        <div className="lg:col-span-5 space-y-3.5">
          {/* Filter Pills and Search */}
          <div className="bg-white p-3.5 rounded-2xl border border-border shadow-xs space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search subject, title, or topic..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 w-full rounded-xl border border-slate-200 pl-8 pr-3 text-xs focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
              <button
                type="button"
                onClick={() => setActiveFilter("all")}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all whitespace-nowrap ${activeFilter === "all"
                    ? "bg-primary text-white shadow-xs"
                    : "bg-background text-slate-600 hover:bg-border"
                  }`}
              >
                All ({totalCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveFilter("pending")}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all whitespace-nowrap ${activeFilter === "pending"
                    ? "bg-amber-500 text-slate-950 shadow-xs font-extrabold"
                    : "bg-background text-slate-600 hover:bg-border"
                  }`}
              >
                Pending ({pendingCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveFilter("submitted")}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all whitespace-nowrap ${activeFilter === "submitted"
                    ? "bg-sky-600 text-white shadow-xs"
                    : "bg-background text-slate-600 hover:bg-border"
                  }`}
              >
                Review ({submittedCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveFilter("graded")}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all whitespace-nowrap ${activeFilter === "graded"
                    ? "bg-primary text-white shadow-xs"
                    : "bg-background text-slate-600 hover:bg-border"
                  }`}
              >
                Graded ({gradedCount})
              </button>
            </div>
          </div>

          {/* Queue List Cards */}
          {filteredAssignments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center">
              <FileText className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-2 text-xs font-bold text-slate-700">No coursework matching this filter</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Check other tabs or clear your search term.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredAssignments.map((asg) => {
                const sub = getSubmissionForAssignment(asg);
                const isSelected = currentAssignment?.id === asg.id;

                let statusBadge = (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 text-[10px] font-bold">
                    <Clock className="h-3 w-3 text-slate-400" />
                    Pending Submission
                  </span>
                );

                if (sub) {
                  if (sub.status === "result_released") {
                    statusBadge = (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                        Graded: {sub.marksObtained}/{sub.maxMarks || asg.maxMarks}
                      </span>
                    );
                  } else if (sub.status === "marked") {
                    statusBadge = (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 text-blue-800 border border-blue-200 px-2 py-0.5 text-[10px] font-bold">
                        <Clock className="h-3 w-3 text-blue-500" />
                        Evaluated (Pending Release)
                      </span>
                    );
                  } else {
                    statusBadge = (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 text-amber-800 border border-amber-300 px-2 py-0.5 text-[10px] font-bold">
                        <Clock className="h-3 w-3 text-amber-500" />
                        Submitted (Under Review)
                      </span>
                    );
                  }
                }

                // Format Due Date
                const dueFormatted = asg.dueDate
                  ? new Date(asg.dueDate).toLocaleDateString("en-GB", {
                      month: "short",
                      day: "numeric",
                      year: "numeric"
                    })
                  : "Open Submission";

                return (
                  <div
                    key={asg.id}
                    onClick={() => setSelectedAssignmentId(asg.id)}
                    className={`group relative rounded-2xl border p-4 transition-all cursor-pointer ${isSelected
                        ? "bg-white border-primary shadow-md ring-2 ring-primary/10"
                        : "bg-white border-border hover:border-primary-soft-border hover:shadow-sm"
                      }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-black uppercase tracking-wider text-primary">
                        {asg.subjectName || "Subject Coursework"}
                      </span>
                      {statusBadge}
                    </div>

                    <h3 className="mt-2 text-sm font-black text-foreground line-clamp-1 group-hover:text-primary transition-colors">
                      {asg.title}
                    </h3>

                    <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-100">
                      <span className="font-semibold text-slate-600">Weight: {asg.maxMarks} Marks</span>
                      {sub ? (
                        <span className="inline-flex items-center gap-1 font-mono font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md text-[11px]">
                          <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" />
                          <span>{sub.status === "result_released" ? "Graded" : "Submitted"}</span>
                        </span>
                      ) : (
                        <CountdownBadge dueDate={asg.dueDate} />
                      )}
                    </div>
                  </div>
                );
              })}

              {assignmentsError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-center text-xs text-rose-700">
                  {assignmentsError}
                </div>
              )}

              {assignmentsHasMore && (
                <div className="pt-2 flex justify-center">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isLoadingMore}
                    onClick={handleLoadMoreAssignments}
                    className="border-primary-soft-border text-primary hover:bg-primary-soft text-xs font-bold rounded-xl cursor-pointer"
                  >
                    {isLoadingMore ? "Loading more assignments..." : "Load More Assignments"}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Detailed Assignment View & Teacher Feedback Cockpit (7 cols) */}
        <div className="lg:col-span-7">
          {currentAssignment ? (
            <Card className="rounded-3xl border border-border bg-white shadow-sm overflow-hidden">
              <CardHeader className="p-6 pb-4 border-b border-border bg-background">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold">
                      {currentAssignment.topicName || "Academic Topic"}
                    </span>
                    <span className="rounded-md bg-slate-100 text-slate-700 px-2.5 py-0.5 text-xs font-bold">
                      Max Marks: {currentAssignment.maxMarks}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-xl border border-slate-200">
                      <Clock className="h-3.5 w-3.5 text-slate-500" />
                      Due: {currentAssignment.dueDate ? new Date(currentAssignment.dueDate).toLocaleDateString("en-GB", { month: "short", day: "numeric", year: "numeric" }) : "Open Submission"}
                    </span>
                    {!currentSubmission && (
                      <CountdownBadge dueDate={currentAssignment.dueDate} />
                    )}
                  </div>
                </div>

                <CardTitle className="text-xl font-black text-foreground mt-3 tracking-tight">
                  {currentAssignment.title}
                </CardTitle>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 mt-2">
                  <div className="flex items-center gap-1.5 font-medium">
                    <GraduationCap className="h-4 w-4 text-emerald-600" />
                    <span>Tutor: {currentAssignment.teacherName || "Assigned Tutor"}</span>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-6 space-y-6">
                {/* Instructions & Problem Statement Box */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-primary" />
                      Instructions & Problem Statement
                    </h4>
                    <button
                      type="button"
                      onClick={handleCopyInstructions}
                      className="text-xs font-semibold text-slate-500 hover:text-primary flex items-center gap-1 transition-colors"
                    >
                      {isCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{isCopied ? "Copied" : "Copy Problem"}</span>
                    </button>
                  </div>
                  <div className="text-sm text-slate-800 leading-relaxed bg-background p-5 rounded-2xl border border-border whitespace-pre-line font-serif">
                    {currentAssignment.instructions}
                  </div>
                </div>

                {/* Teacher Attachment Download (Skip for automated Quizzes) */}
                {currentAssignment.attachmentName &&
                 currentAssignment.attachmentName !== "QUIZ_CONFIG" &&
                 currentAssignment.topicName !== "ONLINE_QUIZ" && (
                  <div className="p-4 rounded-2xl bg-background border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-primary shrink-0">
                        <FileCode className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-slate-900">{currentAssignment.attachmentName}</p>
                        <p className="text-[11px] text-slate-500">Official Problem Set & Marking Scheme Brief</p>
                      </div>
                    </div>
                    <Button
                      onClick={handleDownloadBrief}
                      variant="outline"
                      size="sm"
                      className="gap-1.5 rounded-xl text-xs font-bold text-primary border-primary-soft-border hover:bg-white"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download Brief</span>
                    </Button>
                  </div>
                )}

                {/* Response / Submission / Teacher Feedback Area */}
                {currentSubmission ? (
                  <div className="space-y-4">
                    {/* Graded Result Callout */}
                    {currentSubmission.status === "result_released" ? (
                      (() => {
                        const scoreData = getGradeScore(
                          currentSubmission.marksObtained || 0,
                          currentSubmission.maxMarks || currentAssignment.maxMarks
                        );

                        return (
                          <div className="rounded-2xl border border-emerald-300 bg-gradient-to-br from-emerald-50/80 via-white to-teal-50/40 p-5 shadow-sm space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-emerald-100">
                              <div>
                                <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-emerald-800">
                                  <Award className="h-4 w-4 text-emerald-600" />
                                  Certified Assessment Score
                                </span>
                                <p className="text-xs text-slate-500 mt-0.5">
                                  Evaluated and confirmed on {currentSubmission.markedAt ? new Date(currentSubmission.markedAt).toLocaleDateString("en-GB", { month: "short", day: "numeric", year: "numeric" }) : "Today"}
                                </p>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className={`px-2.5 py-1 rounded-xl text-xs font-bold border ${scoreData.color}`}>
                                  {scoreData.grade}
                                </span>
                                <div className="text-right">
                                  <span className="text-3xl font-black text-primary">
                                    {currentSubmission.marksObtained}
                                  </span>
                                  <span className="text-sm font-bold text-slate-500">
                                    {" "}/ {currentSubmission.maxMarks || currentAssignment.maxMarks}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Teacher's Written Feedback */}
                            {currentSubmission.teacherFeedback && (
                              <div className="rounded-xl bg-white p-4 border border-emerald-200/80 shadow-2xs space-y-2">
                                <div className="flex items-center gap-2 text-xs font-bold text-primary">
                                  <MessageSquare className="h-4 w-4 text-emerald-600" />
                                  <span>Tutor&apos;s Feedback:</span>
                                </div>
                                <blockquote className="text-xs text-slate-700 italic leading-relaxed pl-3 border-l-2 border-emerald-500">
                                  &ldquo;{currentSubmission.teacherFeedback}&rdquo;
                                </blockquote>
                              </div>
                            )}
                          </div>
                        );
                      })()
                    ) : (
                      /* Under Review Callout */
                      <div className="rounded-2xl border border-amber-300 bg-amber-50/50 p-4 flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-3">
                          <div className="h-9 w-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                            <Clock className="h-4 w-4" />
                          </div>
                          <div>
                            <h4 className="text-xs font-bold text-slate-900">
                              Submission Received · Under Faculty Evaluation
                            </h4>
                            <p className="text-[11px] text-slate-600 mt-0.5">
                              Submitted on {currentSubmission.submittedAt ? new Date(currentSubmission.submittedAt).toLocaleDateString("en-GB", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Today"}.
                            </p>
                          </div>
                        </div>

                        {canEditSubmission && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={handleOpenEditSubmission}
                            className="bg-primary hover:bg-primary-hover text-white text-xs font-bold gap-1.5 rounded-xl h-8 px-3 shadow-xs cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Edit / Resubmit</span>
                          </Button>
                        )}
                      </div>
                    )}

                    {/* Student's Submitted Content Box */}
                    <div className="rounded-2xl border border-border bg-background p-5 space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
                          <FileCheck className="h-4 w-4 text-primary" />
                          Your Submitted Solution
                        </h4>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono text-slate-400">
                            {currentSubmission.submittedAt ? new Date(currentSubmission.submittedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}
                          </span>
                          {canEditSubmission && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={handleOpenEditSubmission}
                              className="h-7 px-2.5 text-xs font-bold text-primary border-primary-soft-border hover:bg-primary-soft rounded-lg gap-1 cursor-pointer"
                              title="Update your submitted answer or upload a new sheet"
                            >
                              <Edit3 className="h-3 w-3" />
                              <span>Edit Submission</span>
                            </Button>
                          )}
                        </div>
                      </div>

                      {(() => {
                        let isQuizJson = false;
                        let parsedQuiz: { answers?: Record<string, unknown>; timeSpentSeconds?: number } | null = null;
                        if (currentSubmission.textContent?.trim().startsWith("{")) {
                          try {
                            const parsed = JSON.parse(currentSubmission.textContent);
                            if (parsed && (parsed.answers || parsed.timeSpentSeconds !== undefined)) {
                              isQuizJson = true;
                              parsedQuiz = parsed;
                            }
                          } catch {}
                        }

                        if (isQuizJson) {
                          const answerCount = parsedQuiz?.answers ? Object.keys(parsedQuiz.answers).length : 0;
                          const minutes = parsedQuiz?.timeSpentSeconds ? Math.floor(parsedQuiz.timeSpentSeconds / 60) : 0;
                          const seconds = parsedQuiz?.timeSpentSeconds ? parsedQuiz.timeSpentSeconds % 60 : 0;

                          return (
                            <div className="bg-white p-4 rounded-xl border border-emerald-200/90 space-y-3 shadow-2xs">
                              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                                <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                  Online Quiz Response Submitted
                                </span>
                                <span className="text-[11px] font-mono text-slate-500">
                                  Time Spent: {minutes > 0 ? `${minutes}m ` : ""}{seconds}s
                                </span>
                              </div>
                              <p className="text-xs text-slate-600">
                                Total Questions Attempted: <strong className="text-slate-900">{answerCount} questions</strong>
                              </p>
                              {setCurrentView && (
                                <div className="pt-1">
                                  <Button
                                    type="button"
                                    onClick={() => setCurrentView("quizzes")}
                                    size="sm"
                                    className="bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-xl h-8 px-3 cursor-pointer shadow-2xs"
                                  >
                                    View Full Interactive Review in Exams & Quizzes
                                  </Button>
                                </div>
                              )}
                            </div>
                          );
                        }

                        if (currentSubmission.textContent && !currentSubmission.textContent.startsWith("Submitted solution:")) {
                          return (
                            <div className="bg-white p-4 rounded-xl border border-slate-200 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed shadow-2xs">
                              {currentSubmission.textContent}
                            </div>
                          );
                        }

                        return null;
                      })()}

                      {currentSubmission.fileAttachmentName && (
                        <div className="flex items-center justify-between p-3 rounded-xl bg-white border border-slate-200">
                          <div className="flex items-center gap-2 text-xs font-bold text-primary">
                            <Paperclip className="h-3.5 w-3.5 text-slate-400" />
                            <span className="font-mono">{currentSubmission.fileAttachmentName}</span>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-slate-600 hover:text-primary gap-1 cursor-pointer"
                            onClick={async () => {
                              if (currentSubmission.fileAttachmentUrl) {
                                try {
                                  if (currentSubmission.fileAttachmentUrl.startsWith("file-asset:")) {
                                    const fileId = currentSubmission.fileAttachmentUrl.slice("file-asset:".length);
                                    const res = await api.files.presignDownload(fileId);
                                    if (res?.downloadUrl) {
                                      window.open(res.downloadUrl, "_blank", "noopener,noreferrer");
                                      return;
                                    }
                                  }
                                  await api.privateFiles.open(
                                    currentSubmission.fileAttachmentUrl,
                                    currentSubmission.fileAttachmentName || "submission.pdf"
                                  );
                                } catch (err: unknown) {
                                  addToast({
                                    type: "error",
                                    title: "Cannot Open File",
                                    message: err instanceof Error ? err.message : "Could not open the submitted file.",
                                  });
                                }
                              } else {
                                addToast({ type: "info", title: "File Attachment", message: `Attachment: ${currentSubmission.fileAttachmentName}` });
                              }
                            }}
                          >
                            <Download className="h-3 w-3" /> View
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (currentAssignment.dueDate && new Date(currentAssignment.dueDate).getTime() <= nowMs) ? (
                  /* Past Due / Closed State */
                  <div className="rounded-2xl border-2 border-dashed border-rose-200 bg-rose-50/50 p-8 text-center space-y-3">
                    <div className="mx-auto h-12 w-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center">
                      <Lock className="h-6 w-6" />
                    </div>
                    <div>
                      <h4 className="text-sm font-extrabold text-rose-900">
                        Submission Window Closed
                      </h4>
                      <p className="text-xs text-rose-600 mt-1 max-w-md mx-auto">
                        The submission deadline for this coursework has passed. Contact your tutor if you need a deadline extension.
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-100/80 border border-rose-200 text-xs font-semibold text-rose-700">
                      <Clock className="h-3.5 w-3.5" />
                      <span>Deadline Expired</span>
                    </div>
                  </div>
                ) : (
                  /* Not Submitted State */
                  <div className="rounded-2xl border-2 border-dashed border-primary-soft-border bg-primary-soft/40 p-8 text-center space-y-3">
                    <div className="mx-auto h-12 w-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                      <UploadCloud className="h-6 w-6" />
                    </div>
                    <div>
                      <h4 className="text-sm font-extrabold text-foreground">
                        You haven&apos;t submitted your response for this assignment yet.
                      </h4>
                      <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                        Type your solution working or upload your handwritten answer sheet before the deadline to receive certified faculty grading.
                      </p>
                    </div>
                    {isFeatureEnabled("sub_assign_student_upload") ? (
                      <Button
                        onClick={() => setIsSubmitModalOpen(true)}
                        className="bg-primary hover:bg-primary-hover text-white gap-2 font-bold rounded-xl shadow-md px-6 text-xs cursor-pointer"
                      >
                        <UploadCloud className="h-4 w-4" />
                        <span>{t.academic.submitAssignment || "Submit Coursework"}</span>
                      </Button>
                    ) : (
                      <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-500 font-semibold">
                        <Lock className="h-3.5 w-3.5 text-slate-400" />
                        <span>Online Submission &amp; Uploads are disabled for this workspace</span>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="rounded-2xl sm:rounded-3xl border border-dashed border-slate-200 bg-white p-7 sm:p-12 mb-16 lg:mb-0 text-center">
              <FileText className="mx-auto h-9 w-9 sm:h-10 sm:w-10 text-slate-300" />
              <h3 className="mt-2.5 sm:mt-3 text-sm font-bold text-slate-700">No assignment selected</h3>
              <p className="mt-1 text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">Choose a coursework item from the list to view instructions and submit.</p>
            </div>
          )}
        </div>
      </div>

      {/* Interactive Submission Modal */}
      <Modal
        isOpen={isSubmitModalOpen}
        onClose={() => setIsSubmitModalOpen(false)}
        title={currentSubmission ? "Edit Coursework Submission" : (t.academic.submitAssignment || "Submit Coursework")}
        description={currentAssignment?.title}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={(e) => { void handleSubmit(onSubmit)(e); }} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
              {t.academic.uploadFile || "Upload Document / PDF"} <span className="text-rose-500">*</span>
            </label>
            {selectedFileName ? (
              <div className="border-2 border-primary-soft-border rounded-2xl p-4 bg-primary-soft/40 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-white border border-primary-soft-border flex items-center justify-center text-primary shrink-0">
                    <FileCheck className="h-5 w-5" />
                  </div>
                  <div className="text-left">
                    <p className="text-xs font-bold text-slate-900">{selectedFileName}</p>
                    <p className="text-[11px] text-slate-500">{selectedFileSize}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold text-primary hover:underline cursor-pointer">
                    Replace
                    <input
                      type="file"
                      accept=".pdf,.docx,.png,.jpg,.jpeg"
                      onChange={handleFileSelect}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    aria-label="Remove selected file"
                    onClick={() => {
                      setSelectedFileName("");
                      setSelectedFileSize("");
                      setSelectedFileDataUrl("");
                    }}
                    className="text-slate-400 hover:text-rose-500 p-1 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : (
              <label className="border-2 border-dashed border-slate-300 hover:border-primary rounded-2xl p-6 text-center cursor-pointer bg-background hover:bg-primary-soft/30 transition-colors block">
                <input
                  type="file"
                  accept=".pdf,.docx,.png,.jpg,.jpeg"
                  onChange={handleFileSelect}
                  className="hidden"
                />
                <UploadCloud className="h-8 w-8 text-primary mx-auto mb-2" />
                <p className="text-xs text-slate-900 font-bold">
                  Click or drag file here to attach
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Supports PDF, DOCX, PNG up to 25MB
                </p>
              </label>
            )}
          </div>

          {/* Honor Code Declaration */}
          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 flex items-start gap-2.5">
            <input
              type="checkbox"
              id="honorCode"
              checked={declaredHonorCode}
              onChange={(e) => setDeclaredHonorCode(e.target.checked)}
              className="mt-0.5 rounded text-primary focus:ring-primary"
            />
            <label htmlFor="honorCode" className="text-[11px] text-slate-700 cursor-pointer leading-tight">
              I declare that this submitted response represents my own authentic academic work, prepared in accordance with the institution&apos;s examination ethics code.
            </label>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsSubmitModalOpen(false)}
              className="rounded-xl text-xs"
            >
              {t.common.cancel || "Cancel"}
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || !declaredHonorCode}
              className="bg-primary hover:bg-primary-hover text-white gap-2 font-bold rounded-xl text-xs px-5 shadow-sm cursor-pointer"
            >
              <Send className={`h-3.5 w-3.5 ${isSubmitting ? "animate-spin" : ""}`} />
              <span>
                {isSubmitting
                  ? "Saving Work..."
                  : currentSubmission
                  ? "Save Updated Submission"
                  : "Submit to Tutor"}
              </span>
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
