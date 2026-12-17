import type { Tenant, TenantType } from '@/types/tenant';

interface BackendTenantSettings {
  type?: TenantType;
  adminEmail?: string;
  contactPhone?: string;
  adminName?: string;
  studentCount?: number;
  teacherCount?: number;
  monthlyFeeLkr?: number;
  enabledFeatures?: Record<string, boolean>;
  renewalDate?: string;
  primaryColor?: string;
  address?: string;
  tagline?: string;
  subjects?: Array<string | { name?: string | null }>;
  [key: string]: unknown;
}

interface BackendFeatureConfig {
  enableBankSlip?: boolean;
  enableCardPayment?: boolean;
  enableSports?: boolean;
  enableLiveClasses?: boolean;
  enableChat?: boolean;
  maxStudents?: number | null;
  maxStorageMb?: number | null;
}

interface BackendTenant {
  id: string;
  name: string;
  slug: string;
  type?: string | null;
  plan?: string | null;
  status?: string | null;
  settings?: BackendTenantSettings | null;
  featureConfig?: BackendFeatureConfig | null;
  courses?: Array<string | { id?: string; title?: string; code?: string }>;
  createdAt: string;
  _count?: {
    users?: number;
    courses?: number;
  };
}

export function mapBackendTenant(data: BackendTenant): Tenant {
  const settings: BackendTenantSettings = data.settings ?? {};
  const fc: BackendFeatureConfig = data.featureConfig ?? {};

  const plan = String(data.plan || 'pro').toLowerCase();
  const status = String(data.status || 'active').toLowerCase();

  const subjectsList: string[] = Array.isArray(settings.subjects)
    ? settings.subjects
        .map((s) => (typeof s === 'string' ? s : s?.name))
        .filter((name): name is string => Boolean(name))
    : [];

  const coursesList: string[] = Array.isArray(data.courses)
    ? data.courses
        .map((c) => (typeof c === 'string' ? c : c?.title))
        .filter((title): title is string => Boolean(title))
    : [];

  const featureConfigMap: Record<string, boolean> = {};
  if (typeof fc.enableBankSlip === 'boolean') featureConfigMap.enableBankSlip = fc.enableBankSlip;
  if (typeof fc.enableCardPayment === 'boolean') featureConfigMap.enableCardPayment = fc.enableCardPayment;
  if (typeof fc.enableSports === 'boolean') featureConfigMap.enableSports = fc.enableSports;
  if (typeof fc.enableLiveClasses === 'boolean') featureConfigMap.enableLiveClasses = fc.enableLiveClasses;
  if (typeof fc.enableChat === 'boolean') featureConfigMap.enableChat = fc.enableChat;

  const mergedFeatures: Record<string, boolean> = {
    ...(settings.enabledFeatures ?? {}),
    ...featureConfigMap,
  };

  return {
    id: data.id,
    name: data.name,
    code: data.slug,
    type: settings.type ?? 'individual_teacher',
    plan: plan === 'starter' || plan === 'enterprise' ? plan : 'pro',
    status:
      status === 'trial'
        ? 'trial'
        : status === 'suspended'
          ? 'suspended'
          : status === 'inactive' || status === 'archived'
            ? 'inactive'
            : 'active',
    contactEmail: settings.adminEmail ?? '',
    contactPhone: settings.contactPhone ?? '',
    adminName: settings.adminName ?? '',
    studentCount: settings.studentCount ?? data._count?.users ?? 0,
    teacherCount: settings.teacherCount ?? (data.type === 'SOLO_TUTOR' ? 1 : 0),
    monthlyFeeLkr: settings.monthlyFeeLkr ?? 0,
    enabledFeatures: mergedFeatures,
    createdAt: data.createdAt,
    renewalDate: settings.renewalDate ?? '',
    primaryColor: settings.primaryColor,
    address: settings.address,
    tagline: settings.tagline,
    subjects: subjectsList,
    courses: coursesList,
  };
}
