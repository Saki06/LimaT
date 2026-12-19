"use client";

import React, { useState, useMemo } from "react";
import { useAppAuth, useAppUI } from "@/context/AppContext";
import type {
  TuitionInvoice,
  TutorPaperMarkRecord,
  TutorAnnouncement,
  ParentLeaveRequest,
  ParentChildProfile
} from "@/types/parent";
import {
  GraduationCap,
  Award,
  FileText,
  Clock,
  MessageSquare,
  Download,
  ChevronRight,
  PlusCircle,
  ExternalLink,
  Sparkles,
  Video,
  CreditCard,
  UploadCloud,
  Check,
  RefreshCw,
  Calendar,
  X,
  Trash2
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { api } from "@/lib/api";
import { registerSessionCacheClearer } from "@/lib/studentCache";
import { CustomSelect } from "@/components/ui/custom-select";

const SRI_LANKAN_BANKS = [
  "Bank of Ceylon (BOC)",
  "People's Bank",
  "Commercial Bank of Ceylon",
  "Hatton National Bank (HNB)",
  "Sampath Bank PLC",
  "Seylan Bank PLC",
  "National Savings Bank (NSB)",
  "Nations Trust Bank (NTB)",
  "National Development Bank (NDB)",
  "DFCC Bank PLC",
  "Pan Asia Banking Corporation",
  "Union Bank of Colombo",
  "Amana Bank PLC",
  "Cargills Bank Limited",
  "Sanasa Development Bank (SDB)",
  "Regional Development Bank (RDB)",
  "State Mortgage & Investment Bank (SMIB)",
  "Housing Development Finance Corporation (HDFC)",
  "HSBC Sri Lanka",
  "Standard Chartered Bank",
  "Citibank N.A.",
  "State Bank of India (SBI)",
  "Indian Bank",
  "Indian Overseas Bank",
  "Habib Bank Limited",
  "MCB Bank Limited",
  "Public Bank Berhad",
  "Deutsche Bank AG"
];

type ParentTab = "overview" | "tuition_classes" | "fees" | "progress" | "assessments" | "circulars";

const TAB_BANNER_COPY: Record<ParentTab, { title: string; subtitlePrefix: string }> = {
  overview: {
    title: "Tuition Overview",
    subtitlePrefix: "Real-time monitoring of enrolled masterclasses, monthly bank slip clearances, and live attendance for",
  },
  tuition_classes: {
    title: "Enrolled Tutors",
    subtitlePrefix: "Active tuition classes, tutor schedules, and live meeting access for",
  },
  fees: {
    title: "Fees & Bank Slips",
    subtitlePrefix: "Monthly tuition payment ledger, bank deposit slip uploads, and tutor clearance status for",
  },
  progress: {
    title: "Assignments & Marks",
    subtitlePrefix: "Term results, graded assignments, quiz scores, and tutor feedback for",
  },
  assessments: {
    title: "Assessment Schedule",
    subtitlePrefix: "Upcoming exams, model paper timelines, and scheduled assessments for",
  },
  circulars: {
    title: "Tutor Announcements",
    subtitlePrefix: "Latest circulars, class notices, and updates from enrolled tutors for",
  },
};
type ParentChildrenResponse = {
  success: boolean;
  data: Partial<ParentChildProfile>[];
  message?: string;
};

const EMPTY_PARENT_CHILD: ParentChildProfile = {
  id: "",
  name: "",
  grade: "",
  avatarText: "",
  overallAverage: 0,
  classRank: 0,
  totalStudents: 0,
  enrolments: [],
  invoices: [],
  paperMarks: [],
  announcements: [],
  monthlyInvestmentLkr: 0,
  pendingSlipsCount: 0,
};

const EMPTY_CHILD_PROFILE: ParentChildProfile = {
  id: "",
  studentId: "",
  name: "No Student Linked",
  admissionNo: "—",
  grade: "Link Student ID",
  classSection: "—",
  avatarText: "ST",
  schoolName: "LimaT Learning Portal",
  enrolledSinceYear: new Date().getFullYear().toString(),
  admissionGrade: "—",
  currentStage: "—",
  cumulativeCareerAverage: 0,
  totalYearsEnrolled: 0,
  classTeacher: "—",
  classTeacherEmail: "",
  classTeacherPhone: "",
  attendanceRate: 0,
  presentDays: 0,
  totalDays: 0,
  overallAverage: 0,
  classRank: 0,
  totalStudents: 0,
  upcomingExamsCount: 0,
  hallTicketNo: "—",
  nextExamDate: "",
  nextExamName: "",
  monthlyInvestmentLkr: 0,
  activeEnrolmentsCount: 0,
  pendingSlipsCount: 0,
  enrolments: [],
  invoices: [],
  announcements: [],
  paperMarks: [],
  attendanceLogs: [],
} as unknown as ParentChildProfile;

const parentChildrenCache = new Map<string, ParentChildProfile[]>();
let parentChildrenCacheEpoch = 0;
registerSessionCacheClearer(() => {
  parentChildrenCacheEpoch += 1;
  parentChildrenCache.clear();
});

export function ParentDashboardView() {
  const { currentUser } = useAppAuth();
  const { currentView, setCurrentView, addToast } = useAppUI();

  const childStorageKey = `lms_parent_selected_child_${currentUser?.id || "default"}`;
  const parentCacheKey = currentUser?.id || "default";
  const initialCachedChildren = parentChildrenCache.get(parentCacheKey) || [];

  const [selectedChildId, setSelectedChildId] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem(`lms_parent_selected_child_${currentUser?.id || "default"}`) || "";
      if (stored && initialCachedChildren.some((c) => c.id === stored)) return stored;
    }
    return initialCachedChildren[0]?.id || "";
  });
  const [childrenList, setChildrenList] = useState<ParentChildProfile[]>(initialCachedChildren);
  const [isLoading, setIsLoading] = useState<boolean>(initialCachedChildren.length === 0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const todayIsoStr = useMemo(() => new Date().toISOString().split("T")[0], []);

  const [isLinkChildModalOpen, setIsLinkChildModalOpen] = useState<boolean>(false);
  const [linkStudentInput, setLinkStudentInput] = useState<string>("");
  const [isLinkingStudent, setIsLinkingStudent] = useState<boolean>(false);

  const fetchParentData = React.useCallback(async (showToast = false) => {
    const requestEpoch = parentChildrenCacheEpoch;
    try {
      setIsLoading(true);
      setLoadError(null);
      const res = (await api.parents.getMyChildren()) as Omit<ParentChildrenResponse, "data"> & {
        data?:
          | Partial<ParentChildProfile>[]
          | {
              links?: Array<{ id?: string; studentId?: string; status?: string; requestedAt?: string }>;
              activeChildren?: Array<
                Partial<ParentChildProfile> & {
                  id: string;
                  studentIdNo?: string | null;
                  gradeLevel?: string | null;
                  medium?: string | null;
                  district?: string | null;
                  firstName?: string | null;
                  lastName?: string | null;
                }
              >;
            };
      };
      if (!res?.success || !res.data) {
        throw new Error(res?.message || "The parent records response was invalid.");
      }

      let rawChildren: Partial<ParentChildProfile>[] = [];
      if (Array.isArray(res.data)) {
        rawChildren = res.data;
      } else if (typeof res.data === "object") {
        const activeList = Array.isArray(res.data.activeChildren) ? res.data.activeChildren : [];
        const linksList = Array.isArray(res.data.links) ? res.data.links : [];
        const activeIds = new Set(activeList.map((c) => c.id));
        const linkByStudentId = new Map(linksList.map((l) => [l.studentId || "", l]));

        const mappedActive: Partial<ParentChildProfile>[] = activeList.map((c) => {
          const fullName =
            c.name ||
            `${c.firstName || ""} ${c.lastName || ""}`.trim() ||
            c.studentIdNo ||
            "Linked Student";
          return {
            ...c,
            id: c.id,
            linkRequestId: linkByStudentId.get(c.id)?.id,
            admissionNo: c.admissionNo || c.studentIdNo || undefined,
            name: fullName,
            grade: c.grade || c.gradeLevel || "Active Student",
            avatarText: c.avatarText || fullName.slice(0, 2).toUpperCase(),
            isPendingApproval: false,
          };
        });

        const mappedPending: Partial<ParentChildProfile>[] = linksList
          .filter((l) => l.status === "PENDING" && l.studentId && !activeIds.has(l.studentId))
          .map((l) => ({
            id: l.studentId || l.id || "",
            linkRequestId: l.id,
            name: "Pending Student Approval",
            grade: "Waiting for student to accept link request",
            avatarText: "PN",
            isPendingApproval: true,
          }));

        rawChildren = [...mappedActive, ...mappedPending];
      }

      const children = rawChildren.map((child) => {
        const enrolments = Array.isArray(child.enrolments) ? child.enrolments : [];
        const invoices = Array.isArray(child.invoices) ? child.invoices : [];

        return {
          ...EMPTY_PARENT_CHILD,
          ...child,
          id: child.id || "",
          name: child.name || "Student",
          grade: child.grade || "",
          avatarText: child.avatarText || "",
          enrolments,
          invoices,
          paperMarks: Array.isArray(child.paperMarks) ? child.paperMarks : [],
          announcements: Array.isArray(child.announcements) ? child.announcements : [],
          monthlyInvestmentLkr:
            child.monthlyInvestmentLkr ??
            enrolments.reduce((total, enrolment) => total + enrolment.monthlyFeeLkr, 0),
          pendingSlipsCount:
            child.pendingSlipsCount ?? invoices.filter((invoice) => invoice.status === "under_review").length,
        };
      });

      if (requestEpoch !== parentChildrenCacheEpoch || !api.token.get()) {
        return;
      }
      parentChildrenCache.set(parentCacheKey, children);
      setChildrenList(children);
      setSelectedChildId((prev) => {
        const storedId = typeof window !== "undefined" ? localStorage.getItem(childStorageKey) || "" : "";
        const preferred = prev || storedId;
        const resolved = children.some((child) => child.id === preferred)
          ? preferred
          : children[0]?.id || "";
        if (typeof window !== "undefined" && resolved) {
          localStorage.setItem(childStorageKey, resolved);
        }
        return resolved;
      });
      if (showToast) {
        addToast({
          type: "success",
          title: "Parent Portal Refreshed",
          message: "Updated live attendance, marks, and tuition pass status."
        });
      }
    } catch (err) {
      if (requestEpoch !== parentChildrenCacheEpoch || !api.token.get()) {
        return;
      }
      console.warn("Could not load backend parent children:", err);
      setChildrenList([]);
      setSelectedChildId("");
      if (typeof window !== "undefined") localStorage.removeItem(childStorageKey);
      setLoadError(err instanceof Error ? err.message : "Could not load linked student records.");
    } finally {
      if (requestEpoch === parentChildrenCacheEpoch) {
        setIsLoading(false);
      }
    }
  }, [addToast, childStorageKey, parentCacheKey]);

  React.useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchParentData(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchParentData]);

  const handleLinkChildSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkStudentInput.trim()) {
      addToast({
        type: "warning",
        title: "Student ID Required",
        message: "Please enter your child's Student ID (e.g. STU-1234), mobile number, or email."
      });
      return;
    }

    try {
      setIsLinkingStudent(true);
      const res = await api.parents.linkChild(linkStudentInput.trim());
      if (!res?.success) {
        addToast({
          type: "error",
          title: "Could Not Link Student",
          message: res?.message || "No student found matching that Student ID or mobile number."
        });
        return;
      }

      addToast({
        type: res?.requiresApproval ? "info" : "success",
        title: res?.requiresApproval ? "Verification Request Sent!" : "Student Linked!",
        message: res.message || "Guardian link request dispatched to your child."
      });
      setLinkStudentInput("");
      setIsLinkChildModalOpen(false);
      await fetchParentData(false);
    } catch (err) {
      addToast({
        type: "error",
        title: "Error Linking Student",
        message: err instanceof Error ? err.message : "Failed to link student."
      });
    } finally {
      setIsLinkingStudent(false);
    }
  };

  const [childToUnlink, setChildToUnlink] = useState<ParentChildProfile | null>(null);
  const [isUnlinkingChild, setIsUnlinkingChild] = useState<boolean>(false);

  const handleConfirmUnlinkChild = async () => {
    if (!childToUnlink) return;
    try {
      setIsUnlinkingChild(true);
      const targetId = childToUnlink.linkRequestId || childToUnlink.id;
      const res = await api.parents.unlinkChild(targetId);
      if (!res?.success) {
        addToast({
          type: "error",
          title: "Could Not Remove Child",
          message: res?.message || "Failed to remove child from your Parent Portal."
        });
        return;
      }

      addToast({
        type: "success",
        title: (childToUnlink.isPendingApproval || childToUnlink.isRejected) ? "Link Request Removed" : "Child Removed",
        message: res.message || `${childToUnlink.name} has been removed from your Parent Portal.`
      });

      const removedId = childToUnlink.id;
      setChildToUnlink(null);
      if (selectedChildId === removedId) {
        const remaining = childrenList.filter((c) => c.id !== removedId);
        const nextId = remaining[0]?.id || "";
        setSelectedChildId(nextId);
        if (typeof window !== "undefined") {
          if (nextId) {
            localStorage.setItem(childStorageKey, nextId);
          } else {
            localStorage.removeItem(childStorageKey);
          }
        }
      }
      await fetchParentData(false);
    } catch (err) {
      addToast({
        type: "error",
        title: "Error Removing Child",
        message: err instanceof Error ? err.message : "Failed to remove child."
      });
    } finally {
      setIsUnlinkingChild(false);
    }
  };

  const activeChild =
    childrenList.find((c) => c.id === selectedChildId) ||
    childrenList[0] ||
    EMPTY_CHILD_PROFILE;

  const uniqueTutorsCount = useMemo(() => {
    const teachers = new Set(
      (activeChild.enrolments || []).map((e) => e.teacherName.toLowerCase().trim()).filter(Boolean)
    );
    return teachers.size;
  }, [activeChild.enrolments]);

  // Map currentView to internal active tab
  const getInitialTab = (): ParentTab => {
    switch (currentView) {
      case "tuition_classes":
        return "tuition_classes";
      case "fees":
        return "fees";
      case "progress":
        return "progress";
      case "assessments":
        return "assessments";
      case "circulars":
        return "circulars";
      default:
        return "overview";
    }
  };

  const [activeTab, setActiveTab] = useState<ParentTab>(getInitialTab);

  // Sync when sidebar currentView changes externally
  React.useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      if (["tuition_classes", "fees", "progress", "assessments", "circulars"].includes(currentView)) {
        setActiveTab(currentView as ParentTab);
      } else if (currentView === "dashboard") {
        setActiveTab("overview");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentView]);

  const handleTabChange = (tab: ParentTab) => {
    setActiveTab(tab);
    if (tab === "overview") {
      setCurrentView("dashboard");
    } else {
      setCurrentView(tab);
    }
  };

  const handleChildSwitch = (childId: string) => {
    setSelectedChildId(childId);
    if (typeof window !== "undefined") {
      localStorage.setItem(childStorageKey, childId);
    }
  };

  // Modals state
  const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<TuitionInvoice | null>(null);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<TutorAnnouncement | null>(null);
  const [selectedPaperModal, setSelectedPaperModal] = useState<TutorPaperMarkRecord | null>(null);

  // Paper Marks View & Filter States
  const [paperSubjectFilter, setPaperSubjectFilter] = useState<string>("all");

  // Dynamic subjects list for paper marks filter
  const availablePaperSubjects = useMemo(() => {
    return Array.from(new Set((activeChild.paperMarks || []).map((p) => p.subject)));
  }, [activeChild.paperMarks]);

  // Filtered papers
  const filteredPapers = useMemo(() => {
    const marks = activeChild.paperMarks || [];
    if (paperSubjectFilter === "all") return marks;
    return marks.filter(
      (p) => p.subject.toLowerCase() === paperSubjectFilter.toLowerCase()
    );
  }, [activeChild.paperMarks, paperSubjectFilter]);

  // Leave Requests state
  const [leaveRequests, setLeaveRequests] = useState<ParentLeaveRequest[]>([]);
  const [leaveTutor, setLeaveTutor] = useState(activeChild.enrolments[0]?.teacherName || "");
  const [leaveDate, setLeaveDate] = useState(todayIsoStr);
  const [leaveReason, setLeaveReason] = useState<ParentLeaveRequest["reason"]>("School Exam Clashing");
  const [leaveNote, setLeaveNote] = useState("");

  // Deposit Slip Upload Form State
  const [depositPackageId, setDepositPackageId] = useState(activeChild.enrolments.find((en) => en.packageId && en.feeStatus !== "pending_slip")?.packageId || "");
  const [depositAmount, setDepositAmount] = useState<number | "">(
    activeChild.enrolments[0]?.monthlyFeeLkr || ""
  );
  const [depositBank, setDepositBank] = useState("Bank of Ceylon (BOC)");
  const [depositBranch, setDepositBranch] = useState("");
  const [depositRefNumber, setDepositRefNumber] = useState("");
  const [depositDate, setDepositDate] = useState(todayIsoStr);
  const [depositEvidenceFile, setDepositEvidenceFile] = useState<File | null>(null);
  const [isSubmittingDeposit, setIsSubmittingDeposit] = useState(false);
  const depositPackages = Array.from(
    new Map((activeChild.enrolments || []).filter((en) => en.packageId && en.feeStatus !== "pending_slip").map((en) => [en.packageId!, en])).values()
  );

  // Invoices list state (allow live additions when parent uploads bank slip)
  const [invoices, setInvoices] = useState<TuitionInvoice[]>(activeChild.invoices || []);

  // Sync invoices when active child changes
  React.useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      setInvoices(activeChild.invoices || []);
      if ((activeChild.enrolments || []).length > 0) {
        const firstPackage = activeChild.enrolments.find((en) => en.packageId && en.feeStatus !== "pending_slip");
        setDepositPackageId(firstPackage?.packageId || "");
        setDepositAmount(firstPackage?.monthlyFeeLkr || "");
        setLeaveTutor(activeChild.enrolments[0].teacherName);
      } else {
        setDepositPackageId("");
        setDepositAmount("");
        setLeaveTutor("");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeChild]);

  // Handle Bank Slip Submission
  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeChild.isPendingApproval || !activeChild.id || !depositPackageId || !depositRefNumber.trim()) {
      addToast({
        type: "warning",
        title: "Payment evidence unavailable",
        message: "An accepted child link, available package, and payment reference are required."
      });
      return;
    }
    setIsSubmittingDeposit(true);
    try {
      const result = await api.parents.submitDepositSlip({
        childId: activeChild.id,
        packageId: depositPackageId,
        slipRefNumber: depositRefNumber.trim().toUpperCase(),
        bankName: depositBank,
        branchName: depositBranch,
        depositedDate: depositDate,
        amountLkr: Number(depositAmount),
        file: depositEvidenceFile || undefined,
      });
      if (!result?.success) throw new Error(result?.message || "Payment evidence was not accepted.");
      await fetchParentData(false);
      setIsDepositModalOpen(false);
      setDepositRefNumber("");
      setDepositEvidenceFile(null);
      addToast({
        type: "success",
        title: "Payment reference submitted",
        message: "Evidence is pending review. Class access will not change until an authorized reviewer approves it."
      });
    } catch (err) {
      addToast({
        type: "error",
        title: "Payment evidence not submitted",
        message: err instanceof Error ? err.message : "Please try again."
      });
    } finally {
      setIsSubmittingDeposit(false);
    }
  };

  // Handle Leave Note Submission
  const handleLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leaveNote.trim()) {
      addToast({
        type: "warning",
        title: "Note Required",
        message: "Please provide a brief reason for missing the live class."
      });
      return;
    }

    const newReq: ParentLeaveRequest = {
      id: `leave_${Date.now()}`,
      childId: activeChild.id,
      childName: activeChild.name,
      tutorName: leaveTutor,
      startDate: leaveDate,
      endDate: leaveDate,
      reason: leaveReason,
      note: leaveNote.trim(),
      hasMedicalCertificate: false,
      status: "pending",
      submittedDate: new Date().toISOString().split("T")[0]
    };

    setLeaveRequests([newReq, ...leaveRequests]);
    setIsLeaveModalOpen(false);
    setLeaveNote("");

    addToast({
      type: "success",
      title: "Notice Dispatched to Tutor",
      message: `Absence request for ${leaveDate} submitted to ${leaveTutor}. Class recording validity will be extended.`
    });

    try {
      await api.parents.submitLeaveRequest({
        childId: activeChild.id,
        startDate: leaveDate,
        endDate: leaveDate,
        reason: leaveReason,
        note: leaveNote.trim(),
        tutorName: leaveTutor,
      });
    } catch (err) {
      console.warn("Backend leave request submission skipped:", err);
    }
  };

  if (childrenList.length === 0 && (isLoading || loadError)) {
    return (
      <div className="rounded-3xl border border-border bg-white p-8 text-center shadow-xs">
        <h1 className="text-xl font-black text-foreground">Parent &amp; Guardian Portal</h1>
        <p className="mt-2 text-sm text-slate-600" role={loadError ? "alert" : "status"}>
          {isLoading
            ? "Loading linked student records..."
            : loadError}
        </p>
        {!isLoading && loadError && (
          <button
            type="button"
            onClick={() => fetchParentData(true)}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white hover:bg-primary-hover disabled:opacity-60"
            disabled={isLoading}
          >
            <RefreshCw className="h-4 w-4" />
            Retry
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-12">
      {/* ========================================================= */}
      {/* TOP BANNER: SOLO TUTOR SAAS PARENT COMMAND CENTER         */}
      {/* ========================================================= */}
      <div className="rounded-3xl bg-gradient-to-r from-primary-hover via-primary to-primary-hover p-4 sm:p-8 text-white shadow-xl relative overflow-hidden border border-primary">
        <div className="absolute -right-16 -top-16 w-64 h-64 bg-white/5 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute -left-12 -bottom-12 w-48 h-48 bg-accent/10 rounded-full blur-xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6">
          {/* Identity & Portal Title */}
          <div className="space-y-1.5 sm:space-y-2">
            <h1 className="text-xl sm:text-3xl font-black tracking-tight text-white leading-tight">
              {TAB_BANNER_COPY[activeTab].title}
            </h1>
            <p className="text-xs sm:text-sm text-emerald-100/90 max-w-xl font-medium leading-relaxed">
              {TAB_BANNER_COPY[activeTab].subtitlePrefix} <strong className="text-white font-bold">{activeChild.name}</strong> ({activeChild.grade}).
            </p>
          </div>

          {/* Child Switcher Selector Pills */}
          <div className="bg-black/30 backdrop-blur-md p-2.5 sm:p-2 rounded-2xl border border-white/10 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-2 max-w-full">
            <div className="flex items-center justify-between gap-2 sm:contents">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-200/80 px-1 sm:px-3 text-left shrink-0">
                Select Child:
              </span>

              {/* Mobile Link Child & Refresh Actions */}
              <div className="flex sm:hidden items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsLinkChildModalOpen(true)}
                  className="h-7 flex items-center gap-1 px-2.5 rounded-lg bg-accent hover:bg-[#e5a92a] text-slate-950 text-[11px] font-black transition-all cursor-pointer shrink-0 shadow-xs"
                  title="Link a Child Student Account"
                >
                  <PlusCircle className="h-3 w-3" />
                  <span className="whitespace-nowrap">Link Child</span>
                </button>

                <button
                  type="button"
                  onClick={() => fetchParentData(true)}
                  disabled={isLoading}
                  className="h-7 w-7 rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-all cursor-pointer flex items-center justify-center shrink-0"
                  title="Refresh Children Records"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:overflow-x-auto no-scrollbar min-w-0 py-0.5">
              {childrenList.length === 0 ? (
                <span className="px-3 py-1.5 rounded-xl bg-white/10 text-emerald-100 text-xs font-semibold">
                  No linked students yet
                </span>
              ) : (
                childrenList.map((child) => {
                  const isSelected = child.id === activeChild.id;
                  return (
                    <div
                      key={child.id}
                      className={`h-10 flex items-center justify-between sm:justify-start gap-1.5 pl-2.5 pr-1.5 rounded-xl text-xs font-bold transition-all w-full sm:w-auto sm:shrink-0 min-w-0 ${
                        isSelected
                          ? "bg-white text-primary-hover shadow-lg font-black"
                          : "bg-white/10 text-white hover:bg-white/20 hover:text-emerald-100"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleChildSwitch(child.id)}
                        className="flex items-center gap-2 cursor-pointer focus:outline-none min-w-0 flex-1"
                      >
                        <div
                          className={`h-6.5 w-6.5 rounded-lg flex items-center justify-center font-black text-[11px] shrink-0 ${
                            isSelected ? "bg-primary text-white" : "bg-white/20 text-white"
                          }`}
                        >
                          {child.avatarText || "ST"}
                        </div>
                        <div className="text-left leading-tight min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="truncate sm:whitespace-nowrap font-bold">{child.name}</p>
                            {child.isPendingApproval && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-400 text-amber-950 font-black shrink-0">
                                Pending
                              </span>
                            )}
                            {child.isRejected && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-rose-500 text-white font-black shrink-0">
                                Declined
                              </span>
                            )}
                          </div>
                          <p className={`text-[10px] truncate sm:whitespace-nowrap ${isSelected ? "text-slate-600 font-semibold" : "text-emerald-200/80"}`}>
                            {child.admissionNo || child.grade}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setChildToUnlink(child);
                        }}
                        title={(child.isPendingApproval || child.isRejected) ? "Remove Link Request" : "Remove Child"}
                        aria-label={`Remove ${child.name}`}
                        className={`p-1 rounded-md transition-colors cursor-pointer shrink-0 ${
                          isSelected
                            ? "text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            : "text-emerald-200/70 hover:text-white hover:bg-rose-500/80"
                        }`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Link Child & Refresh Actions */}
            <div className="hidden sm:flex items-center gap-1.5 shrink-0 self-center">
              <button
                type="button"
                onClick={() => setIsLinkChildModalOpen(true)}
                className="h-8 flex items-center gap-1 px-2.5 rounded-lg bg-accent hover:bg-[#e5a92a] text-slate-950 text-[11px] font-black transition-all cursor-pointer shrink-0 shadow-xs"
                title="Link a Child Student Account"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span className="whitespace-nowrap">Link Child</span>
              </button>

              <button
                type="button"
                onClick={() => fetchParentData(true)}
                disabled={isLoading}
                className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-all cursor-pointer flex items-center justify-center shrink-0"
                title="Refresh Children Records"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {activeChild.isPendingApproval && (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 sm:p-5 flex items-start gap-3.5 shadow-xs">
          <div className="p-2.5 rounded-xl bg-amber-100 text-amber-900 shrink-0 mt-0.5">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-amber-950">
              Child Linking Request Pending Student Approval
            </h3>
            <p className="text-xs text-amber-800 mt-1 leading-relaxed font-medium">
              A security verification request has been sent to <strong>{activeChild.name}</strong> ({activeChild.admissionNo}). To safeguard student privacy, their tuition courses, fee receipts, and marks will be unlocked as soon as the student approves the request in their portal or via email.
            </p>
          </div>
        </div>
      )}

      {activeChild.isRejected && (
        <div className="bg-rose-50 border-2 border-rose-200 rounded-2xl p-4 sm:p-5">
          <h3 className="text-sm font-black text-rose-950">Link Request Declined</h3>
          <p className="text-xs text-rose-800 mt-1 leading-relaxed">
            {activeChild.name} declined this request. No student profile or payment data is available. Contact the organization before submitting a new request.
          </p>
        </div>
      )}

      {childrenList.length === 0 && !isLoading && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-primary-soft-border shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-black text-foreground">
              No Student Account Linked Yet
            </h2>
            <p className="text-xs text-slate-600 max-w-xl">
              Link your child&apos;s student profile using their unique Student ID (e.g., <code className="font-mono font-bold text-primary">STU-1234</code>), mobile number, or email address to view their real enrolled tutors, live classes, fee invoices, and paper marks.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsLinkChildModalOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-black shadow-xs transition-all flex items-center gap-2 shrink-0 cursor-pointer"
          >
            <PlusCircle className="h-4 w-4 text-accent" />
            <span>Link Child Student ID</span>
          </button>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 1: EXECUTIVE OVERVIEW                                 */}
      {/* ========================================================= */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {/* Key Executive KPI Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-4">
            {/* Card 1: Active Tutors */}
            <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-border shadow-xs hover:border-primary/40 transition-all flex flex-col">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] sm:text-xs font-bold text-slate-500 uppercase tracking-wider leading-snug">Active Tutors</span>
                <span className="p-1.5 sm:p-2 rounded-xl bg-emerald-50 text-primary shrink-0">
                  <GraduationCap className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
              </div>
              <div className="mt-2 sm:mt-3 flex-1 flex flex-col justify-between">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <span className="text-lg sm:text-3xl font-black text-foreground leading-none whitespace-nowrap">
                    {uniqueTutorsCount} {uniqueTutorsCount === 1 ? "Tutor" : "Tutors"}
                  </span>
                  <span className="text-[10px] sm:text-xs font-bold text-emerald-700 bg-emerald-50 px-1.5 sm:px-2 py-0.5 rounded-full whitespace-nowrap">
                    {activeChild.enrolments.length} {activeChild.enrolments.length === 1 ? "Package" : "Packages"}
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-1.5 leading-snug">Theory &amp; Model Paper Batches</p>
              </div>
            </div>

            {/* Card 2: Monthly Tuition Fee */}
            <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-border shadow-xs hover:border-primary/40 transition-all flex flex-col">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] sm:text-xs font-bold text-slate-500 uppercase tracking-wider leading-snug">Monthly Fee</span>
                <span className="p-1.5 sm:p-2 rounded-xl bg-amber-50 text-amber-700 shrink-0">
                  <CreditCard className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
              </div>
              <div className="mt-2 sm:mt-3 flex-1 flex flex-col justify-between">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <span className="text-lg sm:text-3xl font-black text-foreground leading-none whitespace-nowrap">
                    LKR {(
                      activeChild.monthlyInvestmentLkr ??
                      (activeChild.enrolments || []).reduce((sum, e) => sum + (Number(e.monthlyFeeLkr) || 0), 0)
                    ).toLocaleString()}
                  </span>
                  <span className="text-[10px] sm:text-xs font-bold text-slate-600 bg-slate-100 px-1.5 sm:px-2 py-0.5 rounded-full whitespace-nowrap">
                    / month
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-1.5 leading-snug">
                  Status:{" "}
                  {(activeChild.pendingSlipsCount ?? 0) > 0
                    ? `${activeChild.pendingSlipsCount} Slip(s) Under Review`
                    : (activeChild.enrolments || []).length > 0
                    ? "All Paid & Active"
                    : "No Active Subscriptions"}
                </p>
              </div>
            </div>

            {/* Card 3: Assignments & Marks Performance */}
            <div className="col-span-2 md:col-span-1 bg-white rounded-2xl p-3.5 sm:p-5 border border-border shadow-xs hover:border-primary/40 transition-all flex flex-col">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] sm:text-xs font-bold text-slate-500 uppercase tracking-wider">Assignments &amp; Marks Average</span>
                <span className="p-1.5 sm:p-2 rounded-xl bg-indigo-50 text-indigo-700 shrink-0">
                  <Award className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
              </div>
              <div className="mt-2 sm:mt-3 flex-1 flex flex-col justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xl sm:text-3xl font-black text-foreground leading-none whitespace-nowrap">{activeChild.overallAverage ?? 0}%</span>
                  {(activeChild.paperMarks || []).length > 0 ? (
                    <span className="text-[10px] sm:text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full whitespace-nowrap">
                      {(activeChild.paperMarks || []).length} Graded
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full whitespace-nowrap">
                      No Marks Yet
                    </span>
                  )}
                </div>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-1.5 leading-snug">
                  {(activeChild.paperMarks || []).length > 0
                    ? `Across ${(activeChild.paperMarks || []).length} graded assignments`
                    : "Marks appear once assignments are graded by the tutor"}
                </p>
              </div>
            </div>
          </div>

          {/* Quick Action Shortcuts Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => setIsDepositModalOpen(true)}
              className="p-4 rounded-2xl bg-primary-soft border border-primary-soft-border hover:bg-primary-soft-border text-left transition-all flex items-center justify-between group cursor-pointer shadow-2xs"
            >
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-primary text-white flex items-center justify-center font-bold">
                  <UploadCloud className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-foreground">Upload Bank Deposit Slip</p>
                  <p className="text-xs text-slate-600">Submit BOC, ComBank or HNB receipt</p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-primary group-hover:translate-x-1 transition-transform" />
            </button>

            <button
              type="button"
              onClick={() => handleTabChange("fees")}
              className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 hover:bg-indigo-100/70 text-left transition-all flex items-center justify-between group cursor-pointer shadow-2xs"
            >
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">Invoices &amp; Receipts Ledger</p>
                  <p className="text-xs text-slate-600">View tax vouchers &amp; clearance status</p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-indigo-700 group-hover:translate-x-1 transition-transform" />
            </button>
          </div>

          {/* Upcoming Live Masterclasses Schedule Strip */}
          <div className="bg-white rounded-3xl p-4 sm:p-6 border border-border shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-black text-foreground leading-snug">Upcoming Live Online Classes for {activeChild.name}</h2>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 leading-relaxed">Live lecture schedule with 1-click meeting access and WhatsApp updates</p>
              </div>
              <button
                type="button"
                onClick={() => handleTabChange("tuition_classes")}
                className="text-xs font-bold text-primary hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                <span>View Enrolled Tutors</span>
                <ChevronRight className="h-3 w-3 shrink-0" />
              </button>
            </div>

            {activeChild.enrolments.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-200 bg-background text-center space-y-1">
                <p className="text-sm font-bold text-slate-700">No Live Classes Scheduled Yet</p>
                <p className="text-xs text-slate-500">
                  Once {activeChild.name} enrolls in a course or tuition package, upcoming live sessions will appear here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
                {activeChild.enrolments.map((enrol) => (
                  <div
                    key={enrol.id}
                    className="p-3.5 sm:p-4 rounded-2xl border border-slate-200 bg-background hover:border-primary/50 transition-all space-y-2.5 sm:space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] sm:text-xs font-bold text-primary bg-primary-soft px-2 py-0.5 rounded-md leading-snug min-w-0">
                        {enrol.subject}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0 mt-0.5">
                        <Video className="h-3 w-3 text-purple-600 shrink-0" />
                        <span>{enrol.platform}</span>
                      </span>
                    </div>

                    <div>
                      <h3 className="font-extrabold text-sm text-foreground">{enrol.teacherName}</h3>
                      <p className="text-xs text-slate-600 font-medium mt-0.5 line-clamp-1">{enrol.nextSessionTopic}</p>
                    </div>

                    <div className="p-2.5 rounded-xl bg-white border border-slate-100 text-xs text-slate-600 flex items-center justify-between">
                      <span className="font-bold text-slate-700 flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-amber-600" />
                        <span>{enrol.nextSessionDate}</span>
                      </span>
                      {enrol.meetingUrl && enrol.meetingUrl !== "#" ? (
                        <a
                          href={enrol.meetingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] font-black text-primary hover:underline flex items-center gap-1"
                        >
                          <span>Join Link</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-400">No Link Yet</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Active Tutors Detailed Enrolment Cards */}
          <div className="bg-white rounded-3xl p-6 sm:p-7 border border-border shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-lg font-black text-foreground">Enrolled Tuition Masterclasses</h2>
                <p className="text-xs text-slate-500">Current course packages, fees, and clearance status</p>
              </div>
              <button
                type="button"
                onClick={() => setCurrentView("connect")}
                className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-black shadow-sm transition-all flex items-center gap-2 shrink-0 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 text-accent" />
                <span>Find &amp; Add More Tutors</span>
              </button>
            </div>

            {activeChild.enrolments.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-200 bg-background text-center space-y-2">
                <p className="text-sm font-bold text-slate-700">No Enrolled Tuition Masterclasses</p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {activeChild.name} has not enrolled in any courses or monthly packages yet.
                </p>
              </div>
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {activeChild.enrolments.map((enrol) => (
                <div
                  key={enrol.id}
                  className="rounded-2xl border border-primary-soft-border bg-surface p-4 sm:p-5 hover:shadow-md transition-all flex flex-col justify-between space-y-3.5 sm:space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
                        <div
                          className="h-10 w-10 sm:h-11 sm:w-11 rounded-xl bg-primary text-white font-black text-xs sm:text-sm flex items-center justify-center shrink-0 shadow-2xs overflow-hidden mt-0.5"
                        >
                          {enrol.avatarUrl ? (
                            <img
                              src={enrol.avatarUrl}
                              alt={enrol.teacherName}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span>{enrol.initials || "ED"}</span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="font-extrabold text-sm text-foreground leading-snug truncate">{enrol.teacherName}</h3>
                          <p className="text-[11px] sm:text-xs font-semibold text-slate-500 leading-snug line-clamp-2 mt-0.5">{enrol.subject}</p>
                        </div>
                      </div>

                      <span
                        className={`text-[10px] font-black uppercase px-2 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0 mt-0.5 ${
                          enrol.feeStatus === "paid"
                            ? "bg-emerald-100 text-emerald-800"
                            : enrol.feeStatus === "pending_slip"
                            ? "bg-amber-100 text-amber-800 animate-pulse"
                            : "bg-red-100 text-red-800"
                        }`}
                      >
                        {enrol.feeStatus === "paid" ? "Paid & Active" : enrol.feeStatus === "pending_slip" ? "Slip In Review" : "Overdue"}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed font-medium">
                      {enrol.packageName}
                    </p>

                    <div className="p-3 rounded-xl bg-background border border-slate-200/80 space-y-2 text-[11px] sm:text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 whitespace-nowrap shrink-0">Monthly Fee:</span>
                        <span className="font-black text-foreground text-right whitespace-nowrap">LKR {enrol.monthlyFeeLkr.toLocaleString()}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 whitespace-nowrap shrink-0">Access Valid:</span>
                        <span className="font-bold text-slate-700 text-right truncate">{enrol.validUntil}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 whitespace-nowrap shrink-0">Attendance:</span>
                        <span className="font-black text-emerald-700 text-right whitespace-nowrap">{enrol.attendanceRate}% ({enrol.attendedSessions}/{enrol.totalSessions} Sessions)</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 whitespace-nowrap shrink-0">
                          <span className="sm:hidden">Latest Score:</span>
                          <span className="hidden sm:inline">Latest Assignment Score:</span>
                        </span>
                        <span className="font-black text-primary text-right truncate">
                          {enrol.latestPaperMark > 0 ? `${enrol.latestPaperMark}/${enrol.latestPaperMax}` : "No assignment graded yet"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
                    {enrol.feeStatus === "pending_slip" ? (
                      <button
                        type="button"
                        onClick={() => handleTabChange("fees")}
                        className="flex-1 py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold transition-all text-center cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <Clock className="h-3.5 w-3.5" />
                        <span>Slip Status</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setDepositPackageId(enrol.packageId || "");
                          setDepositAmount(enrol.monthlyFeeLkr);
                          setIsDepositModalOpen(true);
                        }}
                        disabled={!enrol.packageId}
                        className="flex-1 py-2 px-3 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-xs font-bold transition-all text-center cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <UploadCloud className="h-3.5 w-3.5 text-amber-300" />
                        <span>Upload Next Slip</span>
                      </button>
                    )}

                    {enrol.whatsappGroupUrl && (
                      <a
                        href={enrol.whatsappGroupUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="py-2 px-3 rounded-xl border border-slate-200 text-emerald-700 hover:bg-emerald-50 text-xs font-bold transition-colors flex items-center gap-1"
                        title="Tutor WhatsApp Community"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: ENROLLED TUTORS & BATCH DETAILS                    */}
      {/* ========================================================= */}
      {activeTab === "tuition_classes" && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl p-6 border border-border shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-black text-foreground">Active Masterclass Cohorts</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Detailed roster of individual educators, live schedules, and syllabus packages for {activeChild.name}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsDepositModalOpen(true)}
              className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-black shadow-sm transition-all flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <UploadCloud className="h-4 w-4 text-accent" />
              <span>Submit Monthly Deposit Slip</span>
            </button>
          </div>

          {/* Enrolled Subjects & Subscriptions Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-white border border-border shadow-xs space-y-1">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Enrolled Packages</span>
              <p className="font-black text-sm text-foreground">
                {activeChild.enrolments.length} {activeChild.enrolments.length === 1 ? "Package" : "Packages"} ({uniqueTutorsCount} {uniqueTutorsCount === 1 ? "Tutor" : "Tutors"})
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                {activeChild.enrolments.length > 0
                  ? activeChild.enrolments.map((e) => e.subject).slice(0, 2).join(", ")
                  : "No courses enrolled"}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-border shadow-xs space-y-1">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Academic Stage</span>
              <p className="font-black text-sm text-foreground">
                {activeChild.grade || "Active Student"}
              </p>
              <p className="text-[11px] text-slate-500">
                {activeChild.admissionNo || "Verified Tuition Cohort"}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-border shadow-xs space-y-1">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Tuition Subscriptions</span>
              <p className="font-black text-sm text-primary">
                {activeChild.enrolments.filter((e) => e.feeStatus === "paid").length} Active Passes
              </p>
              <p className="text-[11px] text-emerald-600 font-semibold">
                {(activeChild.pendingSlipsCount ?? 0) > 0
                  ? `${activeChild.pendingSlipsCount} Slip(s) Under Review`
                  : activeChild.enrolments.length > 0
                  ? "Bank Slips Verified • Paid"
                  : "No active passes"}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-border shadow-xs space-y-1">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Live Classes</span>
              <p className="font-black text-sm text-foreground">
                {activeChild.enrolments.filter((e) => e.meetingUrl && e.meetingUrl !== "#").length} Scheduled
              </p>
              <p className="text-[11px] text-slate-500">Google Meet &amp; Zoom Access</p>
            </div>
          </div>

          {activeChild.enrolments.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 border border-dashed border-slate-200 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700">No Active Masterclass Cohorts</p>
              <p className="text-xs text-slate-500">
                No enrolled tutors found for {activeChild.name}.
              </p>
            </div>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {activeChild.enrolments.map((enrol) => (
              <div
                key={enrol.id}
                className="bg-white rounded-3xl p-6 border border-border shadow-xs hover:border-primary/50 transition-all flex flex-col justify-between space-y-4"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className="h-12 w-12 rounded-2xl bg-primary text-white font-black text-base flex items-center justify-center shadow-xs overflow-hidden">
                        {enrol.avatarUrl ? (
                          <img
                            src={enrol.avatarUrl}
                            alt={enrol.teacherName}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span>{enrol.initials || "ED"}</span>
                        )}
                      </div>
                      <div>
                        <h3 className="font-extrabold text-base text-foreground">{enrol.teacherName}</h3>
                        <p className="text-xs font-bold text-slate-500">{enrol.subject}</p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="p-3 rounded-xl bg-background border border-slate-100">
                      <p className="text-[11px] font-bold text-slate-500 uppercase">Enrolled Cohort</p>
                      <p className="font-extrabold text-slate-900 mt-0.5">{enrol.batch}</p>
                    </div>

                    <div className="p-3 rounded-xl bg-background border border-slate-100">
                      <p className="text-[11px] font-bold text-slate-500 uppercase">Live Lecture Schedule</p>
                      <p className="font-bold text-primary mt-0.5">{enrol.liveClassSchedule}</p>
                    </div>

                    <div className="p-3 rounded-xl bg-background border border-slate-100 flex items-center justify-between">
                      <div>
                        <p className="text-[11px] font-bold text-slate-500 uppercase">Platform Link</p>
                        <p className="font-bold text-slate-800">{enrol.platform}</p>
                      </div>
                      {enrol.meetingUrl && enrol.meetingUrl !== "#" ? (
                        <a
                          href={enrol.meetingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1 rounded-lg bg-primary text-white text-xs font-bold hover:bg-primary-hover flex items-center gap-1"
                        >
                          <span>Join</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-400">Not Scheduled</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Direct Contact:</span>
                    <span className="font-bold text-slate-800">{enrol.tutorPhone}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Attendance:</span>
                    <span className="font-black text-primary">{enrol.attendanceRate}% ({enrol.attendedSessions}/{enrol.totalSessions})</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 3: FEES, INVOICES & BANK DEPOSIT SLIPS                */}
      {/* ========================================================= */}
      {activeTab === "fees" && (
        <div className="space-y-6">
          {/* Invoices & Receipts Ledger Table */}
          <div className="bg-white rounded-3xl p-4 sm:p-7 border border-border shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="space-y-1">
                <h3 className="text-base sm:text-lg font-black text-foreground">Official Invoices &amp; Verified Slips</h3>
                <p className="text-xs text-slate-500">Historical records of bank deposits, online cards, and tutor approvals</p>
              </div>
              <button
                type="button"
                onClick={() => setIsDepositModalOpen(true)}
                className="w-full sm:w-auto justify-center px-5 py-2.5 rounded-xl bg-primary text-white hover:bg-primary-hover text-xs font-black flex items-center gap-2 shadow-sm cursor-pointer transition-all shrink-0"
              >
                <UploadCloud className="h-4 w-4 shrink-0" />
                <span>Upload Bank Deposit Slip</span>
              </button>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-background text-slate-700 font-black uppercase text-[10px]">
                  <tr>
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-4">Tutor &amp; Subject</th>
                    <th className="py-3 px-4">Month</th>
                    <th className="py-3 px-4">Amount</th>
                    <th className="py-3 px-4">Payment Method</th>
                    <th className="py-3 px-4">Bank / Slip Ref</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {invoices.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 px-4 text-center text-slate-500">
                        No tuition invoices or bank deposit slips recorded yet.
                      </td>
                    </tr>
                  ) : (
                  invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3.5 px-4 font-black text-slate-900">{inv.invoiceNumber || "Pending evidence"}</td>
                      <td className="py-3.5 px-4">
                        <span className="font-bold text-slate-800">{inv.teacherName}</span>
                        <span className="block text-[10px] text-slate-500">{inv.subject}</span>
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-700">
                        {inv.month || (inv.submittedAt ? `Submitted ${new Date(inv.submittedAt).toLocaleDateString()}` : "—")}
                      </td>
                      <td className="py-3.5 px-4 font-black text-foreground">LKR {inv.amountLkr.toLocaleString()}</td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold uppercase">
                          {inv.paymentMethod?.replace("_", " ") || "Pending evidence"}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-bold text-slate-700">{inv.slipRefNumber || "N/A"}</span>
                        {inv.bankName && <span className="block text-[10px] text-slate-500">{inv.bankName}</span>}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            inv.status === "cleared"
                              ? "bg-emerald-100 text-emerald-800"
                              : inv.status === "under_review"
                              ? "bg-amber-100 text-amber-800 animate-pulse"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          {inv.status === "cleared" ? "Cleared" : inv.status === "under_review" ? "Under Review" : "Overdue"}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedInvoice(inv);
                            setIsReceiptModalOpen(true);
                          }}
                          className="px-3 py-1 rounded-lg border border-slate-200 hover:bg-primary-soft text-primary font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileText className="h-3 w-3" />
                          <span>Voucher</span>
                        </button>
                      </td>
                    </tr>
                  ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}



      {/* ========================================================= */}
      {/* TAB 5: ASSIGNMENTS & ASSESSMENT MARKS                     */}
      {/* ========================================================= */}
      {activeTab === "progress" && (
        <div className="space-y-6">
          {/* Learning Progress & Mastery Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
            <div className="bg-white rounded-2xl p-3 sm:p-4 border border-border shadow-xs space-y-1.5 min-w-0">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Assessment Mastery</span>
              <div className="flex flex-wrap items-baseline gap-1.5 sm:gap-2">
                <p className="text-xl sm:text-2xl font-black text-primary">{activeChild.overallAverage ?? 0}%</p>
                <span className="text-[10px] font-bold text-slate-500">Avg Score</span>
              </div>
              <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-primary h-full rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, activeChild.overallAverage ?? 0)}%` }}
                />
              </div>
            </div>

            <div className="bg-white rounded-2xl p-3 sm:p-4 border border-border shadow-xs space-y-1.5 min-w-0">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Live Attendance</span>
              <div className="flex flex-wrap items-baseline gap-1.5 sm:gap-2">
                <p className="text-xl sm:text-2xl font-black text-foreground">{activeChild.attendanceRate ?? 0}%</p>
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md whitespace-nowrap">
                  {activeChild.presentDays ?? 0}/{activeChild.totalDays ?? 0} Sessions
                </span>
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-500 leading-snug">Live class participation</p>
            </div>

            <div className="bg-white rounded-2xl p-3 sm:p-4 border border-border shadow-xs space-y-1.5 min-w-0">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Graded Assessments</span>
              <div className="flex flex-wrap items-baseline gap-1.5 sm:gap-2">
                <p className="text-xl sm:text-2xl font-black text-amber-600">{(activeChild.paperMarks || []).length}</p>
                <span className="text-[10px] font-bold text-slate-500">Evaluated</span>
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-500 leading-snug">Assignments &amp; online quizzes</p>
            </div>

            <div className="bg-white rounded-2xl p-3 sm:p-4 border border-border shadow-xs space-y-1.5 min-w-0">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Subjects Tracked</span>
              <div className="flex flex-wrap items-baseline gap-1.5 sm:gap-2">
                <p className="text-xl sm:text-2xl font-black text-foreground">{activeChild.enrolments.length}</p>
                <span className="text-[10px] font-bold text-slate-500">Active Batches</span>
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-500 leading-snug">Across {uniqueTutorsCount} {uniqueTutorsCount === 1 ? "tutor" : "tutors"}</p>
            </div>
          </div>

          {/* Subject Filter Dropdown & Quick Analytics Strip */}
          <div className="bg-white rounded-2xl p-4 border border-border shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {/* Subject Filter Dropdown */}
            <div className="w-full sm:w-80">
              <CustomSelect
                value={paperSubjectFilter}
                onChange={(e) => setPaperSubjectFilter(e.target.value)}
                aria-label="Filter by subject"
                className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
              >
                <option value="all">
                  All Subjects ({(activeChild.paperMarks || []).length})
                </option>
                {availablePaperSubjects.map((sub) => {
                  const count = (activeChild.paperMarks || []).filter((p) => p.subject === sub).length;
                  return (
                    <option key={sub} value={sub}>
                      {sub} ({count})
                    </option>
                  );
                })}
              </CustomSelect>
            </div>

            {/* Quick Metrics Tag Strip */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs shrink-0">
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                <span className="text-slate-500 font-normal">Average Score:</span>
                <span className="font-black text-foreground">
                  {(
                    filteredPapers.reduce((acc, p) => acc + (p.maxScore > 0 ? (p.score / p.maxScore) * 100 : p.score), 0) /
                    (filteredPapers.length || 1)
                  ).toFixed(1)}%
                </span>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-900 border border-amber-200 font-bold">
                <span className="text-slate-500 font-normal">Graded Count:</span>
                <span className="font-black text-amber-800">
                  {filteredPapers.length}
                </span>
              </div>
            </div>
          </div>

          {/* ASSIGNMENTS & MARKS TABLE */}
          <div className="bg-white rounded-3xl p-6 border border-border shadow-xs space-y-4">
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-background text-slate-700 font-black uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Assignment Title</th>
                    <th className="py-3 px-4">Subject &amp; Tutor</th>
                    <th className="py-3 px-4 text-center">Marks</th>
                    <th className="py-3 px-4 text-center">Grade</th>
                    <th className="py-3 px-4">Tutor Feedback</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {filteredPapers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 px-4 text-center text-slate-500">
                        No graded assignments recorded yet for {activeChild.name}.
                      </td>
                    </tr>
                  ) : (
                    filteredPapers.map((paper) => (
                      <tr key={paper.id} className="hover:bg-slate-50/80 transition-colors">
                        {/* Date */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="font-bold text-slate-900">{paper.date}</span>
                        </td>

                        {/* Title */}
                        <td className="py-3.5 px-4 font-bold text-slate-900 max-w-xs">
                          <p className="line-clamp-2">{paper.title}</p>
                        </td>

                        {/* Tutor & Subject */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="font-bold text-primary block">{paper.subject}</span>
                          <span className="text-[10px] text-slate-500 font-semibold">{paper.tutorName}</span>
                        </td>

                        {/* Score & Visual Bar */}
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          <span className="text-base font-black text-foreground">{paper.score}</span>
                          <span className="text-[10px] text-slate-400 font-bold"> / {paper.maxScore}</span>
                          <div className="w-20 mx-auto bg-slate-100 h-1.5 rounded-full overflow-hidden mt-1">
                            <div
                              className={`h-full rounded-full ${
                                paper.score >= 85 ? "bg-emerald-500" : paper.score >= 70 ? "bg-blue-500" : "bg-amber-500"
                              }`}
                              style={{ width: `${Math.min(100, (paper.score / (paper.maxScore || 100)) * 100)}%` }}
                            />
                          </div>
                        </td>

                        {/* Grade Badge */}
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          <span className="inline-block px-2.5 py-1 rounded-md bg-primary-soft text-primary font-black text-xs">
                            Grade {paper.grade}
                          </span>
                        </td>

                        {/* Tutor Feedback */}
                        <td className="py-3.5 px-4 max-w-xs">
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-slate-600 line-clamp-2 text-xs">
                              {paper.tutorFeedback || "Completed & graded by tutor."}
                            </p>
                            <button
                              type="button"
                              onClick={() => setSelectedPaperModal(paper)}
                              className="px-3 py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all shadow-2xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                            >
                              <FileText className="h-3 w-3" />
                              <span>View</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 5B: ONLINE ASSESSMENT SCHEDULE                        */}
      {/* ========================================================= */}
      {activeTab === "assessments" && (
        <div className="space-y-6">
          {/* Upcoming Live & Assessment Sessions by Tutor */}
          <div className="bg-white rounded-3xl p-4 sm:p-6 border border-border shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-black text-foreground">Scheduled Class &amp; Assessment Timetable</h3>
                <p className="text-xs text-slate-500">
                  Upcoming sessions and online assessments across {activeChild.name}&apos;s enrolled subjects
                </p>
              </div>
            </div>

            {activeChild.enrolments.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-200 bg-background text-center space-y-1">
                <p className="text-sm font-bold text-slate-700">No Assessments or Sessions Scheduled</p>
                <p className="text-xs text-slate-500">
                  Once {activeChild.name} enrolls in tuition batches, scheduled online assessments and live sessions will appear here.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile Card Layout */}
                <div className="md:hidden space-y-3">
                  {activeChild.enrolments.map((enrol) => (
                    <div
                      key={enrol.id}
                      className="rounded-2xl border border-slate-200 bg-background p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-foreground leading-snug">{enrol.subject}</p>
                          {enrol.packageName && enrol.packageName !== enrol.subject && (
                            <p className="text-[11px] text-slate-500 truncate">{enrol.packageName}</p>
                          )}
                          <p className="text-[11px] font-bold text-slate-700 mt-0.5">{enrol.teacherName}</p>
                        </div>
                        <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px] whitespace-nowrap">
                          {enrol.platform}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-primary flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                            <span className="truncate">{enrol.nextSessionDate || enrol.liveClassSchedule}</span>
                          </p>
                          {enrol.nextSessionTopic && (
                            <p className="text-[11px] text-slate-500 mt-0.5 truncate">{enrol.nextSessionTopic}</p>
                          )}
                        </div>
                        {enrol.meetingUrl && enrol.meetingUrl !== "#" ? (
                          <a
                            href={enrol.meetingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-[11px] font-bold whitespace-nowrap"
                          >
                            <span>Join</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="shrink-0 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold whitespace-nowrap">
                            Awaiting Date
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table Layout */}
                <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-background text-slate-700 font-black uppercase text-[10px] tracking-wider">
                      <tr>
                        <th className="py-3 px-4">Subject &amp; Package</th>
                        <th className="py-3 px-4">Educator</th>
                        <th className="py-3 px-4">Next Scheduled Session / Assessment</th>
                        <th className="py-3 px-4">Platform</th>
                        <th className="py-3 px-4 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {activeChild.enrolments.map((enrol) => (
                        <tr key={enrol.id} className="hover:bg-background transition-colors">
                          <td className="py-3.5 px-4">
                            <p className="font-extrabold text-foreground">{enrol.subject}</p>
                            <p className="text-[11px] text-slate-500">{enrol.packageName}</p>
                          </td>
                          <td className="py-3.5 px-4 font-bold text-slate-800">{enrol.teacherName}</td>
                          <td className="py-3.5 px-4">
                            <p className="font-bold text-primary flex items-center gap-1.5">
                              <Clock className="h-3.5 w-3.5 text-amber-600" />
                              <span>{enrol.nextSessionDate || enrol.liveClassSchedule}</span>
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">{enrol.nextSessionTopic}</p>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px] whitespace-nowrap">
                              {enrol.platform}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            {enrol.meetingUrl && enrol.meetingUrl !== "#" ? (
                              <a
                                href={enrol.meetingUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-primary hover:bg-primary-hover text-white text-[11px] font-bold whitespace-nowrap"
                              >
                                <span>Join</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold whitespace-nowrap">
                                Awaiting Date
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* Completed & Graded Assessments Timeline */}
          {(activeChild.paperMarks || []).length > 0 && (
            <div className="bg-white rounded-3xl p-6 border border-border shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-black text-foreground">Recent Completed Assessments</h3>
                  <p className="text-xs text-slate-500">Evaluated quizzes and assignments for {activeChild.name}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleTabChange("progress")}
                  className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span>Full Marks Ledger</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {(activeChild.paperMarks || []).slice(0, 6).map((paper) => (
                  <div
                    key={paper.id}
                    className="p-4 rounded-2xl border border-slate-200 bg-background flex flex-col justify-between gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-primary-soft text-primary">
                        {paper.subject}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">{paper.date}</span>
                    </div>
                    <p className="text-xs font-extrabold text-foreground">{paper.title}</p>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                      <span className="text-slate-500 font-semibold">{paper.tutorName}</span>
                      <span className="font-black text-primary">
                        {paper.score}/{paper.maxScore} (Grade {paper.grade})
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 6: TUTOR ANNOUNCEMENTS & CIRCULARS                    */}
      {/* ========================================================= */}
      {activeTab === "circulars" && (
        <div className="space-y-6">
          {(activeChild.announcements || []).length === 0 ? (
            <div className="bg-white rounded-3xl p-8 border border-dashed border-slate-200 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700">No Announcements Posted Yet</p>
              <p className="text-xs text-slate-500">
                Official circulars and educator notices will appear here once published.
              </p>
            </div>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {(activeChild.announcements || []).map((ann) => (
              <div
                key={ann.id}
                className="bg-white rounded-3xl p-6 border border-border shadow-xs flex flex-col justify-between hover:border-primary/50 transition-all group"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${
                        ann.priority === "urgent" ? "bg-red-100 text-red-800" : "bg-primary-soft text-primary"
                      }`}
                    >
                      {ann.category}
                    </span>
                    <span className="text-[11px] font-bold text-slate-400">{ann.date}</span>
                  </div>

                  <h3 className="text-base font-extrabold text-foreground mt-3 group-hover:text-primary transition-colors">
                    {ann.title}
                  </h3>
                  <p className="text-xs text-slate-500 font-bold mt-1">Tutor: {ann.tutorName} ({ann.subject})</p>
                  <p className="text-xs text-slate-600 mt-3 leading-relaxed">{ann.content}</p>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100 flex items-center">
                  <button
                    type="button"
                    onClick={() => setSelectedAnnouncement(ann)}
                    className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>Read Full Notice</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 0: LINK A CHILD STUDENT PROFILE                     */}
      {/* ========================================================= */}
      <Modal
        isOpen={isLinkChildModalOpen}
        onClose={() => setIsLinkChildModalOpen(false)}
        title="Link Your Child's Student Account"
        description="Enter your child's Student ID (e.g. STU-2026-042). For security and student privacy, an approval request will be sent to the student's portal before access is granted."
      >
        <form onSubmit={handleLinkChildSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Child&apos;s Student ID *
            </label>
            <input
              type="text"
              value={linkStudentInput}
              onChange={(e) => setLinkStudentInput(e.target.value)}
              placeholder="e.g. STU-2026-042"
              required
              className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs font-mono font-bold text-slate-800 focus:outline-none focus:border-primary"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsLinkChildModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isLinkingStudent}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-black cursor-pointer disabled:opacity-50"
            >
              {isLinkingStudent ? "Sending Request..." : "Send Link Request"}
            </button>
          </div>
        </form>
      </Modal>

      {/* ========================================================= */}
      {/* MODAL 0B: CONFIRM REMOVE / UNLINK CHILD                   */}
      {/* ========================================================= */}
      {childToUnlink && (
        <Modal
          isOpen={true}
          onClose={() => {
            if (!isUnlinkingChild) setChildToUnlink(null);
          }}
          title={(childToUnlink.isPendingApproval || childToUnlink.isRejected) ? "Remove Link Request" : "Remove Linked Child"}
          description={
            (childToUnlink.isPendingApproval || childToUnlink.isRejected)
              ? `Remove the ${childToUnlink.isRejected ? "declined" : "pending"} link request for ${childToUnlink.name}?`
              : `Disconnect ${childToUnlink.name} (${childToUnlink.admissionNo || childToUnlink.grade}) from your Parent Portal?`
          }
        >
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 leading-relaxed">
              {(childToUnlink.isPendingApproval || childToUnlink.isRejected)
                ? "This removes only your link request. A student must approve any future relationship before their private data is available."
                : "This will unlink the child from your Parent Portal. Their student account, classes, and marks will NOT be deleted — you can link them again anytime with their approval."}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isUnlinkingChild}
                onClick={() => setChildToUnlink(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isUnlinkingChild}
                onClick={handleConfirmUnlinkChild}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>
                  {isUnlinkingChild
                    ? "Removing..."
                    : (childToUnlink.isPendingApproval || childToUnlink.isRejected)
                    ? "Remove Request"
                    : "Remove Child"}
                </span>
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ========================================================= */}
      {/* MODAL 1: UPLOAD BANK DEPOSIT SLIP                         */}
      {/* ========================================================= */}
      <Modal
        isOpen={isDepositModalOpen}
        onClose={() => setIsDepositModalOpen(false)}
        title="Submit Payment Reference"
        description={`Record payment evidence for ${activeChild.name}; it remains pending until reviewed.`}
      >
        <form onSubmit={handleDepositSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Available Package</label>
            <CustomSelect
              value={depositPackageId}
              onChange={(e) => {
                setDepositPackageId(e.target.value);
                const match = depositPackages.find((en) => en.packageId === e.target.value);
                if (match) setDepositAmount(match.monthlyFeeLkr);
              }}
              className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
              required
            >
              <option value="" disabled>Select a package</option>
              {depositPackages.map((en) => (
                <option key={en.packageId} value={en.packageId}>
                  {en.packageName} — {en.teacherName} (LKR {en.monthlyFeeLkr.toLocaleString()})
                </option>
              ))}
            </CustomSelect>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Authoritative Package Amount (LKR)</label>
            <input
              type="number"
              value={depositAmount || ""}
              readOnly
              required
              className="w-full h-10 px-3 rounded-xl bg-slate-100 border border-border text-xs font-black text-foreground"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Deposited Bank</label>
              <CustomSelect
                value={depositBank}
                onChange={(e) => setDepositBank(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs text-slate-800 focus:outline-none focus:border-primary"
              >
                {SRI_LANKAN_BANKS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </CustomSelect>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Branch Name</label>
              <input
                type="text"
                value={depositBranch}
                onChange={(e) => setDepositBranch(e.target.value)}
                required
                placeholder="e.g. Kollupitiya, Jaffna City"
                className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs text-slate-800 focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Bank Slip / Ref Number</label>
              <input
                type="text"
                value={depositRefNumber}
                onChange={(e) => setDepositRefNumber(e.target.value)}
                required
                placeholder="e.g. BOC-441920 or COMM-9842"
                className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs font-mono font-bold text-slate-800 focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Date of Deposit</label>
              <input
                type="date"
                value={depositDate}
                onChange={(e) => setDepositDate(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs text-slate-800 focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <label className="block p-4 rounded-xl bg-background border-2 border-dashed border-primary-soft-border text-center space-y-1 cursor-pointer">
            <UploadCloud className="h-6 w-6 text-primary mx-auto" />
            <span className="font-bold text-slate-800 text-xs block">{depositEvidenceFile?.name || "Attach private payment evidence (optional)"}</span>
            <span className="text-[10px] text-slate-500 block">PDF, JPEG, PNG or WebP; evidence remains pending until reviewed.</span>
            <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => setDepositEvidenceFile(event.target.files?.[0] || null)} />
          </label>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsDepositModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmittingDeposit || activeChild.isPendingApproval || depositPackages.length === 0}
              className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-xs font-black shadow-xs cursor-pointer flex items-center gap-1.5"
            >
              <Check className="h-4 w-4" />
              <span>{isSubmittingDeposit ? "Submitting…" : "Submit for Review"}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* ========================================================= */}
      {/* MODAL 2: NOTIFY TUTOR OF ABSENCE                          */}
      {/* ========================================================= */}
      <Modal
        isOpen={isLeaveModalOpen}
        onClose={() => setIsLeaveModalOpen(false)}
        title="Notify Tutor of Live Class Absence"
        description={`Inform the educator regarding session absence for ${activeChild.name}`}
      >
        <form onSubmit={handleLeaveSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Select Educator</label>
            <CustomSelect
              value={leaveTutor}
              onChange={(e) => setLeaveTutor(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
            >
              {activeChild.enrolments.map((en) => (
                <option key={en.id} value={en.teacherName}>
                  {en.teacherName} ({en.subject})
                </option>
              ))}
            </CustomSelect>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Session Date</label>
              <input
                type="date"
                value={leaveDate}
                onChange={(e) => setLeaveDate(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs text-slate-800 focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Reason</label>
              <CustomSelect
                value={leaveReason}
                onChange={(e) => setLeaveReason(e.target.value as ParentLeaveRequest["reason"])}
                className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs text-slate-800 focus:outline-none focus:border-primary"
              >
                <option value="School Exam Clashing">School Exam Clashing</option>
                <option value="Medical Illness">Medical Illness / Doctor&apos;s Rest</option>
                <option value="Family Emergency">Family Emergency</option>
                <option value="Religious Observation">Religious Observance</option>
                <option value="Other">Other Personal Reasons</option>
              </CustomSelect>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Brief Explanation for Educator</label>
            <textarea
              rows={3}
              value={leaveNote}
              onChange={(e) => setLeaveNote(e.target.value)}
              placeholder="e.g. Has school term exam tomorrow morning, requesting 7-day video recording extension..."
              className="w-full p-3 rounded-xl bg-background border border-border text-xs text-slate-800 focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsLeaveModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-black shadow-xs cursor-pointer"
            >
              Submit Notice to Educator
            </button>
          </div>
        </form>
      </Modal>

      {/* ========================================================= */}
      {/* MODAL 3: OFFICIAL TUITION VOUCHER / RECEIPT               */}
      {/* ========================================================= */}
      {selectedInvoice && (
        <Modal
          isOpen={isReceiptModalOpen}
          onClose={() => setIsReceiptModalOpen(false)}
          title="Official Tuition Payment Receipt &amp; Clearance Voucher"
          description="LimaT Solo Educator Masterclass Network"
          maxWidth="max-w-2xl"
        >
          <div className="space-y-6 text-xs">
            <div className="p-6 rounded-2xl bg-white border-2 border-primary/20 relative overflow-hidden shadow-xs">
              <div className="text-center pb-4 border-b border-slate-200">
                <h3 className="text-xl font-black text-foreground uppercase">
                  {selectedInvoice.teacherName} Masterclass Studio
                </h3>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-widest mt-0.5">
                  Official Student Monthly Tuition Receipt
                </p>
                <div className="mt-2 inline-block px-3 py-0.5 rounded-full bg-primary-soft text-primary font-black text-xs">
                  Invoice Ref: {selectedInvoice.invoiceNumber}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 py-4 border-b border-slate-200">
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Student Name</span>
                  <p className="font-black text-slate-900 text-sm mt-0.5">{selectedInvoice.childName}</p>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Subject &amp; Package</span>
                  <p className="font-bold text-slate-900 text-sm mt-0.5">{selectedInvoice.subject}</p>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Tuition Month</span>
                  <p className="font-bold text-slate-900 text-sm mt-0.5">{selectedInvoice.month}</p>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Bank Ref / Auth</span>
                  <p className="font-bold text-primary text-sm mt-0.5">{selectedInvoice.slipRefNumber || "N/A"}</p>
                </div>
              </div>

              <div className="p-4 bg-background rounded-xl border border-slate-200 flex items-center justify-between my-4">
                <div>
                  <span className="text-slate-500 font-bold">Total Tuition Fee Cleared</span>
                  <p className="text-2xl font-black text-foreground">LKR {selectedInvoice.amountLkr.toLocaleString()}</p>
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-black uppercase">
                  {selectedInvoice.status === "cleared" ? "Paid & Verified" : "Under Review"}
                </span>
              </div>

              <p className="text-[11px] text-slate-500 text-center italic">
                Valid for unlimited access to online Google Meet / Zoom lectures, tute couriers, and model paper marking.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setIsReceiptModalOpen(false)}
                className="px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover cursor-pointer"
              >
                Close Receipt
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ========================================================= */}
      {/* MODAL 4: FULL ANNOUNCEMENT DETAILS                        */}
      {/* ========================================================= */}
      {selectedAnnouncement && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedAnnouncement(null)}
          title={selectedAnnouncement.title}
          description={`From ${selectedAnnouncement.tutorName} (${selectedAnnouncement.subject}) • ${selectedAnnouncement.date}`}
        >
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-xl bg-white border border-slate-200 text-slate-700 leading-relaxed space-y-3 font-medium">
              <p>{selectedAnnouncement.content}</p>
            </div>

            {selectedAnnouncement.attachmentName && (
              <div className="p-3.5 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" />
                  <div>
                    <p className="font-bold text-slate-900">{selectedAnnouncement.attachmentName}</p>
                    <p className="text-[10px] text-slate-500">{selectedAnnouncement.attachmentSize}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    addToast({
                      type: "success",
                      title: "Downloaded Attachment",
                      message: `${selectedAnnouncement.attachmentName} downloaded.`
                    });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-primary text-white font-bold text-xs flex items-center gap-1.5 hover:bg-primary-hover cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  <span>Download</span>
                </button>
              </div>
            )}

            <div className="flex justify-end pt-3">
              <button
                type="button"
                onClick={() => setSelectedAnnouncement(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold text-xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ========================================================= */}
      {/* MODAL 5: ASSIGNMENT EVALUATION & TUTOR FEEDBACK           */}
      {/* ========================================================= */}
      {selectedPaperModal && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedPaperModal(null)}
          title="Assignment Evaluation &amp; Tutor Feedback"
          description={`Graded by ${selectedPaperModal.tutorName} (${selectedPaperModal.subject})`}
          maxWidth="max-w-xl"
        >
          <div className="space-y-5 text-xs">
            <div className="p-5 rounded-2xl bg-white border-2 border-primary/20 relative overflow-hidden shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <span className="px-2 py-0.5 rounded-md bg-primary-soft text-primary font-black text-xs">
                    {selectedPaperModal.subject}
                  </span>
                  <h3 className="text-base font-black text-foreground mt-1">{selectedPaperModal.title}</h3>
                  <p className="text-[11px] text-slate-500 font-semibold mt-0.5">
                    Student: {activeChild.name} • Date: {selectedPaperModal.date}
                  </p>
                </div>

                <div className="text-right p-3 rounded-xl bg-background border border-slate-200 shrink-0">
                  <span className="text-2xl font-black text-foreground">{selectedPaperModal.score}</span>
                  <span className="text-xs text-slate-500 font-bold"> / {selectedPaperModal.maxScore}</span>
                  <span className="block text-[10px] font-black uppercase text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full mt-1 text-center">
                    Grade {selectedPaperModal.grade}
                  </span>
                </div>
              </div>

              {/* Tutor Personalized Feedback Quote Block */}
              <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 text-slate-800 space-y-2">
                <div className="flex items-center gap-2 text-amber-900 font-extrabold text-xs">
                  <Sparkles className="h-4 w-4 text-amber-600" />
                  <span>Tutor Feedback:</span>
                </div>
                <p className="text-xs italic leading-relaxed text-slate-700 font-medium pl-3 border-l-2 border-amber-400">
                  &ldquo;{selectedPaperModal.tutorFeedback || "Completed and graded by tutor."}&rdquo;
                </p>
                <div className="text-right pt-1">
                  <span className="text-[11px] font-bold text-slate-600">— {selectedPaperModal.tutorName}</span>
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelectedPaperModal(null)}
                className="px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
