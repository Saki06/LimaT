-- ============================================================================
-- Newtoz LMS — Phase 3.1: SYSTEM_AUTH Isolation Migration (000004)
-- Approved Baseline: V14.1 + Stage B Final Planning Baseline (V28 + Review)
-- Locked Decisions:
--   C3: APPROVED  (7-GUC auth_internal.target_* entry reset in all 7 auth fns)
--   C4: OPTION A  (pg_catalog.now() for auth fns; clock_timestamp() for outbox)
--   C5: OPTION A  (Global ALTER DEFAULT PRIVILEGES REVOKE + explicit REVOKE)
--   C6: OPTION B  (Stage-1 security_internal grants; 000002 L200 untouched)
-- ============================================================================

BEGIN;

-- ============================================================================
-- SECTION 0: PREFLIGHT, IMMUTABLE ALLOWLIST PIN & BASELINE SNAPSHOTS
-- ============================================================================

SELECT pg_catalog.set_config('migration._pin_sha256', :'allowlist_sha256', TRUE);
SELECT pg_catalog.set_config('migration._pin_json',   :'allowlist_json',   TRUE);

CREATE TEMP TABLE pg_temp._allowlist_pin (
  id             SMALLINT PRIMARY KEY CHECK (id = 1),
  sha256         TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  allowlist_json TEXT NOT NULL CHECK (pg_catalog.length(allowlist_json) > 2),
  pinned_at      TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp()
) ON COMMIT DROP;

CREATE FUNCTION pg_temp._allowlist_pin_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'ALLOWLIST_PIN_IMMUTABLE: % is forbidden on pg_temp._allowlist_pin', TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER trg_allowlist_pin_no_ud
  BEFORE UPDATE OR DELETE ON pg_temp._allowlist_pin
  FOR EACH ROW
  EXECUTE FUNCTION pg_temp._allowlist_pin_immutable();

CREATE TRIGGER trg_allowlist_pin_no_trunc
  BEFORE TRUNCATE ON pg_temp._allowlist_pin
  FOR EACH STATEMENT
  EXECUTE FUNCTION pg_temp._allowlist_pin_immutable();

-- Pin allowlist digest + verify public schema authority & pre-migration baseline
DO $$
DECLARE
  v_sha256        TEXT := pg_catalog.current_setting('migration._pin_sha256', TRUE);
  v_json          TEXT := pg_catalog.current_setting('migration._pin_json',   TRUE);
  v_calc          TEXT;
  v_rc            INTEGER;
  v_nspowner_oid  OID;
  v_nspowner_name TEXT;
  v_datdba_oid    OID;
  v_eff_owner_oid OID;
  v_is_super      BOOLEAN;
  v_pub_pol_cnt   INTEGER;
  v_pub_fn_cnt    INTEGER;
  v_force_cnt     INTEGER;
  v_model_cnt     INTEGER;
BEGIN
  IF v_sha256 IS NULL OR v_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'PREFLIGHT_INVALID_ALLOWLIST_SHA256' USING ERRCODE = '22023';
  END IF;
  v_calc := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_json, 'UTF8')), 'hex');
  IF v_calc <> v_sha256 THEN
    RAISE EXCEPTION 'PREFLIGHT_ALLOWLIST_HASH_MISMATCH: expected=%, actual=%', v_sha256, v_calc USING ERRCODE = '22023';
  END IF;

  INSERT INTO pg_temp._allowlist_pin (id, sha256, allowlist_json) VALUES (1, v_sha256, v_json);
  GET DIAGNOSTICS v_rc = ROW_COUNT;
  IF v_rc <> 1 THEN
    RAISE EXCEPTION 'PREFLIGHT_PIN_ROW_COUNT_FAIL: got %', v_rc USING ERRCODE = 'P0001';
  END IF;

  -- Dynamic public schema authority check (never assume postgres owns public)
  SELECT n.nspowner, pg_catalog.pg_get_userbyid(n.nspowner), d.datdba
    INTO v_nspowner_oid, v_nspowner_name, v_datdba_oid
  FROM pg_catalog.pg_namespace n
  JOIN pg_catalog.pg_database d ON d.datname = current_database()
  WHERE n.nspname = 'public';

  v_eff_owner_oid := CASE WHEN v_nspowner_name = 'pg_database_owner' THEN v_datdba_oid ELSE v_nspowner_oid END;
  SELECT r.rolsuper INTO v_is_super FROM pg_catalog.pg_roles r WHERE r.rolname = current_user;
  IF NOT (v_is_super OR pg_catalog.pg_has_role(current_user, v_eff_owner_oid, 'USAGE') OR pg_catalog.pg_has_role(current_user, v_eff_owner_oid, 'SET')) THEN
    RAISE EXCEPTION 'PREFLIGHT_PUBLIC_SCHEMA_AUTHORITY_FAIL: current_user=% lacks authority over public', current_user;
  END IF;

  SELECT COUNT(*) INTO v_model_cnt
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relispartition;
  SELECT COUNT(*) INTO v_force_cnt
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relispartition AND c.relrowsecurity AND c.relforcerowsecurity;
  IF v_model_cnt <> 60 OR v_force_cnt <> 60 THEN
    RAISE EXCEPTION 'PREFLIGHT_FORCE_RLS_FAIL: models=%, force=%', v_model_cnt, v_force_cnt;
  END IF;

  SELECT COUNT(*) INTO v_pub_pol_cnt FROM pg_catalog.pg_policies WHERE schemaname = 'public';
  IF v_pub_pol_cnt <> 245 THEN
    RAISE EXCEPTION 'PREFLIGHT_RLS_COUNT_FAIL: expected 245 public RLS policies (post-000003), got %', v_pub_pol_cnt;
  END IF;

  SELECT COUNT(*) INTO v_pub_fn_cnt
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';
  IF v_pub_fn_cnt <> 0 THEN
    RAISE EXCEPTION 'PREFLIGHT_UNEXPECTED_PUBLIC_FUNCTIONS: found % functions in public', v_pub_fn_cnt;
  END IF;
END
$$;

-- Capture pre-migration digests for untouched 225 policies, 10 security_internal fns, and newtoz_security_owner
CREATE TEMP TABLE pg_temp._pre_digests (
  key    TEXT PRIMARY KEY,
  digest TEXT NOT NULL
) ON COMMIT DROP;

INSERT INTO pg_temp._pre_digests (key, digest)
SELECT 'untouched_225_policies',
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    COALESCE((SELECT pg_catalog.string_agg(
      tablename||'|'||policyname||'|'||permissive||'|'||cmd||'|'||roles::TEXT||'|'||COALESCE(qual,'')||'|'||COALESCE(with_check,''),
      E'\n' ORDER BY tablename, policyname)
      FROM pg_catalog.pg_policies
      WHERE schemaname = 'public'
        AND (tablename, policyname) NOT IN (
          ('Tenant','rls_tenant_select'),('Tenant','rls_tenant_insert'),
          ('TenantFeatureConfig','rls_tenant_feature_cfg_select'),('TenantFeatureConfig','rls_tenant_feature_cfg_insert'),
          ('User','rls_user_select'),('User','rls_user_insert'),('User','rls_user_update'),
          ('StudentProfile','rls_student_profile_select'),('StudentProfile','rls_student_profile_insert'),
          ('ParentProfile','rls_parent_profile_select'),('ParentProfile','rls_parent_profile_insert'),
          ('TeacherProfile','rls_teacher_profile_select'),('TeacherProfile','rls_teacher_profile_insert'),
          ('RefreshToken','rls_refresh_token_select'),('RefreshToken','rls_refresh_token_insert'),('RefreshToken','rls_refresh_token_update'),
          ('RevokedToken','rls_revoked_token_select'),('RevokedToken','rls_revoked_token_insert'),
          ('EmailVerificationToken','rls_email_verif_select'),('EmailVerificationToken','rls_email_verif_update')
        )), ''), 'UTF8')), 'hex');

INSERT INTO pg_temp._pre_digests (key, digest)
SELECT 'security_internal_10_fns',
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    COALESCE((SELECT pg_catalog.string_agg(
      p.oid::regprocedure::TEXT||'|'||pg_catalog.pg_get_userbyid(p.proowner)||'|'||p.prosecdef||'|'||COALESCE(p.proconfig::TEXT,'')||'|'||COALESCE(p.proacl::TEXT,'NULL')||'|'||pg_catalog.pg_get_functiondef(p.oid),
      E'\n' ORDER BY p.oid::regprocedure::TEXT)
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'security_internal'
        AND p.proname IN (
          'bind_nonce_to_tx','app_set_verified_actor','app_context_is_valid','app_target_student_ids',
          'app_has_course_entitlement','app_has_package_entitlement','purge_expired_context_nonces',
          'upsert_context_signing_key','deactivate_context_signing_key','app_module_has_public_free_preview'
        )), ''), 'UTF8')), 'hex');

INSERT INTO pg_temp._pre_digests (key, digest)
SELECT 'sec_owner_baseline',
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    (SELECT rolname||'|'||rolsuper||'|'||rolinherit||'|'||rolcreaterole||'|'||rolcreatedb||'|'||rolcanlogin||'|'||rolreplication||'|'||rolbypassrls
     FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_security_owner')
    || E'\n--MEM--\n' ||
    COALESCE((SELECT pg_catalog.string_agg(pg_catalog.pg_get_userbyid(m.roleid)||'|'||pg_catalog.pg_get_userbyid(m.member)||'|'||m.admin_option||'|'||m.inherit_option||'|'||m.set_option, E'\n' ORDER BY 1)
      FROM pg_catalog.pg_auth_members m
      WHERE m.roleid = 'newtoz_security_owner'::regrole OR m.member = 'newtoz_security_owner'::regrole), '')
    || E'\n--DEFACL--\n' ||
    COALESCE((SELECT pg_catalog.string_agg(COALESCE(n.nspname,'<GLOBAL>')||'|'||d.defaclobjtype::TEXT||'|'||d.defaclacl::TEXT, E'\n' ORDER BY 1)
      FROM pg_catalog.pg_default_acl d LEFT JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace
      WHERE d.defaclrole = 'newtoz_security_owner'::regrole), '')
    || E'\n--NS--\n' ||
    COALESCE((SELECT pg_catalog.string_agg(n.nspname, E'\n' ORDER BY n.nspname)
      FROM pg_catalog.pg_namespace n WHERE n.nspowner = 'newtoz_security_owner'::regrole), ''),
    'UTF8')), 'hex');

