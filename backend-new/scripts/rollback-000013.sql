-- ============================================================================
-- Strict LIFO Rollback for Migration 000013
-- Restores exact 000004/000012 baseline functions, trigger, RLS policies, and grants
-- Zero CASCADE; zero DROP OWNED.
-- ============================================================================

BEGIN;

-- 1. Drop functions newly introduced in 000013 (reverse dependency order)
DROP FUNCTION IF EXISTS security_internal.anonymize_expired_deleted_users(INTEGER, INTEGER);
DROP FUNCTION IF EXISTS auth_internal.change_user_password(UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS auth_internal._verify_user_password_by_id(UUID, TEXT);

-- 2. Restore exact 000004 authenticate_and_issue_refresh (OWNER: newtoz_auth_login_owner)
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
  WHERE pg_catalog.lower(u.email) = v_clean_email AND u.is_active = TRUE AND u.email_verified = TRUE AND u.deleted_at IS NULL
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

-- 3. Restore exact 000004 rotate_refresh_token (OWNER: newtoz_auth_session_owner)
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

  UPDATE public."RefreshToken" SET revoked_at = pg_catalog.now() WHERE id = v_tok.id;

  INSERT INTO public."RefreshToken" (id, user_id, token_hash, family_id, user_agent, ip_address, expires_at, created_at)
  VALUES (pg_catalog.gen_random_uuid(), v_tok.user_id, p_new_token_hash, v_tok.family_id, p_user_agent, p_ip_address, p_new_expires_at, pg_catalog.now());

  RETURN QUERY SELECT 'ROTATED'::TEXT, v_user.id, v_user.tenant_id, v_user.role_text, v_user.token_version, v_tok.family_id;
END;
$$;
ALTER FUNCTION auth_internal.rotate_refresh_token(TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT) OWNER TO newtoz_auth_session_owner;

-- 4. Restore exact 000004 security_internal.enforce_user_column_update()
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
    OR NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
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
         AND NEW.password_hash IS NOT DISTINCT FROM OLD.password_hash
         AND OLD.token_version IS NOT NULL
         AND NEW.token_version IS NOT NULL
         AND NEW.token_version IS NOT DISTINCT FROM OLD.token_version)
        OR
        (NEW.email_verified IS NOT DISTINCT FROM OLD.email_verified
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

  RAISE EXCEPTION 'Role % not authorized to update User', current_user USING ERRCODE = '42501';
END;
$$;
ALTER FUNCTION security_internal.enforce_user_column_update() OWNER TO newtoz_security_owner;

-- 5. Drop policies added in 000013 and restore exact 000004 rls_user_select_auth_owner
DROP POLICY IF EXISTS rls_refresh_token_update_security_owner ON public."RefreshToken";
DROP POLICY IF EXISTS rls_refresh_token_select_security_owner ON public."RefreshToken";
DROP POLICY IF EXISTS rls_user_update_security_owner_anonymize ON public."User";
DROP POLICY IF EXISTS rls_tenant_select_auth_and_broker ON public."Tenant";

DROP POLICY IF EXISTS rls_user_select_auth_owner ON public."User";
CREATE POLICY rls_user_select_auth_owner ON public."User" FOR SELECT
  TO newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner
  USING (
    (current_user = 'newtoz_auth_reg_owner' AND pg_catalog.lower(email) = NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), ''))
    OR (current_user = 'newtoz_auth_login_owner' AND is_active = TRUE AND email_verified = TRUE AND deleted_at IS NULL AND pg_catalog.lower(email) = NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), ''))
    OR (current_user = 'newtoz_auth_session_owner' AND id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), ''))
    OR (current_user = 'newtoz_auth_token_owner' AND id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), ''))
  );

-- 6. Revoke only the exact column grants added in 000013
REVOKE UPDATE (revoked_at) ON public."RefreshToken" FROM newtoz_security_owner;
REVOKE SELECT (id, user_id, revoked_at) ON public."RefreshToken" FROM newtoz_security_owner;
REVOKE UPDATE (email, first_name, last_name, avatar_url, google_id, password_hash, is_active, token_version, anonymized_at, updated_at) ON public."User" FROM newtoz_security_owner;
REVOKE SELECT (anonymized_at, token_version) ON public."User" FROM newtoz_security_owner;
REVOKE UPDATE (must_change_password) ON public."User" FROM newtoz_auth_token_owner;
REVOKE SELECT (email_verified, must_change_password) ON public."User" FROM newtoz_auth_token_owner;
REVOKE SELECT (id, status, deleted_at) ON public."Tenant" FROM newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_broker_role;
REVOKE SELECT (email_verified, must_change_password, tenant_id) ON public."User" FROM newtoz_broker_role;

COMMIT;
