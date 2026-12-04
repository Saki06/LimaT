/**
 * Centralized, tenant- and user-scoped React Query keys.
 * Scoping by userId / tenantId prevents cross-user or cross-tenant cache leaks.
 */
export const queryKeys = {
  paymentMethods: () => ['subscription', 'payment-methods'] as const,
  mySubscription: (userId: string) => ['subscription', 'me', userId] as const,
  tenantsDirectory: (userId: string, search: string) => ['tenants', 'directory', userId, search] as const,
  teacherProfile: (userId: string) => ['teachers', 'me', userId] as const,
  teacherMyPackages: (userId: string) => ['packages', 'my-packages', userId] as const,
  superAdminProfile: (userId: string) => ['super-admin', 'profile', userId] as const,
  studentDashboard: (userId: string) => ['students', 'dashboard', userId] as const,
  studentMyCourses: (userId: string) => ['students', 'my-courses', userId] as const,
  studentMyPackages: (userId: string) => ['students', 'my-packages', userId] as const,
  studentTimetable: (userId: string) => ['students', 'timetable', userId] as const,
  studentSportsRegistrations: (userId: string) => ['sports', 'registrations', 'me', userId] as const,
  chatContacts: (userId: string) => ['chat', 'contacts', userId] as const,
  adminReferrals: (tenantId: string | null | undefined, search: string, status: string) =>
    ['referrals', 'admin', tenantId || 'global', search, status] as const,
};