GRANT SELECT ON pg_temp._allowlist_pin, pg_temp._pre_digests TO newtoz_migrator;

-- ============================================================================
-- SECTION 1: STAGE 1 PRIVILEGED BOOTSTRAP (5 ROLES, PUBLIC ISOLATION & C6-B)
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_auth_role') THEN
    CREATE ROLE newtoz_auth_role LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_auth_reg_owner') THEN
    CREATE ROLE newtoz_auth_reg_owner NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_auth_login_owner') THEN
    CREATE ROLE newtoz_auth_login_owner NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_auth_session_owner') THEN
    CREATE ROLE newtoz_auth_session_owner NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_auth_token_owner') THEN
    CREATE ROLE newtoz_auth_token_owner NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
END
$$;

GRANT newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner
  TO newtoz_migrator WITH INHERIT FALSE, SET TRUE, ADMIN FALSE;

-- AWS RDS PG 17 compatibility: SET LOCAL ROLE checks session_user (not current_user).
-- If session_user is a non-superuser CREATEROLE role (e.g. rds_superuser, rolsuper = FALSE),
-- grant temporary SET TRUE for Stage-2 owner transitions and revoke before Sec 7 Postflight.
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

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO newtoz_auth_role', current_database());
  EXECUTE format('REVOKE TEMP ON DATABASE %I FROM newtoz_auth_role', current_database());
END
$$;

-- Isolate schema public from PUBLIC and newtoz_auth_role (all 8 existing roles already hold explicit USAGE in 000002 L204-212)
REVOKE USAGE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM newtoz_auth_role;
GRANT USAGE ON SCHEMA public TO newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;

-- C6-B + Option Fix-B: Zero proacl changes on ANY security_internal function!
-- Only the 3 password-hashing auth owners receive USAGE on security_internal strictly to invoke
-- pgcrypto's crypt()/gen_salt() (which already have default PUBLIC EXECUTE; all 19 LMS functions
-- in security_internal already revoked PUBLIC in 000002). newtoz_auth_role & newtoz_auth_session_owner
-- receive ZERO USAGE on security_internal.
REVOKE ALL ON SCHEMA security_internal FROM newtoz_auth_role, newtoz_auth_session_owner;
GRANT USAGE ON SCHEMA security_internal TO newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_token_owner;
REVOKE ALL ON ALL TABLES IN SCHEMA security_internal FROM newtoz_auth_role, newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;

-- Owner-matched direct type ACL revocation from newtoz_auth_role across public & security_internal (all 6 typtype + generated arrays)
DO $$
DECLARE v_t RECORD;
BEGIN
  FOR v_t IN
    SELECT DISTINCT n.nspname, t.typname
    FROM pg_catalog.pg_type t
    JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(t.typacl) a
    WHERE n.nspname IN ('public', 'security_internal')
      AND t.typtype IN ('b', 'c', 'd', 'e', 'm', 'r')
      AND a.grantee = 'newtoz_auth_role'::regrole
    ORDER BY 1, 2
  LOOP
    EXECUTE format('REVOKE ALL ON TYPE %I.%I FROM newtoz_auth_role', v_t.nspname, v_t.typname);
  END LOOP;
END
$$;

-- Create auth_internal schema authorized to newtoz_auth_reg_owner
CREATE SCHEMA IF NOT EXISTS auth_internal AUTHORIZATION newtoz_auth_reg_owner;

-- Stage 1: NULL-safe BEFORE UPDATE trigger extension on public."User" for the 3 User-updating auth owners
-- (Preserves 000002 verbatim for all 4 existing runtime roles; preserves all 10 security_internal SECURITY DEFINER fns untouched)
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

-- ============================================================================
-- SECTION 2: STAGE 2 — auth_internal SCHEMA, C5-A GLOBAL DEFAULT ACLS & TABLES
-- ============================================================================

SET LOCAL ROLE newtoz_auth_reg_owner;
REVOKE ALL ON SCHEMA auth_internal FROM PUBLIC;
GRANT USAGE ON SCHEMA auth_internal TO newtoz_auth_role, newtoz_worker_role,
  newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;

-- C5-A: Global ALTER DEFAULT PRIVILEGES FOR ROLE (defaclnamespace = 0) — verified on PG 17.6 in Stage B.1
ALTER DEFAULT PRIVILEGES FOR ROLE newtoz_auth_reg_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
SET LOCAL ROLE newtoz_auth_login_owner;
ALTER DEFAULT PRIVILEGES FOR ROLE newtoz_auth_login_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
SET LOCAL ROLE newtoz_auth_session_owner;
ALTER DEFAULT PRIVILEGES FOR ROLE newtoz_auth_session_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
SET LOCAL ROLE newtoz_auth_token_owner;
ALTER DEFAULT PRIVILEGES FOR ROLE newtoz_auth_token_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Tables owned by newtoz_auth_reg_owner
SET LOCAL ROLE newtoz_auth_reg_owner;

CREATE TABLE auth_internal.pending_registration_challenges (
  id            UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  email_lower   TEXT NOT NULL,
  intent        TEXT NOT NULL CHECK (intent IN ('STUDENT', 'PARENT', 'SOLO_TUTOR')),
  token_hash    TEXT NOT NULL UNIQUE CHECK (pg_catalog.length(token_hash) = 64),
  expires_at    TIMESTAMPTZ(6) NOT NULL,
  consumed_at   TIMESTAMPTZ(6),
  consumed_txid BIGINT,
  created_at    TIMESTAMPTZ(6) NOT NULL DEFAULT pg_catalog.now()
);

CREATE UNIQUE INDEX uq_pending_reg_one_active_per_email
  ON auth_internal.pending_registration_challenges (email_lower)
  WHERE consumed_at IS NULL;

ALTER TABLE auth_internal.pending_registration_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_internal.pending_registration_challenges FORCE ROW LEVEL SECURITY;

REVOKE ALL ON auth_internal.pending_registration_challenges FROM PUBLIC, newtoz_auth_role,
  newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;

GRANT SELECT (id, email_lower, intent, token_hash, expires_at, consumed_at, consumed_txid)
  ON auth_internal.pending_registration_challenges TO newtoz_auth_reg_owner;
GRANT UPDATE (consumed_at, consumed_txid)
  ON auth_internal.pending_registration_challenges TO newtoz_auth_reg_owner;

GRANT SELECT (id, email_lower, intent, expires_at, consumed_at)
  ON auth_internal.pending_registration_challenges TO newtoz_worker_role;
GRANT INSERT (id, email_lower, intent, token_hash, expires_at, created_at)
  ON auth_internal.pending_registration_challenges TO newtoz_worker_role;
GRANT UPDATE (consumed_at)
  ON auth_internal.pending_registration_challenges TO newtoz_worker_role;
GRANT DELETE
  ON auth_internal.pending_registration_challenges TO newtoz_worker_role;

CREATE POLICY rls_pending_reg_select ON auth_internal.pending_registration_challenges FOR SELECT
  TO newtoz_auth_reg_owner, newtoz_worker_role
  USING (
    current_user = 'newtoz_worker_role'
    OR (
      current_user = 'newtoz_auth_reg_owner'
      AND (
        token_hash = NULLIF(pg_catalog.current_setting('auth_internal.target_challenge_hash', TRUE), '')
        OR (consumed_txid = pg_catalog.txid_current() AND consumed_at IS NOT NULL)
      )
    )
  );

CREATE POLICY rls_pending_reg_insert ON auth_internal.pending_registration_challenges FOR INSERT
  TO newtoz_worker_role
  WITH CHECK (
    current_user = 'newtoz_worker_role'
    AND consumed_at IS NULL
    AND consumed_txid IS NULL
    AND expires_at > pg_catalog.now()
    AND expires_at <= pg_catalog.now() + INTERVAL '1 hour'
  );

CREATE POLICY rls_pending_reg_update ON auth_internal.pending_registration_challenges FOR UPDATE
  TO newtoz_auth_reg_owner, newtoz_worker_role
  USING (
    (current_user = 'newtoz_worker_role' AND consumed_at IS NULL)
    OR (
      current_user = 'newtoz_auth_reg_owner'
      AND consumed_at IS NULL
      AND token_hash = NULLIF(pg_catalog.current_setting('auth_internal.target_challenge_hash', TRUE), '')
    )
  )
  WITH CHECK (current_user IN ('newtoz_auth_reg_owner', 'newtoz_worker_role') AND consumed_at IS NOT NULL);

CREATE POLICY rls_pending_reg_delete ON auth_internal.pending_registration_challenges FOR DELETE
  TO newtoz_worker_role
  USING (current_user = 'newtoz_worker_role' AND (expires_at < pg_catalog.now() OR consumed_at < pg_catalog.now() - INTERVAL '1 day'));

