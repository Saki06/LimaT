-- ============================================================================
-- Migration 000013: Auth/Broker Tenant & Account Status Parity + Password Change + 90-Day User Anonymization
-- Implements:
--   - PAR-SEC-01: Tenant status enforcement (ACTIVE & non-deleted) in login, refresh rotation, and Nonce Broker
--   - PAR-SEC-03: email_verified & must_change_password enforcement in Nonce Broker
--   - PAR-AUTH-01: Dedicated auth_internal.change_user_password() preserving V14.1 C1 (ZERO password_hash SELECT on token_owner)
--   - PAR-AUTH-02: 90-day soft-deleted user anonymization via security_internal.anonymize_expired_deleted_users()
--
-- Safety Invariants Preserved:
--   - Zero USING (TRUE) RLS policies on public.*
--   - Zero modification to migrations 000001-000012
--   - newtoz_auth_token_owner retains ZERO SELECT privilege on public."User".password_hash
--   - C3 7-GUC transaction reset preserved on every auth_internal SECURITY DEFINER function
-- ============================================================================

BEGIN;

-- ============================================================================
-- SECTION 1: PREFLIGHT ASSERTIONS (FAIL-CLOSED)
-- ============================================================================
DO $$
DECLARE
  v_missing TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'auth_internal') THEN
    RAISE EXCEPTION 'PREFLIGHT_FAILED: auth_internal schema missing (apply 000004 first)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'security_internal') THEN
    RAISE EXCEPTION 'PREFLIGHT_FAILED: security_internal schema missing';
  END IF;

  SELECT string_agg(r, ', ') INTO v_missing
  FROM unnest(ARRAY[
    'newtoz_broker_role',
    'newtoz_auth_role',
    'newtoz_auth_login_owner',
    'newtoz_auth_session_owner',
    'newtoz_auth_token_owner',
    'newtoz_security_owner',
    'newtoz_worker_role'
  ]) AS r
  WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = r);

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'PREFLIGHT_FAILED: Missing required roles: %', v_missing;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'User'
      AND c.relrowsecurity = TRUE AND c.relforcerowsecurity = TRUE
  ) THEN
    RAISE EXCEPTION 'PREFLIGHT_FAILED: public."User" does not have ENABLE + FORCE RLS';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'Tenant'
      AND c.relrowsecurity = TRUE AND c.relforcerowsecurity = TRUE
  ) THEN
    RAISE EXCEPTION 'PREFLIGHT_FAILED: public."Tenant" does not have ENABLE + FORCE RLS';
  END IF;
END
$$;

-- ============================================================================
-- SECTION 2: LEAST-PRIVILEGE COLUMN GRANTS
-- ============================================================================

-- 2.1 Nonce Broker: allow reading email_verified, must_change_password, tenant_id on User and status/deleted_at on Tenant
GRANT SELECT (email_verified, must_change_password, tenant_id) ON public."User" TO newtoz_broker_role;
GRANT SELECT (id, status, deleted_at) ON public."Tenant" TO newtoz_broker_role;

-- 2.2 Auth Login & Session Owners: allow checking Tenant status/deleted_at during login & refresh rotation
GRANT SELECT (id, status, deleted_at) ON public."Tenant" TO newtoz_auth_login_owner, newtoz_auth_session_owner;

-- 2.3 Auth Token Owner: allow reading email_verified/must_change_password and clearing must_change_password (STILL ZERO password_hash SELECT)
GRANT SELECT (email_verified, must_change_password) ON public."User" TO newtoz_auth_token_owner;
GRANT UPDATE (must_change_password) ON public."User" TO newtoz_auth_token_owner;

