"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAppAuth, useAppUI } from '@/context/AppContext';
import { api } from '@/lib/api';
import {
  AdminDirectoryUser,
  AdminRecordStatus,
  AdminStaffRecord,
  AdminSubjectRecord,
  HubAuditEntry,
  HubFlag,
  HubFlagAction,
  HubSettings,
  SchoolClass,
  Subject,
  Subscription,
  StaffInput,
  TeacherHub,
  TeacherHubStatus
} from '@/types/lms';

export interface AdminRecentStudentRecord {
  id: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  grade?: string;
  status?: string;
  createdAt?: string;
  [key: string]: unknown;
}

export interface AdminRecentStaffRecord {
  id: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  role?: string;
  status?: string;
  createdAt?: string;
  [key: string]: unknown;
}

export interface AdminOverviewData {
  school: {
    id: string;
    name: string;
    domain: string;
    status: string;
    plan: string;
  };
  kpis: {
    totalStudents: number;
    totalTeachers: number;
    totalStaff: number;
    totalCourses: number;
    totalClasses: number;
    totalSubjects: number;
    totalAssignments: number;
    totalAnnouncements: number;
    activeAttendanceRate: string;
    systemHealth: string;
  };
  recentStudents: AdminRecentStudentRecord[];
  recentStaff: AdminRecentStaffRecord[];
}

export interface SchoolSettingsData {
  id: string;
  name: string;
  domain?: string;
  branding?: {
    motto?: string;
    phone?: string;
    email?: string;
    address?: string;
    academicYear?: string;
    principalName?: string;
    logoUrl?: string;
  };
  classes?: SchoolClass[];
  subjects?: Subject[];
}

interface AdminContextValue {
  schoolId: string;
  staff: AdminStaffRecord[];
  subjects: AdminSubjectRecord[];
  directory: AdminDirectoryUser[];
  overviewData: AdminOverviewData | null;
  schoolSettings: SchoolSettingsData | null;
  isLoading: boolean;
  refreshAdminData: () => Promise<void>;
  updateStaffStatus: (id: string, status: AdminRecordStatus) => void;
  createStaff: (input: StaffInput) => Promise<{ ok: boolean; error?: string; activationStatus?: string }>;
  updateStaff: (id: string, input: StaffInput) => Promise<{ ok: boolean; error?: string; activationStatus?: string }>;
  teacherHubs: TeacherHub[];
  subscriptions: Subscription[];
  hubFlags: HubFlag[];
  hubSettings: HubSettings;
  auditLog: HubAuditEntry[];
  setHubStatus: (id: string, status: TeacherHubStatus, reason: string) => boolean;
  actOnHubFlag: (id: string, action: HubFlagAction, reason: string) => boolean;
  removeSubscription: (id: string, reason: string) => boolean;
  updateHubSettings: (settings: HubSettings) => boolean;
  updateDirectoryStatus: (id: string, status: AdminRecordStatus) => void;
  saveSchoolSettings: (settings: Partial<SchoolSettingsData>) => Promise<boolean>;
}

export function useTeacherHubs() { return useAdmin().teacherHubs; }
export function useSubscriptions() { return useAdmin().subscriptions; }
export function useHubFlags() { return useAdmin().hubFlags; }
export function useHubSettings() { return useAdmin().hubSettings; }

const AdminContext = createContext<AdminContextValue | undefined>(undefined);

