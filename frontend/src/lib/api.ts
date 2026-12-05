import type {
  Course,
  Quiz,
  QuizAttemptRecord,
  QuizAttemptResult,
  StudentQuiz,
  SchoolClass,
  StaffInput,
  Subject,
  TeacherProfileData,
} from '@/types/lms';

/**
 * Resolves and validates the base API URL for the LMS frontend.
 * Enforces production safety by requiring an explicit HTTPS NEXT_PUBLIC_API_URL in production,
 * rejecting localhost and 127.0.0.1 without relying on console warnings, and validating URL structure via new URL().
 */
function resolveApiBaseUrl(): string {
  const isProduction = process.env.NODE_ENV === 'production';
  const configuredUrl = process.env.NEXT_PUBLIC_API_URL?.trim();

  // Local development / non-production fallback and validation
  if (!isProduction) {
    if (!configuredUrl) {
      return 'http://localhost:5000/api';
    }
    try {
      const parsed = new URL(configuredUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`Invalid protocol "${parsed.protocol}". Only "http:" and "https:" are allowed.`);
      }
      return configuredUrl;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`FATAL CONFIGURATION ERROR: Invalid NEXT_PUBLIC_API_URL ("${configuredUrl}"): ${msg}`);
    }
  }

  // Production mode: fail closed
  if (!configuredUrl) {
    // Allow local production testing / builds when explicit opt-in flag is provided
    if (process.env.ALLOW_LOCAL_PROD_BUILD === 'true') {
      return 'http://localhost:5000/api';
    }

    throw new Error(
      'FATAL CONFIGURATION ERROR: NEXT_PUBLIC_API_URL environment variable is required in production. ' +
      'Silent fallback to http://localhost:5000/api is strictly prohibited in production mode. ' +
      'Please configure NEXT_PUBLIC_API_URL to your production backend API endpoint.'
    );
  }

  // Validate URL format using new URL()
  let parsed: URL;
  try {
    parsed = new URL(configuredUrl);
  } catch {
    throw new Error(
      `FATAL CONFIGURATION ERROR: NEXT_PUBLIC_API_URL is not a valid URL: "${configuredUrl}".`
    );
  }

  // Accept only valid URLs with http: or https:
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `FATAL CONFIGURATION ERROR: NEXT_PUBLIC_API_URL must use http: or https: protocol. Received "${parsed.protocol}".`
    );
  }

  // Reject localhost and 127.0.0.1 in production without relying on console warnings
  const hostname = parsed.hostname.toLowerCase();
  const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  if (isLocalhost && process.env.ALLOW_LOCAL_PROD_BUILD !== 'true') {
    throw new Error(
      `FATAL CONFIGURATION ERROR: NEXT_PUBLIC_API_URL cannot target localhost or 127.0.0.1 in production mode ("${configuredUrl}"). ` +
      'Production deployments must target a publicly routable HTTPS backend.'
    );
  }

  // Require https: protocol in production
  if (parsed.protocol !== 'https:' && process.env.ALLOW_LOCAL_PROD_BUILD !== 'true') {
    throw new Error(
      `FATAL CONFIGURATION ERROR: NEXT_PUBLIC_API_URL must use HTTPS protocol in production mode. Received "${parsed.protocol}".`
    );
  }

  return configuredUrl;
}

export const API_BASE_URL = resolveApiBaseUrl();

export interface StudentProfileSummary {
  id?: string;
  grade?: string;
  stream?: string;
  schoolName?: string;
  [key: string]: unknown;
}

export interface ParentProfileSummary {
  id?: string;
  phone?: string;
  occupation?: string;
  [key: string]: unknown;
}

export interface PackagePayload {
  title: string;
  description?: string;
  price?: number;
  billingCycle?: string;
  durationDays?: number;
  features?: string[];
  isPublished?: boolean;
  courseIds?: string[];
}

export interface LiveClassPayload {
  title: string;
  description?: string;
  topic?: string;
  courseId?: string;
  packageId?: string;
  startTime: string;
  durationMinutes?: number;
  platform?: 'JITSI' | 'GOOGLE_MEET' | 'ZOOM' | 'CUSTOM';
  meetingUrl?: string;
  meetingId?: string;
  passcode?: string;
  recordingUrl?: string;
  teacherId?: string;
}

export interface ResourcePayload {
  title: string;
  description?: string;
  subject?: string;
  grade?: string;
  type?: string;
  category?: string;
  fileUrl?: string;
  thumbnailUrl?: string;
  courseId?: string;
  isPublished?: boolean;
  [key: string]: unknown;
}

export interface AdminSettingsPayload {
  name?: string;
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
  [key: string]: unknown;
}

export interface AuthResponse {
  success: boolean;
  message?: string;
  code?: string;
  requiresEmailVerification?: boolean;
  requiresActivation?: boolean;
  activationStatus?: 'sent' | 'simulated' | 'pending' | 'not_required';
  verified?: boolean;
  autoLogin?: boolean;
  email?: string;
  retryAfterSeconds?: number;
  token?: string;
  user?: {
    id: string;
    email: string;
    role: 'STUDENT' | 'TEACHER' | 'PARENT' | 'ADMIN' | 'SUPER_ADMIN';
    firstName: string;
    lastName: string;
    emailVerified?: boolean;
    emailVerifiedAt?: string | null;
    avatarUrl?: string | null;
    tenant?: {
      id: string;
      slug: string;
      name: string;
    };
    studentProfile?: StudentProfileSummary | null;
    teacherProfile?: Partial<TeacherProfileData> | null;
    parentProfile?: ParentProfileSummary | null;
  };
}

export type StoredUser = NonNullable<AuthResponse['user']> & Record<string, unknown>;

export type SportsEventStatus = 'UPCOMING' | 'LIVE' | 'COMPLETED' | 'CANCELLED';
export type SportsRegistrationStatus = 'PENDING' | 'CONFIRMED' | 'WAITLISTED' | 'REJECTED';

export interface SportsEvent {
  id: string;
  title: string;
  sportType: string;
  disciplineId: string | null;
  ageCategory: string | null;
  gender: string | null;
  fee: number;
  maxParticipants: number | null;
  description: string | null;
  isTeamSport: boolean;
  venue: string;
  startDate: string;
  endDate: string | null;
  status: SportsEventStatus;
  registrationCount: number;
  isRegistered: boolean;
}

export interface SportsRegistration {
  id: string;
  eventId: string;
  userId: string;
  jerseyNumber: number | null;
  roleInTeam: string | null;
  status: SportsRegistrationStatus;
  notes: string | null;
  registrationNumber: string | null;
  athleteDetails: unknown;
  paymentStatus: string;
  totalAmount: number;
  eventFee: number;
  createdAt: string;
  updatedAt: string;
  event?: Omit<SportsEvent, 'registrationCount' | 'isRegistered'>;
}

export interface SportsRegistrationInput {
  eventId: string;
  jerseyNumber?: number;
  roleInTeam?: string;
  notes?: string;
}

export interface SportsPayment {
  id: string;
  registrationId: string;
  amount: string;
  currency: string;
  status: 'PENDING' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'REFUNDED';
  paymentSlipUrl: string | null;
  rejectedReason: string | null;
  registration?: {
    registrationNumber: string | null;
    user: { firstName: string; lastName: string };
    event: { title: string };
  };
}