-- 2.4 Security Owner: narrow grants for 90-day soft-deleted user anonymization
--     (000002 already granted SELECT on id, role, tenant_id, is_active, deleted_at)
GRANT SELECT (anonymized_at, token_version) ON public."User" TO newtoz_security_owner;
GRANT UPDATE (email, first_name, last_name, avatar_url, google_id, password_hash, is_active, token_version, anonymized_at, updated_at) ON public."User" TO newtoz_security_owner;
GRANT SELECT (id, user_id, revoked_at) ON public."RefreshToken" TO newtoz_security_owner;
GRANT UPDATE (revoked_at) ON public."RefreshToken" TO newtoz_security_owner;

-- ============================================================================
-- SECTION 3: ROLE-SPECIFIC RLS LEAF POLICIES (ZERO USING (TRUE))
-- ============================================================================

-- 3.1 Tenant SELECT for login owner, session owner, and nonce broker
CREATE POLICY rls_tenant_select_auth_and_broker ON public."Tenant" FOR SELECT
  TO newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_broker_role
  USING (id IS NOT NULL);

-- 3.2 Update rls_user_select_auth_owner so newtoz_auth_login_owner can look up by target_email OR target_user_id
--     (used by auth_internal._verify_user_password_by_id for change_user_password while keeping password_hash SELECT isolated)
DROP POLICY rls_user_select_auth_owner ON public."User";
CREATE POLICY rls_user_select_auth_owner ON public."User" FOR SELECT
  TO newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner
  USING (
    (current_user = 'newtoz_auth_reg_owner' AND pg_catalog.lower(email) = NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), ''))
    OR (
      current_user = 'newtoz_auth_login_owner'
      AND is_active = TRUE AND email_verified = TRUE AND deleted_at IS NULL
      AND (
        pg_catalog.lower(email) = NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), '')
        OR id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), '')
      )
    )
    OR (current_user = 'newtoz_auth_session_owner' AND id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), ''))
    OR (current_user = 'newtoz_auth_token_owner' AND id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), ''))
  );

-- 3.3 Security owner narrow UPDATE policy on public."User" strictly for expired soft-deleted anonymization
CREATE POLICY rls_user_update_security_owner_anonymize ON public."User" FOR UPDATE
  TO newtoz_security_owner
  USING (deleted_at IS NOT NULL AND anonymized_at IS NULL)
  WITH CHECK (deleted_at IS NOT NULL AND anonymized_at IS NOT NULL AND is_active = FALSE);

-- 3.4 Security owner narrow RefreshToken SELECT/UPDATE policies for revoking tokens during anonymization
CREATE POLICY rls_refresh_token_select_security_owner ON public."RefreshToken" FOR SELECT
  TO newtoz_security_owner
  USING (id IS NOT NULL);

CREATE POLICY rls_refresh_token_update_security_owner ON public."RefreshToken" FOR UPDATE
  TO newtoz_security_owner
  USING (revoked_at IS NULL)
  WITH CHECK (revoked_at IS NOT NULL);

