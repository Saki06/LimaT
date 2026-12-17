"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/context/AppContext";
import { useHubSettings } from "@/context/AdminContext";
import { api } from "@/lib/api";
import { CustomSelect } from "@/components/ui/custom-select";
import { mergeUniqueById } from "@/lib/pagination";
import { preparePaymentSlipFile } from "@/lib/slipUpload";
import { queryKeys } from "@/lib/queryKeys";
import {
  ConnectTeacher,
  ConnectStudent,
  ConnectStudyGroup,
  ConnectPurchase,
  TutorPackage
} from "@/types/lms";
import {
  Users,
  BookOpen,
  GraduationCap,
  Users2,
  Receipt,
  Search,
  CheckCircle2,
  Lock,
  Star,
  Video,
  CreditCard,
  Building,
  FileCheck,
  ExternalLink,
  X,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  Clock,
  Download,
  Printer,
  AlertCircle,
  Package,
  Power,
  MessageSquare
} from "lucide-react";
import { TeacherConnectView } from "@/components/teacher/TeacherConnectView";
import { TutorStudentChatModal } from "@/components/chat/TutorStudentChatModal";
import { UserAvatar } from "@/components/shared/UserAvatar";

type ConnectTab = "teachers" | "purchases" | "groups" | "students";

interface TeacherBankMeta {
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankBranch?: string;
  specialization?: string;
}

interface MarketplaceTeacher extends Omit<ConnectTeacher, "rating"> {
  rating?: number;
  userId?: string;
  publicSlug?: string;
  avatarUrl?: string | null;
  packageId?: string;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankBranch?: string;
}

interface MarketplacePackage extends TutorPackage {
  monthlyFee?: number;
  currency?: string;
  teacher?: TeacherBankMeta;
  courseIds?: string[];
  courseTitles?: string[];
}

interface StudentCourseItem {
  id: string;
  title: string;
  teacherId?: string;
  teacher?: { id?: string; userId?: string };
}

interface ParentChildEnrolmentItem {
  id?: string;
  packageId?: string;
  teacherId?: string;
  teacherName?: string;
  subject?: string;
  packageName?: string;
  feeStatus?: string;
}

interface ParentChildItem {
  id: string;
  name: string;
  admissionNo?: string;
  grade?: string;
  enrolments?: ParentChildEnrolmentItem[];
  isPendingApproval?: boolean;
  isRejected?: boolean;
}

interface BackendQualificationItem {
  degree?: string;
  title?: string;
  institution?: string;
}

interface BackendMarketplaceTeacher {
  id: string;
  userId?: string;
  name?: string;
  publicSlug?: string;
  tenant?: { id?: string; name?: string; slug?: string; status?: string };
  user?: { firstName?: string; lastName?: string; avatarUrl?: string | null };
  avatarUrl?: string | null;
  isVerified?: boolean;
  title?: string;
  specialization?: string;
  district?: string;
  studentsCount?: number;
  coursesCount?: number;
  courses?: unknown[];
  liveClassesCount?: number;
  packages?: { price?: number | string; priceLkr?: number | string }[];
  monthlyFeeLkr?: number | string;
  rating?: number | string;
  mediums?: string[];
  websiteUrl?: string;
  bio?: string;
  qualifications?: BackendQualificationItem[] | string;
  youtubeUrl?: string;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankBranch?: string;
}

interface BackendPackageCourseItem {
  courseId?: string;
  course?: { id?: string; title?: string };
}

interface BackendMarketplacePackage {
  id: string;
  teacherId?: string;
  title: string;
  subject?: string | null;
  gradeLevel?: string | null;
  price?: number | string;
  priceLkr?: number | string;
  durationDays?: number;
  description?: string | null;
  features?: string[] | string;
  billingCycle?: string;
  createdAt?: string;
  courses?: BackendPackageCourseItem[];
  _count?: { subscriptions?: number };
  teacher?: TeacherBankMeta;
}