export interface SportsNotification {
  id: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface SportsDiscipline {
  id: string;
  name: string;
  category: string;
  description: string;
  iconName: string;
  isTeamSport: boolean;
}

export interface SportsTeamRecord {
  id: string;
  sportName: string;
  name: string;
  coachName: string;
  coachId?: string | null;
  trainingSchedule: string;
  status: SportsTeamStatus;
  playersCount: number;
  players: { id: string; name: string; position: string; grade: string }[];
}

export interface SportsTeamInvitation {
  id: string;
  code: string;
  expiresAt: string;
  team: { id: string; name: string; sportName: string };
}

export interface SportsTeamMembership {
  id: string;
  role: string;
  team: { id: string; name: string; sportName: string };
}

export type SportsTeamStatus = 'draft' | 'active' | 'completed';

export interface SportsTournamentRecord {
  id: string;
  name: string;
  sportName: string;
  category: string;
  format: string;
  startDate: string;
  endDate: string;
  venue: string;
  organizer: string;
  teamsCount: number;
  participatingTeams: string[];
  status: string;
  trophyTitle: string;
  description: string;
  rules: string | null;
  currentRound: string | null;
  champion: string | null;
  runnerUp: string | null;
  winPoints: number;
  drawPoints: number;
  lossPoints: number;
}

export interface SportsFixtureRecord {
  id: string;
  tournamentId: string | null;
  homeTeamId: string | null;
  awayTeamId: string | null;
  sportName: string;
  homeTeam: string;
  awayTeam: string;
  date: string;
  time: string;
  venue: string;
  competitionName: string;
  status: string;
  homeDistrict: string | null;
  awayDistrict: string | null;
  roundName: string | null;
  homeScore: string | null;
  awayScore: string | null;
  outcome: string | null;
  recordedAt: string | null;
}

export interface SportsStandingRecord {
  id: string;
  rank: number;
  teamName: string;
  schoolName: string;
  sport: string;
  division: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  scoredFor: number;
  scoredAgainst: number;
  diffOrNrr: string;
  points: number;
  form: ('W' | 'D' | 'L')[];
  statusText: string;
  statusType: 'qualified' | 'playoff' | 'neutral' | 'danger';
  groupKey: string;
  competitionName: string;
}

async function sportsRequest<T>(
  path: string,
  init?: RequestInit,
  allowEmptyData = false,
): Promise<T> {
  const token = api.token.get();

  const response = await fetch(`${API_BASE_URL}/sports${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });
  const result: { success: boolean; message?: string; data?: T } = await response.json();
  if (!response.ok || !result.success) {
    throw new Error(result.message || 'Sports request failed');
  }
  if (result.data === undefined) {
    if (allowEmptyData) return undefined as T;
    throw new Error(result.message || 'Sports response did not include data');
  }
  return result.data;
}

export const api = {
  privateFiles: {
    async fetchBlobUrl(path: string): Promise<{ url: string; mimeType: string }> {
      if (!path || !path.startsWith('/api/')) throw new Error('Unsupported private file path.');
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL.replace(/\/api\/?$/, '')}${path}`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) throw new Error('The file is unavailable or access was denied.');
      const blob = await res.blob();
      return { url: URL.createObjectURL(blob), mimeType: blob.type || '' };
    },
    async open(path: string, fileName?: string): Promise<void> {
      if (!path) throw new Error('Unsupported file reference.');
      const target = window.open('about:blank', '_blank');
      try {
        let blob: Blob;
        if (path.startsWith('/api/')) {
          const token = api.token.get();
          const res = await fetch(`${API_BASE_URL.replace(/\/api\/?$/, '')}${path}`, {
            headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          });
          if (!res.ok) throw new Error('The file is unavailable or access was denied.');
          blob = await res.blob();
        } else if (/^https:\/\//i.test(path)) {
          if (target) target.location.href = path;
          else window.open(path, '_blank', 'noopener,noreferrer');
          return;
        } else {
          const match = /^data:(application\/pdf|image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(path);
          if (!match || path.length > 14_000_000) throw new Error('Unsupported legacy file reference.');
          const decoded = window.atob(match[2]);
          const bytes = new Uint8Array(decoded.length);
          for (let index = 0; index < decoded.length; index += 1) bytes[index] = decoded.charCodeAt(index);
          blob = new Blob([bytes], { type: match[1] });
        }
        const objectUrl = URL.createObjectURL(blob);
        if (target) target.location.href = objectUrl;
        else {
          const link = document.createElement('a');
          link.href = objectUrl;
          link.download = fileName || 'private-file';
          link.click();
        }
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      } catch (error) {
        target?.close();
        throw error;
      }
    },
  },
  // Tutor self-service subscription (plan view / change)
  subscription: {
    async getMine() {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const response = await fetch(`${API_BASE_URL}/subscription/me`, { method: 'GET', headers });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Failed to load subscription');
      }
      return result;
    },

    async submitPayment(data: {
      plan: 'starter' | 'pro' | 'enterprise';
      paymentMethod?: 'CARD' | 'BANK_SLIP';
      cardHolderName?: string;
      cardNumber?: string;
      cardExpiry?: string;
      cardCvc?: string;
      reference?: string;
      transferDate?: string;
      note?: string;
      file?: File;
    }) {
      const token = api.token.get();
      const body = new FormData();
      for (const [key, value] of Object.entries(data)) {
        if (value !== undefined && value !== null) {
          if (value instanceof File) body.append('file', value);
          else body.append(key, String(value));
        }
      }
      const response = await fetch(`${API_BASE_URL}/subscription/me/payment-request`, {
        method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body,
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || 'Failed to submit payment request');
      return result;
    },

    async cancelPayment() {
      return api.subscription._send('DELETE', '/subscription/me/payment-request');
    },

    async listRequests() {
      return api.subscription._send('GET', '/subscription/requests');
    },

    async getRequestSlip(tenantId: string) {
      return api.subscription._send('GET', `/subscription/requests/${encodeURIComponent(tenantId)}/slip/details`);
    },

    async getBankDetails() {
      return api.subscription._send('GET', '/subscription/bank-details');
    },

    async getPaymentMethods(signal?: AbortSignal) {
      const response = await fetch(`${API_BASE_URL}/subscription/payment-methods`, {
        method: 'GET',
        signal,
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Failed to load payment methods');
      }
      return result;
    },

    async updatePaymentMethods(data: { enableCardPayment: boolean; enableBankSlip: boolean }) {
      return api.subscription._send('PUT', '/subscription/payment-methods', data);
    },

    async updateBankDetails(data: {
      bankName: string;
      accountName: string;
      accountNumber: string;
      branch: string;
      branchCode?: string;
    }) {
      return api.subscription._send('PUT', '/subscription/bank-details', data);
    },

    async decideRequest(
      tenantId: string,
      decision: 'APPROVE' | 'REJECT',
      reason?: string
    ) {
      return api.subscription._send('PATCH', `/subscription/requests/${tenantId}`, {
        decision,
        reason,
      });
    },

    async _send(method: string, path: string, body?: unknown, signal?: AbortSignal) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const response = await fetch(`${API_BASE_URL}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Request failed');
      }
      return result;
    },
  },

  // Student - Referral API
  // Student & Admin - Referral API
  referrals: {
    async getMe(signal?: AbortSignal) {
      return api.subscription._send('GET', '/referrals/me', undefined, signal);
    },

    async getAdminAnalytics(params?: { search?: string; status?: string }, signal?: AbortSignal) {
      const query = new URLSearchParams();

      if (params?.search) query.set('search', params.search);
      if (params?.status) query.set('status', params.status);

      const queryString = query.toString();

      return api.subscription._send(
        'GET',
        `/referrals/admin/analytics${queryString ? `?${queryString}` : ''}`,
        undefined,
        signal
      );
    },
  },
  // Super Admin - Tenant API
  tenants: {
    async getAll(params?: { search?: string; status?: string; limit?: number; cursor?: string }) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const query = new URLSearchParams();
      if (params?.search) query.append('search', params.search);
      if (params?.status) query.append('status', params.status);
      if (params?.limit) query.append('limit', params.limit.toString());
      if (params?.cursor) query.append('cursor', params.cursor);
      const qs = query.toString();

      const response = await fetch(`${API_BASE_URL}/tenants${qs ? `?${qs}` : ''}`, {
        method: 'GET',
        headers,
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Failed to load tenants');
      }

      return result;
    },

    async create(data: {
      name: string;
      subdomain: string;
      plan: string;
      adminEmail: string;
      adminName: string;
      contactPhone: string;
      monthlyFeeLkr: number;
      address: string;
      tagline?: string;
      type: string;
      enabledFeatures: Record<string, boolean>;
    }) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await fetch(`${API_BASE_URL}/tenants`, {
        method: 'POST',
        headers,
        body: JSON.stringify(data),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Failed to create tenant');
      }

      return result;
    },

    async getMyFeatures(): Promise<{ success: boolean; data?: { tenantId: string | null; enabledFeatures: Record<string, boolean> } }> {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const response = await fetch(`${API_BASE_URL}/tenants/my-features`, { method: 'GET', headers });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Failed to load tenant features');
      }
      return result;
    },

    async updateFeatures(
      tenantId: string,
      enabledFeatures: Record<string, boolean>
    ) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await fetch(
        `${API_BASE_URL}/tenants/${tenantId}/features`,
        {
          method: "PATCH",
          headers,
          body: JSON.stringify({ enabledFeatures }),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Failed to update tenant features"
        );
      }

      return result;
    },

    async update(
      tenantId: string,
      data: {
        name?: string;
        plan?: string;
        adminEmail?: string;
        adminName?: string;
        contactPhone?: string;
        monthlyFeeLkr?: number;
        address?: string;
        type?: string;
        status?: "ACTIVE" | "INACTIVE" | "SUSPENDED" | "TRIAL";
        tagline?: string;
      }
    ) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await fetch(
        `${API_BASE_URL}/tenants/${tenantId}`,
        {
          method: "PATCH",
          headers,
          body: JSON.stringify(data),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Failed to update tenant"
        );
      }

      return result;
    },

    async getArchived() {
      const token = api.token.get();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await fetch(`${API_BASE_URL}/tenants/archived`, {
        method: "GET",
        headers,
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Failed to load archived tenants");
      }

      return result;
    },

    async archive(tenantId: string) {
      const token = api.token.get();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await fetch(
        `${API_BASE_URL}/tenants/${encodeURIComponent(tenantId)}/archive`,
        {
          method: "PATCH",
          headers,
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Failed to archive tenant");
      }

      return result;
    },

    async restore(tenantId: string) {
      const token = api.token.get();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await fetch(
        `${API_BASE_URL}/tenants/${encodeURIComponent(tenantId)}/restore`,
        {
          method: "PATCH",
          headers,
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Failed to restore tenant");
      }

      return result;
    },
  },

  // Auth API
  auth: {
    async login(credentials: { email: string; password: string; expectedRole?: string }): Promise<AuthResponse> {
      const response = await fetch(`${API_BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials),
      });
      return response.json();
    },

