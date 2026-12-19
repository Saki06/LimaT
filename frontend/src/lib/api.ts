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
import {
  API_BASE_URL,
  ApiError,
  apiRequest,
  apiRequestEnvelope,
  onSessionInvalidated,
  refreshAccessTokenSingleFlight,
  tokenStore,
} from './httpClient';
import {
  extractBackendFeatureFlags,
  type BackendFeatureFlags,
  type TenantMyFeaturesPayload,
} from './featureFlags';
import { getPresignedDownloadUrl, uploadFileAsset } from './fileUpload';

export {
  API_BASE_URL,
  ApiError,
  apiRequest,
  apiRequestEnvelope,
  onSessionInvalidated,
  refreshAccessTokenSingleFlight,
  tokenStore,
};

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
  description?: string | null;
  subject?: string | null;
  gradeLevel?: string | null;
  grade?: string | null;
  priceLkr?: number;
  price?: number;
  billingCycle?: string;
  durationDays?: number;
  liveClassesPerWeek?: number;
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
  refreshToken?: string;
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
  let body: unknown = undefined;
  if (typeof init?.body === 'string') {
    try {
      body = JSON.parse(init.body);
    } catch {
      body = init.body;
    }
  } else if (init?.body !== undefined && init?.body !== null) {
    body = init.body;
  }

  const result = await apiRequest<T>(`/sports${path}`, {
    method: (init?.method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE') || 'GET',
    body,
    headers: init?.headers as Record<string, string> | undefined,
    signal: init?.signal ?? undefined,
  });

  if (result.data === undefined) {
    if (allowEmptyData) return undefined as T;
    throw new Error(result.message || 'Sports response did not include data');
  }
  return result.data;
}