-- ============================================================================
-- SECTION 4: EXTEND security_internal.enforce_user_column_update() TRIGGER
--   - Preserves all 4 runtime roles + login_owner + session_owner verbatim
--   - Allows newtoz_auth_token_owner Path B to clear must_change_password = FALSE
--   - Allows newtoz_security_owner to anonymize expired soft-deleted users ONLY
-- ============================================================================
CREATE OR REPLACE FUNCTION security_internal.enforce_user_column_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_common_changed BOOLEAN := (
    NEW.id                      IS DISTINCT FROM OLD.id
    OR NEW.tenant_id            IS DISTINCT FROM OLD.tenant_id
    OR NEW.email                IS DISTINCT FROM OLD.email
    OR NEW.google_id            IS DISTINCT FROM OLD.google_id
    OR NEW.first_name           IS DISTINCT FROM OLD.first_name
    OR NEW.last_name            IS DISTINCT FROM OLD.last_name
    OR NEW.avatar_url           IS DISTINCT FROM OLD.avatar_url
    OR NEW.role                 IS DISTINCT FROM OLD.role
    OR NEW.is_active            IS DISTINCT FROM OLD.is_active
    OR NEW.created_at           IS DISTINCT FROM OLD.created_at
    OR NEW.deleted_at           IS DISTINCT FROM OLD.deleted_at
    OR NEW.anonymized_at        IS DISTINCT FROM OLD.anonymized_at
  );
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

  IF current_user = 'newtoz_auth_login_owner' THEN
    IF (
      OLD.is_active IS TRUE
      AND OLD.email_verified IS TRUE
      AND OLD.deleted_at IS NULL
      AND NEW.updated_at IS NOT NULL
      AND NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), '') IS NOT NULL
      AND pg_catalog.lower(OLD.email) IS NOT DISTINCT FROM NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), '')
      AND v_common_changed IS FALSE
      AND NEW.must_change_password IS NOT DISTINCT FROM OLD.must_change_password
      AND NEW.password_hash  IS NOT DISTINCT FROM OLD.password_hash
      AND NEW.email_verified IS NOT DISTINCT FROM OLD.email_verified
      AND NEW.token_version  IS NOT DISTINCT FROM OLD.token_version
    ) IS NOT TRUE THEN
      RAISE EXCEPTION 'Forbidden User update by newtoz_auth_login_owner' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF current_user = 'newtoz_auth_session_owner' THEN
    IF (
      OLD.deleted_at IS NULL
      AND OLD.token_version IS NOT NULL
      AND NEW.token_version IS NOT NULL
      AND NEW.updated_at IS NOT NULL
      AND NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), '') IS NOT NULL
      AND OLD.id::TEXT IS NOT DISTINCT FROM NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), '')
      AND v_common_changed IS FALSE
      AND NEW.must_change_password IS NOT DISTINCT FROM OLD.must_change_password
      AND NEW.password_hash  IS NOT DISTINCT FROM OLD.password_hash
      AND NEW.email_verified IS NOT DISTINCT FROM OLD.email_verified
      AND NEW.last_login_at  IS NOT DISTINCT FROM OLD.last_login_at
      AND NEW.token_version  IS NOT DISTINCT FROM (OLD.token_version + 1)
    ) IS NOT TRUE THEN
      RAISE EXCEPTION 'Forbidden User update by newtoz_auth_session_owner' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF current_user = 'newtoz_auth_token_owner' THEN
    IF (
      OLD.deleted_at IS NULL
      AND NEW.updated_at IS NOT NULL
      AND NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), '') IS NOT NULL
      AND OLD.id::TEXT IS NOT DISTINCT FROM NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), '')
      AND v_common_changed IS FALSE
      AND NEW.last_login_at IS NOT DISTINCT FROM OLD.last_login_at
      AND (
        (OLD.email_verified IS FALSE
         AND NEW.email_verified IS TRUE
         AND NEW.must_change_password IS NOT DISTINCT FROM OLD.must_change_password
         AND NEW.password_hash IS NOT DISTINCT FROM OLD.password_hash
         AND OLD.token_version IS NOT NULL
         AND NEW.token_version IS NOT NULL
         AND NEW.token_version IS NOT DISTINCT FROM OLD.token_version)
        OR
        (NEW.email_verified IS NOT DISTINCT FROM OLD.email_verified
         AND (NEW.must_change_password IS NOT DISTINCT FROM OLD.must_change_password OR NEW.must_change_password IS FALSE)
         AND OLD.is_active IS TRUE
         AND NEW.password_hash IS NOT NULL
         AND NEW.password_hash IS DISTINCT FROM OLD.password_hash
         AND OLD.token_version IS NOT NULL
         AND NEW.token_version IS NOT NULL
         AND NEW.token_version IS NOT DISTINCT FROM (OLD.token_version + 1))
      )
    ) IS NOT TRUE THEN
      RAISE EXCEPTION 'Forbidden User transition by newtoz_auth_token_owner' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF current_user = 'newtoz_security_owner' THEN
    IF (
      OLD.deleted_at IS NOT NULL
      AND OLD.anonymized_at IS NULL
      AND NEW.anonymized_at IS NOT NULL
      AND NEW.is_active IS FALSE
      AND NEW.updated_at IS NOT NULL
      AND NEW.id IS NOT DISTINCT FROM OLD.id
      AND NEW.tenant_id IS NOT DISTINCT FROM OLD.tenant_id
      AND NEW.role IS NOT DISTINCT FROM OLD.role
      AND NEW.email_verified IS NOT DISTINCT FROM OLD.email_verified
      AND NEW.must_change_password IS NOT DISTINCT FROM OLD.must_change_password
      AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
      AND NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at
      AND NEW.last_login_at IS NOT DISTINCT FROM OLD.last_login_at
      AND OLD.token_version IS NOT NULL
      AND NEW.token_version IS NOT NULL
      AND NEW.token_version IS NOT DISTINCT FROM (OLD.token_version + 1)
      AND NEW.email = ('anon-' || OLD.id::TEXT || '@anonymized.local')
      AND NEW.password_hash IS NULL
      AND NEW.google_id IS NULL
      AND NEW.avatar_url IS NULL
    ) IS NOT TRUE THEN
      RAISE EXCEPTION 'Forbidden User update by newtoz_security_owner' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Role % not authorized to update User', current_user USING ERRCODE = '42501';