    async googleAuth(data: {
      credential: string;
      requestedRole?: 'student' | 'teacher' | 'parent' | 'admin' | 'super_admin';
      tenantId?: string;
    }): Promise<AuthResponse> {
      const response = await fetch(`${API_BASE_URL}/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      return response.json();
    },

    async registerStudent(data: {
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
      referralCode?: string;
    }): Promise<AuthResponse> {
      const response = await fetch(`${API_BASE_URL}/auth/register/student`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      return response.json();
    },

    async registerTutor(data: {
      firstName: string;
      lastName?: string;
      email: string;
      password: string;
      specialization?: string;
      employeeNo?: string;
    }): Promise<AuthResponse> {
      const response = await fetch(`${API_BASE_URL}/auth/register/tutor`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      return response.json();
    },

    async registerParent(data: {
      firstName: string;
      lastName?: string;
      email: string;
      password: string;
      phoneNumber?: string;
      childStudentId?: string;
    }): Promise<AuthResponse> {
      const response = await fetch(`${API_BASE_URL}/auth/register/parent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      return response.json();
    },

    async forgotPassword(email: string): Promise<{ success: boolean; message: string }> {
      const response = await fetch(`${API_BASE_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      return response.json();
    },

    async verifyResetCode(email: string, otp: string): Promise<{ success: boolean; message: string }> {
      const response = await fetch(`${API_BASE_URL}/auth/verify-reset-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp }),
      });
      return response.json();
    },

    async resetPassword(data: { email: string; otp: string; newPassword: string }): Promise<{ success: boolean; message: string; code?: string }> {
      const response = await fetch(`${API_BASE_URL}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      return response.json();
    },

    async verifyEmail(token: string): Promise<AuthResponse> {
      const response = await fetch(`${API_BASE_URL}/auth/verify-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      return response.json();
    },

    async activateAccount(data: { token: string; password: string }): Promise<{
      success: boolean;
      code?: string;
      message: string;
      requiresLogin?: boolean;
    }> {
      const response = await fetch(`${API_BASE_URL}/auth/activate-account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      return response.json();
    },

    async resendVerification(email: string): Promise<{
      success: boolean;
      message: string;
      code?: string;
      retryAfterSeconds?: number;
    }> {
      const response = await fetch(`${API_BASE_URL}/auth/resend-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      return response.json();
    },

    async logout(existingToken?: string | null): Promise<{ success: boolean; message?: string }> {
      const token = existingToken ?? api.token.get();
      if (!token) {
        return { success: true, message: 'No active token' };
      }
      const response = await fetch(`${API_BASE_URL}/auth/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      return response.json();
    },
  },

  // Courses & Subjects API
  courses: {
    async getAll(params?: { search?: string; tenantId?: string; page?: number; limit?: number; cursor?: string }) {
      const query = new URLSearchParams();
      if (params?.search) query.append('search', params.search);
      if (params?.tenantId) query.append('tenantId', params.tenantId);
      if (params?.page) query.append('page', params.page.toString());
      if (params?.limit) query.append('limit', params.limit.toString());
      if (params?.cursor) query.append('cursor', params.cursor);

      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/courses?${query.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      return res.json();
    },

    async getMyCourses() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/courses/my-courses`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getById(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/courses/${id}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      return res.json();
    },

    async create(courseData: {
      title: string;
      code: string;
      description?: string;
      syllabus?: Course['units'] | Record<string, unknown>;
    }) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(courseData),
      });
      return res.json();
    },

    async update(id: string, courseData: {
      title?: string;
      code?: string;
      description?: string;
      syllabus?: Course['units'] | Record<string, unknown>;
    }) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/courses/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(courseData),
      });
      return res.json();
    },

    async delete(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/courses/${id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },
  },

  // Tutor Study Packages API
  packages: {
    async getAll(params?: { search?: string; tenantId?: string; page?: number; limit?: number; cursor?: string }) {
      const query = new URLSearchParams();
      if (params?.search) query.append('search', params.search);
      if (params?.tenantId) query.append('tenantId', params.tenantId);
      if (params?.page) query.append('page', params.page.toString());
      if (params?.limit) query.append('limit', params.limit.toString());
      if (params?.cursor) query.append('cursor', params.cursor);

      const res = await fetch(`${API_BASE_URL}/packages?${query.toString()}`);
      return res.json();
    },

    async getMyPackages() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/packages/my-packages`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getById(id: string) {
      const res = await fetch(`${API_BASE_URL}/packages/${id}`);
      return res.json();
    },

    async create(packageData: PackagePayload) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/packages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(packageData),
      });
      return res.json();
    },

    async update(id: string, packageData: Partial<PackagePayload>) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/packages/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(packageData),
      });
      return res.json();
    },

    async delete(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/packages/${id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async subscribe(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/packages/${id}/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getSubscribers(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/packages/${id}/subscribers`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getTeacherSubscribers(params?: { status?: string; search?: string }) {
      const token = api.token.get();
      const query = new URLSearchParams();
      if (params?.status) query.append('status', params.status);
      if (params?.search) query.append('search', params.search);

      const res = await fetch(`${API_BASE_URL}/packages/teacher/subscribers?${query.toString()}`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getSubscriptionSlip(subscriptionId: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/packages/subscriptions/${encodeURIComponent(subscriptionId)}/slip/details`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        cache: 'no-store',
      });
      return res.json();
    },

    async verifySlip(subscriptionId: string, action: 'APPROVE' | 'REJECT', notes?: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/packages/subscriptions/${subscriptionId}/verify`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action, notes }),
      });
      return res.json();
    },
  },

  // Live Video Classes API
  liveClasses: {
    async getAll(params?: { status?: string; courseId?: string; packageId?: string }) {
      const token = api.token.get();
      const query = new URLSearchParams();
      if (params?.status) query.append('status', params.status);
      if (params?.courseId) query.append('courseId', params.courseId);
      if (params?.packageId) query.append('packageId', params.packageId);

      const res = await fetch(`${API_BASE_URL}/live-classes?${query.toString()}`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getById(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/live-classes/${id}`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async create(data: LiveClassPayload) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/live-classes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async update(id: string, data: Partial<LiveClassPayload> & { status?: string }) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/live-classes/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async updateStatus(id: string, status: 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'CANCELLED') {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/live-classes/${id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ status }),
      });
      return res.json();
    },

    async delete(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/live-classes/${id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async join(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/live-classes/${id}/join`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },
  },

  // Assignments & Homework Grading API
  assignments: {
    async getAll(params?: { courseId?: string; status?: string; subjectName?: string; search?: string; limit?: number; cursor?: string }) {
      const token = api.token.get();
      const query = new URLSearchParams();
      if (params?.courseId) query.append('courseId', params.courseId);
      if (params?.status) query.append('status', params.status);
      if (params?.subjectName) query.append('subjectName', params.subjectName);
      if (params?.search) query.append('search', params.search);
      if (params?.limit) query.append('limit', params.limit.toString());
      if (params?.cursor) query.append('cursor', params.cursor);

      const res = await fetch(`${API_BASE_URL}/assignments?${query.toString()}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getById(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/assignments/${id}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async uploadAttachment(id: string, file: File) {
      const token = api.token.get();
      const body = new FormData();
      body.append('file', file);
      const res = await fetch(`${API_BASE_URL}/assignments/${id}/attachment`, {
        method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body,
      });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.message || 'Assignment attachment upload failed.');
      return result;
    },

    async create(data: {
      title: string;
      instructions?: string;
      courseId?: string;
      subjectName?: string;
      topicName?: string;
      dueDate?: string;
      maxMarks?: number;
      status?: string;
      attachmentUrl?: string;
      attachmentName?: string;
    }) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/assignments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async update(
      id: string,
      data: {
        title?: string;
        instructions?: string;
        courseId?: string;
        subjectName?: string;
        topicName?: string;
        dueDate?: string;
        maxMarks?: number;
        status?: string;
        attachmentUrl?: string;
        attachmentName?: string;
      }
    ) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/assignments/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async delete(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/assignments/${id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async submit(id: string, data: { textContent?: string; file?: File }) {
      const token = api.token.get();
      const body = new FormData();
      if (data.textContent !== undefined) body.append('textContent', data.textContent);
      if (data.file) body.append('file', data.file);
      const res = await fetch(`${API_BASE_URL}/assignments/${id}/submit`, {
        method: 'POST',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body,
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.success === false) {
        throw new Error(payload?.message || `Assignment submission failed (${res.status})`);
      }
      return payload;
    },

    async gradeSubmission(
      submissionId: string,
      data: { marksObtained: number; teacherFeedback?: string; status?: string }
    ) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/assignments/submissions/${submissionId}/grade`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async getSubmissions(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/assignments/${id}/submissions`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getTeacherSubmissions(params?: { status?: string; assignmentId?: string; search?: string }) {
      const token = api.token.get();
      const query = new URLSearchParams();
      if (params?.status) query.append('status', params.status);
      if (params?.assignmentId) query.append('assignmentId', params.assignmentId);
      if (params?.search) query.append('search', params.search);

      const res = await fetch(`${API_BASE_URL}/assignments/teacher/submissions?${query.toString()}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async extendDeadline(id: string, data: { extensionHours?: number; newDueDate?: string }) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/assignments/${id}/extend-deadline`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },
  },

  // Library Resources (Past Papers, Tutes, Books with Access Control)
  resources: {
    async getAll(params?: {
      resourceType?: string;
      subject?: string;
      year?: string | number;
      medium?: string;
      examType?: string;
      search?: string;
      mine?: boolean;
    }) {
      const token = api.token.get();
      const query = new URLSearchParams();
      if (params?.resourceType) query.append('resourceType', params.resourceType);
      if (params?.subject) query.append('subject', params.subject);
      if (params?.year) query.append('year', params.year.toString());
      if (params?.medium) query.append('medium', params.medium);
      if (params?.examType) query.append('examType', params.examType);
      if (params?.search) query.append('search', params.search);
      if (params?.mine) query.append('mine', 'true');

      const res = await fetch(`${API_BASE_URL}/resources?${query.toString()}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getById(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/resources/${id}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async uploadFile(file: File, category: 'RESOURCE_DOCUMENT' | 'RESOURCE_MARKING_SCHEME' = 'RESOURCE_DOCUMENT') {
      const token = api.token.get();
      const formData = new FormData();
      formData.append('file', file);
      formData.append('category', category);
      const res = await fetch(`${API_BASE_URL}/resources/upload-file`, {
        method: 'POST',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: formData,
      });
      return res.json();
    },

    async getFileBlob(fileUrl: string): Promise<Blob> {
      const match = /^\/api\/resources\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.exec(fileUrl);
      if (!match) throw new Error('Invalid resource file reference');
      const token = api.token.get();
      const response = await fetch(`${API_BASE_URL}/resources/files/${match[1]}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Resource file is unavailable');
      return response.blob();
    },

    async create(data: ResourcePayload) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/resources`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async update(id: string, data: Partial<ResourcePayload>) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/resources/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async delete(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/resources/${id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async recordView(id: string) {
      const res = await fetch(`${API_BASE_URL}/resources/${id}/view`, {
        method: 'POST',
      });
      return res.json();
    },

    async recordDownload(id: string) {
      const res = await fetch(`${API_BASE_URL}/resources/${id}/download`, {
        method: 'POST',
      });
      return res.json();
    },

    async getSaved() {
      const token = api.token.get();
      if (!token) return { success: true, data: [] as string[] };
      const res = await fetch(`${API_BASE_URL}/resources/saved`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      return res.json();
    },

    async toggleSave(id: string) {
      const token = api.token.get();
      if (!token) return { success: false, message: 'Authentication required' };
      const res = await fetch(`${API_BASE_URL}/resources/${encodeURIComponent(id)}/save`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      return res.json();
    },
  },

  // Online Quizzes & MCQs API
  quizzes: {
    async getAll(params?: { courseId?: string; search?: string }): Promise<{
      success: boolean;
      data: Array<Quiz | StudentQuiz>;
    }> {
      const token = api.token.get();
      const query = new URLSearchParams();
      if (params?.courseId) query.append('courseId', params.courseId);
      if (params?.search) query.append('search', params.search);

      const res = await fetch(`${API_BASE_URL}/quizzes?${query.toString()}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getById(id: string): Promise<{ success: boolean; data: Quiz | StudentQuiz }> {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/quizzes/${id}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async create(data: Partial<Quiz> & Record<string, unknown>) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/quizzes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async update(id: string, data: Partial<Quiz> & Record<string, unknown>) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/quizzes/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async delete(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/quizzes/${id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async submitAttempt(id: string, data: { answers: QuizAttemptRecord['answers']; timeSpentSeconds?: number }): Promise<{
      success: boolean;
      data: QuizAttemptResult;
    }> {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/quizzes/${id}/attempt`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.success === false) {
        throw new Error(payload?.message || `Quiz attempt submission failed (${res.status})`);
      }
      return payload;
    },

    async extendDeadline(id: string, data: { extensionHours?: number; newDueDate?: string }) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/quizzes/${id}/extend-deadline`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },
  },

  // Teacher Studio Profile & Payout APIs
  teachers: {
    async getDashboard() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/teachers/me/dashboard`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getMyProfile(signal?: AbortSignal) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/teachers/me`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal,
      });
      return res.json();
    },

    async updateMyProfile(data: Partial<TeacherProfileData> & Record<string, unknown>) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/teachers/me`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async getPublicProfile(slugOrId: string) {
      const res = await fetch(`${API_BASE_URL}/teachers/public/${slugOrId}`);
      return res.json();
    },

    async getMarketplace(params?: {
      subject?: string;
      medium?: string;
      district?: string;
      search?: string;
    }) {
      const query = new URLSearchParams();
      if (params?.subject) query.append('subject', params.subject);
      if (params?.medium) query.append('medium', params.medium);
      if (params?.district) query.append('district', params.district);
      if (params?.search) query.append('search', params.search);

      const res = await fetch(`${API_BASE_URL}/teachers/marketplace?${query.toString()}`);
      return res.json();
    },
  },

  // Sports Events and Registrations
  sports: {
    async getNotifications(offset = 0): Promise<SportsNotification[]> {
      return sportsRequest<SportsNotification[]>(`/notifications?limit=100&offset=${offset}`);
    },

    async markNotificationRead(id: string): Promise<void> {
      await sportsRequest<undefined>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }, true);
    },

    async getEvents(): Promise<SportsEvent[]> {
      const result = await sportsRequest<Array<{
        id: string;
        title: string;
        sportType: string;
        disciplineId: string | null;
        ageCategory: string | null;
        gender: string | null;
        fee: number;
        maxParticipants: number | null;
        description: string | null;
        isTeamSport: boolean;
        venue: string;
        startDate: string;
        endDate: string | null;
        status: SportsEventStatus;
        _count?: { registrations: number };
        registrations?: Array<{ userId: string }>;
      }>>('/events');
      return result.map((event) => ({
        id: event.id,
        title: event.title,
        sportType: event.sportType,
        disciplineId: event.disciplineId,
        ageCategory: event.ageCategory,
        gender: event.gender,
        fee: event.fee,
        maxParticipants: event.maxParticipants,
        description: event.description,
        isTeamSport: event.isTeamSport,
        venue: event.venue,
        startDate: event.startDate,
        endDate: event.endDate,
        status: event.status,
        registrationCount: event._count?.registrations ?? 0,
        isRegistered: (event.registrations?.length ?? 0) > 0,
      }));
    },

    async getMyRegistrations(): Promise<SportsRegistration[]> {
      return sportsRequest<SportsRegistration[]>('/registrations/me');
    },

    async getPayments(registrationId: string): Promise<SportsPayment[]> {
      return sportsRequest<SportsPayment[]>(`/payments/${encodeURIComponent(registrationId)}`);
    },

    async createPayment(registrationId: string, amount: number): Promise<SportsPayment> {
      return sportsRequest<SportsPayment>('/payments', {
        method: 'POST',
        body: JSON.stringify({ registrationId, amount, paymentMethod: 'BANK_TRANSFER', currency: 'LKR' }),
      });
    },

    async submitPayment(paymentId: string, file: File, bankRefNo: string): Promise<void> {
      const body = new FormData();
      body.append('file', file);
      body.append('bankRefNo', bankRefNo);
      const token = api.token.get();
      const response = await fetch(`${API_BASE_URL}/sports/payments/${encodeURIComponent(paymentId)}/submit`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body,
      });
      const result: { success: boolean; message?: string } = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || 'Unable to submit payment evidence.');
    },

    async getSubmittedPayments(): Promise<SportsPayment[]> {
      const payments: SportsPayment[] = [];
      let page = 1;
      let batch: SportsPayment[];
      do {
        batch = await sportsRequest<SportsPayment[]>(`/payments-admin/all?status=SUBMITTED&limit=100&page=${page}`);
        payments.push(...batch);
        page += 1;
      } while (batch.length === 100);
      return payments;
    },

    async decidePayment(id: string, decision: 'approve' | 'reject', rejectedReason?: string): Promise<void> {
      await sportsRequest<SportsPayment>(`/payments/${encodeURIComponent(id)}/${decision}`, {
        method: 'POST',
        body: JSON.stringify(decision === 'reject' ? { rejectedReason } : {}),
      });
    },

    async register(input: SportsRegistrationInput): Promise<SportsRegistration> {
      return sportsRequest<SportsRegistration>('/register', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },

    async updateEvent(
      id: string,
      input: Partial<Pick<SportsEvent, 'disciplineId' | 'title' | 'sportType' | 'ageCategory' | 'gender' | 'fee' | 'maxParticipants' | 'venue' | 'startDate' | 'endDate' | 'description' | 'isTeamSport' | 'status'>>,
    ): Promise<SportsEvent> {
      return sportsRequest<SportsEvent>(`/events/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    },

    async deleteEvent(id: string): Promise<void> {
      await sportsRequest<undefined>(`/events/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }, true);
    },

    async cancelRegistration(eventId: string): Promise<void> {
      await sportsRequest<undefined>(`/events/${encodeURIComponent(eventId)}/register`, {
        method: 'DELETE',
      }, true);
    },

    async verifyRegistration(registrationNumber: string, mobile: string): Promise<SportsRegistration[]> {
      const query = new URLSearchParams({ registrationNumber, mobile });
      return sportsRequest<SportsRegistration[]>(`/registrations/verify?${query.toString()}`);
    },

    async getDisciplines(): Promise<Array<SportsDiscipline & { events: SportsEvent[] }>> {
      const data = await sportsRequest<Array<SportsDiscipline & { events: Array<Record<string, unknown>> }>>(
        '/disciplines',
      );
      return data.map((discipline) => ({
        ...discipline,
        events: discipline.events.map((event) => ({
          id: String(event.id),
          title: String(event.title),
          sportType: String(event.sportType),
          disciplineId: typeof event.disciplineId === 'string' ? event.disciplineId : null,
          ageCategory: typeof event.ageCategory === 'string' ? event.ageCategory : null,
          gender: typeof event.gender === 'string' ? event.gender : null,
          fee: Number(event.fee) || 0,
          maxParticipants: typeof event.maxParticipants === 'number' ? event.maxParticipants : null,
          description: typeof event.description === 'string' ? event.description : null,
          isTeamSport: Boolean(event.isTeamSport),
          venue: String(event.venue),
          startDate: String(event.startDate),
          endDate: typeof event.endDate === 'string' ? event.endDate : null,
          status: event.status as SportsEventStatus,
          registrationCount: 0,
          isRegistered: false,
        })),
      }));
    },

    async createDiscipline(input: Omit<SportsDiscipline, 'id'>): Promise<SportsDiscipline> {
      return sportsRequest<SportsDiscipline>('/disciplines', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },

    async updateFixture(
      id: string,
      input: Partial<Pick<SportsFixtureRecord, 'tournamentId' | 'sportName' | 'homeTeam' | 'awayTeam' | 'homeTeamId' | 'awayTeamId' | 'date' | 'time' | 'venue' | 'competitionName' | 'roundName' | 'status'>>,
    ): Promise<SportsFixtureRecord> {
      return sportsRequest<SportsFixtureRecord>(`/fixtures/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    },

    async deleteFixture(id: string): Promise<void> {
      await sportsRequest<undefined>(`/fixtures/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }, true);
    },

    async createEvent(input: {
      disciplineId?: string | null;
      title: string;
      sportType: string;
      ageCategory?: string | null;
      gender?: string | null;
      fee?: number;
      maxParticipants?: number | null;
      venue: string;
      startDate: string;
      endDate?: string | null;
      description?: string;
      isTeamSport?: boolean;
    }): Promise<SportsEvent> {
      return sportsRequest<SportsEvent>('/events', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },

    async registerChampionship(input: {
      eventIds: string[];
      registrationNumber?: string;
      athleteDetails: Record<string, unknown>;
    }): Promise<SportsRegistration[]> {
      return sportsRequest<SportsRegistration[]>('/registrations/championship', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },

    async getRegistrations(): Promise<SportsRegistration[]> {
      return sportsRequest<SportsRegistration[]>('/registrations');
    },

    async updateRegistrationStatus(
      registrationNumber: string,
      status: 'Confirmed' | 'Pending' | 'Approved' | 'Rejected',
    ): Promise<void> {
      await sportsRequest<{ registrationNumber: string; status: string }>(
        `/registrations/${encodeURIComponent(registrationNumber)}/status`,
        { method: 'PATCH', body: JSON.stringify({ status }) },
      );
    },

    async getTeams(): Promise<SportsTeamRecord[]> {
      return sportsRequest<SportsTeamRecord[]>('/teams');
    },

    async inviteTeamMember(teamId: string, recipientEmail: string): Promise<{ id: string; code: string }> {
      return sportsRequest<{ id: string; code: string }>(`/teams/${encodeURIComponent(teamId)}/invite`, {
        method: 'POST',
        body: JSON.stringify({ recipientEmail }),
      });
    },

    async getMyTeamInvitations(): Promise<SportsTeamInvitation[]> {
      return sportsRequest<SportsTeamInvitation[]>('/my-team-invitations');
    },

    async getMyTeams(): Promise<SportsTeamMembership[]> {
      return sportsRequest<SportsTeamMembership[]>('/my-teams');
    },

    async respondTeamInvitation(invitationCode: string, decision: 'accept' | 'reject'): Promise<void> {
      await sportsRequest<unknown>(`/teams/invitations/${decision}`, {
        method: 'POST',
        body: JSON.stringify({ invitationCode }),
      }, true);
    },

    async createTeam(input: Omit<SportsTeamRecord, 'id' | 'playersCount'>): Promise<SportsTeamRecord> {
      return sportsRequest<SportsTeamRecord>('/teams', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },

    async updateTeam(
      id: string,
      input: Partial<Omit<SportsTeamRecord, 'id' | 'playersCount'>>,
    ): Promise<SportsTeamRecord> {
      return sportsRequest<SportsTeamRecord>(`/teams/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    },

    async deleteTeam(id: string): Promise<void> {
      await sportsRequest<undefined>(`/teams/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }, true);
    },

    async getTournaments(): Promise<SportsTournamentRecord[]> {
      return sportsRequest<SportsTournamentRecord[]>('/tournaments');
    },

    async createTournament(
      input: Omit<SportsTournamentRecord, 'id' | 'teamsCount' | 'champion' | 'runnerUp'>,
    ): Promise<SportsTournamentRecord> {
      return sportsRequest<SportsTournamentRecord>('/tournaments', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },

    async updateTournament(
      id: string,
      input: Partial<Omit<SportsTournamentRecord, 'id'>>,
    ): Promise<SportsTournamentRecord> {
      return sportsRequest<SportsTournamentRecord>(`/tournaments/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    },

    async deleteTournament(id: string): Promise<void> {
      await sportsRequest<{ id: string }>(`/tournaments/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }, true);
    },

    async getFixtures(): Promise<SportsFixtureRecord[]> {
      const fixtures: SportsFixtureRecord[] = [];
      const limit = 100;
      let page = 1;
      let batch: SportsFixtureRecord[];
      do {
        batch = await sportsRequest<SportsFixtureRecord[]>(`/fixtures?limit=${limit}&page=${page}`);
        fixtures.push(...batch);
        page += 1;
      } while (batch.length === limit);
      return fixtures;
    },

    async createFixture(
      input: Omit<SportsFixtureRecord, 'id' | 'homeDistrict' | 'awayDistrict' | 'roundName' | 'homeScore' | 'awayScore' | 'outcome' | 'recordedAt' | 'tournamentId'> & { tournamentId?: string | null },
    ): Promise<SportsFixtureRecord> {
      return sportsRequest<SportsFixtureRecord>('/fixtures', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },

    async recordFixtureResult(
      id: string,
      input: { homeScore: string; awayScore: string; outcome: string },
    ): Promise<SportsFixtureRecord> {
      return sportsRequest<SportsFixtureRecord>(`/fixtures/${encodeURIComponent(id)}/result`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    },

    async getStandings(): Promise<SportsStandingRecord[]> {
      return sportsRequest<SportsStandingRecord[]>('/standings');
    },
  },

  // Student Workspace APIs (Profile, Dashboard Cockpit, Learning Analytics)
  students: {
    async getMyProfile() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/me`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        cache: 'no-store',
      });
      return res.json();
    },

    async updateMyProfile(data: {
      firstName?: string;
      lastName?: string;
      avatarUrl?: string;
      gradeLevel?: string;
      section?: string;
      phoneNumber?: string;
      dob?: string;
      gender?: string;
      medium?: string;
      address?: string;
      city?: string;
      district?: string;
      province?: string;
      postalCode?: string;
      indexNumber?: string;
      examYear?: string;
      guardianName?: string;
      guardianPhone?: string;
      guardianEmail?: string;
      guardianRelationship?: string;
      guardianOccupation?: string;
      emergencyContact?: string;
      bio?: string;
    }) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/me`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async getDashboardOverview(signal?: AbortSignal) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/dashboard`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal,
      });
      return res.json();
    },

    async getMyCourses(signal?: AbortSignal) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/my-courses`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal,
      });
      return res.json();
    },

    async getCompletedLessons() {
      const token = api.token.get();
      if (!token) return { success: true, data: [] as string[] };
      const res = await fetch(`${API_BASE_URL}/students/completed-lessons`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      return res.json();
    },

    async toggleLessonCompletion(lessonId: string, courseId?: string, completed?: boolean) {
      const token = api.token.get();
      if (!token) return { success: false, message: 'Authentication required' };
      const res = await fetch(`${API_BASE_URL}/students/completed-lessons/toggle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ lessonId, courseId, completed }),
      });
      return res.json();
    },

    async enrollCourse(courseId: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/courses/${courseId}/enroll`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getMyPackages() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/my-packages`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async subscribePackage(packageId: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/packages/${packageId}/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async checkoutPackage(packageId: string, data?: {
      paymentMethod?: string;
      bankRefNo?: string;
      file?: File;
      paymentNotes?: string;
      cardNumber?: string;
      cardExpiry?: string;
      cardCvc?: string;
    }) {
      const token = api.token.get();
      const body = new FormData();
      for (const [key, value] of Object.entries(data || {})) {
        if (value !== undefined && value !== null && value !== '') {
          if (value instanceof File) body.append('file', value);
          else body.append(key, String(value));
        }
      }
      const res = await fetch(`${API_BASE_URL}/students/packages/${packageId}/checkout`, {
        method: 'POST',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body,
      });
      return res.json();
    },

    async getMyPurchases() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/my-purchases`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getMyAssignments() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/my-assignments`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async submitAssignment(assignmentId: string, data: { textContent?: string; file?: File }) {
      const token = api.token.get();
      const body = new FormData();
      if (data.textContent !== undefined) body.append('textContent', data.textContent);
      if (data.file) body.append('file', data.file);
      const res = await fetch(`${API_BASE_URL}/students/assignments/${assignmentId}/submit`, {
        method: 'POST',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body,
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.success === false) {
        throw new Error(payload?.message || `Assignment submission failed (${res.status})`);
      }
      return payload;
    },

    async getMyResults() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/my-results`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getMyLiveClasses() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/my-live-classes`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async joinLiveClass(sessionId: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/live-classes/${sessionId}/join`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getMyTimetable(signal?: AbortSignal) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/my-timetable`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal,
      });
      return res.json();
    },

    async getMyLibraryResources(params?: {
      resourceType?: string;
      subject?: string;
      year?: string | number;
      medium?: string;
      search?: string;
    }) {
      const token = api.token.get();
      const query = new URLSearchParams();
      if (params?.resourceType) query.append('resourceType', params.resourceType);
      if (params?.subject) query.append('subject', params.subject);
      if (params?.year) query.append('year', params.year.toString());
      if (params?.medium) query.append('medium', params.medium);
      if (params?.search) query.append('search', params.search);

      const res = await fetch(`${API_BASE_URL}/students/my-resources?${query.toString()}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getGuardianRequests() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/guardian-requests`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async respondToGuardianRequest(requestId: string, action: 'ACCEPT' | 'DECLINE') {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/students/guardian-requests/${requestId}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action }),
      });
      return res.json();
    },
  },

  // Parent & Guardian Portal API
  parents: {
    async getMyProfile() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/parents/me`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async updateMyProfile(data: {
      firstName?: string;
      lastName?: string;
      avatarUrl?: string;
      phoneNumber?: string;
      dob?: string;
      gender?: string;
      medium?: string;
      address?: string;
      bio?: string;
    }) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/parents/me`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async getMyChildren() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/parents/children`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getSportsAchievements() {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/parents/sports-achievements`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async linkChild(studentIdentifier: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/parents/link-child`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ studentIdentifier }),
      });
      return res.json();
    },

    async unlinkChild(studentId: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/parents/unlink-child/${encodeURIComponent(studentId)}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getDashboard(childId?: string) {
      const token = api.token.get();
      const query = childId ? `?childId=${encodeURIComponent(childId)}` : '';
      const res = await fetch(`${API_BASE_URL}/parents/dashboard${query}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async submitLeaveRequest(data: {
      childId: string;
      startDate: string;
      endDate?: string;
      reason: string;
      note: string;
      tutorName?: string;
    }) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/parents/leave-request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async submitDepositSlip(data: {
      childId: string;
        packageId: string;
      slipRefNumber: string;
      bankName?: string;
      branchName?: string;
        depositedDate: string;
        amountLkr: number;
      file?: File;
    }) {
      const token = api.token.get();
      const body = new FormData();
      for (const [key, value] of Object.entries(data)) {
        if (value !== undefined && value !== null) {
          if (value instanceof File) body.append('file', value);
          else body.append(key, String(value));
        }
      }
      const res = await fetch(`${API_BASE_URL}/parents/deposit-slip`, {
        method: 'POST',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body,
      });
      return res.json();
    },
  },

  // Announcements & Notice Board API
  announcements: {
    async getAll(params?: { search?: string; priority?: string; audience?: string; role?: string; tenantId?: string }) {
      const query = new URLSearchParams();
      if (params?.search) query.append('search', params.search);
      if (params?.priority) query.append('priority', params.priority);
      if (params?.audience) query.append('audience', params.audience);
      if (params?.role) query.append('role', params.role);
      if (params?.tenantId) query.append('tenantId', params.tenantId);

      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/announcements?${query.toString()}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getById(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/announcements/${id}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async create(data: {
      title: string;
      message: string;
      targetAudience?: string;
      priority?: 'normal' | 'high' | 'urgent';
      isPinned?: boolean;
      authorName?: string;
      authorRole?: string;
    }) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/announcements`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async update(id: string, data: Partial<{
      title: string;
      message: string;
      targetAudience: string;
      priority: 'normal' | 'high' | 'urgent';
      isPinned: boolean;
    }>) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/announcements/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },

    async delete(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/announcements/${id}`, {
        method: 'DELETE',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async togglePin(id: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/announcements/${id}/pin`, {
        method: 'PATCH',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async markRead(announcementIds: string[]) {
      const token = api.token.get();
      if (!token || announcementIds.length === 0) {
        return { success: true, markedCount: 0, readIds: [] };
      }
      const res = await fetch(`${API_BASE_URL}/announcements/mark-read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ announcementIds }),
      });
      return res.json();
    },
  },

  // Super Admin Profile APIs
  superAdminProfile: {

    async getTenantStatistics(): Promise<{
      success: boolean;
      data: {
        totalTenants: number;
        activeTenants: number;
        suspendedTenants: number;
        inactiveTenants: number;
      };
    }> {
      const token = api.token.get();

      const res = await fetch(
        `${API_BASE_URL}/super-admin/statistics/tenants`,
        {
          method: 'GET',
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          cache: 'no-store',
        }
      );

      const result = await res.json();

      if (!res.ok) {
        throw new Error(
          result.message || 'Failed to fetch tenant statistics'
        );
      }

      return result;
    },

    async getMonthlySaasMrr(): Promise<{
      success: boolean;
      data: {
        monthlyMrr: number;
        currency: string;
        activeSubscriptions: number;
        calculatedAt: string;
      };
    }> {
      const token = api.token.get();

      const res = await fetch(
        `${API_BASE_URL}/super-admin/statistics/mrr`,
        {
          method: 'GET',
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          cache: 'no-store',
        }
      );

      const result = await res.json();

      if (!res.ok || !result.success) {
        throw new Error(
          result.message || 'Failed to fetch monthly SaaS MRR'
        );
      }

      return result;
    },

    async getStudentStatistics(): Promise<{
      success: boolean;
      data: {
        totalStudents: number;
      };
    }> {
      const token = api.token.get();

      const res = await fetch(
        `${API_BASE_URL}/super-admin/statistics/students`,
        {
          method: 'GET',
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          cache: 'no-store',
        }
      );

      const result = await res.json();

      if (!res.ok || !result.success) {
        throw new Error(
          result.message || 'Failed to fetch student statistics'
        );
      }

      return result;
    },

    async get(signal?: AbortSignal) {
      const token = api.token.get();

      const res = await fetch(`${API_BASE_URL}/super-admin/profile`, {
        method: 'GET',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal,
      });

      const result = await res.json();

      if (!res.ok) {
        throw new Error(result.message || 'Failed to fetch Super Admin profile');
      }

      return result;
    },

    async update(data: {
      fullName?: string | null;
      preferredName?: string | null;
      phone?: string | null;
      altPhone?: string | null;
      address?: string | null;
      city?: string | null;
      district?: string | null;
      province?: string | null;
      postalCode?: string | null;
      bio?: string | null;
      dateOfBirth?: string | null;
      gender?: string | null;
      languages?: string | null;
      rootAuthorityId?: string | null;
    }) {
      const token = api.token.get();

      const res = await fetch(`${API_BASE_URL}/super-admin/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });

      const result = await res.json();

      if (!res.ok) {
        throw new Error(result.message || 'Failed to update Super Admin profile');
      }


      return result;
    },

    async uploadAvatar(file: File): Promise<{
      success: boolean;
      message: string;
      data: { avatarUrl: string };
    }> {
      const token = api.token.get();

      if (!token) {
        throw new Error('Authentication required');
      }

      const formData = new FormData();
      formData.append('avatar', file);

      const res = await fetch(
        `${API_BASE_URL}/super-admin/profile/avatar`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        }
      );

      const result = await res.json();

      if (!res.ok || !result.success) {
        throw new Error(
          result.message || 'Failed to upload profile picture'
        );
      }

      return result;
    },
    async getAvatarBlob(avatarUrl: string): Promise<Blob> {
      const token = api.token.get();

      if (!token) {
        throw new Error('Authentication required');
      }

      const prefix = '/api/super-admin/avatars/';

      if (!avatarUrl.startsWith(prefix)) {
        throw new Error('Invalid avatar URL');
      }

      const fileId = avatarUrl.slice(prefix.length);

      if (!/^[0-9a-f-]{36}$/i.test(fileId)) {
        throw new Error('Invalid avatar filename');
      }

      const res = await fetch(
        `${API_BASE_URL}/super-admin/avatars/${fileId}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: 'no-store',
        }
      );

      if (!res.ok) {
        throw new Error('Failed to load profile picture');
      }

      return res.blob();
    },

    async deleteAvatar(): Promise<{
      success: boolean;
      message: string;
      data: { avatarUrl: null };
    }> {
      const token = api.token.get();

      if (!token) {
        throw new Error('Authentication required');
      }

      const res = await fetch(
        `${API_BASE_URL}/super-admin/profile/avatar`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const result = await res.json();

      if (!res.ok || !result.success) {
        throw new Error(
          result.message || 'Failed to delete profile picture'
        );
      }

      return result;
    },
  },
  // School Admin Workspace APIs
  admin: {
    async getOverview() {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/overview`, { headers });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to fetch admin overview');
      return data.data;
    },
    async getStaff() {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/staff`, { headers });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to fetch staff');
      return data.data;
    },
    async createStaff(
      input: Omit<StaffInput, 'gender' | 'dateOfBirth' | 'joiningDate'> &
        Partial<Pick<StaffInput, 'gender' | 'dateOfBirth' | 'joiningDate'>>
    ) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/staff`, {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to create staff');
      return { ...data.data, message: data.message, activationStatus: data.data?.activationStatus };
    },
    async updateStaff(id: string, input: Partial<StaffInput>) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/staff/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(input),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to update staff');
      return data.data;
    },
    async updateStaffStatus(id: string, status: string) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/staff/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to update staff status');
      return data.data;
    },
    async getStudents(search?: string) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const url = new URL(`${API_BASE_URL}/admin/students`);
      if (search) url.searchParams.set('search', search);
      const res = await fetch(url.toString(), { headers });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to fetch students');
      return data.data;
    },
    async createStudent(input: { name: string; email: string; grade?: string; section?: string; studentIdNo?: string }) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/students`, {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to create student');
      return { ...data.data, message: data.message, activationStatus: data.data?.activationStatus };
    },
    async deleteUser(id: string) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/users/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to delete user');
      return data;
    },
    async updateStudentStatus(id: string, status: string) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/students/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to update student status');
      return data.data;
    },
    async getSettings() {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/settings`, { headers });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to fetch settings');
      return data.data;
    },
    async updateSettings(settingsData: AdminSettingsPayload) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/settings`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(settingsData),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to save settings');
      return data.data;
    },
    async getClasses() {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/classes`, { headers });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to fetch classes');
      return data.data;
    },
    async createClass(classData: Partial<SchoolClass>) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/classes`, {
        method: 'POST',
        headers,
        body: JSON.stringify(classData),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to create class');
      return data.data;
    },
    async updateClass(id: string, classData: Partial<SchoolClass>) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/classes/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(classData),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to update class');
      return data.data;
    },
    async deleteClass(id: string) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/classes/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to delete class');
      return data.data;
    },
    async getSubjects() {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/subjects`, { headers });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to fetch subjects');
      return data.data;
    },
    async createSubject(subjectData: Partial<Subject>) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/subjects`, {
        method: 'POST',
        headers,
        body: JSON.stringify(subjectData),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to create subject');
      return data.data;
    },
    async updateSubject(id: string, subjectData: Partial<Subject>) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/subjects/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(subjectData),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to update subject');
      return data.data;
    },
    async deleteSubject(id: string) {
      const token = api.token.get();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/admin/subjects/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to delete subject');
      return data.data;
    },
  },

  // Token and Local Storage Helpers

  academic: {
    async request<T = any>(path: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT' = 'GET', body?: unknown) {
      const token = api.token.get();
      const response = await fetch(`${API_BASE_URL}/academic${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload?.success === false) {
        throw new Error(payload?.message || 'The academic request could not be completed.');
      }
      return payload as { success: boolean; data: T };
    },
    years(filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/years${query.size ? `?${query.toString()}` : ''}`);
    },
    directory(filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/directory${query.size ? `?${query.toString()}` : ''}`);
    },
    classes(academicYearId?: string, filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries({ ...filters, ...(academicYearId ? { academicYearId } : {}) }).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/classes${query.size ? `?${query.toString()}` : ''}`);
    },
    subjects(filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/subjects${query.size ? `?${query.toString()}` : ''}`);
    },
    createYear(data: { name: string; startDate: string; endDate: string; isActive: boolean }) { return this.request('/years', 'POST', data); },
    updateYear(yearId: string, data: Record<string, unknown>) { return this.request(`/years/${encodeURIComponent(yearId)}`, 'PATCH', data); },
    createTerm(yearId: string, data: { name: string; startDate: string; endDate: string; isActive?: boolean }) { return this.request(`/years/${encodeURIComponent(yearId)}/terms`, 'POST', data); },
    updateTerm(termId: string, data: Record<string, unknown>) { return this.request(`/terms/${encodeURIComponent(termId)}`, 'PATCH', data); },
    createClass(data: { academicYearId: string; name: string; gradeLevel: string; classTeacherId?: string | null }) { return this.request('/classes', 'POST', data); },
    updateClass(classId: string, data: Record<string, unknown>) { return this.request(`/classes/${encodeURIComponent(classId)}`, 'PATCH', data); },
    createSection(classId: string, name: string) { return this.request(`/classes/${encodeURIComponent(classId)}/sections`, 'POST', { name }); },
    createSubject(data: { code: string; name: string }) { return this.request('/subjects', 'POST', data); },
    assignStudent(data: { studentId: string; academicYearId: string; classId: string; sectionId: string; startDate: string }) { return this.request('/class-assignments', 'POST', data); },
    classAssignments(filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/class-assignments${query.size ? `?${query.toString()}` : ''}`);
    },
    assignSubject(data: { academicYearId: string; classId: string; subjectId: string; teacherId: string }) { return this.request('/subject-assignments', 'POST', data); },
    enrollSubject(data: { studentId: string; classSubjectId: string }) { return this.request('/subject-enrollments', 'POST', data); },
    gradingScale(data: { name: string; bands: { label: string; minimumPercent: number; maximumPercent: number }[] }) { return this.request('/grading-scales', 'POST', data); },
    createTimetable(data: Record<string, unknown>) { return this.request('/timetable', 'POST', data); },
    timetableEntries(filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/timetable/entries${query.size ? `?${query.toString()}` : ''}`);
    },
    updateTimetableEntry(entryId: string, data: Record<string, unknown>) { return this.request(`/timetable/entries/${encodeURIComponent(entryId)}`, 'PATCH', data); },
    timetable(studentId?: string, filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries({ ...filters, ...(studentId ? { studentId } : {}) }).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/timetable/me${query.size ? `?${query.toString()}` : ''}`);
    },
    periods(studentId?: string) {
      const query = studentId ? `?studentId=${encodeURIComponent(studentId)}` : '';
      return this.request(`/periods/me${query}`);
    },
    attendance(studentId?: string, filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries({ ...filters, ...(studentId ? { studentId } : {}) }).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/attendance/me${query.size ? `?${query.toString()}` : ''}`);
    },
    attendanceRecords(filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/attendance/records${query.size ? `?${query.toString()}` : ''}`);
    },
    correctAttendance(recordId: string, data: { status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED'; reason: string }) { return this.request(`/attendance/records/${encodeURIComponent(recordId)}`, 'PATCH', data); },
    results(studentId?: string, filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries({ ...filters, ...(studentId ? { studentId } : {}) }).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/results/me${query.size ? `?${query.toString()}` : ''}`);
    },
    teacherClasses(filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/teacher/classes${query.size ? `?${query.toString()}` : ''}`);
    },
    submitAttendance(data: { classId: string; sectionId: string; classSubjectId?: string; attendanceDate: string; records: { studentId: string; status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED' }[] }) { return this.request('/attendance/sessions', 'POST', data); },
    assessments(termId?: string, filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries({ ...filters, ...(termId ? { termId } : {}) }).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/assessments${query.size ? `?${query.toString()}` : ''}`);
    },
    createAssessment(data: Record<string, unknown>) { return this.request('/assessments', 'POST', data); },
    updateAssessment(assessmentId: string, data: Record<string, unknown>) { return this.request(`/assessments/${encodeURIComponent(assessmentId)}`, 'PATCH', data); },
    assessmentCorrections(assessmentId: string, filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/assessments/${encodeURIComponent(assessmentId)}/corrections${query.size ? `?${query.toString()}` : ''}`);
    },
    markAssessment(assessmentId: string, marks: { studentId: string; marks: number; feedback?: string }[]) { return this.request(`/assessments/${encodeURIComponent(assessmentId)}/marks`, 'PUT', { marks }); },
    correctAssessmentMarks(assessmentId: string, marks: { studentId: string; marks: number; feedback?: string }[], reason: string) { return this.request(`/assessments/${encodeURIComponent(assessmentId)}/marks/correct`, 'PUT', { marks, reason }); },
    publishAssessment(assessmentId: string) { return this.request(`/assessments/${encodeURIComponent(assessmentId)}/publish`, 'PATCH'); },
    resultsAdmin(termId?: string, sectionId?: string, filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams();
      Object.entries(filters).forEach(([key, value]) => { if (value) query.set(key, value); });
      if (termId) query.set('termId', termId);
      if (sectionId) query.set('sectionId', sectionId);
      return this.request(`/results${query.size ? `?${query.toString()}` : ''}`);
    },
    resultCorrections(resultId: string, filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/results/${encodeURIComponent(resultId)}/corrections${query.size ? `?${query.toString()}` : ''}`);
    },
    attendanceCorrections(recordId: string, filters: Record<string, string | undefined> = {}) {
      const query = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return this.request(`/attendance/records/${encodeURIComponent(recordId)}/corrections${query.size ? `?${query.toString()}` : ''}`);
    },
    correctResult(resultId: string, data: { reason: string; subjects: { classSubjectId: string; totalMarks: number; totalMaxMarks: number }[] }) { return this.request(`/results/${encodeURIComponent(resultId)}/correct`, 'PATCH', data); },
    generateResults(termId: string, sectionId: string) { return this.request('/results/generate', 'POST', { termId, sectionId }); },
    publishResults(termId: string, sectionId: string) { return this.request(`/terms/${encodeURIComponent(termId)}/sections/${encodeURIComponent(sectionId)}/results/publish`, 'PATCH'); },
    summary() { return this.request('/reports/summary'); },
  },

  token: {
    get(): string | null {
      if (typeof window === 'undefined') return null;
      return localStorage.getItem('lms_token');
    },
    set(token: string): void {
      if (typeof window === 'undefined') return;
      localStorage.setItem('lms_token', token);
    },
    remove(): void {
      if (typeof window === 'undefined') return;
      localStorage.removeItem('lms_token');
    },
  },

  // 1-on-1 Enrolled Tutor Chat API
  chat: {
    async getContacts(signal?: AbortSignal) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/chat/contacts`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(
          data?.message || `Failed to load chat contacts (HTTP ${res.status})`
        );
      }
      return data;
    },

    async getEligibility(partnerId: string) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/chat/eligibility/${encodeURIComponent(partnerId)}`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return res.json();
    },

    async getMessages(partnerId: string, options?: { after?: string; skipEnrollment?: boolean }) {
      const token = api.token.get();
      const query = new URLSearchParams();
      if (options?.after) query.append('after', options.after);
      if (options?.skipEnrollment) query.append('skipEnrollment', '1');
      const qs = query.toString();
      const res = await fetch(
        `${API_BASE_URL}/chat/messages/${encodeURIComponent(partnerId)}${qs ? `?${qs}` : ''}`,
        {
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        }
      );
      return res.json();
    },

    async sendMessage(data: { receiverId: string; message: string }) {
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL}/chat/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      });
      return res.json();
    },
  },

  user: {
    get(): StoredUser | null {
      if (typeof window === 'undefined') return null;
      const data = localStorage.getItem('lms_user');
      return data ? (JSON.parse(data) as StoredUser) : null;
    },
    set(user: StoredUser): void {
      if (typeof window === 'undefined') return;
      localStorage.setItem('lms_user', JSON.stringify(user));
    },
    remove(): void {
      if (typeof window === 'undefined') return;
      localStorage.removeItem('lms_user');
    },
  },
};