-- Durable encrypted challenge delivery outbox (C4-A: clock_timestamp() for outbox leases/cleanup)
CREATE TABLE auth_internal.challenge_delivery_outbox (
  id                         UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  delivery_job_id            TEXT NOT NULL UNIQUE,
  challenge_id               UUID NOT NULL REFERENCES auth_internal.pending_registration_challenges(id) ON DELETE CASCADE,
  email_lower                TEXT NOT NULL,
  intent                     TEXT NOT NULL CHECK (intent IN ('STUDENT', 'PARENT', 'SOLO_TUTOR')),
  encrypted_token_ciphertext BYTEA,
  key_version                TEXT NOT NULL,
  state                      TEXT NOT NULL CHECK (state IN ('PENDING', 'SENDING', 'SENT', 'FAILED', 'EXPIRED')),
  attempt_count              INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  lease_owner                TEXT,
  lease_token                UUID,
  lease_generation           BIGINT NOT NULL DEFAULT 0 CHECK (lease_generation >= 0),
  lease_expires_at           TIMESTAMPTZ(6),
  smtp_message_id            TEXT,
  last_error                 TEXT,
  expires_at                 TIMESTAMPTZ(6) NOT NULL,
  sent_at                    TIMESTAMPTZ(6),
  created_at                 TIMESTAMPTZ(6) NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  updated_at                 TIMESTAMPTZ(6) NOT NULL DEFAULT pg_catalog.clock_timestamp()
);

CREATE INDEX idx_outbox_state_expires
  ON auth_internal.challenge_delivery_outbox (state, expires_at, lease_expires_at);

ALTER TABLE auth_internal.challenge_delivery_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_internal.challenge_delivery_outbox FORCE ROW LEVEL SECURITY;

REVOKE ALL ON auth_internal.challenge_delivery_outbox FROM PUBLIC,
  newtoz_auth_role, newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role,
  newtoz_broker_role, newtoz_security_owner,
  newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;

-- V13 minimal cleanup-owner grants (SELECT + single-column UPDATE(updated_at) for FOR UPDATE SKIP LOCKED + DELETE)
GRANT SELECT (id, state, expires_at, updated_at), UPDATE (updated_at), DELETE
  ON auth_internal.challenge_delivery_outbox TO newtoz_auth_reg_owner;

-- Minimum worker grants (ZERO direct DELETE; uses purge_expired_challenge_outbox())
GRANT SELECT (id, delivery_job_id, challenge_id, email_lower, intent, encrypted_token_ciphertext, key_version, state, attempt_count, lease_owner, lease_token, lease_generation, lease_expires_at, smtp_message_id, last_error, expires_at, sent_at, created_at, updated_at)
  ON auth_internal.challenge_delivery_outbox TO newtoz_worker_role;
GRANT INSERT (id, delivery_job_id, challenge_id, email_lower, intent, encrypted_token_ciphertext, key_version, state, attempt_count, lease_owner, lease_token, lease_generation, lease_expires_at, expires_at, created_at, updated_at)
  ON auth_internal.challenge_delivery_outbox TO newtoz_worker_role;
GRANT UPDATE (encrypted_token_ciphertext, state, attempt_count, lease_owner, lease_token, lease_generation, lease_expires_at, smtp_message_id, last_error, sent_at, updated_at)
  ON auth_internal.challenge_delivery_outbox TO newtoz_worker_role;

CREATE POLICY rls_outbox_select ON auth_internal.challenge_delivery_outbox FOR SELECT
  TO newtoz_worker_role
  USING (current_user = 'newtoz_worker_role');

CREATE POLICY rls_outbox_select_cleanup ON auth_internal.challenge_delivery_outbox FOR SELECT
  TO newtoz_auth_reg_owner
  USING (
    current_user = 'newtoz_auth_reg_owner'
    AND (
      (state IN ('SENT', 'FAILED', 'EXPIRED') AND updated_at < pg_catalog.clock_timestamp() - INTERVAL '1 day')
      OR expires_at < pg_catalog.clock_timestamp() - INTERVAL '1 hour'
    )
  );

CREATE POLICY rls_outbox_insert ON auth_internal.challenge_delivery_outbox FOR INSERT
  TO newtoz_worker_role
  WITH CHECK (
    current_user = 'newtoz_worker_role'
    AND state IN ('PENDING', 'SENDING')
    AND encrypted_token_ciphertext IS NOT NULL
    AND expires_at > pg_catalog.clock_timestamp()
    AND expires_at <= pg_catalog.clock_timestamp() + INTERVAL '1 hour'
  );

CREATE POLICY rls_outbox_update ON auth_internal.challenge_delivery_outbox FOR UPDATE
  TO newtoz_worker_role
  USING (current_user = 'newtoz_worker_role')
  WITH CHECK (current_user = 'newtoz_worker_role');

CREATE POLICY rls_outbox_delete ON auth_internal.challenge_delivery_outbox FOR DELETE
  TO newtoz_auth_reg_owner
  USING (
    current_user = 'newtoz_auth_reg_owner'
    AND (
      (state IN ('SENT', 'FAILED', 'EXPIRED') AND updated_at < pg_catalog.clock_timestamp() - INTERVAL '1 day')
      OR expires_at < pg_catalog.clock_timestamp() - INTERVAL '1 hour'
    )
  );

-- ============================================================================
-- SECTION 3: STAGE 2 — SPLIT COLUMN-LEVEL GRANTS ON public.* (OWNER-MATCHED)
--   Resolves actual public."User" table owner (newtoz_migrator in CI/RDS or
--   session_user in local bootstrap); fails closed on any unexpected owner.
-- ============================================================================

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

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM newtoz_auth_role, newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, newtoz_auth_role, newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;

-- 3A. newtoz_auth_reg_owner (C1: exact 7 non-password User columns; ZERO password_hash SELECT)
GRANT SELECT (id, name, slug, type, status, plan, deleted_at) ON public."Tenant" TO newtoz_auth_reg_owner;
GRANT INSERT (id, name, slug, type, status, plan, contact_phone, created_at, updated_at) ON public."Tenant" TO newtoz_auth_reg_owner;
GRANT SELECT (id, tenant_id) ON public."TenantFeatureConfig" TO newtoz_auth_reg_owner;
GRANT INSERT (id, tenant_id, created_at, updated_at) ON public."TenantFeatureConfig" TO newtoz_auth_reg_owner;
GRANT SELECT (id, tenant_id, email, role, is_active, email_verified, deleted_at) ON public."User" TO newtoz_auth_reg_owner;
GRANT INSERT (id, tenant_id, email, password_hash, first_name, last_name, role, is_active, email_verified, must_change_password, token_version, created_at, updated_at) ON public."User" TO newtoz_auth_reg_owner;
GRANT SELECT (id, user_id) ON public."StudentProfile" TO newtoz_auth_reg_owner;
GRANT INSERT (id, tenant_id, user_id, student_id_no, referral_code, created_at, updated_at) ON public."StudentProfile" TO newtoz_auth_reg_owner;
GRANT SELECT (id, user_id) ON public."ParentProfile" TO newtoz_auth_reg_owner;
GRANT INSERT (id, tenant_id, user_id, created_at, updated_at) ON public."ParentProfile" TO newtoz_auth_reg_owner;
GRANT SELECT (id, tenant_id, user_id, public_slug, is_verified) ON public."TeacherProfile" TO newtoz_auth_reg_owner;
GRANT INSERT (id, tenant_id, user_id, public_slug, specialization, bio, district, mediums, is_verified, created_at, updated_at) ON public."TeacherProfile" TO newtoz_auth_reg_owner;

-- 3B. newtoz_auth_login_owner (ONLY role reading User.password_hash; ZERO RefreshToken SELECT)
GRANT SELECT (id, tenant_id, email, password_hash, first_name, last_name, role, is_active, email_verified, token_version, deleted_at) ON public."User" TO newtoz_auth_login_owner;
GRANT UPDATE (last_login_at, updated_at) ON public."User" TO newtoz_auth_login_owner;
GRANT INSERT (id, user_id, token_hash, family_id, user_agent, ip_address, expires_at, created_at) ON public."RefreshToken" TO newtoz_auth_login_owner;

-- 3C. newtoz_auth_session_owner (Refresh Rotation & Logout ONLY — ZERO password_hash SELECT/UPDATE)
GRANT SELECT (id, tenant_id, role, is_active, email_verified, token_version, deleted_at) ON public."User" TO newtoz_auth_session_owner;
GRANT UPDATE (token_version, updated_at) ON public."User" TO newtoz_auth_session_owner;
GRANT SELECT (id, user_id, token_hash, family_id, expires_at, revoked_at) ON public."RefreshToken" TO newtoz_auth_session_owner;
GRANT INSERT (id, user_id, token_hash, family_id, user_agent, ip_address, expires_at, created_at) ON public."RefreshToken" TO newtoz_auth_session_owner;
GRANT UPDATE (revoked_at) ON public."RefreshToken" TO newtoz_auth_session_owner;
GRANT SELECT (token_hash, expires_at) ON public."RevokedToken" TO newtoz_auth_session_owner;
GRANT INSERT (id, token_hash, user_id, expires_at, created_at) ON public."RevokedToken" TO newtoz_auth_session_owner;

-- 3D. newtoz_auth_token_owner (Verify & Password Reset ONLY — ZERO password_hash SELECT)
GRANT SELECT (id, email, is_active, token_version, deleted_at) ON public."User" TO newtoz_auth_token_owner;
GRANT UPDATE (password_hash, email_verified, token_version, updated_at) ON public."User" TO newtoz_auth_token_owner;
GRANT SELECT (id, user_id, purpose, token_hash, expires_at, consumed_at) ON public."EmailVerificationToken" TO newtoz_auth_token_owner;
GRANT UPDATE (consumed_at) ON public."EmailVerificationToken" TO newtoz_auth_token_owner;
GRANT SELECT (id, user_id, revoked_at) ON public."RefreshToken" TO newtoz_auth_token_owner;
GRANT UPDATE (revoked_at) ON public."RefreshToken" TO newtoz_auth_token_owner;