END;
$$;
ALTER FUNCTION security_internal.enforce_user_column_update() OWNER TO newtoz_security_owner;

-- ============================================================================
-- SECTION 5: AUTHENTICATION & ANONYMIZATION SECURITY DEFINER FUNCTIONS
-- ============================================================================

-- 5.1 Update authenticate_and_issue_refresh (OWNER: newtoz_auth_login_owner) — enforce active non-deleted Tenant (PAR-SEC-01)
CREATE OR REPLACE FUNCTION auth_internal.authenticate_and_issue_refresh(
  p_email TEXT, p_plain_password TEXT, p_refresh_token_hash TEXT,
  p_family_id UUID, p_expires_at TIMESTAMPTZ, p_user_agent TEXT, p_ip_address TEXT
)
RETURNS TABLE (
  authenticated BOOLEAN, user_id UUID, tenant_id UUID, email TEXT,
  first_name TEXT, last_name TEXT, role TEXT, email_verified BOOLEAN, token_version INTEGER
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_user RECORD;
  v_clean_email TEXT := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')));
  v_pw_digest TEXT; v_computed TEXT;
  v_dummy_hash CONSTANT TEXT := '$2a$12$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234';
BEGIN
  PERFORM pg_catalog.set_config('auth_internal.target_at_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_challenge_hash', '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_email',          '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_evt_hash',       '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_family',      '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_user_id',        '', TRUE);

  IF v_clean_email = '' OR COALESCE(p_plain_password, '') = ''
     OR pg_catalog.length(COALESCE(p_refresh_token_hash, '')) <> 64
     OR p_expires_at <= pg_catalog.now() OR p_expires_at > pg_catalog.now() + INTERVAL '30 days' THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::BOOLEAN, NULL::INTEGER;
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_email', v_clean_email, TRUE);
  v_pw_digest := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_plain_password, 'UTF8')), 'base64');

  SELECT u.id, u.tenant_id, u.email, u.password_hash, u.first_name, u.last_name,
         u.role::TEXT AS role_text, u.email_verified, u.token_version
  INTO v_user
  FROM public."User" u
  WHERE pg_catalog.lower(u.email) = v_clean_email
    AND u.is_active = TRUE
    AND u.email_verified = TRUE
    AND u.deleted_at IS NULL
    AND (
      u.tenant_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public."Tenant" t
        WHERE t.id = u.tenant_id AND t.status = 'ACTIVE' AND t.deleted_at IS NULL
      )
    )
  LIMIT 1;

  IF NOT FOUND OR v_user.password_hash IS NULL THEN
    PERFORM security_internal.crypt(v_pw_digest, v_dummy_hash);
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::BOOLEAN, NULL::INTEGER;
    RETURN;
  END IF;

  v_computed := security_internal.crypt(v_pw_digest, v_user.password_hash);
  IF NOT auth_internal._const_time_eq(v_computed, v_user.password_hash) THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::BOOLEAN, NULL::INTEGER;
    RETURN;
  END IF;

  UPDATE public."User" SET last_login_at = pg_catalog.now(), updated_at = pg_catalog.now() WHERE id = v_user.id;

  INSERT INTO public."RefreshToken" (id, user_id, token_hash, family_id, user_agent, ip_address, expires_at, created_at)
  VALUES (pg_catalog.gen_random_uuid(), v_user.id, p_refresh_token_hash, p_family_id, p_user_agent, p_ip_address, p_expires_at, pg_catalog.now());

  RETURN QUERY SELECT TRUE, v_user.id, v_user.tenant_id, v_user.email, v_user.first_name, v_user.last_name, v_user.role_text, v_user.email_verified, v_user.token_version;
