-- ============================================================================
-- NEWTOZ LMS — PHASE 2.3 FINAL RLS REMEDIATION MIGRATION
-- 000003_fix_rls_recursion_and_entitlement_grants/migration.sql
-- ============================================================================
-- STATUS: APPROVED FOR STAGE B EXECUTION ON ISOLATED LOCAL PG 17.6 DB.
--
-- Remediates Defect A (CourseModule <-> Lesson 42P17 recursion) and Defect B
-- (PackageCourse -> Tenant 42501 in app_has_course_entitlement) while:
--   1. Preserving the EXACT original CourseModule public visibility rule:
--      PUB sees a CourseModule ONLY if it is published, non-deleted, under a
--      published non-deleted Course & ACTIVE non-deleted Tenant, AND contains
--      at least one published non-deleted is_free_preview = TRUE Lesson.
--   2. Eliminating cross-tenant metadata oracles:
--      app_module_has_public_free_preview(UUID) validates ALL FOUR public
--      publication/active predicates internally AND via FORCE RLS on every
--      referenced table (zero USING (TRUE) policies).
--   3. Preserving PackageCourse remediation with ZERO grants on Package and
--      ZERO USING (TRUE) policies.
--   4. Preserving all 8 PostgreSQL roles (all NOBYPASSRLS; newtoz_security_owner
--      NOLOGIN) and FORCE ROW LEVEL SECURITY on all 60 public tables.
--   5. Policy count delta: 240 baseline - 5 dropped + 5 recreated + 5 new
--      (*_sec_owner) = 245 total public RLS policies (subject to live catalog
--      verification after Stage B execution).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- REMEDIATION A: Break CourseModule <-> Lesson RLS Cycle Without Expanding
--                Public Visibility or Creating a Cross-Tenant Metadata Oracle
-- ----------------------------------------------------------------------------

-- 1. Minimal column-restricted SELECT grants for newtoz_security_owner (NOLOGIN,
--    NOBYPASSRLS) — status/publication/FK metadata columns ONLY.
--    Zero content, title, description, video/file URL, pricing, or PII columns.
--    Zero grants on public."Package".
GRANT SELECT (id, status, deleted_at)
  ON public."Tenant" TO newtoz_security_owner;

GRANT SELECT (id, tenant_id, is_published, deleted_at)
  ON public."Course" TO newtoz_security_owner;

GRANT SELECT (id, course_id, is_published, deleted_at)
  ON public."CourseModule" TO newtoz_security_owner;

GRANT SELECT (module_id, course_id, is_free_preview, is_published, deleted_at)
  ON public."Lesson" TO newtoz_security_owner;

-- 2. Narrowly scoped public-metadata-only SELECT policies TO newtoz_security_owner
--    (ZERO USING (TRUE) policies; ZERO table subqueries -> strictly leaf nodes).
--    Existing runtime SELECT policies are explicitly role-scoped so PostgreSQL
--    never plans runtime subqueries under newtoz_security_owner.

DROP POLICY rls_tenant_select ON public."Tenant";

CREATE POLICY rls_tenant_select
  ON public."Tenant"
  FOR SELECT
  TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role
  USING (
    current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
    OR (
      current_user = 'newtoz_user_role'
      AND status = 'ACTIVE'
      AND deleted_at IS NULL
    )
    OR (
      current_user = 'newtoz_user_role'
      AND security_internal.app_context_is_valid()
      AND current_setting('app.verified_role', TRUE) = 'TEACHER'
      AND id::TEXT = current_setting('app.verified_tenant_id', TRUE)
    )
  );

CREATE POLICY rls_tenant_select_sec_owner
  ON public."Tenant"
  FOR SELECT
  TO newtoz_security_owner
  USING (
    status = 'ACTIVE'
    AND deleted_at IS NULL
  );

DROP POLICY rls_course_select ON public."Course";

CREATE POLICY rls_course_select
  ON public."Course"
  FOR SELECT
  TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role
  USING (
    current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
    OR (
      current_user = 'newtoz_user_role'
      AND security_internal.app_context_is_valid()
      AND current_setting('app.verified_role', TRUE) = 'TEACHER'
      AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
    )
    OR (
      current_user = 'newtoz_user_role'
      AND is_published = TRUE
      AND deleted_at IS NULL
      AND EXISTS (
        SELECT 1
          FROM public."Tenant" t
         WHERE t.id = "Course".tenant_id
           AND t.status = 'ACTIVE'
           AND t.deleted_at IS NULL
      )
    )
    OR (
      current_user = 'newtoz_user_role'
      AND security_internal.app_context_is_valid()
      AND current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT')
      AND security_internal.app_has_course_entitlement(id)
    )
  );

CREATE POLICY rls_course_select_sec_owner
  ON public."Course"
  FOR SELECT
  TO newtoz_security_owner
  USING (
    is_published = TRUE
    AND deleted_at IS NULL
  );

CREATE POLICY rls_course_module_select_sec_owner
  ON public."CourseModule"
  FOR SELECT
  TO newtoz_security_owner
  USING (
    is_published = TRUE
    AND deleted_at IS NULL
  );

CREATE POLICY rls_lesson_select_sec_owner
  ON public."Lesson"
  FOR SELECT
  TO newtoz_security_owner
  USING (
    is_free_preview = TRUE
    AND is_published = TRUE
    AND deleted_at IS NULL
  );

