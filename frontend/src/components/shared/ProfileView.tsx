"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import NextImage from "next/image";
import { useApp } from "@/context/AppContext";
import { queryKeys } from "@/lib/queryKeys";
import {
  User,
  MapPin,
  BookOpen,
  GraduationCap,
  School,
  Edit3,
  Save,
  Check,
  Users,
  CheckCircle2,
  Camera,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Copy,
  Printer,
  Calendar,
  Clock,
  Download,
  ShieldCheck,
  Trophy,
  Award,
  Activity,
  Video,
  ExternalLink,
  DollarSign,
  Building2,
  CreditCard,
  TrendingUp,
  BarChart3,
  Flame,
  Target,
  Globe,
  Share2,
  Sparkles,
  Eye,
  X,
  Lock,
  Plus,
  Trash2,
  Phone,
  Mail,
  FileText,
  Loader2
} from "lucide-react";
import {
  Assignment,
  TeacherQualification,
  TeacherAccreditation,
  TeacherBankAccount,
  TeacherSocialChannel
} from "@/types/lms";
import { api } from "@/lib/api";
import { CustomSelect } from "@/components/ui/custom-select";

interface EnrolledCourseRecord {
  id?: string;
  title: string;
  code?: string;
  gradeLevel?: string;
  gradeName?: string;
  subject?: string;
  totalLessons?: number;
  completedLessons?: number;
  teacherName?: string;
  teacher?: {
    user?: {
      firstName?: string;
      lastName?: string;
    };
  };
  liveClasses?: { title?: string }[];
  assignments?: unknown[];
  enrollmentType?: string;
  packageName?: string;
}

interface SportsRegistrationRecord {
  id?: string;
  roleInTeam?: string;
  jerseyNumber?: string | number;
  status?: string;
  notes?: string;
  event?: {
    sportType?: string;
    title?: string;
    venue?: string;
    eventDate?: string;
    startDate?: string;
    status?: string;
  };
}

interface TeacherProfilePackageItem {
  id: string;
  title: string;
  slug?: string;
  billingCycle?: string;
  price?: number | string;
  subscriptions?: unknown[];
}

const STANDARD_MEDIUM_OPTIONS = [
  "English",
  "Sinhala",
  "Tamil",
  "Bilingual (English / Sinhala)",
  "Bilingual (English / Tamil)",
  "Trilingual (English / Sinhala / Tamil)",
];

function normalizeStudentMedium(value?: string | null): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (lower === "tamil medium" || lower === "tamil") return "Tamil";
  if (lower === "english medium" || lower === "english") return "English";
  if (lower === "sinhala medium" || lower === "sinhala") return "Sinhala";
  if (lower === "english & tamil" || lower === "tamil & english") return "Bilingual (English / Tamil)";
  if (lower === "english & sinhala" || lower === "sinhala & english") return "Bilingual (English / Sinhala)";
  return trimmed;
}

type ExtendedAuthUser = NonNullable<ReturnType<typeof useApp>["currentUser"]> & {
  phoneNumber?: string;
  phone?: string;
  studentIdNo?: string;
  studentProfile?: {
    gradeLevel?: string | null;
    section?: string | null;
    studentIdNo?: string | null;
    phoneNumber?: string | null;
    dob?: string | null;
    gender?: string | null;
    medium?: string | null;
    address?: string | null;
    city?: string | null;
    district?: string | null;
    province?: string | null;
    postalCode?: string | null;
    indexNumber?: string | null;
    examYear?: string | null;
    guardianName?: string | null;
    guardianPhone?: string | null;
    guardianEmail?: string | null;
    guardianRelationship?: string | null;
    guardianOccupation?: string | null;
    emergencyContact?: string | null;
    bio?: string | null;
  } | null;
  parentProfile?: {
    phoneNumber?: string | null;
  } | null;
};

type ProfileTab =
  | "personal"
  | "academic"
  | "progress"
  | "timetable"
  | "sports"
  | "teaching"
  | "qualifications"
  | "schedule"
  | "responsibilities"
  | "payout"
  | "social";

const EDUCATOR_AVATARS = [
  {
    title: "Educator (Professional)",
    url: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=400&auto=format&fit=crop&q=80"
  },
  {
    title: "Senior Lecturer",
    url: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400&auto=format&fit=crop&q=80"
  },
  {
    title: "Science Faculty",
    url: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=400&auto=format&fit=crop&q=80"
  },
  {
    title: "Mathematics Mentor",
    url: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=400&auto=format&fit=crop&q=80"
  },
  {
    title: "Tutor",
    url: "https://images.unsplash.com/photo-1580894732444-8ecded7900cd?w=400&auto=format&fit=crop&q=80"
  },
  {
    title: "Languages Faculty",
    url: "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=400&auto=format&fit=crop&q=80"
  }
];

