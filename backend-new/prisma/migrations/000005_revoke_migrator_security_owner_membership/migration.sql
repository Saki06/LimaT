-- ============================================================================
-- Newtoz LMS — Phase 3.1 (C6-B Hardening): Migration 000005
-- Revoke newtoz_security_owner membership from newtoz_migrator
--
-- Approved Decisions & Invariants:
--   - C6-B: Revoke 000002 L200 membership (newtoz_security_owner -> newtoz_migrator)
--   - Fail-closed preflight verifying 000004 baseline (60 FORCE RLS, 254 policies)
--   - Strict PostgreSQL 17 executor authority check (NO transitive ADMIN OPTION)
--   - Exact GRANTED BY revocation using live pg_auth_members grantor
--   - Zero changes to migrations 000001-000004, role attributes, owned objects,
--     SECURITY DEFINER functions, or the 254 public RLS policies
--   - Strict LIFO rollback order: rollback-000005.sql BEFORE rollback-000004.sql
-- ============================================================================

BEGIN;

-- ============================================================================
-- SECTION 1: MANDATORY FAIL-CLOSED PREFLIGHT & PRE-STATE SNAPSHOT
-- ============================================================================

CREATE TEMP TABLE pg_temp._m000005_state (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) ON COMMIT DROP;

DO $$
DECLARE
  v_cnt               INTEGER;
  v_exec_is_super     BOOLEAN;
  v_has_direct_admin  BOOLEAN;
  v_can_act_as_grantor BOOLEAN;
  v_grantor_oid       OID;
  v_grantor_name      TEXT;
  v_admin_opt         BOOLEAN;
  v_inherit_opt       BOOLEAN;
  v_set_opt           BOOLEAN;
  v_unexpected_cnt    INTEGER;
  v_policies_digest   TEXT;
  v_sec_owner_digest  TEXT;
  v_other_mem_digest  TEXT;
  v_role              TEXT;