export const api = {
  // S3 Presigned File Upload & Download API (backend-new /api/v1/files)
  files: {
    upload: uploadFileAsset,
    presignDownload: getPresignedDownloadUrl,
  },
  privateFiles: {
    async fetchBlobUrl(path: string): Promise<{ url: string; mimeType: string }> {
      if (!path || !path.startsWith('/api/')) throw new Error('Unsupported private file path.');
      const token = api.token.get();
      const res = await fetch(`${API_BASE_URL.replace(/\/api(?:\/v1)?\/?$/, '')}${path}`, {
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
          const res = await fetch(`${API_BASE_URL.replace(/\/api(?:\/v1)?\/?$/, '')}${path}`, {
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
  // Tutor self-service SaaS subscription (backend-new /api/v1/saas-subscriptions)
  subscription: {
    async getMine() {
      const [subsRes, plansRes, bankRes] = await Promise.all([
        apiRequest<Array<Record<string, unknown>>>('/saas-subscriptions/me', { method: 'GET' }),
        apiRequest<Array<{ planCode: string; name: string; monthlyLkr: number; annualLkr: number }>>(
          '/saas-subscriptions/plans',
          { method: 'GET', auth: false }
        ).catch(() => ({ success: false, data: [] as Array<{ planCode: string; name: string; monthlyLkr: number; annualLkr: number }> })),
        apiRequest<{
          bankName?: string;
          accountName?: string;
          accountNumber?: string;
          branch?: string;
          branchCode?: string;
        }>('/saas-subscriptions/bank-details', { method: 'GET' }).catch(() => ({
          success: false,
          data: { bankName: '', accountName: '', accountNumber: '', branch: '', branchCode: '' },
        })),
      ]);

      const rawList = Array.isArray(subsRes.data) ? subsRes.data : [];
      const plans = Array.isArray(plansRes.data) ? plansRes.data : [];
      const planCodeToKey = (code: string): 'starter' | 'pro' | 'enterprise' => {
        const up = String(code || '').toUpperCase();
        if (up.includes('STUDIO') || up.includes('ENTERPRISE')) return 'enterprise';
        if (up.includes('PRO')) return 'pro';
        return 'starter';
      };
      const planNameForCode = (code: string): string => {
        const match = plans.find((p) => p.planCode === code);
        return match?.name || code;
      };

      const activeSub = rawList.find((s) => String(s.status || '').toUpperCase() === 'ACTIVE');
      const pendingSub = rawList.find((s) => String(s.status || '').toUpperCase() === 'PENDING');
      const decidedSub = rawList.find((s) => {
        const st = String(s.status || '').toUpperCase();
        return st === 'ACTIVE' || st === 'REJECTED' || st === 'APPROVED';
      });

      const activePlanCode = String(activeSub?.planCode || 'SOLO_STARTER');
      const activePlanKey = planCodeToKey(activePlanCode);
      const activePlanMeta = plans.find((p) => p.planCode === activePlanCode);
      const monthlyFeeLkr = activeSub
        ? Number(activeSub.amountLkr ?? activePlanMeta?.monthlyLkr ?? 0)
        : Number(activePlanMeta?.monthlyLkr ?? 0);

      const bank = bankRes.data || {};

      return {
        success: true,
        data: {
          tenant: {
            id: String(activeSub?.tenantId || pendingSub?.tenantId || ''),
            name: '',
            slug: '',
            createdAt: String(activeSub?.createdAt || pendingSub?.createdAt || new Date().toISOString()),
            plan: activePlanKey,
            settings: {
              renewalDate: activeSub?.endDate ? String(activeSub.endDate) : undefined,
              monthlyFeeLkr,
            },
          },
          enrolledStudents: 0,
          bankDetails: {
            bankName: bank.bankName || '',
            accountName: bank.accountName || '',
            accountNumber: bank.accountNumber || '',
            branch: bank.branch || '',
          },
          pendingRequest: pendingSub
            ? {
                plan: planCodeToKey(String(pendingSub.planCode || '')),
                planName: planNameForCode(String(pendingSub.planCode || '')),
                amount: Number(pendingSub.amountLkr ?? 0),
                reference: String(pendingSub.bankRefNo || '—'),
                transferDate: String(pendingSub.createdAt || '').slice(0, 10),
                requestedAt: String(pendingSub.createdAt || new Date().toISOString()),
                hasSlip: Boolean(pendingSub.slipFileAssetId),
              }
            : null,
          lastDecision: decidedSub
            ? {
                status: (String(decidedSub.status).toUpperCase() === 'REJECTED' ? 'REJECTED' : 'APPROVED') as 'APPROVED' | 'REJECTED',
                planName: planNameForCode(String(decidedSub.planCode || '')),
                reason: typeof decidedSub.reviewNotes === 'string' ? decidedSub.reviewNotes : undefined,
                decidedAt: String(decidedSub.reviewedAt || decidedSub.updatedAt || decidedSub.createdAt || new Date().toISOString()),
              }
            : null,
          history: rawList.map((s) => ({
            id: String(s.id || ''),
            amount: Number(s.amountLkr ?? 0),
            currency: 'LKR',
            status: String(s.status || 'PENDING'),
            startDate: String(s.startDate || s.createdAt || ''),
            endDate: s.endDate ? String(s.endDate) : null,
          })),
          plans,
        },
      };
    },

    async getPlans(signal?: AbortSignal) {
      return apiRequest('/saas-subscriptions/plans', { method: 'GET', auth: false, signal });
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
      slipFileAssetId?: string;
      amountLkr?: number;
      billingCycle?: 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
    }) {
      const planCodeMap: Record<'starter' | 'pro' | 'enterprise', 'SOLO_STARTER' | 'SOLO_PRO' | 'SOLO_STUDIO'> = {
        starter: 'SOLO_STARTER',
        pro: 'SOLO_PRO',
        enterprise: 'SOLO_STUDIO',
      };
      const planCode = planCodeMap[data.plan] ?? 'SOLO_STARTER';
      const billingCycle = data.billingCycle ?? 'MONTHLY';

      let resolvedAmountLkr = typeof data.amountLkr === 'number' && data.amountLkr > 0 ? data.amountLkr : 0;
      if (!resolvedAmountLkr) {
        const plansRes = await apiRequest<Array<{ planCode: string; monthlyLkr: number; annualLkr: number }>>(
          '/saas-subscriptions/plans',
          { method: 'GET', auth: false }
        );
        const matched = Array.isArray(plansRes.data)
          ? plansRes.data.find((p) => p.planCode === planCode)
          : undefined;
        if (!matched) {
          throw new ApiError({
            status: 400,
            code: 'INVALID_SAAS_PLAN',
            message: 'Unable to determine plan pricing from backend.',
          });
        }
        resolvedAmountLkr = billingCycle === 'YEARLY' ? matched.annualLkr : matched.monthlyLkr;
      }

      const created = await apiRequest<{ id: string } & Record<string, unknown>>('/saas-subscriptions', {
        method: 'POST',
        body: {
          planCode,
          billingCycle,
          amountLkr: resolvedAmountLkr,
          ...(data.slipFileAssetId ? { slipFileAssetId: data.slipFileAssetId } : {}),
          ...(data.reference ? { bankRefNo: data.reference } : {}),
        },
      });

      const createdId = created.data?.id;
      if (createdId && data.file && !data.slipFileAssetId) {
        const uploaded = await uploadFileAsset({
          file: data.file,
          category: 'SAAS_PAYMENT_EVIDENCE',
          entityId: createdId,
        });
        await apiRequest(`/saas-subscriptions/${encodeURIComponent(createdId)}/slip`, {
          method: 'PATCH',
          body: { slipFileAssetId: uploaded.id },
        });
      }

      const refreshed = await this.getMine();
      return {
        success: true,
        activatedImmediately: false,
        message: 'Subscription payment slip submitted for Super Admin review.',
        data: refreshed.data,
      };
    },

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async cancelPayment(): Promise<any> {
      throw new ApiError({
        status: 501,
        code: 'ENDPOINT_NOT_SUPPORTED',
        message: 'Self-service payment cancellation is not exposed in backend-new.',
      });
    },

    async listRequests() {
      return apiRequest('/saas-subscriptions', { method: 'GET' });
    },

    async getRequestSlip(tenantId: string) {
      return apiRequest(`/super-admin/tenants/${encodeURIComponent(tenantId)}`, { method: 'GET' });
    },

    async getBankDetails() {
      const res = await apiRequestEnvelope<{
        bankName?: string | null;
        accountName?: string | null;
        accountNumber?: string | null;
        branch?: string | null;
        branchCode?: string | null;
      }>('/saas-subscriptions/bank-details', { method: 'GET' });
      if (!res.success || !res.data) return { success: false, data: null };
      return {
        success: true,
        data: {
          bankName: res.data.bankName ?? null,
          accountName: res.data.accountName ?? null,
          accountNumber: res.data.accountNumber ?? null,
          branch: res.data.branch ?? null,
          branchCode: res.data.branchCode ?? null,
          bankAccounts: [],
        },
      };
    },

    async getPaymentMethods(signal?: AbortSignal) {
      // Derived from /tenants/my-features when authenticated; safe defaults when anonymous
      if (!tokenStore.getAccess()) {
        return {
          success: true,
          data: { enableCardPayment: false, enableBankSlip: true },
        };
      }
      const res = await apiRequest<TenantMyFeaturesPayload>('/tenants/my-features', {
        method: 'GET',
        signal,
      });
      const flags = extractBackendFeatureFlags(res.data?.enabledFeatures);
      return {
        success: true,
        data: {
          enableCardPayment: flags.enableCardPayment,
          enableBankSlip: flags.enableBankSlip,
        },
      };
    },

    async updatePaymentMethods(data: { enableCardPayment: boolean; enableBankSlip: boolean; tenantId?: string }) {
      let targetTenantId = data.tenantId?.trim() || '';
      if (!targetTenantId) {
        const list = await apiRequest<Array<{ id: string }>>('/super-admin/tenants?limit=1', { method: 'GET' });
        targetTenantId = Array.isArray(list.data) && list.data[0]?.id ? list.data[0].id : '';
      }
      if (!targetTenantId) {
        throw new ApiError({
          status: 400,
          code: 'NO_TENANT_SELECTED',
          message: 'No tenant available to update payment settings.',
        });
      }
      return apiRequest(`/super-admin/tenants/${encodeURIComponent(targetTenantId)}/features`, {
        method: 'PATCH',
        body: {
          enableCardPayment: data.enableCardPayment,
          enableBankSlip: data.enableBankSlip,
        },
      });
    },

    async updateBankDetails(data: {
      bankName: string;
      accountName: string;
      accountNumber: string;
      branch: string;
      branchCode?: string;
    }) {
      return apiRequest('/super-admin/billing/bank-details', {
        method: 'PATCH',
        body: {
          bankName: data.bankName,
          accountName: data.accountName,
          accountNumber: data.accountNumber,
          branch: data.branch,
          ...(data.branchCode !== undefined ? { branchCode: data.branchCode } : {}),
        },
      });
    },

    async decideRequest(
      subscriptionId: string,
      decision: 'APPROVE' | 'REJECT',
      reason?: string
    ) {
      return apiRequest(`/saas-subscriptions/${encodeURIComponent(subscriptionId)}/review`, {
        method: 'POST',
        body: {
          decision,
          ...(reason ? { reviewNotes: reason } : {}),
        },
      });
    },

    async _send(method: string, path: string, body?: unknown, signal?: AbortSignal) {
      return apiRequest(path, {
        method: method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        body,
        signal,
      });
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
    async getAll(params?: { search?: string; status?: string; limit?: number; page?: number; cursor?: string }) {
      const query = new URLSearchParams();
      if (params?.search) query.append('search', params.search);
      if (params?.status) query.append('status', params.status);
      if (params?.limit) query.append('limit', params.limit.toString());
      if (params?.page) query.append('page', params.page.toString());
      const qs = query.toString();
      return apiRequest(`/super-admin/tenants${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    async create(_data: {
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
    }): Promise<{ success: boolean; data: never }> {
      throw new ApiError({
        status: 501,
        code: 'TENANT_CREATION_VIA_TUTOR_ONBOARDING',
        message: 'Solo Tutor tenants are provisioned via POST /api/v1/teachers/onboard (challenge-first onboarding).',
      });
    },

    async getMyFeatures(signal?: AbortSignal): Promise<{ success: boolean; data?: TenantMyFeaturesPayload }> {
      return apiRequest<TenantMyFeaturesPayload>('/tenants/my-features', { method: 'GET', signal });
    },

    async updateFeatures(
      tenantId: string,
      enabledFeatures: Partial<BackendFeatureFlags> | Record<string, boolean>
    ) {
      const typed = extractBackendFeatureFlags(enabledFeatures);
      return apiRequest(`/super-admin/tenants/${encodeURIComponent(tenantId)}/features`, {
        method: 'PATCH',
        body: typed,
      });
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
      if (data.status) {
        return apiRequest(`/super-admin/tenants/${encodeURIComponent(tenantId)}/status`, {
          method: 'PATCH',
          body: { status: data.status },
        });
      }
      return apiRequest('/tenants/me', {
        method: 'PATCH',
        body: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.contactPhone !== undefined ? { contactPhone: data.contactPhone } : {}),
          ...(data.address !== undefined ? { address: data.address } : {}),
        },
      });
    },

    async getArchived(params?: { page?: number; limit?: number }) {
      const query = new URLSearchParams();
      if (params?.page) query.append('page', String(params.page));
      if (params?.limit) query.append('limit', String(params.limit));
      const qs = query.toString();
      return apiRequest(`/tenants/archived${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    async archive(tenantId: string) {
      return apiRequest(`/tenants/${encodeURIComponent(tenantId)}/archive`, { method: 'PATCH' });
    },

    async restore(tenantId: string) {
      return apiRequest(`/tenants/${encodeURIComponent(tenantId)}/restore`, { method: 'PATCH' });
    },
  },

  // Auth API (backend-new /api/v1/auth & /api/v1/teachers/onboard)
  auth: {
    async login(credentials: { email: string; password: string; expectedRole?: string }): Promise<AuthResponse> {
      try {
        const res = await apiRequest<{
          tokens?: { accessToken?: string; refreshToken?: string };
          accessToken?: string;
          refreshToken?: string;
          token?: string;
          user?: AuthResponse['user'];
        }>('/auth/login', {
          method: 'POST',
          auth: false,
          retryOnUnauthorized: false,
          // Strictly send ONLY email & password per backend-new loginSchema.strict()
          body: { email: credentials.email.trim().toLowerCase(), password: credentials.password },
        });
        const accessToken = res.data?.tokens?.accessToken ?? res.data?.accessToken ?? res.data?.token;
        const refreshToken = res.data?.tokens?.refreshToken ?? res.data?.refreshToken;
        const user = res.data?.user;
        if (credentials.expectedRole && user?.role && user.role !== credentials.expectedRole) {
          return {
            success: false,
            code: 'ROLE_MISMATCH',
            message: `This account is registered as ${user.role}, not ${credentials.expectedRole}. Please switch to the matching portal tab.`,
          };
        }
        return {
          success: true,
          message: res.message,
          token: accessToken,
          refreshToken,
          user,
        };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          return {
            success: false,
            code: err.code,
            message: err.message,
            requiresEmailVerification: err.code === 'EMAIL_NOT_VERIFIED',
          };
        }
        throw err;
      }
    },

    async refresh(): Promise<{ success: boolean; accessToken?: string }> {
      const next = await refreshAccessTokenSingleFlight();
      return next ? { success: true, accessToken: next } : { success: false };
    },

    async googleAuth(data: {
      credential: string;
      requestedRole?: 'student' | 'teacher' | 'parent' | 'admin' | 'super_admin';
      tenantId?: string;
    }): Promise<AuthResponse> {
      try {
        const res = await apiRequest<{
          user: NonNullable<AuthResponse['user']>;
          tokens: { accessToken: string; refreshToken: string; expiresInSeconds?: number };
        }>('/auth/google', {
          method: 'POST',
          auth: false,
          retryOnUnauthorized: false,
          body: {
            credential: data.credential,
            ...(data.requestedRole ? { requestedRole: data.requestedRole } : {}),
            ...(data.tenantId ? { tenantId: data.tenantId } : {}),
          },
        });
        const accessToken = res.data?.tokens?.accessToken;
        const refreshToken = res.data?.tokens?.refreshToken;
        if (accessToken) tokenStore.setAccess(accessToken);
        if (refreshToken) tokenStore.setRefresh(refreshToken);
        return {
          success: true,
          message: res.message,
          token: accessToken,
          refreshToken,
          user: res.data?.user,
        };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          return {
            success: false,
            code: err.code,
            message: err.message,
          };
        }
        return {
          success: false,
          code: 'GOOGLE_AUTH_FAILED',
          message: err instanceof Error ? err.message : 'Google Sign-In failed.',
        };
      }
    },

    async requestRegisterChallenge(data: {
      email: string;
      role: 'STUDENT' | 'PARENT';
      studentIdNo?: string;
    }): Promise<{ success: boolean; message: string; code?: string }> {
      try {
        const res = await apiRequest('/auth/register/challenge', {
          method: 'POST',
          auth: false,
          retryOnUnauthorized: false,
          body: {
            email: data.email.trim().toLowerCase(),
            role: data.role,
            ...(data.studentIdNo?.trim() ? { studentIdNo: data.studentIdNo.trim() } : {}),
          },
        });
        return { success: true, message: res.message || 'Verification challenge sent to your email.' };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          return { success: false, code: err.code, message: err.message };
        }
        throw err;
      }
    },

    async registerStudent(data: {
      challengeToken?: string;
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
      try {
        const body: Record<string, unknown> = {
          firstName: data.firstName.trim(),
          lastName: (data.lastName?.trim() || data.firstName.trim()),
          password: data.password,
          role: 'STUDENT',
          ...(data.referralCode?.trim() ? { referralCode: data.referralCode.trim().toUpperCase() } : {}),
          ...(data.challengeToken ? { challengeToken: data.challengeToken.trim() } : { email: data.email.trim().toLowerCase() }),
        };
        const res = await apiRequest<{
          accessToken?: string;
          refreshToken?: string;
          user?: AuthResponse['user'];
        }>('/auth/register/student', {
          method: 'POST',
          auth: false,
          retryOnUnauthorized: false,
          body,
        });
        return {
          success: true,
          message: res.message,
          token: res.data?.accessToken,
          refreshToken: res.data?.refreshToken,
          user: res.data?.user,
        };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          return { success: false, code: err.code, message: err.message, email: data.email };
        }
        throw err;
      }
    },

    async requestTutorOnboardChallenge(email: string): Promise<{ success: boolean; message: string; code?: string }> {
      try {
        const res = await apiRequest('/teachers/onboard/challenge', {
          method: 'POST',
          auth: false,
          retryOnUnauthorized: false,
          body: { email: email.trim().toLowerCase() },
        });
        return { success: true, message: res.message || 'Solo Tutor onboarding challenge sent to your email.' };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          return { success: false, code: err.code, message: err.message };
        }
        throw err;
      }
    },

    async registerTutor(data: {
      challengeToken?: string;
      firstName: string;
      lastName?: string;
      email: string;
      password: string;
      studioName?: string;
      slug?: string;
      specialization?: string;
      district?: string;
      bio?: string;
      mediums?: string[];
      contactPhone?: string;
      employeeNo?: string;
    }): Promise<AuthResponse> {
      try {
        const first = data.firstName.trim();
        const last = data.lastName?.trim() || first;
        const studioName = (data.studioName?.trim() || `${first} ${last} Studio`).slice(0, 120);
        const derivedSlug = (data.slug?.trim() || `${first}-${last}-studio`)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 46);
        const safeSlug = derivedSlug.length >= 4 ? derivedSlug : `${derivedSlug || 'tutor'}-studio`;
        const body: Record<string, unknown> = {
          firstName: first,
          lastName: last,
          password: data.password,
          studioName,
          slug: safeSlug,
          ...(data.challengeToken ? { challengeToken: data.challengeToken.trim() } : { email: data.email.trim().toLowerCase() }),
          ...(data.specialization ? { specialization: data.specialization.trim() } : {}),
          ...(data.district ? { district: data.district.trim() } : {}),
          ...(data.bio ? { bio: data.bio.trim() } : {}),
          ...(data.mediums && data.mediums.length > 0 ? { mediums: data.mediums } : {}),
          ...(data.contactPhone ? { contactPhone: data.contactPhone.trim() } : {}),
        };
        const res = await apiRequest<{
          accessToken?: string;
          refreshToken?: string;
          user?: AuthResponse['user'];
        }>('/teachers/onboard', {
          method: 'POST',
          auth: false,
          retryOnUnauthorized: false,
          body,
        });
        return {
          success: true,
          message: res.message,
          token: res.data?.accessToken,
          refreshToken: res.data?.refreshToken,
          user: res.data?.user,
        };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          return { success: false, code: err.code, message: err.message, email: data.email };
        }
        throw err;
      }
    },

    async registerParent(data: {
      challengeToken?: string;
      firstName: string;
      lastName?: string;
      email: string;
      password: string;
      phoneNumber?: string;
      childStudentId?: string;
    }): Promise<AuthResponse> {
      try {
        const body: Record<string, unknown> = {
          firstName: data.firstName.trim(),
          lastName: (data.lastName?.trim() || data.firstName.trim()),
          password: data.password,
          role: 'PARENT',
          ...(data.childStudentId?.trim() ? { studentIdNo: data.childStudentId.trim() } : {}),
          ...(data.challengeToken ? { challengeToken: data.challengeToken.trim() } : { email: data.email.trim().toLowerCase() }),
        };
        const res = await apiRequest<{
          accessToken?: string;
          refreshToken?: string;
          user?: AuthResponse['user'];
        }>('/auth/register/parent', {
          method: 'POST',
          auth: false,
          retryOnUnauthorized: false,
          body,
        });
        return {
          success: true,
          message: res.message,
          token: res.data?.accessToken,
          refreshToken: res.data?.refreshToken,
          user: res.data?.user,
        };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          return { success: false, code: err.code, message: err.message, email: data.email };
        }
        throw err;
      }
    },

    async forgotPassword(email: string): Promise<{ success: boolean; message: string; code?: string }> {
      try {
        const res = await apiRequest('/auth/forgot-password', {
          method: 'POST',
          auth: false,
          retryOnUnauthorized: false,
          body: { email: email.trim().toLowerCase() },
        });
        return { success: true, message: res.message || 'Password reset instructions sent.' };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          return { success: false, code: err.code, message: err.message };
        }
        throw err;
      }
    },

    async verifyResetCode(_email: string, _otp: string): Promise<{ success: boolean; message: string; code?: string }> {
      return {
        success: false,
        code: 'ENDPOINT_NOT_SUPPORTED',
        message: 'Submit your reset token and new password directly via password reset.',
      };
    },

    async resetPassword(data: {
      token?: string;
      email?: string;
      otp?: string;
      newPassword: string;
    }): Promise<{ success: boolean; message: string; code?: string }> {
      try {
        const token = (data.token || data.otp || '').trim();
        const res = await apiRequest('/auth/reset-password', {
          method: 'POST',
          auth: false,
          retryOnUnauthorized: false,
          body: { token, newPassword: data.newPassword },
        });
        return { success: true, message: res.message || 'Password updated successfully.' };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          return { success: false, code: err.code, message: err.message };
        }
        throw err;
      }
    },

    async changePassword(data: {
      currentPassword: string;
      newPassword: string;
    }): Promise<{ success: boolean; message: string; code?: string }> {
      try {
        const res = await apiRequest('/auth/change-password', {
          method: 'POST',
          body: { currentPassword: data.currentPassword, newPassword: data.newPassword },
        });
        return { success: true, message: res.message || 'Password changed successfully.' };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          return { success: false, code: err.code, message: err.message };
        }
        throw err;
      }
    },

    async verifyEmail(token: string): Promise<AuthResponse> {
      try {
        const res = await apiRequest<{ verified?: boolean }>('/auth/verify-email', {
          method: 'POST',
          auth: false,
          retryOnUnauthorized: false,
          body: { token: token.trim() },
        });
        return { success: true, verified: true, message: res.message };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          return { success: false, code: err.code, message: err.message };
        }
        throw err;
      }
    },

    async activateAccount(_data: { token: string; password: string }): Promise<{
      success: boolean;
      code?: string;
      message: string;
      requiresLogin?: boolean;
    }> {
      return {
        success: false,
        code: 'ENDPOINT_NOT_SUPPORTED',
        message: 'Account activation endpoint is not used in backend-new; use challenge-first registration or password reset.',
      };
    },

    async resendVerification(email: string): Promise<{
      success: boolean;
      message: string;
      code?: string;
      retryAfterSeconds?: number;
    }> {
      try {
        const res = await apiRequest('/auth/resend-verification', {
          method: 'POST',
          auth: false,
          retryOnUnauthorized: false,
          body: { email: email.trim().toLowerCase() },
        });
        return { success: true, message: res.message || 'Verification email sent.' };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          return { success: false, code: err.code, message: err.message };
        }
        throw err;
      }
    },

    async logout(existingToken?: string | null): Promise<{ success: boolean; message?: string }> {
      const token = existingToken ?? tokenStore.getAccess();
      const refreshToken = tokenStore.getRefresh();
      if (!token) {
        tokenStore.clearAll();
        return { success: true, message: 'No active token' };
      }
      try {
        const res = await apiRequest('/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          retryOnUnauthorized: false,
          body: refreshToken ? { refreshToken } : {},
        });
        return { success: true, message: res.message };
      } catch {
        return { success: false, message: 'Logout request failed' };
      } finally {
        tokenStore.clearAll();
      }
    },
  },

  // Courses & Subjects API (backend-new /api/v1/courses)
  courses: {
    async getAll(params?: { search?: string; tenantId?: string; page?: number; limit?: number; cursor?: string }) {
      const query = new URLSearchParams();
      if (params?.search) query.append('search', params.search);
      if (params?.tenantId) query.append('tenantId', params.tenantId);
      if (params?.page) query.append('page', params.page.toString());
      if (params?.limit) query.append('limit', params.limit.toString());
      if (params?.cursor) query.append('cursor', params.cursor);
      const qs = query.toString();
      return apiRequestEnvelope(`/courses${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    async getMyCourses(params?: { page?: number; limit?: number }) {
      const query = new URLSearchParams();
      if (params?.page) query.append('page', String(params.page));
      if (params?.limit) query.append('limit', String(params.limit));
      const qs = query.toString();
      return apiRequestEnvelope(`/courses/my-courses${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    async getById(id: string) {
      return apiRequestEnvelope(`/courses/${encodeURIComponent(id)}`, { method: 'GET' });
    },

    async create(courseData: {
      title: string;
      code?: string;
      slug?: string;
      description?: string | null;
      subject?: string | null;
      gradeLevel?: string | null;
      medium?: string | null;
      isPublished?: boolean;
      syllabus?: Course['units'] | Record<string, unknown>;
    }) {
      const rawSlugBase = (courseData.slug || courseData.code || courseData.title || 'course')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60);
      const safeBase = rawSlugBase.length >= 2 ? rawSlugBase : 'course';
      const slug = `${safeBase}-${Date.now().toString(36).slice(-4)}`;
      const body: Record<string, unknown> = {
        title: courseData.title.trim(),
        slug,
        isPublished: courseData.isPublished ?? true,
      };
      if (courseData.description !== undefined) body.description = courseData.description;
      if (courseData.subject !== undefined) body.subject = courseData.subject;
      if (courseData.gradeLevel !== undefined) body.gradeLevel = courseData.gradeLevel;
      if (courseData.medium !== undefined) body.medium = courseData.medium;
      return apiRequestEnvelope('/courses', { method: 'POST', body });
    },

    async update(id: string, courseData: {
      title?: string;
      slug?: string;
      code?: string;
      description?: string | null;
      subject?: string | null;
      gradeLevel?: string | null;
      medium?: string | null;
      isPublished?: boolean;
      syllabus?: Course['units'] | Record<string, unknown>;
    }) {
      const body: Record<string, unknown> = {};
      if (courseData.title !== undefined) body.title = courseData.title.trim();
      if (courseData.slug !== undefined) body.slug = courseData.slug.trim().toLowerCase();
      if (courseData.description !== undefined) body.description = courseData.description;
      if (courseData.subject !== undefined) body.subject = courseData.subject;
      if (courseData.gradeLevel !== undefined) body.gradeLevel = courseData.gradeLevel;
      if (courseData.medium !== undefined) body.medium = courseData.medium;
      if (courseData.isPublished !== undefined) body.isPublished = courseData.isPublished;
      if (Object.keys(body).length === 0) {
        return { success: true, data: null, message: 'No course metadata changes to sync' };
      }
      return apiRequestEnvelope(`/courses/${encodeURIComponent(id)}`, { method: 'PATCH', body });
    },

    async createModule(courseId: string, data: { title: string; description?: string | null; orderIndex: number; isPublished?: boolean }) {
      return apiRequestEnvelope(`/courses/${encodeURIComponent(courseId)}/modules`, {
        method: 'POST',
        body: {
          title: data.title.trim(),
          ...(data.description !== undefined ? { description: data.description } : {}),
          orderIndex: Math.max(1, Math.floor(data.orderIndex)),
          isPublished: data.isPublished ?? true,
        },
      });
    },

    async updateModule(courseId: string, moduleId: string, data: { title?: string; description?: string | null; orderIndex?: number; isPublished?: boolean }) {
      const body: Record<string, unknown> = {};
      if (data.title !== undefined) body.title = data.title.trim();
      if (data.description !== undefined) body.description = data.description;
      if (data.orderIndex !== undefined) body.orderIndex = Math.max(1, Math.floor(data.orderIndex));
      if (data.isPublished !== undefined) body.isPublished = data.isPublished;
      return apiRequestEnvelope(`/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(moduleId)}`, {
        method: 'PATCH',
        body,
      });
    },

    async deleteModule(courseId: string, moduleId: string) {
      return apiRequestEnvelope(`/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(moduleId)}`, {
        method: 'DELETE',
      });
    },

    async createLesson(
      courseId: string,
      moduleId: string,
      data: {
        title: string;
        contentType?: 'VIDEO' | 'TEXT' | 'PDF' | 'LINK';
        contentBody?: string | null;
        videoUrl?: string | null;
        fileAssetId?: string | null;
        durationMinutes?: number | null;
        orderIndex: number;
        isFreePreview?: boolean;
        isPublished?: boolean;
      }
    ) {
      return apiRequestEnvelope(
        `/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(moduleId)}/lessons`,
        {
          method: 'POST',
          body: {
            title: data.title.trim(),
            contentType: data.contentType || 'TEXT',
            ...(data.contentBody !== undefined ? { contentBody: data.contentBody } : {}),
            ...(data.videoUrl ? { videoUrl: data.videoUrl } : {}),
            ...(data.fileAssetId ? { fileAssetId: data.fileAssetId } : {}),
            ...(data.durationMinutes ? { durationMinutes: Math.max(1, Math.floor(data.durationMinutes)) } : {}),
            orderIndex: Math.max(1, Math.floor(data.orderIndex)),
            isFreePreview: data.isFreePreview ?? false,
            isPublished: data.isPublished ?? true,
          },
        }
      );
    },

    async updateLesson(
      courseId: string,
      moduleId: string,
      lessonId: string,
      data: {
        title?: string;
        contentType?: 'VIDEO' | 'TEXT' | 'PDF' | 'LINK';
        contentBody?: string | null;
        videoUrl?: string | null;
        fileAssetId?: string | null;
        durationMinutes?: number | null;
        orderIndex?: number;
        isFreePreview?: boolean;
        isPublished?: boolean;
      }
    ) {
      const body: Record<string, unknown> = {};
      if (data.title !== undefined) body.title = data.title.trim();
      if (data.contentType !== undefined) body.contentType = data.contentType;
      if (data.contentBody !== undefined) body.contentBody = data.contentBody;
      if (data.videoUrl !== undefined) body.videoUrl = data.videoUrl || null;
      if (data.fileAssetId !== undefined) body.fileAssetId = data.fileAssetId || null;
      if (data.durationMinutes !== undefined) body.durationMinutes = data.durationMinutes;
      if (data.orderIndex !== undefined) body.orderIndex = Math.max(1, Math.floor(data.orderIndex));
      if (data.isFreePreview !== undefined) body.isFreePreview = data.isFreePreview;
      if (data.isPublished !== undefined) body.isPublished = data.isPublished;
      return apiRequestEnvelope(
        `/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(moduleId)}/lessons/${encodeURIComponent(lessonId)}`,
        { method: 'PATCH', body }
      );
    },

    async deleteLesson(courseId: string, moduleId: string, lessonId: string) {
      return apiRequestEnvelope(
        `/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(moduleId)}/lessons/${encodeURIComponent(lessonId)}`,
        { method: 'DELETE' }
      );
    },

    async delete(id: string) {
      return apiRequestEnvelope(`/courses/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
  },

  // Tutor Study Packages API (backend-new /api/v1/packages & /api/v1/subscriptions)
  packages: {
    async getAll(params?: { search?: string; tenantId?: string; page?: number; limit?: number; cursor?: string }) {
      const query = new URLSearchParams();
      if (params?.search) query.append('search', params.search);
      if (params?.tenantId) query.append('tenantId', params.tenantId);
      if (params?.page) query.append('page', params.page.toString());
      if (params?.limit) query.append('limit', params.limit.toString());
      if (params?.cursor) query.append('cursor', params.cursor);
      const qs = query.toString();
      return apiRequestEnvelope(`/packages${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    async getMyPackages(params?: { page?: number; limit?: number }) {
      const query = new URLSearchParams();
      if (params?.page) query.append('page', String(params.page));
      if (params?.limit) query.append('limit', String(params.limit));
      const qs = query.toString();
      return apiRequestEnvelope(`/packages/my-packages${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    async getById(id: string) {
      return apiRequestEnvelope(`/packages/${encodeURIComponent(id)}`, { method: 'GET' });
    },

    async create(packageData: PackagePayload) {
      const priceVal = packageData.priceLkr ?? packageData.price ?? 0;
      const body: Record<string, unknown> = {
        title: packageData.title.trim(),
        priceLkr: Number(priceVal),
        billingCycle: packageData.billingCycle || 'MONTHLY',
        durationDays: packageData.durationDays ?? 30,
        liveClassesPerWeek: packageData.liveClassesPerWeek !== undefined ? Math.max(0, Math.round(Number(packageData.liveClassesPerWeek) || 0)) : 0,
        isPublished: packageData.isPublished ?? false,
      };
      if (packageData.description !== undefined) body.description = packageData.description;
      if (packageData.subject !== undefined) body.subject = packageData.subject ? String(packageData.subject).trim().slice(0, 80) : null;
      const gradeVal = packageData.gradeLevel ?? packageData.grade;
      if (gradeVal !== undefined) body.gradeLevel = gradeVal ? String(gradeVal).trim().slice(0, 40) : null;
      return apiRequestEnvelope('/packages', { method: 'POST', body });
    },

    async update(id: string, packageData: Partial<PackagePayload>) {
      const body: Record<string, unknown> = {};
      if (packageData.title !== undefined) body.title = packageData.title.trim();
      if (packageData.description !== undefined) body.description = packageData.description;
      if (packageData.subject !== undefined) body.subject = packageData.subject ? String(packageData.subject).trim().slice(0, 80) : null;
      const gradeVal = packageData.gradeLevel ?? packageData.grade;
      if (gradeVal !== undefined) body.gradeLevel = gradeVal ? String(gradeVal).trim().slice(0, 40) : null;
      const priceVal = packageData.priceLkr ?? packageData.price;
      if (priceVal !== undefined) body.priceLkr = Number(priceVal);
      if (packageData.billingCycle !== undefined) body.billingCycle = packageData.billingCycle;
      if (packageData.durationDays !== undefined) body.durationDays = packageData.durationDays;
      if (packageData.liveClassesPerWeek !== undefined) {
        body.liveClassesPerWeek = Math.max(0, Math.round(Number(packageData.liveClassesPerWeek) || 0));
      }
      if (packageData.isPublished !== undefined) body.isPublished = packageData.isPublished;
      return apiRequestEnvelope(`/packages/${encodeURIComponent(id)}`, { method: 'PATCH', body });
    },

    async delete(id: string) {
      return apiRequestEnvelope(`/packages/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    async subscribe(id: string) {
      return apiRequestEnvelope('/subscriptions', {
        method: 'POST',
        body: { packageId: id, paymentMethod: 'BANK_SLIP' },
      });
    },

    async getSubscribers(id: string) {
      return apiRequestEnvelope(`/subscriptions?packageId=${encodeURIComponent(id)}`, { method: 'GET' });
    },

    async getTeacherSubscribers(params?: { status?: string; search?: string }) {
      const query = new URLSearchParams();
      if (params?.status) query.append('status', params.status);
      if (params?.search) query.append('search', params.search);
      const qs = query.toString();
      return apiRequestEnvelope(`/subscriptions${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    async getSubscriptionSlip(subscriptionId: string) {
      const res = await apiRequestEnvelope<{
        slipUrl?: string | null;
        slipFileAssetId?: string | null;
        slipFileName?: string | null;
        slipError?: 'missing_file' | 'unauthorized' | 'unavailable' | null;
        slipErrorMessage?: string | null;
        paymentTransactions?: Array<{ evidenceFileAssetId?: string | null }>;
      }>(`/subscriptions/${encodeURIComponent(subscriptionId)}`, { method: 'GET' });
      if (res.success && res.data && !res.data.slipUrl) {
        const fileAssetId =
          res.data.slipFileAssetId || res.data.paymentTransactions?.[0]?.evidenceFileAssetId || null;
        if (!fileAssetId) {
          res.data.slipError = 'missing_file';
          res.data.slipErrorMessage = 'No bank deposit slip file has been uploaded for this subscription.';
        } else {
          try {
            const presigned = await getPresignedDownloadUrl(fileAssetId);
            res.data.slipUrl = presigned.downloadUrl;
            res.data.slipError = null;
            res.data.slipErrorMessage = null;
          } catch (err: unknown) {
            const status = typeof err === 'object' && err !== null && 'status' in err
              ? Number((err as { status?: number }).status)
              : 0;
            if (status === 401 || status === 403) {
              res.data.slipError = 'unauthorized';
              res.data.slipErrorMessage = 'You are not authorized to view this bank deposit slip.';
            } else {
              res.data.slipError = 'unavailable';
              res.data.slipErrorMessage = 'Bank deposit slip file is currently unavailable or could not be loaded.';
            }
          }
        }
      }
      return res;
    },

    async verifySlip(subscriptionId: string, action: 'APPROVE' | 'REJECT', notes?: string) {
      return apiRequestEnvelope(`/subscriptions/${encodeURIComponent(subscriptionId)}/review`, {
        method: 'POST',
        body: { decision: action, ...(notes ? { paymentNotes: notes } : {}) },
      });
    },
  },

  // Live Video Classes API (backend-new /api/v1/classes)
  liveClasses: {
    async getAll(params?: { status?: string; courseId?: string; packageId?: string }) {
      const query = new URLSearchParams();
      if (params?.status) query.append('status', params.status);
      if (params?.courseId) query.append('courseId', params.courseId);
      const qs = query.toString();
      return apiRequest(`/classes${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    async getById(id: string) {
      return apiRequest(`/classes/${encodeURIComponent(id)}`, { method: 'GET' });
    },

    async create(data: LiveClassPayload & { subject?: string | null; endTime?: string }) {
      const startMs = data.startTime ? new Date(data.startTime).getTime() : Date.now() + 3600_000;
      const safeStartMs = Number.isFinite(startMs) ? startMs : Date.now() + 3600_000;
      const durMins = Number(data.durationMinutes) > 0 ? Number(data.durationMinutes) : 60;
      const startIso = new Date(safeStartMs).toISOString();
      const endIso =
        data.endTime && Number.isFinite(new Date(data.endTime).getTime()) && new Date(data.endTime).getTime() > safeStartMs
          ? new Date(data.endTime).toISOString()
          : new Date(safeStartMs + durMins * 60_000).toISOString();
      const rawPlatform = String(data.platform || 'JITSI').toUpperCase();
      const platform = rawPlatform === 'ZOOM' || rawPlatform === 'GOOGLE_MEET' || rawPlatform === 'JITSI' ? rawPlatform : 'JITSI';
      const body: Record<string, unknown> = {
        title: (data.title || 'Live Class').trim(),
        platform,
        meetingUrl: data.meetingUrl || 'https://meet.jit.si/newtoz-live-session',
        startTime: startIso,
        endTime: endIso,
      };
      const subj = data.subject ?? data.topic;
      if (subj) body.subject = String(subj).trim().slice(0, 80);
      if (data.courseId) body.courseId = data.courseId;
      if (data.packageId) body.packageId = data.packageId;
      if (data.meetingId) body.meetingId = String(data.meetingId).trim().slice(0, 120);
      if (data.passcode) body.passcode = String(data.passcode).trim().slice(0, 64);
      return apiRequest('/classes', { method: 'POST', body });
    },

    async update(id: string, data: Partial<LiveClassPayload> & { status?: string; subject?: string | null; endTime?: string }) {
      const body: Record<string, unknown> = {};
      if (data.title !== undefined) body.title = data.title.trim();
      const subj = data.subject ?? data.topic;
      if (subj !== undefined) body.subject = subj ? String(subj).trim().slice(0, 80) : null;
      if (data.meetingUrl !== undefined && data.meetingUrl) body.meetingUrl = data.meetingUrl;
      if (data.recordingUrl !== undefined) body.recordingUrl = data.recordingUrl || null;
      if (data.startTime !== undefined) {
        const sMs = new Date(data.startTime).getTime();
        if (Number.isFinite(sMs)) {
          body.startTime = new Date(sMs).toISOString();
          if (data.endTime) {
            body.endTime = new Date(data.endTime).toISOString();
          } else if (data.durationMinutes) {
            body.endTime = new Date(sMs + Math.max(15, Number(data.durationMinutes)) * 60_000).toISOString();
          }
        }
      } else if (data.endTime !== undefined) {
        body.endTime = new Date(data.endTime).toISOString();
      }
      if (data.status !== undefined) body.status = String(data.status).toUpperCase();
      return apiRequest(`/classes/${encodeURIComponent(id)}`, { method: 'PATCH', body });
    },

    async updateStatus(id: string, status: 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'CANCELLED') {
      return apiRequest(`/classes/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: { status },
      });
    },

    async delete(id: string) {
      return apiRequest(`/classes/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    async join(id: string) {
      return apiRequest(`/classes/${encodeURIComponent(id)}/attendance/join`, { method: 'POST', body: {} });
    },

    async leave(id: string) {
      return apiRequest(`/classes/${encodeURIComponent(id)}/attendance/leave`, { method: 'PATCH', body: {} });
    },

    async getAttendance(id: string) {
      return apiRequestEnvelope<Array<{
        id: string;
        sessionId: string;
        studentId: string;
        studentUserId?: string | null;
        studentName: string;
        studentEmail?: string | null;
        joinedAt: string;
        leftAt?: string | null;
        durationSeconds: number;
      }>>(`/classes/${encodeURIComponent(id)}/attendance`, { method: 'GET' });
    },
  },

  // Assignments & Homework Grading API
  assignments: {
    async getAll(params?: { courseId?: string; status?: string; subjectName?: string; search?: string; limit?: number; cursor?: string }) {
      const query = new URLSearchParams();
      if (params?.courseId) query.append('courseId', params.courseId);
      if (params?.status) query.append('status', params.status);
      if (params?.subjectName) query.append('subjectName', params.subjectName);
      if (params?.search) query.append('search', params.search);
      if (params?.limit) query.append('limit', params.limit.toString());
      if (params?.cursor) query.append('cursor', params.cursor);
      const qs = query.toString();
      return apiRequestEnvelope(`/assignments${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    async getById(id: string) {
      return apiRequestEnvelope(`/assignments/${encodeURIComponent(id)}`, { method: 'GET' });
    },

    async uploadAttachment(id: string, file: File) {
      const uploaded = await uploadFileAsset({
        file,
        category: 'ASSIGNMENT_ATTACHMENT',
        entityId: id,
      });
      return apiRequest(`/assignments/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { attachmentFileAssetId: uploaded.id },
      });
    },

    async create(data: {
      title: string;
      description?: string | null;
      instructions?: string;
      courseId?: string;
      subjectName?: string;
      topicName?: string;
      dueDate?: string;
      maxMarks?: number;
      status?: string;
      attachmentUrl?: string;
      attachmentName?: string;
      attachmentFileAssetId?: string | null;
    }) {
      const parsedDue = data.dueDate ? new Date(data.dueDate) : new Date(Date.now() + 7 * 86400_000);
      const isoDue = Number.isFinite(parsedDue.getTime()) ? parsedDue.toISOString() : new Date(Date.now() + 7 * 86400_000).toISOString();
      const rawStatus = String(data.status || 'PUBLISHED').toUpperCase();
      const status = rawStatus === 'DRAFT' || rawStatus === 'CLOSED' ? rawStatus : 'PUBLISHED';
      const body: Record<string, unknown> = {
        courseId: data.courseId,
        title: data.title.trim(),
        dueDate: isoDue,
        maxMarks: Number(data.maxMarks) > 0 ? Math.floor(Number(data.maxMarks)) : 100,
        status,
      };
      const desc = data.description ?? data.instructions;
      if (desc !== undefined) body.description = desc ? String(desc).trim() : null;
      if (data.subjectName !== undefined) body.subjectName = data.subjectName ? String(data.subjectName).trim().slice(0, 120) : null;
      if (data.topicName !== undefined) body.topicName = data.topicName ? String(data.topicName).trim().slice(0, 120) : null;
      if (data.attachmentFileAssetId !== undefined) body.attachmentFileAssetId = data.attachmentFileAssetId;
      return apiRequestEnvelope('/assignments', { method: 'POST', body });
    },

    async update(
      id: string,
      data: {
        title?: string;
        description?: string | null;
        instructions?: string;
        courseId?: string;
        subjectName?: string;
        topicName?: string;
        dueDate?: string;
        maxMarks?: number;
        status?: string;
        attachmentUrl?: string;
        attachmentName?: string;
        attachmentFileAssetId?: string | null;
      }
    ) {
      const body: Record<string, unknown> = {};
      if (data.title !== undefined) body.title = data.title.trim();
      const desc = data.description ?? data.instructions;
      if (desc !== undefined) body.description = desc ? String(desc).trim() : null;
      if (data.subjectName !== undefined) body.subjectName = data.subjectName ? String(data.subjectName).trim().slice(0, 120) : null;
      if (data.topicName !== undefined) body.topicName = data.topicName ? String(data.topicName).trim().slice(0, 120) : null;
      if (data.maxMarks !== undefined) body.maxMarks = Math.max(1, Math.floor(Number(data.maxMarks)));
      if (data.dueDate !== undefined) {
        const parsed = new Date(data.dueDate);
        if (Number.isFinite(parsed.getTime())) body.dueDate = parsed.toISOString();
      }
      if (data.status !== undefined) {
        const s = String(data.status).toUpperCase();
        if (s === 'DRAFT' || s === 'PUBLISHED' || s === 'CLOSED') body.status = s;
      }
      if (data.attachmentFileAssetId !== undefined) body.attachmentFileAssetId = data.attachmentFileAssetId;
      return apiRequestEnvelope(`/assignments/${encodeURIComponent(id)}`, { method: 'PATCH', body });
    },

    async delete(id: string) {
      return apiRequestEnvelope(`/assignments/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    async submit(id: string, data: { textContent?: string; submissionFileAssetId?: string; file?: File }) {
      let submissionFileAssetId = data.submissionFileAssetId;
      if (!submissionFileAssetId && data.file) {
        const uploaded = await uploadFileAsset({
          file: data.file,
          category: 'ASSIGNMENT_SUBMISSION',
          entityId: id,
        });
        submissionFileAssetId = uploaded.id;
      }
      return apiRequest(`/assignments/${encodeURIComponent(id)}/submissions`, {
        method: 'POST',
        body: {
          ...(data.textContent !== undefined ? { textContent: data.textContent } : {}),
          ...(submissionFileAssetId ? { submissionFileAssetId } : {}),
        },
      });
    },

    async gradeSubmission(
      submissionId: string,
      data: { marksObtained: number; teacherFeedback?: string; status?: string; assignmentId?: string }
    ) {
      const path = data.assignmentId
        ? `/assignments/${encodeURIComponent(data.assignmentId)}/submissions/${encodeURIComponent(submissionId)}/grade`
        : `/assignments/submissions/${encodeURIComponent(submissionId)}/grade`;
      const rawStatus = String(data.status || 'MARKED').toUpperCase();
      const normalizedStatus = rawStatus === 'RESULT_RELEASED' || rawStatus === 'RELEASED' ? 'RESULT_RELEASED' : 'MARKED';
      return apiRequestEnvelope(path, {
        method: 'PATCH',
        body: {
          marksObtained: Number(data.marksObtained),
          ...(data.teacherFeedback !== undefined ? { teacherFeedback: data.teacherFeedback } : {}),
          status: normalizedStatus,
        },
      });
    },

    async getSubmissions(id: string) {
      return apiRequestEnvelope(`/assignments/${encodeURIComponent(id)}/submissions`, { method: 'GET' });
    },

    async getTeacherSubmissions(params?: { status?: string; assignmentId?: string; search?: string; page?: number; limit?: number }) {
      const query = new URLSearchParams();
      if (params?.status) query.append('status', params.status);
      if (params?.assignmentId) query.append('assignmentId', params.assignmentId);
      if (params?.search) query.append('search', params.search);
      if (params?.page) query.append('page', String(params.page));
      if (params?.limit) query.append('limit', String(params.limit));
      const qs = query.toString();
      return apiRequestEnvelope(`/assignments/teacher/submissions${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    async extendDeadline(id: string, data: { extensionHours?: number; newDueDate?: string }) {
      return apiRequestEnvelope(`/assignments/${encodeURIComponent(id)}/extend-deadline`, {
        method: 'PATCH',
        body: data,
      });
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
      const query = new URLSearchParams();
      if (params?.resourceType) query.append('resourceType', params.resourceType);
      if (params?.subject) query.append('subject', params.subject);
      if (params?.year) query.append('year', params.year.toString());
      if (params?.medium) query.append('medium', params.medium);
      if (params?.examType) query.append('examType', params.examType);
      if (params?.search) query.append('search', params.search);
      if (params?.mine) query.append('mine', 'true');
      const qs = query.toString();
      const res = await apiRequestEnvelope(`/resources${qs ? `?${qs}` : ''}`, { method: 'GET' });
      if (res.success && Array.isArray(res.data)) {
        res.data = res.data.map((item: Record<string, unknown>) => {
          const meta =
            item.metadataJson && typeof item.metadataJson === 'object' && !Array.isArray(item.metadataJson)
              ? (item.metadataJson as Record<string, unknown>)
              : null;
          return meta ? { ...meta, ...item } : item;
        });
      }
      return res;
    },

    async getById(id: string) {
      const res = await apiRequestEnvelope(`/resources/${encodeURIComponent(id)}`, { method: 'GET' });
      if (res.success && res.data && typeof res.data === 'object') {
        const raw = res.data as Record<string, unknown>;
        const meta =
          raw.metadataJson && typeof raw.metadataJson === 'object' && !Array.isArray(raw.metadataJson)
            ? (raw.metadataJson as Record<string, unknown>)
            : null;
        if (meta) {
          res.data = { ...meta, ...raw };
        }
      }
      return res;
    },

    async uploadFile(
      file: File,
      _category: 'RESOURCE_DOCUMENT' | 'RESOURCE_MARKING_SCHEME' = 'RESOURCE_DOCUMENT',
      entityId?: string
    ): Promise<{
      success: boolean;
      message?: string;
      data: (Awaited<ReturnType<typeof uploadFileAsset>> & { fileUrl?: string; fileName?: string; fileSize?: string; fileType?: string }) | null;
    }> {
      if (!entityId) {
        return {
          success: false,
          message: 'Resource entityId is required for presigned MinIO upload (create resource before uploading file).',
          data: null,
        };
      }
      const uploaded = await uploadFileAsset({
        file,
        category: 'LIBRARY_RESOURCE',
        entityId,
      });
      return {
        success: true,
        data: {
          ...uploaded,
          fileUrl: uploaded.id,
          fileName: uploaded.originalFileName || file.name,
          fileSize: `${Math.max(1, Math.round(file.size / 1024))} KB`,
          fileType: file.type,
        },
      };
    },

    async getFileBlob(fileIdOrUrl: string): Promise<Blob> {
      const uuidMatch = /([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})/i.exec(fileIdOrUrl);
      if (!uuidMatch) throw new Error('Invalid resource file reference');
      const presigned = await getPresignedDownloadUrl(uuidMatch[1]);
      const response = await fetch(presigned.downloadUrl, { cache: 'no-store' });
      if (!response.ok) throw new Error('Resource file is unavailable');
      return response.blob();
    },

    async create(data: ResourcePayload & { file?: File; fileAssetId?: string | null; packageId?: string | null; metadataJson?: Record<string, unknown> | null }) {
      const rawType = String(data.resourceType || 'OTHER').toUpperCase();
      const resourceType =
        rawType === 'PAST_PAPER' || rawType === 'TUTE' || rawType === 'NOTES' || rawType === 'BOOK' || rawType === 'VIDEO_LINK'
          ? rawType
          : 'OTHER';
      const rawStatus = String((data as { status?: string }).status || '').toLowerCase();
      const rawVis = String(data.visibility || 'PUBLIC').toUpperCase();
      const visibility =
        rawStatus === 'draft' || rawStatus === 'unpublished'
          ? 'SUBSCRIBERS_ONLY'
          : rawVis === 'SUBSCRIBERS_ONLY'
            ? 'SUBSCRIBERS_ONLY'
            : 'PUBLIC';
      const body: Record<string, unknown> = {
        title: String(data.title || 'Untitled Resource').trim(),
        resourceType,
        visibility,
      };
      if (data.description !== undefined) body.description = data.description ? String(data.description).trim() : null;
      if (data.packageId) body.packageId = data.packageId;
      if (data.fileAssetId) body.fileAssetId = data.fileAssetId;

      const metaSrc = data as Record<string, unknown>;
      const metadata: Record<string, unknown> = {};
      if (rawStatus === 'draft' || rawStatus === 'published' || rawStatus === 'unpublished') {
        metadata.status = rawStatus;
      }
      if (metaSrc.subject !== undefined) metadata.subject = metaSrc.subject ? String(metaSrc.subject).trim() : null;
      if (metaSrc.topic !== undefined) metadata.topic = metaSrc.topic ? String(metaSrc.topic).trim() : null;
      if (metaSrc.allowDownload !== undefined) metadata.allowDownload = Boolean(metaSrc.allowDownload);
      if (metaSrc.coverImage !== undefined) metadata.coverImage = metaSrc.coverImage ? String(metaSrc.coverImage).trim() : null;
      if (metaSrc.year !== undefined && metaSrc.year !== '') {
        const y = Number(metaSrc.year);
        if (Number.isInteger(y)) metadata.year = y;
      }
      if (metaSrc.medium !== undefined) metadata.medium = metaSrc.medium ? String(metaSrc.medium).trim() : null;
      if (metaSrc.examType !== undefined) metadata.examType = metaSrc.examType ? String(metaSrc.examType).trim() : null;
      if (metaSrc.paperPart !== undefined) metadata.paperPart = metaSrc.paperPart ? String(metaSrc.paperPart).trim() : null;
      if (metaSrc.markingSchemeNotes !== undefined) metadata.markingSchemeNotes = metaSrc.markingSchemeNotes ? String(metaSrc.markingSchemeNotes).trim() : null;
      if (metaSrc.timeAllowedMinutes !== undefined && metaSrc.timeAllowedMinutes !== '') {
        const mins = Number(metaSrc.timeAllowedMinutes);
        if (Number.isInteger(mins) && mins > 0) metadata.timeAllowedMinutes = mins;
      }
      if (data.metadataJson === null) {
        body.metadataJson = null;
      } else if (Object.keys(metadata).length > 0) {
        body.metadataJson = metadata;
      }

      const created = await apiRequestEnvelope<{ id: string } & Record<string, unknown>>('/resources', {
        method: 'POST',
        body,
      });

      if (created.success && created.data?.id && data.file) {
        const uploaded = await uploadFileAsset({
          file: data.file,
          category: 'LIBRARY_RESOURCE',
          entityId: created.data.id,
        });
        await apiRequestEnvelope(`/resources/${encodeURIComponent(created.data.id)}`, {
          method: 'PATCH',
          body: { fileAssetId: uploaded.id },
        });
        created.data.fileAssetId = uploaded.id;
      }
      if (created.success && created.data?.metadataJson && typeof created.data.metadataJson === 'object' && !Array.isArray(created.data.metadataJson)) {
        created.data = { ...(created.data.metadataJson as Record<string, unknown>), ...created.data };
      }
      return created;
    },

    async update(id: string, data: Partial<ResourcePayload> & { fileAssetId?: string | null; packageId?: string | null; metadataJson?: Record<string, unknown> | null }) {
      const body: Record<string, unknown> = {};
      if (data.title !== undefined) body.title = String(data.title).trim();
      if (data.description !== undefined) body.description = data.description ? String(data.description).trim() : null;
      if (data.resourceType !== undefined) {
        const rawType = String(data.resourceType).toUpperCase();
        body.resourceType =
          rawType === 'PAST_PAPER' || rawType === 'TUTE' || rawType === 'NOTES' || rawType === 'BOOK' || rawType === 'VIDEO_LINK'
            ? rawType
            : 'OTHER';
      }
      const rawStatus = String((data as { status?: string }).status || '').toLowerCase();
      if (rawStatus === 'draft' || rawStatus === 'unpublished') {
        body.visibility = 'SUBSCRIBERS_ONLY';
      } else if (data.visibility !== undefined) {
        const rawVis = String(data.visibility).toUpperCase();
        body.visibility = rawVis === 'SUBSCRIBERS_ONLY' ? 'SUBSCRIBERS_ONLY' : 'PUBLIC';
      }
      if (data.packageId !== undefined) body.packageId = data.packageId || null;
      if (data.fileAssetId !== undefined) body.fileAssetId = data.fileAssetId || null;

      const metaSrc = data as Record<string, unknown>;
      const metadata: Record<string, unknown> = {};
      if (rawStatus === 'draft' || rawStatus === 'published' || rawStatus === 'unpublished') {
        metadata.status = rawStatus;
      }
      if (metaSrc.subject !== undefined) metadata.subject = metaSrc.subject ? String(metaSrc.subject).trim() : null;
      if (metaSrc.topic !== undefined) metadata.topic = metaSrc.topic ? String(metaSrc.topic).trim() : null;
      if (metaSrc.allowDownload !== undefined) metadata.allowDownload = Boolean(metaSrc.allowDownload);
      if (metaSrc.coverImage !== undefined) metadata.coverImage = metaSrc.coverImage ? String(metaSrc.coverImage).trim() : null;
      if (metaSrc.year !== undefined) {
        const y = metaSrc.year === '' || metaSrc.year === null ? null : Number(metaSrc.year);
        if (y === null || Number.isInteger(y)) metadata.year = y;
      }
      if (metaSrc.medium !== undefined) metadata.medium = metaSrc.medium ? String(metaSrc.medium).trim() : null;
      if (metaSrc.examType !== undefined) metadata.examType = metaSrc.examType ? String(metaSrc.examType).trim() : null;
      if (metaSrc.paperPart !== undefined) metadata.paperPart = metaSrc.paperPart ? String(metaSrc.paperPart).trim() : null;
      if (metaSrc.markingSchemeNotes !== undefined) metadata.markingSchemeNotes = metaSrc.markingSchemeNotes ? String(metaSrc.markingSchemeNotes).trim() : null;
      if (metaSrc.timeAllowedMinutes !== undefined) {
        const mins = metaSrc.timeAllowedMinutes === '' || metaSrc.timeAllowedMinutes === null ? null : Number(metaSrc.timeAllowedMinutes);
        if (mins === null || (Number.isInteger(mins) && mins > 0)) metadata.timeAllowedMinutes = mins;
      }
      if (data.metadataJson === null) {
        body.metadataJson = null;
      } else if (Object.keys(metadata).length > 0) {
        body.metadataJson = metadata;
      }

      const res = await apiRequestEnvelope<Record<string, unknown>>(`/resources/${encodeURIComponent(id)}`, { method: 'PATCH', body });
      if (res.success && res.data?.metadataJson && typeof res.data.metadataJson === 'object' && !Array.isArray(res.data.metadataJson)) {
        res.data = { ...(res.data.metadataJson as Record<string, unknown>), ...res.data };
      }
      return res;
    },

    async delete(id: string) {
      return apiRequestEnvelope(`/resources/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    async recordView(id: string) {
      return apiRequestEnvelope(`/resources/${encodeURIComponent(id)}/view`, { method: 'POST', body: {} });
    },

    async recordDownload(id: string) {
      return apiRequestEnvelope(`/resources/${encodeURIComponent(id)}/download`, { method: 'POST', body: {} });
    },

    async getSaved() {
      if (!tokenStore.getAccess()) return { success: true, data: [] as string[] };
      return apiRequestEnvelope('/resources/saved', { method: 'GET' });
    },

    async toggleSave(id: string) {
      if (!tokenStore.getAccess()) return { success: false, message: 'Authentication required' };
      return apiRequestEnvelope(`/resources/${encodeURIComponent(id)}/bookmark`, { method: 'POST', body: {} });
    },
  },

  // Online Quizzes & MCQs API (backend-new /api/v1/quizzes)
  quizzes: {
    async getAll(params?: { courseId?: string; search?: string }): Promise<{
      success: boolean;
      data: Array<Quiz | StudentQuiz>;
    }> {
      const query = new URLSearchParams();
      if (params?.courseId) query.append('courseId', params.courseId);
      if (params?.search) query.append('search', params.search);
      const qs = query.toString();
      const res = await apiRequestEnvelope<Array<Quiz | StudentQuiz>>(`/quizzes${qs ? `?${qs}` : ''}`, { method: 'GET' });
      return { success: res.success, data: res.data ?? [] };
    },

    async getById(id: string): Promise<{ success: boolean; data: Quiz | StudentQuiz }> {
      const res = await apiRequestEnvelope<Quiz | StudentQuiz>(`/quizzes/${encodeURIComponent(id)}`, { method: 'GET' });
      return { success: res.success, data: res.data as Quiz | StudentQuiz };
    },

    async create(data: Partial<Quiz> & Record<string, unknown>) {
      const rawStatus = String(data.status || 'DRAFT').toUpperCase();
      const targetStatus = rawStatus === 'PUBLISHED' || rawStatus === 'CLOSED' ? rawStatus : 'DRAFT';
      const questionsList = Array.isArray(data.questions) ? (data.questions as unknown as Array<Record<string, unknown>>) : [];
      const body: Record<string, unknown> = {
        courseId: data.courseId,
        title: String(data.title || 'Untitled Quiz').trim(),
        durationMinutes: Math.max(1, Math.floor(Number(data.durationMinutes) || 30)),
        maxMarks: Math.max(1, Math.floor(Number(data.maxMarks ?? data.totalMarks) || 100)),
        maxAttempts: data.maxAttempts !== undefined ? data.maxAttempts : (data.allowRetake ? 3 : 1),
        // Create as DRAFT first if questions need to be attached before publishing
        status: questionsList.length > 0 ? 'DRAFT' : targetStatus,
      };
      const desc = (data.description ?? data.instructions) as string | undefined;
      if (desc !== undefined) body.description = desc ? String(desc).trim() : null;
      if (data.topicName !== undefined) body.topicName = data.topicName ? String(data.topicName).trim().slice(0, 120) : null;
      if (data.dueDate) {
        const parsed = new Date(String(data.dueDate));
        if (Number.isFinite(parsed.getTime())) body.dueDate = parsed.toISOString();
      }

      const created = await apiRequestEnvelope<Quiz & { id: string }>('/quizzes', { method: 'POST', body });
      if (created.success && created.data?.id && questionsList.length > 0) {
        const quizId = created.data.id;
        for (let i = 0; i < questionsList.length; i++) {
          const q = questionsList[i];
          const qTypeRaw = String(q.questionType || q.type || 'MCQ').toUpperCase();
          const questionType =
            qTypeRaw === 'MULTI_SELECT' || qTypeRaw === 'TRUE_FALSE' || qTypeRaw === 'SHORT_ANSWER'
              ? qTypeRaw
              : qTypeRaw === 'NUMERICAL'
                ? 'SHORT_ANSWER'
                : 'MCQ';
          const options = Array.isArray(q.optionsJson ?? q.options)
            ? ((q.optionsJson ?? q.options) as string[]).map((o) => String(o).trim()).filter(Boolean)
            : undefined;
          let correctAnswer: unknown = q.correctAnswerJson ?? q.correctAnswer ?? q.correctOptionIndex;
          if (typeof correctAnswer === 'number' && options && options[correctAnswer] !== undefined) {
            correctAnswer = options[correctAnswer];
          }
          await apiRequestEnvelope(`/quizzes/${encodeURIComponent(quizId)}/questions`, {
            method: 'POST',
            body: {
              orderIndex: i + 1,
              questionType,
              prompt: String(q.prompt || q.questionText || `Question ${i + 1}`).trim(),
              ...(options && options.length >= 2 ? { optionsJson: options } : {}),
              marks: Math.max(1, Math.floor(Number(q.marks) || 10)),
              correctAnswerJson: correctAnswer ?? (options?.[0] || 'A'),
              ...(q.explanation ? { explanation: String(q.explanation).trim() } : {}),
            },
          });
        }
        if (targetStatus !== 'DRAFT') {
          await apiRequest(`/quizzes/${encodeURIComponent(quizId)}`, {
            method: 'PATCH',
            body: { status: targetStatus },
          });
        }
      }
      return created;
    },

    async createQuestion(quizId: string, data: {
      orderIndex: number;
      questionType: 'MCQ' | 'MULTI_SELECT' | 'TRUE_FALSE' | 'SHORT_ANSWER';
      prompt: string;
      optionsJson?: string[] | null;
      marks?: number;
      correctAnswerJson: unknown;
      explanation?: string | null;
    }) {
      return apiRequestEnvelope(`/quizzes/${encodeURIComponent(quizId)}/questions`, {
        method: 'POST',
        body: data,
      });
    },

    async updateQuestion(quizId: string, questionId: string, data: Record<string, unknown>) {
      return apiRequestEnvelope(`/quizzes/${encodeURIComponent(quizId)}/questions/${encodeURIComponent(questionId)}`, {
        method: 'PATCH',
        body: data,
      });
    },

    async deleteQuestion(quizId: string, questionId: string) {
      return apiRequestEnvelope(`/quizzes/${encodeURIComponent(quizId)}/questions/${encodeURIComponent(questionId)}`, {
        method: 'DELETE',
      });
    },

    async update(id: string, data: Partial<Quiz> & Record<string, unknown>) {
      const body: Record<string, unknown> = {};
      if (data.title !== undefined) body.title = String(data.title).trim();
      const desc = (data.description ?? data.instructions) as string | undefined;
      if (desc !== undefined) body.description = desc ? String(desc).trim() : null;
      if (data.topicName !== undefined) body.topicName = data.topicName ? String(data.topicName).trim().slice(0, 120) : null;
      if (data.durationMinutes !== undefined) body.durationMinutes = Math.max(1, Math.floor(Number(data.durationMinutes)));
      if (data.maxMarks !== undefined || data.totalMarks !== undefined) {
        body.maxMarks = Math.max(1, Math.floor(Number(data.maxMarks ?? data.totalMarks)));
      }
      if (data.maxAttempts !== undefined) {
        body.maxAttempts = data.maxAttempts;
      } else if (data.allowRetake !== undefined) {
        body.maxAttempts = data.allowRetake ? 3 : 1;
      }
      if (data.dueDate !== undefined) {
        if (!data.dueDate) {
          body.dueDate = null;
        } else {
          const parsed = new Date(String(data.dueDate));
          if (Number.isFinite(parsed.getTime())) body.dueDate = parsed.toISOString();
        }
      }
      if (data.status !== undefined) {
        const s = String(data.status).toUpperCase();
        if (s === 'DRAFT' || s === 'PUBLISHED' || s === 'CLOSED') body.status = s;
      }
      const updatedRes = await apiRequest(`/quizzes/${encodeURIComponent(id)}`, { method: 'PATCH', body });

      // CRIT-16: Synchronize quiz questions when provided during edit
      if (Array.isArray(data.questions)) {
        const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        const incomingQuestions = data.questions as unknown as Array<Record<string, unknown>>;
        const existingQuiz = await apiRequestEnvelope<{ questions?: Array<{ id: string }> }>(
          `/quizzes/${encodeURIComponent(id)}`,
          { method: 'GET' }
        ).catch(() => ({ success: false, data: { questions: [] as Array<{ id: string }> } }));
        const existingIds = new Set(
          Array.isArray(existingQuiz.data?.questions)
            ? existingQuiz.data.questions.map((q) => q.id).filter(Boolean)
            : []
        );
        const keptIds = new Set<string>();

        for (let i = 0; i < incomingQuestions.length; i++) {
          const q = incomingQuestions[i];
          const qTypeRaw = String(q.questionType || q.type || 'MCQ').toUpperCase();
          const questionType: 'MCQ' | 'MULTI_SELECT' | 'TRUE_FALSE' | 'SHORT_ANSWER' =
            qTypeRaw === 'MULTI_SELECT' || qTypeRaw === 'TRUE_FALSE' || qTypeRaw === 'SHORT_ANSWER'
              ? qTypeRaw
              : qTypeRaw === 'NUMERICAL'
                ? 'SHORT_ANSWER'
                : 'MCQ';
          const options = Array.isArray(q.optionsJson ?? q.options)
            ? ((q.optionsJson ?? q.options) as string[]).map((o) => String(o).trim()).filter(Boolean)
            : undefined;
          let correctAnswer: unknown = q.correctAnswerJson ?? q.correctAnswer ?? q.correctOptionIndex;
          if (typeof correctAnswer === 'number' && options && options[correctAnswer] !== undefined) {
            correctAnswer = options[correctAnswer];
          }
          const questionBody = {
            orderIndex: i + 1,
            questionType,
            prompt: String(q.prompt || q.questionText || `Question ${i + 1}`).trim(),
            ...(options && options.length >= 2 ? { optionsJson: options } : {}),
            marks: Math.max(1, Math.floor(Number(q.marks) || 10)),
            correctAnswerJson: correctAnswer ?? (options?.[0] || 'A'),
            ...(q.explanation !== undefined ? { explanation: q.explanation ? String(q.explanation).trim() : null } : {}),
          };

          const rawQId = typeof q.id === 'string' ? q.id : '';
          if (rawQId && uuidPattern.test(rawQId) && existingIds.has(rawQId)) {
            keptIds.add(rawQId);
            await this.updateQuestion(id, rawQId, questionBody);
          } else {
            await this.createQuestion(id, questionBody);
          }
        }

        for (const existingId of existingIds) {
          if (!keptIds.has(existingId)) {
            await this.deleteQuestion(id, existingId);
          }
        }
      }

      return updatedRes;
    },

    async delete(id: string) {
      return apiRequest(`/quizzes/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    async startAttempt(id: string): Promise<{
      success: boolean;
      data: {
        attemptToken: string;
        expiresAt: string;
        durationMinutes: number;
        attemptNumber?: number;
        questions?: Array<Record<string, unknown>>;
      };
    }> {
      return apiRequest(`/quizzes/${encodeURIComponent(id)}/attempts/start`, { method: 'POST' });
    },

    async listAttempts(id: string) {
      return apiRequest(`/quizzes/${encodeURIComponent(id)}/attempts`, { method: 'GET' });
    },

    async submitAttempt(
      id: string,
      data: {
        attemptToken: string;
        answers: QuizAttemptRecord['answers'];
        timeSpentSeconds?: number;
        idempotencyKey?: string;
      }
    ): Promise<{
      success: boolean;
      data: QuizAttemptResult & {
        attempt?: {
          id?: string;
          score?: number;
          maxScore?: number;
          percentage?: number;
          grade?: string;
        };
        passed?: boolean;
        alreadyGraded?: boolean;
      };
    }> {
      const res = await apiRequest<{
        attempt?: {
          id?: string;
          score?: number;
          maxScore?: number;
          percentage?: number;
          grade?: string;
        };
        score?: number;
        passed?: boolean;
        alreadyGraded?: boolean;
      } & Partial<QuizAttemptResult>>(`/quizzes/${encodeURIComponent(id)}/attempts/submit`, {
        method: 'POST',
        body: {
          attemptToken: data.attemptToken,
          answers: data.answers,
          ...(data.timeSpentSeconds !== undefined ? { timeSpentSeconds: data.timeSpentSeconds } : {}),
          ...(data.idempotencyKey ? { idempotencyKey: data.idempotencyKey } : {}),
        },
      });
      const rawScore = res.data?.attempt?.score ?? res.data?.score;
      const numericScore =
        rawScore !== null && rawScore !== undefined && Number.isFinite(Number(rawScore))
          ? Number(rawScore)
          : undefined;
      return {
        ...res,
        data: {
          ...(res.data as QuizAttemptResult),
          ...(numericScore !== undefined ? { score: numericScore } : {}),
          ...(res.data?.attempt
            ? {
              attempt: {
                ...res.data.attempt,
                ...(numericScore !== undefined ? { score: numericScore } : {}),
              },
            }
            : {}),
          ...(res.data?.passed !== undefined ? { passed: res.data.passed } : {}),
          ...(res.data?.alreadyGraded !== undefined ? { alreadyGraded: res.data.alreadyGraded } : {}),
        },
      };
    },

    async extendDeadline(id: string, data: { extensionHours?: number; newDueDate?: string }) {
      return apiRequestEnvelope(`/quizzes/${encodeURIComponent(id)}/extend-deadline`, {
        method: 'PATCH',
        body: data,
      });
    },
  },

  // Teacher Studio Profile & Payout APIs (backend-new /api/v1/teachers)
  teachers: {
    async getDashboard() {
      return apiRequestEnvelope('/teachers/me/dashboard', { method: 'GET' });
    },

    async getMyProfile(signal?: AbortSignal) {
      return apiRequestEnvelope('/teachers/me', { method: 'GET', signal });
    },

    async updateMyProfile(data: Partial<TeacherProfileData> & Record<string, unknown>) {
      // Strictly forward only fields supported by backend-new updateTeacherProfileSchema.strict()
      const body: Record<string, unknown> = {};
      if (data.specialization !== undefined) body.specialization = data.specialization ? String(data.specialization).trim().slice(0, 120) : null;
      if (data.bio !== undefined) body.bio = data.bio ? String(data.bio).trim().slice(0, 2000) : null;
      if (data.district !== undefined) body.district = data.district ? String(data.district).trim().slice(0, 80) : null;
      if (Array.isArray(data.mediums)) body.mediums = data.mediums;
      if (data.experienceYears !== undefined && data.experienceYears !== null) {
        const exp = Number(data.experienceYears);
        if (Number.isFinite(exp) && exp >= 0 && exp <= 70) body.experienceYears = Math.floor(exp);
      }
      if (data.studioName !== undefined) body.studioName = data.studioName ? String(data.studioName).trim().slice(0, 120) : undefined;
      if (data.firstName !== undefined || data.lastName !== undefined || data.name !== undefined) {
        const displayName =
          typeof data.name === 'string' && data.name.trim()
            ? data.name.trim().slice(0, 120)
            : [typeof data.firstName === 'string' ? data.firstName.trim() : '', typeof data.lastName === 'string' ? data.lastName.trim() : '']
              .filter(Boolean)
              .join(' ')
              .slice(0, 120);
        if (displayName) body.displayName = displayName;
      }
      if (data.avatarUrl !== undefined) {
        const trimmedAvatar = typeof data.avatarUrl === 'string' ? data.avatarUrl.trim() : '';
        if (!trimmedAvatar) {
          body.avatarUrl = null;
        } else if (
          /^https?:\/\//i.test(trimmedAvatar) ||
          (trimmedAvatar.length <= 350_000 && /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmedAvatar))
        ) {
          body.avatarUrl = trimmedAvatar;
        }
      }
      if (data.contactPhone !== undefined) body.contactPhone = data.contactPhone ? String(data.contactPhone).trim().slice(0, 32) : null;
      if (data.address !== undefined) body.address = data.address ? String(data.address).trim().slice(0, 255) : null;
      if (data.bankName !== undefined) body.bankName = data.bankName ? String(data.bankName).trim().slice(0, 120) : null;
      if (data.bankAccountName !== undefined) body.bankAccountName = data.bankAccountName ? String(data.bankAccountName).trim().slice(0, 120) : null;
      if (data.bankAccountNumber !== undefined) body.bankAccountNumber = data.bankAccountNumber ? String(data.bankAccountNumber).trim().slice(0, 60) : null;
      if (data.bankBranch !== undefined) body.bankBranch = data.bankBranch ? String(data.bankBranch).trim().slice(0, 120) : null;
      if (data.bankBranchCode !== undefined) body.bankBranchCode = data.bankBranchCode ? String(data.bankBranchCode).trim().slice(0, 40) : null;
      if (Array.isArray(data.bankAccounts)) {
        body.bankAccounts = (data.bankAccounts as unknown[])
          .filter((acc): acc is Record<string, unknown> => Boolean(acc && typeof acc === 'object'))
          .slice(0, 10)
          .map((acc) => ({
            id: String(acc.id || `bank_${Date.now()}`).slice(0, 80),
            bankName: String(acc.bankName || '').trim().slice(0, 120),
            bankAccountName: String(acc.bankAccountName || '').trim().slice(0, 120),
            bankAccountNumber: String(acc.bankAccountNumber || '').trim().slice(0, 60),
            bankBranch: String(acc.bankBranch || '').trim().slice(0, 120),
            bankBranchCode: String(acc.bankBranchCode || '').trim().slice(0, 40),
            isPrimary: Boolean(acc.isPrimary),
          }))
          .filter((acc) => acc.bankName.length >= 2 && acc.bankAccountName.length >= 2 && acc.bankAccountNumber.length >= 4);
      }
      if (Object.keys(body).length === 0) {
        return {
          success: false,
          error: 'No supported profile fields provided.',
          message: 'No supported profile fields provided.',
          data: undefined,
        };
      }
      return apiRequest('/teachers/me', { method: 'PATCH', body });
    },

    async getPublicProfile(idOrSlug: string) {
      const trimmed = idOrSlug.trim();
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmed);
      if (isUuid) {
        return apiRequest(`/teachers/${encodeURIComponent(trimmed)}`, { method: 'GET', auth: false });
      }
      return apiRequest(`/teachers/by-slug/${encodeURIComponent(trimmed.toLowerCase())}`, { method: 'GET', auth: false });
    },

    async getMarketplace(params?: {
      subject?: string;
      medium?: string;
      district?: string;
      search?: string;
      limit?: number;
    }) {
      const query = new URLSearchParams();
      if (params?.subject) query.append('specialization', params.subject);
      if (params?.district) query.append('district', params.district);
      if (params?.search) query.append('search', params.search);
      query.append('limit', String(params?.limit ?? 100));
      const qs = query.toString();
      return apiRequestEnvelope(`/teachers${qs ? `?${qs}` : ''}`, { method: 'GET', auth: false });
    },
  },

  // Sports Events and Registrations
  sports: {
    async getNotifications(_offset = 0): Promise<SportsNotification[]> {
      // Dedicated /sports/notifications route is not part of backend-new v1; return empty list cleanly without 404.
      return [];
    },

    async markNotificationRead(_id: string): Promise<void> {
      // Dedicated /sports/notifications route is not part of backend-new v1; no-op cleanly without 404.
      return;
    },

    async getEvents(): Promise<SportsEvent[]> {
      const result = await sportsRequest<Array<{
        id: string;
        title: string;
        sportType: string;
        disciplineId: string | null;
        ageCategory: string | null;
        gender: string | null;
        fee?: number | string | null;
        feeLkr?: number | string | null;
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
      return (Array.isArray(result) ? result : []).map((event) => ({
        id: event.id,
        title: event.title,
        sportType: event.sportType,
        disciplineId: event.disciplineId,
        ageCategory: event.ageCategory,
        gender: event.gender,
        fee: Number(event.fee ?? event.feeLkr ?? 0),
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
        body: JSON.stringify({ registrationId, amount, paymentMethod: 'BANK_SLIP' }),
      });
    },

    async submitPayment(paymentId: string, file: File, bankRefNo: string): Promise<void> {
      const uploaded = await uploadFileAsset({
        file,
        category: 'SPORTS_PAYMENT_EVIDENCE',
        entityId: paymentId,
      });
      await apiRequest(`/sports/payments/${encodeURIComponent(paymentId)}/slip`, {
        method: 'PATCH',
        body: {
          slipFileAssetId: uploaded.id,
          ...(bankRefNo?.trim() && bankRefNo.trim().length >= 3 ? { bankRefNo: bankRefNo.trim() } : {}),
        },
      });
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
      await sportsRequest<SportsPayment>(`/payments/${encodeURIComponent(id)}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision: decision === 'approve' ? 'APPROVE' : 'REJECT',
          ...(decision === 'reject' && rejectedReason ? { rejectedReason } : {}),
        }),
      });
    },

    async register(input: SportsRegistrationInput): Promise<SportsRegistration> {
      return sportsRequest<SportsRegistration>('/registrations', {
        method: 'POST',
        body: JSON.stringify({
          eventId: input.eventId,
          ...(input.jerseyNumber !== undefined ? { jerseyNumber: input.jerseyNumber } : {}),
          ...(input.roleInTeam !== undefined ? { roleInTeam: input.roleInTeam } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        }),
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
      const data = await sportsRequest<Array<SportsDiscipline & { events?: Array<Record<string, unknown>> }>>(
        '/disciplines',
      );
      return (Array.isArray(data) ? data : []).map((discipline) => ({
        ...discipline,
        events: (Array.isArray(discipline.events) ? discipline.events : []).map((event) => ({
          id: String(event.id),
          title: String(event.title),
          sportType: String(event.sportType),
          disciplineId: typeof event.disciplineId === 'string' ? event.disciplineId : null,
          ageCategory: typeof event.ageCategory === 'string' ? event.ageCategory : null,
          gender: typeof event.gender === 'string' ? event.gender : null,
          fee: Number(event.fee ?? event.feeLkr ?? 0) || 0,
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
      tenantId?: string;
      disciplineId?: string | null;
      title: string;
      sportType: string;
      ageCategory?: string | null;
      gender?: string | null;
      fee?: number;
      feeLkr?: number;
      maxParticipants?: number | null;
      venue: string;
      startDate: string;
      endDate?: string | null;
      description?: string;
      isTeamSport?: boolean;
    }): Promise<SportsEvent> {
      const resolvedStart = input.startDate.includes('T') ? input.startDate : new Date(`${input.startDate}T08:00:00Z`).toISOString();
      const resolvedEnd = input.endDate
        ? (input.endDate.includes('T') ? input.endDate : new Date(`${input.endDate}T18:00:00Z`).toISOString())
        : null;
      const body: Record<string, unknown> = {
        ...(input.tenantId ? { tenantId: input.tenantId } : {}),
        ...(input.disciplineId !== undefined ? { disciplineId: input.disciplineId } : {}),
        title: input.title,
        sportType: input.sportType,
        ...(input.ageCategory !== undefined ? { ageCategory: input.ageCategory } : {}),
        ...(input.gender !== undefined ? { gender: input.gender } : {}),
        feeLkr: Number(input.feeLkr ?? input.fee ?? 0),
        ...(input.maxParticipants !== undefined ? { maxParticipants: input.maxParticipants } : {}),
        venue: input.venue,
        startDate: resolvedStart,
        ...(resolvedEnd !== null ? { endDate: resolvedEnd } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        isTeamSport: Boolean(input.isTeamSport),
      };
      return sportsRequest<SportsEvent>('/events', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },

    async registerChampionship(input: {
      eventIds: string[];
      registrationNumber?: string;
      athleteDetails: Record<string, unknown>;
    }): Promise<SportsRegistration[]> {
      const results: SportsRegistration[] = [];
      for (const eventId of input.eventIds) {
        const reg = await sportsRequest<SportsRegistration>('/registrations', {
          method: 'POST',
          body: JSON.stringify({
            eventId,
            athleteDetails: input.athleteDetails,
          }),
        });
        results.push(reg);
      }
      return results;
    },

    async getRegistrations(): Promise<SportsRegistration[]> {
      return sportsRequest<SportsRegistration[]>('/registrations');
    },

    async updateRegistrationStatus(
      registrationId: string,
      status: 'Confirmed' | 'Pending' | 'Approved' | 'Rejected' | 'CONFIRMED' | 'PENDING' | 'CANCELLED' | 'WAITLISTED',
    ): Promise<void> {
      const normalizedStatus =
        status === 'Confirmed' || status === 'Approved' || status === 'CONFIRMED'
          ? 'CONFIRMED'
          : status === 'Pending' || status === 'PENDING'
            ? 'PENDING'
            : status === 'WAITLISTED'
              ? 'WAITLISTED'
              : 'CANCELLED';
      await sportsRequest<{ id: string; status: string }>(
        `/registrations/${encodeURIComponent(registrationId)}/status`,
        { method: 'PATCH', body: JSON.stringify({ status: normalizedStatus }) },
      );
    },

    async getTeams(): Promise<SportsTeamRecord[]> {
      return sportsRequest<SportsTeamRecord[]>('/teams');
    },

    async inviteTeamMember(teamId: string, userId: string): Promise<{ id: string; code: string }> {
      return sportsRequest<{ id: string; code: string }>(`/teams/${encodeURIComponent(teamId)}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
    },

    async getMyTeamInvitations(): Promise<SportsTeamInvitation[]> {
      return sportsRequest<SportsTeamInvitation[]>('/my-team-invitations');
    },

    async getMyTeams(): Promise<SportsTeamMembership[]> {
      return sportsRequest<SportsTeamMembership[]>('/my-teams');
    },

    async respondTeamInvitation(invitationId: string, decision: 'accept' | 'reject'): Promise<void> {
      await sportsRequest<unknown>(`/invitations/${encodeURIComponent(invitationId)}/respond`, {
        method: 'POST',
        body: JSON.stringify({ decision: decision === 'accept' ? 'ACCEPTED' : 'REJECTED' }),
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
      const data = await sportsRequest<SportsFixtureRecord[]>('/fixtures');
      return Array.isArray(data) ? data : [];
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
      type GroupedStandingRow = {
        rank?: number;
        team?: string;
        teamName?: string;
        schoolName?: string;
        played?: number;
        won?: number;
        drawn?: number;
        lost?: number;
        scoredFor?: number;
        scoredAgainst?: number;
        points?: number;
        form?: ('W' | 'D' | 'L')[];
        diffOrNrr?: string;
        statusText?: string;
        statusType?: 'qualified' | 'playoff' | 'neutral' | 'danger';
      };
      type GroupedStandingBucket = {
        groupKey?: string;
        sportName?: string;
        sport?: string;
        competitionName?: string;
        division?: string;
        rows?: GroupedStandingRow[];
      };

      const raw = await sportsRequest<Array<SportsStandingRecord | GroupedStandingBucket>>('/standings');
      if (!Array.isArray(raw)) return [];

      const flattened: SportsStandingRecord[] = [];
      for (const item of raw) {
        if ('rows' in item && Array.isArray(item.rows)) {
          const groupKey = item.groupKey || `${item.sportName || 'sport'}:${item.competitionName || 'league'}`;
          const sport = item.sportName || item.sport || 'General';
          const competitionName = item.competitionName || 'League Standings';
          for (const row of item.rows) {
            const teamName = row.teamName || row.team || 'Team';
            flattened.push({
              id: `${groupKey}:${teamName}`,
              rank: Number(row.rank ?? 0),
              teamName,
              schoolName: row.schoolName || teamName,
              sport,
              division: item.division || competitionName,
              played: Number(row.played ?? 0),
              won: Number(row.won ?? 0),
              drawn: Number(row.drawn ?? 0),
              lost: Number(row.lost ?? 0),
              scoredFor: Number(row.scoredFor ?? 0),
              scoredAgainst: Number(row.scoredAgainst ?? 0),
              diffOrNrr: String(row.diffOrNrr ?? '0'),
              points: Number(row.points ?? 0),
              form: Array.isArray(row.form) ? row.form : [],
              statusText: row.statusText || 'Active',
              statusType: row.statusType || 'neutral',
              groupKey,
              competitionName,
            });
          }
        } else {
          const flat = item as Partial<SportsStandingRecord>;
          flattened.push({
            id: flat.id || `${flat.groupKey || 'g'}:${flat.teamName || 'team'}`,
            rank: Number(flat.rank ?? 0),
            teamName: flat.teamName || 'Team',
            schoolName: flat.schoolName || flat.teamName || 'Team',
            sport: flat.sport || 'General',
            division: flat.division || flat.competitionName || 'League',
            played: Number(flat.played ?? 0),
            won: Number(flat.won ?? 0),
            drawn: Number(flat.drawn ?? 0),
            lost: Number(flat.lost ?? 0),
            scoredFor: Number(flat.scoredFor ?? 0),
            scoredAgainst: Number(flat.scoredAgainst ?? 0),
            diffOrNrr: String(flat.diffOrNrr ?? '0'),
            points: Number(flat.points ?? 0),
            form: Array.isArray(flat.form) ? flat.form : [],
            statusText: flat.statusText || 'Active',
            statusType: flat.statusType || 'neutral',
            groupKey: flat.groupKey || 'default',
            competitionName: flat.competitionName || 'League Standings',
          });
        }
      }
      return flattened;
    },
  },

  // Student Workspace APIs (backend-new /api/v1/students)
  students: {
    async getMyProfile() {
      return apiRequestEnvelope('/students/me', { method: 'GET' });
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
    }): Promise<{
      success: boolean;
      message?: string;
      data?: Record<string, unknown> & {
        user?: { firstName?: string; lastName?: string; avatarUrl?: string | null };
      };
    }> {
      // 1. User identity fields go to PATCH /api/v1/users/me (updateUserProfileSchema.strict)
      const userBody: Record<string, unknown> = {};
      if (typeof data.firstName === 'string' && data.firstName.trim()) {
        userBody.firstName = data.firstName.trim().slice(0, 80);
      }
      if (typeof data.lastName === 'string' && data.lastName.trim()) {
        userBody.lastName = data.lastName.trim().slice(0, 80);
      }
      if (data.avatarUrl !== undefined) {
        const trimmedAvatar = typeof data.avatarUrl === 'string' ? data.avatarUrl.trim() : '';
        if (!trimmedAvatar) {
          userBody.avatarUrl = null;
        } else if (
          /^https?:\/\//i.test(trimmedAvatar) ||
          (trimmedAvatar.length <= 350_000 && /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmedAvatar))
        ) {
          userBody.avatarUrl = trimmedAvatar;
        }
      }

      let savedUser: { firstName?: string; lastName?: string; avatarUrl?: string | null } | undefined;
      if (Object.keys(userBody).length > 0) {
        const userRes = await apiRequestEnvelope<{ firstName?: string; lastName?: string; avatarUrl?: string | null }>('/users/me', {
          method: 'PATCH',
          body: userBody,
        });
        if (userRes.success && userRes.data) {
          savedUser = userRes.data;
        }
      }

      // 2. Strictly forward only fields accepted by updateStudentProfileSchema.strict()
      const studentBody: Record<string, unknown> = {};
      if (data.phoneNumber !== undefined) studentBody.phoneNumber = data.phoneNumber.trim() ? data.phoneNumber.trim().slice(0, 32) : null;
      if (data.gradeLevel !== undefined) studentBody.gradeLevel = data.gradeLevel.trim() ? data.gradeLevel.trim().slice(0, 40) : null;
      if (data.section !== undefined) studentBody.section = data.section.trim() ? data.section.trim().slice(0, 40) : null;
      if (data.medium !== undefined) studentBody.medium = data.medium.trim() ? data.medium.trim().slice(0, 40) : null;
      if (data.district !== undefined) studentBody.district = data.district.trim() ? data.district.trim().slice(0, 80) : null;
      if (data.dob !== undefined) {
        const trimmedDob = data.dob.trim();
        if (!trimmedDob) {
          studentBody.dob = null;
        } else if (!Number.isNaN(Date.parse(trimmedDob))) {
          studentBody.dob = trimmedDob;
        }
      }
      if (data.gender !== undefined) studentBody.gender = data.gender.trim() ? data.gender.trim().slice(0, 24) : null;
      if (data.address !== undefined) studentBody.address = data.address.trim() ? data.address.trim().slice(0, 255) : null;
      if (data.bio !== undefined) studentBody.bio = data.bio.trim() ? data.bio.trim().slice(0, 1000) : null;

      if (Object.keys(studentBody).length === 0) {
        return {
          success: true,
          message: 'Profile updated',
          data: savedUser ? { user: savedUser } : {},
        };
      }

      const studentRes = await apiRequestEnvelope<Record<string, unknown>>('/students/me', {
        method: 'PATCH',
        body: studentBody,
      });
      if (studentRes.success && studentRes.data && savedUser) {
        return {
          ...studentRes,
          data: { ...studentRes.data, user: savedUser },
        };
      }
      return studentRes;
    },

    async getDashboardOverview(signal?: AbortSignal) {
      return apiRequestEnvelope('/students/dashboard', { method: 'GET', signal });
    },

    async getMyCourses(signal?: AbortSignal) {
      return apiRequestEnvelope('/students/my-courses', { method: 'GET', signal });
    },

    async getCompletedLessons() {
      if (!tokenStore.getAccess()) return { success: true, data: [] as string[] };
      return apiRequestEnvelope('/students/completed-lessons', { method: 'GET' });
    },

    async toggleLessonCompletion(lessonId: string, _courseId?: string, _completed?: boolean) {
      if (!tokenStore.getAccess()) return { success: false, message: 'Authentication required' };
      return apiRequest(`/lessons/${encodeURIComponent(lessonId)}/complete`, { method: 'POST' });
    },

    async enrollCourse(courseId: string) {
      return apiRequest('/enrollments', { method: 'POST', body: { courseId } });
    },

    async getMyPackages() {
      return apiRequest('/students/my-packages', { method: 'GET' });
    },

    async subscribePackage(packageId: string) {
      return apiRequest('/subscriptions', { method: 'POST', body: { packageId, paymentMethod: 'BANK_SLIP' } });
    },

    async checkoutPackage(packageId: string, data?: {
      paymentMethod?: string;
      paidAmountLkr?: number;
      bankRefNo?: string;
      bankName?: string;
      slipFileAssetId?: string;
      file?: File;
      paymentNotes?: string;
      cardNumber?: string;
      cardExpiry?: string;
      cardCvc?: string;
    }) {
      let slipFileAssetId = data?.slipFileAssetId;
      if (!slipFileAssetId && data?.file) {
        const uploaded = await uploadFileAsset({
          file: data.file,
          category: 'PACKAGE_PAYMENT_EVIDENCE',
          entityId: packageId,
        });
        slipFileAssetId = uploaded.id;
      }
      const rawRef = (data?.bankRefNo || '').trim().replace(/[^\x21-\x7e ]+/g, '');
      const bankRefNo = rawRef.length >= 3 ? rawRef.slice(0, 120) : `SLIP-${Date.now().toString().slice(-8)}`;
      const paidAmountLkr =
        typeof data?.paidAmountLkr === 'number' && Number.isFinite(data.paidAmountLkr) && data.paidAmountLkr >= 0
          ? data.paidAmountLkr
          : 0;
      return apiRequestEnvelope('/subscriptions', {
        method: 'POST',
        body: {
          packageId,
          paidAmountLkr,
          paymentMethod: 'BANK_SLIP',
          bankRefNo,
          ...(data?.bankName && data.bankName.trim().length >= 2 ? { bankName: data.bankName.trim().slice(0, 120) } : {}),
          ...(slipFileAssetId ? { slipFileAssetId } : {}),
        },
      });
    },

    async getMyPurchases() {
      return apiRequest('/students/my-purchases', { method: 'GET' });
    },

    async getMyAssignments() {
      return apiRequest('/students/my-assignments', { method: 'GET' });
    },

    async submitAssignment(assignmentId: string, data: { textContent?: string; submissionFileAssetId?: string; file?: File }) {
      let submissionFileAssetId = data.submissionFileAssetId;
      if (!submissionFileAssetId && data.file) {
        const uploaded = await uploadFileAsset({
          file: data.file,
          category: 'ASSIGNMENT_SUBMISSION',
          entityId: assignmentId,
        });
        submissionFileAssetId = uploaded.id;
      }
      return apiRequest(`/assignments/${encodeURIComponent(assignmentId)}/submissions`, {
        method: 'POST',
        body: {
          ...(data.textContent !== undefined ? { textContent: data.textContent } : {}),
          ...(submissionFileAssetId ? { submissionFileAssetId } : {}),
        },
      });
    },

    async getMyResults() {
      return apiRequest('/students/my-results', { method: 'GET' });
    },

    async getMyLiveClasses() {
      return apiRequest('/students/my-live-classes', { method: 'GET' });
    },

    async joinLiveClass(sessionId: string) {
      return apiRequest(`/classes/${encodeURIComponent(sessionId)}/attendance/join`, { method: 'POST' });
    },

    async getMyTimetable(signal?: AbortSignal) {
      return apiRequest('/students/my-timetable', { method: 'GET', signal });
    },

    async getMyLibraryResources(params?: {
      resourceType?: string;
      subject?: string;
      year?: string | number;
      medium?: string;
      search?: string;
    }) {
      const query = new URLSearchParams();
      if (params?.resourceType) query.append('resourceType', params.resourceType);
      if (params?.subject) query.append('subject', params.subject);
      if (params?.year) query.append('year', params.year.toString());
      if (params?.medium) query.append('medium', params.medium);
      if (params?.search) query.append('search', params.search);
      const qs = query.toString();
      return apiRequest(`/students/my-resources${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    async getGuardianRequests() {
      return apiRequest('/students/me/guardian-requests', { method: 'GET' });
    },

    async respondToGuardianRequest(requestId: string, action: 'ACCEPT' | 'DECLINE') {
      return apiRequest(`/students/me/guardian-requests/${encodeURIComponent(requestId)}/respond`, {
        method: 'POST',
        body: { action: action === 'ACCEPT' ? 'ACCEPT' : 'REJECT' },
      });
    },
  },

  // Parent & Guardian Portal API (backend-new /api/v1/parents)
  parents: {
    async getMyProfile() {
      return apiRequest('/parents/me', { method: 'GET' });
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
      const userBody: Record<string, unknown> = {};
      if (typeof data.firstName === 'string' && data.firstName.trim()) {
        userBody.firstName = data.firstName.trim().slice(0, 80);
      }
      if (typeof data.lastName === 'string' && data.lastName.trim()) {
        userBody.lastName = data.lastName.trim().slice(0, 80);
      }
      if (data.avatarUrl !== undefined) {
        const trimmedAvatar = typeof data.avatarUrl === 'string' ? data.avatarUrl.trim() : '';
        if (!trimmedAvatar) {
          userBody.avatarUrl = null;
        } else if (
          /^https?:\/\//i.test(trimmedAvatar) ||
          (trimmedAvatar.length <= 350_000 && /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmedAvatar))
        ) {
          userBody.avatarUrl = trimmedAvatar;
        }
      }

      if (Object.keys(userBody).length > 0) {
        await apiRequest('/users/me', { method: 'PATCH', body: userBody });
      }

      const parentBody: Record<string, unknown> = {};
      if (data.phoneNumber !== undefined) parentBody.phoneNumber = data.phoneNumber.trim() ? data.phoneNumber.trim().slice(0, 32) : null;
      if (data.dob !== undefined) {
        const trimmedDob = data.dob.trim();
        if (!trimmedDob) parentBody.dob = null;
        else if (!Number.isNaN(Date.parse(trimmedDob))) parentBody.dob = trimmedDob;
      }
      if (data.gender !== undefined) parentBody.gender = data.gender.trim() ? data.gender.trim().slice(0, 24) : null;
      if (data.medium !== undefined) parentBody.medium = data.medium.trim() ? data.medium.trim().slice(0, 40) : null;
      if (data.address !== undefined) parentBody.address = data.address.trim() ? data.address.trim().slice(0, 255) : null;
      if (data.bio !== undefined) parentBody.bio = data.bio.trim() ? data.bio.trim().slice(0, 1000) : null;

      if (Object.keys(parentBody).length === 0) {
        return { success: true, message: 'Profile updated', data: {} };
      }
      return apiRequestEnvelope('/parents/me', { method: 'PATCH', body: parentBody });
    },

    async getMyChildren() {
      return apiRequest('/parents/me/children', { method: 'GET' });
    },

    async getSportsAchievements() {
      return apiRequest('/parents/sports-achievements', { method: 'GET' });
    },

    async linkChild(studentIdentifier: string) {
      const clean = studentIdentifier.trim();
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);
      return apiRequest('/parents/me/links', {
        method: 'POST',
        body: isUuid ? { studentId: clean } : { studentIdNo: clean.toUpperCase() },
      });
    },

    async unlinkChild(linkId: string) {
      return apiRequest(`/parents/me/links/${encodeURIComponent(linkId)}`, {
        method: 'DELETE',
      });
    },

    async getDashboard(childId?: string) {
      const query = childId ? `?childId=${encodeURIComponent(childId)}` : '';
      return apiRequest(`/parents/dashboard${query}`, { method: 'GET' });
    },

    async submitLeaveRequest(_data: {
      childId: string;
      startDate: string;
      endDate?: string;
      reason: string;
      note: string;
      tutorName?: string;
    }) {
      return {
        success: false,
        code: 'PARENT_LEAVE_REQUEST_EXCLUDED',
        message: 'Parent leave requests are excluded from Newtoz LMS v1.',
      };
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
      slipFileAssetId?: string;
    }) {
      let slipFileAssetId = data.slipFileAssetId;
      if (!slipFileAssetId && data.file) {
        const uploaded = await uploadFileAsset({
          file: data.file,
          category: 'PACKAGE_PAYMENT_EVIDENCE',
          entityId: data.packageId,
        });
        slipFileAssetId = uploaded.id;
      }
      return apiRequestEnvelope('/subscriptions', {
        method: 'POST',
        body: {
          packageId: data.packageId,
          studentId: data.childId,
          paidAmountLkr: Number(data.amountLkr) || 0,
          paymentMethod: 'BANK_SLIP',
          bankRefNo: data.slipRefNumber,
          ...(data.bankName && data.bankName.trim().length >= 2 ? { bankName: data.bankName.trim().slice(0, 120) } : {}),
          ...(slipFileAssetId ? { slipFileAssetId } : {}),
        },
      });
    },
  },

  // Announcements & Notice Board API (backend-new /api/v1/announcements)
  announcements: {
    async getAll(params?: { search?: string; priority?: string; audience?: string; role?: string; tenantId?: string }) {
      const query = new URLSearchParams();
      if (params?.search) query.append('search', params.search);
      if (params?.priority) query.append('priority', params.priority);
      if (params?.audience) query.append('audience', params.audience);
      if (params?.role) query.append('role', params.role);
      if (params?.tenantId) query.append('tenantId', params.tenantId);
      const qs = query.toString();
      return apiRequestEnvelope(`/announcements${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    async getById(id: string) {
      return apiRequestEnvelope(`/announcements/${encodeURIComponent(id)}`, { method: 'GET' });
    },

    async create(data: {
      title: string;
      message?: string;
      content?: string;
      targetAudience?: string;
      priority?: string;
      isPinned?: boolean;
      authorName?: string;
      authorRole?: string;
    }) {
      const rawPriority = String(data.priority || 'NORMAL').toUpperCase();
      const priority =
        rawPriority === 'LOW' || rawPriority === 'HIGH' || rawPriority === 'URGENT' ? rawPriority : 'NORMAL';
      const rawAud = String(data.targetAudience || 'ALL').toUpperCase();
      const targetAudience =
        rawAud.includes('STUDENT')
          ? 'STUDENTS'
          : rawAud.includes('PARENT')
            ? 'PARENTS'
            : rawAud.includes('TEACHER') || rawAud.includes('FACULTY')
              ? 'TEACHERS'
              : 'ALL';
      const content = String(data.content ?? data.message ?? '').trim();
      return apiRequestEnvelope('/announcements', {
        method: 'POST',
        body: {
          title: data.title.trim(),
          content,
          priority,
          targetAudience,
          ...(data.isPinned !== undefined ? { isPinned: Boolean(data.isPinned) } : {}),
        },
      });
    },

    async update(id: string, data: Partial<{
      title: string;
      message: string;
      content: string;
      targetAudience: string;
      priority: string;
      isPinned: boolean;
    }>) {
      const body: Record<string, unknown> = {};
      if (data.title !== undefined) body.title = data.title.trim();
      const content = data.content ?? data.message;
      if (content !== undefined) body.content = content.trim();
      if (data.priority !== undefined) {
        const p = String(data.priority).toUpperCase();
        body.priority = p === 'LOW' || p === 'HIGH' || p === 'URGENT' ? p : 'NORMAL';
      }
      if (data.targetAudience !== undefined) {
        const rawAud = String(data.targetAudience).toUpperCase();
        body.targetAudience =
          rawAud.includes('STUDENT')
            ? 'STUDENTS'
            : rawAud.includes('PARENT')
              ? 'PARENTS'
              : rawAud.includes('TEACHER') || rawAud.includes('FACULTY')
                ? 'TEACHERS'
                : 'ALL';
      }
      if (data.isPinned !== undefined) body.isPinned = Boolean(data.isPinned);
      return apiRequestEnvelope(`/announcements/${encodeURIComponent(id)}`, { method: 'PATCH', body });
    },

    async delete(id: string) {
      return apiRequestEnvelope(`/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    async togglePin(id: string, isPinned = true) {
      return apiRequestEnvelope(`/announcements/${encodeURIComponent(id)}/pin`, {
        method: 'PATCH',
        body: { isPinned },
      });
    },

    async markRead(announcementIds: string[]) {
      if (!tokenStore.getAccess() || announcementIds.length === 0) {
        return { success: true, markedCount: 0, readIds: [] };
      }
      const readIds: string[] = [];
      for (const id of announcementIds) {
        try {
          const r = await apiRequestEnvelope(`/announcements/${encodeURIComponent(id)}/read`, {
            method: 'POST',
            body: {},
          });
          if (r.success) readIds.push(id);
        } catch {
          // continue marking remaining IDs
        }
      }
      return { success: true, markedCount: readIds.length, readIds };
    },
  },

  // Super Admin Profile & Statistics APIs (backend-new /api/v1/super-admin)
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
      return apiRequest('/super-admin/statistics/tenants', { method: 'GET' });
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
      return apiRequest('/super-admin/statistics/mrr', { method: 'GET' });
    },

    async getStudentStatistics(): Promise<{
      success: boolean;
      data: {
        totalStudents: number;
      };
    }> {
      return apiRequest('/super-admin/statistics/students', { method: 'GET' });
    },

    async get(signal?: AbortSignal) {
      return apiRequest('/super-admin/profile', { method: 'GET', signal });
    },

    async update(data: {
      title?: string | null;
      avatarFileAssetId?: string | null;
      firstName?: string;
      lastName?: string;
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
      const body: Record<string, unknown> = {};
      if (data.title !== undefined) {
        body.title = data.title;
      } else if (data.preferredName !== undefined) {
        body.title = data.preferredName;
      }
      if (data.avatarFileAssetId !== undefined) {
        body.avatarFileAssetId = data.avatarFileAssetId;
      }
      if (data.firstName !== undefined) {
        body.firstName = data.firstName.trim();
      }
      if (data.lastName !== undefined) {
        body.lastName = data.lastName.trim();
      }
      if (!body.firstName && !body.lastName && typeof data.fullName === 'string' && data.fullName.trim()) {
        const parts = data.fullName.trim().split(/\s+/).filter(Boolean);
        if (parts.length >= 2) {
          body.firstName = parts[0];
          body.lastName = parts.slice(1).join(' ');
        } else if (parts.length === 1) {
          body.firstName = parts[0];
          body.lastName = parts[0];
        }
      }
      return apiRequest('/super-admin/profile', { method: 'PATCH', body });
    },

    async uploadAvatar(file: File): Promise<{
      success: boolean;
      message: string;
      data: { avatarUrl: string; avatarFileAssetId: string };
    }> {
      const accessToken = tokenStore.getAccess();
      if (!accessToken) {
        throw new Error('Authentication required');
      }
      // Decode authenticated userId from JWT sub claim to bind PROFILE_AVATAR ownership
      const parts = accessToken.split('.');
      let userId = '';
      if (parts.length >= 2) {
        try {
          const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: string };
          userId = typeof payload.sub === 'string' ? payload.sub : '';
        } catch {
          userId = '';
        }
      }
      if (!userId) {
        throw new Error('Authenticated user identity required for avatar upload');
      }
      const uploaded = await uploadFileAsset({
        file,
        category: 'PROFILE_AVATAR',
        entityId: userId,
      });
      await apiRequest('/super-admin/profile', {
        method: 'PATCH',
        body: { avatarFileAssetId: uploaded.id },
      });
      const presigned = await getPresignedDownloadUrl(uploaded.id);
      return {
        success: true,
        message: 'Super Admin avatar updated',
        data: { avatarUrl: presigned.downloadUrl, avatarFileAssetId: uploaded.id },
      };
    },
    async getAvatarBlob(avatarUrlOrFileId: string): Promise<Blob> {
      const token = api.token.get();
      if (!token) {
        throw new Error('Authentication required');
      }
      const uuidMatch = avatarUrlOrFileId.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      if (!uuidMatch) {
        throw new Error('Invalid avatar file identifier');
      }
      const presigned = await getPresignedDownloadUrl(uuidMatch[0]);
      const res = await fetch(presigned.downloadUrl, { method: 'GET', cache: 'no-store' });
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
      if (!tokenStore.getAccess()) {
        throw new Error('Authentication required');
      }
      await apiRequest('/super-admin/profile', {
        method: 'PATCH',
        body: { avatarFileAssetId: null },
      });
      return {
        success: true,
        message: 'Super Admin avatar removed',
        data: { avatarUrl: null },
      };
    },
  },
  // School Admin Workspace APIs
  admin: {
    async getOverview() {
      const res = await apiRequest('/admin/overview', { method: 'GET' });
      return res.data;
    },
    async getStaff() {
      const res = await apiRequest('/admin/teachers?limit=100', { method: 'GET' });
      return res.data;
    },
    async verifyTeacher(id: string, isVerified: boolean) {
      const res = await apiRequest(`/admin/teachers/${encodeURIComponent(id)}/verify`, {
        method: 'PATCH',
        body: { isVerified },
      });
      return res.data;
    },

    async updateUserStatus(id: string, status: 'ACTIVE' | 'SUSPENDED' | boolean, reason?: string) {
      const isActive = typeof status === 'boolean' ? status : status === 'ACTIVE';
      const res = await apiRequest(`/admin/users/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: {
          isActive,
          ...(reason && reason.trim().length >= 3 ? { reason: reason.trim() } : {}),
        },
      });
      return res.data;
    },
    async getAuditLogs(params?: { page?: number; limit?: number }) {
      const query = new URLSearchParams();
      if (params?.page) query.append('page', String(params.page));
      if (params?.limit) query.append('limit', String(params.limit));
      const qs = query.toString();
      const res = await apiRequest(`/admin/audit-logs${qs ? `?${qs}` : ''}`, { method: 'GET' });
      return res.data;
    },
    async createStaff(
      _input: Omit<StaffInput, 'gender' | 'dateOfBirth' | 'joiningDate'> &
        Partial<Pick<StaffInput, 'gender' | 'dateOfBirth' | 'joiningDate'>>
    ): Promise<{ id: string; teams?: string[]; workload?: number; activationStatus?: string }> {
      throw new ApiError({
        status: 501,
        code: 'ENDPOINT_NOT_SUPPORTED',
        message: 'Solo Tutors onboard via challenge-first POST /api/v1/teachers/onboard.',
      });
    },
    async updateStaff(id: string, input: Partial<StaffInput>) {
      const isActive = input.status ? input.status.toUpperCase() === 'ACTIVE' : true;
      const res = await apiRequest(`/admin/users/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: { isActive },
      });
      return res.data;
    },
    async updateStaffStatus(id: string, status: string) {
      const isActive = status.toUpperCase() === 'ACTIVE';
      const res = await apiRequest(`/admin/users/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: { isActive },
      });
      return res.data;
    },
    async getStudents(search?: string) {
      const query = new URLSearchParams({ role: 'STUDENT', limit: '100' });
      if (search) query.set('search', search);
      const res = await apiRequest(`/admin/users?${query.toString()}`, { method: 'GET' });
      return res.data;
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async createStudent(_input: { name: string; email: string; grade?: string; section?: string; studentIdNo?: string }): Promise<any> {
      throw new ApiError({
        status: 501,
        code: 'ENDPOINT_NOT_SUPPORTED',
        message: 'Students register via challenge-first POST /api/v1/auth/register/student.',
      });
    },
    async deleteUser(id: string) {
      return apiRequest(`/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    async updateStudentStatus(id: string, status: string) {
      const isActive = status.toUpperCase() === 'ACTIVE';
      const res = await apiRequest(`/admin/users/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: { isActive },
      });
      return res.data;
    },
    async getSettings() {
      const res = await apiRequest('/tenants/me', { method: 'GET' });
      return res.data;
    },
    async updateSettings(settingsData: AdminSettingsPayload) {
      const res = await apiRequest('/tenants/me', { method: 'PATCH', body: settingsData });
      return res.data;
    },
    async getClasses() {
      const res = await apiRequest('/classes', { method: 'GET' });
      return res.data;
    },
    async createClass(classData: Partial<SchoolClass>) {
      const res = await apiRequest('/classes', { method: 'POST', body: classData });
      return res.data;
    },
    async updateClass(id: string, classData: Partial<SchoolClass>) {
      const res = await apiRequest(`/classes/${encodeURIComponent(id)}`, { method: 'PATCH', body: classData });
      return res.data;
    },
    async deleteClass(id: string) {
      const res = await apiRequest(`/classes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return res.data;
    },
    async getSubjects() {
      const res = await apiRequest('/courses', { method: 'GET' });
      return res.data;
    },
    async createSubject(subjectData: Partial<Subject>) {
      const res = await apiRequest('/courses', { method: 'POST', body: subjectData });
      return res.data;
    },
    async updateSubject(id: string, subjectData: Partial<Subject>) {
      const res = await apiRequest(`/courses/${encodeURIComponent(id)}`, { method: 'PATCH', body: subjectData });
      return res.data;
    },
    async deleteSubject(id: string) {
      const res = await apiRequest(`/courses/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return res.data;
    },
  },

  // Token and Local Storage Helpers

  academic: {
    async request<
      T = Array<{ id: string;[key: string]: unknown }> & {
        items?: Array<{ id: string;[key: string]: unknown }>;
        page?: number;
        total?: number;
        teachers?: Array<{ id: string;[key: string]: unknown }>;
        students?: Array<{ id: string;[key: string]: unknown }>;
        summary?: Record<string, unknown>;
        assessment?: Record<string, unknown>;
        record?: Record<string, unknown>;
        result?: Record<string, unknown>;
        id?: string;
      }
    >(_path: string, _method: 'GET' | 'POST' | 'PATCH' | 'PUT' = 'GET', _body?: unknown): Promise<{ success: boolean; data: T }> {
      throw new ApiError({
        status: 410,
        code: 'ACADEMIC_ERP_EXCLUDED',
        message: 'School-only Academic ERP endpoints (/academic/*) are excluded from Newtoz Solo Tutor LMS backend-new.',
      });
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
      return tokenStore.getAccess();
    },
    set(token: string): void {
      tokenStore.setAccess(token);
    },
    remove(): void {
      tokenStore.clearAll();
    },
    getRefresh(): string | null {
      return tokenStore.getRefresh();
    },
    setRefresh(token: string): void {
      tokenStore.setRefresh(token);
    },
  },

  // 1-on-1 Enrolled Tutor Chat API (backend-new /api/v1/chat)
  chat: {
    async getContacts(signal?: AbortSignal) {
      return apiRequest('/chat/conversations', { method: 'GET', signal });
    },

    async getEligibility(partnerId: string) {
      return apiRequestEnvelope(`/chat/eligibility/${encodeURIComponent(partnerId)}`, { method: 'GET' });
    },

    async getMessages(partnerId: string, options?: { after?: string; skipEnrollment?: boolean }) {
      const query = new URLSearchParams();
      if (options?.after) query.append('after', options.after);
      if (options?.skipEnrollment) query.append('skipEnrollment', '1');
      const qs = query.toString();
      return apiRequestEnvelope(
        `/chat/messages/${encodeURIComponent(partnerId)}${qs ? `?${qs}` : ''}`,
        { method: 'GET' }
      );
    },

    async sendMessage(data: { receiverId: string; message?: string; content?: string }) {
      const text = (data.content ?? data.message ?? '').trim();
      return apiRequest('/chat/messages', {
        method: 'POST',
        body: { receiverId: data.receiverId, content: text },
      });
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
