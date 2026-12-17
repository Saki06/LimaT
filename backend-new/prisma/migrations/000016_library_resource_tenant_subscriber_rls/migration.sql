-- Migration 000016: Hybrid Subscribers-Only Study Library RLS
-- When a LibraryResource has visibility = 'SUBSCRIBERS_ONLY':
--   1. If package_id IS NOT NULL -> require active entitlement to that specific package.
--   2. If package_id IS NULL     -> require active PackageSubscription or active Enrollment
--                                   within that tutor's tenant (All My Subscribed Students).
-- Preserves FORCE ROW LEVEL SECURITY, cross-tenant isolation, and all existing grants.

DROP POLICY IF EXISTS rls_library_res_select ON "LibraryResource";

CREATE POLICY rls_library_res_select ON "LibraryResource"
  FOR SELECT
  USING (
    (CURRENT_USER = ANY (ARRAY['newtoz_admin_role'::name, 'newtoz_superadmin_role'::name]))
    OR (
      CURRENT_USER = 'newtoz_user_role'::name
      AND security_internal.app_context_is_valid()
      AND current_setting('app.verified_role'::text, true) = 'TEACHER'::text
      AND tenant_id::text = current_setting('app.verified_tenant_id'::text, true)
    )
    OR (
      CURRENT_USER = 'newtoz_user_role'::name
      AND visibility = 'PUBLIC'::"ResourceVisibility"
      AND deleted_at IS NULL
      AND EXISTS (
        SELECT 1
        FROM "Tenant" t
        WHERE t.id = "LibraryResource".tenant_id
          AND t.status = 'ACTIVE'::"TenantStatus"
          AND t.deleted_at IS NULL
      )
    )
    OR (
      CURRENT_USER = 'newtoz_user_role'::name
      AND security_internal.app_context_is_valid()
      AND visibility = 'SUBSCRIBERS_ONLY'::"ResourceVisibility"
      AND deleted_at IS NULL
      AND (
        (
          package_id IS NOT NULL
          AND security_internal.app_has_package_entitlement(package_id)
        )
        OR (
          package_id IS NULL
          AND (
            EXISTS (
              SELECT 1
              FROM "PackageSubscription" ps
              WHERE ps.tenant_id = "LibraryResource".tenant_id
                AND ps.student_id = ANY (security_internal.app_target_student_ids())
                AND ps.status = 'ACTIVE'::"SubscriptionStatus"
                AND ps.end_date >= NOW()
            )
            OR EXISTS (
              SELECT 1
              FROM "Enrollment" e
              WHERE e.tenant_id = "LibraryResource".tenant_id
                AND e.student_id = ANY (security_internal.app_target_student_ids())
                AND e.status = 'ACTIVE'::"EnrollmentStatus"
                AND (e.expires_at IS NULL OR e.expires_at > NOW())
            )
          )
        )
      )
    )
  );