BEGIN
  -- 1.0 Cooperating transaction-scoped advisory lock (serializes cooperating 000005/rollback runs;
  --     NOTE: PostgreSQL advisory locks do NOT block arbitrary external GRANT/REVOKE DDL,
  --     so Section 3 postflight independently re-verifies all unexpected membership rows)
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('newtoz_c6b_sec_owner_membership', 0)
  );

  -- 1.1 Require Stage-1 identity (no accidental SET ROLE active)
  IF current_user <> session_user THEN
    RAISE EXCEPTION 'PREFLIGHT_UNEXPECTED_SET_ROLE: current_user (%) <> session_user (%)',
      current_user, session_user USING ERRCODE = '42501';
  END IF;

  -- 1.2 Verify migration 000004 is applied: auth_internal schema + owner
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_namespace
  WHERE nspname = 'auth_internal'
    AND pg_catalog.pg_get_userbyid(nspowner) = 'newtoz_auth_reg_owner';
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'PREFLIGHT_000004_MISSING: auth_internal schema not owned by newtoz_auth_reg_owner';
  END IF;

  -- 1.3 Verify all 13 expected application, security, and auth roles exist
  FOREACH v_role IN ARRAY ARRAY[
    'newtoz_user_role', 'newtoz_broker_role', 'newtoz_admin_role', 'newtoz_superadmin_role',
    'newtoz_worker_role', 'newtoz_security_owner', 'newtoz_key_rotator', 'newtoz_migrator',
    'newtoz_auth_role', 'newtoz_auth_reg_owner', 'newtoz_auth_login_owner',
    'newtoz_auth_session_owner', 'newtoz_auth_token_owner'
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = v_role) THEN
      RAISE EXCEPTION 'PREFLIGHT_MISSING_ROLE: %', v_role;
    END IF;
  END LOOP;

  -- 1.4 Verify 60/60 public base tables have ENABLE + FORCE RLS
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT c.relispartition
    AND c.relrowsecurity
    AND c.relforcerowsecurity;
  IF v_cnt <> 60 THEN
    RAISE EXCEPTION 'PREFLIGHT_FORCE_RLS_FAIL: expected 60, got %', v_cnt;
  END IF;

  -- 1.5 Verify exact 254 public RLS policies (245 baseline + 9 *_auth_owner leaf policies)
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public';
  IF v_cnt <> 254 THEN
    RAISE EXCEPTION 'PREFLIGHT_RLS_COUNT_FAIL: expected 254, got %', v_cnt;
  END IF;

  -- 1.6 Verify newtoz_security_owner and newtoz_migrator attributes
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_roles
  WHERE rolname = 'newtoz_security_owner'
    AND rolsuper IS FALSE
    AND rolinherit IS FALSE
    AND rolcreaterole IS FALSE
    AND rolcreatedb IS FALSE
    AND rolcanlogin IS FALSE
    AND rolreplication IS FALSE
    AND rolbypassrls IS FALSE;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'PREFLIGHT_SEC_OWNER_ATTR_MISMATCH';
  END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_roles
  WHERE rolname = 'newtoz_migrator'
    AND rolsuper IS FALSE
    AND rolinherit IS TRUE
    AND rolcreaterole IS FALSE
    AND rolcreatedb IS FALSE
    AND rolcanlogin IS TRUE
    AND rolreplication IS FALSE
    AND rolbypassrls IS FALSE;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'PREFLIGHT_MIGRATOR_ATTR_MISMATCH';
  END IF;

  -- 1.7 Inspect exact pg_auth_members row for newtoz_security_owner -> newtoz_migrator
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_auth_members
  WHERE roleid = 'newtoz_security_owner'::regrole
    AND member = 'newtoz_migrator'::regrole;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'PREFLIGHT_MEMBERSHIP_COUNT_FAIL: expected exactly 1 row for (newtoz_security_owner, newtoz_migrator), got %', v_cnt;
  END IF;

  SELECT m.grantor, pg_catalog.pg_get_userbyid(m.grantor), m.admin_option, m.inherit_option, m.set_option
  INTO v_grantor_oid, v_grantor_name, v_admin_opt, v_inherit_opt, v_set_opt
  FROM pg_catalog.pg_auth_members m
  WHERE m.roleid = 'newtoz_security_owner'::regrole
    AND m.member = 'newtoz_migrator'::regrole;

  IF v_grantor_oid IS NULL OR v_grantor_name IS NULL THEN
    RAISE EXCEPTION 'PREFLIGHT_GRANTOR_UNRESOLVED';
  END IF;

  IF v_admin_opt IS NOT FALSE OR v_inherit_opt IS NOT TRUE OR v_set_opt IS NOT TRUE THEN
    RAISE EXCEPTION 'PREFLIGHT_UNEXPECTED_MEMBERSHIP_OPTIONS: admin=%, inherit=%, set=% (expected f,t,t)',
      v_admin_opt, v_inherit_opt, v_set_opt;
  END IF;

  -- Fail closed if any unexpected membership row exists for newtoz_security_owner
  -- (Permits ONLY the target row being revoked and, on non-superuser CREATEROLE / RDS,
  --  PG 17 automatic creator ADMIN rows: grantor=10, admin=t, inherit=f, set=f)
  SELECT COUNT(*) INTO v_unexpected_cnt
  FROM pg_catalog.pg_auth_members m
  WHERE m.roleid = 'newtoz_security_owner'::regrole
    AND NOT (m.member = 'newtoz_migrator'::regrole AND m.grantor = v_grantor_oid)
    AND NOT (m.grantor = 10::oid AND m.admin_option IS TRUE AND m.inherit_option IS FALSE AND m.set_option IS FALSE);
  IF v_unexpected_cnt <> 0 THEN
    RAISE EXCEPTION 'PREFLIGHT_UNEXPECTED_SEC_OWNER_MEMBERSHIPS: % unexpected rows found', v_unexpected_cnt;
  END IF;

  -- 1.8 Strict PostgreSQL 17 executor authority verification
  --     (Does NOT assume transitive ADMIN OPTION!)
  SELECT r.rolsuper INTO v_exec_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = current_user;

  IF v_exec_is_super IS NOT TRUE THEN
    -- Non-superuser (e.g. AWS RDS PG 17): require DIRECT admin_option=TRUE on newtoz_security_owner
    SELECT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_auth_members m
      WHERE m.roleid = 'newtoz_security_owner'::regrole
        AND m.member = current_user::regrole
        AND m.admin_option IS TRUE
    ) INTO v_has_direct_admin;

    -- AND require direct grantor identity or SET privilege on original grantor for GRANTED BY
    v_can_act_as_grantor := (
      current_user::regrole = v_grantor_oid
      OR pg_catalog.pg_has_role(current_user, v_grantor_oid, 'SET')
    );

    IF v_has_direct_admin IS NOT TRUE OR v_can_act_as_grantor IS NOT TRUE THEN
      RAISE EXCEPTION 'PREFLIGHT_INSUFFICIENT_AUTHORITY: executor=% lacks direct ADMIN OPTION (%) or GRANTED BY authority (%) for grantor=%',
        current_user, v_has_direct_admin, v_can_act_as_grantor, v_grantor_name
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 1.9 Capture pre-revocation digests for postflight invariance checks
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    COALESCE((
      SELECT pg_catalog.string_agg(
        tablename||'|'||policyname||'|'||permissive||'|'||cmd||'|'||roles::TEXT||'|'||COALESCE(qual,'')||'|'||COALESCE(with_check,''),
        E'\n' ORDER BY tablename, policyname
      )
      FROM pg_catalog.pg_policies
      WHERE schemaname = 'public'
    ), ''), 'UTF8')), 'hex')
  INTO v_policies_digest;

  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    (SELECT rolname||'|'||rolsuper||'|'||rolinherit||'|'||rolcreaterole||'|'||rolcreatedb||'|'||rolcanlogin||'|'||rolreplication||'|'||rolbypassrls
     FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_security_owner')
    || E'\n--NS--\n' ||
    COALESCE((SELECT pg_catalog.string_agg(n.nspname, E'\n' ORDER BY n.nspname)
      FROM pg_catalog.pg_namespace n WHERE n.nspowner = 'newtoz_security_owner'::regrole), '')
    || E'\n--REL--\n' ||
    COALESCE((SELECT pg_catalog.string_agg(n.nspname||'.'||c.relname||'|'||c.relkind::TEXT, E'\n' ORDER BY n.nspname, c.relname)
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relowner = 'newtoz_security_owner'::regrole), '')
    || E'\n--FN--\n' ||
    COALESCE((SELECT pg_catalog.string_agg(
      p.oid::regprocedure::TEXT||'|'||p.prosecdef::TEXT||'|'||COALESCE(p.proconfig::TEXT,'')||'|'||COALESCE(p.proacl::TEXT,'NULL'),
      E'\n' ORDER BY p.oid::regprocedure::TEXT)
      FROM pg_catalog.pg_proc p WHERE p.proowner = 'newtoz_security_owner'::regrole), ''),
    'UTF8')), 'hex')
  INTO v_sec_owner_digest;

  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    COALESCE((
      SELECT pg_catalog.string_agg(
        pg_catalog.pg_get_userbyid(m.roleid)||'|'||pg_catalog.pg_get_userbyid(m.member)||'|'||pg_catalog.pg_get_userbyid(m.grantor)||'|'||m.admin_option||'|'||m.inherit_option||'|'||m.set_option,
        E'\n' ORDER BY pg_catalog.pg_get_userbyid(m.roleid), pg_catalog.pg_get_userbyid(m.grantor)
      )
      FROM pg_catalog.pg_auth_members m
      WHERE m.member = 'newtoz_migrator'::regrole
        AND m.roleid <> 'newtoz_security_owner'::regrole
    ), ''), 'UTF8')), 'hex')
  INTO v_other_mem_digest;

  INSERT INTO pg_temp._m000005_state (key, value) VALUES
    ('orig_grantor_name',   v_grantor_name),
    ('public_254_policies', v_policies_digest),
    ('sec_owner_invariants', v_sec_owner_digest),
    ('migrator_other_mems', v_other_mem_digest);