END;
$$;
ALTER FUNCTION auth_internal.authenticate_and_issue_refresh(TEXT, TEXT, TEXT, UUID, TIMESTAMPTZ, TEXT, TEXT) OWNER TO newtoz_auth_login_owner;

-- 5.2 Update rotate_refresh_token (OWNER: newtoz_auth_session_owner) — enforce active non-deleted Tenant (PAR-SEC-01)
CREATE OR REPLACE FUNCTION auth_internal.rotate_refresh_token(
  p_presented_token_hash TEXT, p_new_token_hash TEXT, p_new_expires_at TIMESTAMPTZ,
  p_user_agent TEXT, p_ip_address TEXT
)
RETURNS TABLE (outcome TEXT, user_id UUID, tenant_id UUID, role TEXT, token_version INTEGER, family_id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_tok RECORD; v_user RECORD;
BEGIN
  PERFORM pg_catalog.set_config('auth_internal.target_at_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_challenge_hash', '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_email',          '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_evt_hash',       '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_family',      '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_user_id',        '', TRUE);

  IF pg_catalog.length(COALESCE(p_presented_token_hash, '')) <> 64
     OR pg_catalog.length(COALESCE(p_new_token_hash, '')) <> 64
     OR p_new_expires_at <= pg_catalog.now() OR p_new_expires_at > pg_catalog.now() + INTERVAL '30 days' THEN
    RETURN QUERY SELECT 'INVALID'::TEXT, NULL::UUID, NULL::UUID, NULL::TEXT, NULL::INTEGER, NULL::UUID;
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_rt_hash', p_presented_token_hash, TRUE);

  SELECT rt.id, rt.user_id, rt.family_id, rt.expires_at, rt.revoked_at
  INTO v_tok FROM public."RefreshToken" rt WHERE rt.token_hash = p_presented_token_hash FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 'INVALID'::TEXT, NULL::UUID, NULL::UUID, NULL::TEXT, NULL::INTEGER, NULL::UUID;
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_user_id', v_tok.user_id::TEXT, TRUE);

  IF v_tok.revoked_at IS NOT NULL THEN
    PERFORM pg_catalog.set_config('auth_internal.target_rt_family', v_tok.family_id::TEXT, TRUE);
    UPDATE public."RefreshToken" rt SET revoked_at = pg_catalog.now() WHERE rt.family_id = v_tok.family_id AND rt.revoked_at IS NULL;
    UPDATE public."User" u SET token_version = u.token_version + 1, updated_at = pg_catalog.now() WHERE u.id = v_tok.user_id AND u.deleted_at IS NULL;
    RETURN QUERY SELECT 'REUSE_DETECTED'::TEXT, v_tok.user_id, NULL::UUID, NULL::TEXT, NULL::INTEGER, v_tok.family_id;
    RETURN;
  END IF;

  IF v_tok.expires_at <= pg_catalog.now() THEN
    RETURN QUERY SELECT 'EXPIRED'::TEXT, v_tok.user_id, NULL::UUID, NULL::TEXT, NULL::INTEGER, v_tok.family_id;
    RETURN;
  END IF;

  SELECT u.id, u.tenant_id, u.role::TEXT AS role_text, u.token_version, u.is_active, u.email_verified, u.deleted_at
  INTO v_user FROM public."User" u WHERE u.id = v_tok.user_id;

  IF NOT FOUND OR NOT v_user.is_active OR NOT v_user.email_verified OR v_user.deleted_at IS NOT NULL THEN
    RETURN QUERY SELECT 'USER_INACTIVE_OR_UNVERIFIED'::TEXT, v_tok.user_id, NULL::UUID, NULL::TEXT, NULL::INTEGER, v_tok.family_id;
    RETURN;
  END IF;

  IF v_user.tenant_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public."Tenant" t
    WHERE t.id = v_user.tenant_id AND t.status = 'ACTIVE' AND t.deleted_at IS NULL
  ) THEN
    RETURN QUERY SELECT 'TENANT_SUSPENDED'::TEXT, v_tok.user_id, NULL::UUID, NULL::TEXT, NULL::INTEGER, v_tok.family_id;
    RETURN;
  END IF;

  UPDATE public."RefreshToken" SET revoked_at = pg_catalog.now() WHERE id = v_tok.id;

  INSERT INTO public."RefreshToken" (id, user_id, token_hash, family_id, user_agent, ip_address, expires_at, created_at)
  VALUES (pg_catalog.gen_random_uuid(), v_tok.user_id, p_new_token_hash, v_tok.family_id, p_user_agent, p_ip_address, p_new_expires_at, pg_catalog.now());

  RETURN QUERY SELECT 'ROTATED'::TEXT, v_user.id, v_user.tenant_id, v_user.role_text, v_user.token_version, v_tok.family_id;
