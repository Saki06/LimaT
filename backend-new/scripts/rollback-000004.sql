-- ============================================================================
-- Newtoz LMS — Phase 3.1: Complete Rollback Script for Migration 000004
-- Strictly reverses 000004_system_auth_isolation back to exact post-000003 baseline.
-- Rules:
--   - ZERO DROP OWNED BY
--   - ZERO DROP SCHEMA ... CASCADE (uses DROP SCHEMA auth_internal RESTRICT)
--   - AWS RDS PG 17 compatible (handles non-superuser CREATEROLE temporary SET)
--   - Restores all 20 public RLS policies verbatim to 000002 + 000003 definitions
--   - Restores C5-A global ALTER DEFAULT PRIVILEGES before DROP ROLE
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- R1. Stage 1 — AWS RDS PG 17 temporary SET for non-superuser CREATEROLE
-- ----------------------------------------------------------------------------
DO $$
DECLARE v_is_super BOOLEAN;
BEGIN
  SELECT rolsuper INTO v_is_super FROM pg_catalog.pg_roles WHERE rolname = session_user;
  IF NOT v_is_super THEN
    EXECUTE format(
      'GRANT newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner TO %I WITH INHERIT FALSE, SET TRUE, ADMIN FALSE',
      session_user
    );
  END IF;
END
$$;

-- ----------------------------------------------------------------------------
-- R2. Stage 2 (OWNER-MATCHED) — Restore All 20 Modified Public RLS Policies
--     Verbatim to Post-000003 Baseline & Revoke Public Table/Column Grants
-- ----------------------------------------------------------------------------
RESET ROLE;
DO $$
DECLARE v_owner TEXT;
BEGIN
  SELECT pg_catalog.pg_get_userbyid(c.relowner) INTO v_owner
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'User';
  IF v_owner = 'newtoz_migrator' THEN
    EXECUTE 'SET LOCAL ROLE newtoz_migrator';
  ELSIF v_owner = session_user THEN
    EXECUTE 'RESET ROLE';
  ELSE
    RAISE EXCEPTION 'UNEXPECTED_PUBLIC_TABLE_OWNER: %', v_owner;
  END IF;
END
$$;

-- Drop the 9 Option Fix-B *_auth_owner leaf policies (restores 254 -> 245 policies)
DROP POLICY IF EXISTS rls_tenant_select_auth_owner ON public."Tenant";
DROP POLICY IF EXISTS rls_tenant_insert_auth_owner ON public."Tenant";
DROP POLICY IF EXISTS rls_tenant_feature_cfg_select_auth_owner ON public."TenantFeatureConfig";
DROP POLICY IF EXISTS rls_user_select_auth_owner ON public."User";
DROP POLICY IF EXISTS rls_user_insert_auth_owner ON public."User";
DROP POLICY IF EXISTS rls_user_update_auth_owner ON public."User";
DROP POLICY IF EXISTS rls_student_profile_select_auth_owner ON public."StudentProfile";
DROP POLICY IF EXISTS rls_parent_profile_select_auth_owner ON public."ParentProfile";
DROP POLICY IF EXISTS rls_teacher_profile_select_auth_owner ON public."TeacherProfile";

-- 2.1 Tenant (rls_tenant_select from 000003 L56-73; rls_tenant_insert from 000002 L1414-1416)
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

DROP POLICY rls_tenant_insert ON public."Tenant";
CREATE POLICY rls_tenant_insert ON public."Tenant" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_worker_role', 'newtoz_superadmin_role')
);

-- 2.2 TenantFeatureConfig (000002 L1427-1431)
DROP POLICY rls_tenant_feature_cfg_select ON public."TenantFeatureConfig";
CREATE POLICY rls_tenant_feature_cfg_select ON public."TenantFeatureConfig" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);

DROP POLICY rls_tenant_feature_cfg_insert ON public."TenantFeatureConfig";
CREATE POLICY rls_tenant_feature_cfg_insert ON public."TenantFeatureConfig" FOR INSERT WITH CHECK (current_user IN ('newtoz_superadmin_role', 'newtoz_worker_role'));

-- 2.3 User (000002 L1368-1383)
DROP POLICY rls_user_select ON public."User";
CREATE POLICY rls_user_select ON public."User" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role', 'newtoz_broker_role', 'newtoz_security_owner')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND id::TEXT = current_setting('app.verified_user_id', TRUE))
);

DROP POLICY rls_user_insert ON public."User";
CREATE POLICY rls_user_insert ON public."User" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role')
);

DROP POLICY rls_user_update ON public."User";
CREATE POLICY rls_user_update ON public."User" FOR UPDATE USING (
  current_user IN ('newtoz_worker_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_admin_role' AND role NOT IN ('ADMIN', 'SUPER_ADMIN'))
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND id::TEXT = current_setting('app.verified_user_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_worker_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_admin_role' AND role NOT IN ('ADMIN', 'SUPER_ADMIN'))
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND id::TEXT = current_setting('app.verified_user_id', TRUE))
);