-- 3. Strictly scoped SECURITY DEFINER helper (LANGUAGE plpgsql to prevent SQL
--    inlining). Returns TRUE if and only if p_module_id is ALREADY publicly
--    visible (published non-deleted CourseModule + published non-deleted Course
--    + ACTIVE non-deleted Tenant + published non-deleted free-preview Lesson).
--    Direct SQL invocation on any draft, deleted, suspended-tenant, or paid-only
--    module returns FALSE (zero private metadata oracle).
CREATE OR REPLACE FUNCTION security_internal.app_module_has_public_free_preview(p_module_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
BEGIN
  IF p_module_id IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
      FROM public."CourseModule" m
      JOIN public."Course" c ON c.id = m.course_id
      JOIN public."Tenant" t ON t.id = c.tenant_id
      JOIN public."Lesson" l ON l.module_id = m.id AND l.course_id = c.id
     WHERE m.id = p_module_id
       AND m.is_published = TRUE
       AND m.deleted_at IS NULL
       AND c.is_published = TRUE
       AND c.deleted_at IS NULL
       AND t.status = 'ACTIVE'
       AND t.deleted_at IS NULL
       AND l.is_free_preview = TRUE
       AND l.is_published = TRUE
       AND l.deleted_at IS NULL
  );
END;
$$;

ALTER FUNCTION security_internal.app_module_has_public_free_preview(UUID)
  OWNER TO newtoz_security_owner;

REVOKE ALL ON FUNCTION security_internal.app_module_has_public_free_preview(UUID)
  FROM PUBLIC;

-- Granted ONLY to the exact roles scoped on rls_course_module_select so
-- PostgreSQL permission checks succeed during policy planning.
GRANT EXECUTE ON FUNCTION security_internal.app_module_has_public_free_preview(UUID)
  TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role;

-- 4. Update CourseModule SELECT policy: preserves exact original free-preview
--    visibility rule while eliminating CourseModule <-> Lesson RLS recursion.
DROP POLICY rls_course_module_select ON public."CourseModule";

CREATE POLICY rls_course_module_select
  ON public."CourseModule"
  FOR SELECT
  TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role
  USING (
    current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
    OR (
      current_user = 'newtoz_user_role'
      AND security_internal.app_context_is_valid()
      AND current_setting('app.verified_role', TRUE) = 'TEACHER'
      AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
    )
    OR (
      current_user = 'newtoz_user_role'
      AND is_published = TRUE
      AND deleted_at IS NULL
      AND security_internal.app_has_course_entitlement(course_id)
    )
    OR (
      current_user = 'newtoz_user_role'
      AND is_published = TRUE
      AND deleted_at IS NULL
      AND security_internal.app_module_has_public_free_preview(id)
    )
  );

-- 5. Lesson SELECT remains unchanged in predicate (enforces published Course +
--    published CourseModule for free preview, and app_has_course_entitlement for
--    paid lessons) and is explicitly role-scoped to non-owner runtime roles.
DROP POLICY rls_lesson_select ON public."Lesson";

CREATE POLICY rls_lesson_select
  ON public."Lesson"
  FOR SELECT
  TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role
  USING (
    current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
    OR (
      current_user = 'newtoz_user_role'
      AND security_internal.app_context_is_valid()
      AND current_setting('app.verified_role', TRUE) = 'TEACHER'
      AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
    )
    OR (
      current_user = 'newtoz_user_role'
      AND is_free_preview = TRUE
      AND is_published = TRUE
      AND deleted_at IS NULL
      AND EXISTS (
        SELECT 1
          FROM public."Course" c
          JOIN public."CourseModule" m ON m.course_id = c.id
         WHERE c.id = "Lesson".course_id
           AND m.id = "Lesson".module_id
           AND c.is_published = TRUE
           AND c.deleted_at IS NULL
           AND m.is_published = TRUE
           AND m.deleted_at IS NULL
      )
    )
    OR (
      current_user = 'newtoz_user_role'
      AND is_published = TRUE
      AND deleted_at IS NULL
      AND security_internal.app_has_course_entitlement(course_id)
    )
  );

-- ----------------------------------------------------------------------------
-- REMEDIATION B: Scoped PackageCourse SELECT for newtoz_security_owner (42501)
-- (Preserved unchanged: ZERO grants on Package; ZERO USING (TRUE) policy)
-- ----------------------------------------------------------------------------

DROP POLICY rls_package_course_select ON public."PackageCourse";

CREATE POLICY rls_package_course_select
  ON public."PackageCourse"
  FOR SELECT
  TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role
  USING (
    current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
    OR (
      current_user = 'newtoz_user_role'
      AND security_internal.app_context_is_valid()
      AND current_setting('app.verified_role', TRUE) = 'TEACHER'
      AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
    )
    OR (
      current_user = 'newtoz_user_role'
      AND EXISTS (
        SELECT 1
          FROM public."Package" p
         WHERE p.id = "PackageCourse".package_id
           AND p.is_published = TRUE
           AND p.deleted_at IS NULL
      )
    )
  );

-- Narrowly scoped TO newtoz_security_owner ONLY (NOLOGIN, NOBYPASSRLS):
-- Permits SELECT on PackageCourse ONLY when a verified actor context is active
-- AND that verified actor has an ACTIVE, non-expired PackageSubscription covering
-- the package_id. Never plans public."Package" or public."Tenant".
CREATE POLICY rls_package_course_select_sec_owner
  ON public."PackageCourse"
  FOR SELECT
  TO newtoz_security_owner
  USING (
    security_internal.app_context_is_valid()
    AND EXISTS (
      SELECT 1
        FROM public."PackageSubscription" ps
       WHERE ps.package_id = "PackageCourse".package_id
         AND ps.student_id = ANY(security_internal.app_target_student_ids())
         AND ps.status = 'ACTIVE'
         AND ps.end_date >= NOW()
    )
  );

COMMIT;
