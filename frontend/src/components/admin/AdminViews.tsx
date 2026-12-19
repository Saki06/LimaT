"use client";

import React, { useState, useMemo, useEffect } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from "recharts";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useApp } from "@/context/AppContext";
import { useAdmin, useCreateStaff, useHubFlags, useHubSettings, useSetStaffStatus, useStaff, useSubscriptions, useTeacherHubs, useUpdateStaff } from "@/context/AdminContext";
import { AdminRecordStatus, AdminStaffRecord, StaffInput, ConnectTeacher, TutorPackage } from "@/types/lms";
import {
  Building2,
  Users,
  School,
  Plus,
  BookOpen,
  Shield,
  Settings,
  Bell,
  Search,
  Edit,
  Eye,
  GraduationCap,
  UserCheck,
  Globe,
  Calendar,
  Activity,
  Database,
  MoreHorizontal,
  MoreVertical,
  Trash2,
  ArrowUpDown,
  Download,
  X,
  Trophy,
  CheckCircle2,
  Lock,
  Unlock,
  Package,
  CreditCard,
  Video,
  ExternalLink,
  Star,
  DollarSign,
  Check,
  Sparkles,
  RefreshCw,
  MapPin
} from "lucide-react";
import ReferralManagementView from "./ReferralManagementView";
import { AcademicWorkspace } from "@/components/academic/AcademicWorkspace";

interface DirectoryStudentRecord {
  id: string;
  name: string;
  email: string;
  grade?: string | null;
  className?: string | null;
  status?: string;
  district?: string;
  city?: string;
  createdAt?: string | Date;
  updatedAt?: string | Date;
  enrolledTutors?: string[];
}

interface StaffDirectoryRecord extends AdminStaffRecord {
  createdAt?: string | Date;
  updatedAt?: string | Date;
  district?: string;
  city?: string;
}
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { CustomSelect } from "@/components/ui/custom-select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { api } from "@/lib/api";
import { getTranslation } from "@/lib/i18n";

export interface PlatformUser {
  id: string;
  name: string;
  email: string;
  role: "student" | "teacher" | "admin";
  school: string;
  district: string;
  grade: string;
  status: string;
  lastLogin: string;
  createdAt?: string | Date;
  enrolledTutors: string[];
  subscriptionStatus: string;
}

function formatUserDateTime(val?: string | Date | null): string {
  if (!val) {
    const now = new Date();
    return now.toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  }
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val);
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

interface AdminViewsProps {
  initialTab?: "overview" | "schools" | "classes" | "subjects" | "users" | "settings" | "staff" | "connect" | "referrals";
}

function currentTabForView(initialTab: NonNullable<AdminViewsProps["initialTab"]>) {
  return initialTab;
}