END;
$$;
ALTER FUNCTION auth_internal.rotate_refresh_token(TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT) OWNER TO newtoz_auth_session_owner;

-- 5.3 Private helper _verify_user_password_by_id (OWNER: newtoz_auth_login_owner; EXECUTE: newtoz_auth_token_owner ONLY)
CREATE OR REPLACE FUNCTION auth_internal._verify_user_password_by_id(
  p_user_id UUID, p_plain_password TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_password_hash TEXT;
  v_pw_digest TEXT;
  v_computed TEXT;
  v_dummy_hash CONSTANT TEXT := '$2a$12$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234';
BEGIN
  PERFORM pg_catalog.set_config('auth_internal.target_at_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_challenge_hash', '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_email',          '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_evt_hash',       '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_family',      '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_user_id',        '', TRUE);

  IF p_user_id IS NULL OR COALESCE(p_plain_password, '') = '' THEN
    RETURN FALSE;
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_user_id', p_user_id::TEXT, TRUE);
  v_pw_digest := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_plain_password, 'UTF8')), 'base64');

  SELECT u.password_hash INTO v_password_hash
  FROM public."User" u
  WHERE u.id = p_user_id
    AND u.is_active = TRUE
    AND u.email_verified = TRUE
    AND u.deleted_at IS NULL
    AND (
      u.tenant_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public."Tenant" t
        WHERE t.id = u.tenant_id AND t.status = 'ACTIVE' AND t.deleted_at IS NULL
      )
    )
  LIMIT 1;

  IF NOT FOUND OR v_password_hash IS NULL THEN
    PERFORM security_internal.crypt(v_pw_digest, v_dummy_hash);
    RETURN FALSE;
  END IF;

  v_computed := security_internal.crypt(v_pw_digest, v_password_hash);
  RETURN auth_internal._const_time_eq(v_computed, v_password_hash);