export function ProfileView() {
  const {
    currentUser,
    currentRole,
    setCurrentView,
    addToast,
    courses,
    setSelectedCourseId,
    teacherProfile,
    updateTeacherProfile,
    refreshTeacherProfile,
    updateAuthUser,
    refreshSuperAdminAvatar,
    timetable,
    assignments,
    submissions
  } = useApp();

  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<ProfileTab>("personal");
  const [isEditing, setIsEditing] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const [tenantStatistics, setTenantStatistics] = useState<{
    totalTenants: number;
    activeTenants: number;
    suspendedTenants: number;
    inactiveTenants: number;
  } | null>(null);

  const [tenantStatisticsLoading, setTenantStatisticsLoading] =
    useState(false);

  const [tenantStatisticsError, setTenantStatisticsError] =
    useState<string | null>(null);

  const [monthlyMrr, setMonthlyMrr] = useState<{
    monthlyMrr: number;
    currency: string;
    activeSubscriptions: number;
    calculatedAt: string;
  } | null>(null);

  const [monthlyMrrLoading, setMonthlyMrrLoading] = useState(false);

  const [monthlyMrrError, setMonthlyMrrError] =
    useState<string | null>(null);


  const [studentStatistics, setStudentStatistics] = useState<{
    totalStudents: number;
  } | null>(null);

  const [studentStatisticsLoading, setStudentStatisticsLoading] =
    useState(false);

  const [studentStatisticsError, setStudentStatisticsError] =
    useState<string | null>(null);

  const [enrolledCourses, setEnrolledCourses] = useState<EnrolledCourseRecord[]>([]);
  const [isLoadingEnrolledCourses, setIsLoadingEnrolledCourses] = useState(false);
  const [sportsRegistrations, setSportsRegistrations] = useState<SportsRegistrationRecord[]>([]);
  const [isLoadingSports, setIsLoadingSports] = useState(false);
  const [referralData, setReferralData] = useState<{
    referralProgramEnabled?: boolean;
    referralCode?: string | null;
    rewardThreshold?: number;
    verifiedCount?: number;
    pendingCount?: number;
    remainingToReward?: number;
    progressPercentage?: number;
  } | null>(null);
  const [isLoadingReferral, setIsLoadingReferral] = useState(false);

  useEffect(() => {
    let cancelled = false;

    if (currentRole !== "student" || !currentUser?.id || currentUser.id === "unauthenticated") {
      Promise.resolve().then(() => {
        if (!cancelled) setReferralData(null);
      });
      return () => {
        cancelled = true;
      };
    }

    const fetchReferralData = async () => {
      setIsLoadingReferral(true);

      try {
        const response = await api.referrals.getMe();

        if (!cancelled && response?.success) {
          setReferralData(response.data ?? null);
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Failed to load referral information:", error);
          setReferralData(null);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingReferral(false);
        }
      }
    };

    void fetchReferralData();

    return () => {
      cancelled = true;
    };
  }, [currentRole, currentUser?.id]);

  const copyTextWithFallback = async (text: string): Promise<boolean> => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback to execCommand below when clipboard API is blocked or non-secure context
    }
    try {
      if (typeof document === "undefined") return false;
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.top = "-9999px";
      textarea.style.left = "-9999px";
      document.body.appendChild(textarea);
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      const copied = document.execCommand("copy");
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  };

  const handleCopyReferralCode = async () => {
    if (!referralData?.referralCode) return;

    const copied = await copyTextWithFallback(referralData.referralCode);
    addToast(
      copied
        ? {
          type: "info",
          title: "Referral Code Copied",
          message: `${referralData.referralCode} copied to clipboard.`,
        }
        : {
          type: "error",
          title: "Copy Failed",
          message: "Unable to copy referral code.",
        }
    );
  };

  const handleCopyReferralLink = async () => {
    if (!referralData?.referralCode) return;

    const referralLink = `${window.location.origin}/?ref=${encodeURIComponent(referralData.referralCode)}`;
    const copied = await copyTextWithFallback(referralLink);
    addToast(
      copied
        ? {
          type: "success",
          title: "Referral Link Copied",
          message: "Your referral link has been copied successfully.",
        }
        : {
          type: "error",
          title: "Copy Failed",
          message: "Unable to copy referral link.",
        }
    );
  };

  const handleShareReferral = async () => {
    if (!referralData?.referralCode) return;

    const referralLink = `${window.location.origin}/?ref=${encodeURIComponent(referralData.referralCode)}`;

    const shareData = {
      title: "Join Newtoz!",
      text: "Join Newtoz and start your learning journey. Use my referral link:",
      url: referralLink,
    };

    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch (error) {
        if ((error as Error)?.name === "AbortError") return;
        // Fall through to clipboard copy when native share fails or is blocked
      }
    }

    const copied = await copyTextWithFallback(`${shareData.text} ${referralLink}`);
    addToast(
      copied
        ? {
          type: "info",
          title: "Referral Link Copied",
          message: "Sharing is unavailable. Your referral link has been copied.",
        }
        : {
          type: "error",
          title: "Share Failed",
          message: "Unable to share referral link.",
        }
    );
  };

  // Real student learning progress computed from enrollments & submissions
  const studentSubmissions = useMemo(() => {
    return (submissions || []).filter(
      (s) => s.studentId === currentUser?.id || s.studentName === currentUser?.name
    );
  }, [submissions, currentUser]);

  const gradedSubmissions = useMemo(() => {
    return studentSubmissions.filter(
      (s) => typeof s.marksObtained === "number" && s.marksObtained > 0
    );
  }, [studentSubmissions]);

  const averageQuizScore = useMemo(() => {
    if (gradedSubmissions.length === 0) return 0;
    const sum = gradedSubmissions.reduce((acc: number, s) => {
      const max = s.maxMarks || 100;
      return acc + ((s.marksObtained || 0) / max) * 100;
    }, 0);
    return Math.round(sum / gradedSubmissions.length);
  }, [gradedSubmissions]);

  const overallSyllabusProgress = useMemo(() => {
    if (enrolledCourses.length === 0) return 0;
    let total = 0;
    let completed = 0;
    enrolledCourses.forEach((c) => {
      if (c.totalLessons) total += c.totalLessons;
      if (c.completedLessons) completed += c.completedLessons;
    });
    return total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
  }, [enrolledCourses]);

  const estimatedStudyHours = useMemo(() => {
    let hours = 0;
    enrolledCourses.forEach((c) => {
      hours += (c.completedLessons || 0) * 1.5;
    });
    hours += studentSubmissions.length * 1.0;
    return Math.round(hours * 10) / 10;
  }, [enrolledCourses, studentSubmissions]);

  useEffect(() => {
    let cancelled = false;

    if (currentRole !== "super_admin") {
      Promise.resolve().then(() => {
        if (!cancelled) {
          setTenantStatistics(null);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    const fetchTenantStatistics = async () => {
      setTenantStatisticsLoading(true);
      setTenantStatisticsError(null);

      try {
        const response =
          await api.superAdminProfile.getTenantStatistics();

        if (!cancelled) {
          setTenantStatistics(response.data);
        }
      } catch (error) {
        if (!cancelled) {
          setTenantStatistics(null);
          setTenantStatisticsError(
            error instanceof Error
              ? error.message
              : "Unable to load tenant statistics"
          );
        }
      } finally {
        if (!cancelled) {
          setTenantStatisticsLoading(false);
        }
      }
    };

    void fetchTenantStatistics();

    return () => {
      cancelled = true;
    };
  }, [currentRole]);

  useEffect(() => {
    let cancelled = false;

    if (currentRole !== "super_admin") {
      Promise.resolve().then(() => {
        if (!cancelled) {
          setMonthlyMrr(null);
          setMonthlyMrrError(null);
          setMonthlyMrrLoading(false);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    const fetchMonthlyMrr = async () => {
      setMonthlyMrrLoading(true);
      setMonthlyMrrError(null);
      setMonthlyMrr(null);

      try {
        const response = await api.superAdminProfile.getMonthlySaasMrr();

        if (!cancelled) {
          setMonthlyMrr(response.data);
        }
      } catch (error) {
        if (!cancelled) {
          setMonthlyMrr(null);
          setMonthlyMrrError(
            error instanceof Error
              ? error.message
              : "Unable to load monthly SaaS MRR"
          );
        }
      } finally {
        if (!cancelled) {
          setMonthlyMrrLoading(false);
        }
      }
    };

    void fetchMonthlyMrr();

    return () => {
      cancelled = true;
    };
  }, [currentRole]);


  useEffect(() => {
    let cancelled = false;

    if (currentRole !== "super_admin") {
      Promise.resolve().then(() => {
        if (!cancelled) {
          setStudentStatistics(null);
          setStudentStatisticsError(null);
          setStudentStatisticsLoading(false);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    const fetchStudentStatistics = async () => {
      setStudentStatisticsLoading(true);
      setStudentStatisticsError(null);
      setStudentStatistics(null);

      try {
        const response =
          await api.superAdminProfile.getStudentStatistics();

        if (!cancelled) {
          setStudentStatistics(response.data);
        }
      } catch (error) {
        if (!cancelled) {
          setStudentStatistics(null);
          setStudentStatisticsError(
            error instanceof Error
              ? error.message
              : "Unable to load student statistics"
          );
        }
      } finally {
        if (!cancelled) {
          setStudentStatisticsLoading(false);
        }
      }
    };

    void fetchStudentStatistics();

    return () => {
      cancelled = true;
    };
  }, [currentRole]);

  const handleDownloadSportsCertificate = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  // Editable Profile State based on role
  const defaultProfile = useMemo(() => {
    if (currentRole === "teacher") {
      const userFirstName = teacherProfile?.user?.firstName || (currentUser.name ? currentUser.name.split(" ")[0] : "");
      const userLastName = teacherProfile?.user?.lastName || (currentUser.name && currentUser.name.includes(" ") ? currentUser.name.split(" ").slice(1).join(" ") : "");
      const userFullName = `${userFirstName} ${userLastName}`.trim() || currentUser.name || "Educator";

      return {
        name: userFullName,
        fullName: userFullName,
        preferredName: userFirstName || userFullName,
        avatarUrl: teacherProfile?.user?.avatarUrl || teacherProfile?.avatarUrl || currentUser.avatar || (typeof window !== "undefined" ? localStorage.getItem(`lms_avatar_${currentUser.id || 'teacher'}`) || "" : ""),
        studentId: teacherProfile?.employeeNo || "",
        indexNumber: teacherProfile?.sltsRegNo || "",
        email: teacherProfile?.user?.email || currentUser.email || "",
        phone: teacherProfile?.phone || "",
        altPhone: "",
        dob: teacherProfile?.dob || (typeof window !== "undefined" ? localStorage.getItem(`lms_dob_${currentUser.id || 'teacher'}`) || "" : ""),
        gender: teacherProfile?.gender || (typeof window !== "undefined" ? localStorage.getItem(`lms_gender_${currentUser.id || 'teacher'}`) || "" : ""),
        bloodGroup: "",
        medium: (teacherProfile?.mediums && teacherProfile.mediums.length > 0) ? teacherProfile.mediums.join(", ") : (typeof window !== "undefined" ? localStorage.getItem(`lms_medium_${currentUser.id || 'teacher'}`) || "English" : "English"),
        address: teacherProfile?.address || "",
        city: teacherProfile?.city || "",
        district: teacherProfile?.district || "",
        province: teacherProfile?.province || "",
        postalCode: teacherProfile?.postalCode || "",
        bio: teacherProfile?.bio || "",
        schoolName: currentUser.schoolName || "",
        schoolCode: "",
        gradeLevel: "Faculty",
        grade: teacherProfile?.title || "Faculty Member",
        classRoom: "Teacher Studio",
        stream: teacherProfile?.specialization || "General",
        examYear: "",
        academicYear: "Active Faculty",
        house: "",
        classTeacher: "",
        admittedDate: "",
        attendanceRate: "100%",
        gpa: teacherProfile?.rating ? `Faculty Rating ${teacherProfile.rating}/5.0` : "New Faculty",
        guardianName: "",
        guardianRelationship: "",
        guardianPhone: "",
        guardianEmail: "",
        guardianOccupation: "",
        motherName: "",
        motherPhone: "",
        emergencyContact: "",
        transportMode: "",
        healthNotes: "",
        extracurricular: ""
      };
    }

    if (currentRole === "parent") {
      const extUser = currentUser as ExtendedAuthUser | null;
      const savedParentPhone =
        extUser?.parentProfile?.phoneNumber ||
        extUser?.phoneNumber ||
        extUser?.phone ||
        (typeof window !== "undefined" && currentUser.id
          ? localStorage.getItem(`lms_phone_${currentUser.id}`) || ""
          : "");
      return {
        name: currentUser.name || "Parent / Guardian",
        fullName: currentUser.name || "Parent / Guardian",
        preferredName: (currentUser.name || "Parent").split(" ")[0],
        avatarUrl: currentUser.avatar || (typeof window !== "undefined" ? localStorage.getItem(`lms_avatar_${currentUser.id || 'parent'}`) || "" : ""),
        studentId: currentUser.id ? `PAR-${currentUser.id.slice(0, 6).toUpperCase()}` : "PAR-PORTAL",
        indexNumber: "",
        email: currentUser.email || "",
        phone: savedParentPhone,
        altPhone: "",
        dob: (typeof window !== "undefined" ? localStorage.getItem(`lms_dob_${currentUser.id || 'parent'}`) || "" : ""),
        gender: (typeof window !== "undefined" ? localStorage.getItem(`lms_gender_${currentUser.id || 'parent'}`) || "" : ""),
        bloodGroup: "",
        medium: (typeof window !== "undefined" ? localStorage.getItem(`lms_medium_${currentUser.id || 'parent'}`) || "" : ""),
        address: (typeof window !== "undefined" ? localStorage.getItem(`lms_address_${currentUser.id || 'parent'}`) || "" : ""),
        city: "",
        district: "",
        province: "",
        postalCode: "",
        bio: (typeof window !== "undefined" ? localStorage.getItem(`lms_bio_${currentUser.id || 'parent'}`) || "" : "") || "Registered Parent & Guardian account.",
        schoolName: (currentUser.schoolName && currentUser.schoolName !== "St. Michael High School") ? currentUser.schoolName : "LimaT Learning Portal",
        schoolCode: "",
        gradeLevel: "Parent",
        grade: "Registered Guardian",
        classRoom: "Guardian Portal",
        stream: "",
        examYear: new Date().getFullYear().toString(),
        academicYear: new Date().getFullYear().toString(),
        house: "",
        classTeacher: "",
        admittedDate: "",
        attendanceRate: "",
        gpa: "Verified Guardian",
        guardianName: currentUser.name || "",
        guardianRelationship: "Parent / Guardian",
        guardianPhone: extUser?.phoneNumber || "",
        guardianEmail: currentUser.email || "",
        guardianOccupation: "",
        motherName: "",
        motherPhone: "",
        emergencyContact: "",
        transportMode: "",
        healthNotes: "",
        extracurricular: ""
      };
    }

    if (currentRole === "super_admin") {
      return {
        name: currentUser.name || "SaaS Platform Owner",
        fullName: "LimaT Platform Owner & Chief Director",
        preferredName: "Super Admin",
        studentId: "ROOT-SAAS-001",
        indexNumber: "",
        email: currentUser.email || "director@limat.lk",
        phone: "+94 77 123 4567",
        altPhone: "+94 11 200 4455",
        dob: "",
        gender: "",
        bloodGroup: "",
        medium: "",
        address: "LimaT Headquarters, Colombo Technology Park",
        city: "Colombo 02",
        district: "Colombo",
        province: "Western Province",
        postalCode: "00200",
        bio: "Master Platform Owner & SaaS System Director with root privileges. Controlling multi-tenant deployments, tenant billing, global feature matrix toggles, and creator ecosystems across Sri Lanka.",
        schoolName: currentUser.schoolName || "LimaT Multi-Tenant Creator Platform",
        schoolCode: "LIMAT-GLOBAL",
        gradeLevel: "Platform",
        grade: "Platform Director Level",
        classRoom: "Global SaaS Control Center",
        stream: "Enterprise Multi-Tenant Cloud SaaS Engine",
        examYear: "2026",
        academicYear: "Active Production (2025 - 2028)",
        house: "Master Operations",
        classTeacher: "Chief Platform Architect",
        admittedDate: "January 2025",
        attendanceRate: "99.98% SLA",
        gpa: "v2.4.0 Multi-Tenant Engine",
        guardianName: "Platform Security Directorate",
        guardianRelationship: "Two-Factor Master Key",
        guardianPhone: "+94 77 123 4567",
        guardianEmail: "security@limat.lk",
        guardianOccupation: "Cloud Infrastructure Directorate",
        motherName: "LimaT Cloud",
        motherPhone: "+94 11 200 4455",
        emergencyContact: "Emergency DevOps NOC (+94 77 999 0000)",
        transportMode: "Direct Cloud Console",
        healthNotes: "Root credentials verified. ISO 27001 compliant.",
        extracurricular: "Global Tenant Onboarding, SaaS Monetization, AI Studio Scaling"
      };
    }

    if (currentRole === "admin") {
      const adminFullName = currentUser.name || "Central Administrator";
      const adminFirstName = adminFullName.split(" ")[0] || "Admin";
      const readAdminLocal = (key: string) =>
        typeof window !== "undefined" ? localStorage.getItem(`${key}_${currentUser.id || "admin"}`) || "" : "";
      return {
        name: adminFullName,
        fullName: adminFullName,
        preferredName: adminFirstName,
        avatarUrl: currentUser.avatar || readAdminLocal("lms_avatar"),
        studentId: currentUser?.id ? `ADM-${currentUser.id.slice(0, 4).toUpperCase()}` : "ADM-0001",
        indexNumber: "",
        email: currentUser.email || "",
        phone: readAdminLocal("lms_phone"),
        altPhone: "",
        dob: readAdminLocal("lms_dob"),
        gender: readAdminLocal("lms_gender"),
        bloodGroup: "",
        medium: "",
        address: readAdminLocal("lms_address"),
        city: readAdminLocal("lms_city"),
        district: readAdminLocal("lms_district"),
        province: readAdminLocal("lms_province"),
        postalCode: readAdminLocal("lms_postal"),
        bio: readAdminLocal("lms_bio") || "Central platform administrator overseeing users, tutors, announcements, and sports operations.",
        schoolName: currentUser.schoolName || "Central Operations Desk",
        schoolCode: "",
        gradeLevel: "",
        grade: "Central Administrator",
        classRoom: "",
        stream: "",
        examYear: "",
        academicYear: "",
        house: "",
        classTeacher: "",
        admittedDate: "",
        attendanceRate: "",
        gpa: "",
        guardianName: "",
        guardianRelationship: "",
        guardianPhone: "",
        guardianEmail: "",
        guardianOccupation: "",
        motherName: "",
        motherPhone: "",
        emergencyContact: "",
        transportMode: "",
        healthNotes: "",
        extracurricular: ""
      };
    }

    const extUser = currentUser as ExtendedAuthUser | null;
    const sp = extUser?.studentProfile;
    const userFullName = currentUser.name || "Student";
    const userFirstName = userFullName.split(" ")[0] || "Student";
    const studentUserGrade = sp?.gradeLevel || extUser?.grade || "Grade 12";
    const studentGradeNum = studentUserGrade.replace(/\D/g, "") || "12";
    const studentUserSection = sp?.section || extUser?.class || "Physical Sciences & Technology";
    const readLocal = (key: string) =>
      typeof window !== "undefined" ? localStorage.getItem(`${key}_${currentUser.id || "student"}`) || "" : "";

    return {
      name: userFullName,
      fullName: userFullName,
      preferredName: userFirstName,
      avatarUrl: currentUser.avatar || readLocal("lms_avatar"),
      studentId: extUser?.studentIdNo || sp?.studentIdNo || (currentUser?.id ? `STU-${currentUser.id.slice(0, 4).toUpperCase()}` : "STU-0001"),
      indexNumber: sp?.indexNumber || readLocal("lms_index") || extUser?.studentIdNo || sp?.studentIdNo || "",
      email: currentUser.email || "",
      phone: sp?.phoneNumber || extUser?.phoneNumber || extUser?.phone || readLocal("lms_phone"),
      altPhone: "",
      dob: sp?.dob || readLocal("lms_dob"),
      gender: sp?.gender || readLocal("lms_gender"),
      bloodGroup: readLocal("lms_blood"),
      medium: normalizeStudentMedium(sp?.medium || readLocal("lms_medium")),
      address: sp?.address || readLocal("lms_address"),
      city: sp?.city || readLocal("lms_city"),
      district: sp?.district || readLocal("lms_district"),
      province: sp?.province || readLocal("lms_province"),
      postalCode: sp?.postalCode || readLocal("lms_postal"),
      bio: sp?.bio || readLocal("lms_bio") || "Enrolled student preparing for academic examinations and masterclasses.",
      schoolName: currentUser.schoolName || "",
      schoolCode: "",
      gradeLevel: studentGradeNum,
      grade: studentUserGrade,
      classRoom: studentUserSection,
      stream: studentUserSection,
      examYear: sp?.examYear || readLocal("lms_exam_year") || "2026",
      academicYear: `Batch ${new Date().getFullYear()}`,
      house: "",
      classTeacher: "",
      admittedDate: "January 2024",
      attendanceRate: "96.4%",
      gpa: "",
      guardianName: sp?.guardianName || readLocal("lms_guardian_name"),
      guardianRelationship: sp?.guardianRelationship || readLocal("lms_guardian_rel"),
      guardianPhone: sp?.guardianPhone || readLocal("lms_guardian_phone"),
      guardianEmail: sp?.guardianEmail || readLocal("lms_guardian_email"),
      guardianOccupation: sp?.guardianOccupation || readLocal("lms_guardian_occ"),
      motherName: "",
      motherPhone: "",
      emergencyContact: sp?.emergencyContact || readLocal("lms_emergency"),
      transportMode: "Online LMS / Live Classroom",
      healthNotes: "Normal athletic health clearance.",
      extracurricular: ""
    };
  }, [currentRole, currentUser, teacherProfile]);

  const [profileData, setProfileData] = useState(defaultProfile);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [showPublicPreview, setShowPublicPreview] = useState(false);

  // Bank & Payout Details (Teacher)
  const [bankName, setBankName] = useState("");
  const [bankAccountName, setBankAccountName] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [bankBranch, setBankBranch] = useState("");
  const [bankBranchCode, setBankBranchCode] = useState("");

  // Public Studio & Social Ecosystem (Teacher)
  const [publicSlug, setPublicSlug] = useState("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [telegramUrl, setTelegramUrl] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [coverImageUrl, setCoverImageUrl] = useState("");

  // Qualifications & Accreditations (Teacher)
  const [qualificationsList, setQualificationsList] = useState<TeacherQualification[]>([]);
  const [accreditationsList, setAccreditationsList] = useState<TeacherAccreditation[]>([]);
  const [bankAccountsList, setBankAccountsList] = useState<TeacherBankAccount[]>([]);
  const [socialChannelsList, setSocialChannelsList] = useState<TeacherSocialChannel[]>([]);
  const [subjectsList, setSubjectsList] = useState<string[]>([]);

  const [selectedMediums, setSelectedMediums] = useState<string[]>(["English"]);
  const [experienceYears, setExperienceYears] = useState<number>(0);
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [customAvatarUrlInput, setCustomAvatarUrlInput] = useState("");

  const handleTeacherAvatarFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      addToast({ type: "error", title: "Invalid Image", message: "Only JPG, PNG and WebP images are allowed." });
      event.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      addToast({ type: "error", title: "Image Too Large", message: "Profile picture must be 5 MB or smaller." });
      event.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          const size = Math.min(img.width, img.height);
          const targetSize = 400;
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            const offsetX = (img.width - size) / 2;
            const offsetY = (img.height - size) / 2;
            ctx.drawImage(img, offsetX, offsetY, size, size, 0, 0, targetSize, targetSize);
            const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.85);
            setProfileData((prev) => ({ ...prev, avatarUrl: compressedDataUrl }));
            if (typeof window !== "undefined" && currentUser.id) {
              localStorage.setItem(`lms_avatar_${currentUser.id}`, compressedDataUrl);
            }
            updateAuthUser({ avatarUrl: compressedDataUrl });
            if (currentRole === "student") {
              api.students.updateMyProfile({ avatarUrl: compressedDataUrl }).catch(() => { });
            } else if (currentRole === "parent") {
              api.parents.updateMyProfile({ avatarUrl: compressedDataUrl }).catch(() => { });
            } else if (currentRole === "teacher") {
              api.teachers.updateMyProfile({ avatarUrl: compressedDataUrl }).catch(() => { });
            }
            addToast({
              type: "success",
              title: "Profile Photo Updated",
              message: (currentRole === "student" || currentRole === "parent" || currentRole === "teacher") ? "Your profile picture has been saved." : "Click 'Save Details' to apply and persist your photo."
            });
          }
        } catch {
          const rawUrl = e.target?.result as string;
          setProfileData((prev) => ({ ...prev, avatarUrl: rawUrl }));
          if (typeof window !== "undefined" && currentUser.id) {
            localStorage.setItem(`lms_avatar_${currentUser.id}`, rawUrl);
          }
          updateAuthUser({ avatarUrl: rawUrl });
          if (currentRole === "student") {
            api.students.updateMyProfile({ avatarUrl: rawUrl }).catch(() => { });
          } else if (currentRole === "parent") {
            api.parents.updateMyProfile({ avatarUrl: rawUrl }).catch(() => { });
          } else if (currentRole === "teacher") {
            api.teachers.updateMyProfile({ avatarUrl: rawUrl }).catch(() => { });
          }
        }
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
    event.target.value = "";
  };

  const handleSelectSystemAvatar = (url: string, title?: string) => {
    setProfileData((prev) => ({ ...prev, avatarUrl: url }));
    if (typeof window !== "undefined" && currentUser.id) {
      localStorage.setItem(`lms_avatar_${currentUser.id}`, url);
    }
    updateAuthUser({ avatarUrl: url });
    if (currentRole === "student") {
      api.students.updateMyProfile({ avatarUrl: url }).catch(() => { });
    } else if (currentRole === "parent") {
      api.parents.updateMyProfile({ avatarUrl: url }).catch(() => { });
    } else if (currentRole === "teacher") {
      api.teachers.updateMyProfile({ avatarUrl: url }).catch(() => { });
    }
    addToast({
      type: "success",
      title: "Preset Avatar Selected",
      message: (currentRole === "student" || currentRole === "parent" || currentRole === "teacher")
        ? `${title || "System preset avatar"} saved to your profile.`
        : `${title || "System preset avatar"} applied. Click 'Save Details' to persist.`
    });
  };

  const [degreeModalState, setDegreeModalState] = useState<{
    isOpen: boolean;
    mode: "add" | "edit";
    index?: number;
    data: TeacherQualification;
  }>({
    isOpen: false,
    mode: "add",
    data: { degree: "", institution: "", year: "", honors: "", details: "" }
  });

  const [accreditationModalState, setAccreditationModalState] = useState<{
    isOpen: boolean;
    mode: "add" | "edit";
    index?: number;
    data: TeacherAccreditation;
  }>({
    isOpen: false,
    mode: "add",
    data: { id: "", title: "", issuer: "", regNo: "", status: "", badge: "Accredited", badgeColor: "bg-emerald-50 text-emerald-800 border-emerald-200" }
  });

  const [bankModalState, setBankModalState] = useState<{
    isOpen: boolean;
    mode: "add" | "edit";
    index?: number;
    data: TeacherBankAccount;
  }>({
    isOpen: false,
    mode: "add",
    data: { id: "", bankName: "Commercial Bank of Ceylon", bankAccountName: "", bankAccountNumber: "", bankBranch: "", bankBranchCode: "", isPrimary: false }
  });

  const [socialModalState, setSocialModalState] = useState<{
    isOpen: boolean;
    mode: "add" | "edit";
    index?: number;
    data: TeacherSocialChannel;
  }>({
    isOpen: false,
    mode: "add",
    data: { id: "", platform: "youtube", title: "", url: "" }
  });

  const [coverModalState, setCoverModalState] = useState<{ isOpen: boolean; url: string }>({
    isOpen: false,
    url: ""
  });

  const [newSubjectInput, setNewSubjectInput] = useState<string>("");
  const [showSubjectInput, setShowSubjectInput] = useState<boolean>(false);
  const [isEditingSlug, setIsEditingSlug] = useState<boolean>(false);
  const [slugEditValue, setSlugEditValue] = useState<string>("");

  // Sync with backend teacher profile when loaded
  useEffect(() => {
    let cancelled = false;

    if (teacherProfile && currentRole === "teacher") {
      Promise.resolve().then(() => {
        if (cancelled) return;
        setBankName(teacherProfile.bankName || "");
        setBankAccountName(teacherProfile.bankAccountName || profileData.fullName || "");
        setBankAccountNumber(teacherProfile.bankAccountNumber || "");
        setBankBranch(teacherProfile.bankBranch || "");
        setBankBranchCode(teacherProfile.bankBranchCode || "");
        setPublicSlug(teacherProfile.publicSlug || "");
        setYoutubeUrl(teacherProfile.youtubeUrl || "");
        setTelegramUrl(teacherProfile.telegramUrl || "");
        setWhatsappNumber(teacherProfile.whatsappNumber || "");
        setWebsiteUrl(teacherProfile.websiteUrl || "");
        setCoverImageUrl(teacherProfile.coverImageUrl || "");
        setExperienceYears(teacherProfile.experienceYears || 0);
        if (Array.isArray(teacherProfile.mediums) && teacherProfile.mediums.length > 0) {
          setSelectedMediums(teacherProfile.mediums);
        }
        setQualificationsList(Array.isArray(teacherProfile.qualifications) ? teacherProfile.qualifications : []);
        setAccreditationsList(Array.isArray(teacherProfile.accreditations) ? teacherProfile.accreditations : []);
        setBankAccountsList(Array.isArray(teacherProfile.bankAccounts) ? teacherProfile.bankAccounts : []);
        setSocialChannelsList(Array.isArray(teacherProfile.socialChannels) ? teacherProfile.socialChannels : []);
        if (teacherProfile.specialization) {
          const parsedSubjects = teacherProfile.specialization.split(",").map((s) => s.trim()).filter(Boolean);
          setSubjectsList(parsedSubjects);
        } else {
          setSubjectsList([]);
        }
        if (teacherProfile.dob || teacherProfile.gender) {
          setProfileData((prev) => ({
            ...prev,
            dob: teacherProfile.dob || prev.dob,
            gender: teacherProfile.gender || prev.gender,
          }));
        }
        if (teacherProfile.user?.avatarUrl || teacherProfile.avatarUrl) {
          setProfileData((prev) => ({
            ...prev,
            avatarUrl: teacherProfile.user?.avatarUrl || teacherProfile.avatarUrl || prev.avatarUrl,
          }));
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [teacherProfile, currentRole, profileData.fullName]);

  const lastProfileIdentityRef = useRef<string>(`${currentRole}:${currentUser.id}`);
  const lastTeacherProfileRef = useRef(teacherProfile);

  // Only reset profileData when the active user/role identity changes (or when teacherProfile loads while not editing)
  useEffect(() => {
    const identityKey = `${currentRole}:${currentUser.id}`;
    const identityChanged = identityKey !== lastProfileIdentityRef.current;
    const teacherProfileChanged = currentRole === "teacher" && teacherProfile !== lastTeacherProfileRef.current;

    if (!identityChanged && !teacherProfileChanged) {
      return;
    }

    lastProfileIdentityRef.current = identityKey;
    lastTeacherProfileRef.current = teacherProfile;

    if (!identityChanged && isEditing) {
      return;
    }

    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      setProfileData(defaultProfile);
      if (identityChanged) {
        setIsEditing(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentRole, currentUser.id, defaultProfile, teacherProfile, isEditing]);

  // Keep activeTab valid for the active role without touching profileData
  useEffect(() => {
    let cancelled = false;
    const resetTab = () => {
      Promise.resolve().then(() => {
        if (!cancelled) setActiveTab("personal");
      });
    };
    if (currentRole === "teacher") {
      if (!["personal", "payout", "social", "teaching", "schedule"].includes(activeTab)) {
        resetTab();
      }
    } else if (currentRole === "super_admin") {
      if (activeTab !== "personal") {
        resetTab();
      }
    } else {
      if (!["personal", "academic", "progress", "timetable", "sports"].includes(activeTab)) {
        resetTab();
      }
    }
    return () => {
      cancelled = true;
    };
  }, [currentRole, activeTab]);

  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [savedAvatarUrl, setSavedAvatarUrl] = useState<string | null>(null);
  const [savedAvatarImageUrl, setSavedAvatarImageUrl] = useState<string | null>(null);

  // Load Super Admin profile from PostgreSQL
  useEffect(() => {
    if (currentRole !== "super_admin") return;

    let cancelled = false;

    const loadSuperAdminProfile = async () => {
      try {
        // Reuse the shared React Query cache populated by AppContext (eliminates duplicate GET /super-admin/profile)
        const response = await queryClient.fetchQuery({
          queryKey: queryKeys.superAdminProfile(currentUser.id || "none"),
          queryFn: ({ signal }) => api.superAdminProfile.get(signal),
          staleTime: 60 * 1000,
        });

        if (!response.success || cancelled) return;

        setSavedAvatarUrl(response.data?.avatarUrl ?? null);
        const savedProfile = response.data?.superAdminProfile;

        if (!response.data) return;

        if (!savedProfile) {
          setProfileData((previous) => ({
            ...previous,
            email: response.data.email ?? previous.email,
            studentId: response.data.id ?? previous.studentId,
          }));
          return;
        }

        // Restore saved Super Admin display name after page refresh
        if (savedProfile.preferredName) {
          updateAuthUser({
            preferredName: savedProfile.preferredName,
          });
        }

        setProfileData((previous) => ({
          ...previous,
          email: response.data.email ?? previous.email,
          studentId: response.data.id ?? previous.studentId,
          fullName: savedProfile.fullName ?? previous.fullName,
          name: savedProfile.preferredName ?? previous.name,
          phone: savedProfile.phone ?? previous.phone,
          altPhone: savedProfile.altPhone ?? previous.altPhone,
          address: savedProfile.address ?? "",
          city: savedProfile.city ?? previous.city,
          district: savedProfile.district ?? previous.district,
          province: savedProfile.province ?? previous.province,
          postalCode: savedProfile.postalCode ?? previous.postalCode,
          bio: savedProfile.bio ?? "",
          dob: savedProfile.dateOfBirth
            ? savedProfile.dateOfBirth.slice(0, 10)
            : "",
          gender: savedProfile.gender ?? "",
          medium: savedProfile.languages ?? "",
          indexNumber: savedProfile.rootAuthorityId ?? "",
        }));
      } catch (error) {
        if (cancelled) return;

        console.error("Failed to load Super Admin profile:", error);

        addToast({
          type: "error",
          title: "Profile Load Failed",
          message: "Unable to load Super Admin profile from server.",
        });
      }
    };

    loadSuperAdminProfile();

    return () => {
      cancelled = true;
    };
  }, [currentRole, currentUser.id, addToast, updateAuthUser]);

  // Load Student Profile from database if student
  useEffect(() => {
    if (currentRole !== "student") return;

    let cancelled = false;
    const loadStudentProfile = async () => {
      try {
        const response = await api.students.getMyProfile();
        if (!response.success || cancelled || !response.data) return;

        const data = response.data;
        const studentUser = data.user;
        const fullName = [studentUser?.firstName, studentUser?.lastName].filter(Boolean).join(" ");
        const guardianUser = data.guardian?.user;
        const guardianFullName = guardianUser ? [guardianUser.firstName, guardianUser.lastName].filter(Boolean).join(" ") : "";
        const normalizedMedium = normalizeStudentMedium(data.medium);

        setProfileData((previous) => ({
          ...previous,
          email: studentUser?.email ?? previous.email,
          avatarUrl: studentUser?.avatarUrl || previous.avatarUrl,
          studentId: data.studentIdNo ?? previous.studentId,
          indexNumber: (data.indexNumber && String(data.indexNumber).trim()) ? String(data.indexNumber).trim() : (data.studentIdNo || previous.indexNumber || previous.studentId),
          examYear: (data.examYear && String(data.examYear).trim()) ? String(data.examYear).trim() : previous.examYear,
          fullName: fullName || previous.fullName,
          name: fullName || studentUser?.firstName || previous.name,
          preferredName: studentUser?.firstName || previous.preferredName,
          grade: data.gradeLevel ?? previous.grade,
          gradeLevel: data.gradeLevel ? (data.gradeLevel.match(/\d+/)?.[0] || data.gradeLevel) : previous.gradeLevel,
          classRoom: data.section ?? previous.classRoom,
          stream: data.section ?? previous.stream,
          phone: typeof data.phoneNumber === "string" ? data.phoneNumber.trim() : previous.phone,
          dob: typeof data.dob === "string" ? data.dob.trim() : previous.dob,
          gender: typeof data.gender === "string" ? data.gender.trim() : previous.gender,
          medium: normalizedMedium || (typeof data.medium === "string" ? "" : previous.medium),
          address: typeof data.address === "string" ? data.address.trim() : previous.address,
          city: typeof data.city === "string" ? data.city.trim() : previous.city,
          district: typeof data.district === "string" ? data.district.trim() : previous.district,
          province: typeof data.province === "string" ? data.province.trim() : previous.province,
          postalCode: typeof data.postalCode === "string" ? data.postalCode.trim() : previous.postalCode,
          bio: (data.bio && String(data.bio).trim()) ? String(data.bio).trim() : previous.bio,
          guardianName: (data.guardianName && String(data.guardianName).trim()) ? String(data.guardianName).trim() : (guardianFullName || previous.guardianName),
          guardianPhone: (data.guardianPhone && String(data.guardianPhone).trim()) ? String(data.guardianPhone).trim() : (data.guardian?.phoneNumber ?? previous.guardianPhone),
          guardianEmail: (data.guardianEmail && String(data.guardianEmail).trim()) ? String(data.guardianEmail).trim() : (guardianUser?.email ?? previous.guardianEmail),
          guardianRelationship: (data.guardianRelationship && String(data.guardianRelationship).trim()) ? String(data.guardianRelationship).trim() : (data.guardian ? (previous.guardianRelationship || "Guardian / Parent") : previous.guardianRelationship),
          guardianOccupation: (data.guardianOccupation && String(data.guardianOccupation).trim()) ? String(data.guardianOccupation).trim() : previous.guardianOccupation,
          emergencyContact: (data.emergencyContact && String(data.emergencyContact).trim()) ? String(data.emergencyContact).trim() : previous.emergencyContact,
        }));

        if (typeof window !== "undefined" && currentUser.id && currentUser.id !== "unauthenticated") {
          const uid = currentUser.id;
          if (typeof data.phoneNumber === "string") localStorage.setItem(`lms_phone_${uid}`, data.phoneNumber.trim());
          if (typeof data.dob === "string") localStorage.setItem(`lms_dob_${uid}`, data.dob.trim());
          if (typeof data.gender === "string") localStorage.setItem(`lms_gender_${uid}`, data.gender.trim());
          if (typeof data.medium === "string") localStorage.setItem(`lms_medium_${uid}`, normalizedMedium);
          if (typeof data.address === "string") localStorage.setItem(`lms_address_${uid}`, data.address.trim());
          if (typeof data.city === "string") localStorage.setItem(`lms_city_${uid}`, data.city.trim());
          if (typeof data.district === "string") localStorage.setItem(`lms_district_${uid}`, data.district.trim());
          if (typeof data.province === "string") localStorage.setItem(`lms_province_${uid}`, data.province.trim());
          if (typeof data.postalCode === "string") localStorage.setItem(`lms_postal_${uid}`, data.postalCode.trim());
          if (typeof data.bio === "string" && data.bio.trim()) localStorage.setItem(`lms_bio_${uid}`, data.bio.trim());
          if (typeof data.indexNumber === "string") localStorage.setItem(`lms_index_${uid}`, data.indexNumber.trim());
          if (typeof data.examYear === "string") localStorage.setItem(`lms_exam_year_${uid}`, data.examYear.trim());
          if (studentUser?.avatarUrl) localStorage.setItem(`lms_avatar_${uid}`, studentUser.avatarUrl);
        }

        const { user: _omitUser, stats: _omitStats, ...studentProfileFields } = data;
        updateAuthUser({
          ...(studentUser?.firstName ? { firstName: studentUser.firstName } : {}),
          ...(studentUser?.lastName !== undefined ? { lastName: studentUser.lastName } : {}),
          ...(studentUser?.avatarUrl ? { avatarUrl: studentUser.avatarUrl } : {}),
          studentProfile: studentProfileFields,
        });
      } catch (error) {
        if (cancelled) return;
        console.error("Failed to load Student profile:", error);
      }
    };

    loadStudentProfile();
    return () => {
      cancelled = true;
    };
  }, [currentRole, currentUser.id, updateAuthUser]);

  // Lazy-load enrolled courses only when Academic or Progress tab is selected (reusing shared React Query cache)
  useEffect(() => {
    if (currentRole !== "student") return;
    if (activeTab !== "academic" && activeTab !== "progress") return;

    let cancelled = false;
    const fetchEnrolledCourses = async () => {
      setIsLoadingEnrolledCourses(true);
      try {
        const data = await queryClient.fetchQuery({
          queryKey: queryKeys.studentMyCourses(currentUser.id || "anon"),
          queryFn: async ({ signal }) => {
            const response = await api.students.getMyCourses(signal);
            return response?.success && Array.isArray(response.data) ? response.data : [];
          },
          staleTime: 60 * 1000,
        });
        if (!cancelled && Array.isArray(data)) {
          setEnrolledCourses(data);
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Failed to load student enrolled courses:", err);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingEnrolledCourses(false);
        }
      }
    };

    void fetchEnrolledCourses();
    return () => {
      cancelled = true;
    };
  }, [currentRole, currentUser.id, activeTab, queryClient]);

  // Lazy-load sports registrations only when Sports profile tab is selected
  useEffect(() => {
    if (currentRole !== "student" || activeTab !== "sports") return;

    let cancelled = false;
    const fetchSports = async () => {
      setIsLoadingSports(true);
      try {
        const list = await queryClient.fetchQuery({
          queryKey: queryKeys.studentSportsRegistrations(currentUser.id || "anon"),
          queryFn: async () => {
            const response = await api.sports.getMyRegistrations() as SportsRegistrationRecord[] | { data?: SportsRegistrationRecord[] };
            return Array.isArray(response) ? response : (response?.data && Array.isArray(response.data) ? response.data : []);
          },
          staleTime: 60 * 1000,
        });
        if (!cancelled) {
          setSportsRegistrations(list);
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Failed to load sports registrations:", err);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingSports(false);
        }
      }
    };

    void fetchSports();
    return () => {
      cancelled = true;
    };
  }, [currentRole, currentUser.id, activeTab, queryClient]);

  // Load Parent Profile from database if parent
  useEffect(() => {
    if (currentRole !== "parent") return;

    let cancelled = false;
    const loadParentProfile = async () => {
      try {
        const response = await api.parents.getMyProfile();
        if (!response.success || cancelled || !response.data) return;

        const data = response.data;
        const parentUser = data.user;
        const fullName = [parentUser?.firstName, parentUser?.lastName].filter(Boolean).join(" ");

        const dbPhone = typeof data.phoneNumber === "string" && data.phoneNumber.trim() ? data.phoneNumber.trim() : "";

        setProfileData((previous) => ({
          ...previous,
          email: parentUser?.email ?? previous.email,
          fullName: fullName || previous.fullName,
          name: parentUser?.firstName || previous.name,
          avatarUrl: parentUser?.avatarUrl ?? previous.avatarUrl,
          phone: dbPhone || previous.phone,
          guardianPhone: dbPhone || previous.guardianPhone,
          dob: (data.dob && String(data.dob).trim()) ? String(data.dob).trim() : previous.dob,
          gender: (data.gender && String(data.gender).trim()) ? String(data.gender).trim() : previous.gender,
          medium: (data.medium && String(data.medium).trim()) ? String(data.medium).trim() : previous.medium,
          address: (data.address && String(data.address).trim()) ? String(data.address).trim() : previous.address,
          bio: (data.bio && String(data.bio).trim()) ? String(data.bio).trim() : previous.bio,
        }));
        if (dbPhone && typeof window !== "undefined" && currentUser.id) {
          localStorage.setItem(`lms_phone_${currentUser.id}`, dbPhone);
        }
        if (parentUser?.avatarUrl) {
          updateAuthUser({ avatarUrl: parentUser.avatarUrl });
        }
      } catch (error) {
        if (cancelled) return;
        console.error("Failed to load Parent profile:", error);
      }
    };

    loadParentProfile();
    return () => {
      cancelled = true;
    };
  }, [currentRole, currentUser.id]);

  useEffect(() => {
    let cancelled = false;

    if (currentRole !== "super_admin" || !savedAvatarUrl) {
      Promise.resolve().then(() => {
        if (!cancelled) {
          setSavedAvatarImageUrl(null);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    let objectUrl: string | null = null;

    const loadSavedAvatar = async () => {
      try {
        await Promise.resolve();
        if (cancelled) return;
        setSavedAvatarImageUrl(null);

        if (!savedAvatarUrl.startsWith("/api/super-admin/avatars/")) {
          if (!cancelled) {
            setSavedAvatarImageUrl(savedAvatarUrl);
          }
          return;
        }

        const blob = await api.superAdminProfile.getAvatarBlob(savedAvatarUrl);

        if (cancelled) return;

        objectUrl = URL.createObjectURL(blob);
        setSavedAvatarImageUrl(objectUrl);
      } catch (error) {
        if (cancelled) return;

        console.error("Failed to load Super Admin avatar:", error);
        setSavedAvatarImageUrl(null);
      }
    };

    void loadSavedAvatar();

    return () => {
      cancelled = true;

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [currentRole, savedAvatarUrl]);

  useEffect(() => {
    return () => {
      if (avatarPreviewUrl) {
        URL.revokeObjectURL(avatarPreviewUrl);
      }
    };
  }, [avatarPreviewUrl]);

  const handleAvatarFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (currentRole !== "super_admin") return;

    const file = event.target.files?.[0];
    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

    if (!allowedTypes.includes(file.type)) {
      addToast({ type: "error", title: "Invalid Image", message: "Only JPG, PNG and WebP images are allowed." });
      event.target.value = "";
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      addToast({ type: "error", title: "Image Too Large", message: "Profile picture must be 2 MB or smaller." });
      event.target.value = "";
      return;
    }

    setAvatarFile(file);
    setAvatarPreviewUrl(URL.createObjectURL(file));
    event.target.value = "";
  };


  const handleDeleteAvatar = async () => {
    if (currentRole !== "super_admin" || isSavingProfile) return;

    setIsSavingProfile(true);

    try {
      await api.superAdminProfile.deleteAvatar();

      setSavedAvatarUrl(null);
      setSavedAvatarImageUrl(null);
      setAvatarFile(null);
      setAvatarPreviewUrl(null);

      refreshSuperAdminAvatar();
      addToast({
        type: "success",
        title: "Avatar Removed",
        message: "Your profile picture has been removed.",
      });
    } catch (error) {
      addToast({
        type: "error",
        title: "Delete Failed",
        message:
          error instanceof Error
            ? error.message
            : "Unable to remove profile picture.",
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const [selectedScheduleDay, setSelectedScheduleDay] = useState<
    "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday" | "Sunday"
  >("Monday");

  const dayLiveSessions = useMemo(() => {
    const fromTimetable = (timetable || []).filter((e) => e.day === selectedScheduleDay);
    return fromTimetable.map((item) => ({
      time: `${item.startTime} - ${item.endTime}`,
      subject: item.subjectName,
      cohort: item.className || "Active Tuition Cohort",
      type: item.periodType === "LAB" ? "Practical Lab" : "Live Masterclass",
      platform: item.room || "Live Studio HD",
      meetCode: item.meetingUrl || (item.id ? `meet.jit.si/LimatLive_${item.id.slice(0, 8)}` : ""),
      isLive: Boolean(item.isLiveNow)
    }));
  }, [timetable, selectedScheduleDay]);

  const tutorPackagesList = useMemo(() => {
    if (teacherProfile?.packages && teacherProfile.packages.length > 0) {
      return (teacherProfile.packages as TeacherProfilePackageItem[]).map((pkg) => ({
        id: pkg.id,
        title: pkg.title,
        code: pkg.slug || `PKG-${pkg.id?.slice(0, 6)?.toUpperCase() || "BATCH"}`,
        tier: pkg.billingCycle ? `${pkg.billingCycle} Access` : "Monthly Subscription",
        students: pkg.subscriptions?.length || 0,
        fee: `Rs. ${Number(pkg.price || 0).toLocaleString()} / mo`,
        monthlyGross: `Rs. ${((pkg.subscriptions?.length || 0) * Number(pkg.price || 0)).toLocaleString()} / mo`,
        delivery: "Google Meet Live Studio & HD Recordings",
        schedule: "Scheduled Class Timetable",
        progress: 100,
        unitsDone: 0,
        unitsTotal: 0,
        badgeColor: "border-emerald-200 bg-emerald-50/50 text-emerald-800"
      }));
    }
    const myCourses = (courses || []).filter(
      (c) =>
        (c.teacherId && currentUser?.id && c.teacherId === currentUser.id) ||
        (c.teacherName && currentUser?.name && c.teacherName.toLowerCase() === currentUser.name.toLowerCase())
    );
    if (myCourses.length > 0) {
      return myCourses.map((c) => {
        const totalLessons = c.totalLessons || c.units?.length || 0;
        const completedLessons = c.completedLessons || 0;
        const progress = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;
        return {
          id: c.id,
          title: c.title,
          code: c.code || "COURSE",
          tier: c.gradeName || c.className || "Tuition Cohort",
          students: 0,
          fee: "Active Course",
          monthlyGross: "—",
          delivery: "Interactive Curriculum & Notes",
          schedule: "Weekly Live Sessions",
          progress,
          unitsDone: completedLessons,
          unitsTotal: totalLessons,
          badgeColor: "border-indigo-200 bg-indigo-50/50 text-indigo-800"
        };
      });
    }
    return [];
  }, [teacherProfile, courses, currentUser]);

  const handleCopyId = () => {
    navigator.clipboard?.writeText(profileData.studentId);
    setCopiedId(true);
    addToast({
      type: "info",
      title: "ID Copied",
      message: `${currentRole === "teacher" ? "Tutor ID " : ""}${profileData.studentId} copied to clipboard.`
    });
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleDownloadTeacherTimetable = () => {
    addToast({
      type: "success",
      title: "Live Class Schedule Downloaded",
      message: "Weekly Live Streaming Timetable & Google Meet Session Links (PDF) has been saved."
    });
  };

  // =========================================================================
  // CRUD HANDLERS (Add, Edit, Delete) for Teacher Tabs
  // =========================================================================

  // 1. Degree CRUD
  const saveDegree = (item: TeacherQualification) => {
    let updated: TeacherQualification[];
    if (degreeModalState.mode === "add") {
      updated = [...qualificationsList, { ...item, id: `deg-${Date.now()}` }];
      addToast({ type: "success", title: "Degree Added", message: `"${item.degree}" has been added to your profile.` });
    } else {
      updated = qualificationsList.map((q, i) => i === degreeModalState.index ? item : q);
      addToast({ type: "success", title: "Degree Updated", message: `"${item.degree}" details have been updated.` });
    }
    setQualificationsList(updated);
    setDegreeModalState({ ...degreeModalState, isOpen: false });
    if (currentRole === "teacher") {
      updateTeacherProfile({ qualifications: updated, accreditations: accreditationsList, bankAccounts: bankAccountsList, socialChannels: socialChannelsList });
    }
  };

  // 2. Accreditation CRUD
  const saveAccreditation = (item: TeacherAccreditation) => {
    let updated: TeacherAccreditation[];
    if (accreditationModalState.mode === "add") {
      updated = [...accreditationsList, { ...item, id: `acc-${Date.now()}` }];
      addToast({ type: "success", title: "Accreditation Added", message: `"${item.title}" credential registered.` });
    } else {
      updated = accreditationsList.map((a, i) => i === accreditationModalState.index ? item : a);
      addToast({ type: "success", title: "Accreditation Updated", message: `"${item.title}" credential updated.` });
    }
    setAccreditationsList(updated);
    setAccreditationModalState({ ...accreditationModalState, isOpen: false });
    if (currentRole === "teacher") {
      updateTeacherProfile({ qualifications: qualificationsList, accreditations: updated, bankAccounts: bankAccountsList, socialChannels: socialChannelsList });
    }
  };

  // 3. Bank Account CRUD
  const saveBankAccount = (item: TeacherBankAccount) => {
    let updated: TeacherBankAccount[];
    if (bankModalState.mode === "add") {
      const willBePrimary = item.isPrimary || bankAccountsList.length === 0;
      const newItem = { ...item, id: `bank-${Date.now()}`, isPrimary: willBePrimary };
      if (willBePrimary) {
        updated = bankAccountsList.map((b) => ({ ...b, isPrimary: false })).concat(newItem);
      } else {
        updated = [...bankAccountsList, newItem];
      }
      addToast({ type: "success", title: "Bank Account Added", message: `${item.bankName} payout account registered.` });
    } else {
      if (item.isPrimary) {
        updated = bankAccountsList.map((b, i) => i === bankModalState.index ? item : { ...b, isPrimary: false });
      } else {
        updated = bankAccountsList.map((b, i) => i === bankModalState.index ? item : b);
      }
      addToast({ type: "success", title: "Bank Account Updated", message: `${item.bankName} account details updated.` });
    }
    setBankAccountsList(updated);
    setBankModalState({ ...bankModalState, isOpen: false });

    const primary = updated.find((b) => b.isPrimary) || updated[0];
    if (primary) {
      setBankName(primary.bankName);
      setBankAccountName(primary.bankAccountName);
      setBankAccountNumber(primary.bankAccountNumber);
      setBankBranch(primary.bankBranch);
      setBankBranchCode(primary.bankBranchCode || "");
    }
    if (currentRole === "teacher") {
      updateTeacherProfile({
        bankAccounts: updated,
        bankName: primary?.bankName,
        bankAccountName: primary?.bankAccountName,
        bankAccountNumber: primary?.bankAccountNumber,
        bankBranch: primary?.bankBranch,
        bankBranchCode: primary?.bankBranchCode
      });
    }
  };

  const deleteBankAccount = (index: number) => {
    if (bankAccountsList.length <= 1) {
      addToast({ type: "error", title: "Action Prevented", message: "At least one active payout bank account is required for subscription disbursements." });
      return;
    }
    const item = bankAccountsList[index];
    const updated = bankAccountsList.filter((_, i) => i !== index);
    if (item.isPrimary && updated.length > 0) {
      updated[0].isPrimary = true;
    }
    setBankAccountsList(updated);
    addToast({ type: "info", title: "Account Removed", message: `${item.bankName} account was disconnected.` });

    const primary = updated.find((b) => b.isPrimary) || updated[0];
    if (primary) {
      setBankName(primary.bankName);
      setBankAccountName(primary.bankAccountName);
      setBankAccountNumber(primary.bankAccountNumber);
      setBankBranch(primary.bankBranch);
      setBankBranchCode(primary.bankBranchCode || "");
    }
    if (currentRole === "teacher") {
      updateTeacherProfile({
        bankAccounts: updated,
        bankName: primary?.bankName,
        bankAccountName: primary?.bankAccountName,
        bankAccountNumber: primary?.bankAccountNumber,
        bankBranch: primary?.bankBranch,
        bankBranchCode: primary?.bankBranchCode
      });
    }
  };

  const setPrimaryBankAccount = (index: number) => {
    const updated = bankAccountsList.map((b, i) => ({ ...b, isPrimary: i === index }));
    setBankAccountsList(updated);
    const primary = updated[index];
    if (primary) {
      setBankName(primary.bankName);
      setBankAccountName(primary.bankAccountName);
      setBankAccountNumber(primary.bankAccountNumber);
      setBankBranch(primary.bankBranch);
      setBankBranchCode(primary.bankBranchCode || "");
      addToast({ type: "success", title: "Primary Account Set", message: `${primary.bankName} is now your primary payout account.` });
      if (currentRole === "teacher") {
        updateTeacherProfile({
          bankAccounts: updated,
          bankName: primary.bankName,
          bankAccountName: primary.bankAccountName,
          bankAccountNumber: primary.bankAccountNumber,
          bankBranch: primary.bankBranch,
          bankBranchCode: primary.bankBranchCode
        });
      }
    }
  };

  // 4. Social Channel CRUD
  const saveSocialChannel = (item: TeacherSocialChannel) => {
    let updated: TeacherSocialChannel[];
    if (socialModalState.mode === "add") {
      updated = [...socialChannelsList, { ...item, id: `soc-${Date.now()}` }];
      addToast({ type: "success", title: "Social Channel Added", message: `"${item.title}" has been connected.` });
    } else {
      updated = socialChannelsList.map((s, i) => i === socialModalState.index ? item : s);
      addToast({ type: "success", title: "Social Channel Updated", message: `"${item.title}" updated.` });
    }
    setSocialChannelsList(updated);
    setSocialModalState({ ...socialModalState, isOpen: false });

    // Sync individual channel fields
    const yt = updated.find((s) => s.platform.toLowerCase() === "youtube")?.url || youtubeUrl;
    const tg = updated.find((s) => s.platform.toLowerCase() === "telegram")?.url || telegramUrl;
    const wa = updated.find((s) => s.platform.toLowerCase() === "whatsapp")?.url || whatsappNumber;
    const wb = updated.find((s) => s.platform.toLowerCase() === "website" || s.platform.toLowerCase() === "other")?.url || websiteUrl;
    setYoutubeUrl(yt);
    setTelegramUrl(tg);
    setWhatsappNumber(wa);
    setWebsiteUrl(wb);

    if (currentRole === "teacher") {
      updateTeacherProfile({
        socialChannels: updated,
        youtubeUrl: yt,
        telegramUrl: tg,
        whatsappNumber: wa,
        websiteUrl: wb
      });
    }
  };

  const deleteSocialChannel = (index: number) => {
    const item = socialChannelsList[index];
    const updated = socialChannelsList.filter((_, i) => i !== index);
    setSocialChannelsList(updated);
    addToast({ type: "info", title: "Channel Removed", message: `"${item.title}" was removed.` });
    if (currentRole === "teacher") {
      updateTeacherProfile({ socialChannels: updated });
    }
  };

  // 5. Subject Specialization CRUD
  const addSubject = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (subjectsList.includes(trimmed)) {
      addToast({ type: "info", title: "Duplicate Subject", message: `"${trimmed}" is already in your specialization list.` });
      return;
    }
    const updated = [...subjectsList, trimmed];
    setSubjectsList(updated);
    setProfileData({ ...profileData, stream: updated.join(", ") });
    setNewSubjectInput("");
    setShowSubjectInput(false);
    addToast({ type: "success", title: "Subject Added", message: `Added "${trimmed}" to specializations.` });
    if (currentRole === "teacher") {
      updateTeacherProfile({ specialization: updated.join(", ") });
    }
  };

  const deleteSubject = (subjectToRemove: string) => {
    const updated = subjectsList.filter((s) => s !== subjectToRemove);
    setSubjectsList(updated);
    setProfileData({ ...profileData, stream: updated.join(", ") });
    addToast({ type: "info", title: "Subject Removed", message: `Removed "${subjectToRemove}".` });
    if (currentRole === "teacher") {
      updateTeacherProfile({ specialization: updated.join(", ") });
    }
  };

  // 6. Cover Banner CRUD
  const saveCoverImage = (url: string) => {
    setCoverImageUrl(url);
    setCoverModalState({ isOpen: false, url: "" });
    addToast({ type: "success", title: "Cover Banner Updated", message: "Studio cover banner has been saved." });
    if (currentRole === "teacher") {
      updateTeacherProfile({ coverImageUrl: url });
    }
  };

  const resetCoverImage = () => {
    const defaultUrl = "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=1200&auto=format&fit=crop&q=80";
    setCoverImageUrl(defaultUrl);
    addToast({ type: "info", title: "Cover Banner Reset", message: "Default studio banner restored." });
    if (currentRole === "teacher") {
      updateTeacherProfile({ coverImageUrl: defaultUrl });
    }
  };

  // 7. Shareable Slug Save
  const saveSlug = () => {
    const clean = slugEditValue.toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (!clean) return;
    setPublicSlug(clean);
    setIsEditingSlug(false);
    const origin = typeof window !== "undefined" ? window.location.origin : "https://lms-navy-psi.vercel.app";
    addToast({ type: "success", title: "Public Studio URL Updated", message: `New URL: ${origin}/tutors/${clean}` });
    if (currentRole === "teacher") {
      updateTeacherProfile({ publicSlug: clean });
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (currentRole === "super_admin") {
      setIsSavingProfile(true);

      try {
        const response = await api.superAdminProfile.update({
          fullName: profileData.fullName,
          preferredName: profileData.name,
          phone: profileData.phone,
          altPhone: profileData.altPhone,
          address: profileData.address,
          city: profileData.city,
          district: profileData.district,
          province: profileData.province,
          postalCode: profileData.postalCode,
          bio: profileData.bio,
          dateOfBirth: profileData.dob || null,
          gender: profileData.gender || null,
          languages: profileData.medium || null,
          rootAuthorityId: profileData.indexNumber || null,
        });


        if (!response.success) {
          throw new Error(response.message || "Profile update failed");
        }
        updateAuthUser({
          preferredName: profileData.name.trim(),
        });

        if (avatarFile) {
          const avatarResponse = await api.superAdminProfile.uploadAvatar(
            avatarFile
          );

          setSavedAvatarUrl(avatarResponse.data.avatarUrl);
          setAvatarFile(null);
          setAvatarPreviewUrl(null);

          refreshSuperAdminAvatar();
        }

        setIsEditing(false);

        addToast({
          type: "success",
          title: "Profile Saved",
          message: "Super Admin profile saved to database.",
        });
      } catch (error) {
        addToast({
          type: "error",
          title: "Save Failed",
          message:
            error instanceof Error
              ? error.message
              : "Unable to update Super Admin profile.",
        });
      } finally {
        setIsSavingProfile(false);
      }

      return;
    }

    if (currentRole === "teacher") {
      setIsSavingProfile(true);
      if (typeof window !== "undefined") {
        localStorage.setItem(`lms_dob_${currentUser.id || 'teacher'}`, profileData.dob || "");
        localStorage.setItem(`lms_gender_${currentUser.id || 'teacher'}`, profileData.gender || "");
        localStorage.setItem(`lms_medium_${currentUser.id || 'teacher'}`, profileData.medium || "");
        if (profileData.avatarUrl) {
          if (currentUser.id) {
            localStorage.setItem(`lms_avatar_${currentUser.id}`, profileData.avatarUrl);
          }
        } else {
          if (currentUser.id) {
            localStorage.removeItem(`lms_avatar_${currentUser.id}`);
          }
          localStorage.removeItem("lms_avatar_teacher");
        }
      }
      const success = await updateTeacherProfile({
        avatarUrl: profileData.avatarUrl,
        title: profileData.grade,
        bio: profileData.bio,
        specialization: subjectsList.join(", "),
        phone: profileData.phone,
        address: profileData.address,
        city: profileData.city,
        district: profileData.district,
        province: profileData.province,
        postalCode: profileData.postalCode,
        sltsRegNo: profileData.indexNumber,
        mediums: profileData.medium ? [profileData.medium] : selectedMediums,
        experienceYears: Number(experienceYears) || 0,
        qualifications: qualificationsList,
        accreditations: accreditationsList,
        bankAccounts: bankAccountsList,
        socialChannels: socialChannelsList,
        bankName,
        bankAccountName,
        bankAccountNumber,
        bankBranch,
        bankBranchCode,
        publicSlug,
        youtubeUrl,
        telegramUrl,
        whatsappNumber,
        websiteUrl,
        coverImageUrl,
        dob: profileData.dob,
        gender: profileData.gender
      });
      setIsSavingProfile(false);
      if (success) {
        setIsEditing(false);
      }
      return;
    }

    if (currentRole === "student") {
      setIsSavingProfile(true);
      const cleanPhone = (profileData.phone || "").trim();
      const cleanDob = (profileData.dob || "").trim();
      const cleanGender = (profileData.gender || "").trim();
      const cleanMedium = normalizeStudentMedium(profileData.medium);
      const cleanAddress = (profileData.address || "").trim();
      const cleanCity = (profileData.city || "").trim();
      const cleanDistrict = (profileData.district || "").trim();
      const cleanProvince = (profileData.province || "").trim();
      const cleanPostal = (profileData.postalCode || "").trim();
      const cleanBio = (profileData.bio || "").trim();
      const cleanIndex = (profileData.indexNumber || "").trim();
      const cleanExamYear = (profileData.examYear || "").trim();
      const cleanGuardianName = (profileData.guardianName || "").trim();
      const cleanGuardianPhone = (profileData.guardianPhone || "").trim();
      const cleanGuardianEmail = (profileData.guardianEmail || "").trim();
      const cleanGuardianRel = (profileData.guardianRelationship || "").trim();
      const cleanGuardianOcc = (profileData.guardianOccupation || "").trim();
      const cleanEmergency = (profileData.emergencyContact || "").trim();

      try {
        const nameParts = (profileData.fullName || profileData.name || "").trim().split(/\s+/).filter(Boolean);
        const firstName = nameParts[0] || "";
        const lastName = nameParts.slice(1).join(" ") || "";

        const response = await api.students.updateMyProfile({
          ...(firstName ? { firstName, lastName } : {}),
          ...(profileData.avatarUrl !== undefined ? { avatarUrl: profileData.avatarUrl } : {}),
          gradeLevel: profileData.grade || profileData.gradeLevel,
          section: profileData.classRoom || profileData.stream,
          phoneNumber: cleanPhone,
          dob: cleanDob,
          gender: cleanGender,
          medium: cleanMedium,
          address: cleanAddress,
          city: cleanCity,
          district: cleanDistrict,
          province: cleanProvince,
          postalCode: cleanPostal,
          indexNumber: cleanIndex,
          examYear: cleanExamYear,
          guardianName: cleanGuardianName,
          guardianPhone: cleanGuardianPhone,
          guardianEmail: cleanGuardianEmail,
          guardianRelationship: cleanGuardianRel,
          guardianOccupation: cleanGuardianOcc,
          emergencyContact: cleanEmergency,
          bio: cleanBio,
        });

        if (!response.success) {
          throw new Error(response.message || "Failed to update student profile");
        }

        const saved = response.data;
        const savedUser = saved?.user;
        const savedFullName = [savedUser?.firstName, savedUser?.lastName].filter(Boolean).join(" ") || profileData.fullName;

        setProfileData((prev) => ({
          ...prev,
          fullName: savedFullName,
          name: savedFullName || prev.name,
          preferredName: savedUser?.firstName || prev.preferredName,
          avatarUrl: savedUser?.avatarUrl ?? prev.avatarUrl,
          phone: typeof saved?.phoneNumber === "string" ? saved.phoneNumber : cleanPhone,
          dob: typeof saved?.dob === "string" ? saved.dob : cleanDob,
          gender: typeof saved?.gender === "string" ? saved.gender : cleanGender,
          medium: normalizeStudentMedium(typeof saved?.medium === "string" ? saved.medium : cleanMedium),
          address: typeof saved?.address === "string" ? saved.address : cleanAddress,
          city: typeof saved?.city === "string" ? saved.city : cleanCity,
          district: typeof saved?.district === "string" ? saved.district : cleanDistrict,
          province: typeof saved?.province === "string" ? saved.province : cleanProvince,
          postalCode: typeof saved?.postalCode === "string" ? saved.postalCode : cleanPostal,
          indexNumber: typeof saved?.indexNumber === "string" ? saved.indexNumber : cleanIndex,
          examYear: typeof saved?.examYear === "string" ? saved.examYear : cleanExamYear,
          guardianName: typeof saved?.guardianName === "string" ? saved.guardianName : cleanGuardianName,
          guardianPhone: typeof saved?.guardianPhone === "string" ? saved.guardianPhone : cleanGuardianPhone,
          guardianEmail: typeof saved?.guardianEmail === "string" ? saved.guardianEmail : cleanGuardianEmail,
          guardianRelationship: typeof saved?.guardianRelationship === "string" ? saved.guardianRelationship : cleanGuardianRel,
          guardianOccupation: typeof saved?.guardianOccupation === "string" ? saved.guardianOccupation : cleanGuardianOcc,
          emergencyContact: typeof saved?.emergencyContact === "string" ? saved.emergencyContact : cleanEmergency,
          bio: typeof saved?.bio === "string" ? saved.bio : cleanBio,
        }));

        if (typeof window !== "undefined") {
          const uid = currentUser.id || "student";
          localStorage.setItem(`lms_dob_${uid}`, cleanDob);
          localStorage.setItem(`lms_gender_${uid}`, cleanGender);
          localStorage.setItem(`lms_medium_${uid}`, cleanMedium);
          localStorage.setItem(`lms_phone_${uid}`, cleanPhone);
          localStorage.setItem(`lms_address_${uid}`, cleanAddress);
          localStorage.setItem(`lms_city_${uid}`, cleanCity);
          localStorage.setItem(`lms_district_${uid}`, cleanDistrict);
          localStorage.setItem(`lms_province_${uid}`, cleanProvince);
          localStorage.setItem(`lms_postal_${uid}`, cleanPostal);
          localStorage.setItem(`lms_bio_${uid}`, cleanBio);
          localStorage.setItem(`lms_index_${uid}`, cleanIndex);
          localStorage.setItem(`lms_exam_year_${uid}`, cleanExamYear);
          localStorage.setItem(`lms_guardian_name_${uid}`, cleanGuardianName);
          localStorage.setItem(`lms_guardian_phone_${uid}`, cleanGuardianPhone);
          localStorage.setItem(`lms_guardian_email_${uid}`, cleanGuardianEmail);
          localStorage.setItem(`lms_guardian_rel_${uid}`, cleanGuardianRel);
          localStorage.setItem(`lms_guardian_occ_${uid}`, cleanGuardianOcc);
          localStorage.setItem(`lms_emergency_${uid}`, cleanEmergency);
          if (profileData.avatarUrl) {
            localStorage.setItem(`lms_avatar_${uid}`, profileData.avatarUrl);
          }
        }

        const { user: _omitSavedUser, ...savedProfileFields } = saved || {};
        const savedGrade =
          (typeof saved?.gradeLevel === "string" && saved.gradeLevel.trim()) ||
          profileData.grade ||
          profileData.gradeLevel ||
          undefined;
        updateAuthUser({
          ...(savedUser?.firstName || firstName ? { firstName: savedUser?.firstName || firstName } : {}),
          ...(savedUser?.lastName !== undefined ? { lastName: savedUser.lastName } : { lastName }),
          ...(savedGrade ? { grade: savedGrade } : {}),
          avatarUrl: savedUser?.avatarUrl ?? profileData.avatarUrl,
          ...(saved ? { studentProfile: savedProfileFields } : {}),
        });

        setIsEditing(false);
        addToast({
          type: "success",
          title: "Profile Saved",
          message: "Student academic profile and identity updated successfully.",
        });
      } catch (error: unknown) {
        addToast({
          type: "error",
          title: "Save Failed",
          message: error instanceof Error ? error.message : "Unable to update Student profile.",
        });
      } finally {
        setIsSavingProfile(false);
      }
      return;
    }

    if (currentRole === "parent") {
      setIsSavingProfile(true);
      if (typeof window !== "undefined") {
        localStorage.setItem(`lms_dob_${currentUser.id || 'parent'}`, profileData.dob || "");
        localStorage.setItem(`lms_gender_${currentUser.id || 'parent'}`, profileData.gender || "");
        localStorage.setItem(`lms_medium_${currentUser.id || 'parent'}`, profileData.medium || "");
        localStorage.setItem(`lms_address_${currentUser.id || 'parent'}`, profileData.address || "");
        localStorage.setItem(`lms_bio_${currentUser.id || 'parent'}`, profileData.bio || "");
        if (profileData.phone) {
          localStorage.setItem(`lms_phone_${currentUser.id || 'parent'}`, profileData.phone);
        }
      }
      try {
        const nameParts = (profileData.fullName || profileData.name || "").trim().split(/\s+/);
        const firstName = nameParts[0] || "";
        const lastName = nameParts.slice(1).join(" ") || "";

        const response = await api.parents.updateMyProfile({
          firstName,
          lastName,
          avatarUrl: profileData.avatarUrl,
          phoneNumber: profileData.phone,
          dob: profileData.dob,
          gender: profileData.gender,
          medium: profileData.medium,
          address: profileData.address,
          bio: profileData.bio,
        });

        if (!response.success) {
          throw new Error(response.message || "Failed to update parent profile");
        }

        updateAuthUser({
          firstName,
          lastName,
          avatarUrl: profileData.avatarUrl,
        });

        setIsEditing(false);
        addToast({
          type: "success",
          title: "Profile Saved",
          message: "Parent contact profile and identity updated successfully.",
        });
      } catch (error: unknown) {
        addToast({
          type: "error",
          title: "Save Failed",
          message: error instanceof Error ? error.message : "Unable to update Parent profile.",
        });
      } finally {
        setIsSavingProfile(false);
      }
      return;
    }

    if (currentRole === "admin") {
      try {
        setIsSavingProfile(true);
        const fullNameStr = (profileData.fullName || profileData.name || "").trim();
        const nameParts = fullNameStr ? fullNameStr.split(/\s+/) : [];
        const firstName = nameParts[0] || undefined;
        const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : undefined;
        const avatarToSave = profileData.avatarUrl?.trim() ? profileData.avatarUrl.trim() : "";

        // Uses PATCH /api/v1/users/me (no student-specific fields sent, so studentBody is empty)
        const res = await api.students.updateMyProfile({
          firstName,
          lastName,
          avatarUrl: avatarToSave,
        });

        if (!res?.success) {
          throw new Error(res?.message || "Failed to save Central Admin profile.");
        }

        const savedUser = res.data?.user;
        updateAuthUser({
          ...(savedUser?.firstName !== undefined ? { firstName: savedUser.firstName } : firstName ? { firstName } : {}),
          ...(savedUser?.lastName !== undefined ? { lastName: savedUser.lastName } : lastName !== undefined ? { lastName } : {}),
          ...(savedUser?.avatarUrl !== undefined ? { avatarUrl: savedUser.avatarUrl ?? undefined } : {}),
        });

        setIsEditing(false);
        addToast({
          type: "success",
          title: "Profile Saved",
          message: "Your Central Admin profile changes have been saved.",
        });
      } catch (error: unknown) {
        addToast({
          type: "error",
          title: "Save Failed",
          message: error instanceof Error ? error.message : "Unable to update Central Admin profile.",
        });
      } finally {
        setIsSavingProfile(false);
      }
      return;
    }

    setIsEditing(false);
    addToast({
      type: "success",
      title: "Profile Saved",
      message: "Your profile information has been successfully updated!"
    });
  };

  return (
    <div className="space-y-6 pb-16 animate-in fade-in duration-300">
      {/* Top Header & Breadcrumb */}
      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
            <button
              onClick={() => setCurrentView("dashboard")}
              className="hover:text-primary transition-colors flex items-center gap-1 font-semibold"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Home</span>
            </button>
            <ChevronRight className="h-3 w-3 text-slate-400" />
            <span className="font-bold text-primary capitalize">
              {currentRole} Profile
            </span>
          </div>
          <h1 className="text-xl sm:text-3xl font-black text-foreground tracking-tight leading-snug">
            User Profile &amp; Records
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
            Manage your personal identity, academic records, and institutional credentials.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 shrink-0 pt-5 sm:pt-0">
          {currentRole === "teacher" && (
            <button
              type="button"
              onClick={() => setShowPublicPreview(true)}
              className="h-9 px-2.5 sm:px-3.5 rounded-xl bg-purple-50 border border-purple-200 hover:bg-purple-100 text-xs font-bold text-purple-700 transition-all inline-flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer shrink-0"
              title="Preview how students and visitors view your tutor studio profile"
            >
              <Eye className="h-3.5 w-3.5 text-purple-600 shrink-0" />
              <span className="hidden sm:inline">Preview Public Page</span>
            </button>
          )}

          {isEditing ? (
            <button
              type="button"
              onClick={handleSave}
              disabled={isSavingProfile}
              className="h-9 px-3 sm:px-4 rounded-xl bg-primary hover:bg-primary-hover text-xs font-bold text-white transition-all inline-flex items-center justify-center gap-1.5 shadow-sm shadow-primary/20 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Save className="h-3.5 w-3.5 shrink-0" />
              <span>{isSavingProfile ? "Saving..." : "Save"}</span>
            </button>
          ) : (
            <button
              type="button"
              aria-label="Edit Profile"
              title="Edit Profile"
              onClick={() => setIsEditing(true)}
              className="h-9 w-9 rounded-xl bg-primary hover:bg-primary-hover text-white transition-all inline-flex items-center justify-center shadow-sm shadow-primary/20 cursor-pointer shrink-0"
            >
              <Edit3 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Profile Hero Card */}
      <div className="relative rounded-3xl bg-white border border-border p-5 sm:p-7 shadow-[0_12px_32px_-8px_rgba(23,55,101,0.08)] overflow-hidden">
        {/* Background decorative gradient */}
        <div className="absolute top-0 right-0 w-96 h-36 bg-gradient-to-l from-primary-soft via-background/60 to-transparent pointer-events-none rounded-tr-3xl" />
        {currentRole !== "teacher" && currentRole !== "student" && (
          <div className="hidden sm:flex sm:absolute sm:top-5 sm:right-6 z-10 items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-primary-soft text-primary border border-primary-soft-border text-[11px] sm:text-xs font-bold whitespace-nowrap">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              {currentRole === "super_admin"
                ? "Platform Owner · Active"
                : currentRole === "parent" || currentRole === "admin"
                  ? "Active Parent Account"
                  : currentRole === "admin"
                    ? "Institute Admin · Active"
                    : "Active Enrolled Student"}
            </span>
          </div>
        )}

        <div className="relative flex flex-col lg:flex-row items-start lg:items-center gap-4 sm:gap-6">
          {/* Avatar + User Details side-by-side on mobile & desktop */}
          <div className={`flex ${isEditing ? "flex-col sm:flex-row" : "flex-row"} items-start sm:items-center gap-3.5 sm:gap-5 w-full lg:flex-1 min-w-0`}>
            {/* Avatar with photo preview & 6 System Presets */}
            <div className="flex flex-col items-start shrink-0">
              <div className="relative group">
                <div className="h-16 w-16 sm:h-28 sm:w-28 rounded-2xl sm:rounded-3xl bg-gradient-to-br from-primary to-primary-hover flex items-center justify-center overflow-hidden text-white text-2xl sm:text-4xl font-black shadow-lg shadow-primary/25 border-2 sm:border-4 border-white ring-2 ring-primary/10">
                  {currentRole === "super_admin" &&
                    (avatarPreviewUrl || savedAvatarImageUrl) ? (
                    <NextImage
                      src={avatarPreviewUrl || savedAvatarImageUrl || ""}
                      alt="Super Admin profile picture"
                      width={112}
                      height={112}
                      unoptimized
                      className="h-full w-full object-cover"
                    />
                  ) : profileData.avatarUrl ? (
                    <NextImage
                      src={profileData.avatarUrl}
                      alt={profileData.name}
                      width={112}
                      height={112}
                      unoptimized
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    profileData.name ? profileData.name.charAt(0).toUpperCase() : "T"
                  )}
                </div>

                {currentRole === "super_admin" && (
                  <input
                    id="super-admin-avatar-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleAvatarFileChange}
                    className="hidden"
                    aria-label="Select profile picture"
                  />
                )}

                {currentRole !== "super_admin" && (
                  <input
                    id="teacher-avatar-file-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleTeacherAvatarFileChange}
                    className="hidden"
                    aria-label="Select profile picture"
                  />
                )}

                {currentRole === "super_admin" ? (
                  isEditing && (
                    <label
                      htmlFor="super-admin-avatar-input"
                      className="absolute -bottom-1.5 -right-1.5 h-8 w-8 rounded-full bg-accent text-slate-900 flex items-center justify-center shadow-md border-2 border-white hover:scale-105 transition-transform cursor-pointer"
                      title="Change Avatar Photo"
                    >
                      <Camera className="h-4 w-4" />
                    </label>
                  )
                ) : (
                  isEditing && (
                    <label
                      htmlFor="teacher-avatar-file-input"
                      className="absolute -bottom-1.5 -right-1.5 h-8 w-8 rounded-full bg-primary text-white flex items-center justify-center shadow-md border-2 border-white hover:scale-105 transition-transform cursor-pointer"
                      title="Change Profile Photo"
                    >
                      <Camera className="h-4 w-4" />
                    </label>
                  )
                )}

                {currentRole !== "super_admin" && isEditing && profileData.avatarUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileData((prev) => ({ ...prev, avatarUrl: "" }));
                      if (typeof window !== "undefined") {
                        localStorage.removeItem(`lms_avatar_${currentUser.id || currentRole}`);
                      }
                      updateAuthUser({ avatarUrl: "" });
                      if (currentRole === "student") {
                        api.students.updateMyProfile({ avatarUrl: "" }).catch(() => { });
                      } else if (currentRole === "parent") {
                        api.parents.updateMyProfile({ avatarUrl: "" }).catch(() => { });
                      } else if (currentRole === "teacher") {
                        api.teachers.updateMyProfile({ avatarUrl: "" }).catch(() => { });
                      }
                      addToast({ type: "info", title: "Photo Removed", message: (currentRole === "student" || currentRole === "parent" || currentRole === "teacher") ? "Profile photo removed." : "Click 'Save Details' to persist this change." });
                    }}
                    title="Remove profile picture"
                    className="absolute -bottom-1.5 -left-1.5 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-red-50 text-red-600 shadow-md transition-transform hover:scale-105 hover:bg-red-100 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}

                {currentRole === "super_admin" &&
                  isEditing &&
                  savedAvatarUrl && (
                    <button
                      type="button"
                      onClick={handleDeleteAvatar}
                      disabled={isSavingProfile}
                      title="Remove profile picture"
                      aria-label="Remove profile picture"
                      className="absolute -bottom-1.5 -left-1.5 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-red-50 text-red-600 shadow-md transition-transform hover:scale-105 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M3 6h18" />
                        <path d="M8 6V4h8v2" />
                        <path d="M19 6l-1 14H6L5 6" />
                        <path d="M10 11v5" />
                        <path d="M14 11v5" />
                      </svg>
                    </button>
                  )}
              </div>

              {/* 6 System Presets Selector when Editing */}
              {isEditing && (
                <div className="mt-3.5 space-y-1.5 max-w-[280px]">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                    <Sparkles className="h-3 w-3 text-amber-500" />
                    <span>Choose Preset Avatar (6 Styles):</span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {EDUCATOR_AVATARS.map((preset, idx) => {
                      const isSelected = profileData.avatarUrl === preset.url;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleSelectSystemAvatar(preset.url, preset.title)}
                          title={preset.title}
                          className={`group relative h-9 w-9 sm:h-10 sm:w-10 rounded-xl overflow-hidden border-2 transition-all cursor-pointer hover:scale-110 shadow-2xs ${isSelected
                            ? "border-primary ring-2 ring-primary/30 scale-105"
                            : "border-slate-200 hover:border-primary/60 opacity-80 hover:opacity-100"
                            }`}
                        >
                          <NextImage
                            src={preset.url}
                            alt={preset.title}
                            width={40}
                            height={40}
                            unoptimized
                            className="h-full w-full object-cover"
                          />
                          {isSelected && (
                            <div className="absolute inset-0 bg-primary/40 flex items-center justify-center">
                              <Check className="h-3.5 w-3.5 text-white drop-shadow stroke-[3]" />
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            {/* User Details */}

            <div className="flex-1 min-w-0 space-y-1.5 sm:space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5">
                <h2 className="text-base sm:text-2xl font-black text-foreground leading-snug">
                  {profileData.fullName}
                </h2>
                {currentRole !== "teacher" && currentRole !== "student" && (
                  <span className="sm:hidden inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary-soft text-primary border border-primary-soft-border text-[10px] font-bold whitespace-nowrap">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                    {currentRole === "super_admin"
                      ? "Platform Owner · Active"
                      : currentRole === "parent" || currentRole === "admin"
                        ? "Active Parent Account"
                        : currentRole === "admin"
                          ? "Institute Admin · Active"
                          : "Active Enrolled Student"}
                  </span>
                )}
                {currentRole !== "teacher" && currentRole !== "parent" && (
                  <span className="px-2 sm:px-2.5 py-0.5 rounded-full bg-accent-soft text-accent-hover border border-[#fde4af] text-[10px] sm:text-[11px] font-bold capitalize whitespace-nowrap">
                    {currentRole === "super_admin"
                      ? "Master Super Admin • Platform Owner"
                      : currentRole}
                  </span>
                )}
                {currentRole !== "parent" && currentRole !== "admin" && (currentRole === "student" || profileData.stream) && (
                  <span className="px-2 sm:px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] sm:text-[11px] font-bold whitespace-nowrap">
                    {currentRole === "student"
                      ? profileData.grade || (profileData.gradeLevel ? `Grade ${profileData.gradeLevel}` : "Student")
                      : profileData.stream}
                  </span>
                )}
              </div>

              <p className="text-[11px] sm:text-sm text-slate-600 leading-relaxed max-w-2xl">
                {profileData.bio}
              </p>

              <div className="flex flex-wrap items-center gap-y-1.5 gap-x-3 sm:gap-x-4 pt-0.5 sm:pt-1 text-[11px] sm:text-xs text-slate-500">
                {(currentRole === "teacher" ||
                  currentRole === "super_admin" ||
                  Boolean(profileData.schoolName?.trim())) && (
                    <div className="flex items-center gap-1.5">
                      <School className="h-3.5 w-3.5 text-primary shrink-0" />
                      <span className="font-semibold text-slate-700">
                        {currentRole === "teacher"
                          ? "Online Tutor Studio & LMS"
                          : currentRole === "super_admin"
                            ? "Global Multi-Tenant SaaS Platform"
                            : profileData.schoolName}
                      </span>
                    </div>
                  )}
                {currentRole !== "student" && currentRole !== "admin" && profileData.classRoom && (
                  <div className="flex items-center gap-1.5">
                    <BookOpen className="h-3.5 w-3.5 text-primary" />
                    <span>{profileData.classRoom}</span>
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-primary" />
                  <span>{profileData.city ? `${profileData.city}, Sri Lanka` : "Sri Lanka"}</span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyId}
                  className={currentRole === "admin" ? "hidden" : "flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 transition-colors font-mono font-bold text-[11px] text-slate-700 cursor-pointer"}
                  title={
                    currentRole === "teacher"
                      ? "Click to copy Tutor ID"
                      : currentRole === "super_admin"
                        ? "Click to copy Master Root ID"
                        : "Click to copy Student ID"
                  }
                >
                  <span>
                    {currentRole === "teacher"
                      ? `Tutor ID: ${profileData.studentId}`
                      : currentRole === "super_admin"
                        ? `Root ID: ${profileData.studentId}`
                        : `ID: ${profileData.studentId}`}
                  </span>
                  {copiedId ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3 text-slate-400" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Student Compact Referral & Reward Progress Card */}
          {currentRole === "student" && (
            <div className="w-full lg:w-[340px] xl:w-[370px] shrink-0 flex flex-col items-stretch lg:items-end gap-2.5">
              <span className="self-start lg:self-end inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-soft text-primary border border-primary-soft-border text-xs font-bold">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Active Enrolled Student
              </span>

              {(isLoadingReferral || referralData?.referralProgramEnabled !== false) && (
                <div className="w-full rounded-2xl bg-background border border-primary-soft-border p-3.5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-primary/80 whitespace-nowrap">
                        Your Referral Code
                      </p>
                      {isLoadingReferral && !referralData ? (
                        <div className="h-5 w-32 mt-1 rounded-md bg-primary-soft-border animate-pulse" />
                      ) : (
                        <button
                          type="button"
                          onClick={handleCopyReferralCode}
                          disabled={!referralData?.referralCode}
                          title="Click to copy referral code"
                          className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-sm font-black tracking-wider text-foreground hover:text-primary transition-colors cursor-pointer disabled:cursor-default disabled:opacity-60 max-w-full"
                        >
                          <span className="truncate">{referralData?.referralCode || "—"}</span>
                          {referralData?.referralCode && (
                            <Copy className="h-3.5 w-3.5 text-primary/70 shrink-0" />
                          )}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:flex items-center gap-2 sm:gap-1.5 w-full sm:w-auto shrink-0">
                      <button
                        type="button"
                        onClick={handleCopyReferralLink}
                        disabled={!referralData?.referralCode}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 sm:py-1.5 rounded-xl bg-white hover:bg-primary-soft border border-primary-soft-border text-primary text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        title="Copy Referral Link"
                      >
                        <Copy className="h-3 w-3 shrink-0" />
                        <span>Copy Link</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleShareReferral}
                        disabled={!referralData?.referralCode}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 sm:py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        title="Share Referral"
                      >
                        <Share2 className="h-3 w-3 shrink-0" />
                        <span>Share</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Quick Performance Indicators */}
        {currentRole === "teacher" ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6 pt-5 border-t border-slate-100">
            <div className="p-3 rounded-2xl bg-background border border-border">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Enrolled Subscribers</p>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <span className="text-lg font-black text-primary font-mono">
                  {teacherProfile?.stats?.totalSubscribers ?? 0} Students
                </span>
                <span className="text-[10px] text-emerald-600 font-bold">
                  Across {teacherProfile?.stats?.totalPackages ?? 0} Batches
                </span>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-background border border-border">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Monthly Gross Revenue</p>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <span className="text-lg font-black text-amber-600 font-mono">
                  Rs. {(teacherProfile?.stats?.monthlyGrossRevenue ?? 0).toLocaleString()}
                </span>
                <span className="text-[10px] text-slate-500 font-semibold">Live Payouts</span>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-background border border-border">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Weekly Live Hours</p>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <span className="text-lg font-black text-foreground">
                  {teacherProfile?.stats?.totalCourses ? `${teacherProfile.stats.totalCourses * 2} Hours` : "0 Hours"}
                </span>
                <span className="text-[10px] text-emerald-600 font-bold">Live Stream Active</span>
              </div>
            </div>
          </div>
        ) : currentRole === "super_admin" ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6 pt-5 border-t border-slate-100">
            <div className="p-3 rounded-2xl bg-background border border-border">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Client Tenants</p>
              <div className="flex items-baseline gap-1.5 mt-0.5">


                <div className="flex items-baseline gap-1.5 mt-0.5">
                  <span className="text-lg font-black text-primary">
                    {tenantStatisticsLoading
                      ? "Loading..."
                      : tenantStatisticsError
                        ? "Unavailable"
                        : tenantStatistics
                          ? `${tenantStatistics.activeTenants.toLocaleString()} Active Clients`
                          : "Unavailable"}
                  </span>
                  <span className="text-[10px] text-emerald-600 font-bold">
                    Schools, Tutors &amp; Academies
                  </span>
                </div>


                <span className="text-[10px] text-emerald-600 font-bold">Schools, Tutors &amp; Academies</span>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-background border border-border">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Monthly SaaS MRR</p>
              <div className="flex items-baseline gap-1.5 mt-0.5">

                <span className="text-lg font-black text-amber-600 font-mono">
                  {monthlyMrrLoading
                    ? "Loading..."
                    : monthlyMrrError
                      ? "Unavailable"
                      : monthlyMrr
                        ? `${monthlyMrr.currency} ${monthlyMrr.monthlyMrr.toLocaleString("en-LK", {
                          minimumFractionDigits: 0,
                          maximumFractionDigits: 2,
                        })}`
                        : "Unavailable"}
                </span>
                <span className="text-[10px] text-slate-500 font-semibold">Recurring Platform Revenue</span>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-background border border-border">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Platform Students</p>
              <div className="flex items-baseline gap-1.5 mt-0.5">

                <span className="text-lg font-black text-foreground">
                  {studentStatisticsLoading
                    ? "Loading..."
                    : studentStatisticsError
                      ? "Unavailable"
                      : studentStatistics
                        ? `${studentStatistics.totalStudents.toLocaleString()} Students`
                        : "Unavailable"}
                </span>
                <span className="text-[10px] text-emerald-600 font-bold">
                  Registered Students Across Non-Archived Tenants
                </span>
              </div>
            </div>
          </div>
        ) : null}
      </div>


      {/* Profile Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-slate-200">
        {(currentRole === "teacher"
          ? [
            { id: "personal", label: "Tutor Studio Profile", icon: User },
            { id: "payout", label: "Bank & Payout Details", icon: CreditCard },
            { id: "social", label: "Public Studio & Social", icon: Globe },
            { id: "teaching", label: "Active Batches & Study Packages", icon: BookOpen },
            { id: "schedule", label: "Live Class Schedule & Meet", icon: Calendar }
          ]
          : currentRole === "super_admin"
            ? [
              { id: "personal", label: "Platform Director Credentials", icon: User }
            ]
            : currentRole === "parent" || currentRole === "admin"
              ? [
                { id: "personal", label: "Personal Details", icon: User }
              ]
              : [
                { id: "personal", label: "Personal Details", icon: User },
                { id: "academic", label: "Enrolled Tutors & Subjects", icon: GraduationCap },
                { id: "progress", label: "Learning Progress", icon: TrendingUp },
                { id: "timetable", label: "Online Assessment Schedule", icon: Calendar },
                { id: "sports", label: "Sports & Achievements", icon: Trophy }
              ]
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as ProfileTab)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${isActive
                ? "bg-primary text-white shadow-sm"
                : "bg-white text-slate-600 hover:text-primary hover:bg-primary-soft border border-slate-200"
                }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: PERSONAL DETAILS                                            */}
      {/* =================================================================== */}
      {activeTab === "personal" && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {currentRole === "teacher" ? (
            !isEditing ? (
              /* =================================================================== */
              /* 1. VIEW PROFILE PAGE – READ-ONLY TUTOR PROFILE DASHBOARD            */
              /* =================================================================== */
              <div className="space-y-6 animate-in fade-in duration-200">
                {/* Header with Edit Details Button */}
                <div className="space-y-1 pb-1">
                  <div className="flex items-start justify-between gap-2.5">
                    <h3 className="font-extrabold text-sm sm:text-base text-foreground flex items-start sm:items-center gap-2 leading-snug min-w-0">
                      <User className="h-4 w-4 text-primary shrink-0 mt-0.5 sm:mt-0" />
                      <span>Tutor Studio Profile &amp; Faculty Credentials</span>
                    </h3>

                    <button
                      type="button"
                      onClick={() => setIsEditing(true)}
                      className="flex items-center gap-1.5 sm:gap-2 px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-primary-soft text-primary hover:bg-primary-soft-border border border-primary-soft-border font-bold text-[11px] sm:text-xs shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Edit3 className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary shrink-0" />
                      <span>Edit Details</span>
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Official personal identification, studio profile details, and Ministry of Education service registration.
                  </p>
                </div>

                {/* Subject Specializations & Modules (Attractive Badges/Chips) */}
                <div className="bg-white rounded-3xl border border-border p-4 sm:p-6 shadow-xs space-y-3">
                  <div className="flex items-start sm:items-center justify-between gap-2">
                    <h4 className="font-extrabold text-xs text-foreground flex items-start sm:items-center gap-2 uppercase tracking-wide leading-snug min-w-0">
                      <Award className="h-4 w-4 text-primary shrink-0 mt-0.5 sm:mt-0" />
                      <span>Subject Specializations &amp; Teaching Modules</span>
                    </h4>
                    <span className="text-[11px] font-bold text-slate-400 whitespace-nowrap shrink-0">
                      {subjectsList.length} {subjectsList.length === 1 ? "Subject" : "Subjects"}
                    </span>
                  </div>
                  {subjectsList.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {subjectsList.map((subj) => (
                        <span
                          key={subj}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary-soft text-foreground border border-primary-soft-border text-xs font-bold shadow-2xs hover:border-primary transition-colors"
                        >
                          <BookOpen className="h-3.5 w-3.5 text-primary" />
                          <span>{subj}</span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic py-1">
                      No subject specializations listed yet. Click &quot;Edit Details&quot; above to add your subjects and modules.
                    </p>
                  )}
                </div>

                {/* Clean Information Cards Grid (No input borders or form-like elements) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Card 1: Personal Information */}
                  <div className="bg-white rounded-3xl border border-border p-5 sm:p-6 shadow-xs space-y-4">
                    <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                      <User className="h-4 w-4 text-primary" />
                      <h4 className="font-extrabold text-sm text-foreground">Personal Information</h4>
                    </div>
                    <div className="space-y-3.5">
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Full Legal Name</span>
                        <p className="text-sm font-semibold text-slate-800 mt-0.5">{profileData.fullName || "—"}</p>
                      </div>
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Display / Preferred Name</span>
                        <p className="text-sm font-semibold text-slate-800 mt-0.5">{profileData.name || "—"}</p>
                      </div>
                      <div className="grid grid-cols-2 gap-4 pt-1">
                        <div>
                          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Date of Birth</span>
                          <p className="text-xs font-semibold text-slate-800 mt-1 flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 text-slate-400" />
                            <span>{profileData.dob || "Not specified"}</span>
                          </p>
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Gender</span>
                          <p className="text-xs font-semibold text-slate-800 mt-1">
                            {profileData.gender ? (
                              <span className="inline-block px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-xs font-bold">
                                {profileData.gender}
                              </span>
                            ) : (
                              "Not specified"
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Card 2: Professional / Faculty Credentials */}
                  <div className="bg-white rounded-3xl border border-border p-5 sm:p-6 shadow-xs space-y-4">
                    <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                      <ShieldCheck className="h-4 w-4 text-primary" />
                      <h4 className="font-extrabold text-sm text-foreground">Faculty Credentials</h4>
                    </div>
                    <div className="space-y-3.5">
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Teacher Service / Faculty ID</span>
                        <p className="text-sm font-mono font-bold text-primary mt-0.5">{profileData.studentId || "FAC-2897"}</p>
                      </div>
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">SLTS Registration Number</span>
                        <p className="text-sm font-mono font-semibold text-slate-800 mt-0.5">{profileData.indexNumber || "Not Registered"}</p>
                      </div>
                      <div className="grid grid-cols-2 gap-4 pt-1">
                        <div>
                          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Academic Title</span>
                          <p className="text-xs font-semibold text-slate-800 mt-1">{profileData.grade || "Faculty Member"}</p>
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">A/L Experience</span>
                          <p className="text-xs font-bold text-primary mt-1">{experienceYears} Years in Service</p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Card 3: Contact Information */}
                  <div className="bg-white rounded-3xl border border-border p-5 sm:p-6 shadow-xs space-y-4">
                    <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                      <Phone className="h-4 w-4 text-primary" />
                      <h4 className="font-extrabold text-sm text-foreground">Contact Information</h4>
                    </div>
                    <div className="space-y-3.5">
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Primary Mobile Phone</span>
                        {profileData.phone ? (
                          <a
                            href={`tel:${profileData.phone}`}
                            className="inline-flex items-center gap-2 text-sm font-bold text-primary hover:underline mt-0.5"
                          >
                            <Phone className="h-3.5 w-3.5 text-primary" />
                            <span>{profileData.phone}</span>
                          </a>
                        ) : (
                          <p className="text-sm text-slate-400 italic mt-0.5">Not provided</p>
                        )}
                      </div>
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Institutional Email</span>
                        <div className="flex items-center gap-2 mt-0.5">
                          <a
                            href={`mailto:${profileData.email}`}
                            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-800 hover:text-primary"
                          >
                            <Mail className="h-3.5 w-3.5 text-slate-400" />
                            <span>{profileData.email}</span>
                          </a>
                        </div>
                      </div>
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Residential Address</span>
                        <p className="text-xs font-semibold text-slate-800 mt-1 flex items-start gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                          <span>
                            {[profileData.address, profileData.city, profileData.district, profileData.province]
                              .map((v) => v?.trim())
                              .filter(Boolean)
                              .join(", ") || "Sri Lanka"}
                          </span>
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Card 4: Teaching Preferences & Mediums */}
                  <div className="bg-white rounded-3xl border border-border p-5 sm:p-6 shadow-xs space-y-4">
                    <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                      <BookOpen className="h-4 w-4 text-primary" />
                      <h4 className="font-extrabold text-sm text-foreground">Teaching Preferences</h4>
                    </div>
                    <div className="space-y-3.5">
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Primary Medium of Study</span>
                        <p className="mt-1">
                          <span className="inline-block px-3 py-1 rounded-xl bg-primary-soft text-primary font-bold text-xs border border-primary-soft-border">
                            {profileData.medium || "English"}
                          </span>
                        </p>
                      </div>
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Languages of Instruction</span>
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {selectedMediums.length > 0 ? (
                            selectedMediums.map((med) => (
                              <span
                                key={med}
                                className="px-3 py-1 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs border border-slate-200"
                              >
                                {med}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-slate-400 italic">None specified</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Curriculum Focus</span>
                        <p className="text-xs font-semibold text-slate-700 mt-1">
                          Sri Lanka G.C.E. Advanced Level &amp; Secondary Education
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Card 5: Personal Statement / Bio (Full Width) */}
                  <div className="md:col-span-2 bg-white rounded-3xl border border-border p-5 sm:p-6 shadow-xs space-y-3">
                    <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                      <FileText className="h-4 w-4 text-primary" />
                      <h4 className="font-extrabold text-sm text-foreground">Personal Statement &amp; Teaching Philosophy</h4>
                    </div>
                    {profileData.bio ? (
                      <blockquote className="p-4 rounded-2xl bg-gradient-to-r from-background to-background border-l-4 border-primary text-xs sm:text-sm text-slate-700 leading-relaxed italic">
                        &ldquo;{profileData.bio}&rdquo;
                      </blockquote>
                    ) : (
                      <p className="text-xs text-slate-400 italic py-2">
                        No personal statement or bio provided yet. Click &quot;Edit Details&quot; to introduce your coaching style, academic ethos, and achievements to prospective students.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* =================================================================== */
              /* 2. EDIT DETAILS PAGE – FORM-BASED EDITING DESIGN                    */
              /* =================================================================== */
              <div className="space-y-6 animate-in fade-in duration-200">
                {/* Form Header Card */}
                <div className="bg-white rounded-3xl border border-primary-soft-border p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="font-extrabold text-base text-foreground flex items-center gap-2">
                      <Edit3 className="h-4 w-4 text-primary" />
                      <span>Edit Tutor Studio Profile</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Update your official credentials, teaching specializations, contact info, and profile bio.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setIsEditing(false)}
                      className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={isSavingProfile}
                      className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{isSavingProfile ? "Saving..." : "Save Details"}</span>
                    </button>
                  </div>
                </div>

                <form onSubmit={handleSave} className="space-y-6">
                  {/* Group 1: Personal Identification */}
                  <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-5">
                    <div className="pb-3 border-b border-slate-100 flex items-center gap-2">
                      <User className="h-4 w-4 text-primary" />
                      <h4 className="font-extrabold text-sm text-foreground">1. Personal Identification</h4>
                    </div>

                    {/* Tutor Profile Avatar Uploader */}
                    <div className="p-4 rounded-2xl bg-gradient-to-r from-background to-background border border-primary-soft flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-4">
                        <div className="relative group shrink-0">
                          <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl bg-primary text-white flex items-center justify-center font-black text-2xl overflow-hidden border-2 border-white shadow-md">
                            {profileData.avatarUrl ? (
                              <NextImage src={profileData.avatarUrl} alt={profileData.name} width={80} height={80} unoptimized className="h-full w-full object-cover" />
                            ) : (
                              profileData.name ? profileData.name.charAt(0).toUpperCase() : "T"
                            )}
                          </div>
                          <label
                            htmlFor="teacher-avatar-file-input"
                            className="absolute -bottom-1 -right-1 h-7 w-7 rounded-full bg-primary text-white hover:bg-primary-hover border-2 border-white flex items-center justify-center shadow cursor-pointer transition-transform hover:scale-105"
                            title="Upload Photo"
                          >
                            <Camera className="h-3.5 w-3.5" />
                          </label>
                        </div>

                        <div className="space-y-1">
                          <h5 className="font-extrabold text-xs text-foreground flex items-center gap-1.5 uppercase tracking-wide">
                            <Camera className="h-3.5 w-3.5 text-primary" />
                            <span>Tutor Profile Photo</span>
                          </h5>
                          <p className="text-[11px] text-slate-500">
                            Square JPG, PNG or WebP image. Maximum 5 MB.
                          </p>
                          {profileData.avatarUrl && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                              <CheckCircle2 className="h-3 w-3" /> Custom Photo Active
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-stretch sm:self-auto justify-end flex-wrap">
                        <label
                          htmlFor="teacher-avatar-file-input"
                          className="px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1.5"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          <span>Upload Photo</span>
                        </label>

                        <button
                          type="button"
                          onClick={() => setAvatarModalOpen(true)}
                          className="px-3.5 py-2 rounded-xl bg-white border border-primary-soft-border hover:bg-emerald-50 text-primary text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 shadow-2xs"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Presets</span>
                        </button>

                        {profileData.avatarUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setProfileData((prev) => ({ ...prev, avatarUrl: "" }));
                              if (typeof window !== "undefined") {
                                localStorage.removeItem(`lms_avatar_${currentUser.id || 'teacher'}`);
                              }
                              addToast({ type: "info", title: "Photo Removed", message: "Click 'Save Details' to persist this change." });
                            }}
                            className="p-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-bold transition-colors cursor-pointer"
                            title="Remove Photo"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          Full Legal Name <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={profileData.fullName}
                          onChange={(e) => setProfileData({ ...profileData, fullName: e.target.value })}
                          className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                          placeholder="e.g. Sakiththiyan Thankavelu"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          Display / Preferred Name <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={profileData.name}
                          onChange={(e) => setProfileData({ ...profileData, name: e.target.value })}
                          className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                          placeholder="e.g. Sakith"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Date of Birth</label>
                        <input
                          type="date"
                          value={profileData.dob}
                          onChange={(e) => setProfileData({ ...profileData, dob: e.target.value })}
                          className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Gender</label>
                        <CustomSelect
                          value={profileData.gender}
                          onChange={(e) => setProfileData({ ...profileData, gender: e.target.value })}
                          className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary bg-white cursor-pointer"
                        >
                          <option value="">Select Gender</option>
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                        </CustomSelect>
                      </div>
                    </div>
                  </div>

                  {/* Group 2: Professional & Faculty Credentials */}
                  <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-5">
                    <div className="pb-3 border-b border-slate-100 flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-primary" />
                      <h4 className="font-extrabold text-sm text-foreground">2. Professional &amp; Faculty Credentials</h4>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                          <span>Teacher Service / Faculty ID</span>
                          <span className="text-[10px] text-slate-400 font-normal">Assigned by Administration</span>
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            readOnly
                            disabled
                            value={profileData.studentId || "FAC-2897"}
                            className="w-full h-10 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono font-bold text-primary cursor-not-allowed"
                          />
                          <Lock className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-3.5" />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          Sri Lanka Teachers&apos; Service (SLTS) Reg Number
                        </label>
                        <input
                          type="text"
                          value={profileData.indexNumber}
                          onChange={(e) => setProfileData({ ...profileData, indexNumber: e.target.value })}
                          placeholder="e.g. SLTS-2024-9841"
                          className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs font-mono focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Academic Title / Position</label>
                        <input
                          type="text"
                          value={profileData.grade}
                          onChange={(e) => setProfileData({ ...profileData, grade: e.target.value })}
                          placeholder="e.g. Senior Faculty Member · A/L Masterclass Lead"
                          className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Years of A/L Coaching Experience</label>
                        <div className="flex items-center gap-3">
                          <input
                            type="number"
                            min={0}
                            max={50}
                            value={experienceYears}
                            onChange={(e) => setExperienceYears(Number(e.target.value) || 0)}
                            className="w-32 h-10 px-3.5 rounded-xl border border-slate-300 text-xs font-bold text-primary focus:outline-none focus:border-primary"
                          />
                          <span className="text-xs font-bold text-slate-600">Years in Active Service</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Group 3: Contact Details & Residential Address */}
                  <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-5">
                    <div className="pb-3 border-b border-slate-100 flex items-center gap-2">
                      <Phone className="h-4 w-4 text-primary" />
                      <h4 className="font-extrabold text-sm text-foreground">3. Contact &amp; Residential Details</h4>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          Mobile Phone Number <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="tel"
                          required
                          value={profileData.phone}
                          onChange={(e) => setProfileData({ ...profileData, phone: e.target.value })}
                          placeholder="+94 77 123 4567"
                          className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Email Address (Institutional)</label>
                        <input
                          type="email"
                          value={profileData.email}
                          onChange={(e) => setProfileData({ ...profileData, email: e.target.value })}
                          className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                        />
                      </div>

                      <div className="md:col-span-2 space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Residential Street Address</label>
                        <input
                          type="text"
                          value={profileData.address}
                          onChange={(e) => setProfileData({ ...profileData, address: e.target.value })}
                          placeholder="e.g. No. 12, Temple Road"
                          className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">City / Town</label>
                        <input
                          type="text"
                          value={profileData.city}
                          onChange={(e) => setProfileData({ ...profileData, city: e.target.value })}
                          placeholder="e.g. Jaffna"
                          className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">District</label>
                        <input
                          type="text"
                          value={profileData.district}
                          onChange={(e) => setProfileData({ ...profileData, district: e.target.value })}
                          placeholder="e.g. Jaffna"
                          className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Group 4: Teaching Preferences & Subject Specializations */}
                  <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-5">
                    <div className="pb-3 border-b border-slate-100 flex items-center gap-2">
                      <BookOpen className="h-4 w-4 text-primary" />
                      <h4 className="font-extrabold text-sm text-foreground">4. Teaching Preferences &amp; Specializations</h4>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Primary Medium of Study</label>
                        <CustomSelect
                          value={profileData.medium || "English"}
                          onChange={(e) => setProfileData({ ...profileData, medium: e.target.value })}
                          className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs bg-white font-medium cursor-pointer focus:outline-none focus:border-primary"
                        >
                          <option value="English">English</option>
                          <option value="Sinhala">Sinhala</option>
                          <option value="Tamil">Tamil</option>
                          <option value="Bilingual (English / Sinhala)">Bilingual (English / Sinhala)</option>
                          <option value="Bilingual (English / Tamil)">Bilingual (English / Tamil)</option>
                          <option value="Trilingual (English / Sinhala / Tamil)">Trilingual (English / Sinhala / Tamil)</option>
                        </CustomSelect>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Languages of Instruction</label>
                        <div className="flex flex-wrap gap-2 pt-1">
                          {["English", "Sinhala", "Tamil"].map((med) => {
                            const isSel = selectedMediums.includes(med);
                            return (
                              <button
                                key={med}
                                type="button"
                                onClick={() => {
                                  setSelectedMediums((prev) =>
                                    prev.includes(med) ? prev.filter((m) => m !== med) : [...prev, med]
                                  );
                                }}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${isSel
                                  ? "bg-primary text-white border-primary"
                                  : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                                  }`}
                              >
                                {isSel ? `✓ ${med}` : `+ ${med}`}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Subject Specializations Manager (Inline) */}
                    <div className="pt-2 border-t border-slate-100 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <label className="font-extrabold text-xs text-foreground flex items-center gap-1.5 uppercase tracking-wide">
                            <Award className="h-3.5 w-3.5 text-primary" />
                            <span>Subject Specializations &amp; Modules</span>
                          </label>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Add and manage the subjects students search for on your tutor profile.
                          </p>
                        </div>

                        {!showSubjectInput && (
                          <button
                            type="button"
                            onClick={() => setShowSubjectInput(true)}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all shadow-xs cursor-pointer self-start sm:self-auto"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Add Subject</span>
                          </button>
                        )}
                      </div>

                      {showSubjectInput && (
                        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-primary/30 shadow-xs">
                          <input
                            type="text"
                            value={newSubjectInput}
                            onChange={(e) => setNewSubjectInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addSubject(newSubjectInput);
                              }
                            }}
                            placeholder="Type subject name (e.g. Combined Mathematics, Applied Mechanics)"
                            className="flex-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 focus:outline-none focus:border-primary"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => addSubject(newSubjectInput)}
                            className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-colors cursor-pointer"
                          >
                            Add
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowSubjectInput(false);
                              setNewSubjectInput("");
                            }}
                            className="px-2.5 py-1.5 rounded-lg text-slate-500 hover:text-slate-700 text-xs font-bold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {subjectsList.map((subj) => (
                          <span
                            key={subj}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-foreground border border-primary-soft-border text-xs font-bold shadow-2xs group hover:border-primary transition-colors"
                          >
                            <span>{subj}</span>
                            <button
                              type="button"
                              onClick={() => deleteSubject(subj)}
                              className="h-4 w-4 rounded-full flex items-center justify-center text-slate-400 group-hover:text-red-500 hover:bg-red-50 transition-colors cursor-pointer"
                              title={`Remove ${subj}`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                        {subjectsList.length === 0 && (
                          <p className="text-xs text-slate-400 italic">No subject specializations listed yet. Click &quot;+ Add Subject&quot; above.</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Group 5: Personal Statement / Bio */}
                  <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-4">
                    <div className="pb-3 border-b border-slate-100 flex items-center gap-2">
                      <FileText className="h-4 w-4 text-primary" />
                      <h4 className="font-extrabold text-sm text-foreground">5. Personal Statement &amp; Bio</h4>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-700">Personal Statement / Bio</label>
                      <textarea
                        rows={4}
                        value={profileData.bio}
                        onChange={(e) => setProfileData({ ...profileData, bio: e.target.value })}
                        placeholder="Share your coaching philosophy, academic track record, and achievements to inspire students..."
                        className="w-full p-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary leading-relaxed"
                      />
                    </div>
                  </div>

                  {/* Bottom Action Bar */}
                  <div className="p-4 rounded-2xl bg-white border border-primary-soft-border shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
                    <p className="text-xs text-slate-500 font-medium">
                      Review all changes before submitting to ensure your public tutor profile is accurate.
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setIsEditing(false)}
                        className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleSave}
                        disabled={isSavingProfile}
                        className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>{isSavingProfile ? "Saving..." : "Save Details"}</span>
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            )
          ) : (
            /* NON-TEACHER ROLES (Student, Parent, Super Admin) */
            <div className="space-y-6">
              <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                  <div>
                    <h3 className="font-extrabold text-base text-foreground flex items-center gap-2">
                      <User className="h-4 w-4 text-primary" />
                      <span>
                        {currentRole === "super_admin"
                          ? "Platform Directorate Master Credentials"
                          : "General Information"}
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {currentRole === "super_admin"
                        ? "Master administrator credentials, root authority, and global tenant control specifications."
                        : currentRole === "admin"
                          ? "Official administrator account details and contact information."
                          : "Official personal identification and student academic registration."}
                    </p>
                  </div>
                </div>

                <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Full Name */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700">Full Legal Name</label>
                    {isEditing ? (
                      <input
                        type="text"
                        value={profileData.fullName}
                        onChange={(e) => setProfileData({ ...profileData, fullName: e.target.value })}
                        className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                      />
                    ) : (
                      <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                        {profileData.fullName || "—"}
                      </p>
                    )}
                  </div>

                  {/* Preferred Name */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700">Display / Preferred Name</label>
                    {isEditing ? (
                      <input
                        type="text"
                        value={profileData.name}
                        onChange={(e) => setProfileData({ ...profileData, name: e.target.value })}
                        className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                      />
                    ) : (
                      <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                        {profileData.name || "—"}
                      </p>
                    )}
                  </div>

                  {/* Student ID & Exam Index Number (Hidden for Parents) */}
                  {currentRole !== "parent" && currentRole !== "admin" && (
                    <>
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          {currentRole === "super_admin"
                            ? "Platform Master Root ID"
                            : "Student Admission / Reg Number"}
                        </label>
                        <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-mono font-bold text-primary">
                          {profileData.studentId || "—"}
                        </p>
                      </div>

                      {/* Exam Index Number */}
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          {currentRole === "super_admin"
                            ? "Master Root Authority Identifier"
                            : `Exam Index Number ${profileData.examYear ? `(${profileData.examYear})` : ""}`.trim()}
                        </label>
                        {isEditing ? (
                          <input
                            type="text"
                            value={profileData.indexNumber}
                            onChange={(e) => setProfileData({ ...profileData, indexNumber: e.target.value })}
                            className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs font-mono focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                          />
                        ) : (
                          <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-mono font-semibold text-slate-900">
                            {profileData.indexNumber || profileData.studentId || "—"}
                          </p>
                        )}
                      </div>
                    </>
                  )}

                  {/* Email Address */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700">Email Address (Institutional)</label>
                    {isEditing ? (
                      <input
                        type="email"
                        value={profileData.email}
                        readOnly={currentRole === "super_admin"}
                        onChange={(e) => {
                          if (currentRole !== "super_admin") {
                            setProfileData({
                              ...profileData,
                              email: e.target.value,
                            });
                          }
                        }}
                        className={`w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 ${currentRole === "super_admin" ? "bg-slate-100 cursor-not-allowed" : ""
                          }`}
                      />
                    ) : (
                      <div className="flex items-center justify-between p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                        <span>{profileData.email}</span>
                        {currentRole !== "parent" && currentRole !== "admin" && (
                          <span className="flex items-center gap-1 text-[10px] text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                            <CheckCircle2 className="h-3 w-3" /> Verified
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Phone Number */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700">Mobile Phone Number</label>
                    {isEditing ? (
                      <input
                        type="text"
                        value={profileData.phone}
                        onChange={(e) => setProfileData({ ...profileData, phone: e.target.value })}
                        placeholder="e.g. 077 123 4567"
                        className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                      />
                    ) : (
                      <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                        {profileData.phone || "—"}
                      </p>
                    )}
                  </div>

                  {/* Date of Birth & Gender */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-700">Date of Birth</label>
                      {isEditing ? (
                        <input
                          type="date"
                          value={profileData.dob}
                          onChange={(e) => setProfileData({ ...profileData, dob: e.target.value })}
                          className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                        />
                      ) : (
                        <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                          {profileData.dob || "—"}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-700">Gender</label>
                      {isEditing ? (
                        <CustomSelect
                          value={profileData.gender}
                          onChange={(e) => setProfileData({ ...profileData, gender: e.target.value })}
                          className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                        >
                          <option value="">Select Gender</option>
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                        </CustomSelect>
                      ) : (
                        <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                          {profileData.gender || "—"}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Medium of Study */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700">
                      {currentRole === "super_admin" || currentRole === "admin" ? "Preferred Language" : "Medium of Study"}
                    </label>
                    {isEditing ? (
                      <CustomSelect
                        value={normalizeStudentMedium(profileData.medium)}
                        onChange={(e) => setProfileData({ ...profileData, medium: e.target.value })}
                        className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs bg-white font-medium cursor-pointer"
                      >
                        <option value="">Select Medium</option>
                        {STANDARD_MEDIUM_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                        {profileData.medium && !STANDARD_MEDIUM_OPTIONS.includes(normalizeStudentMedium(profileData.medium)) && (
                          <option value={normalizeStudentMedium(profileData.medium)}>
                            {normalizeStudentMedium(profileData.medium)}
                          </option>
                        )}
                      </CustomSelect>
                    ) : (
                      <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                        {normalizeStudentMedium(profileData.medium) || "—"}
                      </p>
                    )}
                  </div>

                  {/* Residential Address */}
                  <div className="md:col-span-2 space-y-1.5">
                    <label className="text-xs font-bold text-slate-700">Residential Street Address</label>
                    {isEditing ? (
                      <input
                        type="text"
                        value={profileData.address}
                        onChange={(e) => setProfileData({ ...profileData, address: e.target.value })}
                        placeholder="Enter your residential street address"
                        className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                      />
                    ) : (
                      <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                        {(() => {
                          const seen = new Set<string>();
                          const parts = [
                            profileData.address,
                            profileData.city,
                            profileData.district,
                            profileData.province,
                          ]
                            .map((value) => value?.trim())
                            .filter((value): value is string => {
                              if (!value) return false;
                              const key = value.toLowerCase();
                              if (seen.has(key)) return false;
                              seen.add(key);
                              return true;
                            });
                          return parts.length > 0 ? parts.join(", ") : "—";
                        })()}
                      </p>
                    )}
                  </div>

                  {/* Bio Statement */}
                  <div className="md:col-span-2 space-y-1.5">
                    <label className="text-xs font-bold text-slate-700">Personal Statement / Bio</label>
                    {isEditing ? (
                      <textarea
                        rows={3}
                        value={profileData.bio}
                        onChange={(e) => setProfileData({ ...profileData, bio: e.target.value })}
                        className="w-full p-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary leading-relaxed"
                      />
                    ) : (
                      <p className="p-3 rounded-xl bg-background border border-slate-200 text-xs text-slate-700 leading-relaxed">
                        {profileData.bio}
                      </p>
                    )}
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* PARENT & GUARDIAN CARD (Student only) */}
          {currentRole === "student" && (
            <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-6">
              <div className="pb-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <h3 className="font-extrabold text-base text-foreground flex items-start sm:items-center gap-2 leading-snug">
                    <Users className="h-4 w-4 text-primary shrink-0 mt-1 sm:mt-0" />
                    <span>Parent &amp; Guardian Information</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    Contact information for emergencies, parent-teacher conferences, and academic communications.
                  </p>
                </div>
                {isEditing && (
                  <span className="text-xs font-bold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200 whitespace-nowrap shrink-0 self-start sm:self-auto">
                    Editing Mode Active
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Primary Contact Name */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">Primary Guardian Name</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={profileData.guardianName}
                      onChange={(e) => setProfileData({ ...profileData, guardianName: e.target.value })}
                      className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                    />
                  ) : (
                    <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                      {profileData.guardianName || "Not registered"}
                    </p>
                  )}
                </div>

                {/* Relationship */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">Relationship to Student</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={profileData.guardianRelationship}
                      onChange={(e) => setProfileData({ ...profileData, guardianRelationship: e.target.value })}
                      className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                    />
                  ) : (
                    <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                      {profileData.guardianRelationship || "Not specified"}
                    </p>
                  )}
                </div>

                {/* Contact Phone */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">Primary Contact Phone</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={profileData.guardianPhone}
                      onChange={(e) => setProfileData({ ...profileData, guardianPhone: e.target.value })}
                      className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                    />
                  ) : (
                    <div className="flex items-center justify-between p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                      <span>{profileData.guardianPhone || "Not specified"}</span>
                      {profileData.guardianPhone && (
                        <a
                          href={`tel:${profileData.guardianPhone}`}
                          className="text-[10px] text-primary font-bold hover:underline"
                        >
                          Call Guardian
                        </a>
                      )}
                    </div>
                  )}
                </div>

                {/* Contact Email */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">Guardian Email</label>
                  {isEditing ? (
                    <input
                      type="email"
                      value={profileData.guardianEmail}
                      onChange={(e) => setProfileData({ ...profileData, guardianEmail: e.target.value })}
                      className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                    />
                  ) : (
                    <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                      {profileData.guardianEmail || "Not specified"}
                    </p>
                  )}
                </div>

                {/* Occupation */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">Guardian Occupation / Workplace</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={profileData.guardianOccupation}
                      onChange={(e) => setProfileData({ ...profileData, guardianOccupation: e.target.value })}
                      className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                    />
                  ) : (
                    <p className="p-2.5 rounded-xl bg-background border border-slate-200 text-xs font-semibold text-slate-900">
                      {profileData.guardianOccupation || "Not specified"}
                    </p>
                  )}
                </div>

                {/* Emergency Contact */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">Emergency Contact (24/7)</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={profileData.emergencyContact}
                      onChange={(e) => setProfileData({ ...profileData, emergencyContact: e.target.value })}
                      className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                    />
                  ) : (
                    <p className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800">
                      {profileData.emergencyContact || "Not specified"}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TEACHER TAB 2: ACTIVE BATCHES & STUDY PACKAGES                      */}
      {/* =================================================================== */}
      {currentRole === "teacher" && activeTab === "teaching" && (
        <div className="space-y-6 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h3 className="font-extrabold text-base text-foreground flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-primary" />
                  <span>Active Study Packages &amp; Teaching Batches</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Published subscription packages, enrolled student counts, monthly fee metrics, and syllabus delivery.
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setCurrentView("teaching")}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-sm transition-colors cursor-pointer self-start sm:self-auto"
                >
                  <Video className="h-3.5 w-3.5" />
                  <span>Launch Teaching Studio</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Workload Metric KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="bg-background rounded-2xl p-4 border border-border shadow-2xs">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Active Packages</span>
                <p className="text-2xl font-black text-primary mt-1 font-mono">
                  {teacherProfile?.stats?.totalPackages ?? teacherProfile?.packages?.length ?? 0}{" "}
                  {(teacherProfile?.stats?.totalPackages ?? teacherProfile?.packages?.length ?? 0) === 1 ? "Package" : "Packages"}
                </p>
                <p className="text-[10px] text-emerald-700 font-bold mt-1">
                  {(teacherProfile?.stats?.totalPackages ?? teacherProfile?.packages?.length ?? 0) > 0 ? "Open for Enrolment" : "None Published"}
                </p>
              </div>

              <div className="bg-background rounded-2xl p-4 border border-border shadow-2xs">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Subscribed Students</span>
                <p className="text-2xl font-black text-foreground mt-1 font-mono">
                  {teacherProfile?.stats?.totalSubscribers ?? 0} Students
                </p>
                <p className="text-[10px] text-slate-500 mt-1">
                  Across {teacherProfile?.stats?.totalPackages ?? teacherProfile?.packages?.length ?? 0} Batches
                </p>
              </div>

              <div className="bg-background rounded-2xl p-4 border border-border shadow-2xs">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Weekly Live Delivery</span>
                <p className="text-2xl font-black text-foreground mt-1 font-mono">
                  {teacherProfile?.stats?.totalCourses ? `${teacherProfile.stats.totalCourses * 2} Hours` : "0 Hours"}
                </p>
                <p className="text-[10px] text-slate-500 mt-1">Studio &amp; Google Meet</p>
              </div>

              <div className="bg-background rounded-2xl p-4 border border-border shadow-2xs">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Monthly Batch Gross</span>
                <p className="text-2xl font-black text-amber-600 mt-1 font-mono">
                  Rs. {(teacherProfile?.stats?.monthlyGrossRevenue ?? 0).toLocaleString()}
                </p>
                <p className="text-[10px] text-emerald-700 font-bold mt-1">90% Tutor Payout Share</p>
              </div>
            </div>

            {/* Active Study Packages Cards */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-sm text-foreground">Published Packages &amp; Cohort Deliverables</h4>
                <span className="text-[11px] font-semibold text-slate-500">Auto-billed monthly per subscriber</span>
              </div>

              {tutorPackagesList && tutorPackagesList.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {tutorPackagesList.map((course, idx) => (
                    <div
                      key={course.id || idx}
                      className="p-5 rounded-2xl border border-border bg-background hover:border-primary-soft-border hover:shadow-xs transition-all space-y-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${course.badgeColor}`}>
                              {course.code}
                            </span>
                            <span className="text-[11px] font-semibold text-slate-500">{course.tier}</span>
                          </div>
                          <h4 className="font-extrabold text-sm text-foreground mt-1.5">{course.title}</h4>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-xs font-mono font-black text-primary block">
                            {course.fee}
                          </span>
                          <span className="text-[10px] text-slate-500 font-semibold">
                            {course.students} Subscribers
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 text-xs bg-white p-3 rounded-xl border border-slate-100">
                        <div>
                          <span className="text-[10px] font-bold text-slate-400 uppercase">Monthly Package Gross</span>
                          <p className="font-bold text-foreground font-mono">{course.monthlyGross}</p>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold text-slate-400 uppercase">Delivery Format</span>
                          <p className="font-semibold text-slate-800 line-clamp-1">{course.delivery}</p>
                        </div>
                        <div className="col-span-2">
                          <span className="text-[10px] font-bold text-slate-400 uppercase">Live Online Time Slot</span>
                          <p className="font-bold text-primary">{course.schedule}</p>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-500 font-medium">Syllabus Completion</span>
                          <span className="font-bold text-primary">
                            {course.unitsDone} of {course.unitsTotal} Units ({course.progress}%)
                          </span>
                        </div>
                        <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-primary to-primary rounded-full transition-all"
                            style={{ width: `${course.progress}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                        <button
                          type="button"
                          onClick={() => setCurrentView("syllabus_builder")}
                          className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>Manage Syllabus &amp; Notes</span>
                          <ChevronRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCurrentView("assignments")}
                          className="text-[11px] font-bold text-slate-600 hover:text-primary transition-colors cursor-pointer"
                        >
                          Submissions &amp; Coursework &rarr;
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-12 px-4 rounded-2xl border-2 border-dashed border-slate-200 bg-background space-y-3">
                  <div className="h-12 w-12 rounded-2xl bg-emerald-50 text-primary flex items-center justify-center mx-auto">
                    <BookOpen className="h-6 w-6" />
                  </div>
                  <h4 className="font-extrabold text-sm text-foreground">No Active Study Packages or Batches</h4>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    You have not published any study packages or cohorts yet. Launch the Teaching Studio or Syllabus Builder to set up your curriculum and start enrolling students.
                  </p>
                  <div className="pt-2 flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setCurrentView("teaching")}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
                    >
                      <Video className="h-3.5 w-3.5" />
                      <span>Launch Teaching Studio</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCurrentView("syllabus_builder")}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Create Course / Syllabus</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TEACHER TAB 3: LIVE CLASS SCHEDULE & MEET LINKS                     */}
      {/* =================================================================== */}
      {currentRole === "teacher" && activeTab === "schedule" && (
        <div className="space-y-6 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h3 className="font-extrabold text-base text-foreground flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-primary" />
                  <span>Weekly Live Class Schedule &amp; Online Studio Sessions</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Day-by-day live stream timetable, interactive doubt clearing clinics, and Google Meet room access.
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setCurrentView("live_schedule")}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary text-white hover:bg-primary-hover font-bold text-xs shadow-2xs transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Manage Live Classes</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadTeacherTimetable}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-border-strong text-primary hover:bg-primary-soft font-bold text-xs shadow-2xs transition-colors cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Download Live Schedule</span>
                </button>
              </div>
            </div>

            {/* Day Selector Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const).map((day) => (
                <button
                  key={day}
                  type="button"
                  onClick={() => setSelectedScheduleDay(day)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${selectedScheduleDay === day
                    ? "bg-primary text-white shadow-xs"
                    : "bg-background text-slate-600 hover:bg-primary-soft border border-slate-200"
                    }`}
                >
                  {day}
                </button>
              ))}
            </div>

            {/* Day Schedule Notice Banner */}
            <div className="p-3.5 rounded-2xl bg-background border border-primary-soft-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-primary">
              <div className="flex items-center gap-2.5">
                <span className={`h-2.5 w-2.5 rounded-full ${dayLiveSessions.length > 0 ? "bg-emerald-500 animate-pulse" : "bg-slate-300"} shrink-0`} />
                <span className="font-bold">
                  {dayLiveSessions.length > 0
                    ? `Active Live Schedule for ${selectedScheduleDay} · Online Teaching Studio (${dayLiveSessions.length} ${dayLiveSessions.length === 1 ? 'Session' : 'Sessions'})`
                    : `No Live Stream Scheduled for ${selectedScheduleDay}`}
                </span>
              </div>
              <span className={`font-mono font-bold text-[11px] bg-white px-2.5 py-1 rounded-full border ${dayLiveSessions.length > 0 ? "border-primary-soft-border text-primary" : "border-slate-200 text-slate-400"} self-start sm:self-auto`}>
                {dayLiveSessions.length > 0 ? "Studio Streaming Active" : "No Streams"}
              </span>
            </div>

            {/* Live Session Cards */}
            <div className="space-y-3">
              {dayLiveSessions && dayLiveSessions.length > 0 ? (
                dayLiveSessions.map((slot, idx) => (
                  <div
                    key={idx}
                    className="p-5 rounded-2xl border border-border bg-white hover:border-primary-soft-border shadow-2xs hover:shadow-xs transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="flex items-start sm:items-center gap-3.5">
                      <div className="h-12 w-28 rounded-xl bg-primary-soft text-primary flex flex-col items-center justify-center font-bold shrink-0">
                        <span className="text-[11px] font-black">{slot.type}</span>
                        <span className="text-[9px] text-slate-500 font-mono mt-0.5">{slot.time}</span>
                      </div>

                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-extrabold text-sm text-foreground">{slot.subject}</span>
                          {slot.isLive && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              Live Session
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          Target: <span className="font-semibold text-slate-700">{slot.cohort}</span> · Platform:{" "}
                          <span className="font-semibold text-primary">{slot.platform}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-start md:self-auto shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100 w-full md:w-auto justify-end">
                      {slot.meetCode ? (
                        <a
                          href={slot.meetCode.startsWith("http") ? slot.meetCode : `https://${slot.meetCode}`}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
                        >
                          <Video className="h-3.5 w-3.5" />
                          <span>Launch Google Meet</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setCurrentView("content_vault")}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                        >
                          <span>Open Vault</span>
                          <ChevronRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center py-12 px-4 rounded-2xl border-2 border-dashed border-slate-200 bg-background space-y-3">
                  <div className="h-12 w-12 rounded-2xl bg-emerald-50 text-primary flex items-center justify-center mx-auto">
                    <Calendar className="h-6 w-6" />
                  </div>
                  <h4 className="font-extrabold text-sm text-foreground">
                    No Live Classes Scheduled for {selectedScheduleDay}
                  </h4>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    There are no live classes scheduled for this day in your timetable. You can schedule a new live session or adjust your timetable anytime.
                  </p>
                  <div className="pt-2 flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setCurrentView("live_schedule")}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Manage Live Schedule</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}



      {/* =================================================================== */}
      {/* TEACHER TAB: BANK & PAYOUT DETAILS                                  */}
      {/* =================================================================== */}
      {currentRole === "teacher" && activeTab === "payout" && (
        <div className="space-y-6 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-6">
            <div className="pb-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-base text-foreground flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-primary" />
                  <span>Tuition Revenue Payout &amp; Direct Deposit Settings</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Register and manage your Sri Lankan commercial bank accounts for automatic monthly tuition disbursements.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setBankModalState({
                    isOpen: true,
                    mode: "add",
                    data: {
                      id: "",
                      bankName: "Commercial Bank of Ceylon",
                      bankAccountName: profileData.fullName || "",
                      bankAccountNumber: "",
                      bankBranch: "",
                      bankBranchCode: "",
                      isPrimary: bankAccountsList.length === 0
                    }
                  });
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Bank Account</span>
              </button>
            </div>

            {/* Payout Terms & Rate Card */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-primary-soft to-background border border-primary-soft-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-primary text-white flex items-center justify-center font-bold shrink-0 shadow-xs">
                  <DollarSign className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="font-extrabold text-sm text-foreground">90% Guaranteed Tutor Payout Share</h4>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Monthly student tuition subscriptions are directly disbursed to your primary bank account on the 1st of every calendar month.
                  </p>
                </div>
              </div>
              <div className="text-right sm:border-l sm:border-primary-soft-border sm:pl-5 shrink-0">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Settlement Cycle</span>
                <p className="font-black text-sm text-primary">1st of Every Month</p>
              </div>
            </div>

            {/* Bank Accounts List */}
            <div className="space-y-3">
              <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
                <Building2 className="h-4 w-4 text-primary" />
                <span>Registered Direct Deposit Accounts ({bankAccountsList.length})</span>
              </h4>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {bankAccountsList.map((account, idx) => (
                  <div
                    key={account.id || idx}
                    className={`p-5 rounded-2xl border transition-all space-y-3 shadow-2xs group ${account.isPrimary
                      ? "bg-gradient-to-br from-white to-background border-primary ring-1 ring-primary/20"
                      : "bg-white border-border hover:border-slate-400"
                      }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Building2 className="h-4 w-4 text-primary" />
                          <h5 className="font-extrabold text-sm text-foreground">{account.bankName}</h5>
                        </div>
                        {account.isPrimary ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold">
                            <Check className="h-3 w-3 text-emerald-600" />
                            <span>Primary Payout Account</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPrimaryBankAccount(idx)}
                            className="text-[10px] font-bold text-slate-500 hover:text-primary bg-slate-100 hover:bg-primary-soft px-2 py-0.5 rounded-md border border-slate-200 transition-colors cursor-pointer"
                          >
                            Set as Primary
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setBankModalState({
                              isOpen: true,
                              mode: "edit",
                              index: idx,
                              data: { ...account }
                            });
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-primary hover:bg-slate-50 transition-colors cursor-pointer"
                          title="Edit Bank Account"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteBankAccount(idx)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                          title="Delete Bank Account"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-1 text-xs">
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Account Holder Legal Name</span>
                        <p className="font-semibold text-slate-800">{account.bankAccountName || "N/A"}</p>
                      </div>

                      <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200 font-mono">
                        <div>
                          <span className="text-[10px] text-slate-400 block font-sans font-bold">Account Number</span>
                          <span className="font-bold text-primary text-xs">
                            ••••••••{account.bankAccountNumber.slice(-4) || "1234"}
                          </span>
                        </div>
                        <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 font-sans">
                          Verified
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                        <span>Branch: <strong className="text-slate-700">{account.bankBranch || "Main"}</strong></span>
                        {account.bankBranchCode && (
                          <span>Code: <strong className="font-mono text-slate-700">{account.bankBranchCode}</strong></span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}

                {bankAccountsList.length === 0 && (
                  <div className="md:col-span-2 p-8 text-center rounded-2xl border border-dashed border-slate-300 space-y-2">
                    <CreditCard className="h-8 w-8 text-slate-400 mx-auto" />
                    <p className="text-xs font-bold text-slate-600">No bank accounts registered.</p>
                    <p className="text-[11px] text-slate-400">Click &quot;Add Bank Account&quot; to link your direct deposit account for tuition income.</p>
                  </div>
                )}
              </div>
            </div>


          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TEACHER TAB: PUBLIC STUDIO & SOCIAL ECOSYSTEM                       */}
      {/* =================================================================== */}
      {currentRole === "teacher" && activeTab === "social" && (
        <div className="space-y-6 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-6">
            <div className="pb-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-base text-foreground flex items-center gap-2">
                  <Globe className="h-4 w-4 text-primary" />
                  <span>Public Studio URL &amp; Student Social Channels</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Manage your shareable student-facing studio URL slug, video lectures, and community channels.
                </p>
              </div>
              <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    const origin = typeof window !== "undefined" ? window.location.origin : "https://lms-navy-psi.vercel.app";
                    window.open(`${origin}/tutors/${publicSlug}`, "_blank");
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 font-bold text-xs shadow-xs transition-colors cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-emerald-700" />
                  <span>Open Live Page</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPublicPreview(true)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100 font-bold text-xs shadow-xs transition-colors cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5 text-purple-600" />
                  <span>Preview Modal</span>
                </button>
              </div>
            </div>

            {/* Public URL Slug Card */}
            <div className="p-4 rounded-2xl bg-background border border-border space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700">Custom Shareable Tutor URL Slug</label>
                {!isEditingSlug ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSlugEditValue(publicSlug);
                      setIsEditingSlug(true);
                    }}
                    className="flex items-center gap-1 text-xs font-bold text-primary hover:underline cursor-pointer"
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>Edit Slug</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingSlug(false)}
                      className="text-xs text-slate-500 hover:text-slate-700 font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={saveSlug}
                      className="px-2.5 py-0.5 rounded-lg bg-primary text-white text-xs font-bold hover:bg-primary-hover cursor-pointer"
                    >
                      Save Slug
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="flex-1 flex items-center h-10 rounded-xl border border-slate-300 bg-white overflow-hidden px-3">
                  <span className="text-xs text-slate-400 font-mono select-none">
                    {typeof window !== "undefined" ? `${window.location.origin}/tutors/` : "https://lms-navy-psi.vercel.app/tutors/"}
                  </span>
                  {isEditingSlug ? (
                    <input
                      type="text"
                      value={slugEditValue}
                      onChange={(e) => setSlugEditValue(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                      placeholder="your-tutor-handle"
                      className="flex-1 text-xs font-mono font-bold text-primary focus:outline-none"
                      autoFocus
                    />
                  ) : (
                    <span className="text-xs font-mono font-bold text-primary">{publicSlug}</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const origin = typeof window !== "undefined" ? window.location.origin : "https://lms-navy-psi.vercel.app";
                    const fullUrl = `${origin}/tutors/${publicSlug}`;
                    navigator.clipboard?.writeText(fullUrl);
                    addToast({
                      type: "info",
                      title: "Studio Link Copied",
                      message: `${fullUrl} copied to clipboard.`
                    });
                  }}
                  className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Link</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                Share this link on WhatsApp, Facebook, and flyers so prospective students can browse your study packages and enroll directly.
              </p>
            </div>

            {/* Studio Cover Banner Selection */}
            <div className="p-4 rounded-2xl bg-background border border-border space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-xs text-slate-800 uppercase tracking-wide">Studio Cover Banner</h4>
                  <p className="text-[11px] text-slate-500">Custom branded cover banner displayed at the top of your student studio.</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCoverModalState({ isOpen: true, url: coverImageUrl });
                    }}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-primary text-white hover:bg-primary-hover text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>Change Banner</span>
                  </button>
                  <button
                    type="button"
                    onClick={resetCoverImage}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-100 text-xs font-bold transition-colors cursor-pointer"
                    title="Reset to default banner"
                  >
                    Reset
                  </button>
                </div>
              </div>

              <div className="relative h-32 rounded-2xl overflow-hidden border border-slate-200 bg-slate-900 shadow-inner">
                <NextImage
                  src={coverImageUrl}
                  alt="Studio Cover"
                  width={600}
                  height={128}
                  unoptimized
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent flex items-end justify-between p-4 text-white">
                  <div>
                    <span className="text-[10px] uppercase font-bold tracking-wider text-amber-300">Live Studio Banner</span>
                    <h5 className="font-black text-sm">{profileData.fullName}</h5>
                  </div>
                  <span className="text-[10px] font-mono bg-white/20 backdrop-blur-xs px-2 py-0.5 rounded-md">
                    1200 x 400
                  </span>
                </div>
              </div>
            </div>

            {/* Connected Social & Community Channels */}
            <div className="space-y-4 pt-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
                    <Share2 className="h-4 w-4 text-primary" />
                    <span>Connected Social &amp; Community Channels ({socialChannelsList.length})</span>
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Connect your YouTube, Telegram, WhatsApp, TikTok, and other platforms so students can follow your lectures.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSocialModalState({
                      isOpen: true,
                      mode: "add",
                      data: {
                        id: "",
                        platform: "youtube",
                        title: "",
                        url: ""
                      }
                    });
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Social Channel</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {socialChannelsList.map((channel, idx) => {
                  const plat = channel.platform.toLowerCase();
                  let badgeBg = "bg-slate-100 text-slate-800 border-slate-200";
                  let icon = "🌐";

                  if (plat === "youtube") {
                    badgeBg = "bg-red-50 text-red-700 border-red-200";
                    icon = "▶";
                  } else if (plat === "telegram") {
                    badgeBg = "bg-sky-50 text-sky-700 border-sky-200";
                    icon = "✈";
                  } else if (plat === "whatsapp") {
                    badgeBg = "bg-emerald-50 text-emerald-700 border-emerald-200";
                    icon = "💬";
                  } else if (plat === "tiktok") {
                    badgeBg = "bg-slate-900 text-white border-slate-800";
                    icon = "🎵";
                  } else if (plat === "facebook") {
                    badgeBg = "bg-blue-50 text-blue-700 border-blue-200";
                    icon = "f";
                  } else if (plat === "linkedin") {
                    badgeBg = "bg-indigo-50 text-indigo-700 border-indigo-200";
                    icon = "in";
                  }

                  const targetUrl = plat === "whatsapp" && !channel.url.startsWith("http")
                    ? `https://wa.me/${channel.url.replace(/[^0-9]/g, "")}`
                    : channel.url;

                  return (
                    <div
                      key={channel.id || idx}
                      className="p-4 rounded-2xl bg-white border border-border shadow-2xs hover:shadow-xs hover:border-primary transition-all space-y-3 group"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-lg text-xs font-bold border flex items-center gap-1 ${badgeBg}`}>
                            <span>{icon}</span>
                            <span className="capitalize">{channel.platform}</span>
                          </span>
                        </div>

                        <div className="flex items-center gap-1">
                          <a
                            href={targetUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                            title="Visit Channel"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              setSocialModalState({
                                isOpen: true,
                                mode: "edit",
                                index: idx,
                                data: { ...channel }
                              });
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-primary hover:bg-slate-50 transition-colors cursor-pointer"
                            title="Edit Channel"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteSocialChannel(idx)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            title="Delete Channel"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <h5 className="font-extrabold text-xs text-foreground">{channel.title}</h5>
                        <p className="text-[11px] text-slate-500 font-mono truncate">{channel.url}</p>
                      </div>
                    </div>
                  );
                })}

                {socialChannelsList.length === 0 && (
                  <div className="sm:col-span-2 p-8 text-center rounded-2xl border border-dashed border-slate-300 space-y-2">
                    <Share2 className="h-8 w-8 text-slate-400 mx-auto" />
                    <p className="text-xs font-bold text-slate-600">No social channels connected yet.</p>
                    <p className="text-[11px] text-slate-400">Click &quot;Add Social Channel&quot; to connect YouTube, Telegram, or WhatsApp.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STUDENT TABS (Only for student / parent roles)                      */}
      {/* =================================================================== */}
      {currentRole !== "teacher" && (
        <>
          {/* TAB 2: ENROLLED TUTORS & ACTIVE SUBJECTS                         */}
          {activeTab === "academic" && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-6">
                <div>
                  <h3 className="font-extrabold text-base text-foreground flex items-center gap-2">
                    <GraduationCap className="h-4 w-4 text-primary" />
                    <span>Enrolled Tutors &amp; Active Subject Batches</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Active tuition subscriptions under independent educators, weekly live lecture schedules, and monthly access passes.
                  </p>
                </div>

                {/* Tuition Hub & Subscription Details Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-4 rounded-2xl bg-background border border-border space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Enrolled Courses</span>
                    <p className="font-black text-sm text-foreground">
                      {enrolledCourses.length > 0 ? `${enrolledCourses.length} Enrolled ${enrolledCourses.length === 1 ? "Course" : "Courses"}` : "0 Enrolled"}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {enrolledCourses.length > 0 ? enrolledCourses.map((c) => c.title).slice(0, 2).join(", ") : "No courses enrolled"}
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-background border border-border space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Target Academic Stage
                    </span>
                    <p className="font-black text-sm text-foreground">
                      {profileData.grade || "Grade 12"}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {profileData.stream || profileData.classRoom || "Tuition Cohort"}
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-background border border-border space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Tuition Subscriptions</span>
                    <p className="font-black text-sm text-primary">
                      {enrolledCourses.length > 0 ? `${enrolledCourses.length} Active ${enrolledCourses.length === 1 ? "Pass" : "Passes"}` : "0 Active Passes"}
                    </p>
                    <p className="text-[11px] text-emerald-600 font-semibold">
                      {enrolledCourses.length > 0 ? "Bank Slips Verified • Paid" : "Enroll to activate passes"}
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-background border border-border space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Weekly Live Classes</span>
                    <p className="font-black text-sm text-foreground">
                      {enrolledCourses.reduce((acc: number, c) => acc + (Array.isArray(c.liveClasses) ? c.liveClasses.length : 0), 0)} Scheduled
                    </p>
                    <p className="text-[11px] text-slate-500">Google Meet &amp; Video Vault</p>
                  </div>
                </div>

                {/* Enrolled Subjects & Tutors List */}
                <div className="space-y-3 pt-4 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-bold text-sm text-foreground leading-snug">Active Tuition Classes &amp; Tutors</h4>
                    <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200 whitespace-nowrap shrink-0">
                      {enrolledCourses.length} Active {enrolledCourses.length === 1 ? "Batch" : "Batches"}
                    </span>
                  </div>

                  {isLoadingEnrolledCourses ? (
                    <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200">
                      <Loader2 className="h-6 w-6 animate-spin text-primary mx-auto mb-2" />
                      <p className="text-xs font-semibold text-slate-600">Loading enrolled courses &amp; tutors...</p>
                    </div>
                  ) : enrolledCourses.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {enrolledCourses.map((course, idx: number) => {
                        const teacherName = course.teacher?.user
                          ? `${course.teacher.user.firstName || ''} ${course.teacher.user.lastName || ''}`.trim()
                          : course.teacherName || "Assigned Educator";
                        const nextLive = Array.isArray(course.liveClasses) && course.liveClasses.length > 0 ? course.liveClasses[0] : null;
                        const gradeLabel = (course.gradeLevel || course.gradeName || profileData.grade || "").trim();
                        const subjectLabel = (course.subject || profileData.stream || "Tuition Batch").trim();
                        const batchMetaText =
                          gradeLabel && subjectLabel && gradeLabel.toLowerCase() !== subjectLabel.toLowerCase()
                            ? `${gradeLabel} • ${subjectLabel}`
                            : gradeLabel || subjectLabel;

                        return (
                          <div
                            key={course.id || idx}
                            className="p-4 sm:p-5 rounded-2xl border border-emerald-200 bg-white flex flex-col justify-between gap-4 transition-all hover:shadow-md"
                          >
                            <div className="space-y-3">
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-extrabold text-sm text-slate-900 leading-snug min-w-0">{course.title}</span>
                                <span className="text-[10px] font-mono font-bold text-primary bg-primary-soft px-2 py-0.5 rounded-md border border-primary-soft-border whitespace-nowrap shrink-0">
                                  {course.code || "BATCH"}
                                </span>
                              </div>
                              <div>
                                <p className="text-xs font-bold text-slate-800">{teacherName}</p>
                                <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                                  {batchMetaText}
                                </p>
                              </div>

                              {nextLive ? (
                                <div className="p-2.5 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center gap-2 text-xs">
                                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                                  <span className="font-extrabold text-primary whitespace-nowrap shrink-0">Next Live:</span>
                                  <span className="font-bold text-slate-800 truncate">{nextLive.title || "Scheduled Class"}</span>
                                </div>
                              ) : (
                                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs text-slate-600">
                                  <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                                  <span className="font-semibold text-slate-700 whitespace-nowrap shrink-0">Tuition Status:</span>
                                  <span className="font-medium text-slate-500 truncate">Live Access Active</span>
                                </div>
                              )}

                              {Array.isArray(course.assignments) && course.assignments.length > 0 && (
                                <div className="flex items-center gap-1.5 text-[11px] text-slate-600 font-medium">
                                  <FileText className="h-3.5 w-3.5 text-primary" />
                                  <span>{course.assignments.length} Coursework / Assessments</span>
                                </div>
                              )}
                            </div>

                            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>{course.enrollmentType === 'PACKAGE' ? `Package: ${course.packageName || 'Active'}` : 'Enrolled'}</span>
                              </span>

                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedCourseId(course.id || "");
                                  setCurrentView("courses");
                                }}
                                className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                              >
                                <span>Open Course</span>
                                <ExternalLink className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-3">
                      <GraduationCap className="h-10 w-10 text-slate-400 mx-auto" />
                      <p className="text-sm font-bold text-slate-700">No Enrolled Subject Batches Found</p>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        You are not currently enrolled in any course batches. Explore tuition packages and live masterclasses to get started.
                      </p>
                      <button
                        type="button"
                        onClick={() => setCurrentView("courses")}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>Browse Available Courses</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* =================================================================== */}
          {/* TAB: ONLINE ASSESSMENT SCHEDULE & MODEL PAPERS                     */}
          {/* =================================================================== */}
          {activeTab === "timetable" && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="bg-white rounded-3xl border border-border p-4 sm:p-7 shadow-xs space-y-5 sm:space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                  <div className="min-w-0">
                    <h3 className="font-extrabold text-base text-foreground flex items-start sm:items-center gap-2 leading-snug">
                      <Calendar className="h-4 w-4 text-primary shrink-0 mt-1 sm:mt-0" />
                      <span>Online Masterclass Assessments &amp; Model Paper Schedule</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                      Scheduled online model paper dates, timed portal submission windows, proctoring details, and live mentor discussion slots.
                    </p>
                  </div>

                  <div className="inline-flex items-center gap-1.5 sm:gap-2 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl bg-primary-soft text-primary font-bold text-[11px] sm:text-xs border border-primary-soft-border self-start sm:self-auto whitespace-nowrap shrink-0">
                    <Video className="h-3.5 w-3.5 shrink-0" />
                    <span>Live Online Proctored</span>
                  </div>
                </div>

                {/* Exams Grid */}
                {assignments && assignments.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {assignments.slice(0, 4).map((asg: Assignment & { teacherName?: string }) => (
                      <div
                        key={asg.id}
                        className="bg-background rounded-2xl border border-border p-4 sm:p-5 shadow-2xs hover:shadow-md hover:border-primary-soft-border transition-all space-y-3.5 sm:space-y-4 overflow-hidden"
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <span className="inline-block max-w-full truncate px-2 py-0.5 rounded-md bg-primary-soft text-primary text-[10px] font-bold uppercase tracking-wider">
                              {asg.subjectName || "Coursework"}
                            </span>
                            <h4 className="font-extrabold text-sm text-foreground mt-1.5 leading-snug break-words">
                              {asg.title}
                            </h4>
                          </div>

                          <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-amber-50 text-amber-700 font-extrabold text-[10px] sm:text-[11px] border border-amber-200 whitespace-nowrap shrink-0">
                            {asg.maxMarks} Marks
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 text-xs bg-white p-3 rounded-xl border border-border">
                          <div className="flex items-start gap-2 text-slate-700 min-w-0">
                            <Calendar className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="text-[10px] text-slate-400 font-medium leading-tight">Due Date</p>
                              <p className="font-bold text-[11px] sm:text-xs leading-snug mt-0.5">{asg.dueDate ? new Date(asg.dueDate).toLocaleDateString() : "Open Submission"}</p>
                            </div>
                          </div>

                          <div className="flex items-start gap-2 text-slate-700 min-w-0">
                            <Clock className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="text-[10px] text-slate-400 font-medium leading-tight">Session Window</p>
                              <p className="font-bold text-[11px] sm:text-xs leading-snug mt-0.5">Active Window</p>
                            </div>
                          </div>

                          <div className="flex items-start gap-2 text-slate-700 min-w-0">
                            <Video className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="text-[10px] text-slate-400 font-medium leading-tight">Exam Platform</p>
                              <p className="font-bold text-[11px] sm:text-xs leading-snug mt-0.5 truncate">Apex Portal</p>
                            </div>
                          </div>

                          <div className="flex items-start gap-2 text-slate-700 min-w-0">
                            <ShieldCheck className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="text-[10px] text-slate-400 font-medium leading-tight">Mode</p>
                              <p className="font-bold text-[11px] sm:text-xs text-primary leading-snug mt-0.5">Web Proctored</p>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border text-xs">
                          <span className="text-slate-500 text-[11px] truncate">
                            Mentor: <span className="text-slate-800 font-bold">{asg.teacherName || "Assigned Faculty"}</span>
                          </span>
                          <span className="text-[10px] sm:text-[11px] text-emerald-700 font-bold bg-emerald-50 px-2 sm:px-2.5 py-0.5 rounded-full border border-emerald-200 whitespace-nowrap shrink-0">
                            Active Assessment ✓
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-8 text-center rounded-2xl border border-dashed border-border bg-white text-xs text-slate-500">
                    No formal examinations or assessments scheduled for your profile currently.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =================================================================== */}
          {/* TAB: LEARNING PROGRESS & SYLLABUS MASTERY                           */}
          {/* =================================================================== */}
          {activeTab === "progress" && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-6">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                  <div>
                    <h3 className="font-extrabold text-base text-foreground flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-primary" />
                      <span>Learning Progress &amp; Syllabus Mastery</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Real-time tracking of syllabus completion across enrolled tutor masterclasses, weekly study hours, quiz mastery, and unit milestones.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1.5 rounded-xl bg-primary-soft text-primary text-xs font-bold border border-primary-soft-border flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${enrolledCourses.length > 0 ? "bg-emerald-500 animate-pulse" : "bg-amber-400"}`} />
                      <span>
                        {enrolledCourses.length > 0
                          ? `${overallSyllabusProgress}% Covered across ${enrolledCourses.length} ${enrolledCourses.length === 1 ? 'batch' : 'batches'}`
                          : "No Active Batches"}
                      </span>
                    </span>
                  </div>
                </div>

                {/* Top Key Metrics */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="bg-background rounded-2xl p-4 border border-border shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Overall Syllabus</span>
                      <TrendingUp className="h-4 w-4 text-primary" />
                    </div>
                    <div className="flex items-baseline gap-2 mt-1">
                      <p className="text-2xl font-black text-primary">{overallSyllabusProgress}%</p>
                      {enrolledCourses.length > 0 && (
                        <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-md">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden mt-2">
                      <div className="bg-primary h-full rounded-full transition-all duration-500" style={{ width: `${overallSyllabusProgress}%` }} />
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1.5">
                      {enrolledCourses.length > 0 ? `Average across ${enrolledCourses.length} enrolled ${enrolledCourses.length === 1 ? 'course' : 'courses'}` : "No courses enrolled"}
                    </p>
                  </div>

                  <div className="bg-background rounded-2xl p-4 border border-border shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Study Hours</span>
                      <Clock className="h-4 w-4 text-emerald-600" />
                    </div>
                    <div className="flex items-baseline gap-2 mt-1">
                      <p className="text-2xl font-black text-slate-800">{estimatedStudyHours}</p>
                      <span className="text-xs font-bold text-slate-400">hours</span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-2 text-[10px] text-slate-500">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      <span>
                        {enrolledCourses.reduce((acc: number, c) => acc + (c.completedLessons || 0), 0)} Completed Lessons
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {studentSubmissions.length > 0 ? `${studentSubmissions.length} coursework tasks completed` : "Active coursework logging"}
                    </p>
                  </div>

                  <div className="bg-background rounded-2xl p-4 border border-border shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Daily Streak</span>
                      <Flame className="h-4 w-4 text-amber-500" />
                    </div>
                    <div className="flex items-baseline gap-2 mt-1">
                      <p className="text-2xl font-black text-amber-600">
                        {enrolledCourses.length > 0 ? (studentSubmissions.length > 0 ? `${Math.min(30, studentSubmissions.length * 3 + 2)} Days` : "Active") : "0 Days"}
                      </p>
                      <span className="text-base">🔥</span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-2">
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[10px] font-extrabold border border-amber-200">
                        {enrolledCourses.length > 0 ? "Consistency Tracked" : "Not Started"}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {enrolledCourses.length > 0 ? "Regular live class & assignment activity" : "Enroll to begin learning streak"}
                    </p>
                  </div>

                  <div className="bg-background rounded-2xl p-4 border border-border shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Quiz Mastery</span>
                      <Target className="h-4 w-4 text-teal-600" />
                    </div>
                    <div className="flex items-baseline gap-2 mt-1">
                      <p className="text-2xl font-black text-primary">
                        {gradedSubmissions.length > 0 ? `${averageQuizScore}%` : (studentSubmissions.length > 0 ? "Pending" : "0%")}
                      </p>
                      <span className="text-[10px] font-bold text-slate-500">Avg Score</span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-2 text-[10px] text-slate-600 font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      <span>
                        {gradedSubmissions.length > 0
                          ? `${gradedSubmissions.length} of ${studentSubmissions.length} Graded`
                          : (studentSubmissions.length > 0 ? `${studentSubmissions.length} Awaiting Review` : "No submissions yet")}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {studentSubmissions.length > 0 ? `${studentSubmissions.length} total assignment submissions` : "Take quizzes to record score"}
                    </p>
                  </div>
                </div>

                {/* Enrolled Courses Syllabus Breakdown */}
                {enrolledCourses && enrolledCourses.length > 0 ? (
                  <div className="bg-background rounded-2xl border border-border p-5 shadow-2xs space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <BarChart3 className="h-4 w-4 text-primary" />
                        <h4 className="font-extrabold text-xs uppercase tracking-wider text-foreground">
                          Enrolled Subject Mastery &amp; Unit Breakdown
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCurrentView("progress")}
                        className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <span>Open Comprehensive Learning Analytics</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="space-y-3 pt-1">
                      {enrolledCourses.map((c, idx: number) => {
                        const courseProgress = (c.totalLessons || 0) > 0 ? Math.min(100, Math.round(((c.completedLessons || 0) / (c.totalLessons || 1)) * 100)) : 0;
                        const teacherName = c.teacher?.user
                          ? `${c.teacher.user.firstName || ''} ${c.teacher.user.lastName || ''}`.trim()
                          : c.teacherName || "Assigned Educator";

                        return (
                          <div
                            key={c.id || idx}
                            className="p-4 rounded-xl bg-white border border-slate-200/80 hover:border-emerald-300 transition-all space-y-2"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                              <div>
                                <span className="font-bold text-xs text-slate-900">{c.title}</span>
                                <span className="text-[10px] text-slate-500 ml-2">by {teacherName}</span>
                              </div>
                              <span className="font-mono text-xs font-bold text-primary">
                                {c.completedLessons || 0} / {c.totalLessons || 0} Lessons ({courseProgress}%)
                              </span>
                            </div>

                            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                              <div
                                className="bg-primary h-full rounded-full transition-all duration-500"
                                style={{ width: `${courseProgress}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-3">
                    <TrendingUp className="h-10 w-10 text-slate-400 mx-auto" />
                    <p className="text-sm font-bold text-slate-700">No Learning Progress Recorded</p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      You are not currently enrolled in any course batches. Once enrolled, lesson completions, quiz mastery, and syllabus coverage will be automatically tracked here.
                    </p>
                    <button
                      type="button"
                      onClick={() => setCurrentView("courses")}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>Browse Available Courses</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =================================================================== */}
          {/* TAB: SPORTS & ATHLETIC ACHIEVEMENTS RECORD                         */}
          {/* =================================================================== */}
          {activeTab === "sports" && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="bg-white rounded-3xl border border-border p-5 sm:p-7 shadow-xs space-y-6">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                  <div>
                    <h3 className="font-extrabold text-base text-foreground flex items-center gap-2">
                      <Trophy className="h-4 w-4 text-primary" />
                      <span>Student Athletic Portfolio &amp; Sports Records</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Verified sports registrations, tournament records, squad rosters, and athletic fitness certifications.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadSportsCertificate}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-md transition-colors self-start sm:self-auto cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    <span>Print / Save Record (PDF)</span>
                  </button>
                </div>

                {/* Top Athletic Metrics */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="bg-background rounded-2xl p-4 border border-border shadow-2xs">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Primary Sport</span>
                    <p className="text-lg font-black text-primary mt-1">
                      {sportsRegistrations.length > 0 ? (sportsRegistrations[0].event?.sportType || "Athletics") : "Not Enrolled"}
                    </p>
                    <div className="flex items-center gap-1.5 mt-1">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                        {sportsRegistrations.length > 0 ? (sportsRegistrations[0].roleInTeam || "Participant") : "No Active Sports"}
                      </span>
                      {sportsRegistrations.length > 0 && sportsRegistrations[0].jerseyNumber && (
                        <span className="text-[10px] text-slate-500 font-semibold">Jersey #{sportsRegistrations[0].jerseyNumber}</span>
                      )}
                    </div>
                  </div>

                  <div className="bg-background rounded-2xl p-4 border border-border shadow-2xs">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Registered Events</span>
                    <p className="text-lg font-black text-foreground mt-1">
                      {sportsRegistrations.length > 0 ? `${sportsRegistrations.length} Active ${sportsRegistrations.length === 1 ? 'Event' : 'Events'}` : "0 Events"}
                    </p>
                    <p className="text-[10px] text-emerald-600 font-bold mt-1">
                      {sportsRegistrations.length > 0 ? "Confirmed Participation" : "Standard Student Status"}
                    </p>
                  </div>

                  <div className="bg-background rounded-2xl p-4 border border-border shadow-2xs">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Event Standing</span>
                    <div className="flex items-baseline gap-2 mt-1">
                      <p className="text-xl font-black text-amber-600 font-mono">
                        {sportsRegistrations.length > 0 ? (sportsRegistrations[0].status || "Active") : "None"}
                      </p>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                      {sportsRegistrations.length > 0 ? (sportsRegistrations[0].event?.title || "Inter-House Sports") : "No active tournaments"}
                    </p>
                  </div>

                  <div className="bg-background rounded-2xl p-4 border border-border shadow-2xs">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Fitness Level</span>
                    <p className="text-lg font-black text-primary mt-1 font-mono">Cleared &amp; Fit</p>
                    <p className="text-[10px] text-emerald-700 font-bold mt-1">Standard Athletic Health Clearance</p>
                  </div>
                </div>

                {/* Active Teams & Event Registrations */}
                {isLoadingSports ? (
                  <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200">
                    <Loader2 className="h-6 w-6 animate-spin text-primary mx-auto mb-2" />
                    <p className="text-xs font-semibold text-slate-600">Loading sports registrations...</p>
                  </div>
                ) : sportsRegistrations && sportsRegistrations.length > 0 ? (
                  <div className="space-y-4">
                    <h4 className="font-extrabold text-xs uppercase tracking-wider text-foreground flex items-center gap-1.5">
                      <Activity className="h-3.5 w-3.5 text-primary" />
                      <span>Enrolled Sports Teams &amp; Event Rosters</span>
                    </h4>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {sportsRegistrations.map((reg, idx: number) => (
                        <div
                          key={reg.id || idx}
                          className="p-5 rounded-2xl bg-background border border-border hover:border-primary-soft-border transition-all space-y-3 shadow-2xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[10px] font-extrabold">
                                {reg.event?.sportType || "Sports Event"}
                              </span>
                              <h5 className="font-extrabold text-sm text-foreground mt-1">
                                {reg.event?.title || "Championship Event"}
                              </h5>
                            </div>
                            <span className="text-xl">🏆</span>
                          </div>

                          <div className="text-xs space-y-1 text-slate-600">
                            <p>
                              <span className="font-bold text-slate-800">Role:</span> {reg.roleInTeam || "Participant"}
                              {reg.jerseyNumber ? ` (Jersey #${reg.jerseyNumber})` : ""}
                            </p>
                            <p>
                              <span className="font-bold text-slate-800">Venue:</span> {reg.event?.venue || "Main Sports Oval"}
                            </p>
                            <p>
                              <span className="font-bold text-slate-800">Event Date:</span> {reg.event?.startDate ? new Date(reg.event.startDate).toLocaleDateString() : "Scheduled"}
                            </p>
                            {reg.notes && (
                              <p>
                                <span className="font-bold text-slate-800">Notes:</span> {reg.notes}
                              </p>
                            )}
                          </div>

                          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                            <span className="text-emerald-700 font-bold">{reg.status || "CONFIRMED"}</span>
                            <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-md font-bold">Roster Verified ✓</span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Physical Biometrics & Health Clearance Card */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                      <div className="p-4 rounded-2xl bg-background border border-border space-y-3">
                        <div className="flex items-center justify-between">
                          <h5 className="font-extrabold text-xs uppercase tracking-wider text-foreground flex items-center gap-1.5">
                            <Activity className="h-3.5 w-3.5 text-primary" />
                            <span>Physical Biometrics &amp; Conditioning</span>
                          </h5>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-extrabold border border-emerald-200">
                            Medical Fit ✓
                          </span>
                        </div>

                        <div className="text-xs text-slate-600 space-y-1">
                          <p>• General Fitness: <span className="font-bold text-slate-800">Cleared for Competitive Sports</span></p>
                          <p>• Emergency Response: <span className="font-bold text-slate-800">On-field First Aid Registered</span></p>
                          <p>• Clearance Validity: <span className="font-bold text-slate-800">Academic Year {new Date().getFullYear()}</span></p>
                        </div>
                      </div>

                      <div className="p-4 rounded-2xl bg-background border border-border space-y-3 flex flex-col justify-between">
                        <div>
                          <h5 className="font-extrabold text-xs uppercase tracking-wider text-foreground flex items-center gap-1.5">
                            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                            <span>Sports Department Endorsement</span>
                          </h5>
                          <p className="text-xs text-slate-600 italic mt-2 leading-relaxed bg-white p-3 rounded-xl border border-slate-200">
                            &ldquo;{currentUser.name || 'This student'} is officially enrolled on our athletic squad rosters, demonstrating teamwork, physical discipline, and sportsmanship.&rdquo;
                          </p>
                        </div>

                        <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200/60">
                          <span className="font-bold text-slate-700">Sports &amp; Athletics Directorate</span>
                          <span className="px-2 py-0.5 rounded-full bg-white border border-primary-soft-border text-primary font-bold">
                            Official Record Verified ✓
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 sm:p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-3">
                    <Trophy className="h-9 w-9 sm:h-10 sm:w-10 text-slate-400 mx-auto" />
                    <p className="text-sm font-bold text-slate-700">No Sports Registrations Found</p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                      This student is not currently registered for any athletic tournaments, sports teams, or inter-house competitions.
                    </p>
                    <button
                      type="button"
                      onClick={() => setCurrentView("sports")}
                      className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 sm:px-4 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-[11px] sm:text-xs shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Trophy className="h-3.5 w-3.5 shrink-0" />
                      <span>Explore Sports &amp; Tournaments</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* =================================================================== */}
      {/* PUBLIC TUTOR STUDIO PREVIEW MODAL                                   */}
      {/* =================================================================== */}
      {showPublicPreview && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-3xl w-full border border-slate-200 shadow-2xl overflow-hidden my-8 animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Top Bar */}
            <div className="px-6 py-4 bg-foreground text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Public Visitor Preview
                </span>
                <a
                  href={`${typeof window !== "undefined" ? window.location.origin : "https://lms-navy-psi.vercel.app"}/tutors/${publicSlug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-slate-300 hover:text-white underline hidden sm:inline-flex items-center gap-1"
                >
                  <span>• {typeof window !== "undefined" ? window.location.origin : "https://lms-navy-psi.vercel.app"}/tutors/{publicSlug}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <button
                type="button"
                aria-label="Close public studio preview"
                onClick={() => setShowPublicPreview(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="max-h-[80vh] overflow-y-auto">
              {/* Studio Cover Banner */}
              <div className="relative h-44 sm:h-52 w-full bg-slate-900">
                <NextImage
                  src={coverImageUrl}
                  alt="Studio Cover"
                  width={800}
                  height={208}
                  unoptimized
                  className="h-full w-full object-cover opacity-85"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                <div className="absolute bottom-3.5 left-4 right-4 sm:bottom-4 sm:left-6 sm:right-6 flex items-end justify-between">
                  <div className="flex items-end gap-3 sm:gap-4 min-w-0">
                    <div className="h-16 w-16 sm:h-24 sm:w-24 rounded-2xl bg-gradient-to-br from-primary to-primary border-4 border-white text-white flex items-center justify-center text-2xl sm:text-3xl font-black shadow-xl overflow-hidden shrink-0">
                      {profileData.avatarUrl ? (
                        <NextImage src={profileData.avatarUrl} alt={profileData.name} width={96} height={96} unoptimized className="h-full w-full object-cover" />
                      ) : (
                        profileData.name.charAt(0)
                      )}
                    </div>
                    <div className="text-white space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <h2 className="text-lg sm:text-2xl font-black leading-tight truncate">{profileData.fullName}</h2>
                        <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-extrabold text-[10px] whitespace-nowrap shrink-0">
                          VERIFIED TUTOR ✓
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-200 truncate">{profileData.grade}</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-4 sm:p-8 space-y-5 sm:space-y-6">
                {/* Teaching Mediums & Experience Badges */}
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <span className="text-xs font-bold text-slate-500 mr-0.5">Mediums:</span>
                  {selectedMediums.map((m) => (
                    <span key={m} className="px-2.5 py-1 rounded-lg bg-primary-soft text-primary font-bold text-xs border border-primary-soft-border whitespace-nowrap">
                      {m}
                    </span>
                  ))}
                  <span className="hidden sm:inline text-slate-300">•</span>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs whitespace-nowrap">
                    {experienceYears} Years Teaching Experience
                  </span>
                  <span className="hidden sm:inline text-slate-300">•</span>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-bold text-xs border border-emerald-200 whitespace-nowrap">
                    SLTS Registered
                  </span>
                </div>

                {/* About the Tutor */}
                <div className="space-y-2">
                  <h4 className="font-extrabold text-sm text-foreground">About the Tutor &amp; Teaching Methodology</h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {profileData.bio}
                  </p>
                </div>

                {/* Degrees & Qualifications */}
                <div className="space-y-3 pt-2">
                  <h4 className="font-extrabold text-sm text-foreground flex items-center gap-2">
                    <GraduationCap className="h-4 w-4 text-primary" />
                    <span>Academic Credentials &amp; Degrees</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {qualificationsList.map((q, idx) => (
                      <div key={idx} className="p-3.5 rounded-xl bg-background border border-border space-y-1">
                        <span className="text-[10px] font-bold text-primary">{q.year}</span>
                        <h5 className="font-bold text-xs text-foreground line-clamp-1">{q.degree}</h5>
                        <p className="text-[11px] text-slate-500 line-clamp-1">{q.institution}</p>
                        <p className="text-[10px] text-amber-700 font-semibold">{q.honors}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Available Study Packages */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-start sm:items-center justify-between gap-2">
                    <h4 className="font-extrabold text-sm text-foreground flex items-start sm:items-center gap-2 min-w-0">
                      <BookOpen className="h-4 w-4 text-primary shrink-0 mt-0.5 sm:mt-0" />
                      <span>Available Tuition Packages &amp; Masterclasses</span>
                    </h4>
                    <span className="text-[11px] font-semibold text-emerald-700 whitespace-nowrap shrink-0">Admission Open</span>
                  </div>

                  {tutorPackagesList && tutorPackagesList.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                      {tutorPackagesList.map((pkg, idx) => (
                        <div key={pkg.id || idx} className="p-3.5 sm:p-4 rounded-2xl bg-white border border-border hover:border-primary shadow-2xs space-y-3 transition-all">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <span className="inline-block max-w-full truncate text-[10px] font-bold px-2 py-0.5 rounded-full border border-teal-200 bg-teal-50 text-teal-800">
                                {pkg.code}
                              </span>
                              <h5 className="font-bold text-sm text-foreground mt-1 leading-snug">{pkg.title}</h5>
                            </div>
                            <span className="font-mono font-black text-xs text-primary whitespace-nowrap shrink-0 bg-primary-soft px-2.5 py-1 rounded-lg">
                              {pkg.fee}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 font-medium">🕒 {pkg.schedule}</p>
                          <div className="text-[11px] text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                            <span className="font-semibold text-slate-700">{pkg.tier}</span> · {pkg.delivery}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              addToast({
                                type: "info",
                                title: "Enrollment Notice",
                                message: `In public mode, clicking this lets students subscribe to ${pkg.title}.`
                              });
                            }}
                            className="w-full py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-colors cursor-pointer"
                          >
                            Enroll in Batch Now
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-6 text-center rounded-2xl border border-dashed border-slate-200 bg-background space-y-1">
                      <p className="text-xs font-bold text-slate-600">No study packages published yet</p>
                      <p className="text-[11px] text-slate-400">Packages created in the Teaching Studio or Connect Hub will automatically appear here.</p>
                    </div>
                  )}
                </div>

                {/* Social Channels & Contact */}
                <div className="p-3.5 sm:p-4 rounded-2xl bg-background border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-700 whitespace-nowrap">Official Channels:</span>
                    <a
                      href={youtubeUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <span>YouTube</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                    <a
                      href={telegramUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-sky-50 text-sky-700 border border-sky-200 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <span>Telegram</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  </div>

                  <a
                    href={`https://wa.me/${whatsappNumber.replace(/[^0-9]/g, "")}`}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Chat on WhatsApp</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  </a>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-6 py-3 sm:py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
              <span className="text-[11px] sm:text-xs text-slate-500 text-center sm:text-left">
                This is a live preview simulation of your public studio profile.
              </span>
              <button
                type="button"
                onClick={() => setShowPublicPreview(false)}
                className="w-full sm:w-auto px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 text-center"
              >
                Back to Studio Editor
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 1. DEGREE / QUALIFICATION MODAL (Add & Edit)                         */}
      {/* =================================================================== */}
      {degreeModalState.isOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200 space-y-5 animate-in zoom-in-95 duration-200">
            <div className="px-6 pt-6 pb-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-primary-soft text-primary flex items-center justify-center font-bold">
                  <GraduationCap className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-foreground">
                    {degreeModalState.mode === "add" ? "Add Higher Education Degree" : "Edit Degree & Qualification"}
                  </h3>
                  <p className="text-xs text-slate-500">Degree or pedagogical diploma credential details.</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close degree dialog"
                onClick={() => setDegreeModalState({ ...degreeModalState, isOpen: false })}
                className="h-8 w-8 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveDegree(degreeModalState.data);
              }}
              className="px-6 space-y-4"
            >
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Degree / Diploma Title *</label>
                <input
                  type="text"
                  required
                  value={degreeModalState.data.degree}
                  onChange={(e) => setDegreeModalState({
                    ...degreeModalState,
                    data: { ...degreeModalState.data, degree: e.target.value }
                  })}
                  placeholder="e.g. Bachelor of Science (B.Sc. Special) in Mathematics"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs font-bold text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Awarding University / Institute *</label>
                <input
                  type="text"
                  required
                  value={degreeModalState.data.institution}
                  onChange={(e) => setDegreeModalState({
                    ...degreeModalState,
                    data: { ...degreeModalState.data, institution: e.target.value }
                  })}
                  placeholder="e.g. University of Colombo, Sri Lanka"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Year Awarded *</label>
                  <input
                    type="text"
                    required
                    value={degreeModalState.data.year}
                    onChange={(e) => setDegreeModalState({
                      ...degreeModalState,
                      data: { ...degreeModalState.data, year: e.target.value }
                    })}
                    placeholder="e.g. 2012"
                    className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Honors / Class Classification</label>
                  <input
                    type="text"
                    value={degreeModalState.data.honors || ""}
                    onChange={(e) => setDegreeModalState({
                      ...degreeModalState,
                      data: { ...degreeModalState.data, honors: e.target.value }
                    })}
                    placeholder="e.g. First Class Honours"
                    className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Specialization Focus &amp; Curriculum</label>
                <textarea
                  rows={3}
                  value={degreeModalState.data.details || ""}
                  onChange={(e) => setDegreeModalState({
                    ...degreeModalState,
                    data: { ...degreeModalState.data, details: e.target.value }
                  })}
                  placeholder="e.g. Pure Mathematics, Complex Analysis, Linear Algebra and Mathematical Modeling."
                  className="w-full p-3 rounded-xl border border-slate-300 text-xs leading-relaxed focus:outline-none focus:border-primary"
                />
              </div>

              <div className="pt-3 pb-6 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDegreeModalState({ ...degreeModalState, isOpen: false })}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs transition-colors shadow-xs cursor-pointer"
                >
                  {degreeModalState.mode === "add" ? "Add Qualification" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 2. ACCREDITATION / LICENSE MODAL (Add & Edit)                        */}
      {/* =================================================================== */}
      {accreditationModalState.isOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200 space-y-5 animate-in zoom-in-95 duration-200">
            <div className="px-6 pt-6 pb-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center font-bold">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-foreground">
                    {accreditationModalState.mode === "add" ? "Add License / Accreditation" : "Edit Accreditation"}
                  </h3>
                  <p className="text-xs text-slate-500">Government, examination board or council accreditation.</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close accreditation dialog"
                onClick={() => setAccreditationModalState({ ...accreditationModalState, isOpen: false })}
                className="h-8 w-8 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveAccreditation(accreditationModalState.data);
              }}
              className="px-6 space-y-4"
            >
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Licensing / Credential Title *</label>
                <input
                  type="text"
                  required
                  value={accreditationModalState.data.title}
                  onChange={(e) => setAccreditationModalState({
                    ...accreditationModalState,
                    data: { ...accreditationModalState.data, title: e.target.value }
                  })}
                  placeholder="e.g. Sri Lanka Teachers' Service (SLTS) Class 1 Senior Educator"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs font-bold text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Issuing Ministry or Authority *</label>
                <input
                  type="text"
                  required
                  value={accreditationModalState.data.issuer}
                  onChange={(e) => setAccreditationModalState({
                    ...accreditationModalState,
                    data: { ...accreditationModalState.data, issuer: e.target.value }
                  })}
                  placeholder="e.g. Ministry of Education, Pelawatte, Battaramulla"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Registration / Reference No *</label>
                  <input
                    type="text"
                    required
                    value={accreditationModalState.data.regNo}
                    onChange={(e) => setAccreditationModalState({
                      ...accreditationModalState,
                      data: { ...accreditationModalState.data, regNo: e.target.value }
                    })}
                    placeholder="e.g. SLTS-REG/2012/4482"
                    className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs font-mono font-bold focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Badge Classification</label>
                  <CustomSelect
                    value={accreditationModalState.data.badge}
                    onChange={(e) => {
                      const badge = e.target.value;
                      let badgeColor = "bg-emerald-50 text-emerald-800 border-emerald-200";
                      if (badge.includes("Examiner")) badgeColor = "bg-blue-50 text-blue-800 border-blue-200";
                      else if (badge.includes("Trainer")) badgeColor = "bg-purple-50 text-purple-800 border-purple-200";
                      else if (badge.includes("Award")) badgeColor = "bg-amber-50 text-amber-800 border-amber-200";
                      setAccreditationModalState({
                        ...accreditationModalState,
                        data: { ...accreditationModalState.data, badge, badgeColor }
                      });
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary bg-white font-bold"
                  >
                    <option value="SLTS Class 1">SLTS Class 1</option>
                    <option value="Chief Examiner">Chief Examiner</option>
                    <option value="Master Trainer">Master Trainer</option>
                    <option value="Provincial Award">Provincial Award</option>
                    <option value="Accredited Educator">Accredited Educator</option>
                  </CustomSelect>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Service Status &amp; Scope</label>
                <input
                  type="text"
                  value={accreditationModalState.data.status}
                  onChange={(e) => setAccreditationModalState({
                    ...accreditationModalState,
                    data: { ...accreditationModalState.data, status: e.target.value }
                  })}
                  placeholder="e.g. Active & Permanent Pensionable Service · 14 Years Seniority"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                />
              </div>

              <div className="pt-3 pb-6 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAccreditationModalState({ ...accreditationModalState, isOpen: false })}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs transition-colors shadow-xs cursor-pointer"
                >
                  {accreditationModalState.mode === "add" ? "Register Accreditation" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 3. BANK ACCOUNT MODAL (Add & Edit)                                  */}
      {/* =================================================================== */}
      {bankModalState.isOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200 space-y-5 animate-in zoom-in-95 duration-200">
            <div className="px-6 pt-6 pb-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold">
                  <CreditCard className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-foreground">
                    {bankModalState.mode === "add" ? "Add Direct Deposit Account" : "Edit Payout Bank Details"}
                  </h3>
                  <p className="text-xs text-slate-500">Sri Lankan commercial bank for monthly subscription transfers.</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close bank account dialog"
                onClick={() => setBankModalState({ ...bankModalState, isOpen: false })}
                className="h-8 w-8 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveBankAccount(bankModalState.data);
              }}
              className="px-6 space-y-4"
            >
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Commercial Bank Name *</label>
                <CustomSelect
                  value={bankModalState.data.bankName}
                  onChange={(e) => setBankModalState({
                    ...bankModalState,
                    data: { ...bankModalState.data, bankName: e.target.value }
                  })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs font-bold text-slate-800 focus:outline-none focus:border-primary bg-white"
                >
                  <option value="Commercial Bank of Ceylon">Commercial Bank of Ceylon</option>
                  <option value="Bank of Ceylon (BOC)">Bank of Ceylon (BOC)</option>
                  <option value="People's Bank">People&apos;s Bank</option>
                  <option value="Hatton National Bank (HNB)">Hatton National Bank (HNB)</option>
                  <option value="Sampath Bank">Sampath Bank</option>
                  <option value="Seylan Bank">Seylan Bank</option>
                  <option value="Nations Trust Bank (NTB)">Nations Trust Bank (NTB)</option>
                  <option value="DFCC Bank">DFCC Bank</option>
                  <option value="National Development Bank (NDB)">National Development Bank (NDB)</option>
                  <option value="Pan Asia Bank">Pan Asia Bank</option>
                  <option value="Union Bank of Colombo">Union Bank of Colombo</option>
                  <option value="Standard Chartered Sri Lanka">Standard Chartered Sri Lanka</option>
                </CustomSelect>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Account Holder Legal Name (Matches NIC) *</label>
                <input
                  type="text"
                  required
                  value={bankModalState.data.bankAccountName}
                  onChange={(e) => setBankModalState({
                    ...bankModalState,
                    data: { ...bankModalState.data, bankAccountName: e.target.value }
                  })}
                  placeholder="e.g. Account Holder Name"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs font-bold text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Account Number *</label>
                <input
                  type="text"
                  required
                  value={bankModalState.data.bankAccountNumber}
                  onChange={(e) => setBankModalState({
                    ...bankModalState,
                    data: { ...bankModalState.data, bankAccountNumber: e.target.value }
                  })}
                  placeholder="e.g. 8004561234"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs font-mono font-bold text-primary focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Branch Name *</label>
                  <input
                    type="text"
                    required
                    value={bankModalState.data.bankBranch}
                    onChange={(e) => setBankModalState({
                      ...bankModalState,
                      data: { ...bankModalState.data, bankBranch: e.target.value }
                    })}
                    placeholder="e.g. Havelock Town"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Branch Code</label>
                  <input
                    type="text"
                    value={bankModalState.data.bankBranchCode || ""}
                    onChange={(e) => setBankModalState({
                      ...bankModalState,
                      data: { ...bankModalState.data, bankBranchCode: e.target.value }
                    })}
                    placeholder="e.g. 042"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs font-mono focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="pt-1">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={bankModalState.data.isPrimary}
                    onChange={(e) => setBankModalState({
                      ...bankModalState,
                      data: { ...bankModalState.data, isPrimary: e.target.checked }
                    })}
                    className="h-4 w-4 rounded-md border-slate-300 text-primary focus:ring-primary"
                  />
                  <span>Set as primary direct deposit account for tuition subscriptions</span>
                </label>
              </div>

              <div className="pt-3 pb-6 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setBankModalState({ ...bankModalState, isOpen: false })}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs transition-colors shadow-xs cursor-pointer"
                >
                  {bankModalState.mode === "add" ? "Register Bank Account" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 4. SOCIAL CHANNEL MODAL (Add & Edit)                                 */}
      {/* =================================================================== */}
      {socialModalState.isOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200 space-y-5 animate-in zoom-in-95 duration-200">
            <div className="px-6 pt-6 pb-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center font-bold">
                  <Share2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-foreground">
                    {socialModalState.mode === "add" ? "Connect Social Channel" : "Edit Social Channel"}
                  </h3>
                  <p className="text-xs text-slate-500">Provide direct links for students to follow your content.</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close social channel dialog"
                onClick={() => setSocialModalState({ ...socialModalState, isOpen: false })}
                className="h-8 w-8 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveSocialChannel(socialModalState.data);
              }}
              className="px-6 space-y-4"
            >
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Platform *</label>
                <CustomSelect
                  value={socialModalState.data.platform}
                  onChange={(e) => {
                    const platform = e.target.value;
                    let title = socialModalState.data.title;
                    if (!title) {
                      if (platform === "youtube") title = "YouTube Lecture Channel";
                      else if (platform === "telegram") title = "Telegram Discussion Group";
                      else if (platform === "whatsapp") title = "WhatsApp Helpline";
                      else if (platform === "tiktok") title = "TikTok Educational Clips";
                      else if (platform === "facebook") title = "Official Facebook Page";
                      else if (platform === "linkedin") title = "Professional Profile";
                    }
                    setSocialModalState({
                      ...socialModalState,
                      data: { ...socialModalState.data, platform, title }
                    });
                  }}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs font-bold text-slate-800 focus:outline-none focus:border-primary bg-white"
                >
                  <option value="youtube">YouTube</option>
                  <option value="telegram">Telegram</option>
                  <option value="whatsapp">WhatsApp Hotline</option>
                  <option value="tiktok">TikTok</option>
                  <option value="facebook">Facebook</option>
                  <option value="instagram">Instagram</option>
                  <option value="linkedin">LinkedIn</option>
                  <option value="discord">Discord</option>
                  <option value="website">Custom Website</option>
                </CustomSelect>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Display Title *</label>
                <input
                  type="text"
                  required
                  value={socialModalState.data.title}
                  onChange={(e) => setSocialModalState({
                    ...socialModalState,
                    data: { ...socialModalState.data, title: e.target.value }
                  })}
                  placeholder="e.g. Combined Mathematics 2026 YouTube"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs font-bold text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  {socialModalState.data.platform === "whatsapp" ? "WhatsApp Number (with country code) *" : "Channel or Profile URL *"}
                </label>
                <input
                  type={socialModalState.data.platform === "whatsapp" ? "text" : "url"}
                  required
                  value={socialModalState.data.url}
                  onChange={(e) => setSocialModalState({
                    ...socialModalState,
                    data: { ...socialModalState.data, url: e.target.value }
                  })}
                  placeholder={
                    socialModalState.data.platform === "whatsapp"
                      ? "+94 77 123 4567"
                      : "https://youtube.com/@Channel"
                  }
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs font-mono focus:outline-none focus:border-primary"
                />
              </div>

              <div className="pt-3 pb-6 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSocialModalState({ ...socialModalState, isOpen: false })}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs transition-colors shadow-xs cursor-pointer"
                >
                  {socialModalState.mode === "add" ? "Connect Channel" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 5. COVER BANNER MODAL (Presets & Custom URL)                         */}
      {/* =================================================================== */}
      {coverModalState.isOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200 space-y-5 animate-in zoom-in-95 duration-200">
            <div className="px-6 pt-6 pb-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-primary-soft text-primary flex items-center justify-center font-bold">
                  <Camera className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-foreground">Change Studio Cover Banner</h3>
                  <p className="text-xs text-slate-500">Select a curated theme preset or paste a custom banner image link.</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close cover banner dialog"
                onClick={() => setCoverModalState({ ...coverModalState, isOpen: false })}
                className="h-8 w-8 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-6 space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700">Curated Educational Presets</label>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    {
                      title: "Digital Tech Studio",
                      url: "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=1200&auto=format&fit=crop&q=80"
                    },
                    {
                      title: "University Hall",
                      url: "https://images.unsplash.com/photo-1524178232363-1fb2b075b655?w=1200&auto=format&fit=crop&q=80"
                    },
                    {
                      title: "Mathematics Chalkboard",
                      url: "https://images.unsplash.com/photo-1596495578065-6e0763fa1178?w=1200&auto=format&fit=crop&q=80"
                    },
                    {
                      title: "Emerald Studio Abstract",
                      url: "https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=1200&auto=format&fit=crop&q=80"
                    }
                  ].map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setCoverModalState({ ...coverModalState, url: preset.url })}
                      className={`relative h-20 rounded-xl overflow-hidden border-2 text-left transition-all cursor-pointer group ${coverModalState.url === preset.url ? "border-primary ring-2 ring-primary/20" : "border-slate-200 hover:border-slate-400"
                        }`}
                    >
                      <NextImage src={preset.url} alt={preset.title} width={160} height={80} unoptimized className="h-full w-full object-cover group-hover:scale-105 transition-transform" />
                      <div className="absolute inset-0 bg-black/40 flex items-end p-2 text-white text-[11px] font-bold">
                        <span>{preset.title}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Or Paste Custom Image URL</label>
                <input
                  type="url"
                  value={coverModalState.url}
                  onChange={(e) => setCoverModalState({ ...coverModalState, url: e.target.value })}
                  placeholder="https://images.unsplash.com/..."
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                />
              </div>

              <div className="pt-3 pb-6 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCoverModalState({ ...coverModalState, isOpen: false })}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => saveCoverImage(coverModalState.url)}
                  disabled={!coverModalState.url}
                  className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs transition-colors shadow-xs cursor-pointer disabled:opacity-50"
                >
                  Apply Cover Banner
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AVATAR PRESETS MODAL */}
      {avatarModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-primary-soft-border space-y-4">
            <div className="px-6 pt-6 pb-2 flex items-center justify-between border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
                  <Camera className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-foreground">Select Profile Picture</h3>
                  <p className="text-xs text-slate-500">Pick a professional educator preset or paste a custom image link.</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close avatar selector"
                onClick={() => setAvatarModalOpen(false)}
                className="h-8 w-8 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-6 space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700">Curated Educator Avatars</label>
                <div className="grid grid-cols-3 gap-3">
                  {EDUCATOR_AVATARS.map((preset, idx) => {
                    const isSelected = profileData.avatarUrl === preset.url;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setProfileData((prev) => ({ ...prev, avatarUrl: preset.url }));
                          if (typeof window !== "undefined" && currentUser.id) {
                            localStorage.setItem(`lms_avatar_${currentUser.id}`, preset.url);
                          }
                          updateAuthUser({ avatarUrl: preset.url });
                          api.teachers.updateMyProfile({ avatarUrl: preset.url }).catch(() => { });
                          setAvatarModalOpen(false);
                          addToast({
                            type: "success",
                            title: "Preset Saved",
                            message: "Profile photo saved to your account."
                          });
                        }}
                        className={`group relative rounded-2xl overflow-hidden border-2 aspect-square transition-all cursor-pointer ${isSelected ? "border-primary ring-2 ring-primary/30" : "border-slate-200 hover:border-primary"
                          }`}
                      >
                        <NextImage src={preset.url} alt={preset.title} width={160} height={80} unoptimized className="h-full w-full object-cover group-hover:scale-105 transition-transform" />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent flex items-end p-1.5 text-white text-[10px] font-bold">
                          <span className="truncate">{preset.title}</span>
                        </div>
                        {isSelected && (
                          <div className="absolute top-1.5 right-1.5 h-5 w-5 rounded-full bg-primary text-white flex items-center justify-center shadow">
                            <Check className="h-3 w-3" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <label className="text-xs font-bold text-slate-700">Or Paste Custom Image URL</label>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={customAvatarUrlInput}
                    onChange={(e) => setCustomAvatarUrlInput(e.target.value)}
                    placeholder="https://images.unsplash.com/photo-..."
                    className="flex-1 h-10 px-3.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const nextUrl = customAvatarUrlInput.trim();
                      if (!nextUrl) return;
                      setProfileData((prev) => ({ ...prev, avatarUrl: nextUrl }));
                      if (typeof window !== "undefined" && currentUser.id) {
                        localStorage.setItem(`lms_avatar_${currentUser.id}`, nextUrl);
                      }
                      updateAuthUser({ avatarUrl: nextUrl });
                      api.teachers.updateMyProfile({ avatarUrl: nextUrl }).catch(() => { });
                      setCustomAvatarUrlInput("");
                      setAvatarModalOpen(false);
                      addToast({
                        type: "success",
                        title: "Custom Photo Saved",
                        message: "Profile photo saved to your account."
                      });
                    }}
                    disabled={!customAvatarUrlInput.trim()}
                    className="px-4 py-2 h-10 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Apply
                  </button>
                </div>
              </div>

              <div className="pt-3 pb-6 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAvatarModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-bold text-xs transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
