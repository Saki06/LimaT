-- ============================================================================
-- Newtoz LMS — Phase 3.1 (C6-B Hardening): Rollback Script for Migration 000005
-- Restores exact original newtoz_security_owner -> newtoz_migrator membership:
--   WITH INHERIT TRUE, SET TRUE, ADMIN FALSE GRANTED BY <orig_grantor>
--
-- Required psql variable:
--   -v orig_grantor=<exact original grantor role name from pre-000005 snapshot>
--
-- Strict LIFO Rollback Order:
--   rollback-000005.sql MUST be executed BEFORE rollback-000004.sql.
-- ============================================================================

\if :{?orig_grantor}
\else
  \echo 'ROLLBACK_000005_ERROR: required psql variable orig_grantor was not supplied'
  \quit 1
\endif

BEGIN;

SELECT pg_catalog.set_config('migration._m000005_orig_grantor', :'orig_grantor', TRUE);

-- ----------------------------------------------------------------------------
-- R1. Mandatory Fail-Closed Preflight & Strict LIFO Order Check
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_orig_grantor       TEXT := NULLIF(pg_catalog.current_setting('migration._m000005_orig_grantor', TRUE), '');
  v_grantor_oid        OID;
  v_cnt                INTEGER;
  v_exec_is_super      BOOLEAN;
  v_has_direct_admin   BOOLEAN;
  v_can_act_as_grantor BOOLEAN;
BEGIN
  -- Cooperating transaction-scoped advisory lock (coordinates cooperating 000005/rollback runs;
  -- NOTE: does NOT prevent arbitrary external GRANT/REVOKE DDL, so R3 rechecks all membership rows)
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('newtoz_c6b_sec_owner_membership', 0)
  );

  IF current_user <> session_user THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_UNEXPECTED_SET_ROLE: current_user (%) <> session_user (%)',
      current_user, session_user USING ERRCODE = '42501';
  END IF;

  IF v_orig_grantor IS NULL THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_EMPTY_ORIG_GRANTOR';
  END IF;

  SELECT oid INTO v_grantor_oid
  FROM pg_catalog.pg_roles
  WHERE rolname = v_orig_grantor;
  IF v_grantor_oid IS NULL THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_GRANTOR_NOT_FOUND: %', v_orig_grantor;
  END IF;

  -- Enforce strict LIFO order: 000004 must still be applied (auth_internal owned by newtoz_auth_reg_owner)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_namespace
    WHERE nspname = 'auth_internal'
      AND pg_catalog.pg_get_userbyid(nspowner) = 'newtoz_auth_reg_owner'
  ) THEN
    RAISE EXCEPTION 'ROLLBACK_LIFO_VIOLATION: auth_internal missing or wrong owner; rollback-000005 must run before rollback-000004';
  END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
    AND c.relrowsecurity AND c.relforcerowsecurity;
  IF v_cnt <> 60 THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_FORCE_RLS_FAIL: expected 60, got %', v_cnt;
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM pg_catalog.pg_policies WHERE schemaname = 'public';
  IF v_cnt <> 254 THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_RLS_COUNT_FAIL: expected 254, got %', v_cnt;
  END IF;

  -- Verify target roles exist with exact expected attributes
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'newtoz_security_owner'
      AND rolsuper IS FALSE AND rolinherit IS FALSE AND rolcreaterole IS FALSE
      AND rolcreatedb IS FALSE AND rolcanlogin IS FALSE AND rolreplication IS FALSE AND rolbypassrls IS FALSE
  ) THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_SEC_OWNER_ATTR_MISMATCH';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'newtoz_migrator'
      AND rolsuper IS FALSE AND rolinherit IS TRUE AND rolcreaterole IS FALSE
      AND rolcreatedb IS FALSE AND rolcanlogin IS TRUE AND rolreplication IS FALSE AND rolbypassrls IS FALSE
  ) THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_MIGRATOR_ATTR_MISMATCH';
  END IF;

  -- Verify membership is currently absent (0 rows)
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_auth_members
  WHERE roleid = 'newtoz_security_owner'::regrole
    AND member = 'newtoz_migrator'::regrole;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_MEMBERSHIP_ALREADY_EXISTS: % rows found', v_cnt;
  END IF;

  -- Strict PostgreSQL 17 executor authority check (NO transitive ADMIN OPTION assumption)
  SELECT r.rolsuper INTO v_exec_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = current_user;

  IF v_exec_is_super IS NOT TRUE THEN
    SELECT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_auth_members m
      WHERE m.roleid = 'newtoz_security_owner'::regrole
        AND m.member = current_user::regrole
        AND m.admin_option IS TRUE
    ) INTO v_has_direct_admin;

    v_can_act_as_grantor := (
      current_user::regrole = v_grantor_oid
      OR pg_catalog.pg_has_role(current_user, v_grantor_oid, 'SET')
    );

    IF v_has_direct_admin IS NOT TRUE OR v_can_act_as_grantor IS NOT TRUE THEN
      RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_INSUFFICIENT_AUTHORITY: executor=% lacks direct ADMIN OPTION (%) or GRANTED BY authority (%) for grantor=%',
        current_user, v_has_direct_admin, v_can_act_as_grantor, v_orig_grantor
        USING ERRCODE = '42501';
    END IF;
  END IF;