END
$$;

-- ============================================================================
-- SECTION 2: EXACT GRANTED-BY MEMBERSHIP REVOCATION
-- ============================================================================

DO $$
DECLARE
  v_grantor_name TEXT;
BEGIN
  SELECT value INTO STRICT v_grantor_name
  FROM pg_temp._m000005_state
  WHERE key = 'orig_grantor_name';

  EXECUTE format(
    'REVOKE newtoz_security_owner FROM newtoz_migrator GRANTED BY %I',
    v_grantor_name
  );
END
$$;

-- ============================================================================
-- SECTION 3: MANDATORY FAIL-CLOSED POSTFLIGHT VERIFICATION
-- ============================================================================

DO $$
DECLARE
  v_cnt               INTEGER;
  v_pre_digest        TEXT;
  v_post_digest       TEXT;
BEGIN
  -- 3.1 Verify zero remaining membership rows for (newtoz_security_owner, newtoz_migrator)
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_auth_members
  WHERE roleid = 'newtoz_security_owner'::regrole
    AND member = 'newtoz_migrator'::regrole;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'POSTFLIGHT_REVOCATION_INCOMPLETE: % membership rows remain', v_cnt;
  END IF;

  -- 3.1b Re-verify zero unexpected membership rows on newtoz_security_owner
  --      (guards against concurrent external GRANT during execution; permits only PG 17 automatic creator ADMIN rows)
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_auth_members m
  WHERE m.roleid = 'newtoz_security_owner'::regrole
    AND NOT (m.grantor = 10::oid AND m.admin_option IS TRUE AND m.inherit_option IS FALSE AND m.set_option IS FALSE);
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'POSTFLIGHT_UNEXPECTED_SEC_OWNER_MEMBERSHIPS: % unexpected rows found', v_cnt;
  END IF;

  -- 3.2 Verify MEMBER, USAGE, and SET are all FALSE for newtoz_migrator -> newtoz_security_owner
  IF pg_catalog.pg_has_role('newtoz_migrator', 'newtoz_security_owner', 'MEMBER') IS NOT FALSE
     OR pg_catalog.pg_has_role('newtoz_migrator', 'newtoz_security_owner', 'USAGE') IS NOT FALSE
     OR pg_catalog.pg_has_role('newtoz_migrator', 'newtoz_security_owner', 'SET') IS NOT FALSE THEN
    RAISE EXCEPTION 'POSTFLIGHT_EFFECTIVE_ROLE_ACCESS_REMAINS';
  END IF;

  -- 3.3 Verify 60/60 FORCE RLS + 254 public RLS policies unchanged
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT c.relispartition
    AND c.relrowsecurity
    AND c.relforcerowsecurity;
  IF v_cnt <> 60 THEN
    RAISE EXCEPTION 'POSTFLIGHT_FORCE_RLS_FAIL: expected 60, got %', v_cnt;
  END IF;

  SELECT value INTO STRICT v_pre_digest FROM pg_temp._m000005_state WHERE key = 'public_254_policies';
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    COALESCE((
      SELECT pg_catalog.string_agg(
        tablename||'|'||policyname||'|'||permissive||'|'||cmd||'|'||roles::TEXT||'|'||COALESCE(qual,'')||'|'||COALESCE(with_check,''),
        E'\n' ORDER BY tablename, policyname
      )
      FROM pg_catalog.pg_policies
      WHERE schemaname = 'public'
    ), ''), 'UTF8')), 'hex')
  INTO v_post_digest;
  IF v_post_digest <> v_pre_digest THEN
    RAISE EXCEPTION 'POSTFLIGHT_PUBLIC_POLICIES_DRIFT';
  END IF;

  -- 3.4 Verify newtoz_security_owner role attributes, owned objects, and functions unchanged
  SELECT value INTO STRICT v_pre_digest FROM pg_temp._m000005_state WHERE key = 'sec_owner_invariants';
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    (SELECT rolname||'|'||rolsuper||'|'||rolinherit||'|'||rolcreaterole||'|'||rolcreatedb||'|'||rolcanlogin||'|'||rolreplication||'|'||rolbypassrls
     FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_security_owner')
    || E'\n--NS--\n' ||
    COALESCE((SELECT pg_catalog.string_agg(n.nspname, E'\n' ORDER BY n.nspname)
      FROM pg_catalog.pg_namespace n WHERE n.nspowner = 'newtoz_security_owner'::regrole), '')
    || E'\n--REL--\n' ||
    COALESCE((SELECT pg_catalog.string_agg(n.nspname||'.'||c.relname||'|'||c.relkind::TEXT, E'\n' ORDER BY n.nspname, c.relname)
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relowner = 'newtoz_security_owner'::regrole), '')
    || E'\n--FN--\n' ||
    COALESCE((SELECT pg_catalog.string_agg(
      p.oid::regprocedure::TEXT||'|'||p.prosecdef::TEXT||'|'||COALESCE(p.proconfig::TEXT,'')||'|'||COALESCE(p.proacl::TEXT,'NULL'),
      E'\n' ORDER BY p.oid::regprocedure::TEXT)
      FROM pg_catalog.pg_proc p WHERE p.proowner = 'newtoz_security_owner'::regrole), ''),
    'UTF8')), 'hex')
  INTO v_post_digest;
  IF v_post_digest <> v_pre_digest THEN
    RAISE EXCEPTION 'POSTFLIGHT_SEC_OWNER_INVARIANTS_DRIFT';
  END IF;

  -- 3.5 Verify newtoz_migrator's other memberships (4 auth_owner roles) unchanged
  SELECT value INTO STRICT v_pre_digest FROM pg_temp._m000005_state WHERE key = 'migrator_other_mems';
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    COALESCE((
      SELECT pg_catalog.string_agg(
        pg_catalog.pg_get_userbyid(m.roleid)||'|'||pg_catalog.pg_get_userbyid(m.member)||'|'||pg_catalog.pg_get_userbyid(m.grantor)||'|'||m.admin_option||'|'||m.inherit_option||'|'||m.set_option,
        E'\n' ORDER BY pg_catalog.pg_get_userbyid(m.roleid), pg_catalog.pg_get_userbyid(m.grantor)
      )
      FROM pg_catalog.pg_auth_members m
      WHERE m.member = 'newtoz_migrator'::regrole
        AND m.roleid <> 'newtoz_security_owner'::regrole
    ), ''), 'UTF8')), 'hex')
  INTO v_post_digest;
  IF v_post_digest <> v_pre_digest THEN
    RAISE EXCEPTION 'POSTFLIGHT_MIGRATOR_OTHER_MEMBERSHIPS_DRIFT';
  END IF;
END
$$;

COMMIT;
