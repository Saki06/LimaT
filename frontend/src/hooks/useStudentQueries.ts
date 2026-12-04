"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import type { TimetableEntry } from "@/types/lms";

/**
 * Shared React Query hook for GET /api/students/my-courses.
 * Deduplicates calls across CourseViews, StudentProgressView, AnnouncementsView,
 * ConnectView, and ProfileView while keeping data strictly scoped per userId.
 */
export function useStudentMyCoursesQuery(userId: string | undefined, enabled: boolean) {
  const safeUserId = userId || "anon";
  return useQuery({
    queryKey: queryKeys.studentMyCourses(safeUserId),
    queryFn: async ({ signal }) => {
      const res = await api.students.getMyCourses(signal);
      if (res?.success && Array.isArray(res.data)) {
        return res.data;
      }
      return [];
    },
    enabled: Boolean(enabled && userId && userId !== "unauthenticated"),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

/**
 * Shared React Query hook for GET /api/students/dashboard.
 * Shared between StudentDashboard and StudentProgressView so navigating between
 * them reuses cached metrics without redundant network requests.
 */
export function useStudentDashboardQuery(userId: string | undefined, enabled: boolean) {
  const safeUserId = userId || "anon";
  return useQuery({
    queryKey: queryKeys.studentDashboard(safeUserId),
    queryFn: async ({ signal }) => {
      const res = await api.students.getDashboardOverview(signal);
      if (res?.success && res.data) {
        return res.data;
      }
      return null;
    },
    enabled: Boolean(enabled && userId && userId !== "unauthenticated"),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

/**
 * Shared React Query hook for GET /api/students/my-timetable.
 * Shared between AppContext and TimetableView using ['students', 'timetable', userId]
 * so opening Timetable fires exactly one deduplicated request (even under StrictMode).
 */
export function useStudentTimetableQuery(userId: string | undefined, enabled: boolean) {
  const safeUserId = userId || "anon";
  return useQuery<TimetableEntry[]>({
    queryKey: queryKeys.studentTimetable(safeUserId),
    queryFn: async ({ signal }) => {
      const res = await api.students.getMyTimetable(signal);
      if (res?.success && Array.isArray(res.data)) {
        return res.data as TimetableEntry[];
      }
      return [];
    },
    enabled: Boolean(enabled && userId && userId !== "unauthenticated"),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useStudentMyPackagesQuery(userId: string | undefined, enabled: boolean) {
  const safeUserId = userId || "anon";
  return useQuery({
    queryKey: queryKeys.studentMyPackages(safeUserId),
    queryFn: async () => {
      const res = await api.students.getMyPackages();
      if (res?.success && Array.isArray(res.data)) {
        return res.data;
      }
      return [];
    },
    enabled: Boolean(enabled && userId && userId !== "unauthenticated"),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useInvalidateStudentQueries() {
  const queryClient = useQueryClient();
  return (userId?: string) => {
    if (!userId) return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.studentMyCourses(userId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.studentMyPackages(userId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.studentDashboard(userId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.studentTimetable(userId) });
  };
}
