"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useSearchParams } from 'next/navigation';
import { queryKeys } from '@/lib/queryKeys';
import {
  UserRole,
  LocaleCode,
  DeviceViewMode,
  User,
  School,
  GradeLevel,
  SchoolClass,
  TimetableEntry,
  Subject,
  Course,
  SyllabusUnit,
  Topic,
  Lesson,
  Assignment,
  StudentSubmission,
  Quiz,
  QuizAttemptRecord,
  Sport,
  SportsTeam,
  Fixture,
  Tournament,
  SchoolEvent,
  Announcement,
  LibraryResource,
  TeacherProfileData
} from '@/types/lms';
import {
  SportsEvent,
  SportsFixtureRecord,
  SportsRegistration,
  SportsStandingRecord,
  SportsTeamRecord,
  SportsTournamentRecord,
} from '@/lib/api';
import {
  ChampionshipSportItem,
  StoredAthleteRegistration,
} from '@/components/sports/sportsRegistrationData';
import { Tenant } from '@/types/tenant';
import { TENANT_PRESETS, buildFullFeatures } from '@/data/tenantMockData';
import { getTranslation } from '@/lib/i18n';
import { api, AuthResponse, StoredUser } from '@/lib/api';
import { clearStudentCaches } from '@/lib/studentCache';
import { mapBackendTenant } from '@/lib/tenantMapper';
import { updateNavigation } from '@/lib/navigation';

const roleMap: Record<string, UserRole> = {
  STUDENT: 'student',
  TEACHER: 'teacher',
  PARENT: 'parent',
  ADMIN: 'admin',
  SUPER_ADMIN: 'super_admin',
};

type AppTheme = 'dark' | 'light';
const THEME_STORAGE_KEY = 'lms_theme';
const THEME_CHANGE_EVENT = 'newtoz-theme-change';
const LOCALE_STORAGE_KEY = 'lms_locale';

function getThemeSnapshot(): AppTheme {
  if (typeof window === 'undefined') return 'light';
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }
}

function getServerThemeSnapshot(): AppTheme {
  return 'light';
}

function applyDocumentTheme(theme: AppTheme) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

function subscribeToTheme(onChange: () => void) {
  if (typeof window === 'undefined') return () => {};

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    applyDocumentTheme(getThemeSnapshot());
    onChange();
  };

  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
    window.removeEventListener('storage', handleStorage);
  };
}

interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error';
  title: string;
  message?: string;
}

interface AppContextType {
  currentRole: UserRole;
  setCurrentRole: (role: UserRole) => void;
  currentUser: User;
  locale: LocaleCode;
  setLocale: (locale: LocaleCode) => void;
  theme: 'dark' | 'light';
  setTheme: (theme: 'dark' | 'light') => void;
  deviceMode: DeviceViewMode;
  setDeviceMode: (mode: DeviceViewMode) => void;
  currentView: string;
  setCurrentView: (view: string) => void;
  isLanding: boolean;
  setIsLanding: (isLanding: boolean) => void;
  isSessionLoaded: boolean;
  landingPortal: 'gateway' | 'student' | 'parent' | 'staff';
  setLandingPortal: (portal: 'gateway' | 'student' | 'parent' | 'staff') => void;
  t: ReturnType<typeof getTranslation>;

  // Authentication State & Actions
  authUser: AppAuthUser | null;
  authToken: string | null;
  updateAuthUser: (updates: Partial<AppAuthUser>) => void;
  refreshSuperAdminAvatar: () => void;
  refreshMyTenant: () => void;
  loginUser: (
    email: string,
    password: string,
    expectedRole?: string
  ) => Promise<{
    success: boolean;
    message?: string;
    requiresEmailVerification?: boolean;
    requiresActivation?: boolean;
    email?: string;
    code?: string;
  }>;
  loginWithGoogle: (credential: string, requestedRole?: 'student' | 'teacher' | 'parent' | 'admin' | 'super_admin') => Promise<{ success: boolean; message?: string; requiresActivation?: boolean }>;
  registerUser: (input: {
    role: 'student' | 'teacher' | 'parent';
    firstName: string;
    lastName?: string;
    email: string;
    password: string;
    phoneNumber?: string;
    gradeLevel?: string;
    section?: string;
    gender?: string;
    medium?: string;
    district?: string;
    studentIdNo?: string;
    specialization?: string;
    childStudentId?: string;
    referralCode?: string;
  }) => Promise<{
    success: boolean;
    message?: string;
    requiresEmailVerification?: boolean;
    requiresActivation?: boolean;
    email?: string;
  }>;
  completeVerifiedSession: (token: string, user: NonNullable<AuthResponse['user']>) => UserRole;
  logoutUser: () => void;

  // Data Collections
  schools: School[];
  grades: GradeLevel[];
  classes: SchoolClass[];
  timetable: TimetableEntry[];
  fetchTimetable: () => Promise<void>;
  subjects: Subject[];
  courses: Course[];
  assignments: Assignment[];
  submissions: StudentSubmission[];
  quizzes: Quiz[];
  sports: Sport[];
  championshipSports: ChampionshipSportItem[];
  sportsEvents: SportsEvent[];
  sportsRegistrations: SportsRegistration[];
  fetchSportsEvents: () => Promise<void>;
  fetchMySportsRegistrations: () => Promise<void>;
  fetchSportsOperations: () => Promise<void>;
  registerForSport: (input: {
    eventId: string;
    jerseyNumber?: number;
    roleInTeam?: string;
    notes?: string;
  }) => Promise<{ success: boolean; message?: string }>;
  submitChampionshipRegistration: (input: {
    eventIds: string[];
    registrationNumber?: string;
    athleteDetails: Record<string, unknown>;
  }) => Promise<{ success: boolean; message?: string; registrationNumber?: string }>;
  updateChampionshipRegistrationStatus: (
    registrationNumber: string,
    status: StoredAthleteRegistration['status']
  ) => Promise<void>;
  createChampionshipSport: (sport: Omit<ChampionshipSportItem, 'id' | 'events' | 'registrationStatus'>) => Promise<void>;
  createChampionshipEvent: (
    sportId: string,
    event: Omit<ChampionshipSportItem['events'][number], 'id'>
  ) => Promise<void>;
  teams: SportsTeam[];
  fixtures: Fixture[];
  standings: SportsStandingRecord[];
  standingsStatus: 'loading' | 'ready' | 'error';
  tournaments: Tournament[];
  events: SchoolEvent[];
  announcements: Announcement[];
  libraryResources: LibraryResource[];
  savedResourceIds: string[];

  // Active selections
  selectedCourseId: string | null;
  setSelectedCourseId: (id: string | null) => void;
  selectedLessonId: string | null;
  setSelectedLessonId: (id: string | null) => void;
  selectedAssignmentId: string | null;
  setSelectedAssignmentId: (id: string | null) => void;
  selectedQuizId: string | null;
  setSelectedQuizId: (id: string | null) => void;

  // Actions
  markLessonComplete: (lessonId: string) => void;
  submitAssignment: (assignmentId: string, text: string, fileName?: string, file?: File) => Promise<void>;
  gradeSubmission: (submissionId: string, marks: number, feedback: string, release: boolean) => void;
  submitQuizAttempt: (quizId: string, answers: QuizAttemptRecord['answers']) => Promise<number>;
  createQuiz: (quiz: Partial<Quiz>) => void;
  updateQuiz: (id: string, updates: Partial<Quiz>) => void;
  deleteQuiz: (id: string) => void;
  fetchQuizzes: () => Promise<void>;
  registerEvent: (eventId: string) => Promise<void>;
  createTimetableEntry: (entry: Omit<TimetableEntry, 'id'>) => Promise<void>;
  updateTimetableEntry: (id: string, updates: Omit<TimetableEntry, 'id'>) => Promise<void>;
  deleteTimetableEntry: (id: string) => Promise<void>;
  updateEvent: (id: string, updates: Partial<Omit<SchoolEvent, 'id'>>) => Promise<void>;
  deleteEvent: (id: string) => Promise<void>;
  recordMatchResult: (fixtureId: string, homeScore: string, awayScore: string, outcome: string) => Promise<void>;
  createTournament: (tournament: Partial<Tournament>) => Promise<void>;
  updateTournament: (id: string, updates: Partial<Tournament>) => Promise<void>;
  deleteTournament: (id: string) => Promise<void>;
  createFixture: (fixture: Partial<Fixture>) => Promise<void>;
  updateFixture: (id: string, updates: Partial<Fixture>) => Promise<void>;
  deleteFixture: (id: string) => Promise<void>;
  createSportsTeam: (team: Omit<SportsTeamRecord, 'id' | 'playersCount'>) => Promise<void>;
  updateSportsTeam: (id: string, updates: Partial<Omit<SportsTeamRecord, 'id'>>) => Promise<void>;
  deleteSportsTeam: (id: string) => Promise<void>;
  verifySportsRegistration: (registrationNumber: string, mobile: string) => Promise<SportsRegistration[]>;
  createAssignment: (assignment: Partial<Assignment>, attachmentFile?: File) => Promise<void>;
  updateAssignment: (id: string, updates: Partial<Assignment>, attachmentFile?: File) => Promise<void>;
  deleteAssignment: (id: string) => void;
  createCourse: (data: { title: string; code: string; description?: string }) => Promise<{ success: boolean; message?: string }>;
  fetchCourses: () => Promise<void>;
  loadCourseSyllabus: (courseId: string) => Promise<Course | null>;
  fetchAssignments: () => Promise<void>;
  fetchSubmissions: () => Promise<void>;
  syncCourseSyllabus: (courseId: string, updatedCourses?: Course[]) => Promise<void>;
  createUnit: (courseId: string, unitTitle: string) => string;
  updateUnit: (courseId: string, unitId: string, updates: { title?: string; order?: number }) => void;
  createTopic: (courseId: string, unitId: string, topicTitle: string, description?: string) => string;
  updateTopic: (courseId: string, unitId: string, topicId: string, updates: { title?: string; description?: string }) => void;
  deleteUnit: (courseId: string, unitId: string) => void;
  deleteTopic: (courseId: string, unitId: string, topicId: string) => void;
  createLesson: (courseId: string, unitId: string, topicId: string, lesson: Partial<Lesson>) => void;
  updateLesson: (
    courseId: string,
    unitId: string,
    topicId: string,
    lessonId: string,
    updates: Partial<Lesson>,
    newUnitId?: string,
    newTopicId?: string
  ) => void;
  deleteLesson: (courseId: string, unitId: string, topicId: string, lessonId: string) => void;
  createAnnouncement: (announcement: Partial<Announcement>) => void;
  updateAnnouncement: (id: string, updates: Partial<Omit<Announcement, 'id'>>) => void;
  deleteAnnouncement: (id: string) => void;
  fetchAnnouncements: () => Promise<void>;
  readAnnouncementIds: string[];
  markAnnouncementsRead: (idsToMark: string[]) => void;
  createSchool: (school: Partial<School>) => void;
  createClass: (schoolClass: Partial<SchoolClass>) => Promise<void>;
  updateClass: (id: string, updates: Partial<SchoolClass>) => Promise<void>;
  deleteClass: (id: string) => Promise<void>;
  createSubject: (subject: Partial<Subject>) => Promise<void>;
  updateSubject: (id: string, updates: Partial<Subject>) => Promise<void>;
  deleteSubject: (id: string) => Promise<void>;
  fetchClasses: () => Promise<void>;
  fetchSubjects: () => Promise<void>;
  createEvent: (event: Partial<SchoolEvent>) => Promise<void>;
  toggleSaveResource: (resourceId: string) => void;
  createLibraryResource: (resource: Partial<LibraryResource>) => void;
  updateLibraryResource: (id: string, updates: Partial<LibraryResource>) => void;
  deleteLibraryResource: (id: string) => void;
  recordResourceView: (id: string) => void;
  recordResourceDownload: (id: string) => void;
  fetchLibraryResources: () => Promise<void>;

  // Teacher Profile & Studio State
  teacherProfile: TeacherProfileData | null;
  updateTeacherProfile: (updates: Partial<TeacherProfileData>) => Promise<boolean>;
  refreshTeacherProfile: () => Promise<void>;

  // Multi-Tenant SaaS State
  tenants: Tenant[];
  activeTenantId: string;
  activeTenant: Tenant;
  setActiveTenantId: (id: string) => void;
  updateTenantFeature: (tenantId: string, feature: string, enabled: boolean) => void;
  applyTenantPreset: (tenantId: string, presetId: string) => void;
  addTenant: (tenant: Tenant) => void;
  updateTenant: (tenant: Tenant) => void;
  deleteTenant: (tenantId: string) => void;
  isFeatureEnabled: (feature: string) => boolean;

  // Platform Payment Method Controls
  paymentSettings: {
    enableCardPayment: boolean;
    enableBankSlip: boolean;
  };
  updatePaymentSettings: (settings: Partial<{ enableCardPayment: boolean; enableBankSlip: boolean }>) => void;

  // Toasts
  toasts: ToastMessage[];
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  removeToast: (id: string) => void;
}

const SPORTS_VIEWS = new Set([
  'school_life',
  'sports',
  'sports_tournaments',
  'sports_teams',
  'sports_registration',
  'sports_check',
  'sports_fixtures',
  'sports_standings',
  'sports_admin',
  'sports_registrations',
  'events',
]);

const LIBRARY_VIEWS = new Set([
  'library',
  'past_papers',
  'pastPapers',
  'resources',
  'materials',
  'tutes',
]);

const TIMETABLE_VIEWS = new Set([
  'timetable',
  'student_timetable',
  'live_schedule',
  'liveSchedule',
  'profile',
]);

const ADMIN_SPORTS_VIEWS = new Set([
  'staff_coaches',
]);

interface AppAuthContextType {
  currentRole: UserRole;
  setCurrentRole: (role: UserRole) => void;
  currentUser: User;
  authUser: AppAuthUser | null;
  authToken: string | null;
  isSessionLoaded: boolean;
  isLanding: boolean;
  setIsLanding: (isLanding: boolean) => void;
  landingPortal: 'gateway' | 'student' | 'parent' | 'staff';
  setLandingPortal: (portal: 'gateway' | 'student' | 'parent' | 'staff') => void;
  updateAuthUser: (updates: Partial<AppAuthUser>) => void;
  logoutUser: () => void;
}

interface AppUIContextType {
  locale: LocaleCode;
  setLocale: (locale: LocaleCode) => void;
  theme: 'dark' | 'light';
  setTheme: (theme: 'dark' | 'light') => void;
  deviceMode: DeviceViewMode;
  setDeviceMode: (mode: DeviceViewMode) => void;
  currentView: string;
  setCurrentView: (view: string) => void;
  t: ReturnType<typeof getTranslation>;
  toasts: ToastMessage[];
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  removeToast: (id: string) => void;
  isFeatureEnabled: (feature: string) => boolean;
}

const AppAuthContext = createContext<AppAuthContextType | undefined>(undefined);
const AppUIContext = createContext<AppUIContextType | undefined>(undefined);
const AppContext = createContext<AppContextType | undefined>(undefined);

const sportsEventOrganizer = 'School Sports Office';

const mapBackendEventToSchoolEvent = (event: SportsEvent): SchoolEvent => {
  const dateObj = new Date(event.startDate);
  const isValidDate = !isNaN(dateObj.getTime());
  const dateStr = isValidDate ? dateObj.toISOString().slice(0, 10) : '2026-11-15';
  const timeStr = isValidDate
    ? dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '09:00 AM - 02:00 PM';

  const validAudiences = ['all', 'students', 'teachers', 'grade_11', 'grade_12'] as const;
  const audience = (validAudiences as readonly string[]).includes(event.ageCategory ?? '')
    ? (event.ageCategory as SchoolEvent['audience'])
    : 'all';

  return {
    id: event.id,
    title: event.title,
    description: event.description || event.sportType || 'Campus event and community activity.',
    date: dateStr,
    time: timeStr,
    venue: event.venue,
    organizer: event.sportType || 'Event Committee',
    capacity: event.maxParticipants || 500,
    registeredCount: event.registrationCount,
    audience,
    status: event.status === 'COMPLETED' ? 'completed' : 'published',
    isRegisteredByCurrentUser: event.isRegistered,
  };
};

const syncSportsCalendarEvents = async (
  setEvents: React.Dispatch<React.SetStateAction<SchoolEvent[]>>
) => {
  try {
    const token = api.token.get();
    if (!token) return;
    const sportsEvents = await api.sports.getEvents();
    if (api.token.get() !== token) return;
    const mappedEvents: SchoolEvent[] = sportsEvents.map(mapBackendEventToSchoolEvent);
    setEvents(mappedEvents);
  } catch (err) {
    console.warn('Events backend not available yet:', err);
  }
};