-- 2.4 StudentProfile (000002 L1676-1687)
DROP POLICY rls_student_profile_select ON public."StudentProfile";
CREATE POLICY rls_student_profile_select ON public."StudentProfile" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role', 'newtoz_security_owner')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    user_id::TEXT = current_setting('app.verified_user_id', TRUE)
    OR (current_setting('app.verified_role', TRUE) = 'PARENT' AND id = ANY(security_internal.app_target_student_ids()))
    OR (current_setting('app.verified_role', TRUE) = 'TEACHER' AND (
      EXISTS (SELECT 1 FROM public."Enrollment" e WHERE e.student_id = "StudentProfile".id AND e.tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
      OR EXISTS (SELECT 1 FROM public."PackageSubscription" ps WHERE ps.student_id = "StudentProfile".id AND ps.tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    ))
  ))
);

DROP POLICY rls_student_profile_insert ON public."StudentProfile";
CREATE POLICY rls_student_profile_insert ON public."StudentProfile" FOR INSERT WITH CHECK (current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role'));

-- 2.5 ParentProfile (000002 L1718-1722)
DROP POLICY rls_parent_profile_select ON public."ParentProfile";
CREATE POLICY rls_parent_profile_select ON public."ParentProfile" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role', 'newtoz_security_owner')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE))
);

DROP POLICY rls_parent_profile_insert ON public."ParentProfile";
CREATE POLICY rls_parent_profile_insert ON public."ParentProfile" FOR INSERT WITH CHECK (current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role'));

-- 2.6 TeacherProfile (000002 L1491-1496)
DROP POLICY rls_teacher_profile_select ON public."TeacherProfile";
CREATE POLICY rls_teacher_profile_select ON public."TeacherProfile" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
  OR (current_user = 'newtoz_user_role' AND is_verified = TRUE AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id = tenant_id AND t.status = 'ACTIVE' AND t.type = 'SOLO_TUTOR' AND t.deleted_at IS NULL))
);

DROP POLICY rls_teacher_profile_insert ON public."TeacherProfile";
CREATE POLICY rls_teacher_profile_insert ON public."TeacherProfile" FOR INSERT WITH CHECK (current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role'));

-- 2.7 RefreshToken (000002 L1387-1389)
DROP POLICY rls_refresh_token_select ON public."RefreshToken";
CREATE POLICY rls_refresh_token_select ON public."RefreshToken" FOR SELECT USING (current_user = 'newtoz_worker_role');

DROP POLICY rls_refresh_token_insert ON public."RefreshToken";
CREATE POLICY rls_refresh_token_insert ON public."RefreshToken" FOR INSERT WITH CHECK (current_user = 'newtoz_worker_role');

DROP POLICY rls_refresh_token_update ON public."RefreshToken";
CREATE POLICY rls_refresh_token_update ON public."RefreshToken" FOR UPDATE USING (current_user = 'newtoz_worker_role') WITH CHECK (current_user = 'newtoz_worker_role');

-- 2.8 RevokedToken (000002 L1393-1394)
DROP POLICY rls_revoked_token_select ON public."RevokedToken";
CREATE POLICY rls_revoked_token_select ON public."RevokedToken" FOR SELECT USING (current_user IN ('newtoz_worker_role', 'newtoz_broker_role'));

DROP POLICY rls_revoked_token_insert ON public."RevokedToken";
CREATE POLICY rls_revoked_token_insert ON public."RevokedToken" FOR INSERT WITH CHECK (current_user = 'newtoz_worker_role');

-- 2.9 EmailVerificationToken (000002 L1399-1401)
DROP POLICY rls_email_verif_select ON public."EmailVerificationToken";
CREATE POLICY rls_email_verif_select ON public."EmailVerificationToken" FOR SELECT USING (current_user = 'newtoz_worker_role');

DROP POLICY rls_email_verif_update ON public."EmailVerificationToken";
CREATE POLICY rls_email_verif_update ON public."EmailVerificationToken" FOR UPDATE USING (current_user = 'newtoz_worker_role') WITH CHECK (current_user = 'newtoz_worker_role');

-- Revoke all public table/sequence grants from the 5 auth roles
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM newtoz_auth_role, newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM newtoz_auth_role, newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;

-- ----------------------------------------------------------------------------
-- R3. Safe Removal of auth_internal Objects (Owner-Matched, ZERO CASCADE)
-- ----------------------------------------------------------------------------
SET LOCAL ROLE newtoz_auth_login_owner;
DROP FUNCTION IF EXISTS auth_internal.authenticate_and_issue_refresh(TEXT, TEXT, TEXT, UUID, TIMESTAMPTZ, TEXT, TEXT) RESTRICT;
DROP FUNCTION IF EXISTS auth_internal._const_time_eq(TEXT, TEXT) RESTRICT;

SET LOCAL ROLE newtoz_auth_session_owner;
DROP FUNCTION IF EXISTS auth_internal.rotate_refresh_token(TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT) RESTRICT;
DROP FUNCTION IF EXISTS auth_internal.logout_session(TEXT, TIMESTAMPTZ, TEXT) RESTRICT;

SET LOCAL ROLE newtoz_auth_token_owner;
DROP FUNCTION IF EXISTS auth_internal.consume_email_verification_token(TEXT) RESTRICT;
DROP FUNCTION IF EXISTS auth_internal.consume_password_reset_token(TEXT, TEXT) RESTRICT;

SET LOCAL ROLE newtoz_auth_reg_owner;
DROP FUNCTION IF EXISTS auth_internal.complete_user_registration(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) RESTRICT;
DROP FUNCTION IF EXISTS auth_internal.complete_solo_tutor_onboarding(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], TEXT) RESTRICT;
DROP FUNCTION IF EXISTS auth_internal.purge_expired_challenge_outbox() RESTRICT;