export function AdminProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, authUser, authToken } = useAppAuth();
  const { addToast } = useAppUI();
  const [staff, setStaff] = useState<AdminStaffRecord[]>([]);
  const [directory, setDirectory] = useState<AdminDirectoryUser[]>([]);
  const [overviewData, setOverviewData] = useState<AdminOverviewData | null>(null);
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettingsData | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [teacherHubs, setTeacherHubs] = useState<TeacherHub[]>([]);
  const [subscriptions] = useState<Subscription[]>([]);
  const [hubFlags] = useState<HubFlag[]>([]);
  const [hubSettings] = useState<HubSettings>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('lms_hub_settings');
        if (saved) {
          const parsed = JSON.parse(saved);
          return { ...parsed, enabled: parsed.enabled ?? true };
        }
      } catch { }
    }
    return {
      schoolId: currentUser.schoolId || 'sch_apex_01',
      enabled: true,
      approvalRequired: false,
      allowDirectMessages: true,
    };
  });
  const [auditLog] = useState<HubAuditEntry[]>([]);
  const schoolId = currentUser.schoolId || 'sch_apex_01';
  const userId = authUser?.id;
  const role = authUser?.role;
  const requestGeneration = useRef(0);

  // Fetch live staff, students directory, overview KPIs, and settings from backend (Tenant ADMIN only)
  const fetchAllAdminData = useCallback(async () => {
    if (!authToken || !userId || role !== 'ADMIN') return;
    const generation = requestGeneration.current;
    setIsLoading(true);
    try {
      // BUG-LC-ADMIN-002: Do NOT call api.admin.getSettings() (GET /tenants/me) for Central ADMIN;
      // /tenants/me is a tenant-user endpoint rejected with 403 DB_PERMISSION_DENIED for ADMIN.
      const [staffRes, studentsRes, overviewRes] = await Promise.allSettled([
        api.admin.getStaff(),
        api.admin.getStudents(),
        api.admin.getOverview(),
      ]);

      if (generation !== requestGeneration.current) return;
      const failures = [
        ['staff', staffRes],
        ['students', studentsRes],
        ['overview', overviewRes],
      ] as const;
      const failedNames: string[] = [];
      for (const [name, result] of failures) {
        if (result.status === 'rejected') {
          failedNames.push(name);
          console.error(`Failed to load admin ${name}:`, result.reason);
        }
      }
      if (failedNames.length > 0) {
        addToast({
          type: 'error',
          title: 'Some admin data could not be loaded',
          message: `Failed to load: ${failedNames.join(', ')}.`,
        });
      }

      if (staffRes.status === 'fulfilled' && Array.isArray(staffRes.value)) {
        type RawAdminTeacher = Partial<AdminStaffRecord> & {
          id: string;
          userId?: string;
          tenantId?: string;
          firstName?: string | null;
          lastName?: string | null;
          email?: string | null;
          specialization?: string | null;
          district?: string | null;
          isVerified?: boolean;
          isActive?: boolean;
          rating?: number | null;
          createdAt?: string;
          user?: {
            firstName?: string | null;
            lastName?: string | null;
            email?: string | null;
            isActive?: boolean;
          } | null;
        };

        const normalizedStaff: AdminStaffRecord[] = (staffRes.value as RawAdminTeacher[]).map((raw) => {
          const first = raw.user?.firstName ?? raw.firstName ?? '';
          const last = raw.user?.lastName ?? raw.lastName ?? '';
          const fullName =
            (raw.name && raw.name.trim()) ||
            [first, last].filter(Boolean).join(' ').trim() ||
            raw.user?.email ||
            raw.email ||
            'Tutor';
          const email = raw.email || raw.user?.email || '';
          const roleVal = raw.role ? String(raw.role).toLowerCase() : 'teacher';
          const isActive = raw.isActive ?? raw.user?.isActive ?? true;
          const rawStatus = raw.status ? String(raw.status).toLowerCase() : '';
          const statusVal: AdminRecordStatus =
            rawStatus === 'inactive' || rawStatus === 'suspended' || !isActive ? 'inactive' : 'active';
          const subjectsList =
            Array.isArray(raw.subjects) && raw.subjects.length > 0
              ? raw.subjects
              : raw.specialization
                ? [raw.specialization]
                : [];
          return {
            ...raw,
            id: raw.id,
            userId: raw.userId || raw.id,
            schoolId: raw.schoolId || raw.tenantId || schoolId,
            staffId: raw.staffId || raw.userId || raw.id,
            name: fullName,
            email,
            role: roleVal as AdminStaffRecord['role'],
            status: statusVal,
            verified: raw.verified ?? raw.isVerified ?? false,
            district: raw.district || '',
            qualification: raw.qualification || raw.specialization || 'Subject Specialist',
            subjects: subjectsList,
            rating: raw.rating != null ? Number(raw.rating) : 5.0,
          } as AdminStaffRecord;
        });

        setStaff(normalizedStaff);
        const teachers = normalizedStaff.filter(
          (member) => member.role === 'teacher' || member.role === 'coach'
        );
        setTeacherHubs((prevHubs) => {
          return teachers.map((teacher) => {
            const existing = prevHubs.find((h) => h.teacherId === teacher.id || h.id === `hub_${teacher.id}`);
            const subjectsList = teacher.subjects && teacher.subjects.length > 0
              ? teacher.subjects
              : (teacher.qualification ? [teacher.qualification] : ['General Tuition']);
            return {
              id: existing?.id || `hub_${teacher.id}`,
              schoolId: teacher.schoolId || schoolId,
              teacherId: teacher.id,
              teacherName: teacher.name,
              subjects: subjectsList,
              subscriberCount: existing?.subscriberCount ?? 0,
              postsThisMonth: existing?.postsThisMonth ?? 0,
              status: existing?.status ?? (teacher.status === 'active' ? 'active' : 'suspended'),
              recentActivity: existing?.recentActivity ?? 'Active Tuition Educator',
            };
          });
        });
      }
      if (studentsRes.status === 'fulfilled' && Array.isArray(studentsRes.value)) {
        type RawAdminStudent = Partial<AdminDirectoryUser> & {
          id: string;
          firstName?: string | null;
          lastName?: string | null;
          email?: string | null;
          isActive?: boolean;
          role?: string;
        };
        const normalizedStudents: AdminDirectoryUser[] = (studentsRes.value as RawAdminStudent[]).map((raw) => {
          const fullName =
            (raw.name && raw.name.trim()) ||
            [raw.firstName, raw.lastName].filter(Boolean).join(' ').trim() ||
            raw.email ||
            'Student';
          const rawStatus = raw.status ? String(raw.status).toLowerCase() : '';
          const statusVal: AdminRecordStatus =
            rawStatus === 'inactive' || rawStatus === 'suspended' || raw.isActive === false
              ? 'inactive'
              : 'active';
          return {
            ...raw,
            id: raw.id,
            name: fullName,
            email: raw.email || '',
            role: (raw.role ? String(raw.role).toLowerCase() : 'student') as AdminDirectoryUser['role'],
            status: statusVal,
          } as AdminDirectoryUser;
        });
        setDirectory(normalizedStudents);
      }
      if (overviewRes.status === 'fulfilled' && overviewRes.value) {
        // BUG-LC-ADMIN-001: backend-new GET /api/v1/admin/overview returns flat KPI fields
        // (totalUsers, totalStudents, totalTeachers, totalCourses, etc.). Normalize safely into
        // the AdminOverview shape without inventing nonexistent backend fields.
        const raw = overviewRes.value as AdminOverviewData & {
          totalUsers?: number;
          totalStudents?: number;
          totalTeachers?: number;
          totalCourses?: number;
          verifiedTeachers?: number;
          activeTenants?: number;
        };
        setOverviewData({
          ...raw,
          kpis: {
            totalClasses: raw.kpis?.totalClasses ?? raw.totalCourses ?? 0,
            totalStudents: raw.kpis?.totalStudents ?? raw.totalStudents ?? 0,
            totalTeachers: raw.kpis?.totalTeachers ?? raw.totalTeachers ?? 0,
            totalSubjects: raw.kpis?.totalSubjects ?? raw.totalCourses ?? 0,
            totalStaff: raw.kpis?.totalStaff ?? raw.totalTeachers ?? 0,
            totalCourses: raw.kpis?.totalCourses ?? raw.totalCourses ?? 0,
            totalAssignments: raw.kpis?.totalAssignments ?? 0,
            totalAnnouncements: raw.kpis?.totalAnnouncements ?? 0,
            activeAttendanceRate: raw.kpis?.activeAttendanceRate ?? '0%',
            systemHealth: raw.kpis?.systemHealth ?? 'Healthy',
          },
        });
      }
    } catch (err) {
      if (generation === requestGeneration.current) {
        console.error('Failed to sync admin data from backend:', err);
        addToast({ type: 'error', title: 'Failed to sync admin data.' });
      }
    } finally {
      if (generation === requestGeneration.current) setIsLoading(false);
    }
  }, [addToast, authToken, role, schoolId, userId]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        setStaff([]);
        setDirectory([]);
        setOverviewData(null);
        setSchoolSettings(null);
        setTeacherHubs([]);
        setIsLoading(false);
        void fetchAllAdminData();
      }
    });
    return () => {
      cancelled = true;
      requestGeneration.current += 1;
    };
  }, [fetchAllAdminData]);

  const value = useMemo<AdminContextValue>(() => ({
    schoolId,
    staff,
    subjects: [] as AdminSubjectRecord[],
    directory,
    overviewData,
    schoolSettings,
    isLoading,
    refreshAdminData: fetchAllAdminData,
    teacherHubs: teacherHubs.filter((hub) => !schoolId || !hub.schoolId || hub.schoolId === schoolId || schoolId === 'sch_apex_01'),
    subscriptions: subscriptions.filter((subscription) => !schoolId || !subscription.schoolId || subscription.schoolId === schoolId || schoolId === 'sch_apex_01'),
    hubFlags: hubFlags.filter((flag) => !schoolId || !flag.schoolId || flag.schoolId === schoolId || schoolId === 'sch_apex_01'),
    hubSettings: { ...hubSettings, schoolId },
    auditLog: auditLog.filter((entry) => !schoolId || !entry.schoolId || entry.schoolId === schoolId || schoolId === 'sch_apex_01'),

    updateStaffStatus: (id, status) => {
      const targetRecord = staff.find((record) => record.id === id);
      const previousStatus = targetRecord?.status;
      // Backend PATCH /admin/users/:id/status expects canonical User.id, NOT TeacherProfile.id
      const canonicalUserId =
        (targetRecord as (AdminStaffRecord & { userId?: string }) | undefined)?.userId || id;
      // Optimistic state update
      setStaff((records) => records.map((record) => record.id === id ? { ...record, status } : record));
      setTeacherHubs((hubs) => hubs.map((hub) => hub.teacherId === id ? { ...hub, status: status === 'active' ? 'active' : 'suspended' } : hub));
      // Persist to backend database using canonical User.id
      api.admin.updateStaffStatus(canonicalUserId, status).catch((err) => {
        console.error('Error persisting staff status:', err);
        if (previousStatus) {
          setStaff((records) => records.map((record) => record.id === id ? { ...record, status: previousStatus } : record));
          setTeacherHubs((hubs) => hubs.map((hub) => hub.teacherId === id ? { ...hub, status: previousStatus === 'active' ? 'active' : 'suspended' } : hub));
        }
        addToast({
          type: 'error',
          title: 'Status Update Failed',
          message: err instanceof Error ? err.message : 'Could not update staff account status.',
        });
      });
    },

    createStaff: async (input) => {
      if (staff.some((record) => record.email.toLowerCase() === input.email.toLowerCase() || record.staffId.toLowerCase() === input.staffId.toLowerCase())) {
        return { ok: false, error: 'A staff member with this email or staff ID already exists.' };
      }
      try {
        const saved = await api.admin.createStaff({
          name: input.name,
          email: input.email,
          role: input.role,
          staffId: input.staffId,
          phone: input.phone,
          qualification: input.qualification,
          subjects: input.subjects,
          classes: input.classes,
          medium: input.medium,
          sports: input.sports,
          teamIds: input.teamIds,
          status: input.status,
        });
        const record: AdminStaffRecord = {
          ...input,
          ...saved,
          id: saved.id,
          schoolId,
          role: input.role,
          sport: input.sports[0],
          sports: input.sports,
          teamIds: input.teamIds,
          teams: saved.teams || [],
          workload: saved.workload ?? 0,
        };
        setStaff((records) => [record, ...records]);
        if (input.role === 'teacher' || input.role === 'coach') {
          const newHub: TeacherHub = {
            id: `hub_${record.id}`,
            schoolId: record.schoolId || schoolId,
            teacherId: record.id,
            teacherName: record.name,
            subjects: record.subjects && record.subjects.length > 0 ? record.subjects : ['General Tuition'],
            subscriberCount: 0,
            postsThisMonth: 0,
            status: record.status === 'active' ? 'active' : 'suspended',
            recentActivity: 'Active Tuition Educator',
          };
          setTeacherHubs((hubs) => [newHub, ...hubs]);
        }
        return { ok: true, activationStatus: saved.activationStatus };
      } catch (error) {
        console.error('Failed to create staff in backend:', error);
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Failed to create staff member.',
        };
      }
    },

    updateStaff: async (id, input) => {
      const duplicate = staff.some((record) => record.id !== id && (record.email.toLowerCase() === input.email.toLowerCase() || record.staffId.toLowerCase() === input.staffId.toLowerCase()));
      if (duplicate) return { ok: false, error: 'A staff member with this email or staff ID already exists.' };

      try {
        const saved = await api.admin.updateStaff(id, {
          name: input.name,
          email: input.email,
          role: input.role,
          staffId: input.staffId,
          phone: input.phone,
          qualification: input.qualification,
          subjects: input.subjects,
          classes: input.classes,
          medium: input.medium,
          sports: input.sports,
          teamIds: input.teamIds,
          status: input.status,
        });
        setStaff((records) => records.map((record) =>
          record.id === id
            ? {
              ...record,
              ...input,
              ...saved,
              sport: input.sports[0],
              sports: input.sports,
              teamIds: input.teamIds,
              teams: saved.teams || [],
            }
            : record
        ));
        return { ok: true };
      } catch (error) {
        console.error('Failed to update staff in backend:', error);
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Failed to update staff member.',
        };
      }
    },

    updateDirectoryStatus: (id, status) => {
      setDirectory((users) => users.map((user) => user.id === id ? { ...user, status } : user));
      api.admin.updateStudentStatus(id, status).catch((err) => {
        console.error('Failed to update student status in backend:', err);
      });
    },

    saveSchoolSettings: async (settingsData) => {
      try {
        const saved = await api.admin.updateSettings(settingsData);
        if (saved) {
          setSchoolSettings((prev) => ({ ...(prev || {}), ...saved } as SchoolSettingsData));
          addToast({ type: 'success', title: 'School settings saved to cloud successfully.' });
          return true;
        }
      } catch (err: unknown) {
        console.error('Error saving school settings:', err);
        addToast({ type: 'error', title: err instanceof Error ? err.message : 'Failed to save school settings.' });
      }
      return false;
    },

    setHubStatus: () => {
      addToast({ type: 'error', title: 'Hub status unavailable', message: 'The backend does not support hub status changes or audit records yet.' });
      return false;
    },
    actOnHubFlag: () => {
      addToast({ type: 'error', title: 'Hub moderation unavailable', message: 'The backend does not support hub moderation or audit records yet.' });
      return false;
    },
    removeSubscription: () => {
      addToast({ type: 'error', title: 'Subscriber removal unavailable', message: 'The backend does not support hub subscriber removal or audit records yet.' });
      return false;
    },
    updateHubSettings: () => {
      addToast({ type: 'error', title: 'Hub settings unavailable', message: 'The backend does not support hub settings or audit records yet.' });
      return false;
    }
  }), [addToast, auditLog, directory, fetchAllAdminData, hubFlags, hubSettings, isLoading, overviewData, schoolId, schoolSettings, staff, subscriptions, teacherHubs]);

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdmin() {
  const context = useContext(AdminContext);
  if (!context) throw new Error('useAdmin must be used within an AdminProvider');
  return context;
}

export function useStaff() {
  return useAdmin().staff;
}

export function useCreateStaff() {
  return useAdmin().createStaff;
}

export function useUpdateStaff() {
  return useAdmin().updateStaff;
}

export function useSetStaffStatus() {
  return useAdmin().updateStaffStatus;
}

export function useSubjects() {
  return useAdmin().subjects;
}

export function useDirectory() {
  return useAdmin().directory;
}

export function useAdminOverview() {
  return useAdmin().overviewData;
}

export function useSchoolSettings() {
  return useAdmin().schoolSettings;
}