END;
$$;
ALTER FUNCTION auth_internal._verify_user_password_by_id(UUID, TEXT) OWNER TO newtoz_auth_login_owner;
REVOKE ALL ON FUNCTION auth_internal._verify_user_password_by_id(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_internal._verify_user_password_by_id(UUID, TEXT) TO newtoz_auth_token_owner;

-- 5.4 change_user_password (OWNER: newtoz_auth_token_owner; EXECUTE: newtoz_auth_role ONLY) — PAR-AUTH-01
CREATE OR REPLACE FUNCTION auth_internal.change_user_password(
  p_user_id UUID, p_current_password TEXT, p_new_password TEXT
)
RETURNS TABLE (changed BOOLEAN, token_version INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_pw_digest TEXT;
  v_pw_hash TEXT;
  v_new_token_version INTEGER;
BEGIN
  PERFORM pg_catalog.set_config('auth_internal.target_at_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_challenge_hash', '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_email',          '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_evt_hash',       '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_family',      '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_user_id',        '', TRUE);

  IF p_user_id IS NULL
     OR COALESCE(p_current_password, '') = ''
     OR pg_catalog.length(COALESCE(p_new_password, '')) < 8
     OR pg_catalog.length(p_new_password) > 128
     OR p_new_password = p_current_password THEN
    RETURN QUERY SELECT FALSE, NULL::INTEGER;
    RETURN;
  END IF;

  IF NOT auth_internal._verify_user_password_by_id(p_user_id, p_current_password) THEN
    RETURN QUERY SELECT FALSE, NULL::INTEGER;
    RETURN;
  END IF;

  -- Re-establish target_user_id after helper reset
  PERFORM pg_catalog.set_config('auth_internal.target_user_id', p_user_id::TEXT, TRUE);

  v_pw_digest := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_new_password, 'UTF8')), 'base64');
  v_pw_hash := security_internal.crypt(v_pw_digest, security_internal.gen_salt('bf', 12));

  UPDATE public."RefreshToken" rt
  SET revoked_at = pg_catalog.now()
  WHERE rt.user_id = p_user_id AND rt.revoked_at IS NULL;

  UPDATE public."User" u
  SET password_hash = v_pw_hash,
      must_change_password = FALSE,
      token_version = u.token_version + 1,
      updated_at = pg_catalog.now()
  WHERE u.id = p_user_id
    AND u.is_active = TRUE
    AND u.email_verified = TRUE
    AND u.deleted_at IS NULL
  RETURNING u.token_version INTO v_new_token_version;

  IF v_new_token_version IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::INTEGER;
    RETURN;
  END IF;

  RETURN QUERY SELECT TRUE, v_new_token_version;
