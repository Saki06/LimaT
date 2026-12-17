/**
 * Typed Feature-Flag Contract for Newtoz LMS backend-new.
 *
 * Aligns backend-new's 5 typed TenantFeatureConfig booleans with the frontend's
 * portal feature checks without falsely enabling unsupported legacy school/ERP modules.
 *
 * Known Step B / Future Migration 000014 Note:
 * Frozen migration 000004 (rls_tenant_feature_cfg_select) restricts TenantFeatureConfig
 * SELECT under newtoz_user_role to TEACHER. STUDENT and PARENT receive verified tenantId
 * plus SAFE_DEFAULT_FEATURE_FLAGS from GET /api/v1/tenants/my-features. Dynamically
 * reflecting per-tenant Super Admin feature toggles for STUDENT/PARENT requires a
 * separately approved additive migration 000014.
 */

export interface BackendFeatureFlags {
  enableBankSlip: boolean;
  enableCardPayment: boolean;
  enableSports: boolean;
  enableLiveClasses: boolean;
  enableChat: boolean;
}

export interface TenantFeatureLimits {
  maxStudents: number;
  maxStorageMb: number;
}

export interface TenantMyFeaturesPayload {
  tenantId: string | null;
  enabledFeatures: BackendFeatureFlags;
  limits: TenantFeatureLimits;
}

/**
 * Matches backend-new/src/modules/tenant/tenant.controller.ts safe defaults verbatim.
 */
export const SAFE_DEFAULT_FEATURE_FLAGS: Readonly<BackendFeatureFlags> = Object.freeze({
  enableBankSlip: true,
  enableCardPayment: false,
  enableSports: true,
  enableLiveClasses: true,
  enableChat: true,
});

export const SAFE_DEFAULT_LIMITS: Readonly<TenantFeatureLimits> = Object.freeze({
  maxStudents: 100,
  maxStorageMb: 1024,
});

/**
 * Extracts strictly typed BackendFeatureFlags from an arbitrary API payload,
 * applying SAFE_DEFAULT_FEATURE_FLAGS for any missing boolean field.
 */
export function extractBackendFeatureFlags(
  raw?: Record<string, unknown> | Partial<BackendFeatureFlags> | null
): BackendFeatureFlags {
  if (!raw || typeof raw !== 'object') {
    return { ...SAFE_DEFAULT_FEATURE_FLAGS };
  }
  return {
    enableBankSlip:
      typeof raw.enableBankSlip === 'boolean'
        ? raw.enableBankSlip
        : SAFE_DEFAULT_FEATURE_FLAGS.enableBankSlip,
    enableCardPayment:
      typeof raw.enableCardPayment === 'boolean'
        ? raw.enableCardPayment
        : SAFE_DEFAULT_FEATURE_FLAGS.enableCardPayment,
    enableSports:
      typeof raw.enableSports === 'boolean'
        ? raw.enableSports
        : SAFE_DEFAULT_FEATURE_FLAGS.enableSports,
    enableLiveClasses:
      typeof raw.enableLiveClasses === 'boolean'
        ? raw.enableLiveClasses
        : SAFE_DEFAULT_FEATURE_FLAGS.enableLiveClasses,
    enableChat:
      typeof raw.enableChat === 'boolean'
        ? raw.enableChat
        : SAFE_DEFAULT_FEATURE_FLAGS.enableChat,
  };
}

/**
 * Maps backend-new's 5 typed feature flags into the frontend's portal feature map.
 *
 * Rules:
 * - Only maps each of the 5 backend flags to the exact UI features it governs.
 * - Core Solo Tutor LMS workflows (courses, syllabus, assignments, quizzes, past papers)
 *   remain enabled because they are core non-toggleable platform capabilities.
 * - Unsupported legacy school ERP / WhatsApp bot / custom-domain modules are explicitly
 *   set to `false` so they are never falsely enabled.
 */
export function mapBackendFeaturesToPortalMap(
  flags: BackendFeatureFlags
): Record<string, boolean> {
  const anyTuitionPayment = flags.enableBankSlip || flags.enableCardPayment;

  return {
    // Direct canonical backend-new keys
    enableBankSlip: flags.enableBankSlip,
    enableCardPayment: flags.enableCardPayment,
    enableSports: flags.enableSports,
    enableLiveClasses: flags.enableLiveClasses,
    enableChat: flags.enableChat,

    // Payment & Tuition Subscription keys governed by enableBankSlip / enableCardPayment
    tuition_subscriptions: anyTuitionPayment,
    sub_tuition_slips: flags.enableBankSlip,
    sub_tuition_online_pay: flags.enableCardPayment,
    sub_tuition_packages: anyTuitionPayment,
    sub_tuition_receipts: anyTuitionPayment,
    sub_tutor_bank_slip_payment: flags.enableBankSlip,
    sub_tutor_card_payment: flags.enableCardPayment,
    sub_tutor_saas_subscription: true,

    // Live Class keys governed by enableLiveClasses
    live_broadcast_studio: flags.enableLiveClasses,
    sub_live_jitsi: flags.enableLiveClasses,
    sub_live_meet: flags.enableLiveClasses,
    sub_live_zoom: flags.enableLiveClasses,
    sub_live_timetable: flags.enableLiveClasses,
    sub_live_recordings: flags.enableLiveClasses,

    // Sports keys governed by enableSports
    sports: flags.enableSports,
    sports_hub: flags.enableSports,
    sports_events: flags.enableSports,

    // Chat keys governed by enableChat
    chat: flags.enableChat,
    tutor_chat: flags.enableChat,

    // Core non-toggleable Solo Tutor LMS modules
    batch_management: true,
    course_marketplace: true,
    syllabus_builder: true,
    assignments_grading: true,
    sub_syllabus_past_papers: true,
    past_papers_library: true,
    find_teachers: true,

    // Explicitly unsupported legacy features — NEVER falsely enabled
    sub_brand_custom_domain: false,
    sub_brand_whatsapp_bot: false,
    academic_erp: false,
  };
}

/**
 * Safe fail-closed feature map used while feature flags are loading,
 * ensuring optional gated modules are not briefly exposed before verification.
 */
export const LOADING_FAIL_CLOSED_FEATURES: Readonly<Record<string, boolean>> = Object.freeze({
  enableBankSlip: false,
  enableCardPayment: false,
  enableSports: false,
  enableLiveClasses: false,
  enableChat: false,
  sub_tuition_slips: false,
  sub_tuition_online_pay: false,
  live_broadcast_studio: false,
  sports: false,
  sports_hub: false,
  chat: false,
  tutor_chat: false,
  sub_brand_custom_domain: false,
  sub_brand_whatsapp_bot: false,
  academic_erp: false,
});