-- ============================================================================
-- SECTION 4: OPTION FIX-B — 9 ROLE-SPECIFIC *_auth_owner LEAF POLICIES +
--            11 IN-PLACE PUBLIC RLS POLICY UPDATES (245 + 9 = 254 POLICIES)
--   Zero security_internal.app_context_is_valid() / app_target_student_ids()
--   references in any policy applicable to newtoz_auth_*_owner;
--   zero auth_internal.pending_registration_challenges references in any
--   policy applicable to worker/admin/superadmin roles!
-- ============================================================================

-- 4.1 Tenant: rls_tenant_select stays strictly for existing runtime roles; leaf policy for newtoz_auth_reg_owner
DROP POLICY rls_tenant_select ON public."Tenant";
CREATE POLICY rls_tenant_select ON public."Tenant" FOR SELECT
  TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role
  USING (
    current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
    OR (current_user = 'newtoz_user_role' AND status = 'ACTIVE' AND deleted_at IS NULL)
    OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND id::TEXT = current_setting('app.verified_tenant_id', TRUE))
  );

CREATE POLICY rls_tenant_select_auth_owner ON public."Tenant" FOR SELECT
  TO newtoz_auth_reg_owner
  USING (status = 'ACTIVE' AND deleted_at IS NULL);

DROP POLICY rls_tenant_insert ON public."Tenant";
CREATE POLICY rls_tenant_insert ON public."Tenant" FOR INSERT
  TO newtoz_worker_role, newtoz_superadmin_role
  WITH CHECK (
    current_user IN ('newtoz_worker_role', 'newtoz_superadmin_role')
  );

CREATE POLICY rls_tenant_insert_auth_owner ON public."Tenant" FOR INSERT
  TO newtoz_auth_reg_owner
  WITH CHECK (
    type = 'SOLO_TUTOR' AND status = 'ACTIVE' AND plan = 'FREE' AND deleted_at IS NULL
    AND EXISTS (
      SELECT 1 FROM auth_internal.pending_registration_challenges c
      WHERE c.intent = 'SOLO_TUTOR' AND c.consumed_at IS NOT NULL AND c.consumed_txid = pg_catalog.txid_current()
    )
  );

-- 4.2 TenantFeatureConfig
DROP POLICY rls_tenant_feature_cfg_select ON public."TenantFeatureConfig";
CREATE POLICY rls_tenant_feature_cfg_select ON public."TenantFeatureConfig" FOR SELECT
  TO newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role, newtoz_user_role
  USING (
    current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
    OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
  );

CREATE POLICY rls_tenant_feature_cfg_select_auth_owner ON public."TenantFeatureConfig" FOR SELECT
  TO newtoz_auth_reg_owner
  USING (EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id = "TenantFeatureConfig".tenant_id AND t.type = 'SOLO_TUTOR' AND t.status = 'ACTIVE' AND t.deleted_at IS NULL));

DROP POLICY rls_tenant_feature_cfg_insert ON public."TenantFeatureConfig";
CREATE POLICY rls_tenant_feature_cfg_insert ON public."TenantFeatureConfig" FOR INSERT
  TO newtoz_superadmin_role, newtoz_worker_role, newtoz_auth_reg_owner
  WITH CHECK (
    current_user IN ('newtoz_superadmin_role', 'newtoz_worker_role')
    OR (current_user = 'newtoz_auth_reg_owner' AND EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id = "TenantFeatureConfig".tenant_id AND t.type = 'SOLO_TUTOR' AND t.status = 'ACTIVE' AND t.deleted_at IS NULL))
  );

-- 4.3 User
DROP POLICY rls_user_select ON public."User";
CREATE POLICY rls_user_select ON public."User" FOR SELECT
  TO newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role, newtoz_broker_role, newtoz_security_owner, newtoz_user_role
  USING (
    current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role', 'newtoz_broker_role', 'newtoz_security_owner')
    OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND id::TEXT = current_setting('app.verified_user_id', TRUE))
  );

CREATE POLICY rls_user_select_auth_owner ON public."User" FOR SELECT
  TO newtoz_auth_reg_owner, newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner
  USING (
    (current_user = 'newtoz_auth_reg_owner' AND pg_catalog.lower(email) = NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), ''))
    OR (current_user = 'newtoz_auth_login_owner' AND is_active = TRUE AND email_verified = TRUE AND deleted_at IS NULL AND pg_catalog.lower(email) = NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), ''))
    OR (current_user = 'newtoz_auth_session_owner' AND id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), ''))
    OR (current_user = 'newtoz_auth_token_owner' AND id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), ''))
  );

DROP POLICY rls_user_insert ON public."User";
CREATE POLICY rls_user_insert ON public."User" FOR INSERT
  TO newtoz_worker_role, newtoz_admin_role, newtoz_superadmin_role
  WITH CHECK (
    current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role')
  );

CREATE POLICY rls_user_insert_auth_owner ON public."User" FOR INSERT
  TO newtoz_auth_reg_owner
  WITH CHECK (
    role IN ('STUDENT', 'PARENT', 'TEACHER')
    AND email_verified = TRUE AND is_active = TRUE AND deleted_at IS NULL
    AND EXISTS (
      SELECT 1 FROM auth_internal.pending_registration_challenges c
      WHERE c.email_lower = pg_catalog.lower("User".email)
        AND c.consumed_at IS NOT NULL
        AND c.consumed_txid = pg_catalog.txid_current()
        AND ((c.intent = 'STUDENT' AND "User".role = 'STUDENT') OR (c.intent = 'PARENT' AND "User".role = 'PARENT') OR (c.intent = 'SOLO_TUTOR' AND "User".role = 'TEACHER'))
    )
    AND (
      (role IN ('STUDENT', 'PARENT') AND EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id = "User".tenant_id AND t.type = 'PLATFORM_COMMON' AND t.status = 'ACTIVE' AND t.deleted_at IS NULL))
      OR (role = 'TEACHER' AND EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id = "User".tenant_id AND t.type = 'SOLO_TUTOR' AND t.status = 'ACTIVE' AND t.deleted_at IS NULL))
    )
  );

DROP POLICY rls_user_update ON public."User";
CREATE POLICY rls_user_update ON public."User" FOR UPDATE
  TO newtoz_worker_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_user_role
  USING (
    current_user IN ('newtoz_worker_role', 'newtoz_superadmin_role')
    OR (current_user = 'newtoz_admin_role' AND role NOT IN ('ADMIN', 'SUPER_ADMIN'))
    OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND id::TEXT = current_setting('app.verified_user_id', TRUE))
  )
  WITH CHECK (
    current_user IN ('newtoz_worker_role', 'newtoz_superadmin_role')
    OR (current_user = 'newtoz_admin_role' AND role NOT IN ('ADMIN', 'SUPER_ADMIN'))
    OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND id::TEXT = current_setting('app.verified_user_id', TRUE))
  );

CREATE POLICY rls_user_update_auth_owner ON public."User" FOR UPDATE
  TO newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner
  USING (
    (current_user = 'newtoz_auth_login_owner' AND is_active = TRUE AND email_verified = TRUE AND deleted_at IS NULL AND pg_catalog.lower(email) = NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), ''))
    OR (current_user = 'newtoz_auth_session_owner' AND deleted_at IS NULL AND id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), ''))
    OR (current_user = 'newtoz_auth_token_owner' AND deleted_at IS NULL AND id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), ''))
  )
  WITH CHECK (
    (current_user = 'newtoz_auth_login_owner' AND is_active = TRUE AND email_verified = TRUE AND deleted_at IS NULL AND pg_catalog.lower(email) = NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), ''))
    OR (current_user = 'newtoz_auth_session_owner' AND deleted_at IS NULL AND id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), ''))
    OR (current_user = 'newtoz_auth_token_owner' AND deleted_at IS NULL AND id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), ''))
  );

-- 4.4 StudentProfile
DROP POLICY rls_student_profile_select ON public."StudentProfile";
CREATE POLICY rls_student_profile_select ON public."StudentProfile" FOR SELECT
  TO newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role, newtoz_security_owner, newtoz_user_role
  USING (
    current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role', 'newtoz_security_owner')
    OR (
      current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
        user_id::TEXT = current_setting('app.verified_user_id', TRUE)
        OR (current_setting('app.verified_role', TRUE) = 'PARENT' AND id = ANY(security_internal.app_target_student_ids()))
        OR (current_setting('app.verified_role', TRUE) = 'TEACHER' AND (
          EXISTS (SELECT 1 FROM public."Enrollment" e WHERE e.student_id = "StudentProfile".id AND e.tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
          OR EXISTS (SELECT 1 FROM public."PackageSubscription" ps WHERE ps.student_id = "StudentProfile".id AND ps.tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
        ))
      )
    )
  );

CREATE POLICY rls_student_profile_select_auth_owner ON public."StudentProfile" FOR SELECT
  TO newtoz_auth_reg_owner
  USING (deleted_at IS NULL AND EXISTS (SELECT 1 FROM public."User" u WHERE u.id = "StudentProfile".user_id AND u.role = 'STUDENT' AND pg_catalog.lower(u.email) = NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), '')));

DROP POLICY rls_student_profile_insert ON public."StudentProfile";
CREATE POLICY rls_student_profile_insert ON public."StudentProfile" FOR INSERT
  TO newtoz_worker_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_auth_reg_owner
  WITH CHECK (
    current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role')
    OR (current_user = 'newtoz_auth_reg_owner' AND deleted_at IS NULL AND EXISTS (
      SELECT 1 FROM public."User" u WHERE u.id = "StudentProfile".user_id AND u.tenant_id = "StudentProfile".tenant_id AND u.role = 'STUDENT' AND u.is_active = TRUE AND u.email_verified = TRUE AND u.deleted_at IS NULL
    ))
  );