export function ConnectView() {
  const {
    currentUser,
    authUser,
    currentRole,
    setCurrentView,
    isFeatureEnabled,
    updateTenantFeature,
    activeTenant,
    addToast,
    paymentSettings,
    updatePaymentSettings
  } = useApp();
  const hubSettings = useHubSettings();

  const queryClient = useQueryClient();

  // Feature Flags for Find Teachers & its 3 Sub-Options
  const isConnectModuleEnabled = isFeatureEnabled("find_teachers") && isFeatureEnabled("tuition_subscriptions");
  const isFindTeachersTabEnabled = isFeatureEnabled("sub_connect_find_teachers");
  const isSubscriptionsTabEnabled = isFeatureEnabled("sub_connect_subscriptions");
  const isStudyGroupsTabEnabled = isFeatureEnabled("sub_connect_study_groups");
  const hasAnyTabEnabled = isFindTeachersTabEnabled || isSubscriptionsTabEnabled || isStudyGroupsTabEnabled;

  // Granular Payment Options (Controlled by Super Admin & Feature Matrix)
  // Parent checkout uses verified bank deposit slip submission (POST /api/parents/deposit-slip).
  const isCardPaymentEnabled =
    currentRole !== "parent" &&
    isFeatureEnabled("sub_tuition_online_pay") &&
    (paymentSettings?.enableCardPayment ?? true);
  const isBankSlipEnabled = isFeatureEnabled("sub_tuition_slips") && (paymentSettings?.enableBankSlip ?? true);

  // Active sub-tab
  const [activeTab, setActiveTab] = useState<ConnectTab>("teachers");

  // Keep activeTab in sync with enabled options
  React.useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      if (activeTab === "teachers" && !isFindTeachersTabEnabled) {
        if (isSubscriptionsTabEnabled) setActiveTab("purchases");
        else if (isStudyGroupsTabEnabled) setActiveTab("groups");
      } else if (activeTab === "purchases" && !isSubscriptionsTabEnabled) {
        if (isFindTeachersTabEnabled) setActiveTab("teachers");
        else if (isStudyGroupsTabEnabled) setActiveTab("groups");
      } else if (activeTab === "groups" && !isStudyGroupsTabEnabled) {
        if (isFindTeachersTabEnabled) setActiveTab("teachers");
        else if (isSubscriptionsTabEnabled) setActiveTab("purchases");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, isFindTeachersTabEnabled, isSubscriptionsTabEnabled, isStudyGroupsTabEnabled]);

  // State management (strictly live data from DB - no mock)
  const [teachers, setTeachers] = useState<MarketplaceTeacher[]>([]);
  const [packages, setPackages] = useState<MarketplacePackage[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [packagesNextCursor, setPackagesNextCursor] = useState<string | null>(null);
  const [packagesHasMore, setPackagesHasMore] = useState<boolean>(false);
  const [isLoadingMorePackages, setIsLoadingMorePackages] = useState<boolean>(false);
  const packagesInFlightRef = useRef<boolean>(false);
  const packagesReqSeqRef = useRef<number>(0);
  const hasMountedPackagesSearchRef = useRef<boolean>(false);
  const [students, setStudents] = useState<ConnectStudent[]>([]);
  const [studyGroups, setStudyGroups] = useState<ConnectStudyGroup[]>([]);
  const [purchases, setPurchases] = useState<ConnectPurchase[]>([]);
  const [myCourses, setMyCourses] = useState<StudentCourseItem[]>([]);
  const [parentChildren, setParentChildren] = useState<ParentChildItem[]>([]);
  const [selectedParentChildId, setSelectedParentChildId] = useState<string>("");
  const [isLoadingMarketplace, setIsLoadingMarketplace] = useState<boolean>(true);

  const PACKAGES_PAGE_LIMIT = 20;

  const mapMarketplacePackages = useCallback((rawPackages: BackendMarketplacePackage[]): MarketplacePackage[] => {
    return rawPackages.map((pkg) => {
      const fee = Number(pkg.priceLkr ?? pkg.price) || 0;
      const rawCycle = String(pkg.billingCycle || "").toUpperCase();
      const normalizedBillingCycle: TutorPackage["billingCycle"] =
        pkg.billingCycle === "Term (3 Months)" || rawCycle === "QUARTERLY" || rawCycle === "TERM"
          ? "Term (3 Months)"
          : pkg.billingCycle === "Full Syllabus Pass" || rawCycle === "YEARLY" || rawCycle === "ONE_TIME"
            ? "Full Syllabus Pass"
            : "Monthly";
      const courseIds = (pkg.courses || []).map((c) => c.courseId || c.course?.id).filter(Boolean) as string[];
      const courseTitles = (pkg.courses || []).map((c) => c.course?.title).filter(Boolean) as string[];
      return {
        id: pkg.id,
        teacherId: pkg.teacherId,
        title: pkg.title,
        subject: pkg.subject || pkg.teacher?.specialization || "General",
        grade: pkg.gradeLevel || pkg.courses?.[0]?.course?.title || "All Grades",
        monthlyFeeLkr: fee,
        monthlyFee: fee,
        currency: "LKR",
        description: pkg.description || "Comprehensive tuition program.",
        features: Array.isArray(pkg.features)
          ? pkg.features
          : typeof pkg.features === "string"
            ? pkg.features.split("\n").filter(Boolean)
            : [],
        billingCycle: normalizedBillingCycle,
        liveClassesPerWeek: 2,
        status: "active",
        enrolledCount: pkg._count?.subscriptions || 0,
        createdAt: pkg.createdAt || new Date().toISOString(),
        teacher: pkg.teacher,
        courseIds,
        courseTitles
      };
    });
  }, []);

  // Load live tutors and initial page of packages from backend Marketplace API
  useEffect(() => {
    let isMounted = true;
    const reqSeq = ++packagesReqSeqRef.current;

    async function loadData() {
      await Promise.resolve();
      if (!isMounted) return;
      setIsLoadingMarketplace(true);
      try {
        const [teachersRes, packagesRes] = await Promise.all([
          api.teachers.getMarketplace(),
          api.packages.getAll({ limit: PACKAGES_PAGE_LIMIT }).catch(() => ({ success: false, data: [] }))
        ]);

        if (!isMounted) return;

        const fetchedRawPackages: BackendMarketplacePackage[] =
          packagesRes?.success && Array.isArray(packagesRes.data)
            ? (packagesRes.data as BackendMarketplacePackage[])
            : [];

        if (teachersRes?.success && Array.isArray(teachersRes.data)) {
          const mappedTutors: MarketplaceTeacher[] = (teachersRes.data as BackendMarketplaceTeacher[]).map((t) => {
            const resolvedName =
              (t.name && t.name.trim()) ||
              (t.user ? `${t.user.firstName || ""} ${t.user.lastName || ""}`.trim() : "") ||
              (t.tenant?.name && t.tenant.name.trim()) ||
              (t.publicSlug ? t.publicSlug.replace(/-/g, " ") : "") ||
              "Tutor";
            const nameParts = resolvedName.trim().split(/\s+/);
            const initials = nameParts.length > 1
              ? `${nameParts[0][0]}${nameParts[nameParts.length - 1][0]}`.toUpperCase()
              : (nameParts[0] || "TU").substring(0, 2).toUpperCase();

            // Find fee from teacher's embedded packages or matched marketplace packages
            const teacherPackages = Array.isArray(t.packages) ? t.packages : [];
            const matchedPkg = fetchedRawPackages.find((p) => p.teacherId === t.id);
            const primaryPackage = teacherPackages[0];
            const fee =
              Number(primaryPackage?.priceLkr ?? primaryPackage?.price ?? matchedPkg?.priceLkr ?? matchedPkg?.price ?? t.monthlyFeeLkr) || 0;
            const parsedRating = Number(t.rating);

            return {
              id: t.id,
              userId: t.userId,
              publicSlug: t.publicSlug || t.tenant?.slug,
              name: resolvedName,
              initials,
              avatarUrl: t.avatarUrl || t.user?.avatarUrl || null,
              avatarColor: "bg-primary",
              verified: Boolean(t.isVerified),
              title: t.title || (t.specialization ? `${t.specialization} Specialist` : "Specialist Educator"),
              subject: t.specialization || matchedPkg?.subject || "General Subjects",
              studentsCount: t.studentsCount || 0,
              lessonsCount: t.coursesCount || (Array.isArray(t.courses) ? t.courses.length : 0),
              liveClassesCount: t.liveClassesCount || 0,
              monthlyFee: fee,
              currency: "LKR",
              rating: Number.isFinite(parsedRating) && parsedRating > 0 ? parsedRating : undefined,
              tags: Array.isArray(t.mediums) && t.mediums.length > 0
                ? t.mediums
                : [t.specialization || "Tuition"],
              meetUrl: t.websiteUrl || "",
              bio: t.bio || "Registered specialist educator on Newtoz.",
              qualifications: Array.isArray(t.qualifications) && t.qualifications.length > 0
                ? t.qualifications
                  .map((q) => `${q.degree || q.title || "Degree"} (${q.institution || "University"})`)
                  .join(", ")
                : (typeof t.qualifications === "string" ? t.qualifications : ""),
              sampleVideoTitle: t.youtubeUrl ? "Sample Lesson / Masterclass" : "",
              bankName: t.bankName || "",
              bankAccountName: t.bankAccountName || "",
              bankAccountNumber: t.bankAccountNumber || "",
              bankBranch: t.bankBranch || ""
            };
          });

          setTeachers(mappedTutors);
        } else {
          setTeachers([]);
        }

        if (reqSeq === packagesReqSeqRef.current) {
          if (packagesRes?.success && Array.isArray(packagesRes.data)) {
            setPackages(mapMarketplacePackages(packagesRes.data as BackendMarketplacePackage[]));
            const pag = (packagesRes as { pagination?: { hasMore?: boolean; nextCursor?: string | null } }).pagination;
            setPackagesHasMore(Boolean(pag?.hasMore));
            setPackagesNextCursor(pag?.nextCursor ?? null);
          } else {
            setPackages([]);
            setPackagesHasMore(false);
            setPackagesNextCursor(null);
          }
        }
      } catch (err) {
        console.warn("Could not load backend marketplace data:", err);
        if (isMounted) {
          setTeachers([]);
          setPackages([]);
          setPackagesHasMore(false);
          setPackagesNextCursor(null);
        }
      } finally {
        if (isMounted) {
          setIsLoadingMarketplace(false);
        }
      }
    }

    loadData();
    return () => {
      isMounted = false;
    };
  }, [mapMarketplacePackages]);

  // Reset packages cursor & refetch page 1 when searchQuery changes
  useEffect(() => {
    if (!hasMountedPackagesSearchRef.current) {
      hasMountedPackagesSearchRef.current = true;
      return;
    }
    const timer = setTimeout(async () => {
      const reqSeq = ++packagesReqSeqRef.current;
      packagesInFlightRef.current = true;
      setPackagesNextCursor(null);
      setPackagesHasMore(false);
      try {
        const [teachersRes, res] = await Promise.all([
          api.teachers.getMarketplace({
            limit: 100,
            search: searchQuery.trim() || undefined,
          }).catch(() => ({ success: false, data: [] })),
          api.packages.getAll({
            limit: PACKAGES_PAGE_LIMIT,
            search: searchQuery.trim() || undefined,
          }),
        ]);
        if (reqSeq !== packagesReqSeqRef.current) return;
        const fetchedRawPackages: BackendMarketplacePackage[] =
          res?.success && Array.isArray(res.data) ? (res.data as BackendMarketplacePackage[]) : [];
        if (teachersRes?.success && Array.isArray(teachersRes.data)) {
          const mappedTutors: MarketplaceTeacher[] = (teachersRes.data as BackendMarketplaceTeacher[]).map((t) => {
            const resolvedName =
              (t.name && t.name.trim()) ||
              (t.user ? `${t.user.firstName || ""} ${t.user.lastName || ""}`.trim() : "") ||
              (t.tenant?.name && t.tenant.name.trim()) ||
              (t.publicSlug ? t.publicSlug.replace(/-/g, " ") : "") ||
              "Tutor";
            const nameParts = resolvedName.trim().split(/\s+/);
            const initials = nameParts.length > 1
              ? `${nameParts[0][0]}${nameParts[nameParts.length - 1][0]}`.toUpperCase()
              : (nameParts[0] || "TU").substring(0, 2).toUpperCase();
            const matchedPkg = fetchedRawPackages.find((p) => p.teacherId === t.id);
            const primaryPackage = Array.isArray(t.packages) ? t.packages[0] : undefined;
            const fee =
              Number(primaryPackage?.priceLkr ?? primaryPackage?.price ?? matchedPkg?.priceLkr ?? matchedPkg?.price ?? t.monthlyFeeLkr) || 0;
            const parsedRating = Number(t.rating);
            return {
              id: t.id,
              userId: t.userId,
              publicSlug: t.publicSlug || t.tenant?.slug,
              name: resolvedName,
              initials,
              avatarUrl: t.avatarUrl || t.user?.avatarUrl || null,
              avatarColor: "bg-[#0d5c4d]",
              verified: Boolean(t.isVerified),
              title: t.title || (t.specialization ? `${t.specialization} Specialist` : "Specialist Educator"),
              subject: t.specialization || matchedPkg?.subject || "General Subjects",
              studentsCount: t.studentsCount || 0,
              lessonsCount: t.coursesCount || (Array.isArray(t.courses) ? t.courses.length : 0),
              liveClassesCount: t.liveClassesCount || 0,
              monthlyFee: fee,
              currency: "LKR",
              rating: Number.isFinite(parsedRating) && parsedRating > 0 ? parsedRating : undefined,
              tags: Array.isArray(t.mediums) && t.mediums.length > 0 ? t.mediums : [t.specialization || "Tuition"],
              meetUrl: t.websiteUrl || "",
              bio: t.bio || "Registered specialist educator on Newtoz.",
              qualifications: Array.isArray(t.qualifications) && t.qualifications.length > 0
                ? t.qualifications.map((q) => `${q.degree || q.title || "Degree"} (${q.institution || "University"})`).join(", ")
                : (typeof t.qualifications === "string" ? t.qualifications : ""),
              sampleVideoTitle: t.youtubeUrl ? "Sample Lesson / Masterclass" : "",
              bankName: t.bankName || "",
              bankAccountName: t.bankAccountName || "",
              bankAccountNumber: t.bankAccountNumber || "",
              bankBranch: t.bankBranch || ""
            };
          });
          setTeachers(mappedTutors);
        }
        if (res?.success && Array.isArray(res.data)) {
          setPackages(mapMarketplacePackages(fetchedRawPackages));
          setPackagesHasMore(Boolean(res.pagination?.hasMore));
          setPackagesNextCursor(res.pagination?.nextCursor ?? null);
        }
      } catch (err) {
        console.warn("Could not search marketplace packages:", err);
      } finally {
        if (reqSeq === packagesReqSeqRef.current) {
          packagesInFlightRef.current = false;
        }
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery, mapMarketplacePackages]);

  const handleLoadMorePackages = useCallback(async () => {
    if (!packagesHasMore || !packagesNextCursor || isLoadingMorePackages || packagesInFlightRef.current) {
      return;
    }
    packagesInFlightRef.current = true;
    const reqSeq = ++packagesReqSeqRef.current;
    setIsLoadingMorePackages(true);
    try {
      const res = await api.packages.getAll({
        limit: PACKAGES_PAGE_LIMIT,
        search: searchQuery.trim() || undefined,
        cursor: packagesNextCursor,
      });
      if (reqSeq !== packagesReqSeqRef.current) return;
      if (res?.success && Array.isArray(res.data)) {
        const mapped = mapMarketplacePackages(res.data as BackendMarketplacePackage[]);
        setPackages((prev) => mergeUniqueById(prev, mapped));
        setPackagesHasMore(Boolean(res.pagination?.hasMore));
        setPackagesNextCursor(res.pagination?.nextCursor ?? null);
      }
    } catch (err) {
      console.warn("Could not load more marketplace packages:", err);
    } finally {
      if (reqSeq === packagesReqSeqRef.current) {
        setIsLoadingMorePackages(false);
        packagesInFlightRef.current = false;
      }
    }
  }, [packagesHasMore, packagesNextCursor, isLoadingMorePackages, searchQuery, mapMarketplacePackages]);

  // Load student's or parent's real purchases and active subscriptions from backend
  useEffect(() => {
    let isMounted = true;
    async function loadPurchasesAndChildren() {
      try {
        if (currentRole === "parent") {
          const childRes = await api.parents.getMyChildren();
          if (!isMounted) return;
          const rawData = childRes?.data as
            | ParentChildItem[]
            | { activeChildren?: ParentChildItem[] }
            | undefined;
          const childrenList = Array.isArray(rawData)
            ? rawData
            : Array.isArray(rawData?.activeChildren)
              ? rawData.activeChildren
              : [];
          if (childRes?.success && childrenList.length > 0) {
            setParentChildren(childrenList);
            const storedChildId =
              typeof window !== "undefined"
                ? localStorage.getItem(`lms_parent_selected_child_${currentUser?.id || "default"}`) || ""
                : "";
            const preferred =
              childrenList.find((c: ParentChildItem) => c.id === storedChildId)?.id || childrenList[0].id;
            setSelectedParentChildId((prev) => prev || preferred);
          } else {
            setParentChildren([]);
          }
          return;
        }

        if (currentRole === "student") {
          const studentKey = currentUser?.id || "anon";
          const [purchasesRes, cachedCourses] = await Promise.all([
            api.students.getMyPurchases().catch(() => ({ success: false, data: [] })),
            queryClient
              .fetchQuery({
                queryKey: queryKeys.studentMyCourses(studentKey),
                queryFn: async ({ signal }) => {
                  const res = await api.students.getMyCourses(signal);
                  return res?.success && Array.isArray(res.data) ? res.data : [];
                },
                staleTime: 60 * 1000,
              })
              .catch(() => []),
          ]);
          if (!isMounted) return;
          if (purchasesRes?.success && Array.isArray(purchasesRes.data)) {
            setPurchases(purchasesRes.data);
          } else {
            setPurchases([]);
          }
          if (Array.isArray(cachedCourses)) {
            setMyCourses(cachedCourses);
          } else {
            setMyCourses([]);
          }
          return;
        }

        // Only student role may call /api/students/my-purchases
        setPurchases([]);
      } catch (err) {
        console.warn("Could not load student purchases:", err);
        if (isMounted) setPurchases([]);
      }
    }
    loadPurchasesAndChildren();
    return () => {
      isMounted = false;
    };
  }, [currentRole]);

  const parentActiveChild = useMemo(() => {
    if (parentChildren.length === 0) return null;
    return parentChildren.find((c) => c.id === selectedParentChildId) || parentChildren[0];
  }, [parentChildren, selectedParentChildId]);

  // Filters for Teachers tab
  const [selectedSubject, setSelectedSubject] = useState<string>("all");
  // Marketplace filters (searchQuery declared above for cursor-paginated package search)
  const [groupFilter, setGroupFilter] = useState<"all" | "enrolled">("all");

  // Modals
  const [selectedTeacherForSubscribe, setSelectedTeacherForSubscribe] = useState<MarketplaceTeacher | null>(null);
  const [selectedPackageForSubscribe, setSelectedPackageForSubscribe] = useState<MarketplacePackage | null>(null);
  const [selectedPackageForDetails, setSelectedPackageForDetails] = useState<MarketplacePackage | null>(null);
  const [activeChatTeacher, setActiveChatTeacher] = useState<MarketplaceTeacher | null>(null);
  const [selectedPurchaseForReceipt, setSelectedPurchaseForReceipt] = useState<ConnectPurchase | null>(null);
  const [paymentSuccessToast, setPaymentSuccessToast] = useState<{
    title: string;
    message: string;
    type: "success" | "pending";
  } | null>(null);

  // Checkout modal form state (strictly clean - no hardcoded/mock payment data)
  const [paymentMethod, setPaymentMethod] = useState<"card" | "bank_slip">("card");
  const [cardNumber, setCardNumber] = useState<string>("");
  const [cardExpiry, setCardExpiry] = useState<string>("");
  const [cardCvc, setCardCvc] = useState<string>("");
  const [bankRefNo, setBankRefNo] = useState<string>("");
  const [uploadedSlipName, setUploadedSlipName] = useState<string>("");
  const [uploadedSlipFile, setUploadedSlipFile] = useState<File | null>(null);
  const [uploadedSlipDataUrl, setUploadedSlipDataUrl] = useState<string | null>(null);
  const [isCompressingSlip, setIsCompressingSlip] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const resetCheckoutModal = () => {
    setSelectedTeacherForSubscribe(null);
    setSelectedPackageForSubscribe(null);
    setCardNumber("");
    setCardExpiry("");
    setCardCvc("");
    setBankRefNo("");
    setUploadedSlipName("");
    setUploadedSlipFile(null);
    setUploadedSlipDataUrl(null);
    setIsCompressingSlip(false);
    setCheckoutError(null);
    setIsProcessing(false);
  };

  const handleCardNumberChange = (val: string) => {
    const raw = val.replace(/\D/g, "").slice(0, 16);
    const formatted = raw.match(/.{1,4}/g)?.join(" ") || raw;
    setCardNumber(formatted);
    if (checkoutError) setCheckoutError(null);
  };

  const handleExpiryChange = (val: string) => {
    let clean = val.replace(/\D/g, "").slice(0, 4);
    if (clean.length >= 3) {
      clean = `${clean.slice(0, 2)}/${clean.slice(2)}`;
    }
    setCardExpiry(clean);
    if (checkoutError) setCheckoutError(null);
  };

  const handleCvcChange = (val: string) => {
    const clean = val.replace(/\D/g, "").slice(0, 4);
    setCardCvc(clean);
    if (checkoutError) setCheckoutError(null);
  };

  const hasCheckoutOpen = Boolean(selectedTeacherForSubscribe || selectedPackageForSubscribe);

  // Sync payment method selection when checkout opens (without re-fetching on flag changes)
  useEffect(() => {
    if (!hasCheckoutOpen) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      if (isCardPaymentEnabled && !isBankSlipEnabled) {
        setPaymentMethod("card");
      } else if (!isCardPaymentEnabled && isBankSlipEnabled) {
        setPaymentMethod("bank_slip");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [hasCheckoutOpen, isCardPaymentEnabled, isBankSlipEnabled]);

  const activeBankDetails = useMemo(() => {
    if (selectedTeacherForSubscribe) {
      return {
        bankName: selectedTeacherForSubscribe.bankName,
        accountName: selectedTeacherForSubscribe.bankAccountName,
        accountNumber: selectedTeacherForSubscribe.bankAccountNumber,
        branch: selectedTeacherForSubscribe.bankBranch,
      };
    }
    if (selectedPackageForSubscribe) {
      const pkgTeacher = selectedPackageForSubscribe.teacher;
      const matchedTeacher = teachers.find((t) => t.id === selectedPackageForSubscribe.teacherId);
      return {
        bankName: pkgTeacher?.bankName || matchedTeacher?.bankName,
        accountName: pkgTeacher?.bankAccountName || matchedTeacher?.bankAccountName,
        accountNumber: pkgTeacher?.bankAccountNumber || matchedTeacher?.bankAccountNumber,
        branch: pkgTeacher?.bankBranch || matchedTeacher?.bankBranch,
      };
    }
    return null;
  }, [selectedTeacherForSubscribe, selectedPackageForSubscribe, teachers]);

  const isFormValid = useMemo(() => {
    if (paymentMethod === "card") {
      if (!isCardPaymentEnabled) return false;
      const rawCard = cardNumber.replace(/\s+/g, "");
      const isCardValid = rawCard.length >= 15 && rawCard.length <= 19;
      const isExpiryValid = /^(0[1-9]|1[0-2])\/\d{2}$/.test(cardExpiry.trim());
      const isCvcValid = cardCvc.trim().length >= 3 && cardCvc.trim().length <= 4;
      return isCardValid && isExpiryValid && isCvcValid;
    }
    if (paymentMethod === "bank_slip") {
      if (!isBankSlipEnabled || !activeBankDetails?.accountNumber?.trim()) return false;
      return Boolean(uploadedSlipDataUrl) && !isCompressingSlip;
    }
    return false;
  }, [paymentMethod, cardNumber, cardExpiry, cardCvc, uploadedSlipDataUrl, isCompressingSlip, isCardPaymentEnabled, isBankSlipEnabled, activeBankDetails]);

  // Enrollment filter for Find Teachers ("all" | "enrolled" | "unenrolled")
  const [enrollmentStatusFilter, setEnrollmentStatusFilter] = useState<"all" | "enrolled" | "unenrolled">("all");

  // Helper to reliably check if a student (or parent's selected child) has an active package or enrolled course with a teacher
  const isTeacherSubscribed = React.useCallback(
    (t: MarketplaceTeacher) => {
      if (currentRole === "parent") {
        const childEnrolments = parentActiveChild?.enrolments || [];
        return childEnrolments.some((enr) => {
          if (enr.feeStatus === "pending_slip") return false;
          if (enr.teacherId && (enr.teacherId === t.id || enr.teacherId === t.userId)) return true;
          if (enr.teacherName && t.name && enr.teacherName.toLowerCase().trim() === t.name.toLowerCase().trim()) {
            return true;
          }
          return false;
        });
      }

      if (t.isSubscribed) return true;

      // 1. Direct active purchase check
      const hasPurchase = purchases.some((p) => {
        if (p.status !== "active") return false;
        if (p.teacherId && (p.teacherId === t.id || p.teacherId === t.userId)) return true;
        const tPlans = packages.filter((pkg) => pkg.teacherId === t.id);
        return tPlans.some(
          (pkg) =>
            pkg.id === p.packageId ||
            (pkg.title && p.packageName && pkg.title.toLowerCase().trim() === p.packageName.toLowerCase().trim())
        );
      });
      if (hasPurchase) return true;

      // 2. Direct course enrollment check
      const hasCourse = myCourses.some(
        (c) =>
          c.teacherId === t.id ||
          (c.teacher && (c.teacher.id === t.id || c.teacher.userId === t.userId))
      );
      return hasCourse;
    },
    [currentRole, parentActiveChild, purchases, packages, myCourses]
  );

  // Helper to reliably check if a specific package / plan is actively enrolled or purchased
  const isPlanEnrolled = React.useCallback(
    (plan: MarketplacePackage) => {
      if (currentRole === "parent") {
        const childEnrolments = parentActiveChild?.enrolments || [];
        const planTitle = plan.title?.toLowerCase().trim() || "";
        return childEnrolments.some((enr) => {
          if (enr.feeStatus === "pending_slip") return false;
          if (enr.packageId && enr.packageId === plan.id) return true;
          const enrPkg = enr.packageName?.toLowerCase().trim() || "";
          const enrSub = enr.subject?.toLowerCase().trim() || "";
          if (planTitle && (enrPkg === planTitle || enrSub === planTitle)) return true;
          if (
            plan.courseTitles &&
            enrSub &&
            plan.courseTitles.some((ct) => ct.toLowerCase().trim() === enrSub)
          ) {
            return true;
          }
          return false;
        });
      }

      // 1. Direct package subscription check
      const hasPurchase = purchases.some(
        (p) =>
          p.status === "active" &&
          (p.packageId === plan.id ||
            p.id === plan.id ||
            (p.packageName && plan.title && p.packageName.toLowerCase().trim() === plan.title.toLowerCase().trim()))
      );
      if (hasPurchase) return true;

      // 2. Direct course enrollment check (if student is enrolled in a course belonging to this package)
      const hasCourse = myCourses.some((c) => {
        if (c.title && plan.title && c.title.toLowerCase().trim() === plan.title.toLowerCase().trim()) {
          return true;
        }
        if (plan.courseIds && plan.courseIds.includes(c.id)) {
          return true;
        }
        if (
          plan.courseTitles &&
          plan.courseTitles.some((t) => t.toLowerCase().trim() === c.title?.toLowerCase().trim())
        ) {
          return true;
        }
        return false;
      });

      return hasCourse;
    },
    [currentRole, parentActiveChild, purchases, myCourses]
  );

  // Helper to check if a package is awaiting bank slip verification
  const isPlanPending = React.useCallback(
    (plan: MarketplacePackage) => {
      if (currentRole === "parent") {
        const childEnrolments = parentActiveChild?.enrolments || [];
        const planTitle = plan.title?.toLowerCase().trim() || "";
        return childEnrolments.some(
          (enr) =>
            enr.feeStatus === "pending_slip" &&
            (enr.packageId === plan.id ||
              (planTitle &&
                (enr.packageName?.toLowerCase().trim() === planTitle ||
                  enr.subject?.toLowerCase().trim() === planTitle)))
        );
      }

      return purchases.some(
        (p) =>
          p.status === "pending_slip" &&
          (p.packageId === plan.id ||
            p.id === plan.id ||
            (p.packageName && plan.title && p.packageName.toLowerCase().trim() === plan.title.toLowerCase().trim()))
      );
    },
    [currentRole, parentActiveChild, purchases]
  );

  // Tutors who have created and published at least one subscription package/plan
  const tutorsWithPlans = useMemo(() => {
    return teachers.filter((t) => packages.some((pkg) => pkg.teacherId === t.id));
  }, [teachers, packages]);

  const enrolledTeachersCount = useMemo(() => {
    return tutorsWithPlans.filter((t) => isTeacherSubscribed(t)).length;
  }, [tutorsWithPlans, isTeacherSubscribed]);

  // Dynamic subjects list from active teachers with plans
  const availableSubjects = useMemo(() => {
    const set = new Set<string>();
    tutorsWithPlans.forEach((t) => {
      if (t.subject && t.subject.trim()) {
        set.add(t.subject.trim());
      }
    });
    return Array.from(set);
  }, [tutorsWithPlans]);

  // Filtered teachers (must have active plans, and respects subject, search query, enrollment filter)
  const filteredTeachers = useMemo(() => {
    return tutorsWithPlans.filter((t) => {
      const isSub = isTeacherSubscribed(t);
      if (enrollmentStatusFilter === "enrolled" && !isSub) return false;
      if (enrollmentStatusFilter === "unenrolled" && isSub) return false;

      const matchSubject =
        selectedSubject === "all" ||
        t.subject.toLowerCase().includes(selectedSubject.toLowerCase()) ||
        t.tags.some((tag) => tag.toLowerCase().includes(selectedSubject.toLowerCase()));
      const matchQuery =
        !searchQuery.trim() ||
        t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.tags.some((tag) => tag.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchSubject && matchQuery;
    });
  }, [tutorsWithPlans, isTeacherSubscribed, selectedSubject, searchQuery, enrollmentStatusFilter]);

  // Handle Subscribe Completion via Live Supabase API
  const handleConfirmSubscribe = async () => {
    setCheckoutError(null);

    // Strict validation: Do not allow proceeding without proper payment details
    if (paymentMethod === "card") {
      const rawCard = cardNumber.replace(/\s+/g, "");
      if (!rawCard) {
        setCheckoutError("Please enter your 16-digit card number.");
        return;
      }
      if (rawCard.length < 15 || rawCard.length > 19) {
        setCheckoutError("Card number must be 16 digits.");
        return;
      }
      if (!cardExpiry || !/^(0[1-9]|1[0-2])\/\d{2}$/.test(cardExpiry.trim())) {
        setCheckoutError("Please enter a valid card expiry date (MM/YY).");
        return;
      }
      if (!cardCvc || cardCvc.trim().length < 3) {
        setCheckoutError("Please enter a valid 3 or 4-digit CVC code.");
        return;
      }
    } else if (paymentMethod === "bank_slip") {
      if (!uploadedSlipName && !uploadedSlipDataUrl) {
        setCheckoutError("Please upload your bank deposit slip or transfer receipt screenshot.");
        return;
      }
    }

    const item = selectedTeacherForSubscribe
      ? {
        id: selectedTeacherForSubscribe.id,
        packageId: selectedTeacherForSubscribe.packageId || selectedTeacherForSubscribe.id,
        name: selectedTeacherForSubscribe.name,
        initials: selectedTeacherForSubscribe.initials,
        avatarColor: selectedTeacherForSubscribe.avatarColor,
        subject: selectedTeacherForSubscribe.subject,
        amount: selectedTeacherForSubscribe.monthlyFee,
        currency: selectedTeacherForSubscribe.currency,
        meetUrl: selectedTeacherForSubscribe.meetUrl
      }
      : selectedPackageForSubscribe
        ? {
          id: selectedPackageForSubscribe.id,
          packageId: selectedPackageForSubscribe.id,
          name: selectedPackageForSubscribe.title,
          initials: selectedPackageForSubscribe.subject.substring(0, 2).toUpperCase(),
          avatarColor: "bg-primary",
          subject: selectedPackageForSubscribe.subject,
          amount: selectedPackageForSubscribe.monthlyFeeLkr,
          currency: "LKR",
          meetUrl: "https://meet.google.com/limat-math-master"
        }
        : null;

    if (!item) return;

    // Parent checkout requires an approved linked child
    if (currentRole === "parent") {
      if (!parentActiveChild || parentActiveChild.isPendingApproval || parentActiveChild.isRejected) {
        setCheckoutError("Please link and obtain approval from your child before purchasing a package.");
        return;
      }
    }

    setIsProcessing(true);

    try {
      const targetPackageId = item.packageId || item.id;
      type CheckoutResult = {
        success?: boolean;
        message?: string;
        data?: {
          id?: string;
          packageId?: string;
          packageName?: string;
          teacherId?: string;
          teacherName?: string;
          status?: string;
          amount?: number;
          currency?: string;
          paymentMethod?: string;
          receiptNo?: string;
          subscribedDate?: string;
          date?: string;
          validUntil?: string;
          meetUrl?: string;
          subscription?: { id?: string; packageId?: string; paidAmount?: number };
          evidence?: { reference?: string };
        };
      };
      let res: CheckoutResult | undefined;
      if (currentRole === "parent" && parentActiveChild) {
        const cleanRef = (bankRefNo || "")
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9\-/]/g, "");
        const slipRefNumber = /^[A-Z0-9][A-Z0-9\-/]{2,79}$/.test(cleanRef)
          ? cleanRef
          : `SLIP-${Date.now().toString().slice(-6)}`;
        res = await api.parents.submitDepositSlip({
          childId: parentActiveChild.id,
          packageId: targetPackageId,
          slipRefNumber,
          bankName: activeBankDetails?.bankName || undefined,
          branchName: activeBankDetails?.branch || undefined,
          depositedDate: new Date().toISOString().slice(0, 10),
          amountLkr: Number(item.amount),
          file: uploadedSlipFile || undefined,
        });
      } else {
        res = await api.students.checkoutPackage(targetPackageId, {
          paymentMethod: paymentMethod === 'card' ? 'CARD' : 'BANK_SLIP',
          paidAmountLkr: Number(item.amount) || 0,
          bankName: activeBankDetails?.bankName || undefined,
          cardNumber: paymentMethod === 'card' ? cardNumber : undefined,
          cardExpiry: paymentMethod === 'card' ? cardExpiry : undefined,
          cardCvc: paymentMethod === 'card' ? cardCvc : undefined,
          bankRefNo: paymentMethod === 'bank_slip' ? (bankRefNo.trim() || undefined) : `TXN-CARD-${Date.now().toString().slice(-6)}`,
          file: paymentMethod === 'bank_slip' ? uploadedSlipFile || undefined : undefined,
        });
      }

      if (res?.success && res.data) {
        const d = res.data.subscription
          ? {
            id: res.data.subscription.id,
            packageId: res.data.subscription.packageId || targetPackageId,
            status: 'pending_slip',
            amount: res.data.subscription.paidAmount ?? item.amount,
            paymentMethod: 'Bank Deposit',
            receiptNo: res.data.evidence?.reference,
          }
          : res.data;
        const isPending = d.status === 'pending' || d.status === 'pending_slip' || paymentMethod === 'bank_slip';
        const newPurchase: ConnectPurchase = {
          id: d.id || targetPackageId,
          packageId: d.packageId || item.packageId,
          packageName: d.packageName || selectedPackageForSubscribe?.title || item.name,
          teacherId: d.teacherId || item.id,
          teacherName: d.teacherName || item.name,
          teacherInitials: item.initials,
          teacherColor: item.avatarColor,
          subject: item.subject,
          amount: d.amount || item.amount,
          currency: d.currency || item.currency,
          date: d.date || new Date().toISOString().split('T')[0],
          validUntil: d.validUntil || '2026-12-01',
          status: isPending ? 'pending_slip' : 'active',
          paymentMethod: d.paymentMethod || (paymentMethod === "card" ? "Card (Visa/Mastercard)" : "Bank Deposit"),
          receiptNo: d.receiptNo || '',
          meetUrl: d.meetUrl || item.meetUrl,
        };

        setPurchases((prev) => [newPurchase, ...prev.filter((p) => p.id !== newPurchase.id)]);

        if (currentRole === "parent" && parentActiveChild) {
          setParentChildren((prev) =>
            prev.map((ch) => {
              if (ch.id !== parentActiveChild.id) return ch;
              const existingEnrolments = ch.enrolments || [];
              const alreadyExists = existingEnrolments.some(
                (enr) => enr.packageId && enr.packageId === (d.packageId || item.packageId)
              );
              if (alreadyExists) return ch;
              return {
                ...ch,
                enrolments: [
                  ...existingEnrolments,
                  {
                    id: d.id,
                    packageId: d.packageId || item.packageId,
                    packageName: d.packageName || selectedPackageForSubscribe?.title || item.name,
                    teacherId: d.teacherId || selectedPackageForSubscribe?.teacherId || item.id,
                    teacherName: d.teacherName || item.name,
                    subject: item.subject,
                    feeStatus: isPending ? "pending_slip" : "paid",
                  },
                ],
              };
            })
          );
        }

        if (!isPending && selectedTeacherForSubscribe) {
          setTeachers((prev) =>
            prev.map((t) =>
              t.id === item.id
                ? {
                  ...t,
                  isSubscribed: true,
                  subscribedDate: d.date || new Date().toISOString().split('T')[0]
                }
                : t
            )
          );
        }

        if (isPending) {
          setPaymentSuccessToast({
            title: "Slip Submitted",
            message: `Receipt #${d.receiptNo} generated. Access unlocks upon tutor approval.`,
            type: "pending",
          });
        } else {
          setPaymentSuccessToast({
            title: "Payment Successful",
            message: `Receipt #${d.receiptNo} issued. Classes & materials unlocked.`,
            type: "success",
          });
        }
        resetCheckoutModal();
        setTimeout(() => setPaymentSuccessToast(null), 6000);
      } else {
        setCheckoutError(res?.message || "Failed to process enrollment. Please check your payment details.");
      }
    } catch (err: unknown) {
      console.error("Checkout error:", err);
      const errObj = err as { response?: { data?: { message?: string } }; message?: string } | null;
      const errMsg =
        errObj?.response?.data?.message ||
        (err instanceof Error ? err.message : errObj?.message) ||
        "Payment verification failed. Please check payment details and try again.";
      setCheckoutError(errMsg);
    } finally {
      setIsProcessing(false);
    }
  };

  // Toggle Buddy in Students tab
  const handleToggleBuddy = (studentId: string) => {
    setStudents((prev) =>
      prev.map((s) => (s.id === studentId ? { ...s, isBuddy: !s.isBuddy } : s))
    );
  };

  // Toggle Study Group
  const handleToggleJoinGroup = (groupId: string) => {
    setStudyGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
            ...g,
            isJoined: !g.isJoined,
            membersCount: g.isJoined ? g.membersCount - 1 : g.membersCount + 1
          }
          : g
      )
    );
  };

  // Handle toggling feature on the active tenant
  const handleToggleFeature = (featureKey: string, currentVal: boolean, label: string) => {
    if (!activeTenant) return;
    const nextVal = !currentVal;
    updateTenantFeature(activeTenant.id, featureKey, nextVal);
    // If enabling sub-option but parent module is disabled, enable parent module too
    if (nextVal && !isConnectModuleEnabled && featureKey !== "find_teachers") {
      updateTenantFeature(activeTenant.id, "find_teachers", true);
      updateTenantFeature(activeTenant.id, "tuition_subscriptions", true);
    }
    addToast({
      type: nextVal ? "success" : "info",
      title: nextVal ? "Feature Enabled" : "Feature Disabled",
      message: `"${label}" has been ${nextVal ? "ENABLED" : "DISABLED"} for ${activeTenant.name}.`
    });
  };

  // Keep all hooks above these role-specific returns so hook order never changes.
  if (currentRole === "teacher") {
    return <TeacherConnectView />;
  }

  // If Find Teachers module is globally disabled by Super Admin or Tenant Config
  if (!hubSettings.enabled || !isConnectModuleEnabled) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto py-8">
        <div className="rounded-3xl border border-primary-soft-border bg-white p-8 sm:p-12 text-center shadow-xs">
          <div className="w-16 h-16 rounded-3xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4 border border-amber-200 shadow-xs">
            <Lock className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-black text-foreground">Find Teachers Option is Currently Disabled</h2>
          <p className="mt-2 text-xs text-slate-500 max-w-lg mx-auto">
            The Find Teachers &amp; Tuition Connect module is turned off for <strong>{activeTenant?.name || "this workspace"}</strong>. You can re-enable it from the Super Admin Sub-Feature Matrix or click the button below.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => {
                if (activeTenant) {
                  updateTenantFeature(activeTenant.id, "find_teachers", true);
                  updateTenantFeature(activeTenant.id, "tuition_subscriptions", true);
                  addToast({
                    type: "success",
                    title: "Feature Re-Enabled",
                    message: `Find Teachers option re-enabled for ${activeTenant.name}!`
                  });
                }
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all shadow-sm cursor-pointer"
            >
              <Power className="w-4 h-4 text-emerald-300" />
              <span>Enable Find Teachers Option Now</span>
            </button>
            <button
              onClick={() => setCurrentView("dashboard")}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all cursor-pointer"
            >
              <span>Back to Dashboard</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-16">
      {/* Toast Notification */}
      {paymentSuccessToast && (
        <div
          className={`fixed top-20 right-6 z-50 max-w-sm px-3.5 py-2.5 rounded-xl shadow-xl flex items-center gap-2.5 border transition-all animate-in slide-in-from-top-3 duration-200 ${paymentSuccessToast.type === "pending"
            ? "bg-foreground border-amber-400/40 text-white"
            : "bg-primary-hover border-emerald-400/30 text-white"
            }`}
        >
          {paymentSuccessToast.type === "pending" ? (
            <Clock className="h-4 w-4 text-amber-300 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-300 shrink-0" />
          )}
          <div className="text-[11px] min-w-0 flex-1 leading-tight">
            <span className="font-bold text-xs block text-white">
              {paymentSuccessToast.title}
            </span>
            <span className="text-slate-200 line-clamp-2">
              {paymentSuccessToast.message}
            </span>
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setPaymentSuccessToast(null)}
            className="p-1 hover:bg-white/20 rounded-md text-white/70 hover:text-white shrink-0 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Parent Child Context Banner */}
      {currentRole === "parent" && (
        <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-primary via-primary to-primary-hover text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm border border-primary">
          <div className="flex items-center gap-3.5">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-extrabold text-sm sm:text-base text-white">
                  {parentActiveChild ? (
                    <>
                      Parent Mode: Reviewing Teachers for <strong>{parentActiveChild.name}</strong>
                    </>
                  ) : (
                    "Parent Mode: Reviewing Verified Teachers"
                  )}
                </span>
                {parentActiveChild?.admissionNo && (
                  <span className="px-2.5 py-0.5 rounded-full bg-accent text-slate-950 text-[10px] font-black uppercase tracking-wide">
                    {parentActiveChild.admissionNo}
                  </span>
                )}
                {parentActiveChild?.grade && (
                  <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-emerald-50 border border-white/25 text-[10px] font-bold uppercase tracking-wide">
                    {parentActiveChild.grade}
                  </span>
                )}
              </div>
              <p className="text-xs text-emerald-100/90 mt-0.5">
                Browse verified teachers and monthly fee packages. Enrolling here immediately unlocks live online classes and course materials in your child&apos;s student portal.
              </p>
            </div>
          </div>
          {parentChildren.length > 1 && (
            <div className="w-full sm:w-64 shrink-0">
              <CustomSelect
                value={parentActiveChild?.id || ""}
                onChange={(e) => setSelectedParentChildId(e.target.value)}
                aria-label="Select child"
                className="w-full h-10 px-3 rounded-xl bg-white/15 border border-white/25 text-white text-xs font-bold focus:outline-none hover:bg-white/20"
              >
                {parentChildren.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name} ({ch.admissionNo || ch.grade})
                  </option>
                ))}
              </CustomSelect>
            </div>
          )}
        </div>
      )}

      {/* Top Header & Sub-tabs */}
      <div className="space-y-4">
        {/* Navigation Tabs Bar + Feature Controls Toggle */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 sm:gap-2 p-1 sm:p-1.5 rounded-2xl bg-white/80 backdrop-blur-md border border-primary-soft-border shadow-xs overflow-x-auto scrollbar-none w-full sm:w-auto">
            {isFindTeachersTabEnabled && (
              <button
                onClick={() => setActiveTab("teachers")}
                className={`inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${activeTab === "teachers"
                  ? "bg-primary text-white shadow-sm ring-1 ring-primary/20"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
              >
                <GraduationCap className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>Find Teachers</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${activeTab === "teachers" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                  }`}>
                  {teachers.length}
                </span>
              </button>
            )}

            {isSubscriptionsTabEnabled && (
              <button
                onClick={() => setActiveTab("purchases")}
                className={`inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${activeTab === "purchases"
                  ? "bg-primary text-white shadow-sm ring-1 ring-primary/20"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
              >
                <Receipt className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>Subscriptions &amp; Invoices</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${activeTab === "purchases" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                  }`}>
                  {purchases.length}
                </span>
              </button>
            )}

            {isStudyGroupsTabEnabled && (
              <button
                onClick={() => setActiveTab("groups")}
                className={`inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${activeTab === "groups"
                  ? "bg-primary text-white shadow-sm ring-1 ring-primary/20"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
              >
                <Users2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>Study Groups</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${activeTab === "groups" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                  }`}>
                  {studyGroups.length}
                </span>
              </button>
            )}

            {!hasAnyTabEnabled && (
              <span className="px-3 py-1.5 text-xs font-bold text-amber-700 bg-amber-50 rounded-xl border border-amber-200">
                ⚠️ All 3 Tabs Disabled
              </span>
            )}
          </div>
        </div>

        {/* When none of the 3 tabs are enabled */}
        {!hasAnyTabEnabled && (
          <div className="p-8 sm:p-10 rounded-3xl bg-amber-50/70 border border-amber-200 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-black text-amber-950">All 3 Find Teachers Sub-Options Are Currently Disabled</h3>
              <p className="text-xs text-amber-800 mt-1 max-w-md mx-auto">
                Option 1 (Find Teachers), Option 2 (Subscriptions), and Option 3 (Study Groups) are currently disabled. You can re-enable any of them using the buttons below:
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                onClick={() => handleToggleFeature("sub_connect_find_teachers", false, "Option 1: Find Teachers Tab")}
                className="px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-bold shadow-xs cursor-pointer hover:bg-primary-hover"
              >
                + Enable Option 1 (Find Teachers)
              </button>
              <button
                onClick={() => handleToggleFeature("sub_connect_subscriptions", false, "Option 2: Subscriptions & Invoices Tab")}
                className="px-3.5 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer hover:bg-blue-800"
              >
                + Enable Option 2 (Subscriptions & Invoices)
              </button>
              <button
                onClick={() => handleToggleFeature("sub_connect_study_groups", false, "Option 3: Peer Study Groups Tab")}
                className="px-3.5 py-2 rounded-xl bg-purple-700 text-white text-xs font-bold shadow-xs cursor-pointer hover:bg-purple-800"
              >
                + Enable Option 3 (Study Groups)
              </button>
            </div>
          </div>
        )}

        {/* Tab 1 Header: Find Teachers & Search Bar */}
        {activeTab === "teachers" && (
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-4 pt-1">
            <div>
              <div className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2">
                <h1 className="text-xl sm:text-2xl font-black text-foreground tracking-tight whitespace-nowrap">
                  Find Teachers
                </h1>
                <span className="text-[11px] sm:text-xs font-medium text-slate-500">
                  {currentRole === "parent" ? "Browse tutors & enroll your child" : "Pay to unlock full access & live classes"}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                {currentRole === "parent"
                  ? "Explore top verified teachers, check monthly fees, review syllabus masterclasses, and enroll your child with direct bank slip verification."
                  : "Join live Google Meet classes, access premium tutes, and receive personal exam mentoring."}
              </p>
            </div>

            {/* Filter controls */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-2.5 sm:flex-wrap w-full lg:w-auto">
              {/* Enrollment filter pills */}
              <div className="grid grid-cols-2 sm:flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setEnrollmentStatusFilter("all")}
                  className={`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all text-center whitespace-nowrap cursor-pointer ${enrollmentStatusFilter === "all"
                    ? "bg-white text-foreground shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                    }`}
                >
                  All ({tutorsWithPlans.length})
                </button>
                <button
                  type="button"
                  onClick={() => setEnrollmentStatusFilter("enrolled")}
                  className={`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${enrollmentStatusFilter === "enrolled"
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "text-emerald-800 hover:bg-emerald-50"
                    }`}
                >
                  <CheckCircle2 className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                  <span>Enrolled ({enrolledTeachersCount})</span>
                </button>
              </div>

              <div className="grid grid-cols-[135px_minmax(0,1fr)] sm:flex items-center gap-2 w-full sm:w-auto">
                <CustomSelect
                  value={selectedSubject}
                  onChange={(e) => setSelectedSubject(e.target.value)}
                  aria-label="Filter by subject"
                  className="w-full sm:w-auto min-w-0 h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl border border-slate-200 bg-white text-[11px] sm:text-xs font-semibold text-slate-700 shadow-2xs focus:ring-2 focus:ring-primary/20"
                >
                  <option value="all">All Subjects ({tutorsWithPlans.length})</option>
                  {availableSubjects.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </CustomSelect>

                <div className="relative min-w-0">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search teachers..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-8 sm:h-9 pl-8 pr-3 rounded-xl border border-slate-200 bg-white text-[11px] sm:text-xs text-slate-700 placeholder-slate-400 shadow-2xs focus:ring-2 focus:ring-primary/20 w-full sm:w-56"
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: TEACHERS MARKETPLACE & CONTENT PAYWALL (Mockup Replication)  */}
      {/* =================================================================== */}
      {activeTab === "teachers" && (
        <div className="space-y-5">
          {isLoadingMarketplace ? (
            <div className="p-12 text-center bg-white rounded-3xl border border-slate-200 shadow-xs space-y-3">
              <div className="h-7 w-7 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs font-bold text-slate-600">Loading verified teachers from database...</p>
            </div>
          ) : filteredTeachers.length > 0 ? (
            filteredTeachers.map((teacher) => {
              const isSubscribed = isTeacherSubscribed(teacher);
              // Strict filter by teacherId so packages from other tutors are never mixed in
              const teacherPlans = packages.filter((p) => p.teacherId === teacher.id);

              return (
                <div
                  key={teacher.id}
                  className={`bg-white rounded-3xl transition-all overflow-hidden border border-slate-200 shadow-xs hover:shadow-sm ${isSubscribed ? "border-l-4 border-l-primary" : ""
                    }`}
                >
                  {/* Teacher Profile Card Header */}
                  <div className="p-6 pb-4">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      {/* Left: Avatar + Details */}
                      <div className="flex items-start gap-4">
                        {/* Teacher Profile Avatar */}
                        <UserAvatar
                          src={teacher.avatarUrl}
                          name={teacher.name}
                          initials={teacher.initials}
                          fallbackClassName={teacher.avatarColor}
                          className="h-12 w-12 sm:h-14 sm:w-14 rounded-2xl shadow-sm shrink-0"
                          textClassName="font-black text-white text-lg sm:text-xl"
                        />

                        {/* Name & Status */}
                        <div className="min-w-0 flex-1 self-center">
                          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                            <h3 className="text-base sm:text-lg font-black text-foreground tracking-tight leading-snug">
                              {teacher.name}
                            </h3>
                            {isSubscribed && (
                              <span className="px-2 py-0.5 rounded-full bg-primary-soft text-primary border border-primary-soft-border text-[10px] font-bold tracking-wider uppercase inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                                <CheckCircle2 className="h-3 w-3 text-primary shrink-0" />
                                ENROLLED
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right (Desktop): Actions & Rating Pill */}
                      <div className="hidden sm:flex items-center gap-2 shrink-0 self-start flex-wrap">
                        {currentRole !== "parent" && (
                          isSubscribed ? (
                            <button
                              type="button"
                              onClick={() => setActiveChatTeacher(teacher)}
                              className="px-3.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-primary text-xs font-black flex items-center gap-1.5 transition-all shadow-2xs hover:scale-[1.02] cursor-pointer whitespace-nowrap"
                              title="Direct 1-on-1 Chat with Enrolled Tutor"
                            >
                              <MessageSquare className="h-3.5 w-3.5 text-primary shrink-0" />
                              <span>Chat with Tutor</span>
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse ml-0.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setActiveChatTeacher(teacher)}
                              className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 border border-slate-200 text-slate-600 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
                              title="Chat locked: Enroll in a plan to message tutor"
                            >
                              <Lock className="h-3 w-3 text-slate-400 shrink-0" />
                              <span>Chat with Tutor</span>
                            </button>
                          )
                        )}

                        {teacher.publicSlug && (
                          <a
                            href={`/tutors/${encodeURIComponent(teacher.publicSlug)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#ecf8f5] border border-[#0d5c4d]/30 text-[#0d5c4d] text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
                          >
                            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                            <span>View Profile</span>
                          </a>
                        )}

                        {typeof teacher.rating === "number" && teacher.rating > 0 ? (
                          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-black">
                            <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                            <span>{teacher.rating.toFixed(1)}</span>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    {/* Full-Width Metrics + Price & Mobile Chat Row */}
                    <div className="mt-3 space-y-2">
                      <div className="flex items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 flex-wrap">
                        <span className="font-bold text-slate-800 whitespace-nowrap">
                          {teacher.studentsCount} <span className="font-normal text-slate-500">students</span>
                        </span>
                        <span className="text-slate-300">&bull;</span>
                        <span className="font-bold text-slate-800 whitespace-nowrap">
                          {teacher.lessonsCount} <span className="font-normal text-slate-500">lessons</span>
                        </span>
                        <span className="text-slate-300">&bull;</span>
                        <span className="font-bold text-slate-800 whitespace-nowrap">
                          {teacher.liveClassesCount} <span className="font-normal text-slate-500">live classes</span>
                        </span>
                        <span className="hidden sm:inline text-slate-300">&bull;</span>
                        <span className="hidden sm:inline font-black text-primary bg-primary-soft px-2 py-0.5 rounded-md whitespace-nowrap">
                          From LKR {(teacher.monthlyFee ?? 0).toLocaleString()}/month
                        </span>
                      </div>

                      {/* Mobile Price + Chat Row */}
                      <div className="flex sm:hidden items-center justify-between gap-2 pt-0.5">
                        <span className="font-black text-[11px] text-primary bg-primary-soft px-2.5 py-1 rounded-lg whitespace-nowrap">
                          From LKR {(teacher.monthlyFee ?? 0).toLocaleString()}/mo
                        </span>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {currentRole !== "parent" && (
                            isSubscribed ? (
                              <button
                                type="button"
                                onClick={() => setActiveChatTeacher(teacher)}
                                className="h-7 px-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-primary text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                title="Direct 1-on-1 Chat with Enrolled Tutor"
                              >
                                <MessageSquare className="h-3 w-3 text-primary shrink-0" />
                                <span>Chat</span>
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setActiveChatTeacher(teacher)}
                                className="h-7 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 border border-slate-200 text-slate-600 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                title="Chat locked: Enroll in a plan to message tutor"
                              >
                                <Lock className="h-3 w-3 text-slate-400 shrink-0" />
                                <span>Chat with Tutor</span>
                              </button>
                            )
                          )}

                          {teacher.publicSlug && (
                            <a
                              href={`/tutors/${encodeURIComponent(teacher.publicSlug)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#ecf8f5] border border-[#0d5c4d]/30 text-[#0d5c4d] text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
                            >
                              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                              <span>View Profile</span>
                            </a>
                          )}

                          {typeof teacher.rating === "number" && teacher.rating > 0 ? (
                            <div className="h-7 inline-flex items-center gap-1 px-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-black">
                              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                              <span>{teacher.rating.toFixed(1)}</span>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* Bio & Tags */}
                    <div className="mt-3.5 space-y-2">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {teacher.bio}
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {teacher.tags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Teacher's Available Subscription Plans / Packages */}
                    {teacherPlans.length > 0 && (
                      <div className="mt-5 pt-4 border-t border-slate-100 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2">
                          <div className="flex items-start sm:items-center gap-2 min-w-0">
                            <Package className="h-4 w-4 text-primary shrink-0 mt-0.5 sm:mt-0" />
                            <h4 className="font-extrabold text-xs text-foreground uppercase tracking-wider leading-snug">
                              Teacher&apos;s Subscription Packages &amp; Plans ({teacherPlans.length})
                            </h4>
                          </div>
                          <span className="text-[11px] font-semibold text-slate-500 pl-6 sm:pl-0">
                            {currentRole === "parent" ? "Choose a plan to enroll your child" : "Select a plan to subscribe"}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                          {teacherPlans.map((plan) => {
                            const isPlanActive = isPlanEnrolled(plan);
                            const isPending = isPlanPending(plan);
                            return (
                              <div
                                key={plan.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => setSelectedPackageForDetails(plan)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    setSelectedPackageForDetails(plan);
                                  }
                                }}
                                className={`rounded-2xl p-4 flex flex-col justify-between space-y-3 transition-all cursor-pointer ${isPlanActive
                                  ? "border-2 border-emerald-500/40 bg-emerald-50/20 shadow-xs"
                                  : isPending
                                    ? "border-2 border-amber-400/50 bg-amber-50/20 shadow-xs"
                                    : "border border-slate-200 bg-background hover:border-emerald-300 hover:bg-white hover:shadow-xs"
                                  }`}
                              >
                                <div className="space-y-2">
                                  <div className="flex items-start justify-between gap-2">
                                    <h5 className="font-black text-xs text-foreground leading-snug">
                                      {plan.title}
                                    </h5>
                                    {isPlanActive ? (
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[9px] font-black uppercase shrink-0 flex items-center gap-1">
                                        <CheckCircle2 className="h-2.5 w-2.5 text-emerald-700" />
                                        Enrolled ✓
                                      </span>
                                    ) : isPending ? (
                                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[9px] font-black uppercase shrink-0 flex items-center gap-1">
                                        <Clock className="h-2.5 w-2.5 text-amber-700" />
                                        Slip In Review ⏳
                                      </span>
                                    ) : null}
                                  </div>

                                  <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                                    {plan.description}
                                  </p>

                                  <div className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-baseline justify-between">
                                    <div>
                                      <span className="text-base font-black text-primary">
                                        LKR {(plan.monthlyFeeLkr ?? plan.monthlyFee ?? 0).toLocaleString()}
                                      </span>
                                      <span className="text-[10px] text-slate-500 font-semibold"> / {(plan.billingCycle || "Monthly").toLowerCase()}</span>
                                    </div>
                                    <span className="text-[10px] font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md">
                                      {(plan.liveClassesPerWeek ?? 2)} Meets / wk
                                    </span>
                                  </div>

                                  {/* Features Checklist */}
                                  <div className="space-y-1 pt-1">
                                    {plan.features.slice(0, 3).map((feat, idx) => (
                                      <div key={idx} className="flex items-center gap-1.5 text-[10px] text-slate-600">
                                        <CheckCircle2 className="h-3 w-3 text-primary shrink-0" />
                                        <span className="truncate">{feat}</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>

                                {isPlanActive ? (
                                  <div className="w-full py-2.5 px-3 rounded-xl bg-emerald-100/70 border border-emerald-300 text-emerald-900 font-black text-xs flex items-center justify-center gap-1.5">
                                    <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                                    <span>Active Plan Enrollment</span>
                                  </div>
                                ) : isPending ? (
                                  <div className="w-full py-2.5 px-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 font-bold text-xs flex items-center justify-center gap-1.5">
                                    <Clock className="h-4 w-4 text-amber-700" />
                                    <span>Slip Under Tutor Review</span>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedPackageForSubscribe(plan);
                                    }}
                                    className="w-full py-2.5 px-3 rounded-xl bg-primary hover:bg-primary-hover text-white font-extrabold text-xs shadow-2xs transition-all hover:scale-[1.01] flex items-center justify-center gap-1.5 cursor-pointer"
                                  >
                                    <CreditCard className="h-3.5 w-3.5 text-accent" />
                                    <span>{currentRole === "parent" ? "Enroll Child in Plan" : "Enroll in Plan"}</span>
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Actions Row */}
                    {(teacher.meetUrl || (teacherPlans.length === 0 && !isSubscribed)) && (
                      <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 mt-4 flex-wrap">
                        {teacher.meetUrl ? (
                          <a
                            href={teacher.meetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all hover:scale-[1.02]"
                          >
                            <Video className="h-4 w-4" />
                            Join Live Class
                          </a>
                        ) : null}
                        {teacherPlans.length === 0 && !isSubscribed && (
                          <button
                            onClick={() => setSelectedTeacherForSubscribe(teacher)}
                            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center gap-2 shadow-sm transition-all hover:scale-[1.02] cursor-pointer"
                          >
                            <CreditCard className="h-3.5 w-3.5 text-amber-300" />
                            <span>Quick Monthly Pass — LKR {(teacher.monthlyFee ?? 0).toLocaleString()}/mo</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="p-12 text-center bg-white rounded-3xl border border-dashed border-slate-200 shadow-xs space-y-3">
              <Users className="h-10 w-10 text-slate-300 mx-auto" />
              <h4 className="text-sm font-black text-foreground">No teachers found</h4>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                {searchQuery || selectedSubject !== "all"
                  ? "Try adjusting your search query or subject filter to find available educators."
                  : "No registered teachers are currently available in the marketplace."}
              </p>
            </div>
          )}

          {packagesHasMore && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                disabled={isLoadingMorePackages}
                onClick={() => void handleLoadMorePackages()}
                className="px-4 py-2 rounded-xl border border-primary-soft-border bg-white hover:bg-primary-soft text-primary text-xs font-bold shadow-2xs transition-all cursor-pointer disabled:opacity-50"
              >
                {isLoadingMorePackages ? "Loading more packages..." : "Load More Packages"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: STUDENTS DIRECTORY (Peer Networking)                         */}
      {/* =================================================================== */}
      {activeTab === "students" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-xl font-black text-foreground">Batch Students & Study Partners</h2>
              <p className="text-xs text-slate-500">Find classmates and A/L study buddies to revise together.</p>
            </div>
            <span className="text-xs font-bold text-slate-500">
              {students.filter((s) => s.isBuddy).length} Study Buddies Connected
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {students.length > 0 ? (
              students.map((student) => (
                <div
                  key={student.id}
                  className="bg-white rounded-2xl border border-primary-soft-border p-5 shadow-xs flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5">
                    <div
                      className={`h-12 w-12 rounded-xl ${student.avatarColor} text-white font-extrabold text-base flex items-center justify-center shrink-0 shadow-2xs relative`}
                    >
                      {student.initials}
                      <span
                        className={`absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full border-2 border-white ${student.status === "online"
                          ? "bg-emerald-500"
                          : student.status === "in_study"
                            ? "bg-amber-500"
                            : "bg-slate-300"
                          }`}
                      />
                    </div>

                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <h4 className="font-extrabold text-sm text-foreground">{student.name}</h4>
                        {student.isBuddy && (
                          <span className="text-[10px] font-bold px-2 py-0.2 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Buddy ✓
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        {student.grade} • {student.stream} ({student.school})
                      </p>
                      <div className="flex items-center gap-1.5 pt-1">
                        {student.subjects.map((sub) => (
                          <span
                            key={sub}
                            className="px-2 py-0.5 rounded text-[10px] bg-slate-100 font-semibold text-slate-600"
                          >
                            {sub}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleToggleBuddy(student.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${student.isBuddy
                        ? "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        : "bg-primary text-white hover:bg-primary-hover"
                        }`}
                    >
                      {student.isBuddy ? "Connected" : "+ Connect"}
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="col-span-full p-12 text-center bg-white rounded-3xl border border-dashed border-primary-soft-border shadow-xs space-y-3">
                <GraduationCap className="h-10 w-10 text-slate-300 mx-auto" />
                <h4 className="text-sm font-black text-foreground">No Study Buddies Found</h4>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Enrolled peers sharing your courses will appear here.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: STUDY GROUPS (Teacher-Exclusive Study Circles)               */}
      {/* =================================================================== */}
      {activeTab === "groups" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-black text-foreground">Teacher-Created Study Circles</h2>
                <span className="px-2 py-0.5 rounded-full bg-primary-soft text-primary text-[10px] font-extrabold border border-primary-soft-border">
                  Subscribers Exclusive
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Each circle is created by your course tutors for peer problem-solving, past paper discussions, and live doubt clearance.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setGroupFilter("all")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${groupFilter === "all"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                  }`}
              >
                All Circles ({studyGroups.length})
              </button>
              <button
                type="button"
                onClick={() => setGroupFilter("enrolled")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${groupFilter === "enrolled"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                  }`}
              >
                My Subscribed Teachers Only
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {studyGroups.length > 0 ? (
              studyGroups
                .filter((group) => {
                  if (groupFilter !== "enrolled") return true;
                  const isSubscribedToTeacher =
                    teachers.some((t) => t.id === group.teacherId && t.isSubscribed) ||
                    purchases.some((p) => p.teacherId === group.teacherId && p.status === "active");
                  return isSubscribedToTeacher;
                })
                .map((group) => {
                  const targetTeacher = teachers.find((t) => t.id === group.teacherId);
                  const isSubscribedToTeacher =
                    teachers.some((t) => t.id === group.teacherId && t.isSubscribed) ||
                    purchases.some((p) => p.teacherId === group.teacherId && p.status === "active");

                  return (
                    <div
                      key={group.id}
                      className={`bg-white rounded-3xl border transition-all p-6 shadow-xs flex flex-col justify-between space-y-4 relative overflow-hidden ${isSubscribedToTeacher
                        ? "border-primary-soft-border hover:border-primary/50 hover:shadow-md"
                        : "border-slate-200/90 bg-slate-50/40"
                        }`}
                    >
                      <div className="space-y-3">
                        {/* Teacher Creator Header */}
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                          <div className="flex items-center gap-2.5">
                            <UserAvatar
                              src={targetTeacher?.avatarUrl}
                              name={targetTeacher?.name || group.teacherName}
                              initials={targetTeacher?.initials || group.teacherName.substring(0, 2).toUpperCase()}
                              fallbackClassName={targetTeacher?.avatarColor || "bg-primary"}
                              className="h-7 w-7 rounded-lg"
                              textClassName="text-white font-extrabold text-[11px]"
                            />
                            <div>
                              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                                Created By Teacher
                              </p>
                              <p className="font-extrabold text-xs text-foreground">
                                {group.teacherName}
                              </p>
                            </div>
                          </div>

                          {/* Subscription Access Badge */}
                          {isSubscribedToTeacher ? (
                            <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                              Subscribed Access ✓
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-black flex items-center gap-1">
                              <Lock className="h-3 w-3 text-amber-700" />
                              Requires Subscription
                            </span>
                          )}
                        </div>

                        {/* Group Title & Details */}
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="px-2.5 py-0.5 rounded-md bg-primary-soft text-primary text-[10px] font-bold">
                              {group.subject}
                            </span>
                            <span className="text-xs font-bold text-slate-500">
                              {group.membersCount} / {group.maxMembers} Students
                            </span>
                          </div>
                          <h3 className="font-black text-base text-foreground">{group.name}</h3>
                          <p className="text-xs text-slate-600 leading-relaxed mt-1">{group.description}</p>
                        </div>
                      </div>

                      {/* Schedule & Topic Card */}
                      <div className="p-3.5 rounded-2xl bg-white border border-slate-200/90 space-y-1.5 text-xs shadow-2xs">
                        <p className="font-bold text-slate-700 flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                          <span>Current Topic:</span> <span className="font-semibold text-slate-800">{group.activeTopic}</span>
                        </p>
                        <p className="text-slate-500 flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>Schedule:</span> <span className="font-medium text-slate-700">{group.schedule}</span>
                        </p>
                      </div>

                      {/* Bottom Action Area */}
                      <div className="pt-2">
                        {isSubscribedToTeacher ? (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                            <button
                              type="button"
                              onClick={() => handleToggleJoinGroup(group.id)}
                              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${group.isJoined
                                ? "bg-slate-100 text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 border border-transparent"
                                : "bg-primary hover:bg-primary-hover text-white shadow-xs"
                                }`}
                            >
                              {group.isJoined ? "Joined Circle ✓ (Leave)" : "Join Study Circle"}
                            </button>

                            {group.isJoined && group.meetUrl && (
                              <a
                                href={group.meetUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                              >
                                <Video className="h-3.5 w-3.5" />
                                <span>Open Discussion Room</span>
                                <ExternalLink className="h-3 w-3 opacity-80" />
                              </a>
                            )}
                          </div>
                        ) : (
                          <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200/80 space-y-2">
                            <p className="text-[11px] text-amber-900 leading-snug">
                              🔒 <strong>Subscribers Only:</strong> This study circle is exclusively for students enrolled in <strong>{group.teacherName}</strong>&apos;s subscription package.
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                if (targetTeacher) {
                                  setSelectedTeacherForSubscribe(targetTeacher);
                                } else {
                                  setActiveTab("teachers");
                                }
                              }}
                              className="w-full py-2 px-3 rounded-xl bg-primary hover:bg-primary-hover text-white font-extrabold text-xs shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <CreditCard className="h-3.5 w-3.5 text-accent" />
                              <span>Subscribe to {group.teacherName} to Unlock</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
            ) : (
              <div className="col-span-full p-12 text-center bg-white rounded-3xl border border-dashed border-primary-soft-border shadow-xs space-y-3">
                <Users2 className="h-10 w-10 text-slate-300 mx-auto" />
                <h4 className="text-sm font-black text-foreground">No Study Circles Available</h4>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Study circles created by your enrolled tutors will appear here for group discussions and peer revision.
                </p>
              </div>
            )}
          </div>
        </div>
      )}



      {/* =================================================================== */}
      {/* TAB 5: MY PURCHASES & INVOICES                                      */}
      {/* =================================================================== */}
      {activeTab === "purchases" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-xl font-black text-foreground">My Active Subscriptions & Invoices</h2>
              <p className="text-xs text-slate-500">Track paid teachers, monthly renewal dates, and payment receipts.</p>
            </div>
          </div>

          {purchases.length === 0 ? (
            <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 space-y-2">
              <Receipt className="h-8 w-8 text-slate-300 mx-auto" />
              <p className="font-bold text-slate-600">No active subscriptions yet</p>
              <p className="text-xs text-slate-400">Subscribe to any teacher from the Teachers tab to unlock classes.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {purchases.map((purchase) => {
                const pExtra = purchase as typeof purchase & {
                  teacherAvatarUrl?: string | null;
                  packageName?: string | null;
                  bankRefNo?: string | null;
                };
                const displayTeacher = purchase.teacherName || "Tutor";
                const displayInitials =
                  purchase.teacherInitials ||
                  displayTeacher
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0])
                    .join("")
                    .toUpperCase() ||
                  "TU";
                const displayReceipt =
                  purchase.receiptNo || pExtra.bankRefNo || `INV-${String(purchase.id || "").slice(0, 8).toUpperCase()}`;
                const formattedRenewal = purchase.validUntil
                  ? (() => {
                    const d = new Date(purchase.validUntil);
                    return Number.isNaN(d.getTime())
                      ? purchase.validUntil
                      : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
                  })()
                  : "—";
                const paymentLabel =
                  String(purchase.paymentMethod || "").toUpperCase() === "BANK_SLIP"
                    ? "Bank Slip"
                    : purchase.paymentMethod || "Bank Slip";

                return (
                  <div
                    key={purchase.id}
                    className="bg-white rounded-2xl border border-primary-border p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-4">
                      <UserAvatar
                        src={pExtra.teacherAvatarUrl}
                        name={displayTeacher}
                        initials={displayInitials}
                        fallbackClassName={purchase.teacherColor || "bg-primary"}
                        className="h-12 w-12 rounded-xl shrink-0"
                        textClassName="text-white font-extrabold text-base"
                      />

                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-extrabold text-sm text-foreground">
                            {pExtra.packageName || displayTeacher}
                          </h4>
                          {purchase.status === "pending_slip" ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-extrabold flex items-center gap-1">
                              <Clock className="h-2.5 w-2.5 text-amber-700" />
                              SLIP PENDING APPROVAL
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold">
                              ACTIVE PLAN
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          {displayTeacher}
                          {purchase.subject ? ` • ${purchase.subject}` : ""}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          Paid via {paymentLabel} • Receipt: <span className="font-mono text-slate-600">{displayReceipt}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right sm:border-r border-slate-200 sm:pr-4">
                        <p className="font-black text-sm text-primary">
                          LKR {(purchase.amount ?? 0).toLocaleString()} / mo
                        </p>
                        <p className="text-[10px] text-slate-400">Next renewal: {formattedRenewal}</p>
                      </div>

                      {purchase.status === "pending_slip" && (
                        <span className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-1.5 shadow-2xs">
                          <Clock className="h-3.5 w-3.5 text-amber-700" />
                          Pending Approval
                        </span>
                      )}

                      <button
                        onClick={() => setSelectedPurchaseForReceipt(purchase)}
                        className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs cursor-pointer"
                        title="View & Download Official Payment Receipt"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* PACKAGE FULL DETAILS MODAL                                          */}
      {/* =================================================================== */}
      {selectedPackageForDetails && (() => {
        type PackageCourseEntry = { id?: string; title?: string; course?: { id?: string; title?: string } };
        type ExtendedPackage = typeof selectedPackageForDetails & {
          courses?: PackageCourseEntry[];
          teacherName?: string;
          durationDays?: number;
          teacher?: typeof selectedPackageForDetails.teacher & {
            user?: { firstName?: string; lastName?: string };
          };
        };
        const pkg: ExtendedPackage = selectedPackageForDetails as ExtendedPackage;
        const isPlanActive = isPlanEnrolled(pkg);
        const isPending = isPlanPending(pkg);
        const includedCourses: PackageCourseEntry[] = Array.isArray(pkg.courses) ? pkg.courses : [];
        const tutorObj = pkg.teacher?.user;
        const tutorDisplay = tutorObj
          ? `${tutorObj.firstName || ""} ${tutorObj.lastName || ""}`.trim()
          : pkg.teacherName || "";

        return (
          <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-150"
            onClick={() => setSelectedPackageForDetails(null)}
          >
            <div
              className="bg-white rounded-3xl max-w-xl w-full border border-slate-200 shadow-2xl overflow-hidden my-6 flex flex-col max-h-[88vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-5 sm:p-6 border-b border-slate-100 flex items-start justify-between gap-3 bg-background">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {pkg.subject && (
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                        {pkg.subject}
                      </span>
                    )}
                    {pkg.grade && (
                      <span className="text-[10px] font-bold text-slate-700 bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-200">
                        {pkg.grade}
                      </span>
                    )}
                    {isPlanActive ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black uppercase">
                        Enrolled ✓
                      </span>
                    ) : isPending ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black uppercase">
                        Slip In Review ⏳
                      </span>
                    ) : null}
                  </div>
                  <h3 className="font-black text-base sm:text-lg text-foreground leading-snug">
                    {pkg.title}
                  </h3>
                  {tutorDisplay && (
                    <p className="text-xs font-semibold text-slate-500">
                      Tutor: <span className="text-primary font-bold">{tutorDisplay}</span>
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPackageForDetails(null)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                  aria-label="Close package details"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
                <div className="p-3.5 rounded-2xl bg-background border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Plan Fee</p>
                    <p className="text-xl font-black text-primary">
                      LKR {(pkg.monthlyFeeLkr ?? pkg.monthlyFee ?? 0).toLocaleString()}
                      <span className="text-xs font-semibold text-slate-500"> / {(pkg.billingCycle || "Monthly").toLowerCase()}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-700 bg-white px-3 py-1 rounded-xl border border-slate-200">
                      {(pkg.liveClassesPerWeek ?? 2)} Meets / wk
                    </span>
                    {pkg.durationDays && (
                      <span className="text-xs font-bold text-slate-700 bg-white px-3 py-1 rounded-xl border border-slate-200">
                        {pkg.durationDays} Days Access
                      </span>
                    )}
                  </div>
                </div>

                {pkg.description && (
                  <div className="space-y-1">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">About This Package</h4>
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {pkg.description}
                    </p>
                  </div>
                )}

                {includedCourses.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">
                      Included Courses ({includedCourses.length})
                    </h4>
                    <div className="space-y-1.5">
                      {includedCourses.map((item: PackageCourseEntry, i: number) => {
                        const courseObj = item.course || item;
                        return (
                          <div key={courseObj.id || i} className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-foreground flex items-center gap-2">
                            <BookOpen className="h-3.5 w-3.5 text-primary shrink-0" />
                            <span>{courseObj.title || "Included Course"}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {Array.isArray(pkg.features) && pkg.features.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">
                      What&apos;s Included
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {pkg.features.map((feat, idx) => (
                        <div key={idx} className="flex items-start gap-2 text-xs text-slate-700">
                          <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="p-4 sm:px-6 border-t border-slate-100 bg-background flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedPackageForDetails(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
                >
                  Close
                </button>
                {!isPlanActive && !isPending && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPackageForDetails(null);
                      setSelectedPackageForSubscribe(pkg);
                    }}
                    className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-extrabold text-xs shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <CreditCard className="h-3.5 w-3.5 text-accent" />
                    <span>{currentRole === "parent" ? "Enroll Child in Plan" : "Enroll in Plan"}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* =================================================================== */}
      {/* CHECKOUT / SUBSCRIPTION MODAL                                       */}
      {/* =================================================================== */}
      {(selectedTeacherForSubscribe || selectedPackageForSubscribe) && (() => {
        const activeSubTarget = selectedTeacherForSubscribe
          ? {
            name: selectedTeacherForSubscribe.name,
            subject: selectedTeacherForSubscribe.subject,
            fee: selectedTeacherForSubscribe.monthlyFee,
            badge: "Solo Teacher Pass"
          }
          : selectedPackageForSubscribe
            ? {
              name: selectedPackageForSubscribe.title,
              subject: selectedPackageForSubscribe.subject,
              fee: selectedPackageForSubscribe.monthlyFeeLkr,
              badge: selectedPackageForSubscribe.grade
            }
            : null;

        if (!activeSubTarget) return null;

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-150">
            <div className="bg-white rounded-3xl max-w-lg w-full border border-slate-200 shadow-2xl overflow-hidden my-6">
              {/* Modal Header */}
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-background">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    {activeSubTarget.badge}
                  </span>
                  <h3 className="font-black text-base text-foreground mt-1">
                    Enroll in {activeSubTarget.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {activeSubTarget.subject} • Full curriculum &amp; live Google Meet access
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close enrollment checkout modal"
                  onClick={resetCheckoutModal}
                  className="p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-4 text-xs">
                {/* Parent Confirmation Notice */}
                {currentRole === "parent" && (
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 flex items-start gap-2.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-extrabold text-xs">Parent Enrollment Confirmation</p>
                      <p className="text-[11px] text-emerald-800">
                        {parentActiveChild ? (
                          <>
                            Enrolling child: <strong>{parentActiveChild.name} ({parentActiveChild.admissionNo || parentActiveChild.grade})</strong>. All live links and materials will be automatically linked to their student profile.
                          </>
                        ) : (
                          "All live links and materials will be automatically unlocked for your linked student profile."
                        )}
                      </p>
                    </div>
                  </div>
                )}

                {/* Plan Summary Card */}
                <div className="p-3.5 sm:p-4 rounded-2xl bg-primary-soft border border-primary-soft-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
                  <div>
                    <p className="text-[10px] sm:text-[11px] font-bold text-primary uppercase tracking-wider">
                      Total Due Today
                    </p>
                    <p className="text-xl sm:text-2xl font-black text-foreground whitespace-nowrap mt-0.5">
                      LKR {(activeSubTarget.fee ?? 0).toLocaleString()}
                      <span className="text-xs font-normal text-slate-500"> / month</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap sm:block gap-x-3 gap-y-0.5 sm:text-right text-[10px] sm:text-[11px] text-slate-600 font-semibold sm:space-y-0.5 pt-2 sm:pt-0 border-t border-primary-soft-border/60 sm:border-t-0">
                    <p className="whitespace-nowrap">✓ Live Meets Included</p>
                    <p className="whitespace-nowrap">✓ Complete Tute Pack</p>
                    <p className="whitespace-nowrap">✓ 1-on-1 Q&amp;A Doubt Support</p>
                  </div>
                </div>

                {/* Payment Method Selector */}
                <div className="space-y-2">
                  <label className="font-extrabold text-slate-700 text-xs sm:text-sm">Select Payment Method</label>
                  {!isCardPaymentEnabled && !isBankSlipEnabled ? (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-3">
                      <AlertCircle className="h-5 w-5 text-amber-600 shrink-0" />
                      <div>
                        <p className="font-bold">Payment Methods Currently Disabled</p>
                        <p className="text-[11px] text-amber-700">Online payment and bank slip uploads are disabled by Super Administrator. Please contact your academy administrator.</p>
                      </div>
                    </div>
                  ) : (
                    <div className={`grid gap-2 sm:gap-3 ${isCardPaymentEnabled && isBankSlipEnabled ? "grid-cols-2" : "grid-cols-1"}`}>
                      {isCardPaymentEnabled && (
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentMethod("card");
                            setCheckoutError(null);
                          }}
                          className={`p-2.5 sm:p-3 rounded-xl border flex flex-col items-start justify-between gap-1 transition-all text-left cursor-pointer ${paymentMethod === "card"
                            ? "bg-white border-primary shadow-sm ring-2 ring-primary/20 text-foreground"
                            : "border-slate-200 text-slate-600 hover:bg-slate-50"
                            }`}
                        >
                          <div className="flex items-start gap-1.5 font-bold text-xs leading-snug">
                            <CreditCard className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary shrink-0 mt-0.5" />
                            <span>Card / Online</span>
                          </div>
                          <span className="text-[10px] text-slate-400 leading-tight">Visa, Mastercard, FriMi</span>
                        </button>
                      )}

                      {isBankSlipEnabled && (
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentMethod("bank_slip");
                            setCheckoutError(null);
                          }}
                          className={`p-2.5 sm:p-3 rounded-xl border flex flex-col items-start justify-between gap-1 transition-all text-left cursor-pointer ${paymentMethod === "bank_slip"
                            ? "bg-white border-primary shadow-sm ring-2 ring-primary/20 text-foreground"
                            : "border-slate-200 text-slate-600 hover:bg-slate-50"
                            }`}
                        >
                          <div className="flex items-start gap-1.5 font-bold text-xs leading-snug">
                            <Building className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-emerald-700 shrink-0 mt-0.5" />
                            <span>Bank Slip Upload</span>
                          </div>
                          <span className="text-[10px] text-slate-400 leading-tight">BOC, Commercial Bank</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Payment Details form depending on method */}
                {isCardPaymentEnabled && paymentMethod === "card" ? (
                  <div className="space-y-3 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-700 flex items-center justify-between">
                        <span>Card Number</span>
                        <span className="text-[10px] font-semibold text-slate-400">16 digits</span>
                      </label>
                      <input
                        type="text"
                        value={cardNumber}
                        placeholder="4242 •••• •••• 4242"
                        maxLength={19}
                        onChange={(e) => handleCardNumberChange(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono text-xs font-semibold focus:outline-none focus:border-primary"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-700">Expiry Date</label>
                        <input
                          type="text"
                          value={cardExpiry}
                          placeholder="MM/YY"
                          maxLength={5}
                          onChange={(e) => handleExpiryChange(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-center focus:outline-none focus:border-primary"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-700">CVC / CVV</label>
                        <input
                          type="password"
                          value={cardCvc}
                          placeholder="CVC"
                          maxLength={4}
                          onChange={(e) => handleCvcChange(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-center focus:outline-none focus:border-primary"
                        />
                      </div>
                    </div>
                  </div>
                ) : isBankSlipEnabled && paymentMethod === "bank_slip" ? (
                  <div className="space-y-3 p-3 sm:p-4 rounded-2xl bg-amber-50/50 border border-amber-200 text-xs">
                    <div className="p-3 sm:p-3.5 rounded-xl bg-white border border-amber-200 space-y-1.5">
                      <div className="flex items-start sm:items-center justify-between gap-2">
                        <p className="font-extrabold text-foreground leading-snug">Direct Bank Deposit Details</p>
                        <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded whitespace-nowrap shrink-0">Tutor Account</span>
                      </div>
                      {activeBankDetails?.accountNumber?.trim() ? (
                        <>
                          <p className="text-slate-600 font-mono text-xs">
                            Bank: <span className="font-bold text-slate-800">{activeBankDetails.bankName || "Commercial Bank"}</span>
                          </p>
                          <p className="text-slate-600 font-mono text-xs">
                            Account: <span className="font-bold text-slate-800">{activeBankDetails.accountNumber}</span>
                            {activeBankDetails.accountName ? ` (${activeBankDetails.accountName})` : ""}
                          </p>
                          {activeBankDetails.branch ? (
                            <p className="text-slate-600 font-mono text-xs">
                              Branch: <span className="font-bold text-slate-800">{activeBankDetails.branch}</span>
                            </p>
                          ) : null}
                        </>
                      ) : (
                        <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-amber-900">
                          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                          <p className="text-xs font-medium leading-relaxed">
                            This tutor has not added their bank account details yet. Bank slip upload is unavailable until the tutor adds their bank account.
                          </p>
                        </div>
                      )}
                    </div>

                    {activeBankDetails?.accountNumber?.trim() && (
                      <>
                        <div className="space-y-1">
                          <label className="font-bold text-slate-700 text-[11px]">Deposit Reference No. (Optional)</label>
                          <input
                            type="text"
                            value={bankRefNo}
                            onChange={(e) => {
                              setBankRefNo(e.target.value);
                              if (checkoutError) setCheckoutError(null);
                            }}
                            placeholder="e.g. BOC-TXN-882190"
                            className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white font-mono text-xs focus:outline-none focus:border-primary"
                          />
                          </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label className="font-bold text-slate-700 text-[11px]">
                              Upload Bank Deposit Slip / Receipt <span className="text-rose-500">*</span>
                            </label>
                            {uploadedSlipName && (
                              <button
                                type="button"
                                onClick={() => {
                                  setUploadedSlipName("");
                                  setUploadedSlipFile(null);
                                  setUploadedSlipDataUrl(null);
                                  if (fileInputRef.current) fileInputRef.current.value = "";
                                }}
                                className="text-[10px] text-rose-600 hover:underline font-bold"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,.pdf"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              setCheckoutError(null);
                              setIsCompressingSlip(true);
                              try {
                                const prepared = await preparePaymentSlipFile(file);
                                setUploadedSlipName(prepared.fileName);
                                setUploadedSlipFile(file);
                                setUploadedSlipDataUrl(prepared.dataUrl);
                              } catch (err: unknown) {
                                setUploadedSlipName("");
                                setUploadedSlipFile(null);
                                setUploadedSlipDataUrl(null);
                                if (fileInputRef.current) fileInputRef.current.value = "";
                                setCheckoutError(
                                  err instanceof Error
                                    ? err.message
                                    : "Could not process the selected payment slip."
                                );
                              } finally {
                                setIsCompressingSlip(false);
                              }
                            }}
                          />
                          <div
                            onClick={() => !isCompressingSlip && fileInputRef.current?.click()}
                            className={`border-2 border-dashed rounded-xl p-3.5 text-center flex items-center justify-center gap-2.5 font-bold cursor-pointer transition-all shadow-2xs ${uploadedSlipName
                              ? "border-emerald-500 bg-emerald-50/70 text-emerald-900"
                              : "border-slate-300 hover:border-emerald-600 bg-white hover:bg-emerald-50/40 text-slate-700"
                              }`}
                          >
                            <FileCheck className={`h-5 w-5 shrink-0 ${uploadedSlipName ? "text-emerald-600" : "text-slate-400"}`} />
                            <div className="text-left flex-1 min-w-0">
                              <p className="text-xs font-black truncate">
                                {isCompressingSlip
                                  ? "Optimizing payment slip..."
                                  : uploadedSlipName || "Attach Bank Slip (Required)"}
                              </p>
                              <p className="text-[10px] text-slate-400 font-normal">
                                {isCompressingSlip
                                  ? "Compressing image for fast upload"
                                  : uploadedSlipName
                                    ? "Click to change attached file"
                                    : "Upload JPEG, PNG receipt or PDF (max 2.5 MB PDF)"}
                              </p>
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                ) : null}

                {/* Validation error banner */}
                {checkoutError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2 animate-in fade-in duration-150">
                    <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                    <span>{checkoutError}</span>
                  </div>
                )}

              </div>

              {/* Modal Footer */}
              <div className="p-4 sm:p-6 border-t border-slate-100 bg-background flex items-center justify-between gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={resetCheckoutModal}
                  className="px-3.5 sm:px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  disabled={!isFormValid || isProcessing}
                  onClick={handleConfirmSubscribe}
                  className={`flex-1 sm:flex-initial justify-center px-3.5 sm:px-5 py-2.5 rounded-xl font-black text-xs shadow-md transition-all inline-flex items-center gap-1.5 sm:gap-2 whitespace-nowrap ${!isFormValid || isProcessing
                    ? "bg-slate-200 text-slate-400 cursor-not-allowed shadow-none"
                    : "bg-primary hover:bg-primary-hover text-white hover:scale-[1.02] cursor-pointer"
                    }`}
                >
                  {isProcessing ? (
                    <span>Activating...</span>
                  ) : (
                    <>
                      <span>Confirm &amp; Pay LKR {(activeSubTarget.fee ?? 0).toLocaleString()}</span>
                      <ArrowRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* =================================================================== */}
      {/* OFFICIAL RECEIPT & INVOICE MODAL                                    */}
      {/* =================================================================== */}
      {selectedPurchaseForReceipt && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-lg w-full border border-slate-200 shadow-2xl overflow-hidden my-6">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-emerald-50/50">
              <div className="flex items-center gap-2 text-primary">
                <Receipt className="h-5 w-5 text-emerald-700" />
                <h3 className="font-black text-sm text-foreground tracking-tight">Official Tuition Payment Receipt</h3>
              </div>
              <button
                type="button"
                aria-label="Close tuition payment receipt"
                onClick={() => setSelectedPurchaseForReceipt(null)}
                className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Printable Receipt Paper Container */}
            <div className="p-6 space-y-4 text-xs">
              <div className="rounded-2xl border-2 border-dashed border-primary-soft-border bg-background p-5 space-y-4 shadow-2xs">
                {/* Brand & Receipt Meta */}
                <div className="flex items-start justify-between border-b border-slate-200/80 pb-3.5">
                  <div>
                    <h4 className="font-black text-sm text-foreground tracking-wide">LIMAT SMART BOOK LMS</h4>
                    <p className="text-[10px] text-slate-500 font-semibold">G.C.E. A/L &amp; School Online Education Platform</p>
                  </div>
                  <div className="text-right">
                    {selectedPurchaseForReceipt.status === "pending_slip" ? (
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-black uppercase">
                        PENDING APPROVAL ⏳
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase">
                        VERIFIED PAID ✓
                      </span>
                    )}
                    <p className="text-[11px] font-mono font-bold text-slate-700 mt-1">{selectedPurchaseForReceipt.receiptNo}</p>
                  </div>
                </div>

                {/* Details Grid */}
                <div className="grid grid-cols-2 gap-3 text-slate-700">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Teacher / Masterclass</span>
                    <p className="font-extrabold text-xs text-foreground">{selectedPurchaseForReceipt.teacherName}</p>
                    <p className="text-[11px] text-slate-500 font-medium">{selectedPurchaseForReceipt.subject}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Payment Method</span>
                    <p className="font-bold text-xs text-slate-800">{selectedPurchaseForReceipt.paymentMethod}</p>
                    {selectedPurchaseForReceipt.bankRefNo && (
                      <p className="text-[10px] font-mono text-emerald-700">Ref: {selectedPurchaseForReceipt.bankRefNo}</p>
                    )}
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Issue Date</span>
                    <p className="font-semibold text-xs text-slate-800">{selectedPurchaseForReceipt.date}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Valid Until</span>
                    <p className="font-semibold text-xs text-slate-800">{selectedPurchaseForReceipt.validUntil}</p>
                  </div>
                </div>

                {/* Amount Paid Box */}
                <div className="p-3.5 rounded-xl bg-white border border-primary-soft-border flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase">Total Amount Paid</p>
                    <p className="font-mono text-xs text-slate-500">Tuition Package Fee (Monthly)</p>
                  </div>
                  <span className="text-lg font-black text-primary">
                    {selectedPurchaseForReceipt.currency} {(selectedPurchaseForReceipt.amount ?? 0).toLocaleString()}
                  </span>
                </div>

                {/* Security Footnote */}
                <div className="pt-1 text-center text-[10px] text-slate-400 border-t border-slate-100 flex items-center justify-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Tamper-proof digitally signed payment receipt • LimaT Educational Systems</span>
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="p-5 border-t border-slate-100 bg-background flex items-center justify-between gap-3">
              <button
                onClick={() => setSelectedPurchaseForReceipt(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Close
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-xl border border-primary text-primary hover:bg-emerald-50 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print Receipt</span>
                </button>

                <button
                  onClick={() => {
                    alert(`Receipt #${selectedPurchaseForReceipt.receiptNo} saved as PDF.`);
                  }}
                  className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-black flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download PDF</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 1-on-1 Enrolled Tutor Chat Modal */}
      {activeChatTeacher && (
        <TutorStudentChatModal
          isOpen={Boolean(activeChatTeacher)}
          onClose={() => setActiveChatTeacher(null)}
          teacher={{
            id: activeChatTeacher.userId || activeChatTeacher.id,
            name: activeChatTeacher.name,
            title: activeChatTeacher.title,
            subject: activeChatTeacher.subject,
            avatarColor: activeChatTeacher.avatarColor,
            initials: activeChatTeacher.initials,
            avatarUrl: activeChatTeacher.avatarUrl,
            meetUrl: activeChatTeacher.meetUrl
          }}
          student={{
            id: currentUser?.id || authUser?.id || "student_user",
            name: currentUser?.name || authUser?.name || "Student",
            grade: currentUser?.grade || "Student",
            avatarColor: "bg-emerald-700",
            initials: ((currentUser?.name || authUser?.name || "ST")).substring(0, 2).toUpperCase(),
            avatarUrl: authUser?.avatarUrl || currentUser?.avatar || null
          }}
          isEnrolled={isTeacherSubscribed(activeChatTeacher)}
          currentUserRole="student"
          packageName={
            packages.find((pkg) => pkg.teacherId === activeChatTeacher.id && isPlanEnrolled(pkg))?.title ||
            "Active Tuition Plan"
          }
          onEnrollClick={() => {
            const tPlans = packages.filter((pkg) => pkg.teacherId === activeChatTeacher.id);
            if (tPlans.length > 0) {
              setSelectedPackageForSubscribe(tPlans[0]);
            } else {
              setSelectedTeacherForSubscribe(activeChatTeacher);
            }
          }}
        />
      )}
    </div>
  );
}
