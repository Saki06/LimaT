"use client";

import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useApp } from "@/context/AppContext";
import { TeacherSubscriber, TutorPackage } from "@/types/lms";
import { api } from "@/lib/api";
import { updateNavigation } from "@/lib/navigation";
import {
  Users,
  CreditCard,
  Receipt,
  CheckCircle2,
  Clock,
  Search,
  Video,
  ExternalLink,
  Copy,
  AlertCircle,
  FileCheck,
  Filter,
  X,
  Building,
  Package,
  Plus,
  Trash2,
  Edit3,
  Check,
  RefreshCw,
  ZoomIn,
  ZoomOut,
  Download,
  Maximize2,
  MessageSquare
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { TutorStudentChatModal } from "@/components/chat/TutorStudentChatModal";
import { UserAvatar } from "@/components/shared/UserAvatar";
import { CustomSelect } from "@/components/ui/custom-select";

type TeacherConnectTab = "packages" | "subscribers" | "slips";

// Comprehensive Sri Lankan curriculum subjects grouped by streams
const PREDEFINED_SUBJECT_GROUPS = [
  {
    group: "A/L Science & Mathematics",
    subjects: [
      "Combined Mathematics",
      "Higher Mathematics",
      "Physics",
      "Chemistry",
      "Biology",
      "Agricultural Science"
    ]
  },
  {
    group: "A/L Commerce",
    subjects: [
      "Accounting",
      "Business Studies",
      "Economics",
      "Business Statistics"
    ]
  },
  {
    group: "A/L Technology Stream",
    subjects: [
      "Engineering Technology (ET)",
      "Biosystems Technology (BST)",
      "Science for Technology (SFT)",
      "Information & Communication Technology (ICT)"
    ]
  },
  {
    group: "A/L Arts & Humanities",
    subjects: [
      "Tamil Language & Literature",
      "Sinhala Language & Literature",
      "English Literature",
      "Political Science",
      "Logic & Scientific Method",
      "History",
      "Geography",
      "Media & Communication Studies",
      "Civilization (Buddhist / Hindu / Islam / Christian)"
    ]
  },
  {
    group: "G.C.E. O/L (Grades 10 – 11)",
    subjects: [
      "O/L Mathematics",
      "O/L Science",
      "O/L English",
      "O/L Tamil Language",
      "O/L Sinhala Language",
      "O/L History",
      "O/L Commerce & Accounting",
      "O/L Information Technology (ICT)",
      "O/L Health & Physical Education",
      "O/L Geography",
      "O/L Civic Education",
      "O/L Art / Music / Drama"
    ]
  },
  {
    group: "Junior Secondary (Grades 6 – 9)",
    subjects: [
      "Grade 6–9 Mathematics",
      "Grade 6–9 Science",
      "Grade 6–9 English",
      "Grade 6–9 Tamil",
      "Grade 6–9 Sinhala",
      "Grade 6–9 History",
      "Grade 6–9 Geography",
      "Grade 6–9 ICT"
    ]
  },
  {
    group: "Primary & Scholarship (Grades 1 – 5)",
    subjects: [
      "Grade 5 Scholarship",
      "Primary Mathematics",
      "Primary English",
      "Primary Tamil / Sinhala",
      "Environmental Studies"
    ]
  },
  {
    group: "Languages & Special Skills",
    subjects: [
      "General & Spoken English",
      "French Language",
      "Japanese Language",
      "German Language",
      "Coding & Robotics",
      "Art & Graphic Design"
    ]
  }
];

const ALL_PREDEFINED_SUBJECTS = PREDEFINED_SUBJECT_GROUPS.flatMap((g) => g.subjects);

const PREDEFINED_GRADE_GROUPS = [
  {
    group: "General / Multi-Grade",
    grades: [
      "All Grades (Grades 1 – 13)",
      "Grades 10 – 13 (Secondary & A/L)",
      "Grades 6 – 9 (Junior Secondary)",
      "Grades 1 – 5 (Primary)"
    ]
  },
  {
    group: "G.C.E. A/L",
    grades: [
      "Grade 12 & 13 (A/L)",
      "Grade 13 (A/L)",
      "Grade 12 (A/L)",
      "A/L Revision (Repeaters)",
      "2025 A/L Batch",
      "2026 A/L Batch",
      "2027 A/L Batch"
    ]
  },
  {
    group: "G.C.E. O/L",
    grades: [
      "Grade 10 & 11 (O/L)",
      "Grade 11 (O/L)",
      "Grade 10 (O/L)",
      "O/L Revision"
    ]
  },
  {
    group: "Junior Secondary & Primary",
    grades: [
      "Grade 9",
      "Grade 8",
      "Grade 7",
      "Grade 6",
      "Grade 5 Scholarship",
      "Grade 4",
      "Grade 3",
      "Grade 2",
      "Grade 1"
    ]
  }
];

const ALL_PREDEFINED_GRADES = PREDEFINED_GRADE_GROUPS.flatMap((g) => g.grades);

interface BackendPackageItem {
  id: string;
  teacherId?: string;
  title: string;
  subject?: string | null;
  gradeLevel?: string | null;
  grade?: string;
  priceLkr?: number | string | null;
  price?: number | string | null;
  billingCycle?: string;
  description?: string | null;
  features?: string[];
  liveClassesPerWeek?: number;
  liveClasses?: unknown[];
  isPublished?: boolean;
  _count?: { subscriptions?: number };
  subscriptions?: unknown[];
  createdAt?: string;
  courses?: Array<{ course?: { title?: string; gradeName?: string } | null }>;
}

export function TeacherConnectView() {
  const { currentUser, authUser, fetchCourses, isFeatureEnabled, addToast } = useApp();
  const searchParams = useSearchParams();

  // Active tab inside Teacher Connect Hub - Default to Packages or restore from URL/localStorage
  const [activeTab, setActiveTab] = useState<TeacherConnectTab>("packages");
  const initialTabRef = useRef<TeacherConnectTab | null>(null);

  // Fall back to first available enabled tab if active tab is disabled by admin
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      if (activeTab === "packages" && !isFeatureEnabled("sub_tuition_plans")) {
        setActiveTab(isFeatureEnabled("sub_connect_subscriptions") ? "subscribers" : isFeatureEnabled("sub_tuition_slips") ? "slips" : "packages");
      } else if (activeTab === "subscribers" && !isFeatureEnabled("sub_connect_subscriptions")) {
        setActiveTab(isFeatureEnabled("sub_tuition_plans") ? "packages" : isFeatureEnabled("sub_tuition_slips") ? "slips" : "subscribers");
      } else if (activeTab === "slips" && !isFeatureEnabled("sub_tuition_slips")) {
        setActiveTab(isFeatureEnabled("sub_tuition_plans") ? "packages" : isFeatureEnabled("sub_connect_subscriptions") ? "subscribers" : "slips");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, isFeatureEnabled]);

  useEffect(() => {
    let cancelled = false;

    Promise.resolve().then(() => {
      if (cancelled) return;
      if (!initialTabRef.current) {
        const savedTab = localStorage.getItem("lms_teacher_connect_tab");
        initialTabRef.current = savedTab === "subscribers" || savedTab === "slips" ? savedTab : "packages";
      }
      const urlTab = searchParams.get("tab");
      setActiveTab(urlTab === "packages" || urlTab === "subscribers" || urlTab === "slips"
        ? urlTab : initialTabRef.current);
    });

    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  const handleTabChange = (tab: TeacherConnectTab) => {
    localStorage.setItem("lms_teacher_connect_tab", tab);
    updateNavigation((url) => url.searchParams.set("tab", tab));
  };

  const mapBackendPackageToFrontend = (pkg: BackendPackageItem): TutorPackage => {
    const resolvedFee = Number(pkg.priceLkr ?? pkg.price ?? 0) || 0;
    return {
      id: pkg.id,
      teacherId: pkg.teacherId || "",
      title: pkg.title,
      subject: pkg.subject || pkg.courses?.[0]?.course?.title || pkg.title || "Tuition Package",
      grade: pkg.gradeLevel || pkg.grade || pkg.courses?.[0]?.course?.gradeName || "All Grades",
      monthlyFeeLkr: resolvedFee,
      billingCycle: pkg.billingCycle === "ONE_TIME" ? "Full Syllabus Pass" : "Monthly",
      description: pkg.description || "",
      features: Array.isArray(pkg.features) && pkg.features.length > 0 ? pkg.features : [],
      liveClassesPerWeek: pkg.liveClassesPerWeek || (pkg.liveClasses?.length || 0),
      status: pkg.isPublished ? "active" : "draft",
      enrolledCount: pkg._count?.subscriptions || pkg.subscriptions?.length || 0,
      badge: resolvedFee > 0 ? undefined : "FREE",
      createdAt: pkg.createdAt ? new Date(pkg.createdAt).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
    };
  };

  // Packages CRUD state
  const [packages, setPackages] = useState<TutorPackage[]>([]);
  const [packageSearchQuery, setPackageSearchQuery] = useState("");
  const [packageStatusFilter, setPackageStatusFilter] = useState<"all" | "active" | "draft">("all");

  useEffect(() => {
    const loadPackages = async () => {
      try {
        // In Teacher Studio, fetch tutor's own packages
        const res = await api.packages.getMyPackages();
        if (res && res.success && Array.isArray(res.data)) {
          const loaded = res.data.map(mapBackendPackageToFrontend);
          setPackages(loaded);
        } else {
          // Fallback if not loaded
          const allRes = await api.packages.getAll();
          if (allRes && allRes.success && Array.isArray(allRes.data)) {
            setPackages(allRes.data.map(mapBackendPackageToFrontend));
          } else {
            setPackages([]);
          }
        }
      } catch (e) {
        console.warn("Could not load backend packages:", e);
        setPackages([]);
      }
    };
    loadPackages();
  }, []);

  // Package Modals
  const [isCreatePackageModalOpen, setIsCreatePackageModalOpen] = useState(false);
  const [isEditPackageModalOpen, setIsEditPackageModalOpen] = useState(false);
  const [editingPackage, setEditingPackage] = useState<TutorPackage | null>(null);
  const [deletingPackage, setDeletingPackage] = useState<TutorPackage | null>(null);

  // Form State
  const initialPackageForm = {
    title: "",
    subject: "",
    grade: "All Grades (Grades 1 – 13)",
    monthlyFeeLkr: 0,
    billingCycle: "Monthly" as "Monthly" | "Term (3 Months)" | "Full Syllabus Pass",
    description: "",
    features: [
      "Live Interactive Classes",
      "Recorded Video Lessons Archive",
      "Printable Study Notes & Tutes (PDF)"
    ],
    liveClassesPerWeek: 0,
    status: "active" as "active" | "draft",
    badge: ""
  };
  const [packageFormData, setPackageFormData] = useState(initialPackageForm);
  const [newPerkInput, setNewPerkInput] = useState("");

  // Subscribers state
  const [subscribers, setSubscribers] = useState<TeacherSubscriber[]>([]);
  const [isSubscribersLoading, setIsSubscribersLoading] = useState(false);

  const loadSubscribers = useCallback(async () => {
    try {
      setIsSubscribersLoading(true);
      const res = await api.packages.getTeacherSubscribers();
      if (res && res.success && Array.isArray(res.data)) {
        const normalized = (res.data as Array<Record<string, unknown>>).map((row) => {
          const studentObj = row.student as { user?: { firstName?: string; lastName?: string; email?: string; id?: string; avatarUrl?: string | null }; id?: string; school?: string; grade?: string; section?: string } | undefined;
          const pkgObj = row.package as { title?: string; id?: string; priceLkr?: number | string } | undefined;
          const rawStatus = String(row.status || 'active').toUpperCase();
          const mappedStatus =
            rawStatus === 'ACTIVE'
              ? 'active'
              : rawStatus === 'PENDING' || rawStatus === 'PENDING_VERIFICATION' || rawStatus === 'PENDING_APPROVAL' || rawStatus === 'PENDING_PAYMENT' || rawStatus === 'PENDING_SLIP'
                ? 'pending_slip'
                : rawStatus === 'REJECTED' || rawStatus === 'CANCELLED' || rawStatus === 'EXPIRED'
                  ? 'expired'
                  : 'expired';
          const fallbackName = studentObj?.user
            ? (() => {
                const f = (studentObj.user.firstName || '').trim();
                const l = (studentObj.user.lastName || '').trim();
                return f && l && f.toLowerCase() === l.toLowerCase() ? f : `${f} ${l}`.trim();
              })()
            : '';
          const studentName = String(row.studentName || fallbackName || 'Student');
          const resolvedAvatarUrl =
            (typeof row.studentAvatarUrl === 'string' && row.studentAvatarUrl.trim() ? row.studentAvatarUrl.trim() : undefined) ||
            (typeof studentObj?.user?.avatarUrl === 'string' && studentObj.user.avatarUrl.trim() ? studentObj.user.avatarUrl.trim() : undefined);
          const initials = studentName
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((part) => part[0]?.toUpperCase() || '')
            .join('') || 'ST';
          const resolvedAmount = Number(row.amount ?? row.paidAmountLkr ?? row.amountLkr ?? row.monthlyFeeLkr ?? pkgObj?.priceLkr ?? 0);
          const safeAmount = Number.isFinite(resolvedAmount) ? resolvedAmount : 0;
          const resolvedPlanName = String(row.planName || row.packageTitle || pkgObj?.title || 'Tuition Package');
          const resolvedSlipFileAssetId = row.slipFileAssetId ? String(row.slipFileAssetId) : undefined;
          const resolvedSlipRef = row.slipReference ? String(row.slipReference) : (row.bankRefNo ? String(row.bankRefNo) : undefined);
          const resolvedValidUntil = String(row.validUntil || row.endDate || row.nextBillingDate || row.expiresAt || '').split('T')[0] || '—';
          return {
            ...(row as unknown as TeacherSubscriber),
            id: String(row.id || ''),
            studentId: String(row.studentId || studentObj?.id || ''),
            studentUserId: String(row.studentUserId || studentObj?.user?.id || ''),
            studentName,
            studentAvatarUrl: resolvedAvatarUrl,
            studentInitials: String(row.studentInitials || initials),
            avatarColor: String(row.avatarColor || 'bg-[#0d5c4d]'),
            studentEmail: String(row.studentEmail || studentObj?.user?.email || ''),
            school: String(row.school || studentObj?.school || ''),
            grade: String(row.grade || row.studentGrade || studentObj?.grade || 'Active Batch'),
            studentGrade: String(row.studentGrade || row.grade || studentObj?.grade || 'Active Batch'),
            stream: String(row.stream || studentObj?.section || ''),
            studentPhone: String(row.studentPhone || ''),
            packageId: String(row.packageId || pkgObj?.id || ''),
            packageTitle: resolvedPlanName,
            planName: resolvedPlanName,
            currency: String(row.currency || 'LKR'),
            amount: safeAmount,
            monthlyFeeLkr: safeAmount,
            amountLkr: safeAmount,
            status: mappedStatus as TeacherSubscriber['status'],
            enrolledDate: String(row.enrolledDate || row.startDate || row.createdAt || new Date().toISOString()).split('T')[0],
            lastPaymentDate: String(row.lastPaymentDate || row.updatedAt || row.createdAt || new Date().toISOString()).split('T')[0],
            nextBillingDate: resolvedValidUntil,
            validUntil: resolvedValidUntil,
            paymentMethod: (String(row.paymentMethod || '').toUpperCase() === 'CARD' ? 'Card' : 'Bank Slip') as TeacherSubscriber['paymentMethod'],
            bankRefNo: resolvedSlipRef,
            slipReference: resolvedSlipRef,
            slipFileAssetId: resolvedSlipFileAssetId,
            hasSlip: Boolean(row.hasSlip || row.slipUrl || resolvedSlipFileAssetId),
          };
        });
        setSubscribers(normalized);
      } else {
        setSubscribers([]);
      }
    } catch (e) {
      console.warn("Could not load backend teacher subscribers:", e);
      setSubscribers([]);
    } finally {
      setIsSubscribersLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void loadSubscribers();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadSubscribers]);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "pending_slip" | "expired">("all");

  // Selected slip for approval modal
  const [selectedSlipSub, setSelectedSlipSub] = useState<TeacherSubscriber | null>(null);
  const [slipCache, setSlipCache] = useState<Record<string, { url: string | null; error?: string | null; errorMessage?: string | null; fileName?: string | null }>>({});
  const [isLoadingSelectedSlip, setIsLoadingSelectedSlip] = useState(false);
  const [slipLoadError, setSlipLoadError] = useState<{ code: string; message: string } | null>(null);
  const [slipImageFailed, setSlipImageFailed] = useState(false);
  const [slipRefreshNonce, setSlipRefreshNonce] = useState(0);
  const [activeChatSub, setActiveChatSub] = useState<TeacherSubscriber | null>(null);
  const [isSlipLightboxOpen, setIsSlipLightboxOpen] = useState(false);
  const [slipZoom, setSlipZoom] = useState(100);

  const handleRefreshSlipUrl = useCallback(() => {
    const subId = selectedSlipSub?.id;
    if (!subId) return;
    setSlipImageFailed(false);
    setSlipLoadError(null);
    setSlipCache((prev) => {
      const next = { ...prev };
      delete next[subId];
      return next;
    });
    setSelectedSlipSub((prev) => (prev && prev.id === subId ? { ...prev, slipUrl: undefined } : prev));
    setSlipRefreshNonce((n) => n + 1);
  }, [selectedSlipSub?.id]);

  // Fetch payment slip on demand when the teacher opens a subscriber's slip modal
  useEffect(() => {
    let cancelled = false;
    const subId = selectedSlipSub?.id;

    Promise.resolve().then(() => {
      if (cancelled) return;
      if (!subId) {
        setIsLoadingSelectedSlip(false);
        setSlipLoadError(null);
        setSlipImageFailed(false);
        return;
      }
      if (selectedSlipSub.slipUrl) {
        setIsLoadingSelectedSlip(false);
        setSlipLoadError(null);
        return;
      }
      if (Object.prototype.hasOwnProperty.call(slipCache, subId)) {
        const cached = slipCache[subId];
        if (cached?.url) {
          setSelectedSlipSub((prev) =>
            prev && prev.id === subId
              ? { ...prev, slipUrl: cached.url || undefined, slipFileName: cached.fileName || prev.slipFileName }
              : prev
          );
          setSlipLoadError(null);
        } else if (cached?.error) {
          setSlipLoadError({
            code: cached.error,
            message: cached.errorMessage || "Bank deposit slip could not be loaded.",
          });
        }
        setIsLoadingSelectedSlip(false);
        return;
      }

      setIsLoadingSelectedSlip(true);
      setSlipLoadError(null);
      setSlipImageFailed(false);
      api.packages
        .getSubscriptionSlip(subId)
        .then((res) => {
          if (cancelled) return;
          const fetchedUrl = res?.success ? (res.data?.slipUrl || null) : null;
          const errCode = res?.success
            ? (res.data?.slipError || (!fetchedUrl ? "missing_file" : null))
            : "unavailable";
          const errMsg = res?.success
            ? (res.data?.slipErrorMessage || (!fetchedUrl ? "No bank deposit slip file has been uploaded for this subscription." : null))
            : (res?.message || "Failed to load bank deposit slip.");
          setSlipCache((prev) => ({
            ...prev,
            [subId]: {
              url: fetchedUrl,
              error: errCode,
              errorMessage: errMsg,
              fileName: res?.data?.slipFileName || null,
            },
          }));
          if (fetchedUrl) {
            setSelectedSlipSub((prev) =>
              prev && prev.id === subId
                ? { ...prev, slipUrl: fetchedUrl, slipFileName: res.data?.slipFileName || prev.slipFileName }
                : prev
            );
            setSlipLoadError(null);
          } else if (errCode) {
            setSlipLoadError({
              code: errCode,
              message: errMsg || "Bank deposit slip could not be loaded.",
            });
          }
        })
        .catch((err) => {
          if (!cancelled) {
            console.warn("Could not load payment slip on demand:", err);
            setSlipLoadError({
              code: "unavailable",
              message: "Unable to load bank deposit slip. Please retry.",
            });
          }
        })
        .finally(() => {
          if (!cancelled) {
            setIsLoadingSelectedSlip(false);
          }
        });
    });

    return () => {
      cancelled = true;
    };
  }, [selectedSlipSub?.id, selectedSlipSub?.slipUrl, slipCache, slipRefreshNonce]);

  const handleOpenSlipExternal = (url?: string) => {
    if (!url) return;
    if (url.startsWith('/api/') || url.startsWith('data:')) {
      void api.privateFiles.open(url);
      return;
    }
    if (/^https?:\/\//i.test(url)) {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const handleDownloadSlip = (url?: string, filename?: string) => {
    if (!url) return;
    if (url.startsWith('/api/') || url.startsWith('data:')) {
      void api.privateFiles.open(url, filename);
      return;
    }
    if (!/^https?:\/\//i.test(url)) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || `Bank_Slip_${Date.now()}.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // Toast notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  // Filtered packages
  const filteredPackages = useMemo(() => {
    return packages.filter((pkg) => {
      const matchQuery =
        !packageSearchQuery.trim() ||
        pkg.title.toLowerCase().includes(packageSearchQuery.toLowerCase()) ||
        pkg.subject.toLowerCase().includes(packageSearchQuery.toLowerCase()) ||
        pkg.grade.toLowerCase().includes(packageSearchQuery.toLowerCase());
      const matchStatus = packageStatusFilter === "all" || pkg.status === packageStatusFilter;
      return matchQuery && matchStatus;
    });
  }, [packages, packageSearchQuery, packageStatusFilter]);

  // Total metrics
  const totalPackageRevenue = useMemo(() => {
    return packages.reduce((acc, p) => acc + (p.status === "active" ? p.enrolledCount * p.monthlyFeeLkr : 0), 0);
  }, [packages]);

  const totalEnrolledStudents = useMemo(() => {
    return packages.reduce((acc, p) => acc + (p.status === "active" ? p.enrolledCount : 0), 0);
  }, [packages]);

  const activeSubscribersCount = useMemo(() => {
    return subscribers.filter((s) => s.status === "active").length;
  }, [subscribers]);

  // Package CRUD Handlers
  const handleOpenCreatePackage = () => {
    setPackageFormData({
      ...initialPackageForm,
      title: "",
      description: ""
    });
    setNewPerkInput("");
    setIsCreatePackageModalOpen(true);
  };

  const handleSaveCreatePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!packageFormData.title.trim()) {
      showToast("Please enter a package title!");
      return;
    }

    try {
      const res = await api.packages.create({
        title: packageFormData.title.trim(),
        description: packageFormData.description.trim() || null,
        subject: packageFormData.subject?.trim() || null,
        gradeLevel: packageFormData.grade?.trim() || null,
        priceLkr: Number(packageFormData.monthlyFeeLkr) || 0,
        billingCycle: packageFormData.billingCycle === "Full Syllabus Pass" ? "ONE_TIME" : "MONTHLY",
        durationDays: packageFormData.billingCycle === "Term (3 Months)" ? 90 : packageFormData.billingCycle === "Full Syllabus Pass" ? 365 : 30,
        liveClassesPerWeek: Math.max(0, Math.round(Number(packageFormData.liveClassesPerWeek) || 0)),
        isPublished: packageFormData.status === "active",
      });

      if (res.success && res.data) {
        const newPkg = mapBackendPackageToFrontend(res.data);
        setPackages((prev) => [newPkg, ...prev]);
        setIsCreatePackageModalOpen(false);
        showToast(`Package "${newPkg.title}" saved! Subject automatically available in Syllabus Builder.`);
        if (fetchCourses) fetchCourses();
        return;
      }
      const errMsg = res?.message || "Could not create package.";
      if (addToast) {
        addToast({ type: "warning", title: "Cannot Create Package", message: errMsg });
      } else {
        showToast(errMsg);
      }
      return;
    } catch (err: unknown) {
      const errMsg = (err instanceof Error ? err.message : "") || "Could not create package.";
      if (addToast) {
        addToast({ type: "warning", title: "Cannot Create Package", message: errMsg });
      } else {
        showToast(errMsg);
      }
      return;
    }
  };

  const handleOpenEditPackage = (pkg: TutorPackage) => {
    setEditingPackage(pkg);
    setPackageFormData({
      title: pkg.title,
      subject: pkg.subject,
      grade: pkg.grade,
      monthlyFeeLkr: pkg.monthlyFeeLkr,
      billingCycle: pkg.billingCycle,
      description: pkg.description,
      features: [...pkg.features],
      liveClassesPerWeek: pkg.liveClassesPerWeek,
      status: pkg.status === "archived" ? "draft" : pkg.status,
      badge: pkg.badge || ""
    });
    setNewPerkInput("");
    setIsEditPackageModalOpen(true);
  };

  const handleSaveEditPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPackage) return;
    if (!packageFormData.title.trim()) {
      showToast("Please enter a package title!");
      return;
    }

    try {
      if (!editingPackage.id.startsWith("pkg_")) {
        const res = await api.packages.update(editingPackage.id, {
          title: packageFormData.title.trim(),
          description: packageFormData.description.trim() || null,
          subject: packageFormData.subject?.trim() || null,
          gradeLevel: packageFormData.grade?.trim() || null,
          priceLkr: Number(packageFormData.monthlyFeeLkr) || 0,
          billingCycle: packageFormData.billingCycle === "Full Syllabus Pass" ? "ONE_TIME" : "MONTHLY",
          durationDays: packageFormData.billingCycle === "Term (3 Months)" ? 90 : packageFormData.billingCycle === "Full Syllabus Pass" ? 365 : 30,
          liveClassesPerWeek: Math.max(0, Math.round(Number(packageFormData.liveClassesPerWeek) || 0)),
          isPublished: packageFormData.status === "active",
        });
        if (res && res.success === false) {
          const errMsg = res.message || "Failed to update package.";
          if (addToast) {
            addToast({ type: "warning", title: "Cannot Update Package", message: errMsg });
          } else {
            showToast(errMsg);
          }
          return;
        }
      }
    } catch (err: unknown) {
      const errMsg = (err instanceof Error ? err.message : "") || "Failed to update package.";
      if (addToast) {
        addToast({ type: "warning", title: "Cannot Update Package", message: errMsg });
      } else {
        showToast(errMsg);
      }
      return;
    }

    setPackages((prev) =>
      prev.map((p) =>
        p.id === editingPackage.id
          ? {
            ...p,
            title: packageFormData.title.trim(),
            subject: packageFormData.subject,
            grade: packageFormData.grade,
            monthlyFeeLkr: Number(packageFormData.monthlyFeeLkr) || p.monthlyFeeLkr,
            billingCycle: packageFormData.billingCycle,
            description: packageFormData.description.trim(),
            features: packageFormData.features,
            liveClassesPerWeek: Math.max(0, Math.round(Number(packageFormData.liveClassesPerWeek) || 0)),
            status: packageFormData.status,
            badge: packageFormData.badge.trim() || undefined
          }
          : p
      )
    );
    setIsEditPackageModalOpen(false);
    setEditingPackage(null);
    showToast(`Package "${packageFormData.title}" updated successfully!`);
  };

  const handleOpenDeletePackage = (pkg: TutorPackage) => {
    setDeletingPackage(pkg);
  };

  const handleConfirmDeletePackage = async () => {
    if (!deletingPackage) return;
    try {
      if (!deletingPackage.id.startsWith("pkg_")) {
        const res = await api.packages.delete(deletingPackage.id);
        if (res && res.success === false) {
          const errMsg = res.message || "Failed to delete package from server.";
          showToast(errMsg);
          if (addToast) {
            addToast({
              type: "error",
              title: "Cannot Delete Package",
              message: errMsg,
            });
          }
          setDeletingPackage(null);
          return;
        }
      }
      setPackages((prev) => prev.filter((p) => p.id !== deletingPackage.id));
      showToast(`Package "${deletingPackage.title}" deleted.`);
    } catch (err: unknown) {
      console.warn("Backend error deleting package:", err);
      const errMsg = (err instanceof Error ? err.message : "") || "Failed to delete package.";
      showToast(errMsg);
      if (addToast) {
        addToast({
          type: "error",
          title: "Delete Failed",
          message: errMsg,
        });
      }
    } finally {
      setDeletingPackage(null);
    }
  };

  const handleTogglePackageStatus = async (pkgId: string) => {
    const target = packages.find((p) => p.id === pkgId);
    if (!target) return;
    const nextStatus = target.status === "active" ? "draft" : "active";
    try {
      if (!pkgId.startsWith("pkg_")) {
        const res = await api.packages.update(pkgId, {
          isPublished: nextStatus === "active",
        });
        if (res && res.success === false) {
          const errMsg = res.message || "Could not update package status.";
          if (addToast) {
            addToast({ type: "warning", title: "Cannot Publish Package", message: errMsg });
          } else {
            showToast(errMsg);
          }
          return;
        }
      }
      setPackages((prev) =>
        prev.map((p) => (p.id === pkgId ? { ...p, status: nextStatus } : p))
      );
      showToast(`Package "${target.title}" status changed to ${nextStatus.toUpperCase()}`);
    } catch (err: unknown) {
      const errMsg = (err instanceof Error ? err.message : "") || "Could not update package status.";
      if (addToast) {
        addToast({ type: "warning", title: "Cannot Publish Package", message: errMsg });
      } else {
        showToast(errMsg);
      }
    }
  };

  const handleDuplicatePackage = async (pkg: TutorPackage) => {
    const duplicateTitle = `${pkg.title} (Copy)`;
    try {
      const res = await api.packages.create({
        title: duplicateTitle,
        description: pkg.description || undefined,
        subject: pkg.subject || undefined,
        gradeLevel: pkg.grade || undefined,
        priceLkr: Number(pkg.monthlyFeeLkr) || 0,
        billingCycle: pkg.billingCycle === "Full Syllabus Pass" ? "ONE_TIME" : "MONTHLY",
        durationDays: pkg.billingCycle === "Term (3 Months)" ? 90 : pkg.billingCycle === "Full Syllabus Pass" ? 365 : 30,
        liveClassesPerWeek: Math.max(0, Math.round(Number(pkg.liveClassesPerWeek) || 0)),
        isPublished: false,
      });
      if (!res?.success || !res.data?.id) {
        const errMsg = res?.message || "Could not persist duplicated package.";
        if (addToast) {
          addToast({ type: "error", title: "Duplicate Failed", message: errMsg });
        } else {
          showToast(errMsg);
        }
        return;
      }
      const clone: TutorPackage = {
        ...pkg,
        id: res.data.id,
        title: duplicateTitle,
        status: "draft",
        enrolledCount: 0,
        createdAt: new Date().toISOString().split("T")[0],
      };
      setPackages((prev) => [clone, ...prev]);
      showToast(`Created duplicate draft of "${pkg.title}"`);
    } catch (err: unknown) {
      const errMsg = (err instanceof Error ? err.message : "") || "Could not persist duplicated package.";
      if (addToast) {
        addToast({ type: "error", title: "Duplicate Failed", message: errMsg });
      } else {
        showToast(errMsg);
      }
    }
  };

  const handleAddPerk = () => {
    if (!newPerkInput.trim()) return;
    setPackageFormData((prev) => ({
      ...prev,
      features: [...prev.features, newPerkInput.trim()]
    }));
    setNewPerkInput("");
  };

  const handleRemovePerk = (indexToRemove: number) => {
    setPackageFormData((prev) => ({
      ...prev,
      features: prev.features.filter((_, idx) => idx !== indexToRemove)
    }));
  };

  // Approve bank slip
  const handleApproveSlip = async (subId: string) => {
    const sub = subscribers.find((s) => s.id === subId);
    setSubscribers((prev) =>
      prev.map((s) =>
        s.id === subId
          ? {
            ...s,
            status: "active",
            validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
          }
          : s
      )
    );
    setSelectedSlipSub(null);
    showToast(`Bank Deposit Slip Approved! ${sub?.studentName || "Student"} subscription is now ACTIVE.`);

    try {
      const res = await api.packages.verifySlip(subId, "APPROVE");
      if (res && res.message) {
        showToast(res.message);
      }
      await loadSubscribers();
    } catch (err) {
      console.warn("Backend slip approve skipped:", err);
    }
  };

  // Reject bank slip
  const handleRejectSlip = async (subId: string) => {
    const sub = subscribers.find((s) => s.id === subId);
    setSubscribers((prev) =>
      prev.map((s) => (s.id === subId ? { ...s, status: "expired" } : s))
    );
    setSelectedSlipSub(null);
    showToast(`Bank Deposit Slip Declined for ${sub?.studentName || "Student"}.`);

    try {
      const res = await api.packages.verifySlip(subId, "REJECT");
      if (res && res.message) {
        showToast(res.message);
      }
      await loadSubscribers();
    } catch (err) {
      console.warn("Backend slip reject skipped:", err);
    }
  };

  // Filtered subscribers
  const filteredSubscribers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subscribers.filter((s) => {
      const matchQuery =
        !q ||
        (s.studentName || "").toLowerCase().includes(q) ||
        (s.school || "").toLowerCase().includes(q) ||
        (s.grade || "").toLowerCase().includes(q) ||
        (s.planName || "").toLowerCase().includes(q) ||
        (s.slipReference || "").toLowerCase().includes(q);
      const matchStatus = statusFilter === "all" || s.status === statusFilter;
      return matchQuery && matchStatus;
    });
  }, [subscribers, searchQuery, statusFilter]);

  // Pending slips count
  const pendingSlips = subscribers.filter((s) => s.status === "pending_slip");

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-16">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-16 right-4 z-50 max-w-xs sm:max-w-sm px-3 py-2 rounded-xl bg-primary text-white shadow-lg flex items-center gap-2 border border-primary-soft-border/70 animate-in slide-in-from-top-4 duration-200">
          <CheckCircle2 className="h-4 w-4 text-primary-soft-border shrink-0" />
          <div className="min-w-0 flex-1 text-[11px] leading-snug">
            <p className="font-bold text-xs">Success</p>
            <p className="text-slate-100">{toastMessage}</p>
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToastMessage(null)}
            className="p-0.5 hover:bg-white/20 rounded-md text-white/80 cursor-pointer shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Top Banner: Teacher Faculty Connect Studio */}
      <Card className="border-primary-soft-border bg-gradient-to-br from-background via-white to-primary-soft shadow-2xs overflow-hidden">
        <CardContent className="p-4 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6">
            <div className="space-y-1.5 sm:space-y-2">
              <h1 className="text-xl sm:text-2xl font-black text-foreground leading-tight">
                Subscribers &amp; Tuition Hub
              </h1>
              <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
                Manage student tuition packages, track active enrolled students, and verify bank deposit payment slips.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <Card className="border-border bg-white shadow-2xs h-full">
          <CardContent className="p-3.5 sm:p-5 h-full flex flex-col justify-between gap-2">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11px] sm:text-xs text-slate-500 font-semibold leading-snug">Active Subscribers</p>
              <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg sm:rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                <Users className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </div>
            <div>
              <p className="text-lg sm:text-2xl font-black text-foreground leading-tight whitespace-nowrap">{activeSubscribersCount} Students</p>
              <p className="text-[10px] text-emerald-600 font-bold mt-0.5">{totalEnrolledStudents > 0 ? `${totalEnrolledStudents} in packages` : "Real-time records"}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-white shadow-2xs h-full">
          <CardContent className="p-3.5 sm:p-5 h-full flex flex-col justify-between gap-2">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11px] sm:text-xs text-slate-500 font-semibold leading-snug">Monthly Revenue</p>
              <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg sm:rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                <CreditCard className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </div>
            <div>
              <p className="text-lg sm:text-2xl font-black text-primary leading-tight whitespace-nowrap">LKR {totalPackageRevenue.toLocaleString()}</p>
              <p className="text-[10px] text-slate-400 font-semibold mt-0.5">From active packages</p>
            </div>
          </CardContent>
        </Card>

        <Card className={`border shadow-2xs h-full ${pendingSlips.length > 0 ? "border-amber-200 bg-amber-50/40" : "border-border bg-white"}`}>
          <CardContent className="p-3.5 sm:p-5 h-full flex flex-col justify-between gap-2">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11px] sm:text-xs text-slate-500 font-semibold leading-snug">Pending Bank Slips</p>
              <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg sm:rounded-xl bg-accent-soft text-accent-hover flex items-center justify-center shrink-0">
                <Receipt className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </div>
            <div>
              <p className="text-lg sm:text-2xl font-black text-accent-hover leading-tight whitespace-nowrap">
                {pendingSlips.length} Slips
              </p>
              <button
                onClick={() => handleTabChange("slips")}
                className="text-[10px] text-accent-hover hover:underline font-bold mt-0.5 cursor-pointer block text-left"
              >
                Review &amp; approve &rarr;
              </button>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-white shadow-2xs h-full">
          <CardContent className="p-3.5 sm:p-5 h-full flex flex-col justify-between gap-2">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11px] sm:text-xs text-slate-500 font-semibold leading-snug">Total Packages</p>
              <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg sm:rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                <Package className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </div>
            <div>
              <p className="text-lg sm:text-2xl font-black text-foreground leading-tight">{packages.length}</p>
              <p className="text-[10px] text-emerald-600 font-bold mt-0.5">{packages.filter((p) => p.status === 'active').length} active</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Teacher Connect Navigation Tabs */}
      <div className="flex items-center gap-1.5 sm:gap-2 p-1.5 rounded-2xl bg-white/80 backdrop-blur-md border border-primary-soft-border shadow-xs overflow-x-auto flex-nowrap sm:flex-wrap">
        {isFeatureEnabled("sub_tuition_plans") && (
          <button
            onClick={() => handleTabChange("packages")}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${activeTab === "packages"
              ? "bg-primary text-white shadow-xs font-black"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
              }`}
          >
            <Package className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
            <span>Fee Packages</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${activeTab === "packages" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
              }`}>
              {packages.length}
            </span>
          </button>
        )}

        {isFeatureEnabled("sub_connect_subscriptions") && (
          <button
            onClick={() => handleTabChange("subscribers")}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${activeTab === "subscribers"
              ? "bg-primary text-white shadow-xs font-black"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
              }`}
          >
            <Users className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
            <span>Subscribed Students</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${activeTab === "subscribers" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
              }`}>
              {filteredSubscribers.length}
            </span>
          </button>
        )}

        {isFeatureEnabled("sub_tuition_slips") && (
          <button
            onClick={() => handleTabChange("slips")}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${activeTab === "slips"
              ? "bg-primary text-white shadow-xs font-black"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
              }`}
          >
            <Receipt className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
            <span>Bank Slip Approvals</span>
            {pendingSlips.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-accent-soft text-accent-hover shrink-0">
                {pendingSlips.length} Pending
              </span>
            )}
          </button>
        )}
      </div>

      {/* =================================================================== */}
      {/* TAB 0: TUITION FEE PACKAGES CRUD                                     */}
      {/* =================================================================== */}
      {activeTab === "packages" && isFeatureEnabled("sub_tuition_plans") && (
        <div className="space-y-5 animate-in fade-in duration-200">
          {/* Header Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-white border border-border shadow-2xs">
            <div>
              <div>
                <h3 className="text-base font-extrabold text-foreground">Tuition &amp; Course Fee Packages</h3>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Configure student monthly subscription tiers, pricing, live class schedules, and included perks.
              </p>
            </div>

            <Button
              onClick={handleOpenCreatePackage}
              className="bg-primary hover:bg-primary-hover text-white font-bold text-xs px-4 py-2 rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Create New Package</span>
            </Button>
          </div>

          {/* Quick Metrics & Search Toolbar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-border shadow-2xs">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search packages by title, subject, or grade..."
                value={packageSearchQuery}
                onChange={(e) => setPackageSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-primary focus:bg-white transition-all"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <span className="text-xs text-slate-500 font-bold flex items-center gap-1 whitespace-nowrap shrink-0">
                <Filter className="h-3.5 w-3.5" /> Status:
              </span>
              <CustomSelect
                value={packageStatusFilter}
                onChange={(e) => setPackageStatusFilter(e.target.value as "all" | "active" | "draft")}
                containerClassName="w-auto shrink-0"
                className="w-auto px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:border-primary"
              >
                <option value="all">All Packages ({packages.length})</option>
                <option value="active">Active Only ({packages.filter((p) => p.status === "active").length})</option>
                <option value="draft">Drafts ({packages.filter((p) => p.status === "draft").length})</option>
              </CustomSelect>

              <div className="hidden lg:flex items-center gap-2 pl-3 border-l border-slate-200 text-xs font-bold text-slate-600 whitespace-nowrap shrink-0">
                <span>Revenue:</span>
                <span className="text-primary font-black">LKR {totalPackageRevenue.toLocaleString()} / mo</span>
              </div>
            </div>
          </div>

          {/* Packages Grid */}
          {filteredPackages.length === 0 ? (
            <Card className="p-12 text-center border-dashed border-2 border-slate-200 bg-white/60">
              <Package className="h-12 w-12 text-slate-300 mx-auto mb-3" />
              <h4 className="text-sm font-bold text-slate-800">No Packages Found</h4>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                No fee packages matching your filter criteria. Create a new package to start accepting student subscriptions.
              </p>
              <Button
                onClick={handleOpenCreatePackage}
                className="mt-4 bg-primary text-white text-xs font-bold"
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Create Package
              </Button>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredPackages.map((pkg) => (
                <Card
                  key={pkg.id}
                  className="border-border bg-white hover:border-primary/50 hover:shadow-md transition-all flex flex-col justify-between overflow-hidden group"
                >
                  <CardHeader className="p-5 pb-3 border-b border-slate-100/80 bg-gradient-to-b from-background to-white">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${pkg.status === "active"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-amber-50 text-amber-700 border-amber-200"
                            }`}
                        >
                          {pkg.status}
                        </span>
                      </div>

                      <span className="text-[10px] font-mono text-slate-400">
                        {pkg.createdAt}
                      </span>
                    </div>

                    <CardTitle className="text-base font-extrabold text-foreground group-hover:text-primary transition-colors leading-snug">
                      {pkg.title}
                    </CardTitle>
                    <p className="text-xs text-slate-500 font-semibold mt-0.5">
                      {pkg.subject} &bull; <span className="text-slate-600">{pkg.grade}</span>
                    </p>
                  </CardHeader>

                  <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    {/* Price Banner */}
                    <div className="p-3.5 rounded-2xl bg-primary-soft/70 border border-primary-soft-border flex items-baseline justify-between">
                      <div>
                        <span className="text-xs text-primary font-bold block">Tuition Fee</span>
                        <span className="text-2xl font-black text-primary tracking-tight">
                          LKR {pkg.monthlyFeeLkr.toLocaleString()}
                        </span>
                      </div>
                      <span className="text-xs font-bold text-emerald-800 bg-white/80 px-2 py-1 rounded-lg border border-primary-soft-border">
                        {pkg.billingCycle}
                      </span>
                    </div>

                    {/* Live Classes Frequency */}
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                      <Video className="h-4 w-4 text-primary shrink-0" />
                      <span>{pkg.liveClassesPerWeek} Live Interactive Lectures / Week</span>
                    </div>

                    {/* Description */}
                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {pkg.description}
                    </p>

                    {/* Features Checklist */}
                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                      <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                        Included Student Perks:
                      </p>
                      <ul className="space-y-1 text-xs text-slate-700">
                        {pkg.features.slice(0, 4).map((perk, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span className="line-clamp-1">{perk}</span>
                          </li>
                        ))}
                        {pkg.features.length > 4 && (
                          <li className="text-[11px] text-primary font-bold pl-5">
                            +{pkg.features.length - 4} more benefits
                          </li>
                        )}
                      </ul>
                    </div>

                    {/* Bottom Enrollment & Revenue Stats */}
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 font-bold text-slate-700">
                        <Users className="h-3.5 w-3.5 text-primary" />
                        <span>{pkg.enrolledCount} Subscribed</span>
                      </div>
                      <div className="font-mono font-bold text-primary">
                        LKR {(pkg.enrolledCount * pkg.monthlyFeeLkr).toLocaleString()} / mo
                      </div>
                    </div>

                    {/* Actions Toolbar */}
                    <div className="pt-2 flex items-center gap-1.5 border-t border-slate-100">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleOpenEditPackage(pkg)}
                        className="flex-1 border-slate-200 hover:border-primary hover:bg-primary-soft text-primary text-xs font-bold cursor-pointer"
                        title="Edit Package Details"
                      >
                        <Edit3 className="h-3.5 w-3.5 mr-1" /> Edit
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleDuplicatePackage(pkg)}
                        className="border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold cursor-pointer"
                        title="Duplicate as Draft"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleTogglePackageStatus(pkg.id)}
                        className={`text-xs font-bold cursor-pointer border ${pkg.status === "active"
                          ? "border-amber-200 text-amber-700 hover:bg-amber-50"
                          : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                          }`}
                        title={pkg.status === "active" ? "Switch to Draft" : "Publish to Students"}
                      >
                        {pkg.status === "active" ? "Pause" : "Publish"}
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleOpenDeletePackage(pkg)}
                        className="border-rose-200 text-rose-600 hover:bg-rose-50 hover:border-rose-300 text-xs font-bold cursor-pointer"
                        title="Delete Package"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}



      {/* =================================================================== */}
      {/* TAB 2: SUBSCRIBED STUDENTS LIST (The Core Teacher Connect Feature)  */}
      {/* =================================================================== */}
      {activeTab === "subscribers" && isFeatureEnabled("sub_connect_subscriptions") && (
        <div className="space-y-4">
          {/* Search & Filter Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-border shadow-2xs">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search students by name, school, or grade..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-primary focus:bg-white"
              />
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-xs text-slate-500 font-bold flex items-center gap-1">
                <Filter className="h-3.5 w-3.5" /> Filter:
              </span>
              <CustomSelect
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "pending_slip" | "expired")}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:border-primary"
              >
                <option value="all">All Subscribers</option>
                <option value="active">Active (Subscribed)</option>
                <option value="pending_slip">Pending Bank Slip Approval</option>
                <option value="expired">Expired / Renewal Due</option>
              </CustomSelect>
              <Button
                variant="outline"
                size="sm"
                onClick={() => loadSubscribers()}
                disabled={isSubscribersLoading}
                className="h-8 px-2.5 rounded-xl border-slate-200 text-xs font-bold text-slate-700 hover:text-primary hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer shadow-2xs"
                title="Refresh subscribers from cloud database"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSubscribersLoading ? "animate-spin" : ""}`} />
                {isSubscribersLoading ? "Refreshing..." : "Refresh"}
              </Button>
            </div>
          </div>

          {/* Subscribers Table Card */}
          <Card className="border-border bg-white shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700">
                <thead className="bg-background border-b border-border text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="p-4 pl-6">Student Name &amp; School</th>
                    <th className="p-4">Grade &amp; Stream</th>
                    <th className="p-4">Plan &amp; Monthly Fee</th>
                    <th className="p-4">Payment Method</th>
                    <th className="p-4">Valid Until</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 pr-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredSubscribers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-slate-400 font-semibold">
                        No subscribers matching filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredSubscribers.map((sub) => (
                      <tr key={sub.id} className="hover:bg-background transition-colors">
                        {/* Student Name */}
                        <td className="p-4 pl-6">
                          <div className="flex items-center gap-3">
                            <UserAvatar
                              src={sub.studentAvatarUrl}
                              name={sub.studentName}
                              initials={sub.studentInitials}
                              fallbackClassName={sub.avatarColor}
                              className="h-9 w-9 rounded-xl shadow-2xs"
                              textClassName="text-white font-bold text-xs"
                            />
                            <div>
                              <p className="font-bold text-slate-900">{sub.studentName}</p>
                              {sub.school ? (
                                <p className="text-[11px] text-slate-500 flex items-center gap-1">
                                  <Building className="h-3 w-3 text-slate-400" />
                                  {sub.school}
                                </p>
                              ) : null}
                            </div>
                          </div>
                        </td>

                        {/* Grade */}
                        <td className="p-4 font-semibold text-slate-700">
                          <div>
                            <p>{sub.grade}</p>
                            {sub.stream ? (
                              <p className="text-[10px] text-slate-400 font-normal">{sub.stream}</p>
                            ) : null}
                          </div>
                        </td>

                        {/* Plan */}
                        <td className="p-4">
                          <p className="font-bold text-foreground">{sub.currency || "LKR"} {Number(sub.amount ?? 0).toLocaleString()}</p>
                          <p className="text-[10px] text-slate-500 truncate max-w-[140px]">{sub.planName || "Tuition Package"}</p>
                        </td>

                        {/* Payment Method */}
                        <td className="p-4">
                          <span className="font-medium text-slate-600">{sub.paymentMethod}</span>
                          {sub.slipReference && (
                            <p className="text-[10px] font-mono text-slate-400">Ref: {sub.slipReference}</p>
                          )}
                        </td>

                        {/* Valid Until */}
                        <td className="p-4 font-mono text-[11px] text-slate-600">
                          {sub.validUntil}
                        </td>

                        {/* Status */}
                        <td className="p-4">
                          {sub.status === "active" && (
                            <Badge className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px] font-bold">
                              <CheckCircle2 className="h-3 w-3 mr-1" /> Active
                            </Badge>
                          )}
                          {sub.status === "pending_slip" && (
                            <Badge className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] font-bold">
                              <Clock className="h-3 w-3 mr-1" /> Slip Pending
                            </Badge>
                          )}
                          {sub.status === "expired" && (
                            <Badge className="bg-slate-100 text-slate-600 border-slate-200 text-[10px] font-bold">
                              Expired
                            </Badge>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="p-4 pr-6 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {sub.status === "active" && (
                              <Button
                                size="sm"
                                onClick={() => setActiveChatSub(sub)}
                                className="bg-emerald-50 hover:bg-emerald-100 text-primary border border-emerald-300 text-[11px] font-bold h-7 px-2.5 shadow-2xs cursor-pointer flex items-center gap-1"
                                title="Open 1-on-1 Chat with Enrolled Student"
                              >
                                <MessageSquare className="h-3.5 w-3.5 text-primary" />
                                <span>Chat</span>
                              </Button>
                            )}
                            {sub.status === "pending_slip" ? (
                              <Button
                                size="sm"
                                onClick={() => setSelectedSlipSub(sub.slipUrl || !slipCache[sub.id]?.url ? sub : { ...sub, slipUrl: slipCache[sub.id]?.url || undefined })}
                                className="bg-[#b47a16] hover:bg-[#8f6110] text-white text-[11px] font-bold h-7 px-2.5 shadow-2xs cursor-pointer"
                              >
                                Review Slip
                              </Button>
                            ) : (sub.hasSlip || sub.slipUrl) ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setSelectedSlipSub(sub.slipUrl || !slipCache[sub.id]?.url ? sub : { ...sub, slipUrl: slipCache[sub.id]?.url || undefined })}
                                className="border-slate-200 text-slate-700 hover:bg-slate-50 text-[11px] font-bold h-7 px-2.5 shadow-2xs cursor-pointer"
                              >
                                View Slip
                              </Button>
                            ) : sub.status !== "active" ? (
                              <span className="text-xs text-slate-400 font-medium">—</span>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: BANK SLIP APPROVALS                                          */}
      {/* =================================================================== */}
      {activeTab === "slips" && isFeatureEnabled("sub_tuition_slips") && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-amber-50/60 border border-amber-200 flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-xs font-bold text-amber-900">
                Direct Bank Deposit Verification Desk
              </h4>
              <p className="text-xs text-amber-800 mt-0.5">
                Students who deposited fees directly into Bank of Ceylon (BOC) or Commercial Bank upload their deposit slip image or PDF. Review the transaction reference number and approve to instantly activate live class access.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {pendingSlips.map((sub) => (
              <Card key={sub.id} className="border-primary-soft-border bg-white shadow-2xs">
                <CardHeader className="p-5 pb-3 border-b border-border">
                  <div className="flex items-center justify-between">
                    <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[10px] font-bold uppercase tracking-wider">
                      Pending Approval
                    </span>
                    <span className="text-xs font-mono font-bold text-primary">
                      {sub.currency || "LKR"} {Number(sub.amount ?? 0).toLocaleString()}
                    </span>
                  </div>
                  <CardTitle className="text-base font-black text-foreground mt-2 flex items-center gap-2">
                    <UserAvatar
                      src={sub.studentAvatarUrl}
                      name={sub.studentName}
                      initials={sub.studentInitials}
                      fallbackClassName={sub.avatarColor}
                      className="h-8 w-8 rounded-lg"
                      textClassName="text-white font-bold text-xs"
                    />
                    <div>
                      <p>{sub.studentName}</p>
                      {sub.school ? <p className="text-xs text-slate-500 font-normal">{sub.school}</p> : null}
                    </div>
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5 space-y-3.5">
                  <div className="space-y-2 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Bank / Channel:</span>
                      <span className="font-bold text-slate-800">{sub.paymentMethod}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Transaction Ref:</span>
                      <span className="font-mono font-bold text-primary">{sub.slipReference || "N/A"}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Uploaded Slip Document:</span>
                      <button
                        type="button"
                        onClick={() => setSelectedSlipSub(sub.slipUrl || !slipCache[sub.id]?.url ? sub : { ...sub, slipUrl: slipCache[sub.id]?.url || undefined })}
                        className="font-mono text-[#0d5c4d] hover:underline flex items-center gap-1 cursor-pointer font-semibold"
                      >
                        <FileCheck className="h-3 w-3 text-emerald-600" />
                        {sub.slipFileName || (sub.hasSlip ? "Preview Uploaded Slip" : "View Slip Details")}
                      </button>
                    </div>
                  </div>

                  {/* Authorized Slip Preview Trigger */}
                  <button
                    type="button"
                    onClick={() => setSelectedSlipSub(sub.slipUrl || !slipCache[sub.id]?.url ? sub : { ...sub, slipUrl: slipCache[sub.id]?.url || undefined })}
                    className="w-full p-3 rounded-xl border-2 border-dashed border-emerald-300 bg-primary-soft/40 hover:bg-primary-soft/80 transition-colors text-center space-y-1 cursor-pointer"
                  >
                    <p className="text-[10px] font-bold text-emerald-900 uppercase tracking-wider">
                      {sub.hasSlip ? "Authorized Bank Deposit Slip Ready" : "Bank Deposit Verification Record"}
                    </p>
                    <p className="text-xs text-slate-600 font-mono">
                      Ref: {sub.slipReference || "N/A"} &bull; {sub.currency || "LKR"} {Number(sub.amount ?? 0).toLocaleString()} &bull; Click to Preview Slip
                    </p>
                  </button>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleRejectSlip(sub.id)}
                      className="border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                    >
                      Decline
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleApproveSlip(sub.id)}
                      className="bg-primary hover:bg-primary-hover text-white text-xs font-bold cursor-pointer shadow-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Approve &amp; Activate
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}



      {/* Slip Modal Preview */}
      <Modal
        isOpen={!!selectedSlipSub}
        onClose={() => setSelectedSlipSub(null)}
        title={
          selectedSlipSub?.status === "active"
            ? "Verified Bank Deposit Slip"
            : selectedSlipSub?.status === "expired"
              ? "Expired Bank Deposit Slip"
              : "Review Bank Deposit Slip"
        }
        description={
          selectedSlipSub?.status === "active"
            ? "This student's subscription is already approved and currently active."
            : selectedSlipSub?.status === "expired"
              ? "This subscription has expired or was declined."
              : "Verify the bank transaction seal and activate the student's tuition subscription."
        }
      >
        {selectedSlipSub && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">Subscription Status:</span>
                {selectedSlipSub.status === "active" ? (
                  <Badge className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px] font-bold">
                    <CheckCircle2 className="h-3 w-3 mr-1" /> Approved &amp; Active
                  </Badge>
                ) : selectedSlipSub.status === "pending_slip" ? (
                  <Badge className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] font-bold">
                    <Clock className="h-3 w-3 mr-1" /> Pending Approval
                  </Badge>
                ) : (
                  <Badge className="bg-slate-100 text-slate-600 border-slate-200 text-[10px] font-bold">
                    Expired / Declined
                  </Badge>
                )}
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">Student Name:</span>
                <span className="font-bold text-slate-900">{selectedSlipSub.studentName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">{selectedSlipSub.school ? "School & Grade:" : "Grade:"}</span>
                <span className="font-bold text-slate-700">{selectedSlipSub.school ? `${selectedSlipSub.school} (${selectedSlipSub.grade})` : selectedSlipSub.grade}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">Enrolled Plan:</span>
                <span className="font-bold text-primary">{selectedSlipSub.planName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">Amount Paid:</span>
                <span className="font-mono font-bold text-slate-900">{selectedSlipSub.currency || "LKR"} {Number(selectedSlipSub.amount ?? 0).toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">Bank Reference #:</span>
                <span className="font-mono font-bold text-emerald-800">{selectedSlipSub.slipReference || "N/A"}</span>
              </div>
              {selectedSlipSub.validUntil && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-semibold">Valid Until:</span>
                  <span className="font-mono font-semibold text-slate-700">{selectedSlipSub.validUntil}</span>
                </div>
              )}
            </div>

            {/* Deposit Slip Preview */}
            <div className="p-4 rounded-2xl border-2 border-dashed border-primary-soft-border bg-primary-soft/50 text-center space-y-3">
              {isLoadingSelectedSlip ? (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-slate-500">
                  <div className="h-6 w-6 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                  <p className="text-xs font-semibold">Loading bank deposit slip...</p>
                </div>
              ) : selectedSlipSub.slipUrl && !slipImageFailed ? selectedSlipSub.slipUrl.startsWith('/api/') ? (
                <div className="space-y-3">
                  <Receipt className="h-10 w-10 text-primary mx-auto" />
                  <p className="text-xs font-bold text-slate-800">Private payment evidence</p>
                  <div className="flex justify-center gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => handleOpenSlipExternal(selectedSlipSub.slipUrl)}>View evidence</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => handleDownloadSlip(selectedSlipSub.slipUrl, selectedSlipSub.slipFileName)}>Download</Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div
                    onClick={() => {
                      setSlipZoom(100);
                      setIsSlipLightboxOpen(true);
                    }}
                    className="relative group max-w-md mx-auto rounded-2xl overflow-hidden border border-slate-200 bg-white shadow-xs cursor-pointer hover:border-primary/60 transition-all"
                    title="Click to view full image in high resolution"
                  >
                    <Image
                      src={selectedSlipSub.slipUrl}
                      alt="Bank Deposit Slip"
                      width={480}
                      height={220}
                      unoptimized
                      onError={() => {
                        setSlipImageFailed(true);
                        setSlipLoadError({
                          code: "expired_url",
                          message: "The secure bank slip link has expired or the image could not be loaded.",
                        });
                      }}
                      className="max-h-52 w-auto mx-auto rounded-xl object-contain transition-transform group-hover:scale-[1.02]"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white text-xs font-bold gap-1.5 backdrop-blur-[1px]">
                      <Maximize2 className="h-4 w-4" />
                      <span>Click to Enlarge / Zoom In</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSlipZoom(100);
                        setIsSlipLightboxOpen(true);
                      }}
                      className="text-xs font-bold text-primary border-primary-soft-border hover:bg-primary-soft flex items-center gap-1.5 h-8 px-3 rounded-xl cursor-pointer"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      <span>Enlarge View</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleOpenSlipExternal(selectedSlipSub.slipUrl)}
                      className="text-xs font-bold text-slate-700 hover:bg-slate-100 flex items-center gap-1.5 h-8 px-3 rounded-xl cursor-pointer"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open in New Tab</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleDownloadSlip(selectedSlipSub.slipUrl, selectedSlipSub.slipFileName || `${selectedSlipSub.studentName}_Slip.jpg`)}
                      className="text-xs font-bold text-slate-700 hover:bg-slate-100 flex items-center gap-1.5 h-8 px-3 rounded-xl cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="py-4 space-y-2">
                  <AlertCircle className="h-9 w-9 text-amber-600 mx-auto" />
                  <p className="text-xs font-bold text-slate-800">
                    {slipLoadError?.code === "unauthorized"
                      ? "Access Restricted"
                      : slipLoadError?.code === "expired_url"
                        ? "Slip Preview Link Expired"
                        : slipLoadError?.code === "unavailable"
                          ? "Slip Preview Unavailable"
                          : "No Bank Deposit Slip Uploaded"}
                  </p>
                  <p className="text-[11px] text-slate-600 max-w-sm mx-auto">
                    {slipLoadError?.message || "No bank deposit slip file is attached to this subscription yet."}
                  </p>
                  <p className="text-[11px] text-slate-500 font-mono">
                    Reference: {selectedSlipSub.slipReference || "N/A"}
                  </p>
                  {slipLoadError?.code !== "missing_file" && slipLoadError?.code !== "unauthorized" && (
                    <div className="pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleRefreshSlipUrl}
                        className="text-xs font-bold text-[#0d5c4d] border-[#c4e9e0] hover:bg-[#ecf8f5] cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                        Refresh Slip Link
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              {selectedSlipSub.status === "pending_slip" ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleRejectSlip(selectedSlipSub.id)}
                    className="text-xs font-bold border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    Decline Slip
                  </Button>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      onClick={() => setSelectedSlipSub(null)}
                      className="text-xs font-bold"
                    >
                      Close
                    </Button>
                    <Button
                      onClick={() => handleApproveSlip(selectedSlipSub.id)}
                      className="bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-xs cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Approve &amp; Activate
                    </Button>
                  </div>
                </>
              ) : (
                <div className="w-full flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4" /> Already Approved &amp; Active
                  </span>
                  <Button
                    variant="outline"
                    onClick={() => setSelectedSlipSub(null)}
                    className="text-xs font-bold px-4"
                  >
                    Close
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Lightbox / Fullscreen Image Viewer Modal */}
      {isSlipLightboxOpen && selectedSlipSub?.slipUrl && !selectedSlipSub.slipUrl.startsWith('/api/') && (
        <div
          className="fixed inset-0 z-[9999] bg-black/90 backdrop-blur-sm flex flex-col items-center justify-between p-4 sm:p-6 animate-in fade-in duration-200"
          onClick={() => setIsSlipLightboxOpen(false)}
        >
          {/* Lightbox Header Bar */}
          <div
            className="w-full max-w-5xl flex items-center justify-between text-white pb-3 border-b border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="font-bold text-sm sm:text-base text-white flex items-center gap-2">
                <Receipt className="h-4 w-4 text-emerald-400" />
                <span>{selectedSlipSub.studentName}&apos;s Deposit Slip</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {selectedSlipSub.planName || "Tuition Package"} &bull; {selectedSlipSub.currency || "LKR"} {Number(selectedSlipSub.amount ?? 0).toLocaleString()} &bull; Ref: {selectedSlipSub.slipReference || "N/A"}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {/* Zoom Controls */}
              <div className="flex items-center gap-1 bg-white/10 rounded-xl p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setSlipZoom((z) => Math.max(50, z - 25))}
                  className="p-1 hover:bg-white/20 rounded-lg transition-colors cursor-pointer"
                  title="Zoom Out"
                >
                  <ZoomOut className="h-4 w-4 text-white" />
                </button>
                <span className="font-mono text-xs px-2 select-none text-slate-200">{slipZoom}%</span>
                <button
                  type="button"
                  onClick={() => setSlipZoom((z) => Math.min(250, z + 25))}
                  className="p-1 hover:bg-white/20 rounded-lg transition-colors cursor-pointer"
                  title="Zoom In"
                >
                  <ZoomIn className="h-4 w-4 text-white" />
                </button>
                <button
                  type="button"
                  onClick={() => setSlipZoom(100)}
                  className="px-2 py-0.5 text-[10px] font-bold hover:bg-white/20 rounded-lg transition-colors cursor-pointer text-slate-300"
                  title="Reset Zoom"
                >
                  100%
                </button>
              </div>

              <button
                type="button"
                onClick={() => handleDownloadSlip(selectedSlipSub.slipUrl, selectedSlipSub.slipFileName || `${selectedSlipSub.studentName}_Slip.jpg`)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                title="Download Slip"
              >
                <Download className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setIsSlipLightboxOpen(false)}
                className="p-2 rounded-xl bg-white/10 hover:bg-rose-600 text-white transition-colors cursor-pointer ml-1"
                title="Close Viewer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Lightbox Image Container */}
          <div
            className="flex-1 w-full max-w-5xl flex items-center justify-center overflow-auto p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                transform: `scale(${slipZoom / 100})`,
                transformOrigin: "center center",
                transition: "transform 0.15s ease-out"
              }}
              className="max-h-[80vh] max-w-full"
            >
              <img
                src={selectedSlipSub.slipUrl}
                alt="Bank Deposit Slip Full View"
                className="max-h-[75vh] w-auto max-w-full mx-auto object-contain rounded-xl shadow-2xl border border-white/10"
              />
            </div>
          </div>

          {/* Lightbox Footer Tip */}
          <div
            className="text-center text-[11px] text-slate-400 pt-2"
            onClick={(e) => e.stopPropagation()}
          >
            <span>Tip: Use the zoom buttons to inspect bank seal, reference number, and payment details clearly. Click anywhere outside or &apos;X&apos; to close.</span>
          </div>
        </div>
      )}
      {/* =================================================================== */}
      {/* MODAL 1: CREATE NEW TUITION PACKAGE                                 */}
      {/* =================================================================== */}
      <Modal
        isOpen={isCreatePackageModalOpen}
        onClose={() => setIsCreatePackageModalOpen(false)}
        title="Create New Tuition Package"
        description="Set up a new subscription tier with custom pricing, live lectures schedule, and student perks."
      >
        <form onSubmit={handleSaveCreatePackage} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Package Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="e.g. A/L Combined Mathematics Full Masterclass"
              value={packageFormData.title}
              onChange={(e) => setPackageFormData({ ...packageFormData, title: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-700">Subject</label>
                {!ALL_PREDEFINED_SUBJECTS.includes(packageFormData.subject) && (
                  <span className="text-[10px] text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                    Custom Subject
                  </span>
                )}
              </div>
              <CustomSelect
                value={ALL_PREDEFINED_SUBJECTS.includes(packageFormData.subject) ? packageFormData.subject : "__custom__"}
                onChange={(e) => {
                  if (e.target.value === "__custom__") {
                    setPackageFormData({ ...packageFormData, subject: "" });
                  } else {
                    setPackageFormData({ ...packageFormData, subject: e.target.value });
                  }
                }}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary"
              >
                {PREDEFINED_SUBJECT_GROUPS.map((grp) => (
                  <optgroup key={grp.group} label={grp.group}>
                    {grp.subjects.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <optgroup label="Custom / Other">
                  <option value="__custom__">✍️ Other / Custom Subject (Type manually)...</option>
                </optgroup>
              </CustomSelect>

              {(!ALL_PREDEFINED_SUBJECTS.includes(packageFormData.subject) || packageFormData.subject === "") && (
                <div className="mt-1.5 animate-in fade-in slide-in-from-top-1 duration-200">
                  <input
                    type="text"
                    required
                    placeholder="Type your exact subject (e.g. History, Economics, Tamil...)"
                    value={packageFormData.subject}
                    onChange={(e) => setPackageFormData({ ...packageFormData, subject: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-amber-50/50 border-2 border-amber-300 text-xs text-slate-900 font-medium placeholder:text-slate-400 focus:outline-none focus:border-primary focus:bg-white shadow-2xs"
                  />
                  <p className="text-[10px] text-amber-800 mt-1">
                    💡 You can enter any custom subject or specialized course name.
                  </p>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-700">Target Grade</label>
                {!ALL_PREDEFINED_GRADES.includes(packageFormData.grade) && (
                  <span className="text-[10px] text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                    Custom Grade
                  </span>
                )}
              </div>
              <CustomSelect
                value={ALL_PREDEFINED_GRADES.includes(packageFormData.grade) ? packageFormData.grade : "__custom__"}
                onChange={(e) => {
                  if (e.target.value === "__custom__") {
                    setPackageFormData({ ...packageFormData, grade: "" });
                  } else {
                    setPackageFormData({ ...packageFormData, grade: e.target.value });
                  }
                }}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary"
              >
                {PREDEFINED_GRADE_GROUPS.map((grp) => (
                  <optgroup key={grp.group} label={grp.group}>
                    {grp.grades.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <optgroup label="Custom / Other">
                  <option value="__custom__">✍️ Other / Custom Grade (Type manually)...</option>
                </optgroup>
              </CustomSelect>

              {(!ALL_PREDEFINED_GRADES.includes(packageFormData.grade) || packageFormData.grade === "") && (
                <div className="mt-1.5 animate-in fade-in slide-in-from-top-1 duration-200">
                  <input
                    type="text"
                    required
                    placeholder="Type custom grade/batch (e.g. 2028 A/L, Open for All...)"
                    value={packageFormData.grade}
                    onChange={(e) => setPackageFormData({ ...packageFormData, grade: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-amber-50/50 border-2 border-amber-300 text-xs text-slate-900 font-medium placeholder:text-slate-400 focus:outline-none focus:border-primary focus:bg-white shadow-2xs"
                  />
                  <p className="text-[10px] text-amber-800 mt-1">
                    💡 Specify your target batch, grade range, or student audience.
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Fee (LKR) <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                min="0"
                step="100"
                placeholder="e.g. 2500"
                required
                value={packageFormData.monthlyFeeLkr === 0 ? "" : packageFormData.monthlyFeeLkr}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setPackageFormData({ ...packageFormData, monthlyFeeLkr: e.target.value === "" ? 0 : Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-bold focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Billing Cycle</label>
              <CustomSelect
                value={packageFormData.billingCycle}
                onChange={(e) => setPackageFormData({ ...packageFormData, billingCycle: e.target.value as TutorPackage["billingCycle"] })}
                className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary"
              >
                <option value="Monthly">Monthly</option>
                <option value="Term (3 Months)">Term (3 Months)</option>
                <option value="Full Syllabus Pass">Full Syllabus Pass</option>
              </CustomSelect>
            </div>

            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs font-bold text-slate-700 mb-1">Live Classes / Week</label>
              <input
                type="number"
                min="0"
                max="10"
                placeholder="e.g. 2"
                value={packageFormData.liveClassesPerWeek === 0 ? "" : packageFormData.liveClassesPerWeek}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setPackageFormData({ ...packageFormData, liveClassesPerWeek: e.target.value === "" ? 0 : Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-bold focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Highlight Badge (Optional)</label>
              <input
                type="text"
                placeholder="e.g. Most Popular, Best Value"
                value={packageFormData.badge}
                onChange={(e) => setPackageFormData({ ...packageFormData, badge: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Initial Status</label>
              <CustomSelect
                value={packageFormData.status}
                onChange={(e) => setPackageFormData({ ...packageFormData, status: e.target.value as "active" | "draft" })}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-bold focus:outline-none focus:border-primary"
              >
                <option value="active">Active (Published to Marketplace)</option>
                <option value="draft">Draft (Private / Coming Soon)</option>
              </CustomSelect>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Course Overview Description</label>
            <textarea
              rows={2}
              placeholder="Explain the curriculum depth, exam techniques, and outcomes students will receive..."
              value={packageFormData.description}
              onChange={(e) => setPackageFormData({ ...packageFormData, description: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary focus:bg-white resize-none"
            />
          </div>

          {/* Student Perks / Features Manager */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Included Student Perks</label>
            <div className="space-y-2 mb-2 max-h-36 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
              {packageFormData.features.map((perk, i) => (
                <div key={i} className="flex items-center justify-between gap-2 p-1.5 px-2.5 rounded-lg bg-white border border-slate-200 text-xs">
                  <span className="flex items-center gap-1.5 text-slate-800">
                    <Check className="h-3 w-3 text-emerald-600 shrink-0" />
                    <span className="line-clamp-1">{perk}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemovePerk(i)}
                    className="text-slate-400 hover:text-rose-600 p-0.5 rounded cursor-pointer"
                    title="Remove Perk"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Add custom perk (e.g. Weekly Model Paper Discussion)..."
                value={newPerkInput}
                onChange={(e) => setNewPerkInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddPerk();
                  }
                }}
                className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddPerk}
                className="h-9 text-xs font-bold text-primary border-primary-soft-border hover:bg-primary-soft cursor-pointer shrink-0"
              >
                <Plus className="h-3.5 w-3.5 mr-1 shrink-0" /> Add Perk
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsCreatePackageModalOpen(false)}
              className="w-full sm:w-auto justify-center h-9 text-xs font-bold"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="w-full sm:w-auto justify-center h-9 bg-primary hover:bg-primary-hover text-white text-xs font-bold px-4 shadow-xs cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 mr-1 shrink-0" /> Publish Package
            </Button>
          </div>
        </form>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 2: EDIT TUITION PACKAGE                                       */}
      {/* =================================================================== */}
      <Modal
        isOpen={isEditPackageModalOpen}
        onClose={() => {
          setIsEditPackageModalOpen(false);
          setEditingPackage(null);
        }}
        title="Edit Tuition Package"
        description="Update pricing, live lecture frequency, and curriculum perks for this tier."
      >
        <form onSubmit={handleSaveEditPackage} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Package Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={packageFormData.title}
              onChange={(e) => setPackageFormData({ ...packageFormData, title: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-700">Subject</label>
                {!ALL_PREDEFINED_SUBJECTS.includes(packageFormData.subject) && (
                  <span className="text-[10px] text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                    Custom Subject
                  </span>
                )}
              </div>
              <CustomSelect
                value={ALL_PREDEFINED_SUBJECTS.includes(packageFormData.subject) ? packageFormData.subject : "__custom__"}
                onChange={(e) => {
                  if (e.target.value === "__custom__") {
                    setPackageFormData({ ...packageFormData, subject: "" });
                  } else {
                    setPackageFormData({ ...packageFormData, subject: e.target.value });
                  }
                }}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary"
              >
                {PREDEFINED_SUBJECT_GROUPS.map((grp) => (
                  <optgroup key={grp.group} label={grp.group}>
                    {grp.subjects.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <optgroup label="Custom / Other">
                  <option value="__custom__">✍️ Other / Custom Subject (Type manually)...</option>
                </optgroup>
              </CustomSelect>

              {(!ALL_PREDEFINED_SUBJECTS.includes(packageFormData.subject) || packageFormData.subject === "") && (
                <div className="mt-1.5 animate-in fade-in slide-in-from-top-1 duration-200">
                  <input
                    type="text"
                    required
                    placeholder="Type your exact subject (e.g. History, Economics, Tamil...)"
                    value={packageFormData.subject}
                    onChange={(e) => setPackageFormData({ ...packageFormData, subject: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-amber-50/50 border-2 border-amber-300 text-xs text-slate-900 font-medium placeholder:text-slate-400 focus:outline-none focus:border-primary focus:bg-white shadow-2xs"
                  />
                  <p className="text-[10px] text-amber-800 mt-1">
                    💡 You can enter any custom subject or specialized course name.
                  </p>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-700">Target Grade</label>
                {!ALL_PREDEFINED_GRADES.includes(packageFormData.grade) && (
                  <span className="text-[10px] text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                    Custom Grade
                  </span>
                )}
              </div>
              <CustomSelect
                value={ALL_PREDEFINED_GRADES.includes(packageFormData.grade) ? packageFormData.grade : "__custom__"}
                onChange={(e) => {
                  if (e.target.value === "__custom__") {
                    setPackageFormData({ ...packageFormData, grade: "" });
                  } else {
                    setPackageFormData({ ...packageFormData, grade: e.target.value });
                  }
                }}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary"
              >
                {PREDEFINED_GRADE_GROUPS.map((grp) => (
                  <optgroup key={grp.group} label={grp.group}>
                    {grp.grades.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <optgroup label="Custom / Other">
                  <option value="__custom__">✍️ Other / Custom Grade (Type manually)...</option>
                </optgroup>
              </CustomSelect>

              {(!ALL_PREDEFINED_GRADES.includes(packageFormData.grade) || packageFormData.grade === "") && (
                <div className="mt-1.5 animate-in fade-in slide-in-from-top-1 duration-200">
                  <input
                    type="text"
                    required
                    placeholder="Type custom grade/batch (e.g. 2028 A/L, Open for All...)"
                    value={packageFormData.grade}
                    onChange={(e) => setPackageFormData({ ...packageFormData, grade: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-amber-50/50 border-2 border-amber-300 text-xs text-slate-900 font-medium placeholder:text-slate-400 focus:outline-none focus:border-primary focus:bg-white shadow-2xs"
                  />
                  <p className="text-[10px] text-amber-800 mt-1">
                    💡 Specify your target batch, grade range, or student audience.
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Fee (LKR) <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                min="0"
                step="100"
                placeholder="e.g. 2500"
                required
                value={packageFormData.monthlyFeeLkr === 0 ? "" : packageFormData.monthlyFeeLkr}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setPackageFormData({ ...packageFormData, monthlyFeeLkr: e.target.value === "" ? 0 : Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-bold focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Billing Cycle</label>
              <CustomSelect
                value={packageFormData.billingCycle}
                onChange={(e) => setPackageFormData({ ...packageFormData, billingCycle: e.target.value as TutorPackage["billingCycle"] })}
                className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary"
              >
                <option value="Monthly">Monthly</option>
                <option value="Term (3 Months)">Term (3 Months)</option>
                <option value="Full Syllabus Pass">Full Syllabus Pass</option>
              </CustomSelect>
            </div>

            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs font-bold text-slate-700 mb-1">Live Classes / Week</label>
              <input
                type="number"
                min="0"
                max="10"
                placeholder="e.g. 2"
                value={packageFormData.liveClassesPerWeek === 0 ? "" : packageFormData.liveClassesPerWeek}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setPackageFormData({ ...packageFormData, liveClassesPerWeek: e.target.value === "" ? 0 : Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-bold focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Highlight Badge</label>
              <input
                type="text"
                placeholder="e.g. Most Popular"
                value={packageFormData.badge}
                onChange={(e) => setPackageFormData({ ...packageFormData, badge: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
              <CustomSelect
                value={packageFormData.status}
                onChange={(e) => setPackageFormData({ ...packageFormData, status: e.target.value as "active" | "draft" })}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-bold focus:outline-none focus:border-primary"
              >
                <option value="active">Active (Published)</option>
                <option value="draft">Draft (Private)</option>
              </CustomSelect>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Course Description</label>
            <textarea
              rows={2}
              value={packageFormData.description}
              onChange={(e) => setPackageFormData({ ...packageFormData, description: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary focus:bg-white resize-none"
            />
          </div>

          {/* Perks list */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Included Student Perks</label>
            <div className="space-y-2 mb-2 max-h-36 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
              {packageFormData.features.map((perk, i) => (
                <div key={i} className="flex items-center justify-between gap-2 p-1.5 px-2.5 rounded-lg bg-white border border-slate-200 text-xs">
                  <span className="flex items-center gap-1.5 text-slate-800">
                    <Check className="h-3 w-3 text-emerald-600 shrink-0" />
                    <span className="line-clamp-1">{perk}</span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove perk ${perk}`}
                    onClick={() => handleRemovePerk(i)}
                    className="text-slate-400 hover:text-rose-600 p-0.5 rounded cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Add perk..."
                value={newPerkInput}
                onChange={(e) => setNewPerkInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddPerk();
                  }
                }}
                className="flex-1 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-primary"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddPerk}
                className="text-xs font-bold text-primary border-primary-soft-border hover:bg-primary-soft cursor-pointer shrink-0"
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Add
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsEditPackageModalOpen(false);
                setEditingPackage(null);
              }}
              className="text-xs font-bold"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-primary hover:bg-primary-hover text-white text-xs font-bold px-4 shadow-xs cursor-pointer"
            >
              <Check className="h-3.5 w-3.5 mr-1" /> Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 3: DELETE PACKAGE CONFIRMATION                                */}
      {/* =================================================================== */}
      <Modal
        isOpen={!!deletingPackage}
        onClose={() => setDeletingPackage(null)}
        title="Delete Tuition Package"
        description="Are you sure you want to remove this tuition subscription package?"
      >
        {deletingPackage && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1">
              <p className="font-bold text-sm">Deleting &quot;{deletingPackage.title}&quot;</p>
              <p className="text-slate-600">
                Fee: LKR {deletingPackage.monthlyFeeLkr.toLocaleString()} / month &bull; {deletingPackage.enrolledCount} enrolled students
              </p>
              <p className="text-rose-700 font-semibold pt-1">
                Existing active students will keep access until their current billing period expires, but no new students will be able to subscribe.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="outline"
                onClick={() => setDeletingPackage(null)}
                className="text-xs font-bold"
              >
                Keep Package
              </Button>
              <Button
                onClick={handleConfirmDeletePackage}
                className="bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5 mr-1" /> Yes, Delete Package
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* 1-on-1 Enrolled Student Chat Modal (Teacher Perspective) */}
      {activeChatSub && (
        <TutorStudentChatModal
          isOpen={Boolean(activeChatSub)}
          onClose={() => setActiveChatSub(null)}
          teacher={{
            id: currentUser?.id || authUser?.id || "teacher_user",
            name: currentUser?.name || authUser?.name || "Teacher",
            title: "Specialist Educator",
            avatarColor: "bg-primary",
            initials: ((currentUser?.name || authUser?.name || "TE")).substring(0, 2).toUpperCase(),
            avatarUrl: authUser?.avatarUrl || currentUser?.avatar || null
          }}
          student={{
            id: activeChatSub.studentUserId || activeChatSub.studentId || activeChatSub.id,
            name: activeChatSub.studentName,
            grade: activeChatSub.grade,
            avatarColor: activeChatSub.avatarColor,
            initials: activeChatSub.studentInitials,
            avatarUrl: activeChatSub.studentAvatarUrl || null
          }}
          isEnrolled={true}
          currentUserRole="teacher"
          packageName={activeChatSub.planName}
        />
      )}
    </div>
  );
}