function minutesFromTimeString(time: string) {
  if (!time) return 0;
  const [hours, minutes] = time.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

function getNextDateForDay(dayName: string, timeStr?: string): Date {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const targetDay = days.indexOf(dayName);
  const now = new Date();
  const currentDay = now.getDay();
  let daysUntil = (targetDay - currentDay + 7) % 7;
  if (daysUntil === 0) daysUntil = 7;

  const targetDate = new Date(now);
  targetDate.setDate(now.getDate() + daysUntil);

  if (timeStr) {
    const parts = timeStr.trim().split(':');
    if (parts.length >= 2) {
      targetDate.setHours(parseInt(parts[0], 10), parseInt(parts[1], 10), 0, 0);
    }
  }
  return targetDate;
}

interface BackendLiveClassSession {
  id: string;
  title: string;
  startTime: string;
  endTime?: string | null;
  durationMinutes?: number | null;
  courseId?: string | null;
  packageId?: string | null;
  teacherId?: string | null;
  platform?: TimetableEntry['platform'] | string | null;
  meetingUrl?: string | null;
  status?: string | null;
  course?: { title?: string; code?: string } | null;
  package?: { title?: string } | null;
  teacher?: { user?: { firstName?: string; lastName?: string | null } | null } | null;
}

interface BackendAssignmentRecord {
  id: string;
  courseId?: string;
  course?: { id?: string; title?: string } | null;
  subjectName?: string;
  title: string;
  instructions?: string | null;
  topicName?: string | null;
  maxMarks?: number | string | null;
  dueDate?: string | null;
  status?: string | null;
  attachmentName?: string | null;
  submissionsCount?: number | null;
  _count?: { submissions?: number } | null;
  pendingReviewCount?: number | null;
}

interface BackendSubmissionRecord {
  id: string;
  assignmentId: string;
  assignmentTitle?: string | null;
  studentId: string;
  studentName?: string | null;
  studentAvatar?: string | null;
  submittedAt?: string | null;
  status: string;
  textContent?: string | null;
  fileAttachmentName?: string | null;
  fileAttachmentUrl?: string | null;
  marksObtained?: number | string | null;
  maxMarks?: number | null;
  teacherFeedback?: string | null;
  markedAt?: string | null;
}

interface BackendCourseRecord {
  id: string;
  title: string;
  code: string;
  description?: string | null;
  grade?: string | null;
  medium?: string | null;
  teacherId?: string | null;
  teacher?: { userId?: string; user?: { id?: string; firstName?: string; lastName?: string | null } | null } | null;
  syllabus?: string | { units?: SyllabusUnit[] } | null;
  lessonsCount?: number | null;
  completedLessons?: number | null;
  createdAt?: string | null;
  isEnrolled?: boolean;
  progress?: number | null;
}

type AppAuthUser = StoredUser & {
  preferredName?: string | null;
  name?: string;
  schoolId?: string;
  schoolName?: string;
  grade?: string;
  studentProfile?: (NonNullable<StoredUser['studentProfile']> & { gradeLevel?: string }) | null;
};

const mapLiveClassToTimetableEntry = (session: BackendLiveClassSession): TimetableEntry => {
  const d = new Date(session.startTime);
  const daysName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
  const day = daysName[d.getDay()] || 'Monday';
  const hours = d.getHours().toString().padStart(2, '0');
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const startTime = `${hours}:${minutes}`;

  let endTime = '10:30';
  if (session.endTime) {
    const ed = new Date(session.endTime);
    endTime = `${ed.getHours().toString().padStart(2, '0')}:${ed.getMinutes().toString().padStart(2, '0')}`;
  } else {
    const duration = session.durationMinutes || 60;
    const endMinutes = d.getHours() * 60 + d.getMinutes() + duration;
    const endH = Math.floor(endMinutes / 60) % 24;
    const endM = endMinutes % 60;
    endTime = `${endH.toString().padStart(2, '0')}:${endM.toString().padStart(2, '0')}`;
  }

  const teacherName = session.teacher?.user
    ? `${session.teacher.user.firstName} ${session.teacher.user.lastName || ''}`.trim()
    : 'Lead Specialist Educator';

  return {
    id: session.id,
    day,
    classId: session.courseId || session.packageId || 'cls_cohort',
    className: session.course?.title || session.package?.title || 'Grade 12 / 13 A/L Batch',
    subjectId: session.courseId || session.id,
    subjectName: session.course?.title || session.title,
    subjectCode: session.course?.code || 'LIVE-101',
    teacherId: session.teacherId || '',
    teacherName,
    startTime,
    endTime,
    room: session.platform === 'JITSI' ? 'Jitsi Virtual Studio HD' : (session.platform || 'Virtual Studio Room'),
    periodType: 'MASTERCLASS',
    platform: session.platform || 'JITSI',
    meetingUrl: session.meetingUrl || `https://meet.jit.si/LimatLive_${session.id.slice(0, 8)}`,
    isLiveNow: session.status === 'LIVE',
  };
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [selectedRole, setCurrentRole] = useState<UserRole>('student');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AppAuthUser | null>(null);
  const authenticatedRole = authToken && authUser?.role ? roleMap[authUser.role] : undefined;
  const currentRole = authenticatedRole || selectedRole;
  const [locale, setLocaleState] = useState<LocaleCode>('en');
  const setLocale = useCallback((nextLocale: LocaleCode) => {
    setLocaleState(nextLocale);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(LOCALE_STORAGE_KEY, nextLocale);
      } catch { }
    }
  }, []);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const applySavedLocale = (value: string | null) => {
      if (value === 'en' || value === 'si' || value === 'ta') setLocaleState(value);
    };
    try {
      applySavedLocale(localStorage.getItem(LOCALE_STORAGE_KEY));
    } catch { }
    const handleStorage = (event: StorageEvent) => {
      if (event.key === LOCALE_STORAGE_KEY) applySavedLocale(event.newValue);
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);
  const theme = useSyncExternalStore(subscribeToTheme, getThemeSnapshot, getServerThemeSnapshot);

  const setTheme = useCallback((nextTheme: 'dark' | 'light') => {
    applyDocumentTheme(nextTheme);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
      } catch { }
      window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    }
  }, []);
  const [deviceMode, setDeviceMode] = useState<DeviceViewMode>('responsive');
  const [isSessionLoaded, setIsSessionLoaded] = useState<boolean>(false);
  const currentView = searchParams.get('view') || 'dashboard';
  const requestedRole = searchParams.get('portal');
  const isLanding = pathname !== '/' || !authenticatedRole || requestedRole !== authenticatedRole;
  const landingParam = searchParams.get('landing');
  const landingPortal: 'gateway' | 'student' | 'parent' | 'staff' =
    landingParam === 'gateway' || landingParam === 'student' || landingParam === 'parent' || landingParam === 'staff'
      ? landingParam
      : pathname === '/faculty' ? 'staff' : 'gateway';

  const setCurrentView = useCallback((view: string) => {
    if (window.location.pathname !== '/' || !api.token.get()) return;
    updateNavigation((url) => {
      if ((url.searchParams.get('view') || 'dashboard') === view) return;
      if (view === 'dashboard') url.searchParams.delete('view');
      else url.searchParams.set('view', view);
    });
  }, []);

  const setIsLanding = useCallback((landing: boolean) => {
    if (window.location.pathname !== '/') return;
    const user = api.user.get();
    const role = api.token.get() && user?.role ? roleMap[user.role] : undefined;
    if (!landing && !role) return;
    updateNavigation((url) => {
      if (landing) {
        url.searchParams.delete('portal');
        url.searchParams.delete('view');
        url.searchParams.delete('landing');
      } else if (role) {
        url.searchParams.set('portal', role);
        url.searchParams.delete('view');
        url.searchParams.delete('landing');
      }
      url.searchParams.delete('auth');
      url.searchParams.delete('authTab');
      url.searchParams.delete('authRole');
    });
  }, []);

  const setLandingPortal = useCallback((portal: 'gateway' | 'student' | 'parent' | 'staff') => {
    updateNavigation((url) => {
      const defaultPortal = url.pathname === '/faculty' ? 'staff' : 'gateway';
      if (portal === defaultPortal) url.searchParams.delete('landing');
      else url.searchParams.set('landing', portal);
      url.searchParams.delete('auth');
      url.searchParams.delete('authTab');
      url.searchParams.delete('authRole');
    });
  }, []);

  const [schools, setSchools] = useState<School[]>([]);
  const [grades] = useState<GradeLevel[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [timetable, setTimetable] = useState<TimetableEntry[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [submissions, setSubmissions] = useState<StudentSubmission[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [sports, setSports] = useState<Sport[]>([]);
  const [championshipSports, setChampionshipSports] = useState<ChampionshipSportItem[]>([]);
  const [sportsEvents, setSportsEvents] = useState<SportsEvent[]>([]);
  const [sportsRegistrations, setSportsRegistrations] = useState<SportsRegistration[]>([]);
  const [teams, setTeams] = useState<SportsTeam[]>([]);
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [standings, setStandings] = useState<SportsStandingRecord[]>([]);
  const [standingsStatus, setStandingsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [libraryResources, setLibraryResources] = useState<LibraryResource[]>([]);
  const [savedResourceIds, setSavedResourceIds] = useState<string[]>([]);

  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null);
  const [selectedQuizId, setSelectedQuizId] = useState<string | null>(null);

  // Multi-Tenant SaaS State
  const queryClient = useQueryClient();
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [activeTenantId, setActiveTenantId] = useState<string>('');

  const activeTenant = useMemo(
    () => tenants.find((t) => t.id === activeTenantId) || tenants[0],
    [tenants, activeTenantId]
  );

  const updateTenantFeature = (tenantId: string, feature: string, enabled: boolean) => {
    let nextFeaturesToPersist: Record<string, boolean> | null = null;
    setTenants((prev) =>
      prev.map((t) => {
        if (t.id === tenantId) {
          const updatedFeatures = {
            ...t.enabledFeatures,
            [feature]: enabled
          };
          nextFeaturesToPersist = updatedFeatures;
          return {
            ...t,
            enabledFeatures: updatedFeatures
          };
        }
        return t;
      })
    );

    if (authToken && nextFeaturesToPersist) {
      api.tenants.updateFeatures(tenantId, nextFeaturesToPersist).catch((err) => {
        console.warn('Could not persist tenant feature toggle to database:', err);
      });
    }
  };

  const applyTenantPreset = (tenantId: string, presetId: string) => {
    const preset = TENANT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setTenants((prev) =>
      prev.map((t) => {
        if (t.id === tenantId) {
          return {
            ...t,
            type: preset.type,
            enabledFeatures: { ...preset.features }
          };
        }
        return t;
      })
    );
    if (authToken) {
      api.tenants.updateFeatures(tenantId, { ...preset.features }).catch((err) => {
        console.warn('Could not persist tenant preset features to database:', err);
      });
    }
  };


  const addTenant = (tenant: Tenant) => {
    setTenants((prev) => {
      const existingTenant = prev.find((t) => t.id === tenant.id);

      if (existingTenant) {
        return prev.map((t) =>
          t.id === tenant.id ? tenant : t
        );
      }

      return [tenant, ...prev];
    });
  };


  const updateTenant = (updated: Tenant) => {
    setTenants((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
  };

  const deleteTenant = (tenantId: string) => {
    setTenants((prev) => prev.filter((t) => t.id !== tenantId));
    if (activeTenantId === tenantId && tenants.length > 1) {
      const remaining = tenants.filter((t) => t.id !== tenantId);
      setActiveTenantId(remaining[0].id);
    }
  };

  // Platform Global Payment Method Settings (Controlled by Super Admin)
  const [paymentSettings, setPaymentSettings] = useState<{
    enableCardPayment: boolean;
    enableBankSlip: boolean;
  }>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('newtoz_payment_methods_settings');
        if (saved) {
          const parsed = JSON.parse(saved);
          return {
            enableCardPayment: typeof parsed.enableCardPayment === 'boolean' ? parsed.enableCardPayment : true,
            enableBankSlip: typeof parsed.enableBankSlip === 'boolean' ? parsed.enableBankSlip : true,
          };
        }
      } catch { }
    }
    return { enableCardPayment: true, enableBankSlip: true };
  });

  const updatePaymentSettings = useCallback((updates: Partial<{ enableCardPayment: boolean; enableBankSlip: boolean }>) => {
    setPaymentSettings((prev) => {
      const next = { ...prev, ...updates };
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('newtoz_payment_methods_settings', JSON.stringify(next));
        } catch { }
      }
      // Persist to backend database only for Super Admin (other roles just sync local cache)
      if (currentRole === 'super_admin') {
        void api.subscription.updatePaymentMethods(next).catch((err) => {
          console.warn('Failed to persist payment settings to database:', err);
        });
      }
      return next;
    });
  }, [currentRole]);

  // Deduplicated payment methods query (eliminates StrictMode double-fetch and window.focus refetches)
  const paymentMethodsQuery = useQuery({
    queryKey: queryKeys.paymentMethods(),
    queryFn: ({ signal }) => api.subscription.getPaymentMethods(signal),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    const data = paymentMethodsQuery.data?.data;
    if (!data) return;
    setPaymentSettings((prev) =>
      prev.enableCardPayment === data.enableCardPayment && prev.enableBankSlip === data.enableBankSlip
        ? prev
        : data
    );
    try {
      localStorage.setItem('newtoz_payment_methods_settings', JSON.stringify(data));
    } catch { }
  }, [paymentMethodsQuery.data]);

  // Cross-tab localStorage sync only (no network refetch on window.focus)
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'newtoz_payment_methods_settings' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          setPaymentSettings(parsed);
        } catch { }
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const authUserId = authUser?.id || (authUser as { userId?: string } | null)?.userId || '';
  const authUserRole = authUser?.role || '';

  // Student / Parent: load the feature flags that Super Admin set for their tenant
  const [memberFeatures, setMemberFeatures] = useState<Record<string, boolean> | null>(null);

  const isFeatureEnabled = useCallback((feature: string): boolean => {
    if (feature === 'sub_tuition_online_pay' && !paymentSettings.enableCardPayment) {
      return false;
    }
    if (feature === 'sub_tuition_slips' && !paymentSettings.enableBankSlip) {
      return false;
    }

    if (memberFeatures && (authUserRole === 'STUDENT' || authUserRole === 'PARENT')) {
      if (feature === 'past_papers_library' || feature === 'sub_syllabus_past_papers') {
        return memberFeatures['past_papers_library'] ?? memberFeatures['sub_syllabus_past_papers'] ?? true;
      }
      return memberFeatures[feature] ?? true;
    }

    if (authUserRole === 'SUPER_ADMIN' && !activeTenant) {
      return false;
    }

    if (!activeTenant || !activeTenant.enabledFeatures) {
      return feature === 'sub_tutor_saas_subscription' ? false : true;
    }

    if (feature === 'sub_tutor_saas_subscription') {
      return activeTenant.enabledFeatures[feature] ?? false;
    }

    if (feature === 'past_papers_library' || feature === 'sub_syllabus_past_papers') {
      return activeTenant.enabledFeatures['past_papers_library'] ?? activeTenant.enabledFeatures['sub_syllabus_past_papers'] ?? true;
    }

    return activeTenant.enabledFeatures[feature] ?? true;
  }, [paymentSettings.enableCardPayment, paymentSettings.enableBankSlip, memberFeatures, authUserRole, activeTenant]);

  useEffect(() => {
    const role = authUser?.role;
    if (!authToken || (role !== 'STUDENT' && role !== 'PARENT')) {
      setMemberFeatures(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const result = await api.tenants.getMyFeatures();
        if (cancelled) return;
        const flags = result?.data?.enabledFeatures || {};
        setMemberFeatures(Object.keys(flags).length > 0 ? buildFullFeatures(flags) : null);
      } catch (error) {
        if (!cancelled) console.warn('Could not load tenant features:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authToken, authUser?.role]);


  const [superAdminAvatarUrl, setSuperAdminAvatarUrl] = useState<string | null>(null);
  const [superAdminAvatarVersion, setSuperAdminAvatarVersion] = useState(0);

  const refreshSuperAdminAvatar = useCallback(() => {
    setSuperAdminAvatarUrl(null);
    setSuperAdminAvatarVersion((previous) => previous + 1);
    if (authUserId) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.superAdminProfile(authUserId) });
    }
  }, [authUserId, queryClient]);

  // Load the tutor's own tenant (plan + enabled features) for Teacher / Admin portals
  const [myTenantVersion, setMyTenantVersion] = useState(0);
  const refreshMyTenant = useCallback(() => {
    setMyTenantVersion((previous) => previous + 1);
  }, []);

  useEffect(() => {
    if (!authToken || (authUser?.role !== 'TEACHER' && authUser?.role !== 'ADMIN')) {
      return;
    }

    let cancelled = false;

    const loadMyTenant = async () => {
      try {
        const subKey = queryKeys.mySubscription(authUserId || 'me');
        const result = await queryClient.fetchQuery({
          queryKey: subKey,
          queryFn: () => api.subscription.getMine(),
          staleTime: 60 * 1000,
        });
        if (cancelled || !result?.data?.tenant) return;

        const mapped: Tenant = mapBackendTenant(result.data.tenant);
        if (Object.keys(mapped.enabledFeatures || {}).length > 0) {
          mapped.enabledFeatures = buildFullFeatures(mapped.enabledFeatures);
        }
        setTenants([mapped]);
        setActiveTenantId(mapped.id);
      } catch (error) {
        if (!cancelled) {
          console.warn('Could not load tutor subscription:', error);
        }
      }
    };

    void loadMyTenant();

    return () => {
      cancelled = true;
    };
  }, [authToken, authUser?.role, myTenantVersion]);

  // Load real tenants for Super Admin
  useEffect(() => {
    if (!authToken || currentRole !== 'super_admin' || authUser?.role !== 'SUPER_ADMIN') {
      return;
    }

    let cancelled = false;

    const loadTenants = async () => {
      try {
        // Share ['tenants', 'directory', userId, ''] React Query cache with SuperAdminPortalView
        // so Super Admin cold login fires exactly ONE GET /api/tenants?limit=50 request.
        const result = await queryClient.fetchQuery({
          queryKey: queryKeys.tenantsDirectory(authUserId || 'sa', ''),
          queryFn: () => api.tenants.getAll({ limit: 50 }),
          staleTime: 60 * 1000,
        });

        if (cancelled) return;

        if (result?.data && Array.isArray(result.data)) {
          const realTenants: Tenant[] = result.data.map((t: Parameters<typeof mapBackendTenant>[0]) => {
            const mapped = mapBackendTenant(t);
            if (Object.keys(mapped.enabledFeatures || {}).length > 0) {
              mapped.enabledFeatures = buildFullFeatures(mapped.enabledFeatures);
            }
            return mapped;
          });
          if (realTenants.length > 0) {
            setTenants(realTenants);
            setActiveTenantId((prev) =>
              realTenants.some((t) => t.id === prev) ? prev : realTenants[0]?.id ?? ''
            );
          }
        }
      } catch (error) {
        if (cancelled) return;
        console.warn('Could not load live tenants from backend:', error);
      }
    };

    loadTenants();

    return () => {
      cancelled = true;
    };
  }, [currentRole, authUser?.role, authToken]);

  // Single deduplicated React Query for Super Admin profile (merges display name + protected avatar loading)
  const isSuperAdminActive =
    Boolean(authToken) && currentRole === 'super_admin' && authUserRole === 'SUPER_ADMIN' && Boolean(authUserId);

  const superAdminProfileQuery = useQuery({
    queryKey: queryKeys.superAdminProfile(authUserId || 'none'),
    queryFn: ({ signal }) => api.superAdminProfile.get(signal),
    enabled: isSuperAdminActive,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!isSuperAdminActive || !superAdminProfileQuery.data?.success) return;

    const preferredName =
      superAdminProfileQuery.data.data?.superAdminProfile?.preferredName?.trim();

    if (preferredName) {
      setAuthUser((previous: AppAuthUser | null) => {
        if (!previous || previous.id !== authUserId || previous.preferredName === preferredName) {
          return previous;
        }
        const updated = { ...previous, preferredName };
        api.user.set(updated);
        return updated;
      });
    }
  }, [isSuperAdminActive, authUserId, superAdminProfileQuery.data]);

  // Load protected Super Admin avatar from the single cached profile response
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    if (!isSuperAdminActive) {
      setSuperAdminAvatarUrl(null);
      return () => {
        cancelled = true;
      };
    }

    const avatarUrl = superAdminProfileQuery.data?.data?.avatarUrl;
    if (!avatarUrl) {
      setSuperAdminAvatarUrl(null);
      return () => {
        cancelled = true;
      };
    }

    if (!avatarUrl.startsWith('/api/super-admin/avatars/')) {
      setSuperAdminAvatarUrl(avatarUrl);
      return () => {
        cancelled = true;
      };
    }

    void api.superAdminProfile
      .getAvatarBlob(avatarUrl)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSuperAdminAvatarUrl(objectUrl);
      })
      .catch((error) => {
        if (!cancelled) {
          console.warn('Could not load Super Admin avatar:', error);
          setSuperAdminAvatarUrl(null);
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [isSuperAdminActive, superAdminProfileQuery.data, superAdminAvatarVersion]);

  // Restore the authenticated session; the URL owns navigation state.
  useEffect(() => {
    let cancelled = false;

    Promise.resolve().then(() => {
      if (cancelled) return;
      const token = api.token.get();
      const user = api.user.get();
      if (token && user) {
        setAuthToken(token);
        setAuthUser(user);
        const restoredTenantId =
          typeof user.tenantId === 'string'
            ? user.tenantId
            : (user.tenant as { id?: string } | undefined)?.id;
        if (restoredTenantId) {
          setActiveTenantId(restoredTenantId);
        }
        if (user.role && roleMap[user.role]) setCurrentRole(roleMap[user.role]);
      }
      setIsSessionLoaded(true);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const fetchAssignments = useCallback(async () => {
    const token = api.token.get();
    if (!token) {
      setAssignments([]);
      return;
    }
    try {
      const res = await api.assignments.getAll();
      if (res.success && Array.isArray(res.data)) {
        const loaded: Assignment[] = res.data.map((a: BackendAssignmentRecord) => ({
          id: a.id,
          courseId: a.courseId || a.course?.id || '',
          subjectName: a.subjectName || a.course?.title || 'Combined Mathematics',
          title: a.title,
          instructions: a.instructions || '',
          topicName: a.topicName || 'General Topic',
          maxMarks: Number(a.maxMarks) || 100,
          dueDate: a.dueDate
            ? new Date(a.dueDate).toISOString().replace('T', ' ').substring(0, 16)
            : '',
          status: a.status?.toLowerCase() === 'draft' ? 'draft' : 'published',
          attachmentName: a.attachmentName || undefined,
          submissionsCount: a.submissionsCount || a._count?.submissions || 0,
          pendingReviewCount: a.pendingReviewCount || 0,
          mySubmission: (a as any).mySubmission || undefined,
          teacherName: (a as any).teacherName || undefined,
        }));
        setAssignments(loaded);
      }
    } catch (err) {
      console.warn('Backend assignments API not reachable yet:', err);
    }
  }, []);

  const fetchSubmissions = useCallback(async () => {
    const token = api.token.get();
    const user = api.user.get();
    const userRoleUpper = String(user?.role || '').toUpperCase();
    const canFetchTeacherSubmissions =
      Boolean(token) &&
      (userRoleUpper
        ? ['TEACHER', 'ADMIN', 'SUPER_ADMIN'].includes(userRoleUpper)
        : ['teacher', 'admin', 'super_admin'].includes(currentRole));

    if (!canFetchTeacherSubmissions) {
      setSubmissions([]);
      return;
    }
    try {
      const res = await api.assignments.getTeacherSubmissions();
      if (res.success && Array.isArray(res.data)) {
        const loadedSubs: StudentSubmission[] = res.data.map((s: BackendSubmissionRecord) => ({
          id: s.id,
          assignmentId: s.assignmentId,
          assignmentTitle: s.assignmentTitle || 'Assignment',
          studentId: s.studentId,
          studentName: s.studentName || 'Student',
          studentAvatar: s.studentAvatar || undefined,
          submittedAt: s.submittedAt
            ? new Date(s.submittedAt).toISOString().replace('T', ' ').substring(0, 16)
            : new Date().toISOString().substring(0, 16),
          status: s.status as 'not_submitted' | 'submitted' | 'marked' | 'result_released',
          textContent: s.textContent || undefined,
          fileAttachmentName: s.fileAttachmentName || undefined,
          fileAttachmentUrl: s.fileAttachmentUrl || undefined,
          marksObtained: s.marksObtained !== undefined && s.marksObtained !== null ? Number(s.marksObtained) : undefined,
          maxMarks: s.maxMarks || 100,
          teacherFeedback: s.teacherFeedback || undefined,
          markedAt: s.markedAt
            ? new Date(s.markedAt).toISOString().replace('T', ' ').substring(0, 16)
            : undefined,
        }));
        setSubmissions(loadedSubs);
      }
    } catch (err) {
      console.warn('Backend teacher submissions API not reachable yet:', err);
    }
  }, [currentRole]);

  const [readAnnouncementIds, setReadAnnouncementIds] = useState<string[]>([]);

  const announcementReadStorageKey = `lms_read_announcements_${authUser?.id || currentRole || 'guest'}`;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem(announcementReadStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setReadAnnouncementIds(parsed);
          return;
        }
      }
    } catch {
      // ignore storage parse error
    }
    setReadAnnouncementIds([]);
  }, [announcementReadStorageKey]);

  const markAnnouncementsRead = useCallback(
    (idsToMark: string[]) => {
      const cleanIds = Array.from(
        new Set(idsToMark.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
      );
      if (cleanIds.length === 0) return;

      // Optimistic immediate UI + localStorage sync
      setReadAnnouncementIds((prev) => {
        const merged = Array.from(new Set([...prev, ...cleanIds]));
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(announcementReadStorageKey, JSON.stringify(merged));
          } catch { }
        }
        return merged;
      });

      setAnnouncements((prev) =>
        prev.map((a) => (cleanIds.includes(a.id) ? { ...a, isRead: true } : a))
      );

      // Persist permanently to PostgreSQL Database
      if (authToken) {
        api.announcements.markRead(cleanIds).catch((err) => {
          console.warn('Could not persist announcement read status:', err);
        });
      }
    },
    [announcementReadStorageKey, authToken]
  );

  const activeTenantIdRef = useRef<string>(activeTenantId);
  useEffect(() => {
    activeTenantIdRef.current = activeTenantId;
  }, [activeTenantId]);

  const fetchAnnouncements = useCallback(async () => {
    try {
      const res = await api.announcements.getAll({
        role: currentRole.toUpperCase(),
        tenantId: activeTenantIdRef.current || undefined,
      });
      if (res.success && Array.isArray(res.data)) {
        const list = res.data as Announcement[];
        setAnnouncements(list);

        // Merge DB-persisted read IDs so read status survives new browsers / incognito / devices
        const serverReadIds = new Set<string>(
          Array.isArray(res.readIds) ? res.readIds : []
        );
        list.forEach((a) => {
          if (a.isRead) serverReadIds.add(a.id);
        });

        if (serverReadIds.size > 0) {
          setReadAnnouncementIds((prev) => {
            const merged = Array.from(new Set([...prev, ...Array.from(serverReadIds)]));
            if (typeof window !== 'undefined') {
              try {
                localStorage.setItem(announcementReadStorageKey, JSON.stringify(merged));
              } catch { }
            }
            return merged;
          });
        }
      }
    } catch (err) {
      console.warn('Could not load announcements from backend:', err);
    }
  }, [currentRole, announcementReadStorageKey]);

  const mapBackendCourseToFrontend = useCallback((c: BackendCourseRecord): Course => {
    const teacherName = c.teacher?.user
      ? `${c.teacher.user.firstName} ${c.teacher.user.lastName || ''}`.trim()
      : 'Assigned Tutor';

    let syllabusObj: { units?: SyllabusUnit[] } | null = null;
    if (typeof c.syllabus === 'string') {
      try {
        syllabusObj = JSON.parse(c.syllabus) as { units?: SyllabusUnit[] };
      } catch {
        syllabusObj = null;
      }
    } else if (c.syllabus && typeof c.syllabus === 'object') {
      syllabusObj = c.syllabus;
    }

    const units: SyllabusUnit[] = Array.isArray(syllabusObj?.units)
      ? syllabusObj.units
      : [];

    const studentKey = String(authUserId || 'student');
    let storedCompleted: string[] = [];
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(`lms_completed_lessons_${studentKey}`);
        if (raw) storedCompleted = JSON.parse(raw);
        if (!Array.isArray(storedCompleted)) storedCompleted = [];
      } catch { }
    }

    let totalLessons = 0;
    let completedLessons = 0;
    units.forEach((u) => {
      u.topics?.forEach((t) => {
        totalLessons += (t.lessons?.length || 0);
        t.lessons?.forEach((l) => {
          const currentCompleted = Array.isArray(l.completedByStudentIds) ? [...l.completedByStudentIds] : [];
          if (storedCompleted.includes(l.id) && studentKey && !currentCompleted.includes(studentKey)) {
            currentCompleted.push(studentKey);
          }
          l.completedByStudentIds = currentCompleted;
          if (currentCompleted.includes(studentKey) || (authUserId && currentCompleted.includes(authUserId))) {
            completedLessons += 1;
          }
        });
      });
    });

    return {
      id: c.id,
      subjectId: c.id,
      title: c.title,
      code: c.code,
      teacherId: c.teacher?.userId || c.teacher?.user?.id || c.teacherId || 'tutor',
      teacherName,
      gradeName: 'Active Batch',
      className: 'Online Cohort',
      bannerColor: '#173765',
      units,
      totalLessons,
      completedLessons,
      syllabusLoaded: c.syllabus !== undefined
    };
  }, [authUserId]);

  const syllabusInFlightRef = useRef<Map<string, Promise<Course | null>>>(new Map());

  const fetchCourses = useCallback(async () => {
    try {
      const res = await api.courses.getAll();
      if (res.success && Array.isArray(res.data)) {
        const backendCourses = res.data.map(mapBackendCourseToFrontend);
        // Preserve already-hydrated syllabus data for courses previously loaded via GET /api/courses/:id
        setCourses((prev) => {
          const prevById = new Map(prev.map((c) => [c.id, c]));
          return backendCourses.map((nextCourse: Course) => {
            const existing = prevById.get(nextCourse.id);
            if (!nextCourse.syllabusLoaded && existing?.syllabusLoaded) {
              return {
                ...nextCourse,
                units: existing.units,
                totalLessons: existing.totalLessons,
                completedLessons: existing.completedLessons,
                syllabusLoaded: true,
              };
            }
            return nextCourse;
          });
        });
      }
    } catch (err) {
      console.warn('Backend courses API not reachable yet:', err);
    }
  }, [mapBackendCourseToFrontend]);

  const loadCourseSyllabus = useCallback(async (courseId: string): Promise<Course | null> => {
    if (!courseId || courseId.startsWith('crs_')) return null;

    const inFlight = syllabusInFlightRef.current.get(courseId);
    if (inFlight) return inFlight;

    const promise = (async () => {
      try {
        const res = await api.courses.getById(courseId);
        if (res?.success && res.data) {
          const hydrated = {
            ...mapBackendCourseToFrontend(res.data),
            syllabusLoaded: true,
          };
          setCourses((prev) => {
            const exists = prev.some((c) => c.id === hydrated.id);
            if (!exists) return [...prev, hydrated];
            return prev.map((c) => (c.id === hydrated.id ? { ...c, ...hydrated } : c));
          });
          return hydrated;
        }
        return null;
      } catch (err) {
        console.warn(`Could not hydrate syllabus for course ${courseId}:`, err);
        return null;
      } finally {
        syllabusInFlightRef.current.delete(courseId);
      }
    })();

    syllabusInFlightRef.current.set(courseId, promise);
    return promise;
  }, [mapBackendCourseToFrontend]);

  const fetchLibraryResources = useCallback(async () => {
    try {
      const [res, savedRes] = await Promise.all([
        api.resources.getAll(),
        authToken ? api.resources.getSaved().catch(() => ({ success: false, data: [] })) : Promise.resolve({ success: false, data: [] }),
      ]);
      if (res.success && Array.isArray(res.data)) {
        setLibraryResources(res.data);
      }
      if (savedRes && savedRes.success && Array.isArray(savedRes.data)) {
        setSavedResourceIds(savedRes.data);
      }
    } catch (err) {
      console.warn('Backend library resources API not reachable yet:', err);
    }
  }, [authToken]);

  const fetchQuizzes = useCallback(async () => {
    try {
      const res = await api.quizzes.getAll();
      if (res.success && Array.isArray(res.data)) {
        setQuizzes(res.data);
      }
    } catch (err) {
      console.warn('Backend quizzes API not reachable yet:', err);
    }
  }, []);

  const fetchTimetable = useCallback(async () => {
    try {
      const token = api.token.get();
      if (!token) return;
      if (currentRole === 'super_admin') return;

      if (currentRole === 'student') {
        const keyUserId = authUserId || 'anon';
        // Share the exact ['students', 'timetable', userId] React Query cache with TimetableView
        const entries = await queryClient.fetchQuery<TimetableEntry[]>({
          queryKey: queryKeys.studentTimetable(keyUserId),
          queryFn: async ({ signal }) => {
            const studentRes = await api.students.getMyTimetable(signal);
            return studentRes?.success && Array.isArray(studentRes.data)
              ? (studentRes.data as TimetableEntry[])
              : [];
          },
          staleTime: 60 * 1000,
        });
        setTimetable(Array.isArray(entries) ? entries : []);
        return;
      }

      const res = await api.liveClasses.getAll();
      if (res?.success && Array.isArray(res.data)) {
        const mapped = res.data.map(mapLiveClassToTimetableEntry);
        setTimetable(mapped);
      } else {
        setTimetable([]);
      }
    } catch (err) {
      console.warn('Could not load timetable from backend:', err);
      setTimetable([]);
    }
  }, [currentRole, authUserId, queryClient]);

  const fetchClasses = useCallback(async () => {
    if (!authToken) {
      setClasses([]);
      return;
    }
    try {
      const data = await api.admin.getClasses();
      if (Array.isArray(data)) {
        setClasses(data);
      }
    } catch (err) {
      console.warn('Could not load classes from backend:', err);
    }
  }, [authToken]);

  const fetchSubjects = useCallback(async () => {
    if (!authToken) {
      setSubjects([]);
      return;
    }
    try {
      const data = await api.admin.getSubjects();
      if (Array.isArray(data)) {
        setSubjects(data);
      }
    } catch (err) {
      console.warn('Could not load subjects from backend:', err);
    }
  }, [authToken]);

  // Session-scoped lazy-loading trackers (reset on logout / account switch)
  const coreLoadedKeyRef = useRef<string>('');
  const adminMetaLoadedKeyRef = useRef<string>('');
  const libraryLoadedKeyRef = useRef<string>('');
  const timetableLoadedKeyRef = useRef<string>('');
  const sportsLoadedKeyRef = useRef<string>('');

  // Role-aware core data hydration on login (eliminates activeTenantId & authUser cascades and skips unused role endpoints)
  useEffect(() => {
    if (!isSessionLoaded || (isLanding && !authToken)) {
      return;
    }

    const sessionKey = `${authToken || 'guest'}:${authUserId}:${currentRole}`;
    if (coreLoadedKeyRef.current === sessionKey) {
      return;
    }

    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      coreLoadedKeyRef.current = sessionKey;

      // Announcements power the navbar notification bell across all portals
      void fetchAnnouncements();

      // Courses, assignments, and quizzes are only needed for Student, Teacher, and Admin portals
      // (Parent portal uses /parents/children; Super Admin portal uses /tenants & /super-admin/profile)
      if (currentRole === 'student' || currentRole === 'teacher' || currentRole === 'admin') {
        void fetchCourses();
        void fetchAssignments();
        void fetchQuizzes();
      }

      // Teacher/Admin grading badges use submissions; Student/Parent/Super Admin do not need them on login
      if (currentRole === 'teacher' || currentRole === 'admin') {
        void fetchSubmissions();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    isSessionLoaded,
    isLanding,
    currentRole,
    authToken,
    authUserId,
    fetchAnnouncements,
    fetchAssignments,
    fetchSubmissions,
    fetchCourses,
    fetchQuizzes,
  ]);

  // Admin-only classes & subjects (never fetched for Student, Parent, Teacher, or Super Admin)
  useEffect(() => {
    let cancelled = false;
    if (!authToken || currentRole !== 'admin') {
      if (!authToken) {
        Promise.resolve().then(() => {
          if (!cancelled) {
            setClasses([]);
            setSubjects([]);
          }
        });
      }
      return () => {
        cancelled = true;
      };
    }

    const adminKey = `${authToken}:${authUserId}:admin`;
    if (adminMetaLoadedKeyRef.current === adminKey) {
      return () => {
        cancelled = true;
      };
    }

    Promise.resolve().then(() => {
      if (cancelled) return;
      adminMetaLoadedKeyRef.current = adminKey;
      void fetchClasses();
      void fetchSubjects();
    });
    return () => {
      cancelled = true;
    };
  }, [authToken, authUserId, currentRole, fetchClasses, fetchSubjects]);

  // View-based lazy loading: Library resources only load when a Library / Resources view opens
  useEffect(() => {
    if (!isSessionLoaded || !authToken || isLanding) return;
    if (!LIBRARY_VIEWS.has(currentView)) return;

    const libKey = `${authToken}:${authUserId}:${currentRole}`;
    if (libraryLoadedKeyRef.current === libKey) return;

    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      libraryLoadedKeyRef.current = libKey;
      void fetchLibraryResources();
    });
    return () => {
      cancelled = true;
    };
  }, [isSessionLoaded, authToken, authUserId, currentRole, isLanding, currentView, fetchLibraryResources]);

  // View-based lazy loading: Timetable / Live Schedule only loads when Timetable, Live Schedule, or Profile opens
  useEffect(() => {
    if (!isSessionLoaded || !authToken || isLanding) return;
    if (currentRole === 'super_admin') return;
    if (!TIMETABLE_VIEWS.has(currentView)) return;

    const ttKey = `${authToken}:${authUserId}:${currentRole}`;
    if (timetableLoadedKeyRef.current === ttKey) return;

    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      timetableLoadedKeyRef.current = ttKey;
      void fetchTimetable();
    });
    return () => {
      cancelled = true;
    };
  }, [isSessionLoaded, authToken, authUserId, currentRole, isLanding, currentView, fetchTimetable]);

  const createCourse = async (data: {
    title: string;
    code: string;
    description?: string;
  }): Promise<{ success: boolean; message?: string }> => {
    try {
      const res = await api.courses.create(data);
      if (res.success && res.data) {
        const newCourse = mapBackendCourseToFrontend(res.data);
        setCourses((prev) => [newCourse, ...prev]);
        setSelectedCourseId(newCourse.id);
        addToast({
          type: 'success',
          title: 'Subject / Course Created!',
          message: `"${data.title}" (${data.code}) successfully saved to cloud database.`
        });
        return { success: true };
      } else {
        const errorMsg = res.message || 'Failed to create course';
        addToast({
          type: 'error',
          title: 'Failed to Create Course',
          message: errorMsg
        });
        return { success: false, message: errorMsg };
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : 'Network error while creating course';
      addToast({
        type: 'error',
        title: 'Error Creating Course',
        message: errorMsg
      });
      return { success: false, message: errorMsg };
    }
  };

  const completeVerifiedSession = (token: string, user: NonNullable<AuthResponse['user']>): UserRole => {
    api.token.set(token);
    api.user.set(user);
    setEvents((prev) => prev.filter((event) => event.organizer !== sportsEventOrganizer));
    setAuthToken(token);
    setAuthUser(user);
    const roleMap: Record<string, UserRole> = {
      STUDENT: 'student',
      TEACHER: 'teacher',
      PARENT: 'parent',
      ADMIN: 'admin',
      SUPER_ADMIN: 'super_admin',
    };
    const mappedRole: UserRole = (user.role && roleMap[user.role]) || 'student';
    const userTenantId =
      typeof (user as { tenantId?: unknown }).tenantId === 'string'
        ? ((user as { tenantId?: string }).tenantId as string)
        : (user.tenant as { id?: string } | undefined)?.id;
    if (userTenantId) {
      setActiveTenantId(userTenantId);
    }
    setCurrentRole(mappedRole);
    setIsLanding(false);
    if (typeof window !== 'undefined') {
      localStorage.setItem('lms_is_landing', 'false');
      localStorage.setItem('lms_current_role', mappedRole);
      localStorage.setItem('lms_current_view', 'dashboard');
    }
    return mappedRole;
  };

  const loginUser = async (
    email: string,
    password: string,
    expectedRole?: string
  ): Promise<{
    success: boolean;
    message?: string;
    requiresEmailVerification?: boolean;
    requiresActivation?: boolean;
    email?: string;
    code?: string;
  }> => {
    try {
      const res = await api.auth.login({ email, password, expectedRole });
      if (res.success && res.token && res.user) {
        api.token.set(res.token);
        api.user.set(res.user);
        setEvents((prev) => prev.filter((event) => event.organizer !== sportsEventOrganizer));
        setAuthToken(res.token);
        setAuthUser(res.user);
        const roleMap: Record<string, UserRole> = {
          STUDENT: 'student',
          TEACHER: 'teacher',
          PARENT: 'parent',
          ADMIN: 'admin',
          SUPER_ADMIN: 'super_admin'
        };
        const loginTenantId =
          typeof (res.user as { tenantId?: unknown }).tenantId === 'string'
            ? ((res.user as { tenantId?: string }).tenantId as string)
            : (res.user.tenant as { id?: string } | undefined)?.id;
        if (loginTenantId) {
          setActiveTenantId(loginTenantId);
        }
        if (res.user.role && roleMap[res.user.role]) {
          const mappedRole = roleMap[res.user.role];
          setCurrentRole(mappedRole);
        }
        setIsLanding(false);
        addToast({
          type: 'success',
          title: 'Login Successful',
          message: `Welcome back, ${res.user.firstName || 'User'}!`
        });
        return { success: true };
      }
      return {
        success: false,
        requiresEmailVerification: Boolean(res.requiresEmailVerification || res.code === 'EMAIL_NOT_VERIFIED'),
        requiresActivation: Boolean(res.requiresActivation || res.code === 'ACCOUNT_ACTIVATION_REQUIRED'),
        email: res.email || email,
        code: res.code,
        message: res.message || 'Invalid credentials',
      };
    } catch (err: unknown) {
      return { success: false, message: err instanceof Error ? err.message : 'Failed to connect to backend server' };
    }
  };

  const loginWithGoogle = async (
    credential: string,
    requestedRole?: 'student' | 'teacher' | 'parent' | 'admin' | 'super_admin'
  ): Promise<{ success: boolean; message?: string; requiresActivation?: boolean }> => {
    try {
      const res = await api.auth.googleAuth({ credential, requestedRole });
      if (res.requiresActivation) {
        const authCopy = getTranslation(locale).auth;
        const activationMessage = res.activationStatus === 'pending'
          ? authCopy.activationEmailPending
          : res.activationStatus === 'simulated'
            ? authCopy.activationEmailSimulated
            : authCopy.activationEmailSent;
        return { success: false, requiresActivation: true, message: activationMessage };
      }
      if (res.success && res.token && res.user) {
        api.token.set(res.token);
        api.user.set(res.user);
        setEvents((prev) => prev.filter((event) => event.organizer !== sportsEventOrganizer));
        setAuthToken(res.token);
        setAuthUser(res.user);
        const roleMap: Record<string, UserRole> = {
          STUDENT: 'student',
          TEACHER: 'teacher',
          PARENT: 'parent',
          ADMIN: 'admin',
          SUPER_ADMIN: 'super_admin'
        };
        const loginTenantId =
          typeof (res.user as { tenantId?: unknown }).tenantId === 'string'
            ? ((res.user as { tenantId?: string }).tenantId as string)
            : (res.user.tenant as { id?: string } | undefined)?.id;
        if (loginTenantId) {
          setActiveTenantId(loginTenantId);
        }
        if (res.user.role && roleMap[res.user.role]) {
          const mappedRole = roleMap[res.user.role];
          setCurrentRole(mappedRole);
        }
        setIsLanding(false);
        addToast({
          type: 'success',
          title: 'Google Sign-In Successful',
          message: `Welcome, ${res.user.firstName || 'User'}!`
        });
        return { success: true };
      }
      return { success: false, message: res.message || 'Google authentication failed' };
    } catch (err: unknown) {
      return { success: false, message: err instanceof Error ? err.message : 'Failed to connect to Google authentication server' };
    }
  };

  const registerUser = async (input: {
    role: 'student' | 'teacher' | 'parent';
    firstName: string;
    lastName?: string;
    email: string;
    password: string;
    phoneNumber?: string;
    gradeLevel?: string;
    section?: string;
    gender?: string;
    medium?: string;
    district?: string;
    studentIdNo?: string;
    specialization?: string;
    childStudentId?: string;
    referralCode?: string;
  }): Promise<{
    success: boolean;
    message?: string;
    requiresEmailVerification?: boolean;
    email?: string;
  }> => {
    try {
      let res: AuthResponse | undefined;
      if (input.role === 'student') {
        res = await api.auth.registerStudent({
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          password: input.password,
          phoneNumber: input.phoneNumber,
          gradeLevel: input.gradeLevel,
          section: input.section,
          gender: input.gender,
          medium: input.medium,
          district: input.district,
          studentIdNo: input.studentIdNo,
          referralCode: input.referralCode,
        });
      } else if (input.role === 'teacher') {
        res = await api.auth.registerTutor({
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          password: input.password,
          specialization: input.specialization,
        });
      } else if (input.role === 'parent') {
        res = await api.auth.registerParent({
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          password: input.password,
          phoneNumber: input.phoneNumber,
          childStudentId: input.childStudentId,
        });
      }

      if (res && typeof window !== 'undefined' && res.user?.id) {
        if (input.gender) localStorage.setItem(`lms_gender_${res.user.id}`, input.gender);
        if (input.medium) localStorage.setItem(`lms_medium_${res.user.id}`, input.medium);
        if (input.district) {
          localStorage.setItem(`lms_city_${res.user.id}`, input.district);
          localStorage.setItem(`lms_district_${res.user.id}`, input.district);
        }
        if (input.phoneNumber) localStorage.setItem(`lms_phone_${res.user.id}`, input.phoneNumber);
      }

      // New Email Verification Link Flow: account created in unverified state, no JWT issued yet
      if (res && res.success && res.requiresEmailVerification) {
        return {
          success: true,
          requiresEmailVerification: true,
          email: res.email || input.email,
          message:
            res.message ||
            'Account created! Please check your email inbox and click the verification link to activate your account.',
        };
      }

      if (res && res.success && res.token && res.user) {
        completeVerifiedSession(res.token, res.user);
        addToast({
          type: 'success',
          title: 'Account Created',
          message: `Welcome, ${res.user.firstName || 'User'}! Your profile has been initialized.`
        });
        return { success: true };
      }
      return {
        success: false,
        requiresEmailVerification: Boolean(res?.requiresEmailVerification),
        email: res?.email || input.email,
        message: res?.message || 'Registration failed',
      };
    } catch (err: unknown) {
      return { success: false, message: err instanceof Error ? err.message : 'Registration network error' };
    }
  };

  const logoutUser = () => {
    clearStudentCaches();
    queryClient.clear();
    coreLoadedKeyRef.current = '';
    adminMetaLoadedKeyRef.current = '';
    libraryLoadedKeyRef.current = '';
    timetableLoadedKeyRef.current = '';
    sportsLoadedKeyRef.current = '';
    sportsEventsLastAtRef.current = 0;
    sportsOpsLastAtRef.current = 0;
    const activeToken = api.token.get();
    if (activeToken) {
      void api.auth.logout(activeToken).catch(() => { });
    }
    api.token.remove();
    api.user.remove();
    setAuthToken(null);
    setAuthUser(null);
    setAssignments([]);
    setSubmissions([]);
    setTimetable([]);
    setClasses([]);
    setSubjects([]);
    setEvents((prev) => prev.filter((event) => event.organizer !== sportsEventOrganizer));
    setSports([]);
    setChampionshipSports([]);
    setSportsEvents([]);
    setSportsRegistrations([]);
    setTeams([]);
    setFixtures([]);
    setStandings([]);
    setStandingsStatus('loading');
    setTournaments([]);
    if (typeof window !== 'undefined') {
      localStorage.setItem('lms_is_landing', 'true');
      localStorage.removeItem('lms_current_role');
      localStorage.removeItem('lms_current_view');
      updateNavigation((url) => {
        url.searchParams.delete('portal');
        url.searchParams.delete('view');
        url.searchParams.delete('landing');
        url.searchParams.delete('auth');
        url.searchParams.delete('authTab');
        url.searchParams.delete('authRole');
      }, true);
    }
    setIsLanding(true);
    addToast({
      type: 'info',
      title: 'Signed Out',
      message: 'You have been successfully signed out.'
    });
  };

  const updateAuthUser = useCallback((updates: Partial<AppAuthUser>) => {
    setAuthUser((prev: AppAuthUser | null) => {
      if (!prev) return prev;
      const entries = Object.entries(updates) as [keyof AppAuthUser, AppAuthUser[keyof AppAuthUser]][];
      const changed = entries.some(([key, value]) => prev[key] !== value);
      if (!changed) return prev;
      const updated = { ...prev, ...updates };
      api.user.set(updated);
      return updated;
    });
  }, [setAuthUser]);

  // Teacher Studio Profile & Payout State
  const [teacherProfile, setTeacherProfile] = useState<TeacherProfileData | null>(null);

  const t = useMemo(() => getTranslation(locale), [locale]);
  const userAvatar =
    (currentRole === 'super_admin' && authUser?.role === 'SUPER_ADMIN'
      ? superAdminAvatarUrl
      : null) ||
    (currentRole === 'teacher'
      ? (teacherProfile?.user?.avatarUrl || teacherProfile?.avatarUrl)
      : null) ||
    (currentRole !== 'super_admin' ? authUser?.avatarUrl : null) ||
    (currentRole !== 'super_admin' && typeof window !== 'undefined'
      ? ((authUser?.id ? localStorage.getItem(`lms_avatar_${authUser.id}`) : null) ||
        (currentRole === 'teacher' ? localStorage.getItem('lms_avatar_teacher') : null))
      : null) ||
    undefined;

  const currentUser: User = useMemo(() => (
    authUser
      ? {
        id: authUser.id,
        name:
          (currentRole === 'super_admin'
            ? authUser.preferredName?.trim()
            : '') ||
          `${authUser.firstName || ''} ${authUser.lastName || ''}`.trim() ||
          authUser.name ||
          authUser.email ||
          'User',
        email: authUser.email,
        role: currentRole,
        avatar: userAvatar,
        schoolId: authUser.schoolId || '',
        schoolName: authUser.schoolName || '',
        grade: authUser.studentProfile?.gradeLevel || authUser.grade || '',
        class: authUser.studentProfile?.gradeLevel || authUser.grade || 'Student',
        ...(authUser.studentProfile ? { studentProfile: authUser.studentProfile } : {}),
      }
      : {
        id: 'unauthenticated',
        name: 'Guest',
        email: '',
        role: currentRole,
        avatar: undefined,
        schoolId: '',
        schoolName: ''
      }
  ), [authUser, currentRole, userAvatar]);

  const addToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    setToasts((prev) => {
      // Prevent duplicate identical toast notifications within active stack
      const isDuplicate = prev.some(
        (t) => t.title === toast.title && t.message === toast.message && t.type === toast.type
      );
      if (isDuplicate) return prev;

      const id = Math.random().toString(36).substring(2, 9);
      setTimeout(() => {
        setToasts((current) => current.filter((t) => t.id !== id));
      }, 4500);

      return [...prev, { ...toast, id }];
    });
  }, [setToasts]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, [setToasts]);

  const sportsEventsInFlightRef = useRef<Promise<void> | null>(null);
  const sportsEventsLastAtRef = useRef<number>(0);
  const sportsOpsInFlightRef = useRef<Promise<void> | null>(null);
  const sportsOpsLastAtRef = useRef<number>(0);

  const fetchSportsEvents = useCallback(async (force = false) => {
    if (!force && Date.now() - sportsEventsLastAtRef.current < 60_000) {
      return;
    }
    if (sportsEventsInFlightRef.current) {
      if (!force) return sportsEventsInFlightRef.current;
      await sportsEventsInFlightRef.current;
    }
    const run = (async () => {
    try {
      const [fetchedEvents, disciplines] = await Promise.all([
        api.sports.getEvents(),
        api.sports.getDisciplines(),
      ]);
      sportsEventsLastAtRef.current = Date.now();

      setSportsEvents(fetchedEvents);
      setEvents(fetchedEvents.map(mapBackendEventToSchoolEvent));
      setChampionshipSports(disciplines.map((discipline) => ({
        id: discipline.id,
        name: discipline.name,
        category: discipline.category,
        iconName: discipline.iconName,
        description: discipline.description,
        ageGroups: Array.from(new Set(discipline.events
          .map((event) => event.ageCategory)
          .filter((age): age is NonNullable<typeof age> => Boolean(age)))) as ChampionshipSportItem['ageGroups'],
        gender: 'all',
        isTeamSport: discipline.isTeamSport,
        registrationStatus: 'Open',
        events: discipline.events.map((event) => ({
          id: event.id,
          name: event.title,
          ageCategory: (event.ageCategory || 'Open') as ChampionshipSportItem['events'][number]['ageCategory'],
          gender: (event.gender || 'All') as ChampionshipSportItem['events'][number]['gender'],
          fee: event.fee,
          maxParticipants: event.maxParticipants ?? 0,
        })),
      })));

      const sportsByType = new Map<string, Sport>();
      disciplines.forEach((discipline) => {
        sportsByType.set(discipline.name.toLowerCase(), {
          id: discipline.id,
          name: discipline.name,
          category: discipline.category,
          iconName: discipline.iconName,
          activeTeamsCount: 0,
        });
      });
      fetchedEvents.forEach((event) => {
        const name = event.sportType.trim();
        if (!name || sportsByType.has(name.toLowerCase())) return;
        sportsByType.set(name.toLowerCase(), {
          id: `sport_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
          name,
          category: 'Sport',
          iconName: 'Trophy',
          activeTeamsCount: 0,
        });
      });
      setSports(Array.from(sportsByType.values()));
    } catch (err) {
      console.warn('Failed to load sports events:', err);
      throw err;
    } finally {
      sportsEventsInFlightRef.current = null;
    }
    })();
    sportsEventsInFlightRef.current = run;
    return run;
  }, []);

  const fetchMySportsRegistrations = useCallback(async () => {
    const token = api.token.get();
    if (!token) {
      setSportsRegistrations([]);
      return;
    }

    try {
      const registrations = await api.sports.getMyRegistrations();
      setSportsRegistrations(registrations);
    } catch (err) {
      console.warn('Failed to load my sports registrations:', err);
      throw err;
    }
  }, [setSportsRegistrations]);

  const fetchSportsOperations = useCallback(async (force = false) => {
    if (!force && Date.now() - sportsOpsLastAtRef.current < 60_000) {
      return;
    }
    if (sportsOpsInFlightRef.current) {
      if (!force) return sportsOpsInFlightRef.current;
      await sportsOpsInFlightRef.current;
    }
    const run = (async () => {
    setStandingsStatus('loading');
    try {
      const [records, tournamentsData, fixturesData, standingsData] = await Promise.all([
        api.sports.getTeams(),
        api.sports.getTournaments(),
        api.sports.getFixtures(),
        api.sports.getStandings(),
      ]);
      sportsOpsLastAtRef.current = Date.now();

      setTeams(records.map((team: SportsTeamRecord) => ({
        id: team.id,
        sportId: team.sportName,
        sportName: team.sportName,
        name: team.name,
        coachId: team.coachId || '',
        coachName: team.coachName,
        playersCount: team.playersCount,
        status: team.status,
        trainingSchedule: team.trainingSchedule,
        players: team.players,
      })));
      setTournaments(tournamentsData.map((tournament: SportsTournamentRecord) => ({
        ...tournament,
        sportId: tournament.sportName,
        format: tournament.format as Tournament['format'],
        startDate: tournament.startDate.substring(0, 10),
        endDate: tournament.endDate.substring(0, 10),
        status: tournament.status as Tournament['status'],
        rules: tournament.rules || undefined,
        currentRound: tournament.currentRound || undefined,
        champion: tournament.champion || undefined,
        runnerUp: tournament.runnerUp || undefined,
      })));
      setFixtures(fixturesData.map((fixture: SportsFixtureRecord) => ({
        id: fixture.id,
        teamId: '',
        tournamentId: fixture.tournamentId,
        homeTeamId: fixture.homeTeamId,
        awayTeamId: fixture.awayTeamId,
        sportName: fixture.sportName,
        homeTeam: fixture.homeTeam,
        awayTeam: fixture.awayTeam,
        date: fixture.date.substring(0, 10),
        time: fixture.time,
        venue: fixture.venue,
        competitionName: fixture.competitionName,
        status: fixture.status === 'COMPLETED' ? 'completed' : fixture.status === 'LIVE' ? 'in_progress' : fixture.status === 'CANCELLED' ? 'cancelled' : 'scheduled',
        ...(fixture.homeScore && fixture.awayScore && fixture.outcome
          ? {
            result: {
              homeScore: fixture.homeScore,
              awayScore: fixture.awayScore,
              outcome: fixture.outcome,
              recordedAt: fixture.recordedAt || '',
            }
          }
          : {}),
      })));
      setStandings(standingsData);
      setStandingsStatus('ready');
    } catch (err) {
      console.warn('Failed to load sports operations:', err);
      setStandingsStatus('error');
      throw err;
    } finally {
      sportsOpsInFlightRef.current = null;
    }
    })();
    sportsOpsInFlightRef.current = run;
    return run;
  }, []);

  const registerForSport = async (input: {
    eventId: string;
    jerseyNumber?: number;
    roleInTeam?: string;
    notes?: string;
  }): Promise<{ success: boolean; message?: string }> => {
    try {
      await api.sports.register(input);
      addToast({
        type: 'success',
        title: 'Sports Registration Submitted',
        message: 'Your registration has been sent for review.',
      });
      await Promise.all([
        fetchSportsEvents(true).catch((error) => {
          console.error('Failed to refresh sports events after registration:', error);
          addToast({
            type: 'error',
            title: 'Unable to Refresh Sports Events',
            message: error instanceof Error ? error.message : 'An unexpected error occurred.',
          });
        }),
        fetchMySportsRegistrations().catch((error) => {
          console.error('Failed to refresh sports registrations:', error);
          addToast({
            type: 'error',
            title: 'Unable to Refresh Sports Registrations',
            message: error instanceof Error ? error.message : 'An unexpected error occurred.',
          });
        }),
      ]);
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({
        type: 'error',
        title: 'Sports Registration Failed',
        message,
      });
      return { success: false, message };
    }
  };

  const submitChampionshipRegistration = async (input: {
    eventIds: string[];
    registrationNumber?: string;
    athleteDetails: Record<string, unknown>;
  }): Promise<{ success: boolean; message?: string; registrationNumber?: string }> => {
    try {
      const registrations = await api.sports.registerChampionship(input);
      const regNum = registrations?.[0]?.registrationNumber || input.registrationNumber;
      await Promise.all([fetchSportsEvents(true), fetchMySportsRegistrations()]);
      addToast({
        type: 'success',
        title: 'Championship Registration Submitted',
        message: 'Your athlete registration has been saved and sent for review.',
      });
      return { success: true, registrationNumber: regNum };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Championship Registration Failed', message });
      return { success: false, message };
    }
  };

  const updateChampionshipRegistrationStatus = async (
    registrationNumber: string,
    status: StoredAthleteRegistration['status'],
  ) => {
    try {
      await api.sports.updateRegistrationStatus(registrationNumber, status);
      addToast({
        type: 'success',
        title: 'Registration Status Updated',
        message: `${registrationNumber} is now ${status}.`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Update Registration', message });
      throw error;
    }
  };

  const createChampionshipSport = async (
    sport: Omit<ChampionshipSportItem, 'id' | 'events' | 'registrationStatus'>,
  ) => {
    try {
      await api.sports.createDiscipline(sport);
      await fetchSportsEvents(true);
      addToast({ type: 'success', title: 'Sport Added', message: `${sport.name} is now available.` });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Add Sport', message });
      throw error;
    }
  };

  const createChampionshipEvent = async (
    sportId: string,
    event: Omit<ChampionshipSportItem['events'][number], 'id'>,
  ) => {
    const sport = championshipSports.find((item) => item.id === sportId);
    if (!sport) throw new Error('Sports discipline not found.');
    try {
      await api.sports.createEvent({
        disciplineId: sport.id,
        title: event.name,
        sportType: sport.name,
        ageCategory: event.ageCategory,
        gender: event.gender,
        fee: event.fee,
        maxParticipants: event.maxParticipants,
        venue: event.venue || 'To be announced',
        startDate: event.startDate || new Date().toISOString(),
        description: sport.description,
        isTeamSport: sport.isTeamSport,
      });
      await fetchSportsEvents(true);
      addToast({ type: 'success', title: 'Sports Event Added', message: `${event.name} is now available.` });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Add Event', message });
      throw error;
    }
  };

  // View-based lazy loading: Sports APIs load ONLY when Sports, Events, or Admin Coach Staff view opens
  useEffect(() => {
    if (!isSessionLoaded || !authToken || isLanding) return;
    if (currentRole === 'parent') return;
    const needsSports =
      SPORTS_VIEWS.has(currentView) ||
      (currentRole === 'admin' && ADMIN_SPORTS_VIEWS.has(currentView));
    if (!needsSports) return;

    const sportsKey = `${authToken}:${authUserId}`;
    if (sportsLoadedKeyRef.current === sportsKey) return;

    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      sportsLoadedKeyRef.current = sportsKey;

      void fetchSportsEvents().catch((error) => {
        console.warn('Failed to load sports events:', error);
      });
      void fetchMySportsRegistrations().catch((error) => {
        console.warn('Failed to load sports registrations:', error);
      });
      void fetchSportsOperations().catch((error) => {
        console.warn('Failed to load sports operations:', error);
      });
    });

    return () => {
      active = false;
    };
  }, [
    isSessionLoaded,
    authToken,
    authUserId,
    isLanding,
    currentRole,
    currentView,
    fetchMySportsRegistrations,
    fetchSportsEvents,
    fetchSportsOperations,
  ]);

  const prevRoleRef = useRef<UserRole | null>(null);

  // Switch role reset default views (only when role is actively switched by the user after session load)
  useEffect(() => {
    if (!isSessionLoaded) return;

    // First time session finishes loading: anchor to the resolved role without resetting view
    if (prevRoleRef.current === null) {
      prevRoleRef.current = currentRole;
      return;
    }

    // Only if user subsequently changes their role to a different role
    if (prevRoleRef.current !== currentRole) {
      setCurrentView('dashboard');
      prevRoleRef.current = currentRole;
    }
  }, [currentRole, isSessionLoaded]);

  // Mark lesson as complete
  const markLessonComplete = (lessonId: string) => {
    const studentId = String(currentUser?.id || (authUser as any)?.userId || authUser?.id || 'student');
    let storedCompleted: string[] = [];
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(`lms_completed_lessons_${studentId}`);
        if (raw) storedCompleted = JSON.parse(raw);
        if (!Array.isArray(storedCompleted)) storedCompleted = [];
        if (!storedCompleted.includes(lessonId)) {
          storedCompleted.push(lessonId);
          localStorage.setItem(`lms_completed_lessons_${studentId}`, JSON.stringify(storedCompleted));
        }
      } catch (e) {
        console.warn('Failed to save completed lesson to localStorage:', e);
      }
    }

    // Persist lesson completion to PostgreSQL Database
    if (authToken && currentRole === 'student') {
      api.students.toggleLessonCompletion(lessonId, undefined, true).catch((err) => {
        console.warn('Could not persist lesson completion to database:', err);
      });
    }

    setCourses((prevCourses) =>
      prevCourses.map((course) => {
        let updatedCourse = false;
        const newUnits = (course.units || []).map((unit) => ({
          ...unit,
          topics: (unit.topics || []).map((topic) => ({
            ...topic,
            lessons: (topic.lessons || []).map((lesson) => {
              const currentCompleted = Array.isArray(lesson.completedByStudentIds)
                ? [...lesson.completedByStudentIds]
                : [];
              if (lesson.id === lessonId) {
                updatedCourse = true;
                if (!currentCompleted.includes(studentId)) {
                  currentCompleted.push(studentId);
                }
                return { ...lesson, completedByStudentIds: currentCompleted };
              }
              if (storedCompleted.includes(lesson.id) && !currentCompleted.includes(studentId)) {
                currentCompleted.push(studentId);
              }
              return { ...lesson, completedByStudentIds: currentCompleted };
            })
          }))
        }));

        if (updatedCourse) {
          let count = 0;
          newUnits.forEach((u) =>
            (u.topics || []).forEach((t) =>
              (t.lessons || []).forEach((l) => {
                if (l.completedByStudentIds?.includes(studentId)) count += 1;
              })
            )
          );
          return {
            ...course,
            units: newUnits,
            completedLessons: count
          };
        }
        return course;
      })
    );
    addToast({
      type: 'success',
      title: t.academic.lessonCompletedNotice || 'Lesson Completed!',
      message: 'Progress recorded to your academic dashboard.'
    });
  };

  const validateSubmissionTarget = <T extends { id: string }>(
    rawId: string,
    items: T[],
    kind: 'Assignment' | 'Quiz'
  ): T => {
    const trimmedId = rawId.trim();
    if (!currentUser?.id) {
      const msg = 'You must be signed in to submit.';
      addToast({ type: 'error', title: 'Authentication Required', message: msg });
      throw new Error(msg);
    }
    if (!trimmedId) {
      const msg = `${kind} ID is required.`;
      addToast({ type: 'error', title: `Invalid ${kind}`, message: msg });
      throw new Error(msg);
    }
    const target = items.find((item) => item.id === trimmedId);
    if (!target) {
      const msg = `${kind} could not be found.`;
      addToast({ type: 'error', title: `${kind} Not Found`, message: msg });
      throw new Error(msg);
    }
    return target;
  };

  // Student submits assignment
  const submitAssignment = async (
    assignmentId: string,
    text: string,
    fileName?: string,
    file?: File
  ) => {
    const asg = validateSubmissionTarget(assignmentId, assignments, 'Assignment');
    const resolvedFileName = fileName || 'Student_Submission.pdf';
    let fileAttachmentUrl: string | undefined = submissions.find((s) => s.assignmentId === asg.id && s.studentId === currentUser.id)?.fileAttachmentUrl;

    try {
      const result = await api.assignments.submit(asg.id, {
        textContent: text,
        file,
      });
      fileAttachmentUrl = result?.data?.fileAttachmentUrl || fileAttachmentUrl;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to submit assignment.';
      addToast({
        type: 'error',
        title: 'Assignment Submission Failed',
        message,
      });
      throw err;
    }

    const existingIndex = submissions.findIndex(
      (s) => s.assignmentId === asg.id && s.studentId === currentUser.id
    );

    const newSub: StudentSubmission = {
      id: existingIndex >= 0 ? submissions[existingIndex].id : `sub_${Date.now()}`,
      assignmentId: asg.id,
      assignmentTitle: asg.title,
      studentId: currentUser.id,
      studentName: currentUser.name,
      submittedAt: new Date().toISOString().replace('T', ' ').substring(0, 16),
      status: 'submitted',
      textContent: text,
      fileAttachmentName: resolvedFileName,
      fileAttachmentUrl: fileAttachmentUrl || undefined,
      maxMarks: asg.maxMarks || 100
    };

    if (existingIndex >= 0) {
      setSubmissions((prev) => prev.map((s, idx) => (idx === existingIndex ? newSub : s)));
    } else {
      setSubmissions((prev) => [newSub, ...prev]);
    }

    // Immediately update assignments state so that navbar and dashboard badges reflect submission instantly
    setAssignments((prev) =>
      prev.map((a) =>
        a.id === asg.id
          ? {
            ...a,
            mySubmission: {
              id: newSub.id,
              studentId: currentUser.id,
              status: 'submitted',
              submittedAt: newSub.submittedAt,
              textContent: text,
              fileAttachmentName: resolvedFileName,
              fileAttachmentUrl: fileAttachmentUrl || undefined,
            } as any,
          }
          : a
      )
    );
    void fetchAssignments();

    addToast({
      type: 'success',
      title: 'Assignment Submitted!',
      message: 'Your work has been submitted to your teacher for marking.'
    });
  };

  // Teacher grades submission and releases results
  const gradeSubmission = async (
    submissionId: string,
    marks: number,
    feedback: string,
    release: boolean
  ) => {
    setSubmissions((prev) =>
      prev.map((sub) => {
        if (sub.id === submissionId) {
          return {
            ...sub,
            marksObtained: marks,
            teacherFeedback: feedback,
            status: release ? 'result_released' : 'marked',
            markedAt: new Date().toISOString().replace('T', ' ').substring(0, 16)
          };
        }
        return sub;
      })
    );

    addToast({
      type: 'success',
      title: release ? t.academic.releaseConfirm : 'Marks Saved as Draft',
      message: release
        ? `Marks (${marks}) released to student.`
        : 'Marks stored. Ready to release.'
    });

    try {
      await api.assignments.gradeSubmission(submissionId, {
        marksObtained: marks,
        teacherFeedback: feedback,
        status: release ? 'RESULT_RELEASED' : 'MARKED',
      });
    } catch (err) {
      console.warn('Backend grade submission skipped:', err);
    }
  };

  // Student submits quiz attempt
  const submitQuizAttempt = async (
    quizId: string,
    answers: QuizAttemptRecord['answers']
  ): Promise<number> => {
    const quiz = validateSubmissionTarget(quizId, quizzes, 'Quiz');

    let score: number;
    let completedAt: string;
    try {
      const response = await api.quizzes.submitAttempt(quiz.id, { answers, timeSpentSeconds: 420 });
      score = Number(response?.data?.score);
      if (!response?.success || !Number.isFinite(score)) {
        throw new Error('The quiz service returned an invalid result.');
      }
      completedAt = new Date().toISOString().replace('T', ' ').substring(0, 16);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to submit quiz attempt.';
      addToast({
        type: 'error',
        title: 'Quiz Submission Failed',
        message,
      });
      throw err;
    }

    setQuizzes((prev) =>
      prev.map((q) => {
        if (q.id === quiz.id) {
          return {
            ...q,
            userAttempt: {
              status: 'result_released',
              score,
              completedAt,
            },
          };
        }
        return q;
      })
    );

    addToast({
      type: 'success',
      title: 'Quiz Evaluated Instantly!',
      message: `You scored ${score} / ${quiz.totalMarks} marks.`
    });

    return score;
  };

  // Tutor creates new Quiz
  const createQuiz = (qz: Partial<Quiz>) => {
    const targetCourse = courses.find((c) => c.id === qz.courseId);
    const resolvedSubjectName = qz.subjectName || targetCourse?.title || 'Combined Mathematics';

    const tempId = `qz_${Date.now()}`;
    const questions = qz.questions && qz.questions.length > 0 ? qz.questions : [
      {
        id: `q_${Date.now()}_1`,
        questionText: 'Sample MCQ Question',
        type: 'mcq' as const,
        options: ['Option A', 'Option B', 'Option C', 'Option D'],
        correctAnswer: 0,
        explanation: 'Standard conceptual rationale for this question.',
        marks: 10
      }
    ];

    const totalMarks = questions.reduce((sum, q) => sum + (Number(q.marks) || 10), 0);

    const newQuiz: Quiz = {
      id: tempId,
      courseId: qz.courseId || targetCourse?.id || 'crs_math_12',
      subjectName: resolvedSubjectName,
      title: qz.title || 'New Online Quiz',
      instructions: qz.instructions || 'Answer all questions within the allocated time limit.',
      durationMinutes: qz.durationMinutes || 15,
      dueDate: qz.dueDate || '2026-11-15 23:59',
      status: qz.status || 'published',
      totalQuestions: questions.length,
      totalMarks: qz.totalMarks || totalMarks,
      questions: questions,
      userAttempt: {
        status: 'available'
      }
    };

    setQuizzes((prev) => [newQuiz, ...prev]);
    addToast({
      type: 'success',
      title: 'Quiz Published Successfully! 🎯',
      message: `"${newQuiz.title}" is now available (${newQuiz.totalQuestions} questions, ${newQuiz.totalMarks} marks).`
    });

    api.quizzes
      .create({
        title: newQuiz.title,
        instructions: newQuiz.instructions,
        courseId: newQuiz.courseId,
        subjectName: newQuiz.subjectName,
        durationMinutes: newQuiz.durationMinutes,
        dueDate: newQuiz.dueDate,
        status: newQuiz.status,
        totalMarks: newQuiz.totalMarks,
        questions: newQuiz.questions,
      })
      .then((res) => {
        if (res.success && res.data?.id) {
          setQuizzes((prev) =>
            prev.map((q) => (q.id === tempId ? { ...q, id: res.data.id } : q))
          );
        }
      })
      .catch((err) => {
        console.warn('Backend quiz creation skipped:', err?.message);
      });
  };

  // Tutor updates existing Quiz
  const updateQuiz = (id: string, updates: Partial<Quiz>) => {
    setQuizzes((prev) =>
      prev.map((q) => {
        if (q.id !== id) return q;
        const targetCourse = updates.courseId ? courses.find((c) => c.id === updates.courseId) : undefined;
        const updatedQuestions = updates.questions || q.questions;
        const calculatedMarks = updatedQuestions.reduce((sum, item) => sum + (Number(item.marks) || 10), 0);

        return {
          ...q,
          ...updates,
          subjectName: updates.subjectName || targetCourse?.title || q.subjectName,
          totalQuestions: updatedQuestions.length,
          totalMarks: updates.totalMarks !== undefined ? updates.totalMarks : calculatedMarks,
          questions: updatedQuestions
        };
      })
    );
    addToast({
      type: 'success',
      title: 'Quiz Updated! 📝',
      message: 'Questions and evaluation parameters saved successfully.'
    });

    api.quizzes
      .update(id, updates)
      .catch((err) => {
        console.warn('Backend quiz update skipped:', err?.message);
      });
  };

  // Tutor deletes Quiz
  const deleteQuiz = (id: string) => {
    setQuizzes((prev) => prev.filter((q) => q.id !== id));
    addToast({
      type: 'warning',
      title: 'Quiz Removed',
      message: 'The quiz has been removed from the curriculum.'
    });

    api.quizzes
      .delete(id)
      .catch((err) => {
        console.warn('Backend quiz delete skipped:', err?.message);
      });
  };

  // Event RSVP & RSVP Cancellation
  const registerEvent = async (eventId: string) => {
    const target = events.find((e) => e.id === eventId);
    const isCurrentlyRegistered = target?.isRegisteredByCurrentUser;

    if (authToken && !eventId.startsWith('evt_')) {
      try {
        if (isCurrentlyRegistered) {
          await api.sports.cancelRegistration(eventId);
          addToast({
            type: 'info',
            title: 'RSVP Cancelled',
            message: 'Your registration for this event has been cancelled.'
          });
        } else {
          const result = await registerForSport({ eventId });
          if (!result.success) {
            addToast({
              type: 'error',
              title: 'Registration Failed',
              message: result.message || 'Could not register for event'
            });
            return;
          }
          addToast({
            type: 'success',
            title: 'RSVP Confirmed!',
            message: 'You have successfully registered for this event.'
          });
        }
        await syncSportsCalendarEvents(setEvents);
        return;
      } catch (err: unknown) {
        console.error('Failed to toggle event registration:', err);
        addToast({
          type: 'error',
          title: 'Action Failed',
          message: err instanceof Error ? err.message : 'Could not process event registration'
        });
        return;
      }
    }

    // Local / Offline fallback
    setEvents((prev) =>
      prev.map((evt) => {
        if (evt.id === eventId) {
          const isReg = !evt.isRegisteredByCurrentUser;
          return {
            ...evt,
            isRegisteredByCurrentUser: isReg,
            registeredCount: isReg ? evt.registeredCount + 1 : Math.max(0, evt.registeredCount - 1)
          };
        }
        return evt;
      })
    );

    addToast({
      type: isCurrentlyRegistered ? 'info' : 'success',
      title: isCurrentlyRegistered ? 'RSVP Cancelled' : 'RSVP Confirmed!',
      message: isCurrentlyRegistered
        ? 'Your registration for this event has been cancelled.'
        : 'You have successfully registered for this event.'
    });
  };

  const createTimetableEntry = async (entry: Omit<TimetableEntry, 'id'>) => {
    try {
      const targetDate = getNextDateForDay(entry.day, entry.startTime);
      const startMinutes = minutesFromTimeString(entry.startTime);
      const endMinutes = minutesFromTimeString(entry.endTime);
      const durationMinutes = Math.max(30, endMinutes - startMinutes);

      if (authToken) {
        await api.liveClasses.create({
          title: `${entry.subjectName} (${entry.className})`,
          topic: entry.subjectName,
          startTime: targetDate.toISOString(),
          durationMinutes,
          courseId: entry.classId?.startsWith('cls_') ? undefined : entry.classId,
          teacherId: entry.teacherId || undefined,
          platform: 'JITSI',
          meetingUrl: `https://meet.jit.si/LimatLive_${Math.random().toString(36).slice(2, 9)}`,
        });
        await fetchTimetable();
        addToast({ type: 'success', title: 'Timetable period added', message: 'The scheduled period has been saved to the database.' });
        return;
      }

      setTimetable((previous) => [...previous, { ...entry, id: `tt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` }]);
      addToast({ type: 'success', title: 'Timetable period added', message: 'The scheduled period has been saved.' });
    } catch (err: unknown) {
      console.error('Failed to create timetable entry:', err);
      addToast({ type: 'error', title: 'Save Failed', message: err instanceof Error ? err.message : 'Unable to save timetable period' });
    }
  };

  const updateTimetableEntry = async (id: string, updates: Omit<TimetableEntry, 'id'>) => {
    try {
      if (authToken && !id.startsWith('tt_')) {
        const targetDate = getNextDateForDay(updates.day, updates.startTime);
        const startMinutes = minutesFromTimeString(updates.startTime);
        const endMinutes = minutesFromTimeString(updates.endTime);
        const durationMinutes = Math.max(30, endMinutes - startMinutes);

        await api.liveClasses.update(id, {
          title: `${updates.subjectName} (${updates.className})`,
          topic: updates.subjectName,
          startTime: targetDate.toISOString(),
          durationMinutes,
        });
        await fetchTimetable();
        addToast({ type: 'success', title: 'Timetable period updated', message: 'The schedule changes have been saved to the database.' });
        return;
      }

      setTimetable((previous) => previous.map((entry) => entry.id === id ? { ...updates, id } : entry));
      addToast({ type: 'success', title: 'Timetable period updated', message: 'The schedule changes have been saved.' });
    } catch (err: unknown) {
      console.error('Failed to update timetable entry:', err);
      addToast({ type: 'error', title: 'Update Failed', message: err instanceof Error ? err.message : 'Unable to update timetable period' });
    }
  };

  const deleteTimetableEntry = async (id: string) => {
    try {
      if (authToken && !id.startsWith('tt_')) {
        await api.liveClasses.delete(id);
        await fetchTimetable();
        addToast({ type: 'success', title: 'Timetable period removed', message: 'The scheduled period has been deleted from the database.' });
        return;
      }

      setTimetable((previous) => previous.filter((entry) => entry.id !== id));
      addToast({ type: 'success', title: 'Timetable period removed', message: 'The scheduled period has been deleted.' });
    } catch (err: unknown) {
      console.error('Failed to delete timetable entry:', err);
      addToast({ type: 'error', title: 'Delete Failed', message: err instanceof Error ? err.message : 'Unable to delete timetable period' });
    }
  };

  const updateEvent = async (id: string, updates: Partial<Omit<SchoolEvent, 'id'>>) => {
    try {
      if (authToken && !id.startsWith('evt_')) {
        let startDateStr: string | undefined = undefined;
        if (updates.date) {
          const dateVal = updates.date;
          const timeVal = updates.time || '09:00 AM';
          try {
            const parsed = new Date(`${dateVal} ${timeVal}`);
            startDateStr = !isNaN(parsed.getTime()) ? parsed.toISOString() : new Date(`${dateVal}T10:00:00Z`).toISOString();
          } catch {
            startDateStr = new Date(`${dateVal}T10:00:00Z`).toISOString();
          }
        }

        await api.sports.updateEvent(id, {
          ...(updates.title !== undefined ? { title: updates.title } : {}),
          ...(updates.description !== undefined ? { description: updates.description } : {}),
          ...(updates.venue !== undefined ? { venue: updates.venue } : {}),
          ...(updates.organizer !== undefined ? { sportType: updates.organizer } : {}),
          ...(updates.audience !== undefined ? { ageCategory: updates.audience } : {}),
          ...(updates.capacity !== undefined ? { maxParticipants: updates.capacity } : {}),
          ...(startDateStr ? { startDate: startDateStr } : {}),
        });

        await syncSportsCalendarEvents(setEvents);
        addToast({ type: 'success', title: 'Event Updated', message: 'Event details saved to database.' });
        return;
      }

      setEvents((prev) =>
        prev.map((event) => event.id === id ? { ...event, ...updates } : event)
      );
      addToast({ type: 'success', title: 'Event Updated', message: 'Event details saved successfully.' });
    } catch (err: unknown) {
      console.error('Failed to update event:', err);
      addToast({ type: 'error', title: 'Update Failed', message: err instanceof Error ? err.message : 'Unable to update event' });
    }
  };

  const deleteEvent = async (id: string) => {
    try {
      if (authToken && !id.startsWith('evt_')) {
        await api.sports.deleteEvent(id);
        await syncSportsCalendarEvents(setEvents);
        addToast({ type: 'success', title: 'Event Deleted', message: 'Event removed from campus calendar.' });
        return;
      }

      setEvents((prev) => prev.filter((event) => event.id !== id));
      addToast({ type: 'info', title: 'Event Deleted', message: 'Event removed successfully.' });
    } catch (err: unknown) {
      console.error('Failed to delete event:', err);
      addToast({ type: 'error', title: 'Delete Failed', message: err instanceof Error ? err.message : 'Unable to delete event' });
    }
  };

  // Sports Match Result
  const recordMatchResult = async (
    fixtureId: string,
    homeScore: string,
    awayScore: string,
    outcome: string
  ) => {
    try {
      await api.sports.recordFixtureResult(fixtureId, { homeScore, awayScore, outcome });
      await fetchSportsOperations(true);
      addToast({
        type: 'success',
        title: 'Match Result Recorded & Published',
        message: 'Standings have been recalculated from saved match results.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Record Match Result', message });
      throw error;
    }
  };

  // Tournament Management
  const createTournament = async (tr: Partial<Tournament>) => {
    const startDate = tr.startDate || new Date().toISOString().substring(0, 10);
    try {
      const created = await api.sports.createTournament({
        name: tr.name || '',
        sportName: tr.sportName || '',
        category: tr.category || 'Open',
        format: tr.format || 'knockout',
        startDate,
        endDate: tr.endDate || startDate,
        venue: tr.venue || '',
        organizer: tr.organizer || '',
        participatingTeams: tr.participatingTeams || [],
        status: tr.status || 'upcoming',
        trophyTitle: tr.trophyTitle || '',
        description: tr.description || '',
        rules: tr.rules || null,
        currentRound: tr.currentRound || null,
        winPoints: tr.winPoints ?? 2,
        drawPoints: tr.drawPoints ?? 1,
        lossPoints: tr.lossPoints ?? 0,
      });
      setTournaments((prev) => [{
        ...created,
        sportId: created.sportName,
        format: created.format as Tournament['format'],
        startDate: created.startDate.substring(0, 10),
        endDate: created.endDate.substring(0, 10),
        status: created.status as Tournament['status'],
        rules: created.rules || undefined,
        currentRound: created.currentRound || undefined,
        champion: created.champion || undefined,
        runnerUp: created.runnerUp || undefined,
      }, ...prev]);
      addToast({
        type: 'success',
        title: 'Tournament Created',
        message: `${created.name} has been saved.`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Create Tournament', message });
    }
  };

  const updateTournament = async (id: string, updates: Partial<Tournament>) => {
    try {
      await api.sports.updateTournament(id, updates);
      await fetchSportsOperations(true);
      addToast({ type: 'success', title: 'Tournament Updated', message: 'Tournament changes were saved.' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Update Tournament', message });
    }
  };

  const deleteTournament = async (id: string) => {
    try {
      await api.sports.deleteTournament(id);
      setTournaments((prev) => prev.filter((t) => t.id !== id));
      addToast({ type: 'success', title: 'Tournament Deleted', message: 'Tournament was removed.' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Delete Tournament', message });
    }
  };

  const createFixture = async (fx: Partial<Fixture>) => {
    try {
      const created = await api.sports.createFixture({
        tournamentId: fx.tournamentId || null,
        homeTeamId: fx.homeTeamId || null,
        awayTeamId: fx.awayTeamId || null,
        sportName: fx.sportName || '',
        homeTeam: fx.homeTeam || '',
        awayTeam: fx.awayTeam || '',
        date: fx.date || new Date().toISOString().substring(0, 10),
        time: fx.time || '',
        venue: fx.venue || '',
        competitionName: fx.competitionName || '',
        status: 'scheduled',
      });
      setFixtures((prev) => [{
        id: created.id,
        teamId: '',
        tournamentId: created.tournamentId,
        homeTeamId: created.homeTeamId,
        awayTeamId: created.awayTeamId,
        sportName: created.sportName,
        homeTeam: created.homeTeam,
        awayTeam: created.awayTeam,
        date: created.date.substring(0, 10),
        time: created.time,
        venue: created.venue,
        competitionName: created.competitionName,
        status: 'scheduled',
      }, ...prev]);
      addToast({
        type: 'success',
        title: 'Match Fixture Scheduled',
        message: `${created.homeTeam} vs ${created.awayTeam} was saved.`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Schedule Fixture', message });
      throw error;
    }
  };

  const updateFixture = async (id: string, updates: Partial<Fixture>) => {
    try {
      const status = updates.status
        ? ({
          scheduled: 'UPCOMING',
          in_progress: 'LIVE',
          completed: 'COMPLETED',
          cancelled: 'CANCELLED',
        } as const)[updates.status]
        : undefined;
      await api.sports.updateFixture(id, {
        ...(updates.tournamentId !== undefined ? { tournamentId: updates.tournamentId } : {}),
        ...(updates.homeTeamId !== undefined ? { homeTeamId: updates.homeTeamId } : {}),
        ...(updates.awayTeamId !== undefined ? { awayTeamId: updates.awayTeamId } : {}),
        ...(updates.sportName !== undefined ? { sportName: updates.sportName } : {}),
        ...(updates.homeTeam !== undefined ? { homeTeam: updates.homeTeam } : {}),
        ...(updates.awayTeam !== undefined ? { awayTeam: updates.awayTeam } : {}),
        ...(updates.date !== undefined ? { date: updates.date } : {}),
        ...(updates.time !== undefined ? { time: updates.time } : {}),
        ...(updates.venue !== undefined ? { venue: updates.venue } : {}),
        ...(updates.competitionName !== undefined ? { competitionName: updates.competitionName } : {}),
        ...(status ? { status } : {}),
      });
      await fetchSportsOperations(true);
      addToast({ type: 'success', title: 'Fixture Updated', message: 'Fixture changes were saved.' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Update Fixture', message });
      throw error;
    }
  };

  const deleteFixture = async (id: string) => {
    try {
      await api.sports.deleteFixture(id);
      setFixtures((prev) => prev.filter((f) => f.id !== id));
      addToast({
        type: 'info',
        title: 'Fixture Deleted',
        message: 'The match fixture has been cancelled and removed.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Delete Fixture', message });
    }
  };

  const createSportsTeam = async (team: Omit<SportsTeamRecord, 'id' | 'playersCount'>) => {
    try {
      await api.sports.createTeam(team);
      await fetchSportsOperations(true);
      addToast({
        type: 'success',
        title: 'Team Squad Created',
        message: `${team.name} has been added to ${team.sportName}.`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Create Team', message });
    }
  };

  const updateSportsTeam = async (id: string, updates: Partial<Omit<SportsTeamRecord, 'id'>>) => {
    try {
      await api.sports.updateTeam(id, updates);
      await fetchSportsOperations(true);
      addToast({
        type: 'success',
        title: 'Team Squad Updated',
        message: 'Team squad details were successfully saved.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Update Team', message });
    }
  };

  const deleteSportsTeam = async (id: string) => {
    try {
      await api.sports.deleteTeam(id);
      await fetchSportsOperations(true);
      addToast({
        type: 'info',
        title: 'Team Squad Removed',
        message: 'Team squad has been deleted.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Unable to Delete Team', message });
    }
  };

  const verifySportsRegistration = async (
    registrationNumber: string,
    mobile: string,
  ): Promise<SportsRegistration[]> => {
    try {
      return await api.sports.verifyRegistration(registrationNumber, mobile);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
      addToast({ type: 'error', title: 'Lookup Failed', message });
      return [];
    }
  };

  const createAssignment = async (asg: Partial<Assignment>, attachmentFile?: File) => {
    const targetCourse = courses.find((c) => c.id === asg.courseId);
    const resolvedSubjectName = asg.subjectName || targetCourse?.title || 'Coursework';

    const tempId = `asg_${Date.now()}`;
    const newAsg: Assignment = {
      id: tempId,
      courseId: asg.courseId || targetCourse?.id || '',
      subjectName: resolvedSubjectName,
      title: asg.title || 'New Assignment',
      instructions: asg.instructions || 'Follow problem set guidelines.',
      topicName: asg.topicName || 'General Topic',
      maxMarks: asg.maxMarks || 100,
      dueDate: asg.dueDate || '',
      status: 'published',
      attachmentName: asg.attachmentName,
      submissionsCount: 0,
      pendingReviewCount: 0
    };
    setAssignments((prev) => [newAsg, ...prev]);
    addToast({
      type: 'success',
      title: 'Assignment Created & Published',
      message: `New assignment for "${resolvedSubjectName}" published successfully.`
    });

    try {
      const res = await api.assignments.create({
        title: newAsg.title,
        instructions: newAsg.instructions,
        courseId: asg.courseId,
        subjectName: resolvedSubjectName,
        topicName: newAsg.topicName,
        dueDate: newAsg.dueDate,
        maxMarks: newAsg.maxMarks,
        attachmentName: newAsg.attachmentName,
      });
      if (res && res.success && res.data) {
        let attachmentUrl: string | undefined;
        let attachmentName = newAsg.attachmentName;
        if (attachmentFile) {
          const uploaded = await api.assignments.uploadAttachment(res.data.id, attachmentFile);
          attachmentUrl = uploaded.data?.attachmentUrl;
          attachmentName = uploaded.data?.attachmentName || attachmentFile.name;
        }
        setAssignments((prev) =>
          prev.map((a) => (a.id === tempId ? { ...a, id: res.data.id, attachmentUrl, attachmentName } : a))
        );
      }
    } catch (err) {
      console.warn('Backend assignment sync skipped:', err);
    }
  };

  const updateAssignment = async (id: string, updates: Partial<Assignment>, attachmentFile?: File) => {
    setAssignments((prev) =>
      prev.map((a) => {
        if (a.id !== id) return a;
        const targetCourse = updates.courseId ? courses.find((c) => c.id === updates.courseId) : undefined;
        return {
          ...a,
          ...updates,
          subjectName: updates.subjectName || targetCourse?.title || a.subjectName,
        };
      })
    );
    addToast({
      type: 'success',
      title: 'Assignment Updated!',
      message: 'Assignment details and attachments saved successfully.'
    });

    try {
      const { attachmentName: _attachmentName, ...apiUpdates } = updates;
      await api.assignments.update(id, apiUpdates);
      if (attachmentFile) {
        const uploaded = await api.assignments.uploadAttachment(id, attachmentFile);
        setAssignments((prev) => prev.map((a) => a.id === id ? { ...a, attachmentUrl: uploaded.data?.attachmentUrl, attachmentName: uploaded.data?.attachmentName || attachmentFile.name } : a));
      }
    } catch (err) {
      console.warn('Backend assignment update skipped:', err);
    }
  };

  const deleteAssignment = async (id: string) => {
    setAssignments((prev) => prev.filter((a) => a.id !== id));
    addToast({
      type: 'info',
      title: 'Assignment Removed',
      message: 'Assignment deleted successfully.'
    });

    try {
      await api.assignments.delete(id);
    } catch (err) {
      console.warn('Backend assignment delete skipped:', err);
    }
  };

  const createSchool = (sch: Partial<School>) => {
    const newSch: School = {
      id: `sch_${Date.now()}`,
      name: sch.name || 'New College',
      code: sch.code || 'COL-001',
      district: sch.district || 'Colombo',
      province: sch.province || 'Western',
      principal: sch.principal || 'Principal',
      studentCount: sch.studentCount || 500,
      teacherCount: sch.teacherCount || 35
    };
    setSchools((prev) => [...prev, newSch]);
    addToast({ type: 'success', title: 'School Registered Successfully!' });
  };

  const createClass = async (cls: Partial<SchoolClass>) => {
    try {
      const newCls = await api.admin.createClass(cls);
      if (newCls) {
        setClasses((prev) => [newCls, ...prev.filter((c) => c.id !== newCls.id)]);
      }
      addToast({ type: 'success', title: 'Class Created Successfully!', message: `"${cls.name || 'New Class'}" saved to cloud database.` });
    } catch (error: unknown) {
      console.error('Error creating class:', error);
      const fallbackCls: SchoolClass = {
        id: `cls_${Date.now()}`,
        name: cls.name || 'New Class',
        gradeId: cls.gradeId || 'grd_12',
        gradeName: cls.gradeName || 'Grade 12',
        classTeacherId: cls.classTeacherId || 'usr_teacher_01',
        classTeacherName: cls.classTeacherName || 'Class Teacher',
        studentCount: cls.studentCount || 35
      };
      setClasses((prev) => [fallbackCls, ...prev]);
      addToast({ type: 'success', title: 'Class Created (Offline)', message: fallbackCls.name });
    }
  };

  const updateClass = async (id: string, updates: Partial<SchoolClass>) => {
    try {
      const updated = await api.admin.updateClass(id, updates);
      setClasses((prev) => prev.map((c) => (c.id === id ? { ...c, ...updated } : c)));
      addToast({ type: 'success', title: 'Class Updated Successfully!' });
    } catch (error: unknown) {
      console.error('Error updating class:', error);
      setClasses((prev) => prev.map((c) => (c.id === id ? { ...c, ...updates } : c)));
      addToast({ type: 'success', title: 'Class Updated (Local)' });
    }
  };

  const deleteClass = async (id: string) => {
    try {
      await api.admin.deleteClass(id);
      setClasses((prev) => prev.filter((c) => c.id !== id));
      addToast({ type: 'info', title: 'Class Removed Successfully' });
    } catch (error: unknown) {
      console.error('Error deleting class:', error);
      setClasses((prev) => prev.filter((c) => c.id !== id));
      addToast({ type: 'info', title: 'Class Removed (Local)' });
    }
  };

  const createSubject = async (sub: Partial<Subject>) => {
    try {
      const newSub = await api.admin.createSubject(sub);
      if (newSub) {
        setSubjects((prev) => [newSub, ...prev.filter((s) => s.id !== newSub.id)]);
      }
      addToast({ type: 'success', title: 'Subject Added to Curriculum!', message: `"${sub.name}" saved to cloud database.` });
    } catch (error: unknown) {
      console.error('Error creating subject:', error);
      const fallbackSub: Subject = {
        id: `sub_${Date.now()}`,
        name: sub.name || 'New Subject',
        code: sub.code || 'SUB-01',
        gradeId: sub.gradeId || 'grd_12',
        gradeName: sub.gradeName || 'Grade 12',
        color: sub.color || 'from-blue-600 to-indigo-700'
      };
      setSubjects((prev) => [fallbackSub, ...prev]);
      addToast({ type: 'success', title: 'Subject Added (Offline)' });
    }
  };

  const updateSubject = async (id: string, updates: Partial<Subject>) => {
    try {
      const updated = await api.admin.updateSubject(id, updates);
      setSubjects((prev) =>
        prev.map((s) => (s.id === id ? { ...s, ...updated } : s))
      );
      addToast({ type: 'success', title: 'Subject Details Updated Successfully!' });
    } catch (error: unknown) {
      console.error('Error updating subject:', error);
      setSubjects((prev) =>
        prev.map((s) => (s.id === id ? { ...s, ...updates } : s))
      );
      addToast({ type: 'success', title: 'Subject Details Updated (Local)' });
    }
  };

  const deleteSubject = async (id: string) => {
    try {
      await api.admin.deleteSubject(id);
      setSubjects((prev) => prev.filter((s) => s.id !== id));
      addToast({ type: 'info', title: 'Subject Removed from Curriculum' });
    } catch (error: unknown) {
      console.error('Error deleting subject:', error);
      setSubjects((prev) => prev.filter((s) => s.id !== id));
      addToast({ type: 'info', title: 'Subject Removed (Local)' });
    }
  };

  const createEvent = async (evt: Partial<SchoolEvent>) => {
    try {
      const dateVal = evt.date || new Date().toISOString().slice(0, 10);
      const timeVal = evt.time || '09:00 AM';
      let startDateStr = new Date(`${dateVal}T10:00:00Z`).toISOString();
      try {
        const parsed = new Date(`${dateVal} ${timeVal}`);
        if (!isNaN(parsed.getTime())) {
          startDateStr = parsed.toISOString();
        }
      } catch {
        // fallback
      }

      if (authToken) {
        await api.sports.createEvent({
          title: evt.title || 'New School Event',
          description: evt.description || '',
          venue: evt.venue || 'College Auditorium',
          sportType: evt.organizer || 'Event Committee',
          ageCategory: evt.audience || 'all',
          maxParticipants: evt.capacity || 500,
          startDate: startDateStr,
          fee: 0,
          isTeamSport: false,
        });
        await syncSportsCalendarEvents(setEvents);
        addToast({ type: 'success', title: 'Event Created Successfully!' });
        return;
      }

      const newEvt: SchoolEvent = {
        id: `evt_${Date.now()}`,
        title: evt.title || 'New School Event',
        description: evt.description || 'Event description and activities.',
        date: evt.date || '2026-11-10',
        time: evt.time || '09:00 AM - 02:00 PM',
        venue: evt.venue || 'College Auditorium',
        organizer: evt.organizer || 'Event Committee',
        capacity: evt.capacity || 500,
        registeredCount: 0,
        audience: evt.audience || 'all',
        status: 'published'
      };
      setEvents((prev) => [newEvt, ...prev]);
      addToast({ type: 'success', title: 'Event Created Successfully!' });
    } catch (err: unknown) {
      console.error('Failed to create event:', err);
      addToast({ type: 'error', title: 'Create Failed', message: err instanceof Error ? err.message : 'Unable to create event' });
    }
  };

  const syncCourseSyllabus = async (courseId: string, updatedCourses?: Course[]) => {
    try {
      const courseList = updatedCourses || courses;
      const target = courseList.find((c) => c.id === courseId);
      if (!target) return;

      if (!courseId.startsWith("crs_")) {
        // Safety guard: never overwrite DB syllabus from an unhydrated list course record
        if (!target.syllabusLoaded) {
          console.warn(`Blocked syllabus sync for unhydrated course ${courseId} to prevent data loss.`);
          return;
        }
        await api.courses.update(courseId, { syllabus: { units: target.units } });
      } else {
        const existing = courseList.find(
          (c) => !c.id.startsWith("crs_") && (c.title === target.title || c.code === target.code)
        );
        if (existing) {
          await api.courses.update(existing.id, { syllabus: { units: target.units } });
        } else {
          const res = await api.courses.create({
            title: target.title,
            code: target.code || `CRS-${Date.now().toString().slice(-4)}`,
            description: `A/L Curriculum Batch for ${target.title}`
          });
          if (res.success && res.data) {
            await api.courses.update(res.data.id, { syllabus: { units: target.units } });
            setCourses((prev) =>
              prev.map((c) => (c.id === courseId ? { ...c, id: res.data.id } : c))
            );
          }
        }
      }
    } catch (e) {
      console.warn("Could not sync syllabus to server:", e);
    }
  };

  const createUnit = (courseId: string, unitTitle: string): string => {
    const newUnitId = `unt_${Date.now()}`;
    const newTopicId = `top_${Date.now()}`;
    setCourses((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== courseId) return c;
        const newUnit: SyllabusUnit = {
          id: newUnitId,
          subjectId: c.subjectId,
          title: unitTitle,
          order: c.units.length + 1,
          topics: [
            {
              id: newTopicId,
              unitId: newUnitId,
              title: 'Topic 1: Overview & Foundation',
              description: '',
              order: 1,
              lessons: []
            }
          ]
        };
        return {
          ...c,
          units: [...c.units, newUnit]
        };
      });
      syncCourseSyllabus(courseId, updated);
      return updated;
    });
    addToast({
      type: 'success',
      title: 'Unit Added to Syllabus!',
      message: `"${unitTitle}" created successfully.`
    });
    return newUnitId;
  };

  const updateUnit = (courseId: string, unitId: string, updates: { title?: string; order?: number }) => {
    setCourses((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== courseId) return c;
        return {
          ...c,
          units: c.units.map((u) => {
            if (u.id !== unitId) return u;
            return {
              ...u,
              ...(updates.title !== undefined ? { title: updates.title } : {}),
              ...(updates.order !== undefined ? { order: updates.order } : {})
            };
          })
        };
      });
      syncCourseSyllabus(courseId, updated);
      return updated;
    });
    addToast({
      type: 'success',
      title: 'Unit Updated!',
      message: 'Unit details saved successfully.'
    });
  };

  const createTopic = (courseId: string, unitId: string, topicTitle: string, description?: string): string => {
    const newTopicId = `top_${Date.now()}`;
    setCourses((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== courseId) return c;
        return {
          ...c,
          units: c.units.map((u) => {
            if (u.id !== unitId) return u;
            const newTopic: Topic = {
              id: newTopicId,
              unitId: u.id,
              title: topicTitle,
              description: description || '',
              order: u.topics.length + 1,
              lessons: []
            };
            return {
              ...u,
              topics: [...u.topics, newTopic]
            };
          })
        };
      });
      syncCourseSyllabus(courseId, updated);
      return updated;
    });
    addToast({
      type: 'success',
      title: 'Topic Added to Unit!',
      message: `"${topicTitle}" created successfully.`
    });
    return newTopicId;
  };

  const updateTopic = (courseId: string, unitId: string, topicId: string, updates: { title?: string; description?: string }) => {
    setCourses((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== courseId) return c;
        return {
          ...c,
          units: c.units.map((u) => {
            if (u.id !== unitId) return u;
            return {
              ...u,
              topics: u.topics.map((t) => {
                if (t.id !== topicId) return t;
                return {
                  ...t,
                  ...(updates.title !== undefined ? { title: updates.title } : {}),
                  ...(updates.description !== undefined ? { description: updates.description } : {})
                };
              })
            };
          })
        };
      });
      syncCourseSyllabus(courseId, updated);
      return updated;
    });
    addToast({
      type: 'success',
      title: 'Topic Updated!',
      message: 'Topic details saved successfully.'
    });
  };

  const deleteUnit = (courseId: string, unitId: string) => {
    setCourses((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== courseId) return c;
        const targetUnit = c.units.find((u) => u.id === unitId);
        let removedLessons = 0;
        targetUnit?.topics.forEach((t) => {
          removedLessons += t.lessons.length;
        });
        return {
          ...c,
          totalLessons: Math.max(0, c.totalLessons - removedLessons),
          units: c.units.filter((u) => u.id !== unitId)
        };
      });
      syncCourseSyllabus(courseId, updated);
      return updated;
    });
    addToast({
      type: 'info',
      title: 'Unit Removed',
      message: 'Unit deleted from syllabus.'
    });
  };

  const deleteTopic = (courseId: string, unitId: string, topicId: string) => {
    setCourses((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== courseId) return c;
        return {
          ...c,
          units: c.units.map((u) => {
            if (u.id !== unitId) return u;
            return {
              ...u,
              topics: u.topics.filter((t) => t.id !== topicId)
            };
          })
        };
      });
      syncCourseSyllabus(courseId, updated);
      return updated;
    });
    addToast({
      type: 'info',
      title: 'Topic Removed',
      message: 'Topic deleted from unit.'
    });
  };

  const createLesson = (courseId: string, unitId: string, topicId: string, lesson: Partial<Lesson>) => {
    setCourses((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== courseId) return c;
        return {
          ...c,
          totalLessons: c.totalLessons + 1,
          units: c.units.map((u) => {
            if (u.id !== unitId) return u;
            return {
              ...u,
              topics: u.topics.map((t) => {
                if (t.id !== topicId) return t;
                const newLes: Lesson = {
                  id: `les_${Date.now()}`,
                  topicId: t.id,
                  title: lesson.title || 'New Lesson',
                  description: lesson.description || '',
                  order: t.lessons.length + 1,
                  status: lesson.status || 'published',
                  contentType: lesson.contentType || 'rich_text',
                  contentBody: lesson.contentBody || 'Lecture content and study notes.',
                  videoUrl: lesson.videoUrl,
                  slidesCount: lesson.slidesCount || 5,
                  attachments: lesson.attachments || [],
                  completedByStudentIds: []
                };
                return {
                  ...t,
                  lessons: [...t.lessons, newLes]
                };
              })
            };
          })
        };
      });
      syncCourseSyllabus(courseId, updated);
      return updated;
    });
    addToast({
      type: 'success',
      title: 'Lesson Added to Syllabus!',
      message: 'Lesson is now available to students.'
    });
  };

  const updateLesson = (
    courseId: string,
    unitId: string,
    topicId: string,
    lessonId: string,
    updates: Partial<Lesson>,
    newUnitId?: string,
    newTopicId?: string
  ) => {
    setCourses((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== courseId) return c;

        const destUnitId = newUnitId || unitId;
        const destTopicId = newTopicId || topicId;

        // If moving to another unit or topic
        if (destUnitId !== unitId || destTopicId !== topicId) {
          let movingLesson: Lesson | null = null;
          const unitsAfterRemoval = c.units.map((u) => {
            if (u.id !== unitId) return u;
            return {
              ...u,
              topics: u.topics.map((t) => {
                if (t.id !== topicId) return t;
                const found = t.lessons.find((l) => l.id === lessonId);
                if (found) {
                  movingLesson = { ...found, ...updates, topicId: destTopicId };
                }
                return {
                  ...t,
                  lessons: t.lessons.filter((l) => l.id !== lessonId)
                };
              })
            };
          });

          if (!movingLesson) return c;

          return {
            ...c,
            units: unitsAfterRemoval.map((u) => {
              if (u.id !== destUnitId) return u;
              return {
                ...u,
                topics: u.topics.map((t) => {
                  if (t.id !== destTopicId) return t;
                  return {
                    ...t,
                    lessons: [...t.lessons, movingLesson!]
                  };
                })
              };
            })
          };
        }

        // Normal in-place update
        return {
          ...c,
          units: c.units.map((u) => {
            if (u.id !== unitId) return u;
            return {
              ...u,
              topics: u.topics.map((t) => {
                if (t.id !== topicId) return t;
                return {
                  ...t,
                  lessons: t.lessons.map((l) => (l.id === lessonId ? { ...l, ...updates } : l))
                };
              })
            };
          })
        };
      });
      syncCourseSyllabus(courseId, updated);
      return updated;
    });
    addToast({
      type: 'success',
      title: 'Lesson Updated!',
      message: 'Lesson details saved successfully.'
    });
  };

  const deleteLesson = (courseId: string, unitId: string, topicId: string, lessonId: string) => {
    setCourses((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== courseId) return c;
        return {
          ...c,
          totalLessons: Math.max(0, c.totalLessons - 1),
          units: c.units.map((u) => {
            if (u.id !== unitId) return u;
            return {
              ...u,
              topics: u.topics.map((t) => {
                if (t.id !== topicId) return t;
                return {
                  ...t,
                  lessons: t.lessons.filter((l) => l.id !== lessonId)
                };
              })
            };
          })
        };
      });
      syncCourseSyllabus(courseId, updated);
      return updated;
    });
    addToast({
      type: 'info',
      title: 'Lesson Removed',
      message: 'Lesson deleted from topic.'
    });
  };

  const createAnnouncement = async (ann: Partial<Announcement>) => {
    try {
      const res = await api.announcements.create({
        title: ann.title || 'Official Announcement',
        message: ann.message || '',
        targetAudience: ann.targetAudience || 'Platform-Wide (Everyone)',
        priority: ann.priority || 'normal',
        authorName: ann.authorName,
        authorRole: ann.authorRole,
      });
      if (res.success && res.data) {
        setAnnouncements((prev) => [res.data, ...prev]);
        addToast({
          type: 'success',
          title: 'Announcement Published!',
          message: 'Notice has been dispatched and saved to cloud database.'
        });
        return;
      }
    } catch (err) {
      console.warn('Failed to save announcement in backend, falling back to local:', err);
    }

    const newAnn: Announcement = {
      id: `ann_${Date.now()}`,
      title: ann.title || 'Official Announcement',
      message: ann.message || '',
      publishedAt: 'Just now',
      authorName: currentUser.name,
      authorRole: currentUser.role === 'teacher' ? 'Tutor' : 'Principal',
      targetAudience: ann.targetAudience || 'All Students',
      priority: ann.priority || 'normal'
    };
    setAnnouncements((prev) => [newAnn, ...prev]);
    addToast({
      type: 'success',
      title: 'Announcement Published!',
      message: 'Notice has been dispatched to target audience.'
    });
  };

  const updateAnnouncement = async (id: string, updates: Partial<Omit<Announcement, 'id'>>) => {
    try {
      await api.announcements.update(id, updates);
    } catch (err) {
      console.warn('Failed to update announcement in backend:', err);
    }
    setAnnouncements((prev) =>
      prev.map((announcement) => announcement.id === id ? { ...announcement, ...updates } : announcement)
    );
    addToast({ type: 'success', title: 'Announcement Updated', message: 'Announcement details saved successfully.' });
  };

  const deleteAnnouncement = async (id: string) => {
    try {
      await api.announcements.delete(id);
    } catch (err) {
      console.warn('Failed to delete announcement in backend:', err);
    }
    setAnnouncements((prev) => prev.filter((announcement) => announcement.id !== id));
    addToast({ type: 'success', title: 'Announcement Removed', message: 'Announcement has been removed from database.' });
  };

  const toggleSaveResource = (id: string) => {
    const isSaved = savedResourceIds.includes(id);
    if (isSaved) {
      setSavedResourceIds((prev) => prev.filter((rId) => rId !== id));
      addToast({
        type: 'info',
        title: 'Removed from Saved Resources',
        message: 'Item has been removed from your saved shelf.'
      });
    } else {
      setSavedResourceIds((prev) => [...prev, id]);
      addToast({
        type: 'success',
        title: 'Saved to My Resources!',
        message: 'Item has been bookmarked to your personal library shelf.'
      });
    }

    // Persist bookmark to PostgreSQL Database
    if (authToken) {
      api.resources.toggleSave(id).catch((err) => {
        console.warn('Could not persist resource bookmark to database:', err);
      });
    }
  };

  const createLibraryResource = (resource: Partial<LibraryResource>) => {
    const isBook = resource.resourceType === 'book';
    const isPastPaper = resource.resourceType === 'past_paper';
    const tempId = resource.id || `lib_${Date.now()}`;
    const newRes: LibraryResource = {
      id: tempId,
      title: resource.title || 'Untitled Resource',
      resourceType: resource.resourceType || 'tute',
      subject: resource.subject || 'General',
      author: resource.author || currentUser.name,
      teacherId: resource.teacherId || currentUser.id,
      isOwner: true,
      description: resource.description || 'Comprehensive learning resource uploaded for student study and curriculum preparation.',
      topic: resource.topic || (isBook ? undefined : 'General Module'),
      category: resource.category || (isPastPaper ? 'Past Papers & Model Exams' : 'Advanced Level'),
      coverImage: resource.coverImage || (isBook
        ? 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=600&auto=format&fit=crop&q=80'
        : isPastPaper
          ? 'https://images.unsplash.com/photo-1635070041078-e363dbe005cb?w=600&auto=format&fit=crop&q=80'
          : 'https://images.unsplash.com/photo-1588072432836-e10032774350?w=600&auto=format&fit=crop&q=80'),
      fileType: resource.fileType || 'PDF',
      fileSize: resource.fileSize || '4.2 MB',
      pageCount: resource.pageCount,
      fileUrl: resource.fileUrl,
      fileName: resource.fileName,
      uploadedDate: resource.uploadedDate || new Date().toISOString().split('T')[0],
      status: resource.status || 'published',
      visibility: resource.visibility || 'public',
      packageId: resource.packageId,
      packageName: resource.packageName,
      packagePrice: resource.packagePrice,
      isLocked: false,
      year: resource.year,
      medium: resource.medium,
      examType: resource.examType,
      paperPart: resource.paperPart,
      hasMarkingScheme: resource.hasMarkingScheme,
      markingSchemeUrl: resource.markingSchemeUrl,
      markingSchemePages: resource.markingSchemePages,
      markingSchemeNotes: resource.markingSchemeNotes,
      timeAllowedMinutes: resource.timeAllowedMinutes,
      allowDownload: resource.allowDownload !== false,
      downloadsCount: 0,
      viewsCount: 1,
      rating: 5.0,
      featured: false,
      tableOfContents: resource.tableOfContents || [
        { title: 'Section 1: Core Fundamentals & Principles', page: 1 },
        { title: 'Section 2: Practical Exercises & Derivations', page: 8 },
        { title: 'Section 3: Model Questions & Review', page: 15 }
      ],
      keyHighlights: resource.keyHighlights || [
        'Curriculum-aligned reference material for academic excellence',
        'Model step-by-step solutions and structured formulas',
        'Verified by certified faculty members'
      ],
      sampleContent: resource.sampleContent || [
        {
          chapterTitle: 'Section 1: Core Fundamentals & Principles',
          pageNumber: 1,
          text: resource.description || 'This educational resource contains core theoretical explanations, verified worked examples, and comprehensive review guidelines designed to reinforce conceptual understanding.'
        }
      ]
    };

    setLibraryResources((prev) => [newRes, ...prev]);
    addToast({
      type: 'success',
      title: newRes.status === 'published' ? 'Resource Published!' : 'Draft Saved!',
      message: `"${newRes.title}" is now added (${newRes.visibility === 'subscribers_only' ? '🔒 Subscribers Only' : '🌐 Public'}).`
    });

    // Asynchronous backend sync
    api.resources
      .create({
        title: newRes.title,
        description: newRes.description,
        resourceType: newRes.resourceType,
        subject: newRes.subject,
        topic: newRes.topic,
        category: newRes.category,
        year: newRes.year,
        medium: newRes.medium,
        examType: newRes.examType,
        paperPart: newRes.paperPart,
        fileType: newRes.fileType,
        fileSize: newRes.fileSize,
        fileUrl: newRes.fileUrl,
        fileName: newRes.fileName,
        coverImage: newRes.coverImage,
        hasMarkingScheme: newRes.hasMarkingScheme,
        markingSchemeNotes: newRes.markingSchemeNotes,
        timeAllowedMinutes: newRes.timeAllowedMinutes,
        visibility: newRes.visibility === 'subscribers_only' || newRes.visibility === 'private' ? 'SUBSCRIBERS_ONLY' : 'PUBLIC',
        packageId: newRes.packageId,
        status: newRes.status,
        allowDownload: newRes.allowDownload
      })
      .then((backendRes) => {
        if (backendRes.success && backendRes.data?.id) {
          setLibraryResources((prev) =>
            prev.map((r) => (r.id === tempId ? { ...r, id: backendRes.data.id } : r))
          );
        }
      })
      .catch((err) => {
        console.warn('Backend sync for created resource skipped or failed:', err?.message);
      });
  };

  const updateLibraryResource = (id: string, updates: Partial<LibraryResource>) => {
    setLibraryResources((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...updates } : item))
    );
    addToast({
      type: 'info',
      title: 'Resource Updated',
      message: 'Library resource information was successfully updated.'
    });

    // Asynchronous backend update sync
    api.resources
      .update(id, {
        ...updates,
        visibility:
          updates.visibility === 'subscribers_only' || updates.visibility === 'private'
            ? 'SUBSCRIBERS_ONLY'
            : updates.visibility === 'public'
              ? 'PUBLIC'
              : undefined
      })
      .catch((err) => {
        console.warn('Backend update sync skipped:', err?.message);
      });
  };

  const deleteLibraryResource = (id: string) => {
    const target = libraryResources.find((r) => r.id === id);
    setLibraryResources((prev) => prev.filter((r) => r.id !== id));
    setSavedResourceIds((prev) => prev.filter((rId) => rId !== id));
    addToast({
      type: 'warning',
      title: 'Resource Deleted',
      message: target ? `"${target.title}" was removed from the library.` : 'Resource removed.'
    });

    // Asynchronous backend deletion sync
    api.resources.delete(id).catch((err) => {
      console.warn('Backend delete sync skipped:', err?.message);
    });
  };

  const recordResourceView = (id: string) => {
    setLibraryResources((prev) =>
      prev.map((r) => (r.id === id ? { ...r, viewsCount: r.viewsCount + 1 } : r))
    );
    api.resources.recordView(id).catch(() => { });
  };

  const recordResourceDownload = (id: string) => {
    const target = libraryResources.find((r) => r.id === id);
    if (!target) return;
    if (!target.allowDownload) {
      addToast({
        type: 'warning',
        title: 'Download Restricted',
        message: 'This resource is protected and can only be read online.'
      });
      return;
    }
    setLibraryResources((prev) =>
      prev.map((r) => (r.id === id ? { ...r, downloadsCount: r.downloadsCount + 1 } : r))
    );
    addToast({
      type: 'success',
      title: 'Download Initiated',
      message: `Downloading "${target.title}" (${target.fileSize} · ${target.fileType}).`
    });
    api.resources.recordDownload(id).catch(() => { });
  };

  const refreshTeacherProfile = useCallback(async () => {
    const token = api.token.get();
    if (!token) return;
    const keyUserId = authUserId || 'teacher';
    try {
      // React Query fetchQuery automatically deduplicates concurrent/recent calls across all 6 call sites
      const res = await queryClient.fetchQuery({
        queryKey: queryKeys.teacherProfile(keyUserId),
        queryFn: ({ signal }) => api.teachers.getMyProfile(signal),
        staleTime: 60 * 1000,
      });
      if (res && res.success && res.data) {
        setTeacherProfile(res.data);
        if (res.data.user) {
          setAuthUser((prev: AppAuthUser | null) => {
            if (!prev) return prev;
            const u = res.data.user;
            const changed =
              (u.firstName !== undefined && u.firstName !== prev.firstName) ||
              (u.lastName !== undefined && u.lastName !== prev.lastName) ||
              (u.email !== undefined && u.email !== prev.email) ||
              (u.avatarUrl !== undefined && u.avatarUrl !== prev.avatarUrl);
            if (!changed) return prev;
            const merged: StoredUser = {
              ...prev,
              ...u,
            };
            api.user.set(merged);
            return merged;
          });
        }
      }
    } catch (err) {
      console.warn('Could not fetch teacher profile from API:', err);
    }
  }, [authUserId, queryClient, setTeacherProfile, setAuthUser]);

  const updateTeacherProfile = async (updates: Partial<TeacherProfileData>): Promise<boolean> => {
    try {
      if (updates.avatarUrl) {
        setAuthUser((prev: AppAuthUser | null) =>
          prev
            ? {
              ...prev,
              avatarUrl: updates.avatarUrl,
            }
            : prev
        );
      }
      setTeacherProfile((prev) => (prev ? { ...prev, ...updates } : (updates as TeacherProfileData)));
      const res = await api.teachers.updateMyProfile(updates);
      if (res && res.success && res.data) {
        setTeacherProfile((prev) =>
          prev
            ? {
              ...prev,
              ...res.data,
              packages: res.data.packages ?? prev.packages,
              stats: res.data.stats ?? prev.stats,
              user: res.data.user ?? prev.user,
            }
            : res.data
        );
        if (authUserId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.teacherProfile(authUserId) });
        }
        if (res.data.user) {
          setAuthUser((prev: AppAuthUser | null) => {
            if (!prev) return prev;
            const u = res.data.user;
            const changed =
              (u.firstName !== undefined && u.firstName !== prev.firstName) ||
              (u.lastName !== undefined && u.lastName !== prev.lastName) ||
              (u.email !== undefined && u.email !== prev.email) ||
              (u.avatarUrl !== undefined && u.avatarUrl !== prev.avatarUrl);
            if (!changed) return prev;
            const merged: StoredUser = {
              ...prev,
              ...u,
            };
            api.user.set(merged);
            return merged;
          });
        }
        addToast({
          type: 'success',
          title: 'Profile Saved',
          message: 'Your Tutor Studio Profile & Payout details have been updated.'
        });
        return true;
      } else {
        addToast({
          type: 'error',
          title: 'Save Failed',
          message: res?.error || 'Could not update profile. Please try again.'
        });
        return false;
      }
    } catch (err: unknown) {
      addToast({
        type: 'error',
        title: 'Error',
        message: err instanceof Error ? err.message : 'Network error while saving profile.'
      });
      return false;
    }
  };

  useEffect(() => {
    if (isSessionLoaded && authToken && currentRole === 'teacher') {
      void refreshTeacherProfile();
    }
  }, [isSessionLoaded, authToken, currentRole, refreshTeacherProfile]);

  const logoutUserRef = useRef(logoutUser);
  logoutUserRef.current = logoutUser;
  const stableLogoutUser = useCallback(() => logoutUserRef.current(), []);

  const authContextValue = useMemo<AppAuthContextType>(
    () => ({
      currentRole,
      setCurrentRole,
      currentUser,
      authUser,
      authToken,
      isSessionLoaded,
      isLanding,
      setIsLanding,
      landingPortal,
      setLandingPortal,
      updateAuthUser,
      logoutUser: stableLogoutUser,
    }),
    [
      currentRole,
      currentUser,
      authUser,
      authToken,
      isSessionLoaded,
      isLanding,
      landingPortal,
      updateAuthUser,
      stableLogoutUser,
    ]
  );

  const uiContextValue = useMemo<AppUIContextType>(
    () => ({
      locale,
      setLocale,
      theme,
      setTheme,
      deviceMode,
      setDeviceMode,
      currentView,
      setCurrentView,
      t,
      toasts,
      addToast,
      removeToast,
      isFeatureEnabled,
    }),
    [
      locale,
      setLocale,
      theme,
      deviceMode,
      currentView,
      t,
      toasts,
      addToast,
      removeToast,
      isFeatureEnabled,
    ]
  );

  const appContextValue = useMemo<AppContextType>(
    () => ({
      currentRole,
      setCurrentRole,
      currentUser,
      locale,
      setLocale,
      theme,
      setTheme,
      deviceMode,
      setDeviceMode,
      currentView,
      setCurrentView,
      isLanding,
      setIsLanding,
      isSessionLoaded,
      landingPortal,
      setLandingPortal,
      t,
      schools,
      grades,
      classes,
      timetable,
      fetchTimetable,
      subjects,
      courses,
      assignments,
      submissions,
      quizzes,
      sports,
      championshipSports,
      sportsEvents,
      sportsRegistrations,
      fetchSportsEvents,
      fetchMySportsRegistrations,
      fetchSportsOperations,
      registerForSport,
      submitChampionshipRegistration,
      updateChampionshipRegistrationStatus,
      createChampionshipSport,
      createChampionshipEvent,
      teams,
      fixtures,
      standings,
      standingsStatus,
      tournaments,
      events,
      announcements,
      libraryResources,
      savedResourceIds,
      selectedCourseId,
      setSelectedCourseId,
      selectedLessonId,
      setSelectedLessonId,
      selectedAssignmentId,
      setSelectedAssignmentId,
      selectedQuizId,
      setSelectedQuizId,
      markLessonComplete,
      submitAssignment,
      gradeSubmission,
      submitQuizAttempt,
      createQuiz,
      updateQuiz,
      deleteQuiz,
      fetchQuizzes,
      registerEvent,
      createTimetableEntry,
      updateTimetableEntry,
      deleteTimetableEntry,
      updateEvent,
      deleteEvent,
      recordMatchResult,
      createTournament,
      updateTournament,
      deleteTournament,
      createFixture,
      updateFixture,
      deleteFixture,
      createSportsTeam,
      updateSportsTeam,
      deleteSportsTeam,
      verifySportsRegistration,
      createAssignment,
      updateAssignment,
      deleteAssignment,
      createCourse,
      fetchCourses,
      loadCourseSyllabus,
      fetchAssignments,
      fetchSubmissions,
      syncCourseSyllabus,
      createUnit,
      updateUnit,
      createTopic,
      updateTopic,
      deleteUnit,
      deleteTopic,
      createLesson,
      updateLesson,
      deleteLesson,
      createAnnouncement,
      updateAnnouncement,
      deleteAnnouncement,
      createSchool,
      createClass,
      updateClass,
      deleteClass,
      createSubject,
      updateSubject,
      deleteSubject,
      fetchClasses,
      fetchSubjects,
      createEvent,
      toggleSaveResource,
      createLibraryResource,
      updateLibraryResource,
      deleteLibraryResource,
      recordResourceView,
      recordResourceDownload,
      fetchLibraryResources,
      fetchAnnouncements,
      readAnnouncementIds,
      markAnnouncementsRead,
      teacherProfile,
      updateTeacherProfile,
      refreshTeacherProfile,
      tenants,
      activeTenantId,
      activeTenant,
      setActiveTenantId,
      updateTenantFeature,
      applyTenantPreset,
      addTenant,
      updateTenant,
      deleteTenant,
      isFeatureEnabled,
      paymentSettings,
      updatePaymentSettings,
      toasts,
      addToast,
      removeToast,
      authUser,
      authToken,
      updateAuthUser,
      refreshSuperAdminAvatar,
      refreshMyTenant,
      loginUser,
      loginWithGoogle,
      registerUser,
      completeVerifiedSession,
      logoutUser: stableLogoutUser,
    }),
    // Only recompute provider value when actual state or memoized selectors/fetchers change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      currentRole,
      currentUser,
      locale,
      setLocale,
      theme,
      deviceMode,
      currentView,
      isLanding,
      isSessionLoaded,
      landingPortal,
      t,
      schools,
      grades,
      classes,
      timetable,
      fetchTimetable,
      subjects,
      courses,
      assignments,
      submissions,
      quizzes,
      sports,
      championshipSports,
      sportsEvents,
      sportsRegistrations,
      fetchSportsEvents,
      fetchMySportsRegistrations,
      fetchSportsOperations,
      teams,
      fixtures,
      standings,
      standingsStatus,
      tournaments,
      events,
      announcements,
      libraryResources,
      savedResourceIds,
      selectedCourseId,
      selectedLessonId,
      selectedAssignmentId,
      selectedQuizId,
      fetchCourses,
      loadCourseSyllabus,
      fetchAssignments,
      fetchSubmissions,
      fetchQuizzes,
      fetchClasses,
      fetchSubjects,
      fetchLibraryResources,
      fetchAnnouncements,
      readAnnouncementIds,
      markAnnouncementsRead,
      teacherProfile,
      refreshTeacherProfile,
      tenants,
      activeTenantId,
      activeTenant,
      isFeatureEnabled,
      paymentSettings,
      updatePaymentSettings,
      toasts,
      addToast,
      removeToast,
      authUser,
      authToken,
      updateAuthUser,
      refreshSuperAdminAvatar,
      refreshMyTenant,
      stableLogoutUser,
    ]
  );

  return (
    <AppAuthContext.Provider value={authContextValue}>
      <AppUIContext.Provider value={uiContextValue}>
        <AppContext.Provider value={appContextValue}>
          {children}
        </AppContext.Provider>
      </AppUIContext.Provider>
    </AppAuthContext.Provider>
  );
}

export function useAppAuth() {
  const context = useContext(AppAuthContext);
  if (!context) {
    throw new Error('useAppAuth must be used within an AppProvider');
  }
  return context;
}

export function useAppUI() {
  const context = useContext(AppUIContext);
  if (!context) {
    throw new Error('useAppUI must be used within an AppProvider');
  }
  return context;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