-- Drop dependent table first, then parent table (RESTRICT only)
DROP TABLE IF EXISTS auth_internal.challenge_delivery_outbox RESTRICT;
DROP TABLE IF EXISTS auth_internal.pending_registration_challenges RESTRICT;

-- Fail-closed check: 0 objects remain inside auth_internal before DROP SCHEMA RESTRICT
DO $$
DECLARE v_ns OID; v_rem INTEGER;
BEGIN
  SELECT oid INTO v_ns FROM pg_catalog.pg_namespace WHERE nspname = 'auth_internal';
  IF v_ns IS NOT NULL THEN
    SELECT
      (SELECT COUNT(*) FROM pg_catalog.pg_class WHERE relnamespace = v_ns) +
      (SELECT COUNT(*) FROM pg_catalog.pg_proc WHERE pronamespace = v_ns) +
      (SELECT COUNT(*) FROM pg_catalog.pg_type WHERE typnamespace = v_ns) +
      (SELECT COUNT(*) FROM pg_catalog.pg_default_acl WHERE defaclnamespace = v_ns)
    INTO v_rem;
    IF v_rem <> 0 THEN
      RAISE EXCEPTION 'ROLLBACK_AUTH_INTERNAL_NOT_EMPTY: % objects remain', v_rem;
    END IF;
  END IF;
END
$$;

DROP SCHEMA IF EXISTS auth_internal RESTRICT;

-- ----------------------------------------------------------------------------
-- R4. C5-A Global Default Privilege Restoration (Restores 0 pg_default_acl Rows)
-- ----------------------------------------------------------------------------
SET LOCAL ROLE newtoz_auth_reg_owner;
ALTER DEFAULT PRIVILEGES FOR ROLE newtoz_auth_reg_owner GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
SET LOCAL ROLE newtoz_auth_login_owner;
ALTER DEFAULT PRIVILEGES FOR ROLE newtoz_auth_login_owner GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
SET LOCAL ROLE newtoz_auth_session_owner;
ALTER DEFAULT PRIVILEGES FOR ROLE newtoz_auth_session_owner GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
SET LOCAL ROLE newtoz_auth_token_owner;
ALTER DEFAULT PRIVILEGES FOR ROLE newtoz_auth_token_owner GRANT EXECUTE ON FUNCTIONS TO PUBLIC;

-- ----------------------------------------------------------------------------
-- R5. Stage 1 — Restore public USAGE TO PUBLIC & Revoke security_internal / CONNECT / Memberships
-- ----------------------------------------------------------------------------
RESET ROLE;

GRANT USAGE ON SCHEMA public TO PUBLIC;
REVOKE ALL ON SCHEMA public FROM newtoz_auth_role, newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;

-- Restore exact original 000002 L1011-1058 security_internal.enforce_user_column_update() & ownership
CREATE OR REPLACE FUNCTION security_internal.enforce_user_column_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, security_internal
AS $$
BEGIN
  IF current_user = 'newtoz_worker_role' THEN
    RETURN NEW;
  END IF;

  IF current_user = 'newtoz_admin_role' THEN
    IF OLD.role IN ('ADMIN', 'SUPER_ADMIN') OR NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Central Admin cannot modify ADMIN or SUPER_ADMIN accounts or change roles' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF current_user = 'newtoz_superadmin_role' THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
      RAISE EXCEPTION 'Role and tenant_id changes require trusted auth workflow' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF current_user = 'newtoz_user_role' THEN
    IF NOT security_internal.app_context_is_valid() OR OLD.id::TEXT <> pg_catalog.current_setting('app.verified_user_id', TRUE) THEN
      RAISE EXCEPTION 'Unauthorized User update' USING ERRCODE = '42501';
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.email_verified IS DISTINCT FROM OLD.email_verified
       OR NEW.password_hash IS DISTINCT FROM OLD.password_hash
       OR NEW.google_id IS DISTINCT FROM OLD.google_id
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
       OR NEW.token_version IS DISTINCT FROM OLD.token_version
       OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
       OR NEW.anonymized_at IS DISTINCT FROM OLD.anonymized_at THEN
      RAISE EXCEPTION 'Forbidden sensitive column update on User' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Role % not authorized to update User', current_user USING ERRCODE = '42501';
