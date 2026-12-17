-- Migration 000015: Allow active PackageSubscription students (and their linked parents)
-- to read their subscribed tutor's non-deleted Announcements under PG17 FORCE RLS.
-- Preserves FORCE ROW LEVEL SECURITY, cross-tenant isolation, and all existing grants.

DROP POLICY IF EXISTS rls_announcement_select ON "Announcement";

CREATE POLICY rls_announcement_select ON "Announcement"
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
      AND deleted_at IS NULL
      AND (
        EXISTS (
          SELECT 1
          FROM "Tenant" t
          WHERE t.id = "Announcement".tenant_id
            AND t.type = 'PLATFORM_COMMON'::"TenantType"
        )
        OR (
          security_internal.app_context_is_valid()
          AND (
            EXISTS (
              SELECT 1
              FROM "Enrollment" e
              WHERE e.tenant_id = "Announcement".tenant_id
                AND e.student_id = ANY (security_internal.app_target_student_ids())
                AND e.status = 'ACTIVE'::"EnrollmentStatus"
            )
            OR EXISTS (
              SELECT 1
              FROM "PackageSubscription" ps
              WHERE ps.tenant_id = "Announcement".tenant_id
                AND ps.student_id = ANY (security_internal.app_target_student_ids())
                AND ps.status = 'ACTIVE'::"SubscriptionStatus"
                AND ps.end_date >= NOW()
            )
          )
        )
      )
    )
  );