-- 4.5 ParentProfile
DROP POLICY rls_parent_profile_select ON public."ParentProfile";
CREATE POLICY rls_parent_profile_select ON public."ParentProfile" FOR SELECT
  TO newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role, newtoz_security_owner, newtoz_user_role
  USING (
    current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role', 'newtoz_security_owner')
    OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE))
  );

CREATE POLICY rls_parent_profile_select_auth_owner ON public."ParentProfile" FOR SELECT
  TO newtoz_auth_reg_owner
  USING (deleted_at IS NULL AND EXISTS (SELECT 1 FROM public."User" u WHERE u.id = "ParentProfile".user_id AND u.role = 'PARENT' AND pg_catalog.lower(u.email) = NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), '')));

DROP POLICY rls_parent_profile_insert ON public."ParentProfile";
CREATE POLICY rls_parent_profile_insert ON public."ParentProfile" FOR INSERT
  TO newtoz_worker_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_auth_reg_owner
  WITH CHECK (
    current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role')
    OR (current_user = 'newtoz_auth_reg_owner' AND deleted_at IS NULL AND EXISTS (
      SELECT 1 FROM public."User" u WHERE u.id = "ParentProfile".user_id AND u.tenant_id = "ParentProfile".tenant_id AND u.role = 'PARENT' AND u.is_active = TRUE AND u.email_verified = TRUE AND u.deleted_at IS NULL
    ))
  );

-- 4.6 TeacherProfile
DROP POLICY rls_teacher_profile_select ON public."TeacherProfile";
CREATE POLICY rls_teacher_profile_select ON public."TeacherProfile" FOR SELECT
  TO newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role, newtoz_user_role
  USING (
    current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
    OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_user = 'newtoz_user_role' AND is_verified = TRUE AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id = "TeacherProfile".tenant_id AND t.status = 'ACTIVE' AND t.type = 'SOLO_TUTOR' AND t.deleted_at IS NULL))
  );

CREATE POLICY rls_teacher_profile_select_auth_owner ON public."TeacherProfile" FOR SELECT
  TO newtoz_auth_reg_owner
  USING (is_verified = FALSE AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM public."User" u WHERE u.id = "TeacherProfile".user_id AND u.tenant_id = "TeacherProfile".tenant_id AND u.role = 'TEACHER' AND pg_catalog.lower(u.email) = NULLIF(pg_catalog.current_setting('auth_internal.target_email', TRUE), '')));

DROP POLICY rls_teacher_profile_insert ON public."TeacherProfile";
CREATE POLICY rls_teacher_profile_insert ON public."TeacherProfile" FOR INSERT
  TO newtoz_worker_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_auth_reg_owner
  WITH CHECK (
    current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role')
    OR (current_user = 'newtoz_auth_reg_owner' AND is_verified = FALSE AND deleted_at IS NULL AND EXISTS (
      SELECT 1 FROM public."User" u JOIN public."Tenant" t ON t.id = u.tenant_id
      WHERE u.id = "TeacherProfile".user_id AND u.tenant_id = "TeacherProfile".tenant_id AND u.role = 'TEACHER' AND u.is_active = TRUE AND u.email_verified = TRUE AND u.deleted_at IS NULL
        AND t.type = 'SOLO_TUTOR' AND t.status = 'ACTIVE' AND t.deleted_at IS NULL
    ))
  );

DROP POLICY rls_refresh_token_select ON public."RefreshToken";
CREATE POLICY rls_refresh_token_select ON public."RefreshToken" FOR SELECT
  TO newtoz_worker_role, newtoz_auth_session_owner, newtoz_auth_token_owner
  USING (
    current_user = 'newtoz_worker_role'
    OR (
      current_user = 'newtoz_auth_session_owner'
      AND (
        token_hash = NULLIF(pg_catalog.current_setting('auth_internal.target_rt_hash', TRUE), '')
        OR family_id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_rt_family', TRUE), '')
      )
    )
    OR (
      current_user = 'newtoz_auth_token_owner'
      AND user_id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), '')
    )
  );

DROP POLICY rls_refresh_token_insert ON public."RefreshToken";
CREATE POLICY rls_refresh_token_insert ON public."RefreshToken" FOR INSERT
  TO newtoz_worker_role, newtoz_auth_login_owner, newtoz_auth_session_owner
  WITH CHECK (
    current_user = 'newtoz_worker_role'
    OR (
      current_user IN ('newtoz_auth_login_owner', 'newtoz_auth_session_owner')
      AND revoked_at IS NULL
      AND EXISTS (
        SELECT 1 FROM public."User" u
        WHERE u.id = "RefreshToken".user_id AND u.is_active = TRUE AND u.email_verified = TRUE AND u.deleted_at IS NULL
      )
    )
  );

DROP POLICY rls_refresh_token_update ON public."RefreshToken";
CREATE POLICY rls_refresh_token_update ON public."RefreshToken" FOR UPDATE
  TO newtoz_worker_role, newtoz_auth_session_owner, newtoz_auth_token_owner
  USING (
    current_user = 'newtoz_worker_role'
    OR (
      current_user = 'newtoz_auth_session_owner'
      AND (
        token_hash = NULLIF(pg_catalog.current_setting('auth_internal.target_rt_hash', TRUE), '')
        OR family_id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_rt_family', TRUE), '')
      )
    )
    OR (
      current_user = 'newtoz_auth_token_owner'
      AND user_id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), '')
    )
  )
  WITH CHECK (current_user IN ('newtoz_worker_role', 'newtoz_auth_session_owner', 'newtoz_auth_token_owner'));

DROP POLICY rls_revoked_token_select ON public."RevokedToken";
CREATE POLICY rls_revoked_token_select ON public."RevokedToken" FOR SELECT
  TO newtoz_worker_role, newtoz_broker_role, newtoz_auth_session_owner
  USING (
    current_user IN ('newtoz_worker_role', 'newtoz_broker_role')
    OR (current_user = 'newtoz_auth_session_owner' AND token_hash = NULLIF(pg_catalog.current_setting('auth_internal.target_at_hash', TRUE), ''))
  );

DROP POLICY rls_revoked_token_insert ON public."RevokedToken";
CREATE POLICY rls_revoked_token_insert ON public."RevokedToken" FOR INSERT
  TO newtoz_worker_role, newtoz_auth_session_owner
  WITH CHECK (
    current_user = 'newtoz_worker_role'
    OR (
      current_user = 'newtoz_auth_session_owner'
      AND expires_at > pg_catalog.now()
      AND expires_at <= pg_catalog.now() + INTERVAL '24 hours'
      AND (user_id IS NULL OR user_id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), ''))
    )
  );

DROP POLICY rls_email_verif_select ON public."EmailVerificationToken";
CREATE POLICY rls_email_verif_select ON public."EmailVerificationToken" FOR SELECT
  TO newtoz_worker_role, newtoz_auth_token_owner
  USING (
    current_user = 'newtoz_worker_role'
    OR (
      current_user = 'newtoz_auth_token_owner'
      AND (
        token_hash = NULLIF(pg_catalog.current_setting('auth_internal.target_evt_hash', TRUE), '')
        OR user_id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), '')
      )
    )
  );

DROP POLICY rls_email_verif_update ON public."EmailVerificationToken";
CREATE POLICY rls_email_verif_update ON public."EmailVerificationToken" FOR UPDATE
  TO newtoz_worker_role, newtoz_auth_token_owner
  USING (
    current_user = 'newtoz_worker_role'
    OR (
      current_user = 'newtoz_auth_token_owner'
      AND (
        token_hash = NULLIF(pg_catalog.current_setting('auth_internal.target_evt_hash', TRUE), '')
        OR user_id::TEXT = NULLIF(pg_catalog.current_setting('auth_internal.target_user_id', TRUE), '')
      )
    )
  )
  WITH CHECK (current_user IN ('newtoz_worker_role', 'newtoz_auth_token_owner'));

-- ============================================================================
-- SECTION 5: 7 AUTH SECURITY DEFINER FUNCTIONS + WORKER OUTBOX CLEANUP FN
--   (C3 APPROVED: 7-GUC entry reset; C4-A: now() for auth, clock_timestamp() for outbox)
-- ============================================================================

SET LOCAL ROLE newtoz_auth_reg_owner;
-- Grant temporary CREATE on auth_internal strictly for creating split-owner functions (revoked immediately in Sec 6)
GRANT CREATE ON SCHEMA auth_internal TO newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;