END
$$;

-- ----------------------------------------------------------------------------
-- R2. Restore Exact Original Membership & Explicit Options
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_orig_grantor TEXT := NULLIF(pg_catalog.current_setting('migration._m000005_orig_grantor', TRUE), '');
BEGIN
  EXECUTE format(
    'GRANT newtoz_security_owner TO newtoz_migrator WITH INHERIT TRUE, SET TRUE, ADMIN FALSE GRANTED BY %I',
    v_orig_grantor
  );
END
$$;

-- ----------------------------------------------------------------------------
-- R3. Fail-Closed Postflight Verification of Restored Catalog Row
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_orig_grantor TEXT := NULLIF(pg_catalog.current_setting('migration._m000005_orig_grantor', TRUE), '');
  v_cnt          INTEGER;
BEGIN
  -- Verify total membership row count for (newtoz_security_owner, newtoz_migrator) equals exactly 1
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_auth_members m
  WHERE m.roleid = 'newtoz_security_owner'::regrole
    AND m.member = 'newtoz_migrator'::regrole;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_TOTAL_ROW_MISMATCH: expected total 1 row, got %', v_cnt;
  END IF;

  -- Verify exact matching restored row count equals exactly 1
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_auth_members m
  WHERE m.roleid = 'newtoz_security_owner'::regrole
    AND m.member = 'newtoz_migrator'::regrole
    AND pg_catalog.pg_get_userbyid(m.grantor) = v_orig_grantor
    AND m.admin_option IS FALSE
    AND m.inherit_option IS TRUE
    AND m.set_option IS TRUE;

  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_EXACT_ROW_MISMATCH: expected 1 exact restored row for grantor=%, got %',
      v_orig_grantor, v_cnt;
  END IF;

  -- Verify zero unexpected membership rows on newtoz_security_owner
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_auth_members m
  WHERE m.roleid = 'newtoz_security_owner'::regrole
    AND NOT (m.member = 'newtoz_migrator'::regrole AND pg_catalog.pg_get_userbyid(m.grantor) = v_orig_grantor)
    AND NOT (m.grantor = 10::oid AND m.admin_option IS TRUE AND m.inherit_option IS FALSE AND m.set_option IS FALSE);
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_UNEXPECTED_SEC_OWNER_MEMBERSHIPS: % unexpected rows found', v_cnt;
  END IF;

  IF pg_catalog.pg_has_role('newtoz_migrator', 'newtoz_security_owner', 'MEMBER') IS NOT TRUE
     OR pg_catalog.pg_has_role('newtoz_migrator', 'newtoz_security_owner', 'USAGE') IS NOT TRUE
     OR pg_catalog.pg_has_role('newtoz_migrator', 'newtoz_security_owner', 'SET') IS NOT TRUE THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_EFFECTIVE_ROLE_FAIL';
  END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
    AND c.relrowsecurity AND c.relforcerowsecurity;
  IF v_cnt <> 60 THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_FORCE_RLS_FAIL: expected 60, got %', v_cnt;
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM pg_catalog.pg_policies WHERE schemaname = 'public';
  IF v_cnt <> 254 THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_RLS_COUNT_FAIL: expected 254, got %', v_cnt;
  END IF;
END
$$;

COMMIT;
