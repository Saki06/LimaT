-- Migration 000014: Hybrid Tutor Marketplace RLS Policy
-- Allows public discovery of all active, non-deleted SOLO_TUTOR TeacherProfile records
-- while preserving FORCE ROW LEVEL SECURITY, tenant isolation, and Admin verification badge semantics.
-- Verified tutors (is_verified = true) are prioritized first at the application layer.

DROP POLICY IF EXISTS rls_teacher_profile_select ON public."TeacherProfile";

CREATE POLICY rls_teacher_profile_select
  ON public."TeacherProfile"
  FOR SELECT
  TO newtoz_admin_role, newtoz_superadmin_role, newtoz_user_role, newtoz_worker_role
  USING (
    (CURRENT_USER = ANY (ARRAY['newtoz_admin_role'::name, 'newtoz_superadmin_role'::name, 'newtoz_worker_role'::name]))
    OR (
      CURRENT_USER = 'newtoz_user_role'::name
      AND security_internal.app_context_is_valid()
      AND current_setting('app.verified_role'::text, true) = 'TEACHER'::text
      AND (tenant_id)::text = current_setting('app.verified_tenant_id'::text, true)
    )
    OR (
      CURRENT_USER = 'newtoz_user_role'::name
      AND deleted_at IS NULL
      AND EXISTS (
        SELECT 1
        FROM public."Tenant" t
        WHERE t.id = "TeacherProfile".tenant_id
          AND t.status = 'ACTIVE'::public."TenantStatus"
          AND t.type = 'SOLO_TUTOR'::public."TenantType"
          AND t.deleted_at IS NULL
      )
    )
  );
