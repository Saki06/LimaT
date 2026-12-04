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
      } catch {}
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
      const [staffRes, studentsRes, overviewRes, settingsRes] = await Promise.allSettled([
        api.admin.getStaff(),
        api.admin.getStudents(),
        api.admin.getOverview(),
        api.admin.getSettings(),
      ]);

      if (generation !== requestGeneration.current) return;
      const failures = [
        ['staff', staffRes],
        ['students', studentsRes],
        ['overview', overviewRes],
        ['settings', settingsRes],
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
        setStaff(staffRes.value);
        const teachers = staffRes.value.filter(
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
        setDirectory(studentsRes.value);
      }
      if (overviewRes.status === 'fulfilled' && overviewRes.value) {
        setOverviewData(overviewRes.value);
      }
      if (settingsRes.status === 'fulfilled' && settingsRes.value) {
        setSchoolSettings(settingsRes.value);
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
      // Optimistic state update
      setStaff((records) => records.map((record) => record.id === id ? { ...record, status } : record));
      setTeacherHubs((hubs) => hubs.map((hub) => hub.teacherId === id ? { ...hub, status: status === 'active' ? 'active' : 'suspended' } : hub));
      // Persist to backend database
      api.admin.updateStaffStatus(id, status).catch((err) => {
        console.error('Error persisting staff status:', err);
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