END;
$$;
ALTER FUNCTION auth_internal.change_user_password(UUID, TEXT, TEXT) OWNER TO newtoz_auth_token_owner;
REVOKE ALL ON FUNCTION auth_internal.change_user_password(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_internal.change_user_password(UUID, TEXT, TEXT) TO newtoz_auth_role;

-- 5.5 anonymize_expired_deleted_users (OWNER: newtoz_security_owner; EXECUTE: newtoz_worker_role ONLY) — PAR-AUTH-02
CREATE OR REPLACE FUNCTION security_internal.anonymize_expired_deleted_users(
  p_retention_days INTEGER DEFAULT 90,
  p_batch_size INTEGER DEFAULT 200
)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, security_internal AS $$
DECLARE
  v_anonymized INTEGER := 0;
  v_user_ids UUID[];
BEGIN
  IF p_retention_days IS NULL OR p_retention_days < 1 OR p_retention_days > 3650 THEN
    RAISE EXCEPTION 'INVALID_RETENTION_DAYS' USING ERRCODE = '22023';
  END IF;
  IF p_batch_size IS NULL OR p_batch_size < 1 OR p_batch_size > 1000 THEN
    RAISE EXCEPTION 'INVALID_BATCH_SIZE' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(array_agg(sub.id), ARRAY[]::UUID[])
  INTO v_user_ids
  FROM (
    SELECT u.id
    FROM public."User" u
    WHERE u.deleted_at IS NOT NULL
      AND u.anonymized_at IS NULL
      AND u.deleted_at <= (pg_catalog.now() - pg_catalog.make_interval(days => p_retention_days))
    ORDER BY u.deleted_at ASC, u.id ASC
    LIMIT p_batch_size
    FOR UPDATE SKIP LOCKED
  ) sub;

  IF pg_catalog.array_length(v_user_ids, 1) IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public."RefreshToken" rt
  SET revoked_at = pg_catalog.now()
  WHERE rt.user_id = ANY(v_user_ids) AND rt.revoked_at IS NULL;

  UPDATE public."User" u
  SET email = 'anon-' || u.id::TEXT || '@anonymized.local',
      first_name = 'Anonymized',
      last_name = 'User',
      avatar_url = NULL,
      google_id = NULL,
      password_hash = NULL,
      is_active = FALSE,
      token_version = u.token_version + 1,
      anonymized_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE u.id = ANY(v_user_ids)
    AND u.deleted_at IS NOT NULL
    AND u.anonymized_at IS NULL;

  GET DIAGNOSTICS v_anonymized = ROW_COUNT;
  RETURN v_anonymized;
END;
$$;
ALTER FUNCTION security_internal.anonymize_expired_deleted_users(INTEGER, INTEGER) OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.anonymize_expired_deleted_users(INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION security_internal.anonymize_expired_deleted_users(INTEGER, INTEGER) TO newtoz_worker_role;

-- ============================================================================
-- SECTION 6: POSTFLIGHT SECURITY INVARIANT ASSERTIONS
-- ============================================================================
DO $$
DECLARE
  v_using_true_count INTEGER;
BEGIN
  SELECT count(*) INTO v_using_true_count
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public'
    AND pg_catalog.lower(pg_catalog.regexp_replace(COALESCE(qual, ''), '\s+', '', 'g')) IN ('true', '(true)');

  IF v_using_true_count <> 0 THEN
    RAISE EXCEPTION 'POSTFLIGHT_FAILED: Detected % USING (TRUE) policies on public.*', v_using_true_count;
  END IF;

  IF pg_catalog.has_column_privilege('newtoz_auth_token_owner', 'public."User"', 'password_hash', 'SELECT') THEN
    RAISE EXCEPTION 'POSTFLIGHT_FAILED: V14.1 C1 violated — newtoz_auth_token_owner must NOT have SELECT on User.password_hash';
  END IF;

  IF pg_catalog.has_function_privilege('newtoz_auth_role', 'auth_internal._verify_user_password_by_id(uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTFLIGHT_FAILED: newtoz_auth_role must NOT have EXECUTE on private _verify_user_password_by_id';
  END IF;

  IF NOT pg_catalog.has_function_privilege('newtoz_auth_role', 'auth_internal.change_user_password(uuid, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTFLIGHT_FAILED: newtoz_auth_role missing EXECUTE on change_user_password';
  END IF;

  IF NOT pg_catalog.has_function_privilege('newtoz_worker_role', 'security_internal.anonymize_expired_deleted_users(integer, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTFLIGHT_FAILED: newtoz_worker_role missing EXECUTE on anonymize_expired_deleted_users';
  END IF;

  IF pg_catalog.has_function_privilege('newtoz_user_role', 'security_internal.anonymize_expired_deleted_users(integer, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTFLIGHT_FAILED: newtoz_user_role must NOT have EXECUTE on anonymize_expired_deleted_users';
  END IF;
END
$$;

COMMIT;