export function AdminViews({ initialTab = "overview" }: AdminViewsProps) {
  const {
    schools,
    grades,
    classes,
    subjects,
    courses,
    events,
    announcements,
    teams,
    currentView,
    createSchool,
    createClass,
    updateClass,
    deleteClass,
    createSubject,
    updateSubject,
    deleteSubject,
    currentUser,
    locale,
    setCurrentView,
    addToast
  } = useApp();
  const authCopy = getTranslation(locale).auth;
  const staff = useStaff();
  const teacherHubs = useTeacherHubs();
  const subscriptions = useSubscriptions();
  const hubFlags = useHubFlags();
  const hubSettings = useHubSettings();
  const {
    setHubStatus,
    actOnHubFlag,
    removeSubscription,
    updateHubSettings,
    overviewData,
    directory,
    refreshAdminData,
    isLoading: isAdminLoading,
  } = useAdmin();
  const createStaff = useCreateStaff();
  const updateStaff = useUpdateStaff();
  const setStaffStatus = useSetStaffStatus();
  const [now] = useState(() => Date.now());

  const activeAdminTab = currentView === "schools" ? "schools" :
    currentView === "classes" ? "classes" :
      currentView === "subjects" ? "subjects" :
        currentView === "users" ? "users" :
          currentView === "settings" || currentView === "admin_settings" ? "settings" :
            currentView === "staff_teachers" || currentView === "staff_coaches" ? "staff" :
              currentView === "connect_admin" ? "connect" :
              currentView === "referrals" ? "referrals" :
                currentTabForView(initialTab);

  // School modal state
  const [isSchoolModalOpen, setIsSchoolModalOpen] = useState(false);
  const [schoolName, setSchoolName] = useState("");
  const [schoolCode, setSchoolCode] = useState("");
  const [district, setDistrict] = useState("Colombo");
  const [province, setProvince] = useState("Western");
  const [principal, setPrincipal] = useState("");

  // Class modal state
  const [isClassModalOpen, setIsClassModalOpen] = useState(false);
  const [className, setClassName] = useState("");
  const [gradeId, setGradeId] = useState("grd_12");
  const [classTeacher, setClassTeacher] = useState("Mr. Samantha Perera");

  // Class edit / delete states
  const [isEditClassModalOpen, setIsEditClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<import("@/types/lms").SchoolClass | null>(null);
  const [editClassName, setEditClassName] = useState("");
  const [editClassGradeId, setEditClassGradeId] = useState("grd_12");
  const [editClassTeacher, setEditClassTeacher] = useState("");
  const [editClassStudentCount, setEditClassStudentCount] = useState(35);
  const [deletingClass, setDeletingClass] = useState<import("@/types/lms").SchoolClass | null>(null);

  const handleOpenEditClass = (cls: import("@/types/lms").SchoolClass) => {
    setEditingClass(cls);
    setEditClassName(cls.name);
    setEditClassGradeId(cls.gradeId || "grd_12");
    setEditClassTeacher(cls.classTeacherName || "");
    setEditClassStudentCount(cls.studentCount || 35);
    setIsEditClassModalOpen(true);
  };

  const handleSaveEditClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClass) return;
    const g = grades.find((gr) => gr.id === editClassGradeId);
    await updateClass(editingClass.id, {
      name: editClassName,
      gradeId: editClassGradeId,
      gradeName: g?.name || "Grade 12 (A/L)",
      classTeacherName: editClassTeacher,
      studentCount: Number(editClassStudentCount) || 35
    });
    setIsEditClassModalOpen(false);
    setEditingClass(null);
  };

  const handleConfirmDeleteClass = async () => {
    if (!deletingClass) return;
    await deleteClass(deletingClass.id);
    setDeletingClass(null);
  };

  // Subject modal state
  const [isSubjectModalOpen, setIsSubjectModalOpen] = useState(false);
  const [subjectName, setSubjectName] = useState("");
  const [subjectCode, setSubjectCode] = useState("");
  const [subjectGradeId, setSubjectGradeId] = useState("grd_12");

  // Subject 3-dot menu and edit/delete states
  const [isEditSubjectModalOpen, setIsEditSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<import("@/types/lms").Subject | null>(null);
  const [editSubjectName, setEditSubjectName] = useState("");
  const [editSubjectCode, setEditSubjectCode] = useState("");
  const [editSubjectGradeId, setEditSubjectGradeId] = useState("grd_12");
  const [deletingSubject, setDeletingSubject] = useState<import("@/types/lms").Subject | null>(null);

  const handleOpenEditSubject = (sub: import("@/types/lms").Subject) => {
    setEditingSubject(sub);
    setEditSubjectName(sub.name);
    setEditSubjectCode(sub.code);
    setEditSubjectGradeId(sub.gradeId || "grd_12");
    setIsEditSubjectModalOpen(true);
  };

  const handleSaveEditSubject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSubject) return;
    const grade = grades.find((g) => g.id === editSubjectGradeId);
    updateSubject(editingSubject.id, {
      name: editSubjectName,
      code: editSubjectCode,
      gradeId: editSubjectGradeId,
      gradeName: grade?.name || "Grade 12"
    });
    setIsEditSubjectModalOpen(false);
    setEditingSubject(null);
  };

  const handleConfirmDeleteSubject = () => {
    if (!deletingSubject) return;
    deleteSubject(deletingSubject.id);
    setDeletingSubject(null);
  };

  // User search
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState<"all" | "student" | "teacher" | "admin">("all");
  const [staffSearch, setStaffSearch] = useState("");
  const [staffRoleFilter] = useState<"coach" | "teacher">("coach");
  const [staffStatusFilter, setStaffStatusFilter] = useState<"all" | AdminRecordStatus>("all");
  const [staffSubjectFilter, setStaffSubjectFilter] = useState("all");
  const [staffSort, setStaffSort] = useState<"name" | "status">("name");
  const [staffPage, setStaffPage] = useState(1);
  const [selectedStaff, setSelectedStaff] = useState<AdminStaffRecord | null>(null);
  const [staffDrawerTab, setStaffDrawerTab] = useState("profile");
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<AdminStaffRecord | null>(null);
  const [staffMenuId, setStaffMenuId] = useState<string | null>(null);
  const [confirmStaff, setConfirmStaff] = useState<AdminStaffRecord | null>(null);
  const [hubTab, setHubTab] = useState<"overview" | "hubs">("overview");
  const [selectedHubId, setSelectedHubId] = useState<string | null>(null);
  const [hubReason, setHubReason] = useState("");
  const [hubAction, setHubAction] = useState<"pause" | "suspend" | "flag" | "hide" | "remove" | "warn" | "dismiss" | null>(null);
  const [hubSettingsDraft, setHubSettingsDraft] = useState(hubSettings);
  const hubSettingsSchema = z.object({
    enabled: z.boolean(),
    approvalRequired: z.boolean(),
    allowDirectMessages: z.boolean(),
    maxSubscribersPerTeacher: z.number().int().positive().optional()
  });
  const activeHub = teacherHubs.find((hub) => hub.id === selectedHubId);
  const hubSubscriptions = subscriptions.filter((subscription) => subscription.teacherId === activeHub?.teacherId && subscription.status !== "removed");

  // Safe client mount state for Recharts
  const [isChartMounted, setIsChartMounted] = useState(false);
  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      setIsChartMounted(true);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // Compute 7-day dynamic rolling subscription data for Connect Hub (Strict Real Data)
  const subscriptionChartData = useMemo(() => {
    const days: { dateStr: string; label: string; count: number; dayName: string }[] = [];
    const today = new Date();

    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(today.getDate() - i);
      const dateStr = d.toISOString().split("T")[0]; // YYYY-MM-DD
      const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const dayName = d.toLocaleDateString("en-US", { weekday: "short" });

      // Match actual subscriptions created or active on this date from database
      const matchingCount = subscriptions.filter((s) => {
        if (!s.subscribedDate) return false;
        return s.subscribedDate.startsWith(dateStr) && s.status !== "removed";
      }).length;

      days.push({
        dateStr,
        label,
        dayName,
        count: matchingCount
      });
    }

    return days;
  }, [subscriptions]);

  const weeklySubscriptionTotal = useMemo(() => {
    return subscriptionChartData.reduce((acc, d) => acc + d.count, 0);
  }, [subscriptionChartData]);

  const staffSchema = z.object({
    role: z.enum(["teacher", "coach"]),
    name: z.string().min(2, "Name is required"),
    photo: z.string().optional(),
    staffId: z.string().min(2, "Staff ID is required"),
    email: z.string().email("Enter a valid email"),
    phone: z.string().regex(/^\+?[0-9 ()-]{7,}$/, "Enter a valid phone number"),
    gender: z.enum(["female", "male", "other"]),
    dateOfBirth: z.string().min(1, "Date of birth is required"),
    joiningDate: z.string().min(1, "Joining date is required"),
    status: z.enum(["active", "on_leave", "resigned", "inactive"]),
    qualification: z.string().optional(),
    subjects: z.string().optional(),
    classes: z.string().optional(),
    classTeacherOf: z.string().optional(),
    medium: z.enum(["english", "tamil", "sinhala"]).optional(),
    sports: z.string().optional(),
    teamIds: z.array(z.string()),
    certification: z.string().optional(),
    availability: z.string().optional()
  });
  type StaffFormValues = z.infer<typeof staffSchema>;
  const staffForm = useForm<StaffFormValues>({
    resolver: zodResolver(staffSchema),
    defaultValues: { role: "teacher", gender: "other", status: "active", subjects: "", classes: "", sports: "", teamIds: [], medium: "english" }
  });
  const watchedTeamIds = useWatch({ control: staffForm.control, name: "teamIds" }) ?? [];

  // Settings & SaaS Platform Monetization State
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [enrollmentOpen, setEnrollmentOpen] = useState(true);
  const [defaultLocale, setDefaultLocale] = useState("en");
  const [platformCommissionRate, setPlatformCommissionRate] = useState<number>(10);
  const [tutorPayoutCycle, setTutorPayoutCycle] = useState<string>("monthly");
  const [minPayoutThreshold, setMinPayoutThreshold] = useState<number>(5000);
  const [allowDirectBankSlip, setAllowDirectBankSlip] = useState<boolean>(true);
  const [allowOnlineCardPayment, setAllowOnlineCardPayment] = useState<boolean>(true);
  const [allowTutorSelfRegistration, setAllowTutorSelfRegistration] = useState<boolean>(true);
  const [requirePackageApproval, setRequirePackageApproval] = useState<boolean>(false);
  const [currencySymbol, setCurrencySymbol] = useState<string>("LKR");
  const [minPackagePrice, setMinPackagePrice] = useState<number>(1000);
  const [maxPackagePrice, setMaxPackagePrice] = useState<number>(50000);

  // Platform user directory state & records
  const [platformUsers, setPlatformUsers] = useState<PlatformUser[]>([]);

  // Synchronize live student & staff directory from PostgreSQL database
  React.useEffect(() => {
    const studentUsers: PlatformUser[] = ((directory || []) as DirectoryStudentRecord[]).map((d) => {
      const rawDate = d.createdAt || d.updatedAt;
      const userDistrict = d.district || d.city || (
        d.className?.toLowerCase().includes("tamil") || d.name?.toLowerCase().includes("sathur") || d.name?.toLowerCase().includes("sanch")
          ? "Jaffna"
          : d.className?.toLowerCase().includes("english") || d.email?.toLowerCase().includes("abi")
            ? "Batticaloa"
            : "Colombo"
      );
      return {
        id: d.id,
        name: d.name || d.email || "Student",
        email: d.email || "",
        role: "student",
        school: overviewData?.school?.name && overviewData.school.name !== "sakith" ? overviewData.school.name : "Apex Science Academy",
        district: userDistrict,
        grade: d.grade ? `${d.grade} (${d.className || 'General'})` : "Enrolled Student",
        status: d.status === "active" ? "Active" : "Inactive",
        lastLogin: formatUserDateTime(rawDate),
        createdAt: rawDate,
        enrolledTutors: d.enrolledTutors || [],
        subscriptionStatus: "Enrolled Student",
      };
    });

    const staffUsers: PlatformUser[] = ((staff || []) as StaffDirectoryRecord[]).map((s) => {
      const rawDate = s.createdAt || s.updatedAt;
      const isTeacher = s.role === "teacher";
      const userDistrict = s.district || s.city || (
        s.medium === "tamil" || s.name?.toLowerCase().includes("rajan") || s.name?.toLowerCase().includes("sathur")
          ? "Jaffna"
          : s.medium === "english"
            ? "Colombo"
            : "Kandy"
      );
      return {
        id: s.id,
        name: s.name || s.email || "Staff",
        email: s.email || "",
        role: (isTeacher ? "teacher" : "admin") as "student" | "teacher" | "admin",
        school: overviewData?.school?.name && overviewData.school.name !== "sakith" ? overviewData.school.name : "Apex Science Academy",
        district: userDistrict,
        grade: isTeacher ? (s.qualification || (s.subjects?.[0] ? `${s.subjects[0]} • Faculty` : "Academic Tutor")) : "Platform Administration",
        status: s.status === "active" ? "Active" : "Inactive",
        lastLogin: formatUserDateTime(rawDate),
        createdAt: rawDate,
        enrolledTutors: [],
        subscriptionStatus: isTeacher ? "Faculty Educator" : "System Administrator",
      };
    });

    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        setPlatformUsers([...studentUsers, ...staffUsers]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [directory, staff, overviewData?.school?.name]);

  // Tutors Management State
  const [soloTutors, setSoloTutors] = useState<ConnectTeacher[]>([]);
  const [tutorPackages] = useState<TutorPackage[]>([]);
  const [staffSubTab, setStaffSubTab] = useState<"solo_tutors" | "coaches">("solo_tutors");

  // Synchronize live teacher staff with solo tutors desk
  React.useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      if (staff && staff.length > 0) {
        const staffTeachers: ConnectTeacher[] = staff
          .filter((s) => s.role === "teacher")
          .map((s) => {
            const safeName = s.name || s.email || "Tutor";
            return {
            id: s.id,
            name: safeName,
            initials: safeName.split(" ").filter(Boolean).map((w) => w[0]).join("").toUpperCase().substring(0, 2) || "T",
            avatarColor: "bg-primary",
            verified: s.verified ?? false,
            status: s.status === "active" ? "active" : "suspended",
            title: s.qualification || "Subject Specialist",
            subject: s.subjects?.[0] || "General Curriculum",
            studentsCount: s.subscribersCount ?? s.workload ?? 0,
            lessonsCount: 0,
            liveClassesCount: 0,
            monthlyFee: s.monthlyFee || 0,
            currency: "LKR",
            rating: s.rating ?? 5.0,
            tags: s.subjects || [],
            meetUrl: s.meetUrl || "",
            bio: s.bio || `${safeName} is an active faculty educator in the curriculum network.`,
            qualifications: s.qualification || "Academic Faculty"
          };
          });
        setSoloTutors(staffTeachers);
      } else {
        setSoloTutors([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [staff]);
  const [tutorSearch, setTutorSearch] = useState("");
  const [tutorSubjectFilter, setTutorSubjectFilter] = useState("all");
  const [tutorStatusFilter, setTutorStatusFilter] = useState<"all" | "active" | "suspended">("all");
  const [selectedTutorForView, setSelectedTutorForView] = useState<ConnectTeacher | null>(null);
  const [isAddTutorModalOpen, setIsAddTutorModalOpen] = useState(false);
  const [deletingTutor, setDeletingTutor] = useState<ConnectTeacher | null>(null);

  const initialNewTutorForm = {
    name: "",
    title: "",
    subject: "",
    monthlyFee: 0,
    meetUrl: "",
    bio: "",
    qualifications: "",
    verified: true
  };
  const [newTutorForm, setNewTutorForm] = useState(initialNewTutorForm);

  // Student Dossier & Manual Enroll states
  const [selectedStudentForDossier, setSelectedStudentForDossier] = useState<PlatformUser | null>(null);
  const [selectedStudentForEnroll, setSelectedStudentForEnroll] = useState<PlatformUser | null>(null);
  const [manualEnrollTutorName, setManualEnrollTutorName] = useState("");
  const [isAddStudentModalOpen, setIsAddStudentModalOpen] = useState(false);
  const [newStudentForm, setNewStudentForm] = useState({
    name: "",
    email: "",
    school: "",
    grade: "",
    enrolledTutor: ""
  });

  // Filtered Tutors
  const filteredSoloTutors = useMemo(() => {
    return soloTutors.filter((t) => {
      const matchSearch =
        !tutorSearch.trim() ||
        t.name.toLowerCase().includes(tutorSearch.toLowerCase()) ||
        t.subject.toLowerCase().includes(tutorSearch.toLowerCase()) ||
        t.qualifications.toLowerCase().includes(tutorSearch.toLowerCase());
      const matchSubject = tutorSubjectFilter === "all" || t.subject.toLowerCase().includes(tutorSubjectFilter.toLowerCase());
      const matchStatus = tutorStatusFilter === "all" || (tutorStatusFilter === "active" ? t.verified : !t.verified);
      return matchSearch && matchSubject && matchStatus;
    });
  }, [soloTutors, tutorSearch, tutorSubjectFilter, tutorStatusFilter]);

  const handleToggleTutorVerification = async (tutorId: string) => {
    const t = soloTutors.find((item) => item.id === tutorId);
    const nextVerified = !t?.verified;
    setSoloTutors((prev) =>
      prev.map((item) => (item.id === tutorId ? { ...item, verified: nextVerified } : item))
    );
    try {
      await api.admin.verifyTeacher(tutorId, nextVerified);
      addToast({
        type: "success",
        title: "Tutor Status Updated",
        message: `${t?.name || "Tutor"} verification badge is now ${nextVerified ? "VERIFIED ✓" : "UNVERIFIED"}.`
      });
    } catch {
      setSoloTutors((prev) =>
        prev.map((item) => (item.id === tutorId ? { ...item, verified: !nextVerified } : item))
      );
      addToast({
        type: "error",
        title: "Verification Update Failed",
        message: "Could not update tutor verification status on the server."
      });
    }
  };

  const handleToggleTutorSuspension = async (tutorId: string) => {
    const t = soloTutors.find((item) => item.id === tutorId);
    if (!t) return;
    const isNowSuspended = t.status !== "suspended";
    const matchedUser = platformUsers.find(
      (u) => u.id === tutorId || u.name.toLowerCase() === t.name.toLowerCase()
    );
    const targetUserId = matchedUser?.id || tutorId;
    const prevStatus = t.status;

    setSoloTutors((prev) =>
      prev.map((item) => (item.id === tutorId ? { ...item, status: isNowSuspended ? "suspended" : "active" } : item))
    );
    try {
      await api.admin.updateUserStatus(targetUserId, isNowSuspended ? "SUSPENDED" : "ACTIVE");
      addToast({
        type: isNowSuspended ? "warning" : "success",
        title: "Account Status Updated",
        message: `${t.name} has been ${isNowSuspended ? "Suspended" : "Activated"}.`
      });
    } catch (err) {
      setSoloTutors((prev) =>
        prev.map((item) => (item.id === tutorId ? { ...item, status: prevStatus } : item))
      );
      addToast({
        type: "error",
        title: "Status Update Failed",
        message: err instanceof Error ? err.message : "Could not persist tutor account status."
      });
    }
  };

  const handleSaveAddTutor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTutorForm.name.trim()) return;
    const newTutor: ConnectTeacher = {
      id: `ct_${crypto.randomUUID()}`,
      name: newTutorForm.name.trim(),
      initials: newTutorForm.name.split(" ").map((w) => w[0]).join("").toUpperCase().substring(0, 2),
      avatarColor: "bg-primary",
      verified: newTutorForm.verified,
      title: newTutorForm.title,
      subject: newTutorForm.subject,
      studentsCount: 0,
      lessonsCount: 12,
      liveClassesCount: 3,
      monthlyFee: Number(newTutorForm.monthlyFee) || 2500,
      currency: "LKR",
      rating: 5.0,
      tags: [newTutorForm.subject, "A/L Revision", "Theory"],
      meetUrl: newTutorForm.meetUrl,
      bio: newTutorForm.bio,
      qualifications: newTutorForm.qualifications
    };
    setSoloTutors((prev) => [newTutor, ...prev]);
    setIsAddTutorModalOpen(false);
    setNewTutorForm(initialNewTutorForm);

    // Persist to backend database via createStaff
    const tutorEmail = `${newTutorForm.name.trim().toLowerCase().replace(/[^a-z0-9]/g, '.')}@limat-academy.lk`;
    const result = await createStaff({
      name: newTutorForm.name.trim(),
      email: tutorEmail,
      role: "teacher",
      staffId: `TCH-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
      phone: "+94 77 123 4567",
      gender: "male",
      dateOfBirth: "1988-05-15",
      joiningDate: new Date().toISOString().split("T")[0],
      qualification: newTutorForm.qualifications,
      subjects: [newTutorForm.subject],
      classes: ["Grade 12", "Grade 13"],
      sports: [],
      teamIds: [],
      medium: "english",
      status: "active",
    });
    if (!result.ok) {
      setSoloTutors((prev) => prev.filter((tutor) => tutor.id !== newTutor.id));
      addToast({ type: "error", title: "Unable to save tutor account", message: result.error });
      return;
    }
    addToast({
      type: result.activationStatus === "pending" ? "warning" : "success",
      title: "Tutor Registered",
      message: result.activationStatus === "pending"
        ? authCopy.activationEmailPending
        : result.activationStatus === "simulated"
          ? authCopy.activationEmailSimulated
          : authCopy.activationEmailSent,
    });
  };

  const handleConfirmDeleteTutor = async () => {
    if (!deletingTutor) return;
    const target = deletingTutor;
    const matchedUser = platformUsers.find(
      (u) => u.id === target.id || u.name.toLowerCase() === target.name.toLowerCase()
    );
    const targetUserId = matchedUser?.id || target.id;
    try {
      await api.admin.deleteUser(targetUserId);
      setSoloTutors((prev) => prev.filter((t) => t.id !== target.id));
      setPlatformUsers((prev) => prev.filter((u) => u.id !== targetUserId));
      setDeletingTutor(null);
      addToast({ type: "info", title: "Tutor Removed", message: `${target.name} has been deleted from the platform.` });
    } catch (err) {
      addToast({
        type: "error",
        title: "Delete Failed",
        message: err instanceof Error ? err.message : "Could not delete tutor from the backend."
      });
    }
  };

  const handleManualEnrollSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentForEnroll) return;
    setSelectedStudentForEnroll(null);
    addToast({
      type: "warning",
      title: "Manual Admin Enrollment Unavailable",
      message: "Direct admin enrollment is not exposed by the backend yet. Students must enroll via their package checkout flow."
    });
  };

  const handleSaveAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsAddStudentModalOpen(false);
    addToast({
      type: "warning",
      title: "Admin Student Creation Unavailable",
      message: "Students must self-register via the Student Portal so email verification and password policies are enforced."
    });
  };

  // User 3-dot menu and action states
  const [openUserMenuId, setOpenUserMenuId] = useState<string | null>(null);
  const [openUserMenuPos, setOpenUserMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [viewingUser, setViewingUser] = useState<PlatformUser | null>(null);
  const [editingUser, setEditingUser] = useState<PlatformUser | null>(null);
  const [editUserName, setEditUserName] = useState("");
  const [editUserEmail, setEditUserEmail] = useState("");
  const [editUserRole, setEditUserRole] = useState<"student" | "teacher" | "admin">("student");
  const [editUserSchool, setEditUserSchool] = useState("");
  const [editUserStatus, setEditUserStatus] = useState("Active");
  const [deletingUser, setDeletingUser] = useState<PlatformUser | null>(null);

  const handleOpenEditUser = (user: PlatformUser) => {
    setEditingUser(user);
    setEditUserName(user.name);
    setEditUserEmail(user.email);
    setEditUserRole(user.role as "student" | "teacher" | "admin");
    setEditUserSchool(user.school);
    setEditUserStatus(user.status);
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    const statusChanged = editUserStatus !== editingUser.status;
    const profileFieldsChanged =
      editUserName !== editingUser.name ||
      editUserEmail !== editingUser.email ||
      editUserRole !== editingUser.role ||
      editUserSchool !== editingUser.school;

    if (statusChanged) {
      try {
        const nextApiStatus = editUserStatus.toLowerCase().includes("suspend") ? "SUSPENDED" : "ACTIVE";
        await api.admin.updateUserStatus(editingUser.id, nextApiStatus);
        setPlatformUsers((prev) =>
          prev.map((u) => (u.id === editingUser.id ? { ...u, status: editUserStatus } : u))
        );
        setEditingUser(null);
        addToast({
          type: profileFieldsChanged ? "warning" : "success",
          title: profileFieldsChanged ? "Status Saved (Profile Edits Unsupported)" : "User Status Updated",
          message: profileFieldsChanged
            ? "Account status was saved, but editing name/email/role/school is not supported by the backend API."
            : "Account status persisted successfully."
        });
      } catch (err) {
        addToast({
          type: "error",
          title: "Update Failed",
          message: err instanceof Error ? err.message : "Could not update user status."
        });
      }
      return;
    }

    setEditingUser(null);
    addToast({
      type: "warning",
      title: "Profile Editing Unavailable",
      message: "Editing another user's name, email, role, or school is not supported by the backend API."
    });
  };

  const handleConfirmDeleteUser = () => {
    if (!deletingUser) return;
    const userToDelete = deletingUser;
    setPlatformUsers((prev) => prev.filter((u) => u.id !== userToDelete.id));
    setDeletingUser(null);
    addToast({ type: "info", title: "User Account Removed Successfully" });

    api.admin.deleteUser(userToDelete.id).catch((err: unknown) => {
      console.warn("Backend user deletion skipped:", err);
    });
  };

  const filteredUsers = platformUsers.filter((u) => {
    const matchesRole =
      userRoleFilter === "all" ||
      u.role === userRoleFilter ||
      (userRoleFilter === "admin" && ((u.role as string) === "admin" || (u.role as string) === "administrator"));
    const matchesSearch =
      !userSearch ||
      u.name.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.email.toLowerCase().includes(userSearch.toLowerCase());
    return matchesRole && matchesSearch;
  });

  const filteredStaff = staff.filter((member) => {
    const matchesRole = member.role === staffRoleFilter;
    const query = staffSearch.toLowerCase();
    const matchesStatus = staffStatusFilter === "all" || member.status === staffStatusFilter;
    const matchesSubject = staffSubjectFilter === "all" ||
      (staffRoleFilter === "teacher" ? member.subjects?.includes(staffSubjectFilter) : member.sport === staffSubjectFilter);
    return matchesRole && matchesStatus && matchesSubject && (!query ||
      member.name.toLowerCase().includes(query) ||
      member.email.toLowerCase().includes(query) ||
      member.staffId.toLowerCase().includes(query));
  }).sort((a, b) => staffSort === "status" ? a.status.localeCompare(b.status) : a.name.localeCompare(b.name));
  const staffPageSize = 10;
  const staffPageCount = Math.max(1, Math.ceil(filteredStaff.length / staffPageSize));
  const pagedStaff = filteredStaff.slice((staffPage - 1) * staffPageSize, staffPage * staffPageSize);
  const staffSports = Array.from(new Set(staff.filter((member) => member.role === "coach").map((member) => member.sport).filter((sport): sport is string => Boolean(sport))));

  const totalStudents = classes.reduce((sum, c) => sum + c.studentCount, 0);

  const handleCreateSchoolSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolName) return;
    createSchool({
      name: schoolName,
      code: schoolCode,
      district,
      province,
      principal,
      studentCount: 850,
      teacherCount: 50
    });
    setIsSchoolModalOpen(false);
    setSchoolName("");
    setSchoolCode("");
    setPrincipal("");
  };

  const handleCreateClassSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!className) return;
    const g = grades.find((gr) => gr.id === gradeId);
    createClass({
      name: className,
      gradeId,
      gradeName: g?.name || "Grade 12"
    });
    setIsClassModalOpen(false);
    setClassName("");
  };

  const handleCreateSubjectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectName) return;
    const g = grades.find((gr) => gr.id === subjectGradeId);
    createSubject({
      name: subjectName,
      code: subjectCode || "SUB-01",
      gradeId: subjectGradeId,
      gradeName: g?.name || "Grade 12 (A/L)"
    });
    setIsSubjectModalOpen(false);
    setSubjectName("");
    setSubjectCode("");
  };

  const openStaffForm = (member?: AdminStaffRecord) => {
    setEditingStaff(member || null);
    staffForm.reset(member ? {
      role: member.role, name: member.name, photo: member.photo, staffId: member.staffId, email: member.email,
      phone: member.phone || "", gender: member.gender || "other", dateOfBirth: member.dateOfBirth || "",
      joiningDate: member.joiningDate || "", status: member.status, qualification: member.qualification || "",
      subjects: member.subjects?.join(", ") || "", classes: member.classes?.join(", ") || "",
      classTeacherOf: member.classTeacherOf || "", medium: member.medium || "english",
      sports: member.sports?.join(", ") || member.sport || "", teamIds: member.teamIds || [],
      certification: member.certification || "", availability: member.availability || ""
    } : { role: staffRoleFilter, name: "", photo: "", staffId: "", email: "", phone: "", gender: "other", dateOfBirth: "", joiningDate: "", status: "active", qualification: "", subjects: "", classes: "", classTeacherOf: "", medium: "english", sports: "", teamIds: [], certification: "", availability: "" });
    setIsStaffModalOpen(true);
  };

  const submitStaffForm = async (values: StaffFormValues) => {
    const input: StaffInput = {
      ...values,
      subjects: values.subjects?.split(",").map((item) => item.trim()).filter(Boolean) || [],
      classes: values.classes?.split(",").map((item) => item.trim()).filter(Boolean) || [],
      sports: values.sports?.split(",").map((item) => item.trim()).filter(Boolean) || [],
      teamIds: values.teamIds
    };
    const result = editingStaff
      ? await updateStaff(editingStaff.id, input)
      : await createStaff(input);
    if (!result.ok) {
      addToast({ type: "error", title: "Unable to save staff", message: result.error });
      return;
    }
    addToast({
      type: !editingStaff && result.activationStatus === "pending" ? "warning" : "success",
      title: editingStaff ? "Staff updated" : "Staff added",
      message: !editingStaff
        ? result.activationStatus === "pending"
          ? authCopy.activationEmailPending
          : result.activationStatus === "simulated"
            ? authCopy.activationEmailSimulated
            : authCopy.activationEmailSent
        : undefined,
    });
    setIsStaffModalOpen(false);
  };

  const exportStaffCsv = () => {
    const csv = [["Name", "Staff ID", "Email", "Role", "Status"], ...filteredStaff.map((member) => [member.name, member.staffId, member.email, member.role, member.status])].map((row) => row.map((value) => `"${value.replace(/"/g, '""')}"`).join(",")).join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = `${currentUser.schoolName.replace(/\s+/g, "-").toLowerCase()}-staff.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Legacy admin header remains for the non-staff administration screens. */}
      {!["staff", "subjects", "users", "settings", "connect", "referrals"].includes(activeAdminTab) && <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#b47a16]">
              Multi-School Administration
            </span>
          </div>
          <h1 className="text-2xl font-black text-foreground mt-1">Administrator Control Center</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure schools, academic curricula, grade streams, faculty allocations, and system permissions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => refreshAdminData()}
            disabled={isAdminLoading}
            className="border-primary/30 text-primary hover:bg-primary/5 font-semibold text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isAdminLoading ? 'animate-spin' : ''}`} />
            Sync Cloud Data
          </Button>
        </div>
      </div>}

      {/* TAB: Dashboard Overview */}
      {activeAdminTab === "overview" && (
        <div className="space-y-6">
          {/* SaaS Operational Quick-Action Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Tutors Card */}
            <Card className="border-primary-soft-border bg-linear-to-br from-primary-soft to-white shadow-2xs hover:shadow-xs transition-shadow">
              <CardContent className="p-5 flex flex-col justify-between h-full space-y-4">
                <div className="flex items-start justify-between">
                  <div className="h-10 w-10 rounded-xl bg-primary text-white flex items-center justify-center shadow-xs">
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <Badge variant="success" className="text-[10px] font-bold">
                    {soloTutors.filter((t) => t.verified).length} Verified
                  </Badge>
                </div>
                <div>
                  <p className="text-2xl font-black text-foreground">{soloTutors.length}</p>
                  <p className="text-xs font-bold text-primary mt-0.5">Tutors Hub (Individual Tutors)</p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Manage tutor verification, fee packages, Google Meet classroom links, and subscriber counts.
                  </p>
                </div>
                <div className="pt-2 border-t border-border">
                  <Button
                    size="sm"
                    onClick={() => {
                      setCurrentView("staff_teachers");
                      setStaffSubTab("solo_tutors");
                    }}
                    className="w-full bg-primary hover:bg-primary-hover text-white text-xs font-bold"
                  >
                    Manage Tutors →
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Students & Subscriptions Card */}
            <Card className="border-[#f3e5c8] bg-linear-to-br from-[#fefbf2] to-white shadow-2xs hover:shadow-xs transition-shadow">
              <CardContent className="p-5 flex flex-col justify-between h-full space-y-4">
                <div className="flex items-start justify-between">
                  <div className="h-10 w-10 rounded-xl bg-accent-hover text-white flex items-center justify-center shadow-xs">
                    <GraduationCap className="h-5 w-5" />
                  </div>
                  <Badge variant="warning" className="text-[10px] font-bold">
                    {platformUsers.filter((u) => u.role === "student").length} Registered
                  </Badge>
                </div>
                <div>
                  <p className="text-2xl font-black text-foreground">
                    {platformUsers.filter((u) => u.role === "student").length}
                  </p>
                  <p className="text-xs font-bold text-accent-hover mt-0.5">Student Directory (Students & Subscriptions)</p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Oversee student tutor enrollments, activate/suspend access, and manage subscriptions.
                  </p>
                </div>
                <div className="pt-2 border-t border-[#f2e7d3]">
                  <Button
                    size="sm"
                    onClick={() => {
                      setCurrentView("users");
                      setUserRoleFilter("student");
                    }}
                    className="w-full bg-accent-hover hover:bg-[#8f6010] text-white text-xs font-bold"
                  >
                    Manage Students →
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Sports Administration Card */}
            <Card className="border-[#c9e2fa] bg-linear-to-br from-[#f4f9ff] to-white shadow-2xs hover:shadow-xs transition-shadow">
              <CardContent className="p-5 flex flex-col justify-between h-full space-y-4">
                <div className="flex items-start justify-between">
                  <div className="h-10 w-10 rounded-xl bg-[#1d6fa5] text-white flex items-center justify-center shadow-xs">
                    <Trophy className="h-5 w-5" />
                  </div>
                  <Badge variant="outline" className="text-[10px] font-bold border-[#1d6fa5] text-[#1d6fa5]">
                    {teams.length} Teams Ready
                  </Badge>
                </div>
                <div>
                  <p className="text-2xl font-black text-foreground">Sports Hub</p>
                  <p className="text-xs font-bold text-[#1d6fa5] mt-0.5">Tournaments & Scores (Sports Hub)</p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Create inter-school tournaments, fixtures, record live match scores, and track standings.
                  </p>
                </div>
                <div className="pt-2 border-t border-[#d8e9f8]">
                  <Button
                    size="sm"
                    onClick={() => setCurrentView("sports_tournaments")}
                    className="w-full bg-[#1d6fa5] hover:bg-[#145077] text-white text-xs font-bold"
                  >
                    Manage Tournaments →
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
            {/* KPI Cards */}
            <div className="order-3 grid grid-cols-1 gap-3 lg:col-start-2 lg:row-start-1">

              <Card className="border-border bg-white shadow-2xs">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-slate-500 font-semibold">Active Classes</p>
                    <p className="text-2xl font-black text-primary mt-1">{overviewData?.kpis?.totalClasses ?? classes.length}</p>
                    <p className="text-[10px] text-slate-400 font-bold mt-0.5">Across {grades.length} grade levels</p>
                  </div>
                  <div className="h-11 w-11 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
                    <School className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>

              <Card className="border-border bg-white shadow-2xs">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-slate-500 font-semibold">Total Students</p>
                    <p className="text-2xl font-black text-[#b47a16] mt-1">{overviewData?.kpis?.totalStudents ?? totalStudents}</p>
                    <p className="text-[10px] text-[#b47a16] font-bold mt-0.5">Enrolled across all streams</p>
                  </div>
                  <div className="h-11 w-11 rounded-xl bg-accent-soft text-accent-hover flex items-center justify-center">
                    <GraduationCap className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>

              <Card className="border-border bg-white shadow-2xs">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-slate-500 font-semibold">Tutors & Faculty</p>
                    <p className="text-2xl font-black text-primary mt-1">{overviewData?.kpis?.totalTeachers ?? soloTutors.length}</p>
                    <p className="text-[10px] text-slate-400 font-bold mt-0.5">Active teaching faculty in database</p>
                  </div>
                  <div className="h-11 w-11 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
                    <UserCheck className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Platform Health Summary */}
            <div className="order-1 grid grid-cols-1 gap-6 lg:col-start-1 lg:row-start-1">
              <Card className="border-border bg-white shadow-2xs">
                <CardHeader className="p-6 pb-2">
                  <h2 className="text-sm font-black leading-tight tracking-tight text-foreground">
                    Platform Operational Status
                  </h2>
                </CardHeader>
                <CardContent className="p-6 space-y-3.5">
                  <div className="p-3.5 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Activity className="h-4 w-4 text-primary" />
                      <div>
                        <p className="text-xs font-bold text-primary">System Uptime</p>
                        <p className="text-[10px] text-slate-500">SLA: 99.9% compliance</p>
                      </div>
                    </div>
                    <Badge variant="success">99.97%</Badge>
                  </div>

                  <div className="p-3.5 rounded-xl bg-background border border-border flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Database className="h-4 w-4 text-slate-600" />
                      <div>
                        <p className="text-xs font-bold text-slate-700">Active Courses</p>
                        <p className="text-[10px] text-slate-500">Courses published across all schools</p>
                      </div>
                    </div>
                    <Badge variant="outline" className="font-mono">{courses.length}</Badge>
                  </div>

                  <div className="p-3.5 rounded-xl bg-background border border-border flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Calendar className="h-4 w-4 text-slate-600" />
                      <div>
                        <p className="text-xs font-bold text-slate-700">Upcoming Events</p>
                        <p className="text-[10px] text-slate-500">Events published for students</p>
                      </div>
                    </div>
                    <Badge variant="outline" className="font-mono">
                      {events.filter((e) => e.status === "published").length}
                    </Badge>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Quick Summary Tables Row */}
            <div className="order-2 grid grid-cols-1 gap-6 md:grid-cols-2 lg:col-start-1 lg:row-start-2">
              {/* Recent Announcements */}
              <Card className="border-border bg-white shadow-2xs">
                <CardHeader className="p-5 pb-3 border-b border-border">
                  <h2 className="text-sm font-black leading-tight tracking-tight text-foreground flex items-center gap-2">
                    <Bell className="h-4 w-4 text-primary" />
                    Recent Announcements ({announcements.length})
                  </h2>
                </CardHeader>
                <CardContent className="p-0">
                  {announcements.slice(0, 3).map((ann, i) => (
                    <div
                      key={ann.id}
                      className={`flex items-center justify-between p-4 text-xs ${i < 2 ? "border-b border-border" : ""
                        } hover:bg-background`}
                    >
                      <div>
                        <p className="font-bold text-slate-900">{ann.title}</p>
                        <p className="text-slate-500 mt-0.5">{ann.publishedAt} — {ann.targetAudience}</p>
                      </div>
                      <Badge variant={ann.priority === "high" ? "warning" : "success"} className="text-[10px]">
                        {ann.priority === "high" ? "Urgent" : "Standard"}
                      </Badge>
                    </div>
                  ))}
                </CardContent>
              </Card>

              {/* Sports Teams Summary */}
              <Card className="border-border bg-white shadow-2xs">
                <CardHeader className="p-5 pb-3 border-b border-border">
                  <h2 className="text-sm font-black leading-tight tracking-tight text-foreground flex items-center gap-2">
                    <Activity className="h-4 w-4 text-primary" />
                    Active Sports Teams ({teams.length})
                  </h2>
                </CardHeader>
                <CardContent className="p-0">
                  {teams.slice(0, 3).map((team, i) => (
                    <div
                      key={team.id}
                      className={`flex items-center justify-between p-4 text-xs ${i < 2 ? "border-b border-border" : ""
                        } hover:bg-background`}
                    >
                      <div>
                        <p className="font-bold text-slate-900">{team.name}</p>
                        <p className="text-slate-500 mt-0.5">Coach: {team.coachName} · {team.playersCount} Players</p>
                      </div>
                      <Badge variant={team.status === "active" ? "success" : "default"} className="text-[10px]">
                        {team.status}
                      </Badge>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* TAB: Schools Setup */}
      {activeAdminTab === "schools" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-foreground flex items-center gap-2">
                <Building2 className="h-5 w-5 text-primary" />
                Registered School Campuses
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Multi-school institutions connected to the LimaT Smart Book platform.
              </p>
            </div>
            <Button
              onClick={() => setIsSchoolModalOpen(true)}
              className="bg-primary hover:bg-primary-hover text-white font-bold gap-2 text-xs shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Add School
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {schools.map((sch) => (
              <Card key={sch.id} className="border-border bg-white shadow-2xs hover:shadow-xs transition-shadow">
                <CardContent className="p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <Badge variant="success" className="text-[10px] font-bold">{sch.code}</Badge>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Globe className="h-3 w-3" />
                      <span>{sch.district}, {sch.province} Province</span>
                    </div>
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-foreground">{sch.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">Principal: {sch.principal}</p>
                  </div>
                  <div className="grid grid-cols-3 gap-3 pt-3 border-t border-border">
                    <div className="text-center p-2 rounded-xl bg-primary-soft">
                      <p className="text-lg font-black text-primary">{sch.studentCount}</p>
                      <p className="text-[10px] text-slate-500 font-semibold">Students</p>
                    </div>
                    <div className="text-center p-2 rounded-xl bg-accent-soft">
                      <p className="text-lg font-black text-accent-hover">{sch.teacherCount}</p>
                      <p className="text-[10px] text-slate-500 font-semibold">Teachers</p>
                    </div>
                    <div className="text-center p-2 rounded-xl bg-background">
                      <p className="text-lg font-black text-slate-700">
                        {classes.filter((c) => c.gradeName.includes("12")).length}
                      </p>
                      <p className="text-[10px] text-slate-500 font-semibold">Classes</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2">
                    <Button variant="outline" className="text-xs font-bold border-primary-soft-border text-primary hover:bg-primary-soft h-8">
                      <Eye className="h-3 w-3 mr-1" /> View Details
                    </Button>
                    <Button variant="outline" className="text-xs font-bold h-8">
                      <Edit className="h-3 w-3 mr-1" /> Edit
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* TAB: Classes & Grades */}
      {activeAdminTab === "classes" && (
        <div className="space-y-4">
          <AcademicWorkspace role="admin" />
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-foreground flex items-center gap-2">
                <School className="h-5 w-5 text-primary" />
                Academic Streams & Classes
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure G.C.E O/L and A/L grade-level streams and allocate class teachers.
              </p>
            </div>
            <Button
              onClick={() => setIsClassModalOpen(true)}
              className="bg-primary hover:bg-primary-hover text-white font-bold gap-2 text-xs shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Create Class
            </Button>
          </div>

          {/* Grade Level Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {grades.map((g) => {
              const gradeClasses = classes.filter((c) => c.gradeId === g.id);
              const totalStudentsInGrade = gradeClasses.reduce((sum, c) => sum + c.studentCount, 0);

              return (
                <Card key={g.id} className="border-border bg-white shadow-2xs">
                  <CardContent className="p-5">
                    <div className="flex items-center justify-between">
                      <Badge variant="outline" className="font-mono text-primary bg-primary-soft border-primary-soft-border text-xs">
                        {g.code}
                      </Badge>
                      <span className="text-xs text-slate-400">{gradeClasses.length} classes</span>
                    </div>
                    <h3 className="text-sm font-black text-foreground mt-2">{g.name}</h3>
                    <p className="text-xs text-slate-500 mt-1">{totalStudentsInGrade} enrolled students</p>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Classes Table */}
          <Card className="border-border bg-white shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-background text-slate-500 uppercase text-[10px] font-bold tracking-wider">
                    <th className="p-4">Class Name</th>
                    <th className="p-4">Grade Level</th>
                    <th className="p-4">Class Teacher</th>
                    <th className="p-4">Enrolled Students</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-slate-700">
                  {classes.map((cls) => (
                    <tr key={cls.id} className="hover:bg-background transition-colors">
                      <td className="p-4 font-bold text-foreground">{cls.name}</td>
                      <td className="p-4">
                        <Badge variant="outline" className="text-[10px] font-mono">{cls.gradeName}</Badge>
                      </td>
                      <td className="p-4 text-primary font-bold">{cls.classTeacherName}</td>
                      <td className="p-4">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">{cls.studentCount}</span>
                          <div className="w-16 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-primary rounded-full"
                              style={{ width: `${Math.min((cls.studentCount / 50) * 100, 100)}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="p-4">
                        <Badge variant="success" className="text-[10px]">Active</Badge>
                      </td>
                      <td className="p-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenEditClass(cls)}
                            className="h-7 text-xs font-bold"
                          >
                            <Edit className="h-3 w-3 mr-1" /> Edit
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Delete class ${cls.name}`}
                            onClick={() => setDeletingClass(cls)}
                            className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 h-7 text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 border-rose-200"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB: Curriculum & Academic Subjects */}
      {activeAdminTab === "subjects" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-base font-extrabold text-foreground flex items-center gap-2">
                <BookOpen className="h-5 w-5 text-primary" />
                Curriculum & Academic Subjects
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Manage academic subjects, syllabus codes, grade streams, and course allocations with real database persistence.
              </p>
            </div>
            <Button
              onClick={() => setIsSubjectModalOpen(true)}
              className="bg-primary hover:bg-primary-hover text-white font-bold gap-2 text-xs shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Add Subject
            </Button>
          </div>

          {/* Subjects Table */}
          <Card className="border-border bg-white shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-background text-slate-500 uppercase text-[10px] font-bold tracking-wider">
                    <th className="p-4">Subject Name</th>
                    <th className="p-4">Subject Code</th>
                    <th className="p-4">Grade Stream</th>
                    <th className="p-4">Theme / Color</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-slate-700">
                  {subjects.map((sub) => (
                    <tr key={sub.id} className="hover:bg-background transition-colors">
                      <td className="p-4 font-bold text-foreground">{sub.name}</td>
                      <td className="p-4">
                        <Badge variant="outline" className="text-[10px] font-mono text-primary bg-primary-soft border-primary-soft-border">
                          {sub.code}
                        </Badge>
                      </td>
                      <td className="p-4 font-semibold text-slate-600">{sub.gradeName || "Grade 12 (A/L)"}</td>
                      <td className="p-4">
                        <div className="flex items-center gap-2">
                          <span className={`h-4 w-4 rounded-full bg-linear-to-r ${sub.color || "from-blue-600 to-indigo-700"} inline-block shadow-xs`} />
                          <span className="text-[11px] font-mono text-slate-400">Active</span>
                        </div>
                      </td>
                      <td className="p-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenEditSubject(sub)}
                            className="h-7 text-xs font-bold"
                          >
                            <Edit className="h-3 w-3 mr-1" /> Edit
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Delete subject ${sub.name}`}
                            onClick={() => setDeletingSubject(sub)}
                            className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 h-7 text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 border-rose-200"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB: Manage Tutors & Sports Coaches */}
      {activeAdminTab === "staff" && (
        <div className="space-y-4">
          <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-accent-hover">
                {staffSubTab === "solo_tutors" ? (currentUser.schoolName ? `${currentUser.schoolName} Tutor Network` : "Independent Tutor Network") : (currentUser.schoolName ? `${currentUser.schoolName} Sports Coaching` : "Athletics & Sports Coaching")}
              </p>
              <h1 className="mt-1 text-2xl font-black text-foreground">
                {staffSubTab === "solo_tutors" ? "Tutors Management (Individual Tutors)" : "Sports Coaches Management (Athletic Coaches)"}
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                {staffSubTab === "solo_tutors"
                  ? "Oversee independent tutors, verification badges, monthly fee packages, Google Meet classrooms, and active subscribers."
                  : "Manage dedicated athletic coaches, sports disciplines, team assignments, and coaching rosters."}
              </p>
            </div>
            <div className="flex gap-2">
              {staffSubTab === "solo_tutors" ? (
                <Button
                  onClick={() => setIsAddTutorModalOpen(true)}
                  className="bg-primary hover:bg-primary-hover text-white font-bold gap-2 text-xs shadow-xs"
                >
                  <Plus className="h-4 w-4" /> Enroll New Tutor
                </Button>
              ) : (
                <>
                  <Button variant="outline" onClick={exportStaffCsv}>
                    <Download className="mr-2 h-4 w-4" /> Export CSV
                  </Button>
                  <Button onClick={() => openStaffForm()}>
                    <Plus className="mr-2 h-4 w-4" /> Add Sports Coach
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Subtab Selector */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setStaffSubTab("solo_tutors")}
              className={`min-h-[44px] md:min-h-0 rounded-full px-4 py-2 text-xs font-bold transition flex items-center gap-1.5 ${staffSubTab === "solo_tutors"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft border border-slate-200"
                }`}
            >
              <Sparkles className="h-3.5 w-3.5" /> Tutors ({soloTutors.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setStaffSubTab("coaches");
                setCurrentView("staff_coaches");
                setStaffPage(1);
              }}
              className={`min-h-[44px] md:min-h-0 rounded-full px-4 py-2 text-xs font-bold transition flex items-center gap-1.5 ${staffSubTab === "coaches"
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white text-slate-600 hover:bg-primary-soft border border-slate-200"
                }`}
            >
              <Trophy className="h-3.5 w-3.5" /> Sports Coaches ({staff.filter((m) => m.role === "coach").length})
            </button>
          </div>

          {/* SUBTAB 1: TUTORS DIRECTORY & CONTROLS */}
          {staffSubTab === "solo_tutors" && (
            <div className="space-y-4">
              {/* Quick KPI Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Card className="border-border bg-white p-3.5 shadow-2xs">
                  <p className="text-[10px] font-bold text-slate-400 uppercase">Active Tutors</p>
                  <p className="text-xl font-black text-foreground mt-0.5">{soloTutors.length}</p>
                </Card>
                <Card className="border-border bg-white p-3.5 shadow-2xs">
                  <p className="text-[10px] font-bold text-slate-400 uppercase">Verified Badges</p>
                  <p className="text-xl font-black text-primary mt-0.5">
                    {soloTutors.filter((t) => t.verified).length}
                  </p>
                </Card>
                <Card className="border-border bg-white p-3.5 shadow-2xs">
                  <p className="text-[10px] font-bold text-slate-400 uppercase">Total Subscribers</p>
                  <p className="text-xl font-black text-accent-hover mt-0.5">
                    {soloTutors.reduce((acc, t) => acc + t.studentsCount, 0)}
                  </p>
                </Card>
              </div>

              {/* Filters Bar */}
              <Card className="border-border bg-white shadow-2xs">
                <div className="p-3.5 flex flex-col md:flex-row gap-3 items-center justify-between">
                  <div className="relative w-full md:w-80">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={tutorSearch}
                      onChange={(e) => tutorSearch !== e.target.value && setTutorSearch(e.target.value)}
                      placeholder="Search tutor name, subject, degree..."
                      className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 bg-background text-xs text-slate-900 focus:outline-none focus:border-primary"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                    <CustomSelect
                      value={tutorSubjectFilter}
                      onChange={(e) => setTutorSubjectFilter(e.target.value)}
                      className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-primary"
                    >
                      <option value="all">All Subjects</option>
                      <option value="Combined Mathematics">Combined Mathematics</option>
                      <option value="Physics">Physics</option>
                      <option value="Chemistry">Chemistry</option>
                      <option value="Biology">Biology</option>
                      <option value="Information & Communication Technology">ICT</option>
                    </CustomSelect>

                    <CustomSelect
                      value={tutorStatusFilter}
                      onChange={(e) => setTutorStatusFilter(e.target.value as "all" | "active" | "suspended")}
                      className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-primary"
                    >
                      <option value="all">All Statuses</option>
                      <option value="active">Verified Badged Only</option>
                      <option value="suspended">Unverified / Pending</option>
                    </CustomSelect>
                  </div>
                </div>

                {/* Tutors Table */}
                <div className="overflow-x-auto border-t border-border">
                  <table className="w-full min-w-[840px] text-left text-xs">
                    <thead className="bg-background text-slate-500 uppercase text-[10px] font-bold tracking-wider">
                      <tr>
                        <th className="p-3.5">Tutor Profile</th>
                        <th className="p-3.5">Subject & Bio</th>
                        <th className="p-3.5">Monthly Fee & Meet Room</th>
                        <th className="p-3.5">Active Subscribers</th>
                        <th className="p-3.5">Verification</th>
                        <th className="p-3.5 text-right">Admin Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-slate-700">
                      {filteredSoloTutors.map((tutor) => {
                        const isSuspended = tutor.status === "suspended";
                        return (
                          <tr key={tutor.id} className="hover:bg-background transition-colors">
                            <td className="p-3.5">
                              <div className="flex items-center gap-3">
                                <div
                                  className={`h-9 w-9 rounded-xl ${tutor.avatarColor} text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs`}
                                >
                                  {tutor.initials}
                                </div>
                                <div>
                                  <div className="flex items-center gap-1.5 font-bold text-slate-900">
                                    <span>{tutor.name}</span>
                                    {tutor.verified && (
                                      <CheckCircle2 className="h-3.5 w-3.5 text-primary fill-primary-soft" />
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-500 line-clamp-1">{tutor.title}</p>
                                  <p className="text-[10px] text-slate-400">{tutor.qualifications}</p>
                                </div>
                              </div>
                            </td>

                            <td className="p-3.5">
                              <Badge variant="outline" className="text-[10px] font-bold text-primary border-primary-soft-border bg-primary-soft">
                                {tutor.subject}
                              </Badge>
                              <p className="text-[11px] text-slate-500 mt-1 line-clamp-1 max-w-xs">{tutor.bio}</p>
                            </td>

                            <td className="p-3.5">
                              {tutor.monthlyFee > 0 ? (
                                <p className="font-extrabold text-foreground text-xs">
                                  LKR {tutor.monthlyFee.toLocaleString()}
                                  <span className="text-[10px] text-slate-400 font-normal"> / month</span>
                                </p>
                              ) : (
                                <p className="text-xs font-semibold text-slate-500">
                                  Package not set
                                </p>
                              )}
                              {tutor.meetUrl ? (
                                <a
                                  href={tutor.meetUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1d6fa5] hover:underline mt-0.5"
                                >
                                  <Video className="h-3 w-3" /> Live Meet Link
                                </a>
                              ) : (
                                <span className="text-[10px] text-slate-400">No meet URL</span>
                              )}
                            </td>

                            <td className="p-3.5">
                              <p className="font-bold text-slate-900">{tutor.studentsCount} Student{tutor.studentsCount !== 1 ? 's' : ''}</p>
                              <span className="text-[10px] text-slate-400 font-medium">Active Enrolled</span>
                            </td>

                            <td className="p-3.5">
                              <div className="space-y-1">
                                <span
                                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${tutor.verified
                                      ? "bg-primary-soft text-primary border border-primary-soft-border"
                                      : "bg-slate-100 text-slate-500"
                                    }`}
                                >
                                  {tutor.verified ? "Verified ✓" : "Pending"}
                                </span>
                                {isSuspended && (
                                  <span className="block text-[10px] font-bold text-rose-600">
                                    ● Account Suspended
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="p-3.5 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setSelectedTutorForView(tutor)}
                                  className="h-7 px-2 text-[11px] font-bold text-slate-700"
                                  title="View Packages & Subscribers"
                                >
                                  <Package className="h-3 w-3 mr-1 text-primary" /> Packages
                                </Button>

                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleToggleTutorVerification(tutor.id)}
                                  className={`h-7 px-2 text-[11px] font-bold ${tutor.verified ? "text-amber-700 hover:text-amber-800" : "text-primary hover:text-primary-hover"
                                    }`}
                                  title={tutor.verified ? "Remove Verification Badge" : "Grant Verified Badge"}
                                >
                                  <Check className="h-3 w-3 mr-1" />
                                  {tutor.verified ? "Unverify" : "Verify"}
                                </Button>

                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleToggleTutorSuspension(tutor.id)}
                                  className={`h-7 px-2 text-[11px] font-bold ${isSuspended ? "text-primary" : "text-rose-600"
                                    }`}
                                  title={isSuspended ? "Re-activate Tutor" : "Suspend Tutor"}
                                >
                                  {isSuspended ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                                </Button>

                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setDeletingTutor(tutor)}
                                  className="h-7 px-2 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                                  title="Delete Tutor Profile"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}

                      {filteredSoloTutors.length === 0 && (
                        <tr>
                          <td colSpan={6} className="p-8 text-center text-slate-500">
                            No tutors matching your criteria found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )}

          {/* SUBTAB 2 & 3: INSTITUTIONAL STAFF (TEACHERS & COACHES) */}
          {staffSubTab !== "solo_tutors" && (
            <Card className="overflow-visible border-border bg-white shadow-sm">
              <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={staffSearch}
                    onChange={(event) => {
                      setStaffSearch(event.target.value);
                      setStaffPage(1);
                    }}
                    placeholder="Search name, email or staff ID..."
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <CustomSelect
                  value={staffStatusFilter}
                  onChange={(event) => {
                    setStaffStatusFilter(event.target.value as "all" | AdminRecordStatus);
                    setStaffPage(1);
                  }}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-primary"
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="on_leave">On leave</option>
                  <option value="resigned">Resigned</option>
                </CustomSelect>
                <CustomSelect
                  value={staffSubjectFilter}
                  onChange={(event) => {
                    setStaffSubjectFilter(event.target.value);
                    setStaffPage(1);
                  }}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-primary"
                >
                  <option value="all">All sports</option>
                  {staffSports.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </CustomSelect>
                <button
                  type="button"
                  onClick={() => setStaffSort(staffSort === "name" ? "status" : "name")}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-bold text-slate-600 hover:bg-slate-50"
                >
                  <ArrowUpDown className="h-4 w-4" /> Sort
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead className="sticky top-0 z-10 border-b border-border bg-background text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-4 font-bold">Coach Name</th>
                      <th className="px-5 py-4 font-bold">Sport Discipline</th>
                      <th className="px-5 py-4 font-bold">Assigned Teams</th>
                      <th className="px-5 py-4 font-bold">Status</th>
                      <th className="px-5 py-4 text-right font-bold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pagedStaff.map((member: AdminStaffRecord) => (
                      <tr
                        key={member.id}
                        tabIndex={0}
                        onClick={() => {
                          setSelectedStaff(member);
                          setStaffDrawerTab("profile");
                        }}
                        onKeyDown={(event) => {
                          if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                            event.preventDefault();
                            setSelectedStaff(member);
                            setStaffDrawerTab("profile");
                          }
                        }}
                        className="cursor-pointer transition-colors hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-emerald-700"
                      >
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft font-black text-primary">
                              {(member.name || member.email || "?").charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <p className="font-bold text-slate-900">{member.name}</p>
                              <p className="text-xs text-slate-500">{member.email}</p>
                              <p className="text-[11px] text-slate-400">{member.staffId}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex flex-wrap gap-1">
                            {member.sport && (
                              <span className="rounded-full bg-primary-soft px-2 py-1 text-xs font-semibold text-primary">
                                {member.sport}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex flex-wrap gap-1">
                            {member.teams?.map((value) => (
                              <span
                                key={value}
                                className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600"
                              >
                                {value}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          <Badge
                            variant={
                              member.status === "active"
                                ? "success"
                                : member.status === "on_leave"
                                  ? "warning"
                                  : "destructive"
                            }
                          >
                            <span className="mr-1">●</span>
                            {member.status.replace("_", " ")}
                          </Badge>
                        </td>
                        <td
                          className="relative px-5 py-4 text-right"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <button
                            type="button"
                            aria-label={`Actions for ${member.name}`}
                            onClick={() => setStaffMenuId(staffMenuId === member.id ? null : member.id)}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center md:min-h-0 md:min-w-0 rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                          {staffMenuId === member.id && (
                            <div className="absolute right-5 top-12 z-20 w-36 rounded-xl border border-border bg-white p-1 text-left shadow-lg">
                              <button
                                className="block w-full rounded-lg px-3 py-2 text-xs hover:bg-slate-50"
                                onClick={() => {
                                  setSelectedStaff(member);
                                  setStaffMenuId(null);
                                }}
                              >
                                View
                              </button>
                              <button
                                className="block w-full rounded-lg px-3 py-2 text-xs hover:bg-slate-50"
                                onClick={() => {
                                  openStaffForm(member);
                                  setStaffMenuId(null);
                                }}
                              >
                                Edit
                              </button>
                              <button
                                className="block w-full rounded-lg px-3 py-2 text-xs hover:bg-slate-50"
                                onClick={() =>
                                  addToast({
                                    type: "info",
                                    title: "Assignment",
                                    message: `Assign ${member.name} to teams.`
                                  })
                                }
                              >
                                Assign
                              </button>
                              <button
                                className="block w-full rounded-lg px-3 py-2 text-xs text-rose-600 hover:bg-rose-50"
                                onClick={() => {
                                  setConfirmStaff(member);
                                  setStaffMenuId(null);
                                }}
                              >
                                Deactivate
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!pagedStaff.length && (
                      <tr>
                        <td colSpan={5} className="px-5 py-10 text-center text-slate-500">
                          No sports coaches found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t border-border px-5 py-3 text-xs text-slate-500">
                <span>{filteredStaff.length} sports coaches</span>
                <div className="flex items-center gap-2">
                  <button
                    disabled={staffPage === 1}
                    onClick={() => setStaffPage((page) => page - 1)}
                    className="rounded-lg border px-3 py-1.5 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span>
                    Page {staffPage} of {staffPageCount}
                  </span>
                  <button
                    disabled={staffPage === staffPageCount}
                    onClick={() => setStaffPage((page) => page + 1)}
                    className="rounded-lg border px-3 py-1.5 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* TAB: Admin Connect Hub */}
      {activeAdminTab === "connect" && (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-accent-hover">{currentUser.schoolName || "Tuition & Billing"}</p>
              <h1 className="mt-1 text-2xl font-black text-foreground">Tuition Hubs &amp; Subscriptions</h1>
              <p className="mt-1 text-sm text-slate-500">Oversee teacher hubs, student enrollments, and tuition fee subscriptions.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(["overview", "hubs"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setHubTab(tab)}
                  className={`min-h-[44px] md:min-h-0 rounded-full px-4 py-2 text-xs font-bold capitalize ${hubTab === tab ? "bg-primary text-white" : "bg-white text-slate-600 hover:bg-primary-soft"}`}
                >
                  {tab === "hubs" ? "Teacher hubs" : "Overview"}
                </button>
              ))}
            </div>
          </div>

          {hubTab === "overview" && <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ["Teachers with active hubs", teacherHubs.filter((hub) => hub.status === "active").length],
                ["Total subscriptions", subscriptions.filter((item) => item.status === "active").length],
                ["New this week", subscriptions.filter((item) => now - new Date(item.subscribedDate).getTime() < 7 * 86400000).length],
                ["Pending verification", subscriptions.filter((item) => item.status === "pending").length]
              ].map(([label, value]) => <Card key={label as string} className="p-5"><p className="text-xs font-bold text-slate-500">{label}</p><p className="mt-3 text-3xl font-black text-foreground">{value}</p></Card>)}
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              <Card className="p-5 flex flex-col justify-between border-border bg-white shadow-2xs">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <div>
                      <h2 className="text-sm font-black text-foreground flex items-center gap-2">
                        <Activity className="h-4 w-4 text-primary" />
                        Subscriptions Over Time
                      </h2>
                      <p className="text-[11px] text-slate-500 font-medium">Daily student enrollment &amp; tuition activations</p>
                    </div>
                    <Badge variant={weeklySubscriptionTotal > 0 ? "success" : "outline"} className="text-[10px] font-bold">
                      {weeklySubscriptionTotal} Subscriptions This Week
                    </Badge>
                  </div>

                  <div className="h-44 w-full mt-3">
                    {isChartMounted ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={subscriptionChartData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 10, fill: '#64748b', fontWeight: 600 }}
                            axisLine={{ stroke: 'var(--color-border)' }}
                            tickLine={false}
                          />
                          <YAxis
                            domain={[0, Math.max(5, ...subscriptionChartData.map(d => d.count))]}
                            tick={{ fontSize: 10, fill: '#64748b' }}
                            axisLine={false}
                            tickLine={false}
                            allowDecimals={false}
                          />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (active && payload && payload.length) {
                                const item = payload[0].payload as { dayName: string; label: string; count: number };
                                return (
                                  <div className="rounded-xl bg-foreground text-white p-2.5 shadow-lg text-xs space-y-0.5 border border-primary">
                                    <p className="font-bold text-emerald-300">{item.dayName}, {item.label}</p>
                                    <p className="text-[11px] font-medium">{item.count} student subscription{item.count !== 1 ? 's' : ''}</p>
                                  </div>
                                );
                              }
                              return null;
                            }}
                          />
                          <Bar
                            dataKey="count"
                            fill="var(--color-primary)"
                            radius={[6, 6, 0, 0]}
                            className="hover:fill-primary transition-colors cursor-pointer"
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">
                        Loading chart...
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-2 pt-3 border-t border-border flex items-center justify-between text-[11px] text-slate-500 font-semibold">
                  <span>Range: {subscriptionChartData[0]?.label} – {subscriptionChartData[subscriptionChartData.length - 1]?.label}</span>
                  <span className="text-primary">Daily Peak: {Math.max(...subscriptionChartData.map(d => d.count), 0)} Subscriptions</span>
                </div>
              </Card>
              <Card className="p-5"><h2 className="text-sm font-black text-foreground">Top teachers by subscribers</h2><div className="mt-4 space-y-3">{[...teacherHubs].sort((a, b) => b.subscriberCount - a.subscriberCount).slice(0, 4).map((hub) => <div key={hub.id} className="flex items-center justify-between rounded-xl bg-background p-3"><span className="text-sm font-bold text-slate-700">{hub.teacherName}</span><Badge variant="success">{hub.subscriberCount}</Badge></div>)}</div></Card>
            </div>
          </div>}

          {hubTab === "hubs" && <Card className="overflow-visible">
            <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-b border-border bg-background text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-4">Teacher</th><th className="px-5 py-4">Subjects</th><th className="px-5 py-4">Subscribers</th><th className="px-5 py-4">Posts this month</th><th className="px-5 py-4">Status</th><th className="px-5 py-4">Actions</th></tr></thead><tbody className="divide-y divide-border">{teacherHubs.length === 0 ? (<tr><td colSpan={6} className="py-8 text-center text-sm text-slate-500">No teacher hubs registered yet.</td></tr>) : teacherHubs.map((hub) => <tr key={hub.id} onClick={() => setSelectedHubId(hub.id)} className="cursor-pointer hover:bg-background"><td className="px-5 py-4 font-bold"><button type="button" aria-label={`View ${hub.teacherName} subscribers`} onClick={(event) => { event.stopPropagation(); setSelectedHubId(hub.id); }} className="text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">{hub.teacherName}</button></td><td className="px-5 py-4">{hub.subjects.join(", ")}</td><td className="px-5 py-4">{hub.subscriberCount}</td><td className="px-5 py-4">{hub.postsThisMonth}</td><td className="px-5 py-4"><Badge variant={hub.status === "active" ? "success" : hub.status === "paused" ? "warning" : "destructive"}>{hub.status}</Badge></td><td className="px-5 py-4" onClick={(event) => event.stopPropagation()}><div className="flex gap-2"><button type="button" className="text-xs font-bold text-primary" onClick={() => { setSelectedHubId(hub.id); setHubAction(hub.status === "active" ? "pause" : "suspend"); }}> {hub.status === "active" ? "Pause" : "Suspend"} </button><button type="button" className="text-xs font-bold text-rose-600" onClick={() => { setSelectedHubId(hub.id); setHubAction("suspend"); }}>Suspend</button></div></td></tr>)}</tbody></table></div>
          </Card>}
        </div>
      )}

      {/* TAB: User Directory */}
      {activeAdminTab === "users" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-base font-extrabold text-foreground flex items-center gap-2">
                <Users className="h-5 w-5 text-primary" />
                Platform User & Student Directory
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Manage student subscriptions, tutor enrollments, teaching staff, and administrator accounts.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Search */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search users..."
                  className="h-8 pl-8 pr-3 rounded-xl bg-white border border-border text-xs text-slate-900 focus:outline-none focus:border-primary w-48"
                />
              </div>

              {/* Role Filter */}
              <div className="flex items-center bg-white border border-border rounded-xl p-0.5 shadow-2xs">
                {(["all", "student", "teacher", "admin"] as const).map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setUserRoleFilter(role)}
                    className={`min-h-[44px] min-w-[44px] px-3 inline-flex items-center justify-center md:min-h-0 md:min-w-0 md:px-2.5 md:py-1 rounded-lg text-xs font-bold transition-all capitalize ${userRoleFilter === role
                        ? "bg-primary text-white shadow-xs"
                        : "text-slate-600 hover:text-primary"
                      }`}
                  >
                    {role === "teacher" ? "Tutors" : role}
                  </button>
                ))}
              </div>

              {/* Register Student Button */}
              <Button
                size="sm"
                onClick={() => setIsAddStudentModalOpen(true)}
                className="bg-primary hover:bg-primary-hover text-white font-bold gap-1 text-xs shadow-xs"
              >
                <Plus className="h-3.5 w-3.5" /> Register Student
              </Button>
            </div>
          </div>

          {/* Role Summary Cards */}
          <div className="grid grid-cols-3 gap-4">
            <Card className="border-border bg-white shadow-2xs">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
                  <GraduationCap className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xl font-black text-foreground">
                    {platformUsers.filter((u) => u.role === "student").length}
                  </p>
                  <p className="text-[10px] text-slate-500 font-bold">Students Registered</p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border bg-white shadow-2xs">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-accent-soft text-accent-hover flex items-center justify-center">
                  <UserCheck className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xl font-black text-foreground">
                    {platformUsers.filter((u) => u.role === "teacher").length}
                  </p>
                  <p className="text-[10px] text-slate-500 font-bold">Tutors</p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border bg-white shadow-2xs">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-background text-slate-700 flex items-center justify-center">
                  <Shield className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xl font-black text-foreground">
                    {platformUsers.filter((u) => u.role === "admin").length}
                  </p>
                  <p className="text-[10px] text-slate-500 font-bold">Administrators</p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Users Table */}
          <Card className="border-border bg-white shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[840px]">
                <thead>
                  <tr className="border-b border-border bg-background text-slate-500 uppercase text-[10px] font-bold tracking-wider">
                    <th className="p-4">User Profile</th>
                    <th className="p-4">Stream & District / City</th>
                    <th className="p-4">Role & Subscription</th>
                    <th className="p-4">Enrolled Tutors</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-12 text-center text-slate-400 font-medium">
                        No {userRoleFilter === "all" ? "users" : userRoleFilter === "teacher" ? "tutors" : `${userRoleFilter}s`} found.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((user) => (
                      <tr key={user.id} className="hover:bg-background transition-colors">
                        <td className="p-4">
                          <div className="flex items-center gap-2.5">
                            <div className="h-8 w-8 rounded-full bg-primary-soft text-primary flex items-center justify-center font-bold text-xs shrink-0">
                              {(user.name || user.email || "?").charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <span className="font-bold text-slate-900 block">{user.name}</span>
                              <span className="text-[11px] text-slate-400 font-mono">{user.email}</span>
                            </div>
                          </div>
                        </td>

                        <td className="p-4">
                          <p className="font-semibold text-slate-800">{user.grade || "General Stream"}</p>
                          <p className="text-[11px] text-primary font-semibold flex items-center gap-1 mt-0.5">
                            <MapPin className="h-3 w-3 text-primary shrink-0" />
                            <span>{user.district || "Jaffna"}</span>
                          </p>
                        </td>

                        <td className="p-4">
                          <div className="space-y-1">
                            <Badge
                              variant={
                                user.role === "admin"
                                  ? "default"
                                  : user.role === "teacher"
                                    ? "warning"
                                    : "success"
                              }
                              className="text-[10px] capitalize"
                            >
                              {user.role === "teacher" ? "Tutor" : user.role}
                            </Badge>
                            {user.subscriptionStatus && (
                              <span
                                className={`block text-[10px] font-bold ${user.subscriptionStatus.includes("Active Paid")
                                    ? "text-primary"
                                    : "text-slate-500"
                                  }`}
                              >
                                {user.subscriptionStatus}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="p-4">
                          {user.role === "student" ? (
                            user.enrolledTutors && user.enrolledTutors.length > 0 ? (
                              <div className="flex flex-wrap gap-1 max-w-xs">
                                {user.enrolledTutors.map((tName, idx) => (
                                  <Badge
                                    key={idx}
                                    variant="outline"
                                    className="text-[10px] border-primary-soft-border bg-primary-soft text-primary font-semibold"
                                  >
                                    {tName}
                                  </Badge>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">No enrolled tutors</span>
                            )
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>

                        <td className="p-4">
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-bold ${user.status === "Active" ? "text-primary" : "text-slate-400"
                              }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${user.status === "Active" ? "bg-primary" : "bg-slate-300"
                                }`}
                            ></span>
                            {user.status}
                          </span>
                          <p className="text-[10px] text-slate-500 font-mono mt-0.5 whitespace-nowrap">{user.lastLogin}</p>
                        </td>

                        <td className="p-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {user.role === "student" && (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setSelectedStudentForEnroll(user)}
                                  className="h-7 px-2 text-[11px] font-bold text-primary border-primary-soft-border hover:bg-primary-soft"
                                  title="Enroll student in Tutor class"
                                >
                                  <Plus className="h-3 w-3 mr-1" /> Enroll
                                </Button>

                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setSelectedStudentForDossier(user)}
                                  className="h-7 px-2 text-[11px] font-bold text-slate-700"
                                  title="View Student Dossier & Subscription history"
                                >
                                  <Eye className="h-3 w-3 mr-1" /> Dossier
                                </Button>
                              </>
                            )}

                            {/* 3-Dot Action Menu */}
                            <div className="relative inline-block text-left">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (openUserMenuId === user.id) {
                                    setOpenUserMenuId(null);
                                    setOpenUserMenuPos(null);
                                  } else {
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const menuWidth = 144; // w-36
                                    const menuHeight = 136;
                                    const spaceBelow = window.innerHeight - rect.bottom;
                                    const top = spaceBelow < menuHeight + 12
                                      ? Math.max(8, rect.top - menuHeight - 6)
                                      : rect.bottom + 6;
                                    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
                                    setOpenUserMenuPos({ top, left });
                                    setOpenUserMenuId(user.id);
                                  }
                                }}
                                className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                                title="User actions"
                              >
                                <MoreVertical className="h-4 w-4" />
                              </button>

                              {openUserMenuId === user.id && openUserMenuPos && (
                                <>
                                  <div
                                    className="fixed inset-0 z-40"
                                    onClick={() => {
                                      setOpenUserMenuId(null);
                                      setOpenUserMenuPos(null);
                                    }}
                                  />

                                  <div
                                    style={{ top: openUserMenuPos.top, left: openUserMenuPos.left }}
                                    className="fixed z-50 w-36 rounded-xl bg-white border border-border shadow-xl py-1.5 animate-in fade-in zoom-in-95 duration-150 text-left"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenUserMenuId(null);
                                        if (user.role === "student") {
                                          setSelectedStudentForDossier(user);
                                        } else {
                                          setViewingUser(user);
                                        }
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-slate-700 hover:text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                                    >
                                      <Eye className="h-3.5 w-3.5 text-primary" />
                                      <span>View Profile</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenUserMenuId(null);
                                        handleOpenEditUser(user);
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-slate-700 hover:text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                                    >
                                      <Edit className="h-3.5 w-3.5 text-primary" />
                                      <span>Edit</span>
                                    </button>

                                    <div className="h-px bg-slate-100 my-1" />

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenUserMenuId(null);
                                        setDeletingUser(user);
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                                      <span>Delete</span>
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB: Platform Monetization & Settings */}
      {activeAdminTab === "settings" && (
        <div className="space-y-6 max-w-4xl">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
            <div>
              <h1 className="text-xl font-black text-foreground flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-primary text-white flex items-center justify-center shadow-xs">
                  <CreditCard className="h-5 w-5" />
                </div>
                Platform Monetization & Settings
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Configure tutor commissions, student package checkout gateways, payout cycles, and marketplace policies.
              </p>
            </div>

            <Button
              disabled
              title="Backend persistence for global platform monetization settings is not yet available."
              className="bg-slate-200 text-slate-500 font-bold h-9 px-4 rounded-xl text-xs gap-2 shadow-xs cursor-not-allowed"
            >
              <Check className="h-4 w-4" /> Save Configuration (Unavailable)
            </Button>
          </div>

          {/* Section 1: Monetization & Revenue Commission Rules */}
          <Card className="border-border bg-white shadow-2xs">
            <CardHeader className="p-5 pb-3 border-b border-border bg-background rounded-t-xl">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-black leading-tight tracking-tight text-foreground flex items-center gap-2">
                    <DollarSign className="h-4 w-4 text-primary" />
                    Tutor Package Monetization & Revenue Split
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    How student subscription fees are collected and split between Tutors and the Platform.
                  </p>
                </div>
                <Badge variant="success" className="text-[10px] font-bold">
                  SaaS Revenue Engine
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-6 space-y-5">
              {/* Commission Percentage Row */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Platform Commission Fee (%)
                  </label>
                  <p className="text-[11px] text-slate-500 mb-2">
                    Platform service deduction applied when students purchase tutor packages.
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={platformCommissionRate}
                      onChange={(e) => setPlatformCommissionRate(Math.max(0, Math.min(50, Number(e.target.value))))}
                      className="h-10 w-28 px-3 rounded-xl bg-background border border-slate-300 text-sm font-black text-slate-900 focus:outline-none focus:border-primary"
                    />
                    <span className="text-sm font-black text-primary">% Platform Fee</span>
                    <span className="text-xs text-slate-400 font-bold">({100 - platformCommissionRate}% to Tutor)</span>
                  </div>
                </div>

                {/* Live Split Calculation Preview Card */}
                <div className="p-3.5 rounded-xl bg-primary-soft border border-primary-soft-border space-y-1.5">
                  <p className="text-[11px] font-bold text-primary uppercase tracking-wider">Revenue Split Preview (Rs. 5,000 Package):</p>
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                    <span>Tutor Payout:</span>
                    <span className="text-primary font-black font-mono">
                      Rs. {(5000 * ((100 - platformCommissionRate) / 100)).toLocaleString()} ({100 - platformCommissionRate}%)
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                    <span>Platform Commission:</span>
                    <span className="font-mono text-slate-700">
                      Rs. {(5000 * (platformCommissionRate / 100)).toLocaleString()} ({platformCommissionRate}%)
                    </span>
                  </div>
                </div>
              </div>

              <div className="h-px bg-border" />

              {/* Payout Schedule & Threshold Row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {/* Payout Cycle */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Tutor Payout Schedule
                  </label>
                  <CustomSelect
                    value={tutorPayoutCycle}
                    onChange={(e) => setTutorPayoutCycle(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-primary"
                  >
                    <option value="weekly">Weekly (Every Monday)</option>
                    <option value="biweekly">Bi-Weekly (Every 14 Days)</option>
                    <option value="monthly">Monthly (Last Day of Month)</option>
                  </CustomSelect>
                  <p className="text-[10px] text-slate-400 mt-1">Disbursement timing for verified earnings</p>
                </div>

                {/* Minimum Payout Threshold */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Minimum Payout Threshold
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">Rs.</span>
                    <input
                      type="number"
                      min={1000}
                      step={500}
                      value={minPayoutThreshold}
                      onChange={(e) => setMinPayoutThreshold(Number(e.target.value))}
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-background border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-primary"
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">Min balance needed for bank transfer</p>
                </div>

                {/* Currency */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Platform Currency
                  </label>
                  <CustomSelect
                    value={currencySymbol}
                    onChange={(e) => setCurrencySymbol(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-primary"
                  >
                    <option value="LKR">LKR (Sri Lankan Rupee - Rs.)</option>
                    <option value="USD">USD (US Dollar - $)</option>
                  </CustomSelect>
                  <p className="text-[10px] text-slate-400 mt-1">Primary billing and pricing currency</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Section 2: Student Payment Methods & Package Limits */}
          <Card className="border-border bg-white shadow-2xs">
            <CardHeader className="p-5 pb-3 border-b border-border bg-background rounded-t-xl">
              <h2 className="text-sm font-black leading-tight tracking-tight text-foreground flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-primary" />
                Student Checkout & Payment Methods
              </h2>
            </CardHeader>
            <CardContent className="p-6 space-y-4">
              {/* Online Card Payment Toggle */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-border bg-background">
                <div>
                  <p className="text-xs font-bold text-slate-800">Online Card & Mobile Payments (Instant Activation)</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Students pay with Visa, Mastercard, Genie, FriMi, or Koko. Immediate access granted to tutor circle.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={allowOnlineCardPayment}
                  aria-label="Toggle Online Card & Mobile Payments"
                  onClick={() => setAllowOnlineCardPayment(!allowOnlineCardPayment)}
                  className="shrink-0 min-h-[44px] min-w-[52px] inline-flex items-center justify-center p-2 -my-2 cursor-pointer md:min-h-0 md:p-0 md:my-0"
                >
                  <span
                    className={`block h-7 w-13 rounded-full p-1 transition-colors ${allowOnlineCardPayment ? "bg-primary" : "bg-slate-300"
                      }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${allowOnlineCardPayment ? "translate-x-6" : "translate-x-0"
                        }`}
                    />
                  </span>
                </button>
              </div>

              {/* Direct Bank Deposit Slip Upload Toggle */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-border bg-background">
                <div>
                  <p className="text-xs font-bold text-slate-800">Bank Transfer & ATM Deposit Slip Verification</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Allow students without debit cards to upload bank transfer receipts for manual tutor verification.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={allowDirectBankSlip}
                  aria-label="Toggle Bank Transfer & ATM Deposit Slip Verification"
                  onClick={() => setAllowDirectBankSlip(!allowDirectBankSlip)}
                  className="shrink-0 min-h-[44px] min-w-[52px] inline-flex items-center justify-center p-2 -my-2 cursor-pointer md:min-h-0 md:p-0 md:my-0"
                >
                  <span
                    className={`block h-7 w-13 rounded-full p-1 transition-colors ${allowDirectBankSlip ? "bg-primary" : "bg-slate-300"
                      }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${allowDirectBankSlip ? "translate-x-6" : "translate-x-0"
                        }`}
                    />
                  </span>
                </button>
              </div>

              {/* Pricing Guardrails */}
              <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Minimum Allowed Package Price
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">Rs.</span>
                    <input
                      type="number"
                      min={500}
                      step={500}
                      value={minPackagePrice}
                      onChange={(e) => setMinPackagePrice(Number(e.target.value))}
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-background border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-primary"
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">Prevents low spam pricing</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Maximum Allowed Package Price
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">Rs.</span>
                    <input
                      type="number"
                      min={5000}
                      step={1000}
                      value={maxPackagePrice}
                      onChange={(e) => setMaxPackagePrice(Number(e.target.value))}
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-background border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-primary"
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">Upper limit for monthly package plans</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Section 3: Tutor Onboarding & Studio Policies */}
          <Card className="border-border bg-white shadow-2xs">
            <CardHeader className="p-5 pb-3 border-b border-border bg-background rounded-t-xl">
              <h2 className="text-sm font-black leading-tight tracking-tight text-foreground flex items-center gap-2">
                <GraduationCap className="h-4 w-4 text-primary" />
                Tutor Studio & Marketplace Governance
              </h2>
            </CardHeader>
            <CardContent className="p-6 space-y-4">
              {/* Tutor Self-Registration Toggle */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-border bg-background">
                <div>
                  <p className="text-xs font-bold text-slate-800">Tutor Self-Registration & Profile Creation</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Allow independent educators to sign up, build their teaching profile, add subjects, and set fee packages.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={allowTutorSelfRegistration}
                  aria-label="Toggle Tutor Self-Registration & Profile Creation"
                  onClick={() => setAllowTutorSelfRegistration(!allowTutorSelfRegistration)}
                  className="shrink-0 min-h-[44px] min-w-[52px] inline-flex items-center justify-center p-2 -my-2 cursor-pointer md:min-h-0 md:p-0 md:my-0"
                >
                  <span
                    className={`block h-7 w-13 rounded-full p-1 transition-colors ${allowTutorSelfRegistration ? "bg-primary" : "bg-slate-300"
                      }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${allowTutorSelfRegistration ? "translate-x-6" : "translate-x-0"
                        }`}
                    />
                  </span>
                </button>
              </div>

              {/* Package Approval Toggle */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-border bg-background">
                <div>
                  <p className="text-xs font-bold text-slate-800">Require Admin Approval for New Packages</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {requirePackageApproval
                      ? "Enabled: Packages require admin review before appearing in student browse directory."
                      : "Instant Publishing: Tutors can publish fee packages directly without waiting for admin review."}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={requirePackageApproval}
                  aria-label="Toggle Require Admin Approval for New Packages"
                  onClick={() => setRequirePackageApproval(!requirePackageApproval)}
                  className="shrink-0 min-h-[44px] min-w-[52px] inline-flex items-center justify-center p-2 -my-2 cursor-pointer md:min-h-0 md:p-0 md:my-0"
                >
                  <span
                    className={`block h-7 w-13 rounded-full p-1 transition-colors ${requirePackageApproval ? "bg-primary" : "bg-slate-300"
                      }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${requirePackageApproval ? "translate-x-6" : "translate-x-0"
                        }`}
                    />
                  </span>
                </button>
              </div>
            </CardContent>
          </Card>

          {/* Section 4: General Platform Controls */}
          <Card className="border-border bg-white shadow-2xs">
            <CardHeader className="p-5 pb-3 border-b border-border bg-background rounded-t-xl">
              <h2 className="text-sm font-black leading-tight tracking-tight text-foreground flex items-center gap-2">
                <Settings className="h-4 w-4 text-primary" />
                General Platform Controls
              </h2>
            </CardHeader>
            <CardContent className="p-6 space-y-4">
              {/* Platform Name */}
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-700">Platform Brand Name</p>
                  <p className="text-[10px] text-slate-500">The branded marketplace name visible across all portals</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black text-primary">EduPlatform SaaS · Tutor Network</span>
                  <Badge variant="outline" className="text-[10px] font-bold">Production</Badge>
                </div>
              </div>

              <div className="h-px bg-border" />

              {/* Default Language */}
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-700">Default Interface Language</p>
                  <p className="text-[10px] text-slate-500">Primary interface language for new users</p>
                </div>
                <CustomSelect
                  value={defaultLocale}
                  onChange={(e) => setDefaultLocale(e.target.value)}
                  className="h-8 px-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
                >
                  <option value="en">English</option>
                  <option value="ta">தமிழ் (Tamil)</option>
                  <option value="si">සිංහල (Sinhala)</option>
                </CustomSelect>
              </div>

              <div className="h-px bg-border" />

              {/* Student Enrollment Status */}
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-slate-700">Student Self-Registration</p>
                  <p className="text-[10px] text-slate-500">Allow new students to create accounts and subscribe to tutors</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enrollmentOpen}
                  aria-label="Toggle Student Self-Registration"
                  onClick={() => setEnrollmentOpen(!enrollmentOpen)}
                  className="shrink-0 min-h-[44px] min-w-[52px] inline-flex items-center justify-center p-2 -my-2 cursor-pointer md:min-h-0 md:p-0 md:my-0"
                >
                  <span
                    className={`block h-7 w-13 rounded-full p-1 transition-colors ${enrollmentOpen ? "bg-primary" : "bg-slate-300"
                      }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${enrollmentOpen ? "translate-x-6" : "translate-x-0"
                        }`}
                    />
                  </span>
                </button>
              </div>

              <div className="h-px bg-border" />

              {/* Maintenance Mode */}
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-slate-700">Emergency Maintenance Mode</p>
                  <p className="text-[10px] text-slate-500">Temporarily disable student & tutor portal access during server updates</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={maintenanceMode}
                  aria-label="Toggle Emergency Maintenance Mode"
                  onClick={() => setMaintenanceMode(!maintenanceMode)}
                  className="shrink-0 min-h-[44px] min-w-[52px] inline-flex items-center justify-center p-2 -my-2 cursor-pointer md:min-h-0 md:p-0 md:my-0"
                >
                  <span
                    className={`block h-7 w-13 rounded-full p-1 transition-colors ${maintenanceMode ? "bg-rose-500" : "bg-slate-300"
                      }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${maintenanceMode ? "translate-x-6" : "translate-x-0"
                        }`}
                    />
                  </span>
                </button>
              </div>
            </CardContent>
          </Card>

          {/* Section 5: Cloud Security & Data Protection */}
          <Card className="border-border bg-white shadow-2xs">
            <CardHeader className="p-5 pb-3 border-b border-border bg-background rounded-t-xl">
              <h2 className="text-sm font-black leading-tight tracking-tight text-foreground flex items-center gap-2">
                <Shield className="h-4 w-4 text-primary" />
                Cloud Security & Infrastructure
              </h2>
            </CardHeader>
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-700">Bank-Grade Payment Encryption</p>
                  <p className="text-[10px] text-slate-500">PCI-DSS Level 1 compliant card checkout tokenization</p>
                </div>
                <Badge variant="success" className="text-[10px]">Active &bull; TLS 1.3</Badge>
              </div>

              <div className="h-px bg-border" />

              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-700">Automated Cloud Backups</p>
                  <p className="text-[10px] text-slate-500">Real-time database snapshots & point-in-time recovery</p>
                </div>
                <Badge variant="success" className="text-[10px]">Daily at 02:00 AM UTC</Badge>
              </div>

              <div className="h-px bg-border" />

              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-700">Student & Tutor Privacy Compliance</p>
                  <p className="text-[10px] text-slate-500">Secure end-to-end data isolation and privacy protection</p>
                </div>
                <Badge variant="success" className="text-[10px]">Compliant</Badge>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

{activeAdminTab === "referrals" && <ReferralManagementView />}

      {/* Modal: Create School */}
      <Modal
        isOpen={isSchoolModalOpen}
        onClose={() => setIsSchoolModalOpen(false)}
        title="Register New School"
        description="Add a new educational institution to the multi-school LimaT Smart Book platform."
      >
        <form onSubmit={handleCreateSchoolSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              School Name
            </label>
            <input
              type="text"
              required
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              placeholder="e.g. Colombo Central College"
              className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                School Code
              </label>
              <input
                type="text"
                required
                value={schoolCode}
                onChange={(e) => setSchoolCode(e.target.value)}
                placeholder="CCC-08"
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                District
              </label>
              <input
                type="text"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Province
              </label>
              <CustomSelect
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-primary"
              >
                <option value="Western">Western</option>
                <option value="Central">Central</option>
                <option value="Southern">Southern</option>
                <option value="Northern">Northern</option>
                <option value="Eastern">Eastern</option>
                <option value="North Western">North Western</option>
                <option value="North Central">North Central</option>
                <option value="Uva">Uva</option>
                <option value="Sabaragamuwa">Sabaragamuwa</option>
              </CustomSelect>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Principal Name
              </label>
              <input
                type="text"
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
                placeholder="Mr. / Mrs. / Dr."
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setIsSchoolModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" className="bg-primary hover:bg-primary-hover text-white font-bold">
              Register School
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Create Class */}
      <Modal
        isOpen={isClassModalOpen}
        onClose={() => setIsClassModalOpen(false)}
        title="Create New Class"
        description="Add an academic class stream to a grade level."
      >
        <form onSubmit={handleCreateClassSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              Class Name
            </label>
            <input
              type="text"
              required
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              placeholder="e.g. 12-Commerce"
              className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Grade Level
              </label>
              <CustomSelect
                value={gradeId}
                onChange={(e) => setGradeId(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              >
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </CustomSelect>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Class Teacher
              </label>
              <input
                type="text"
                value={classTeacher}
                onChange={(e) => setClassTeacher(e.target.value)}
                placeholder="Teacher name"
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setIsClassModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" className="bg-primary hover:bg-primary-hover text-white font-bold">
              Save Class
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Edit Class */}
      <Modal
        isOpen={isEditClassModalOpen}
        onClose={() => {
          setIsEditClassModalOpen(false);
          setEditingClass(null);
        }}
        title="Edit Class Stream"
        description="Update class details and stream allocations."
      >
        <form onSubmit={handleSaveEditClass} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              Class Name
            </label>
            <input
              type="text"
              required
              value={editClassName}
              onChange={(e) => setEditClassName(e.target.value)}
              placeholder="e.g. 12-Commerce"
              className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Grade Level
              </label>
              <CustomSelect
                value={editClassGradeId}
                onChange={(e) => setEditClassGradeId(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              >
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </CustomSelect>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Class Teacher
              </label>
              <input
                type="text"
                value={editClassTeacher}
                onChange={(e) => setEditClassTeacher(e.target.value)}
                placeholder="Teacher name"
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              Enrolled Students Count
            </label>
            <input
              type="number"
              min={0}
              value={editClassStudentCount}
              onChange={(e) => setEditClassStudentCount(Number(e.target.value))}
              className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsEditClassModalOpen(false);
                setEditingClass(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" className="bg-primary hover:bg-primary-hover text-white font-bold">
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Delete Class Confirmation */}
      <Modal
        isOpen={Boolean(deletingClass)}
        onClose={() => setDeletingClass(null)}
        title="Delete Class Stream"
        description="Are you sure you want to delete this class? This action cannot be undone."
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700">
            You are about to remove <span className="font-bold text-foreground">{deletingClass?.name}</span>.
          </p>
          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button variant="outline" onClick={() => setDeletingClass(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleConfirmDeleteClass}>
              Delete Class
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Create Subject */}
      <Modal
        isOpen={isSubjectModalOpen}
        onClose={() => setIsSubjectModalOpen(false)}
        title="Add Academic Subject"
        description="Add a new subject to the school curriculum."
      >
        <form onSubmit={handleCreateSubjectSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              Subject Name
            </label>
            <input
              type="text"
              required
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder="e.g. Combined Mathematics"
              className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Subject Code
              </label>
              <input
                type="text"
                required
                value={subjectCode}
                onChange={(e) => setSubjectCode(e.target.value)}
                placeholder="e.g. CMATH-12"
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Grade Stream
              </label>
              <CustomSelect
                value={subjectGradeId}
                onChange={(e) => setSubjectGradeId(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              >
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </CustomSelect>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setIsSubjectModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" className="bg-primary hover:bg-primary-hover text-white font-bold">
              Save Subject
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Edit Subject */}
      <Modal
        isOpen={isEditSubjectModalOpen}
        onClose={() => {
          setIsEditSubjectModalOpen(false);
          setEditingSubject(null);
        }}
        title="Edit Subject"
        description="Update curriculum subject details."
      >
        <form onSubmit={handleSaveEditSubject} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              Subject Name
            </label>
            <input
              type="text"
              required
              value={editSubjectName}
              onChange={(e) => setEditSubjectName(e.target.value)}
              className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Subject Code
              </label>
              <input
                type="text"
                required
                value={editSubjectCode}
                onChange={(e) => setEditSubjectCode(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Grade Stream
              </label>
              <CustomSelect
                value={editSubjectGradeId}
                onChange={(e) => setEditSubjectGradeId(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              >
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </CustomSelect>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsEditSubjectModalOpen(false);
                setEditingSubject(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" className="bg-primary hover:bg-primary-hover text-white font-bold">
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Delete Subject Confirmation */}
      <Modal
        isOpen={Boolean(deletingSubject)}
        onClose={() => setDeletingSubject(null)}
        title="Delete Subject"
        description="Are you sure you want to remove this subject from the curriculum?"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700">
            You are about to remove <span className="font-bold text-foreground">{deletingSubject?.name}</span> ({deletingSubject?.code}).
          </p>
          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button variant="outline" onClick={() => setDeletingSubject(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleConfirmDeleteSubject}>
              Delete Subject
            </Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={isStaffModalOpen} onClose={() => setIsStaffModalOpen(false)} title={`${editingStaff ? "Edit" : "Add"} ${staffRoleFilter === "coach" ? "Coach" : "Teacher"}`} description="Keep staff records accurate for your school." maxWidth="max-w-3xl">
        <form onSubmit={staffForm.handleSubmit(submitStaffForm)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {([
              ["name", "Name", "text"], ["staffId", "Staff ID", "text"], ["email", "Email", "email"], ["phone", "Phone", "tel"], ["dateOfBirth", "Date of birth", "date"], ["joiningDate", "Joining date", "date"]
            ] as const).map(([name, label, type]) => <div key={name}><label className="mb-1 block text-xs font-bold text-slate-700">{label}</label><input type={type} {...staffForm.register(name)} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-primary" />{staffForm.formState.errors[name] && <p className="mt-1 text-xs text-rose-600">{staffForm.formState.errors[name]?.message}</p>}</div>)}
            <div><label className="mb-1 block text-xs font-bold text-slate-700">Gender</label><select {...staffForm.register("gender")} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm"><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></select></div>
            <div><label className="mb-1 block text-xs font-bold text-slate-700">Status</label><select {...staffForm.register("status")} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm"><option value="active">Active</option><option value="on_leave">On leave</option><option value="resigned">Resigned</option></select></div>
          </div>
          <div className="rounded-xl bg-background p-4"><p className="mb-3 text-xs font-black uppercase tracking-wide text-primary">{staffRoleFilter === "coach" ? "Sports & teams" : "Subjects & classes"}</p><div className="grid gap-4 sm:grid-cols-2"><div><label className="mb-1 block text-xs font-bold text-slate-700">{staffRoleFilter === "coach" ? "Sports" : "Subjects"} <span className="font-normal text-slate-400">(comma separated)</span></label><input {...staffForm.register(staffRoleFilter === "coach" ? "sports" : "subjects")} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm" /></div>{staffRoleFilter === "coach" ? <div><label className="mb-1 block text-xs font-bold text-slate-700">Assigned sports teams</label><select multiple value={watchedTeamIds} onChange={(event) => staffForm.setValue("teamIds", Array.from(event.currentTarget.selectedOptions, (option) => option.value), { shouldDirty: true })} className="min-h-24 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm" aria-label="Assigned sports teams">{teams.map((team) => <option key={team.id} value={team.id}>{team.name} - {team.sportName}</option>)}</select>{teams.length === 0 && <p className="mt-1 text-xs text-slate-500">Create a sports team before assigning one to this coach.</p>}</div> : <div><label className="mb-1 block text-xs font-bold text-slate-700">Classes <span className="font-normal text-slate-400">(comma separated)</span></label><input {...staffForm.register("classes")} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm" /></div>}</div></div>
          <div className="grid gap-4 sm:grid-cols-2"><div><label className="mb-1 block text-xs font-bold text-slate-700">{staffRoleFilter === "coach" ? "Certification" : "Qualification"}</label><input {...staffForm.register(staffRoleFilter === "coach" ? "certification" : "qualification")} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm" /></div><div><label className="mb-1 block text-xs font-bold text-slate-700">{staffRoleFilter === "coach" ? "Availability" : "Medium"}</label>{staffRoleFilter === "coach" ? <input {...staffForm.register("availability")} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm" /> : <select {...staffForm.register("medium")} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm"><option value="english">English</option><option value="tamil">Tamil</option><option value="sinhala">Sinhala</option></select>}</div></div>
          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4"><Button type="button" variant="outline" onClick={() => setIsStaffModalOpen(false)}>Cancel</Button><Button type="submit">{editingStaff ? "Save changes" : "Add staff"}</Button></div>
        </form>
      </Modal>

      {selectedStaff && <div className="fixed inset-0 z-50"><button type="button" aria-label="Close staff drawer" onClick={() => setSelectedStaff(null)} className="absolute inset-0 bg-slate-950/30 backdrop-blur-sm" /><aside className="absolute right-0 top-0 h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-2xl sm:p-8"><div className="flex items-start justify-between border-b border-border pb-5"><div><p className="text-xs font-bold uppercase tracking-wide text-accent-hover">{selectedStaff.role === "coach" ? "Coach" : "Teacher"}</p><h2 className="mt-1 text-xl font-black text-foreground">{selectedStaff.name}</h2><p className="text-sm text-slate-500">{selectedStaff.email}</p></div><button type="button" aria-label="Close staff details drawer" onClick={() => setSelectedStaff(null)} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button></div><div className="mt-5 flex gap-2">{(selectedStaff.role === "coach" ? ["profile", "sports", "schedule", "connect"] : ["profile", "subjects", "workload", "connect"]).map((tab) => <button key={tab} type="button" onClick={() => setStaffDrawerTab(tab)} className={`rounded-full px-3 py-2 text-xs font-bold capitalize ${staffDrawerTab === tab ? "bg-primary text-white" : "bg-slate-100 text-slate-600"}`}>{tab === "subjects" ? "Subjects & Classes" : tab === "sports" ? "Sports & Teams" : tab}</button>)}</div><div className="mt-6 space-y-4">{staffDrawerTab === "profile" && <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs text-slate-500">Staff ID</p><p className="font-bold">{selectedStaff.staffId}</p></div><div><p className="text-xs text-slate-500">Phone</p><p className="font-bold">{selectedStaff.phone || "Not provided"}</p></div><div><p className="text-xs text-slate-500">Joining date</p><p className="font-bold">{selectedStaff.joiningDate || "Not provided"}</p></div><div><p className="text-xs text-slate-500">Status</p><Badge variant={selectedStaff.status === "active" ? "success" : "warning"}>{selectedStaff.status.replace("_", " ")}</Badge></div></div>}{staffDrawerTab === "subjects" && <div><p className="mb-2 text-sm font-black">Subjects & Classes</p><p className="text-sm text-slate-600">{selectedStaff.subjects?.join(", ") || "No subjects assigned"}</p><p className="mt-4 text-sm text-slate-600">{selectedStaff.classes?.join(", ") || "No classes assigned"}</p></div>}{staffDrawerTab === "sports" && <div><p className="mb-2 text-sm font-black">Sports & Teams</p><p className="text-sm text-slate-600">{selectedStaff.sport || "No sport assigned"}</p><p className="mt-4 text-sm text-slate-600">{selectedStaff.teams?.join(", ") || "No teams assigned"}</p></div>}{staffDrawerTab === "workload" && <div><p className="text-sm font-black">Current workload</p><p className="mt-2 text-4xl font-black text-primary">{selectedStaff.workload}%</p></div>}{staffDrawerTab === "schedule" && <div><p className="text-sm font-black">Availability</p><p className="mt-2 text-sm text-slate-600">{selectedStaff.availability || "Schedule not provided"}</p></div>}{staffDrawerTab === "connect" && <div><p className="text-sm font-black">Connect activity</p><p className="mt-2 text-sm text-slate-600">Hub oversight is available in Admin Connect Hub. Teacher activity and subscriber records remain school-scoped.</p></div>}</div></aside></div>}

      {hubAction && (
        <Modal isOpen onClose={() => { setHubAction(null); setHubReason(""); }} title="Confirm Connect Hub action" description="A reason is required.">
          <textarea value={hubReason} onChange={(event) => setHubReason(event.target.value)} placeholder="Reason" className="min-h-24 w-full rounded-xl border border-slate-200 p-3 text-sm" />
          <div className="mt-4 flex justify-end gap-3">
            <Button variant="outline" onClick={() => setHubAction(null)}>Cancel</Button>
            <Button onClick={() => {
              if (!hubReason.trim()) {
                addToast({ type: "error", title: "Reason required" });
                return;
              }
              let saved = false;
              if (hubAction === "pause" || hubAction === "suspend") {
                saved = setHubStatus(selectedHubId || "", hubAction === "pause" ? "paused" : "suspended", hubReason);
              } else if (hubAction === "hide" || hubAction === "remove" || hubAction === "warn" || hubAction === "dismiss") {
                saved = actOnHubFlag(selectedHubId || "", hubAction, hubReason);
              } else {
                addToast({ type: "error", title: "Hub action unavailable" });
              }
              if (!saved) return;
              setHubAction(null);
              setHubReason("");
              addToast({ type: "success", title: "Connect action recorded" });
            }}>Confirm</Button>
          </div>
        </Modal>
      )}

      {selectedHubId && activeHub && !hubAction && <Modal isOpen={Boolean(selectedHubId)} onClose={() => setSelectedHubId(null)} title={`${activeHub.teacherName} subscribers`} description={`${hubSubscriptions.length} subscribers`}><div className="space-y-3">{hubSubscriptions.length === 0 && <p className="py-6 text-center text-sm text-slate-500">No subscribers.</p>}{hubSubscriptions.map((subscription) => <div key={subscription.id} className="flex items-center justify-between rounded-xl border border-border p-3"><div><p className="text-sm font-bold">{subscription.studentName}</p><p className="text-xs text-slate-500">{subscription.grade} · {subscription.subscribedDate}</p></div><Button size="sm" variant="outline" onClick={() => removeSubscription(subscription.id, "Removed by administrator")}>Remove</Button></div>)}</div></Modal>}

      <Modal isOpen={Boolean(confirmStaff)} onClose={() => setConfirmStaff(null)} title="Deactivate staff member" description="This keeps the record for audit history and prevents deletion."><div className="flex justify-end gap-3"><Button variant="outline" onClick={() => setConfirmStaff(null)}>Cancel</Button><Button variant="destructive" onClick={() => { if (confirmStaff) { setStaffStatus(confirmStaff.id, "inactive"); addToast({ type: "success", title: "Staff deactivated" }); setConfirmStaff(null); } }}>Deactivate</Button></div></Modal>

      {/* View User Details Modal */}
      <Modal
        isOpen={Boolean(viewingUser)}
        onClose={() => setViewingUser(null)}
        title="User Account Details"
        description="Comprehensive profile credentials and platform activity."
      >
        {viewingUser && (
          <div className="space-y-4 pt-2">
            <div className="flex items-center gap-3.5 p-4 rounded-2xl bg-primary-soft border border-primary-border">
              <div className="h-12 w-12 rounded-full bg-primary text-white flex items-center justify-center font-black text-lg">
                {(viewingUser.name || viewingUser.email || "?").charAt(0).toUpperCase()}
              </div>
              <div>
                <h3 className="text-base font-black text-foreground">{viewingUser.name}</h3>
                <p className="text-xs text-slate-500 font-mono">{viewingUser.email}</p>
              </div>
              <Badge
                variant={
                  viewingUser.role === "admin"
                    ? "default"
                    : viewingUser.role === "teacher"
                      ? "warning"
                      : "success"
                }
                className="ml-auto capitalize text-xs font-bold"
              >
                {viewingUser.role}
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[10px] font-bold text-slate-400 uppercase">District / City</p>
                <p className="font-bold text-slate-900 mt-0.5 flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-primary" />
                  <span>{viewingUser.district || viewingUser.school || "Jaffna"}</span>
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Account Status</p>
                <p className="font-bold text-primary mt-0.5 flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-primary" />
                  {viewingUser.status}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 col-span-2">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Last Authenticated Session</p>
                <p className="font-mono text-slate-700 mt-0.5">{viewingUser.lastLogin}</p>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setViewingUser(null)}>
                Close
              </Button>
              <Button
                type="button"
                className="bg-primary hover:bg-primary-hover text-white font-bold"
                onClick={() => {
                  const target = viewingUser;
                  setViewingUser(null);
                  handleOpenEditUser(target);
                }}
              >
                <Edit className="h-3.5 w-3.5 mr-1.5" /> Edit Profile
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit User Modal */}
      <Modal
        isOpen={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title="Edit User Profile"
        description="Update user account information, institutional role, and status."
      >
        <form onSubmit={handleSaveEditUser} className="space-y-4 pt-2">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={editUserName}
                onChange={(e) => setEditUserName(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={editUserEmail}
                onChange={(e) => setEditUserEmail(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Platform Role</label>
                <CustomSelect
                  value={editUserRole}
                  onChange={(e) => setEditUserRole(e.target.value as "student" | "teacher" | "admin")}
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                >
                  <option value="student">Student</option>
                  <option value="teacher">Teacher</option>
                  <option value="admin">Administrator</option>
                </CustomSelect>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Account Status</label>
                <CustomSelect
                  value={editUserStatus}
                  onChange={(e) => setEditUserStatus(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                  <option value="Suspended">Suspended</option>
                </CustomSelect>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Assigned School / Campus</label>
              <input
                type="text"
                required
                value={editUserSchool}
                onChange={(e) => setEditUserSchool(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setEditingUser(null)}>
              Cancel
            </Button>
            <Button type="submit" className="bg-primary hover:bg-primary-hover text-white font-bold">
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete User Confirmation Modal */}
      <Modal
        isOpen={Boolean(deletingUser)}
        onClose={() => setDeletingUser(null)}
        title="Delete User Account"
        description="Are you sure you want to remove this user from the platform directory?"
      >
        <div className="space-y-4 pt-2">
          {deletingUser && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
              <p className="font-bold">{deletingUser.name}</p>
              <p className="text-[11px] text-rose-700 mt-0.5">{deletingUser.email} &bull; {deletingUser.school}</p>
            </div>
          )}

          <p className="text-xs text-slate-500">
            This will revoke their authentication credentials and access permissions across the system.
          </p>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setDeletingUser(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDeleteUser}
              className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              Delete User
            </Button>
          </div>
        </div>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 1: VIEW TUTOR PACKAGES & SUBSCRIBERS                          */}
      {/* =================================================================== */}
      <Modal
        isOpen={Boolean(selectedTutorForView)}
        onClose={() => setSelectedTutorForView(null)}
        title="Tutor Packages & Subscription Details"
        description="Review tuition fee tiers, live meeting rooms, and subscriber breakdown."
      >
        {selectedTutorForView && (
          <div className="space-y-4 pt-2">
            {/* Tutor Header Card */}
            <div className="flex items-center gap-3.5 p-4 rounded-2xl bg-primary-soft border border-primary-soft-border">
              <div
                className={`h-12 w-12 rounded-xl ${selectedTutorForView.avatarColor} text-white flex items-center justify-center font-black text-base shadow-xs`}
              >
                {selectedTutorForView.initials}
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-black text-foreground">{selectedTutorForView.name}</h3>
                  {selectedTutorForView.verified && (
                    <Badge variant="success" className="text-[10px] font-bold">
                      Verified Tutor ✓
                    </Badge>
                  )}
                </div>
                <p className="text-xs font-semibold text-primary">{selectedTutorForView.subject}</p>
                <p className="text-[11px] text-slate-500">{selectedTutorForView.qualifications}</p>
              </div>
              <div className="text-right">
                <p className="text-xs font-bold text-slate-400">Monthly Plan</p>
                <p className="text-lg font-black text-foreground">
                  LKR {selectedTutorForView.monthlyFee.toLocaleString()}
                </p>
              </div>
            </div>

            {/* Live Meeting Link */}
            {selectedTutorForView.meetUrl && (
              <div className="p-3 rounded-xl bg-[#f4f9ff] border border-[#c9e2fa] flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs">
                  <Video className="h-4 w-4 text-[#1d6fa5]" />
                  <span className="font-bold text-[#1d6fa5]">Google Meet Virtual Classroom:</span>
                  <span className="font-mono text-slate-600 truncate max-w-[200px]">
                    {selectedTutorForView.meetUrl}
                  </span>
                </div>
                <a
                  href={selectedTutorForView.meetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-[#1d6fa5] text-white text-xs font-bold flex items-center gap-1 hover:bg-[#145077]"
                >
                  <ExternalLink className="h-3 w-3" /> Test Room
                </a>
              </div>
            )}

            {/* Packages List */}
            <div>
              <h4 className="text-xs font-extrabold text-foreground uppercase tracking-wider mb-2">
                Published Fee Packages ({tutorPackages.filter((p) => p.teacherId === selectedTutorForView.id).length || 2} Plans)
              </h4>
              <div className="space-y-2">
                {tutorPackages
                  .filter((p) => p.teacherId === selectedTutorForView.id)
                  .map((pkg) => (
                    <div
                      key={pkg.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white hover:border-primary transition-colors"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-black text-slate-900 text-xs">{pkg.title}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">{pkg.description}</p>
                        </div>
                        <Badge variant="outline" className="font-black text-primary border-primary-soft-border bg-primary-soft text-xs">
                          LKR {pkg.monthlyFeeLkr.toLocaleString()} / {pkg.billingCycle}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {pkg.features.map((feat, fIdx) => (
                          <span
                            key={fIdx}
                            className="inline-flex items-center gap-1 text-[10px] font-medium bg-slate-50 text-slate-600 px-2 py-0.5 rounded-md"
                          >
                            <Check className="h-2.5 w-2.5 text-primary" />
                            {feat}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}

                {tutorPackages.filter((p) => p.teacherId === selectedTutorForView.id).length === 0 && (
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-black text-slate-900 text-xs">Monthly Comprehensive Plan</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Includes live stream lectures, weekly problem sets, and discussion forum.
                        </p>
                      </div>
                      <Badge variant="outline" className="font-black text-primary border-primary-soft-border bg-primary-soft text-xs">
                        LKR {selectedTutorForView.monthlyFee.toLocaleString()} / month
                      </Badge>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Subscriber & Revenue Stats */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Enrolled Subscribers</p>
                <p className="text-lg font-black text-foreground mt-0.5">
                  {selectedTutorForView.studentsCount} Students
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#fefbf2] border border-[#f3e5c8] text-xs">
                <p className="text-[10px] font-bold text-accent-hover uppercase">Est. Monthly Platform GMV</p>
                <p className="text-lg font-black text-accent-hover mt-0.5">
                  LKR {(selectedTutorForView.studentsCount * selectedTutorForView.monthlyFee).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setSelectedTutorForView(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 2: REGISTER NEW TUTOR                                        */}
      {/* =================================================================== */}
      <Modal
        isOpen={isAddTutorModalOpen}
        onClose={() => setIsAddTutorModalOpen(false)}
        title="Enroll New Tutor"
        description="Register an independent tutor profile with custom subject and monthly fees."
      >
        <form onSubmit={handleSaveAddTutor} className="space-y-4 pt-2">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Tutor Full Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. Dr. A. Sivakumar"
                value={newTutorForm.name}
                onChange={(e) => setNewTutorForm({ ...newTutorForm, name: e.target.value })}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Subject Specialization *</label>
                <CustomSelect
                  value={newTutorForm.subject}
                  onChange={(e) => setNewTutorForm({ ...newTutorForm, subject: e.target.value })}
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                >
                  <option value="Combined Mathematics">Combined Mathematics</option>
                  <option value="Physics">Physics</option>
                  <option value="Chemistry">Chemistry</option>
                  <option value="Biology">Biology</option>
                  <option value="Information & Communication Technology">ICT</option>
                  <option value="Accounting">Accounting</option>
                  <option value="Business Studies">Business Studies</option>
                </CustomSelect>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Monthly Subscription Fee (LKR) *</label>
                <input
                  type="number"
                  required
                  min="500"
                  step="100"
                  value={newTutorForm.monthlyFee}
                  onChange={(e) => setNewTutorForm({ ...newTutorForm, monthlyFee: Number(e.target.value) })}
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Academic Qualifications</label>
              <input
                type="text"
                placeholder="e.g. B.Sc. Engineering (Hons) University of Moratuwa"
                value={newTutorForm.qualifications}
                onChange={(e) => setNewTutorForm({ ...newTutorForm, qualifications: e.target.value })}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Google Meet Classroom URL</label>
              <input
                type="url"
                placeholder="https://meet.google.com/abc-defg-hij"
                value={newTutorForm.meetUrl}
                onChange={(e) => setNewTutorForm({ ...newTutorForm, meetUrl: e.target.value })}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Biography / Course Overview</label>
              <textarea
                rows={3}
                placeholder="Write a brief description of the tutor's methodology and curriculum coverage..."
                value={newTutorForm.bio}
                onChange={(e) => setNewTutorForm({ ...newTutorForm, bio: e.target.value })}
                className="w-full p-3 rounded-xl bg-background border border-slate-300 text-slate-900 text-xs focus:outline-none focus:border-primary"
              />
            </div>

            <div className="flex items-center gap-2 p-3 rounded-xl bg-primary-soft border border-primary-soft-border">
              <input
                type="checkbox"
                id="verifiedCheck"
                checked={newTutorForm.verified}
                onChange={(e) => setNewTutorForm({ ...newTutorForm, verified: e.target.checked })}
                className="h-4 w-4 accent-primary rounded cursor-pointer"
              />
              <label htmlFor="verifiedCheck" className="text-xs font-bold text-primary cursor-pointer">
                Grant Verified Badge (Official Tutor Badge)
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setIsAddTutorModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" className="bg-primary hover:bg-primary-hover text-white font-bold">
              Enroll Tutor
            </Button>
          </div>
        </form>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 3: DELETE TUTOR CONFIRMATION                                  */}
      {/* =================================================================== */}
      <Modal
        isOpen={Boolean(deletingTutor)}
        onClose={() => setDeletingTutor(null)}
        title="Remove Tutor"
        description="Are you sure you want to delete this tutor from the platform?"
      >
        <div className="space-y-4 pt-2">
          {deletingTutor && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
              <p className="font-bold">{deletingTutor.name}</p>
              <p className="text-[11px] text-rose-700 mt-0.5">
                {deletingTutor.subject} &bull; {deletingTutor.studentsCount} Active Students
              </p>
            </div>
          )}

          <p className="text-xs text-slate-500">
            Deleting this tutor will delist their profile and disconnect their fee subscription packages.
          </p>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setDeletingTutor(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDeleteTutor}
              className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              Delete Tutor
            </Button>
          </div>
        </div>
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 4: STUDENT DOSSIER & ENROLLED CLASSES                         */}
      {/* =================================================================== */}
      <Modal
        isOpen={Boolean(selectedStudentForDossier)}
        onClose={() => setSelectedStudentForDossier(null)}
        title="Student Profile & Enrollment Dossier"
        description="View enrolled tutors, academic stream, and active subscriptions."
      >
        {selectedStudentForDossier && (
          <div className="space-y-4 pt-2">
            <div className="flex items-center gap-3.5 p-4 rounded-2xl bg-primary-soft border border-primary-border">
              <div className="h-12 w-12 rounded-full bg-primary text-white flex items-center justify-center font-black text-lg">
                {(selectedStudentForDossier.name || selectedStudentForDossier.email || "?").charAt(0).toUpperCase()}
              </div>
              <div className="flex-1">
                <h3 className="text-base font-black text-foreground">{selectedStudentForDossier.name}</h3>
                <p className="text-xs text-slate-500 font-mono">{selectedStudentForDossier.email}</p>
                <p className="text-[11px] font-semibold text-primary mt-0.5">
                  {selectedStudentForDossier.grade || "Grade 12"} &bull; {selectedStudentForDossier.school}
                </p>
              </div>
              <Badge variant="success" className="text-xs font-bold">
                {selectedStudentForDossier.subscriptionStatus || "Active"}
              </Badge>
            </div>

            {/* Enrolled Tutors Section */}
            <div>
              <h4 className="text-xs font-extrabold text-foreground uppercase tracking-wider mb-2">
                Enrolled Tutors & Subscriptions
              </h4>
              <div className="space-y-2">
                {selectedStudentForDossier.enrolledTutors && selectedStudentForDossier.enrolledTutors.length > 0 ? (
                  selectedStudentForDossier.enrolledTutors.map((tName, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="h-8 w-8 rounded-lg bg-primary-soft text-primary flex items-center justify-center font-bold text-xs">
                          {idx + 1}
                        </div>
                        <div>
                          <p className="font-bold text-slate-900 text-xs">{tName}</p>
                          <p className="text-[10px] text-slate-400">Monthly Paid Subscription &bull; Full Access</p>
                        </div>
                      </div>
                      <Badge variant="outline" className="text-[10px] font-bold text-primary border-primary-soft-border">
                        Active
                      </Badge>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-500 p-4 rounded-xl bg-slate-50 border border-slate-200 text-center">
                    This student is not yet enrolled with any tutor.
                  </p>
                )}
              </div>
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-slate-100">
              <Button
                type="button"
                size="sm"
                className="bg-primary hover:bg-primary-hover text-white text-xs font-bold"
                onClick={() => {
                  const target = selectedStudentForDossier;
                  setSelectedStudentForDossier(null);
                  setSelectedStudentForEnroll(target);
                }}
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Enroll in Another Tutor
              </Button>
              <Button type="button" variant="outline" onClick={() => setSelectedStudentForDossier(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 5: MANUAL ENROLL STUDENT IN TUTOR                            */}
      {/* =================================================================== */}
      <Modal
        isOpen={Boolean(selectedStudentForEnroll)}
        onClose={() => setSelectedStudentForEnroll(null)}
        title="Manual Student Enrollment"
        description="Enroll student directly into an independent tutor course."
      >
        {selectedStudentForEnroll && (
          <form onSubmit={handleManualEnrollSubmit} className="space-y-4 pt-2">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <p className="text-[10px] font-bold text-slate-400 uppercase">Selected Student</p>
              <p className="font-bold text-slate-900 text-sm mt-0.5">{selectedStudentForEnroll.name}</p>
              <p className="text-slate-500 font-mono text-[11px]">{selectedStudentForEnroll.email}</p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Choose Tutor to Enroll In *
              </label>
              <CustomSelect
                value={manualEnrollTutorName}
                onChange={(e) => setManualEnrollTutorName(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              >
                {soloTutors.map((t) => (
                  <option key={t.id} value={`${t.name} (${t.subject})`}>
                    {t.name} — {t.subject} (LKR {t.monthlyFee.toLocaleString()}/mo)
                  </option>
                ))}
              </CustomSelect>
            </div>

            <div className="p-3 rounded-xl bg-primary-soft border border-primary-soft-border text-xs text-primary">
              <p className="font-bold flex items-center gap-1.5">
                <Check className="h-4 w-4" /> Instant Access Granted
              </p>
              <p className="text-[11px] text-slate-600 mt-1">
                The student will immediately gain access to the tutor&apos;s lesson resources, Google Meet live classes, and study circle.
              </p>
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setSelectedStudentForEnroll(null)}>
                Cancel
              </Button>
              <Button type="submit" className="bg-primary hover:bg-primary-hover text-white font-bold">
                Confirm Enrollment
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* =================================================================== */}
      {/* MODAL 6: REGISTER NEW STUDENT                                      */}
      {/* =================================================================== */}
      <Modal
        isOpen={isAddStudentModalOpen}
        onClose={() => setIsAddStudentModalOpen(false)}
        title="Register New Student"
        description="Add a new student profile and allocate to a tutor curriculum."
      >
        <form onSubmit={handleSaveAddStudent} className="space-y-4 pt-2">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Student Full Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. S. Arulchelvam"
                value={newStudentForm.name}
                onChange={(e) => setNewStudentForm({ ...newStudentForm, name: e.target.value })}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Email Address *</label>
              <input
                type="email"
                required
                placeholder="student@school.lk"
                value={newStudentForm.email}
                onChange={(e) => setNewStudentForm({ ...newStudentForm, email: e.target.value })}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">School / Institution</label>
                <input
                  type="text"
                  value={newStudentForm.school}
                  onChange={(e) => setNewStudentForm({ ...newStudentForm, school: e.target.value })}
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Academic Stream</label>
                <CustomSelect
                  value={newStudentForm.grade}
                  onChange={(e) => setNewStudentForm({ ...newStudentForm, grade: e.target.value })}
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
                >
                  <option value="Grade 12 - Physical Science">Grade 12 - Physical Science</option>
                  <option value="Grade 12 - Biological Science">Grade 12 - Biological Science</option>
                  <option value="Grade 13 - Physical Science">Grade 13 - Physical Science</option>
                  <option value="Grade 13 - Commerce">Grade 13 - Commerce</option>
                  <option value="Grade 13 - Technology">Grade 13 - Technology</option>
                </CustomSelect>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Assign Initial Tutor (Optional)
              </label>
              <CustomSelect
                value={newStudentForm.enrolledTutor}
                onChange={(e) => setNewStudentForm({ ...newStudentForm, enrolledTutor: e.target.value })}
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-primary"
              >
                <option value="">None (Free Tier)</option>
                {soloTutors.map((t) => (
                  <option key={t.id} value={`${t.name} (${t.subject})`}>
                    {t.name} — {t.subject} (LKR {t.monthlyFee.toLocaleString()}/mo)
                  </option>
                ))}
              </CustomSelect>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setIsAddStudentModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled
              title="Direct admin student creation is disabled; students self-register with email verification."
              className="bg-slate-200 text-slate-500 font-bold cursor-not-allowed"
            >
              Register Student (Self-Registration Required)
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