END;
$$;
ALTER FUNCTION security_internal.enforce_user_column_update() OWNER TO newtoz_security_owner;

REVOKE ALL ON SCHEMA security_internal FROM newtoz_auth_role, newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;

DO $$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM newtoz_auth_role', current_database());
END
$$;

REVOKE newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner
  FROM newtoz_migrator;

-- Revoke temporary session_user SET grants if non-superuser CREATEROLE
DO $$
DECLARE v_is_super BOOLEAN;
BEGIN
  SELECT rolsuper INTO v_is_super FROM pg_catalog.pg_roles WHERE rolname = session_user;
  IF NOT v_is_super THEN
    EXECUTE format(
      'REVOKE newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner FROM %I GRANTED BY %I',
      session_user, session_user
    );
  END IF;
END
$$;

-- ----------------------------------------------------------------------------
-- R6. Pre-DROP ROLE 3-Way Gate, DROP ROLE & 7-Point Post-DROP Verification
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_auth_oids OID[];
  v_cnt       INTEGER;
  v_is_super  BOOLEAN;
  v_exec_oid  OID;
BEGIN
  SELECT array_agg(oid) INTO v_auth_oids
  FROM pg_catalog.pg_roles
  WHERE rolname IN ('newtoz_auth_role','newtoz_auth_reg_owner','newtoz_auth_login_owner','newtoz_auth_session_owner','newtoz_auth_token_owner');

  SELECT oid, rolsuper INTO v_exec_oid, v_is_super FROM pg_catalog.pg_roles WHERE rolname = current_user;

  -- Check 1: 0 pg_default_acl rows for the 5 auth roles
  SELECT COUNT(*) INTO v_cnt FROM pg_catalog.pg_default_acl WHERE defaclrole = ANY(v_auth_oids);
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'ROLLBACK_DEFACL_FAIL: % rows remain', v_cnt; END IF;

  -- Check 2: 0 unexpected pg_auth_members (roleid/member/grantor) — allowing Mode A auto ADMIN row only
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_auth_members m
  WHERE (m.roleid = ANY(v_auth_oids) OR m.member = ANY(v_auth_oids) OR m.grantor = ANY(v_auth_oids))
    AND NOT (NOT v_is_super AND m.roleid = ANY(v_auth_oids) AND m.member = v_exec_oid AND m.grantor = 10::oid AND m.admin_option = TRUE AND m.inherit_option = FALSE AND m.set_option = FALSE);
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'ROLLBACK_AUTH_MEMBERS_FAIL: % unexpected rows remain', v_cnt; END IF;

  -- Check 3: 0 pg_shdepend rows for the 5 auth roles
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_shdepend d
  WHERE d.refclassid = 'pg_catalog.pg_authid'::regclass AND d.refobjid = ANY(v_auth_oids);
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'ROLLBACK_SHDEPEND_FAIL: % dependencies remain', v_cnt; END IF;
END
$$;

DROP ROLE newtoz_auth_role, newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;

-- 7-Point Post-DROP Verification
DO $$
DECLARE v_cnt INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_cnt FROM pg_catalog.pg_roles
  WHERE rolname IN ('newtoz_auth_role','newtoz_auth_reg_owner','newtoz_auth_login_owner','newtoz_auth_session_owner','newtoz_auth_token_owner');
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'ROLLBACK_POST_DROP_ROLES_FAIL: %', v_cnt; END IF;

  SELECT COUNT(*) INTO v_cnt FROM pg_catalog.pg_namespace WHERE nspname = 'auth_internal';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'ROLLBACK_POST_DROP_SCHEMA_FAIL: %', v_cnt; END IF;

  SELECT COUNT(*) INTO v_cnt FROM pg_catalog.pg_policies WHERE schemaname = 'public';
  IF v_cnt <> 245 THEN RAISE EXCEPTION 'ROLLBACK_POST_DROP_RLS_COUNT_FAIL: %', v_cnt; END IF;

  IF NOT pg_catalog.pg_has_role('newtoz_migrator', 'newtoz_security_owner', 'MEMBER') THEN
    RAISE EXCEPTION 'ROLLBACK_SEC_OWNER_MEMBERSHIP_LOST';
  END IF;
END
$$;

COMMIT;