-- 5.1 complete_user_registration (OWNER: newtoz_auth_reg_owner)
CREATE OR REPLACE FUNCTION auth_internal.complete_user_registration(
  p_challenge_hash TEXT, p_plain_password TEXT, p_first_name TEXT,
  p_last_name TEXT, p_student_id_no TEXT, p_referral_code TEXT
)
RETURNS TABLE (
  user_id UUID, tenant_id UUID, email TEXT, first_name TEXT, last_name TEXT,
  role TEXT, email_verified BOOLEAN, student_profile_id UUID, parent_profile_id UUID
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_email TEXT; v_intent TEXT; v_tenant_id UUID; v_user_id UUID;
  v_student_profile_id UUID; v_parent_profile_id UUID; v_pw_digest TEXT; v_pw_hash TEXT;
BEGIN
  PERFORM pg_catalog.set_config('auth_internal.target_at_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_challenge_hash', '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_email',          '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_evt_hash',       '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_family',      '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_user_id',        '', TRUE);

  IF pg_catalog.length(COALESCE(p_challenge_hash, '')) <> 64
     OR pg_catalog.length(COALESCE(p_plain_password, '')) < 8
     OR pg_catalog.length(p_plain_password) > 128 THEN
    RAISE EXCEPTION 'INVALID_REGISTRATION_INPUT' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_challenge_hash', p_challenge_hash, TRUE);

  UPDATE auth_internal.pending_registration_challenges
  SET consumed_at = pg_catalog.now(), consumed_txid = pg_catalog.txid_current()
  WHERE token_hash = p_challenge_hash AND intent IN ('STUDENT', 'PARENT')
    AND consumed_at IS NULL AND expires_at > pg_catalog.now()
  RETURNING email_lower, intent INTO v_email, v_intent;

  IF v_email IS NULL THEN
    RAISE EXCEPTION 'INVALID_OR_EXPIRED_CHALLENGE' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_email', v_email, TRUE);

  SELECT t.id INTO v_tenant_id FROM public."Tenant" t
  WHERE t.type = 'PLATFORM_COMMON'::public."TenantType" AND t.status = 'ACTIVE'::public."TenantStatus" AND t.deleted_at IS NULL LIMIT 1;
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'PLATFORM_TENANT_NOT_INITIALIZED' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (SELECT 1 FROM public."User" u WHERE pg_catalog.lower(u.email) = v_email) THEN
    RAISE EXCEPTION 'EMAIL_CONFLICT' USING ERRCODE = '23505';
  END IF;

  v_pw_digest := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_plain_password, 'UTF8')), 'base64');
  v_pw_hash := security_internal.crypt(v_pw_digest, security_internal.gen_salt('bf', 12));

  INSERT INTO public."User" (
    id, tenant_id, email, password_hash, first_name, last_name,
    role, is_active, email_verified, must_change_password, token_version, created_at, updated_at
  ) VALUES (
    pg_catalog.gen_random_uuid(), v_tenant_id, v_email, v_pw_hash, p_first_name, p_last_name,
    v_intent::public."Role", TRUE, TRUE, FALSE, 0, pg_catalog.now(), pg_catalog.now()
  ) RETURNING id INTO v_user_id;

  IF v_intent = 'STUDENT' THEN
    INSERT INTO public."StudentProfile" (id, tenant_id, user_id, student_id_no, referral_code, created_at, updated_at)
    VALUES (pg_catalog.gen_random_uuid(), v_tenant_id, v_user_id, p_student_id_no, p_referral_code, pg_catalog.now(), pg_catalog.now())
    RETURNING id INTO v_student_profile_id;
  ELSE
    INSERT INTO public."ParentProfile" (id, tenant_id, user_id, created_at, updated_at)
    VALUES (pg_catalog.gen_random_uuid(), v_tenant_id, v_user_id, pg_catalog.now(), pg_catalog.now())
    RETURNING id INTO v_parent_profile_id;
  END IF;

  RETURN QUERY SELECT v_user_id, v_tenant_id, v_email, p_first_name, p_last_name, v_intent, TRUE, v_student_profile_id, v_parent_profile_id;
END;
$$;

-- 5.2 complete_solo_tutor_onboarding (OWNER: newtoz_auth_reg_owner)
CREATE OR REPLACE FUNCTION auth_internal.complete_solo_tutor_onboarding(
  p_challenge_hash TEXT, p_plain_password TEXT, p_first_name TEXT, p_last_name TEXT,
  p_studio_name TEXT, p_slug TEXT, p_specialization TEXT, p_district TEXT,
  p_bio TEXT, p_mediums TEXT[], p_contact_phone TEXT
)
RETURNS TABLE (tenant_id UUID, tenant_slug TEXT, user_id UUID, teacher_profile_id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_email TEXT; v_tenant_id UUID; v_user_id UUID; v_profile_id UUID; v_pw_digest TEXT; v_pw_hash TEXT;
BEGIN
  PERFORM pg_catalog.set_config('auth_internal.target_at_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_challenge_hash', '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_email',          '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_evt_hash',       '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_family',      '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_user_id',        '', TRUE);

  IF pg_catalog.length(COALESCE(p_challenge_hash, '')) <> 64
     OR pg_catalog.length(COALESCE(p_plain_password, '')) < 8
     OR pg_catalog.length(p_plain_password) > 128 THEN
    RAISE EXCEPTION 'INVALID_ONBOARD_INPUT' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_challenge_hash', p_challenge_hash, TRUE);

  UPDATE auth_internal.pending_registration_challenges
  SET consumed_at = pg_catalog.now(), consumed_txid = pg_catalog.txid_current()
  WHERE token_hash = p_challenge_hash AND intent = 'SOLO_TUTOR'
    AND consumed_at IS NULL AND expires_at > pg_catalog.now()
  RETURNING email_lower INTO v_email;

  IF v_email IS NULL THEN
    RAISE EXCEPTION 'INVALID_OR_EXPIRED_CHALLENGE' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_email', v_email, TRUE);

  IF EXISTS (SELECT 1 FROM public."User" u WHERE pg_catalog.lower(u.email) = v_email) THEN
    RAISE EXCEPTION 'EMAIL_CONFLICT' USING ERRCODE = '23505';
  END IF;

  v_pw_digest := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_plain_password, 'UTF8')), 'base64');
  v_pw_hash := security_internal.crypt(v_pw_digest, security_internal.gen_salt('bf', 12));

  INSERT INTO public."Tenant" (id, name, slug, type, status, plan, contact_phone, created_at, updated_at)
  VALUES (pg_catalog.gen_random_uuid(), p_studio_name, p_slug, 'SOLO_TUTOR'::public."TenantType", 'ACTIVE'::public."TenantStatus", 'FREE', p_contact_phone, pg_catalog.now(), pg_catalog.now())
  RETURNING id INTO v_tenant_id;

  INSERT INTO public."TenantFeatureConfig" (id, tenant_id, created_at, updated_at)
  VALUES (pg_catalog.gen_random_uuid(), v_tenant_id, pg_catalog.now(), pg_catalog.now());

  INSERT INTO public."User" (
    id, tenant_id, email, password_hash, first_name, last_name,
    role, is_active, email_verified, must_change_password, token_version, created_at, updated_at
  ) VALUES (
    pg_catalog.gen_random_uuid(), v_tenant_id, v_email, v_pw_hash, p_first_name, p_last_name,
    'TEACHER'::public."Role", TRUE, TRUE, FALSE, 0, pg_catalog.now(), pg_catalog.now()
  ) RETURNING id INTO v_user_id;

  INSERT INTO public."TeacherProfile" (
    id, tenant_id, user_id, public_slug, specialization, bio, district, mediums, is_verified, created_at, updated_at
  ) VALUES (
    pg_catalog.gen_random_uuid(), v_tenant_id, v_user_id, p_slug, p_specialization, p_bio, p_district,
    COALESCE(p_mediums, ARRAY[]::TEXT[]), FALSE, pg_catalog.now(), pg_catalog.now()
  ) RETURNING id INTO v_profile_id;

  RETURN QUERY SELECT v_tenant_id, p_slug, v_user_id, v_profile_id;
END;
$$;

-- 5.3a Internal constant-time comparison helper owned by newtoz_auth_login_owner
--      (avoids touching security_internal.const_time_eq proacl!)
SET LOCAL ROLE newtoz_auth_login_owner;
CREATE OR REPLACE FUNCTION auth_internal._const_time_eq(p_a TEXT, p_b TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
DECLARE
  v_la INTEGER := pg_catalog.octet_length(p_a);
  v_lb INTEGER := pg_catalog.octet_length(p_b);
  v_diff INTEGER := 0;
  v_i INTEGER;
BEGIN
  IF v_la <> v_lb THEN RETURN FALSE; END IF;
  FOR v_i IN 1..v_la LOOP
    v_diff := v_diff | (pg_catalog.get_byte(pg_catalog.convert_to(p_a, 'UTF8'), v_i - 1) # pg_catalog.get_byte(pg_catalog.convert_to(p_b, 'UTF8'), v_i - 1));
  END LOOP;
  RETURN v_diff = 0;
END;
$$;
REVOKE ALL ON FUNCTION auth_internal._const_time_eq(TEXT, TEXT) FROM PUBLIC;

-- 5.3 authenticate_and_issue_refresh (OWNER: newtoz_auth_login_owner)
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

-- 5.4 rotate_refresh_token (OWNER: newtoz_auth_session_owner)
SET LOCAL ROLE newtoz_auth_session_owner;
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

-- 5.5 logout_session (transferred to newtoz_auth_session_owner in Sec 6)
CREATE OR REPLACE FUNCTION auth_internal.logout_session(
  p_access_token_hash TEXT, p_access_expires_at TIMESTAMPTZ, p_refresh_token_hash TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_user_id UUID;
BEGIN
  PERFORM pg_catalog.set_config('auth_internal.target_at_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_challenge_hash', '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_email',          '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_evt_hash',       '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_family',      '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_user_id',        '', TRUE);

  IF p_refresh_token_hash IS NOT NULL AND pg_catalog.length(p_refresh_token_hash) = 64 THEN
    PERFORM pg_catalog.set_config('auth_internal.target_rt_hash', p_refresh_token_hash, TRUE);
    UPDATE public."RefreshToken" SET revoked_at = pg_catalog.now()
    WHERE token_hash = p_refresh_token_hash AND revoked_at IS NULL
    RETURNING user_id INTO v_user_id;
  END IF;

  IF v_user_id IS NOT NULL THEN
    PERFORM pg_catalog.set_config('auth_internal.target_user_id', v_user_id::TEXT, TRUE);
  END IF;

  IF p_access_token_hash IS NOT NULL AND pg_catalog.length(p_access_token_hash) = 64
     AND p_access_expires_at > pg_catalog.now() AND p_access_expires_at <= pg_catalog.now() + INTERVAL '24 hours' THEN
    PERFORM pg_catalog.set_config('auth_internal.target_at_hash', p_access_token_hash, TRUE);
    INSERT INTO public."RevokedToken" (id, token_hash, user_id, expires_at, created_at)
    VALUES (pg_catalog.gen_random_uuid(), p_access_token_hash, v_user_id, p_access_expires_at, pg_catalog.now())
    ON CONFLICT (token_hash) DO NOTHING;
  END IF;

  RETURN (v_user_id IS NOT NULL);
END;
$$;

-- 5.6 consume_email_verification_token (OWNER: newtoz_auth_token_owner)
SET LOCAL ROLE newtoz_auth_token_owner;
CREATE OR REPLACE FUNCTION auth_internal.consume_email_verification_token(p_token_hash TEXT)
RETURNS TABLE (verified BOOLEAN, user_id UUID, email TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_user_id UUID; v_email TEXT;
BEGIN
  PERFORM pg_catalog.set_config('auth_internal.target_at_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_challenge_hash', '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_email',          '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_evt_hash',       '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_family',      '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_user_id',        '', TRUE);

  IF pg_catalog.length(COALESCE(p_token_hash, '')) <> 64 THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::TEXT;
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_evt_hash', p_token_hash, TRUE);

  UPDATE public."EmailVerificationToken" SET consumed_at = pg_catalog.now()
  WHERE token_hash = p_token_hash AND purpose = 'EMAIL_VERIFY'::public."TokenPurpose"
    AND consumed_at IS NULL AND expires_at > pg_catalog.now()
  RETURNING public."EmailVerificationToken".user_id INTO v_user_id;

  IF v_user_id IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::TEXT;
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_user_id', v_user_id::TEXT, TRUE);

  UPDATE public."User" SET email_verified = TRUE, updated_at = pg_catalog.now()
  WHERE id = v_user_id AND deleted_at IS NULL
  RETURNING public."User".email INTO v_email;

  RETURN QUERY SELECT TRUE, v_user_id, v_email;
END;
$$;

-- 5.7 consume_password_reset_token (transferred to newtoz_auth_token_owner in Sec 6)
CREATE OR REPLACE FUNCTION auth_internal.consume_password_reset_token(
  p_token_hash TEXT, p_new_plain_password TEXT
)
RETURNS TABLE (reset_ok BOOLEAN, user_id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_user_id UUID; v_pw_digest TEXT; v_pw_hash TEXT;
BEGIN
  PERFORM pg_catalog.set_config('auth_internal.target_at_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_challenge_hash', '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_email',          '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_evt_hash',       '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_family',      '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_user_id',        '', TRUE);

  IF pg_catalog.length(COALESCE(p_token_hash, '')) <> 64
     OR pg_catalog.length(COALESCE(p_new_plain_password, '')) < 8
     OR pg_catalog.length(p_new_plain_password) > 128 THEN
    RETURN QUERY SELECT FALSE, NULL::UUID;
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_evt_hash', p_token_hash, TRUE);

  UPDATE public."EmailVerificationToken" SET consumed_at = pg_catalog.now()
  WHERE token_hash = p_token_hash AND purpose = 'PASSWORD_RESET'::public."TokenPurpose"
    AND consumed_at IS NULL AND expires_at > pg_catalog.now()
  RETURNING public."EmailVerificationToken".user_id INTO v_user_id;

  IF v_user_id IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::UUID;
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_user_id', v_user_id::TEXT, TRUE);

  IF NOT EXISTS (SELECT 1 FROM public."User" WHERE id = v_user_id AND is_active = TRUE AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'USER_INACTIVE_OR_DELETED' USING ERRCODE = 'P0002';
  END IF;

  v_pw_digest := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_new_plain_password, 'UTF8')), 'base64');
  v_pw_hash := security_internal.crypt(v_pw_digest, security_internal.gen_salt('bf', 12));

  UPDATE public."EmailVerificationToken" evt SET consumed_at = pg_catalog.now()
  WHERE evt.user_id = v_user_id AND evt.purpose = 'PASSWORD_RESET'::public."TokenPurpose" AND evt.consumed_at IS NULL;

  UPDATE public."RefreshToken" rt SET revoked_at = pg_catalog.now()
  WHERE rt.user_id = v_user_id AND rt.revoked_at IS NULL;

  UPDATE public."User" u SET password_hash = v_pw_hash, token_version = u.token_version + 1, updated_at = pg_catalog.now()
  WHERE u.id = v_user_id;

  RETURN QUERY SELECT TRUE, v_user_id;
END;
$$;

-- 5.8 purge_expired_challenge_outbox (OWNER: newtoz_auth_reg_owner; EXECUTE: newtoz_worker_role ONLY)
SET LOCAL ROLE newtoz_auth_reg_owner;
CREATE OR REPLACE FUNCTION auth_internal.purge_expired_challenge_outbox()
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_deleted INTEGER;
BEGIN
  WITH doomed AS (
    SELECT id
    FROM auth_internal.challenge_delivery_outbox
    WHERE (state IN ('SENT', 'FAILED', 'EXPIRED') AND updated_at < pg_catalog.clock_timestamp() - INTERVAL '1 day')
       OR expires_at < pg_catalog.clock_timestamp() - INTERVAL '1 hour'
    ORDER BY id
    LIMIT 500
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM auth_internal.challenge_delivery_outbox o
  USING doomed d
  WHERE o.id = d.id;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

-- ============================================================================
-- SECTION 6: REVOKE TEMPORARY CREATE & EXPLICIT PER-FUNCTION EXECUTE GRANTS
-- ============================================================================

-- Immediately revoke temporary CREATE from the 3 non-schema-owner auth roles
SET LOCAL ROLE newtoz_auth_reg_owner;
REVOKE CREATE ON SCHEMA auth_internal FROM newtoz_auth_login_owner, newtoz_auth_session_owner, newtoz_auth_token_owner;

-- Explicit per-function REVOKE FROM PUBLIC + GRANT EXECUTE to approved caller ONLY
REVOKE ALL ON FUNCTION auth_internal.complete_user_registration(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_internal.complete_solo_tutor_onboarding(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_internal.purge_expired_challenge_outbox() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_internal.complete_user_registration(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO newtoz_auth_role;
GRANT EXECUTE ON FUNCTION auth_internal.complete_solo_tutor_onboarding(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], TEXT) TO newtoz_auth_role;
GRANT EXECUTE ON FUNCTION auth_internal.purge_expired_challenge_outbox() TO newtoz_worker_role;

SET LOCAL ROLE newtoz_auth_login_owner;
REVOKE ALL ON FUNCTION auth_internal.authenticate_and_issue_refresh(TEXT, TEXT, TEXT, UUID, TIMESTAMPTZ, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_internal.authenticate_and_issue_refresh(TEXT, TEXT, TEXT, UUID, TIMESTAMPTZ, TEXT, TEXT) TO newtoz_auth_role;

SET LOCAL ROLE newtoz_auth_session_owner;
REVOKE ALL ON FUNCTION auth_internal.rotate_refresh_token(TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_internal.logout_session(TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_internal.rotate_refresh_token(TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT) TO newtoz_auth_role;
GRANT EXECUTE ON FUNCTION auth_internal.logout_session(TEXT, TIMESTAMPTZ, TEXT) TO newtoz_auth_role;

SET LOCAL ROLE newtoz_auth_token_owner;
REVOKE ALL ON FUNCTION auth_internal.consume_email_verification_token(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_internal.consume_password_reset_token(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_internal.consume_email_verification_token(TEXT) TO newtoz_auth_role;
GRANT EXECUTE ON FUNCTION auth_internal.consume_password_reset_token(TEXT, TEXT) TO newtoz_auth_role;

-- AWS RDS PG 17 cleanup: revoke temporary session_user SET grants if non-superuser CREATEROLE
RESET ROLE;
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

-- ============================================================================
-- SECTION 7: FAIL-CLOSED POSTFLIGHT VERIFICATION (AS newtoz_migrator)
-- ============================================================================

SET LOCAL ROLE newtoz_migrator;

DO $$
DECLARE
  v_cnt          INTEGER;
  v_schema_cnt   INTEGER;
  v_pin_sha      TEXT;
  v_post_digest  TEXT;
  v_pre_digest   TEXT;
  v_role         TEXT;
BEGIN
  -- 1. Allowlist pin integrity
  SELECT COUNT(*), MIN(sha256) INTO v_cnt, v_pin_sha FROM pg_temp._allowlist_pin;
  IF v_cnt <> 1 OR v_pin_sha IS DISTINCT FROM pg_catalog.current_setting('migration._pin_sha256', TRUE) THEN
    RAISE EXCEPTION 'POSTFLIGHT_ALLOWLIST_PIN_FAIL';
  END IF;

  -- 2. 60/60 FORCE RLS + 254 public RLS policies (245 baseline + 9 *_auth_owner leaf policies)
  SELECT COUNT(*) INTO v_cnt FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relispartition AND c.relrowsecurity AND c.relforcerowsecurity;
  IF v_cnt <> 60 THEN RAISE EXCEPTION 'POSTFLIGHT_FORCE_RLS_FAIL: %', v_cnt; END IF;

  SELECT COUNT(*) INTO v_cnt FROM pg_catalog.pg_policies WHERE schemaname = 'public';
  IF v_cnt <> 254 THEN RAISE EXCEPTION 'POSTFLIGHT_RLS_COUNT_FAIL: expected 254, got %', v_cnt; END IF;

  -- 3. Untouched 225 policies digest (excluding the 20 touched + 9 new *_auth_owner leaf policies)
  SELECT digest INTO v_pre_digest FROM pg_temp._pre_digests WHERE key = 'untouched_225_policies';
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    COALESCE((SELECT pg_catalog.string_agg(
      tablename||'|'||policyname||'|'||permissive||'|'||cmd||'|'||roles::TEXT||'|'||COALESCE(qual,'')||'|'||COALESCE(with_check,''),
      E'\n' ORDER BY tablename, policyname)
      FROM pg_catalog.pg_policies
      WHERE schemaname = 'public'
        AND policyname NOT LIKE '%\_auth\_owner' ESCAPE '\'
        AND (tablename, policyname) NOT IN (
          ('Tenant','rls_tenant_select'),('Tenant','rls_tenant_insert'),
          ('TenantFeatureConfig','rls_tenant_feature_cfg_select'),('TenantFeatureConfig','rls_tenant_feature_cfg_insert'),
          ('User','rls_user_select'),('User','rls_user_insert'),('User','rls_user_update'),
          ('StudentProfile','rls_student_profile_select'),('StudentProfile','rls_student_profile_insert'),
          ('ParentProfile','rls_parent_profile_select'),('ParentProfile','rls_parent_profile_insert'),
          ('TeacherProfile','rls_teacher_profile_select'),('TeacherProfile','rls_teacher_profile_insert'),
          ('RefreshToken','rls_refresh_token_select'),('RefreshToken','rls_refresh_token_insert'),('RefreshToken','rls_refresh_token_update'),
          ('RevokedToken','rls_revoked_token_select'),('RevokedToken','rls_revoked_token_insert'),
          ('EmailVerificationToken','rls_email_verif_select'),('EmailVerificationToken','rls_email_verif_update')
        )), ''), 'UTF8')), 'hex') INTO v_post_digest;
  IF v_post_digest <> v_pre_digest THEN RAISE EXCEPTION 'POSTFLIGHT_225_POLICIES_DRIFT'; END IF;

  -- 4. Untouched 10 security_internal SECURITY DEFINER functions digest
  SELECT digest INTO v_pre_digest FROM pg_temp._pre_digests WHERE key = 'security_internal_10_fns';
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    COALESCE((SELECT pg_catalog.string_agg(
      p.oid::regprocedure::TEXT||'|'||pg_catalog.pg_get_userbyid(p.proowner)||'|'||p.prosecdef||'|'||COALESCE(p.proconfig::TEXT,'')||'|'||COALESCE(p.proacl::TEXT,'NULL')||'|'||pg_catalog.pg_get_functiondef(p.oid),
      E'\n' ORDER BY p.oid::regprocedure::TEXT)
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'security_internal'
        AND p.proname IN (
          'bind_nonce_to_tx','app_set_verified_actor','app_context_is_valid','app_target_student_ids',
          'app_has_course_entitlement','app_has_package_entitlement','purge_expired_context_nonces',
          'upsert_context_signing_key','deactivate_context_signing_key','app_module_has_public_free_preview'
        )), ''), 'UTF8')), 'hex') INTO v_post_digest;
  IF v_post_digest <> v_pre_digest THEN RAISE EXCEPTION 'POSTFLIGHT_SECURITY_INTERNAL_10FNS_DRIFT'; END IF;

  -- 5. Untouched newtoz_security_owner baseline
  SELECT digest INTO v_pre_digest FROM pg_temp._pre_digests WHERE key = 'sec_owner_baseline';
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    (SELECT rolname||'|'||rolsuper||'|'||rolinherit||'|'||rolcreaterole||'|'||rolcreatedb||'|'||rolcanlogin||'|'||rolreplication||'|'||rolbypassrls
     FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_security_owner')
    || E'\n--MEM--\n' ||
    COALESCE((SELECT pg_catalog.string_agg(pg_catalog.pg_get_userbyid(m.roleid)||'|'||pg_catalog.pg_get_userbyid(m.member)||'|'||m.admin_option||'|'||m.inherit_option||'|'||m.set_option, E'\n' ORDER BY 1)
      FROM pg_catalog.pg_auth_members m
      WHERE m.roleid = 'newtoz_security_owner'::regrole OR m.member = 'newtoz_security_owner'::regrole), '')
    || E'\n--DEFACL--\n' ||
    COALESCE((SELECT pg_catalog.string_agg(COALESCE(n.nspname,'<GLOBAL>')||'|'||d.defaclobjtype::TEXT||'|'||d.defaclacl::TEXT, E'\n' ORDER BY 1)
      FROM pg_catalog.pg_default_acl d LEFT JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace
      WHERE d.defaclrole = 'newtoz_security_owner'::regrole), '')
    || E'\n--NS--\n' ||
    COALESCE((SELECT pg_catalog.string_agg(n.nspname, E'\n' ORDER BY n.nspname)
      FROM pg_catalog.pg_namespace n WHERE n.nspowner = 'newtoz_security_owner'::regrole), ''),
    'UTF8')), 'hex') INTO v_post_digest;
  IF v_post_digest <> v_pre_digest THEN RAISE EXCEPTION 'POSTFLIGHT_SEC_OWNER_DRIFT'; END IF;

  -- 6. C5-A exact 4 global pg_default_acl rows (defaclnamespace = 0, defaclobjtype = 'f', 0 PUBLIC)
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_default_acl d
  JOIN pg_catalog.pg_roles r ON r.oid = d.defaclrole
  WHERE r.rolname IN ('newtoz_auth_reg_owner','newtoz_auth_login_owner','newtoz_auth_session_owner','newtoz_auth_token_owner')
    AND d.defaclnamespace = 0 AND d.defaclobjtype = 'f'
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(d.defaclacl) a WHERE a.grantee = 0)
    AND EXISTS (SELECT 1 FROM pg_catalog.aclexplode(d.defaclacl) a WHERE a.grantee = d.defaclrole AND a.privilege_type = 'EXECUTE' AND a.is_grantable = FALSE);
  IF v_cnt <> 4 THEN RAISE EXCEPTION 'POSTFLIGHT_C5A_DEFACL_FAIL: expected 4 global rows, got %', v_cnt; END IF;

  -- 7. Effective isolation of newtoz_auth_role (public & security_internal = FALSE; 0 memberships; exact 7 fns)
  IF pg_catalog.has_schema_privilege('newtoz_auth_role', 'public', 'USAGE')
     OR pg_catalog.has_schema_privilege('newtoz_auth_role', 'public', 'CREATE')
     OR pg_catalog.has_schema_privilege('newtoz_auth_role', 'security_internal', 'USAGE')
     OR pg_catalog.has_schema_privilege('newtoz_auth_role', 'security_internal', 'CREATE')
     OR NOT pg_catalog.has_schema_privilege('newtoz_auth_role', 'auth_internal', 'USAGE')
     OR pg_catalog.has_schema_privilege('newtoz_auth_role', 'auth_internal', 'CREATE') THEN
    RAISE EXCEPTION 'POSTFLIGHT_AUTH_ROLE_SCHEMA_FAIL';
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM pg_catalog.pg_auth_members
  WHERE member = 'newtoz_auth_role'::regrole OR roleid = 'newtoz_auth_role'::regrole OR grantor = 'newtoz_auth_role'::regrole;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'POSTFLIGHT_AUTH_ROLE_MEMBERSHIP_FAIL: %', v_cnt; END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'auth_internal' AND pg_catalog.has_function_privilege('newtoz_auth_role', p.oid, 'EXECUTE');
  IF v_cnt <> 7 THEN RAISE EXCEPTION 'POSTFLIGHT_AUTH_ROLE_FN_COUNT_FAIL: expected 7, got %', v_cnt; END IF;

  -- 8. Existing 8 roles retain USAGE on public
  FOREACH v_role IN ARRAY ARRAY[
    'newtoz_user_role','newtoz_broker_role','newtoz_admin_role','newtoz_superadmin_role',
    'newtoz_worker_role','newtoz_security_owner','newtoz_key_rotator','newtoz_migrator'
  ] LOOP
    IF NOT pg_catalog.has_schema_privilege(v_role, 'public', 'USAGE') THEN
      RAISE EXCEPTION 'POSTFLIGHT_EXISTING_ROLE_REGRESSION: % lost public USAGE', v_role;
    END IF;
  END LOOP;

  -- 9. T171 all non-system schemas CREATE check (4 roles x schema_count; 0 PUBLIC CREATE)
  SELECT COUNT(*) INTO v_schema_cnt
  FROM pg_catalog.pg_namespace n
  WHERE pg_catalog.left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema';
  IF v_schema_cnt < 3 THEN RAISE EXCEPTION 'POSTFLIGHT_T171_SCHEMA_CNT_FAIL: %', v_schema_cnt; END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_namespace n
  WHERE pg_catalog.left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema'
    AND pg_catalog.has_schema_privilege('public', n.oid, 'CREATE');
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'POSTFLIGHT_T171_PUBLIC_CREATE_FAIL: %', v_cnt; END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_roles r
  CROSS JOIN pg_catalog.pg_namespace n
  WHERE r.rolname IN ('newtoz_auth_reg_owner','newtoz_auth_login_owner','newtoz_auth_session_owner','newtoz_auth_token_owner')
    AND pg_catalog.left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema'
    AND pg_catalog.has_schema_privilege(r.oid, n.oid, 'CREATE')
    AND NOT (r.rolname = 'newtoz_auth_reg_owner' AND n.nspname = 'auth_internal');
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'POSTFLIGHT_T171_UNEXPECTED_AUTH_OWNER_CREATE: %', v_cnt; END IF;
END
$$;

COMMIT;
