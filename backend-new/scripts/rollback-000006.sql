-- ============================================================================
-- Newtoz LMS — Phase A.6 DB Remediation: Rollback Script for Migration 000006
-- Exact inverse of 000006_fix_outbox_cleanup_rls_and_cascade_fk:
--   1. DROP POLICY rls_outbox_update_cleanup ON auth_internal.challenge_delivery_outbox
--   2. REVOKE SELECT (challenge_id) ON auth_internal.challenge_delivery_outbox
--      FROM newtoz_auth_reg_owner
--
-- No CASCADE. Restores the exact post-000005 catalog state.
-- Strict LIFO Rollback Order:
--   rollback-000006.sql MUST be executed BEFORE rollback-000005.sql and rollback-000004.sql.
-- ============================================================================

BEGIN;

CREATE TEMP TABLE pg_temp._r000006_state (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) ON COMMIT DROP;

-- ----------------------------------------------------------------------------
-- R1. Mandatory Fail-Closed Preflight & Strict LIFO Order Check
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_cnt                   INTEGER;
  v_exec_is_super         BOOLEAN;
  v_select_cols           TEXT[];
  v_public_pol_digest     TEXT;
  v_other_grants_digest   TEXT;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('newtoz_m000006_outbox_cleanup_rls', 0)
  );

  IF current_user <> session_user THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_UNEXPECTED_SET_ROLE: current_user (%) <> session_user (%)',
      current_user, session_user USING ERRCODE = '42501';
  END IF;

  SELECT r.rolsuper INTO v_exec_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = current_user;

  IF v_exec_is_super IS NOT TRUE
     AND NOT pg_catalog.pg_has_role(current_user, 'newtoz_auth_reg_owner', 'SET') THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_NO_OWNER_SET_ROLE: executor % cannot SET ROLE newtoz_auth_reg_owner',
      current_user USING ERRCODE = '42501';
  END IF;

  -- Strict LIFO check: 000004 and 000005 must still be applied
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_namespace
    WHERE nspname = 'auth_internal'
      AND pg_catalog.pg_get_userbyid(nspowner) = 'newtoz_auth_reg_owner'
  ) THEN
    RAISE EXCEPTION 'ROLLBACK_LIFO_VIOLATION: auth_internal missing or wrong owner; rollback-000006 must run before rollback-000004';
  END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_auth_members
  WHERE roleid = 'newtoz_security_owner'::regrole
    AND member = 'newtoz_migrator'::regrole;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'ROLLBACK_LIFO_VIOLATION: 000005 appears already rolled back (expected 0 security_owner->migrator rows, got %)', v_cnt;
  END IF;

  -- Verify 000006 artifacts are currently present
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'auth_internal'
      AND tablename = 'challenge_delivery_outbox'
      AND policyname = 'rls_outbox_update_cleanup'
  ) THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_POLICY_MISSING: rls_outbox_update_cleanup not found';
  END IF;

  SELECT COALESCE(array_agg(a.attname::TEXT ORDER BY a.attname), ARRAY[]::TEXT[])
  INTO v_select_cols
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = 'auth_internal.challenge_delivery_outbox'::regclass
    AND a.attnum > 0
    AND NOT a.attisdropped
    AND pg_catalog.has_column_privilege('newtoz_auth_reg_owner', a.attrelid, a.attnum, 'SELECT');

  IF v_select_cols <> ARRAY['challenge_id', 'expires_at', 'id', 'state', 'updated_at'] THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_SELECT_COLS_MISMATCH: got %', v_select_cols;
  END IF;

  -- Snapshot 254 public policies and other roles' grants on challenge_delivery_outbox
  SELECT COUNT(*) INTO v_cnt FROM pg_catalog.pg_policies WHERE schemaname = 'public';
  IF v_cnt <> 254 THEN
    RAISE EXCEPTION 'ROLLBACK_PREFLIGHT_PUBLIC_RLS_COUNT_FAIL: expected 254, got %', v_cnt;
  END IF;

  SELECT pg_catalog.md5(pg_catalog.string_agg(
    schemaname || '|' || tablename || '|' || policyname || '|' || permissive || '|' ||
    array_to_string(roles, ',') || '|' || cmd || '|' ||
    COALESCE(qual, '<NULL>') || '|' || COALESCE(with_check, '<NULL>'),
    E'\n' ORDER BY tablename, policyname
  )) INTO v_public_pol_digest
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public';

  SELECT COALESCE(pg_catalog.md5(pg_catalog.string_agg(row_sig, E'\n' ORDER BY row_sig)), 'EMPTY')
  INTO v_other_grants_digest
  FROM (
    SELECT 'T|' || COALESCE(pg_catalog.pg_get_userbyid(x.grantee), 'PUBLIC') || '|' || x.privilege_type || '|' || x.is_grantable::TEXT AS row_sig
    FROM pg_catalog.pg_class c,
         LATERAL pg_catalog.aclexplode(COALESCE(c.relacl, ARRAY[]::aclitem[])) x
    WHERE c.oid = 'auth_internal.challenge_delivery_outbox'::regclass
      AND x.grantee <> 'newtoz_auth_reg_owner'::regrole
    UNION ALL
    SELECT 'C|' || a.attname || '|' || COALESCE(pg_catalog.pg_get_userbyid(x.grantee), 'PUBLIC') || '|' || x.privilege_type || '|' || x.is_grantable::TEXT AS row_sig
    FROM pg_catalog.pg_attribute a,
         LATERAL pg_catalog.aclexplode(COALESCE(a.attacl, ARRAY[]::aclitem[])) x
    WHERE a.attrelid = 'auth_internal.challenge_delivery_outbox'::regclass
      AND a.attnum > 0
      AND NOT a.attisdropped
      AND x.grantee <> 'newtoz_auth_reg_owner'::regrole
  ) s;

  INSERT INTO pg_temp._r000006_state(key, value) VALUES
    ('public_pol_digest', v_public_pol_digest),
    ('other_grants_digest', v_other_grants_digest);
END;
$$;

-- ----------------------------------------------------------------------------
-- R2. Exact Inverse DDL (AS TABLE OWNER newtoz_auth_reg_owner, NO CASCADE)
-- ----------------------------------------------------------------------------
SET LOCAL ROLE newtoz_auth_reg_owner;

DROP POLICY rls_outbox_update_cleanup ON auth_internal.challenge_delivery_outbox;

REVOKE SELECT (challenge_id)
  ON auth_internal.challenge_delivery_outbox FROM newtoz_auth_reg_owner;

RESET ROLE;

-- ----------------------------------------------------------------------------
-- R3. Mandatory Fail-Closed Postflight Verification (Exact Post-000005 State)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_cnt                   INTEGER;
  v_select_cols           TEXT[];
  v_update_cols           TEXT[];
  v_pre_public_pol_dig    TEXT;
  v_post_public_pol_dig   TEXT;
  v_pre_other_grants_dig  TEXT;
  v_post_other_grants_dig TEXT;
BEGIN
  SELECT value INTO v_pre_public_pol_dig FROM pg_temp._r000006_state WHERE key = 'public_pol_digest';
  SELECT value INTO v_pre_other_grants_dig FROM pg_temp._r000006_state WHERE key = 'other_grants_digest';

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'auth_internal'
      AND tablename = 'challenge_delivery_outbox'
      AND policyname = 'rls_outbox_update_cleanup'
  ) THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_POLICY_STILL_EXISTS';
  END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'auth_internal'
    AND tablename = 'challenge_delivery_outbox';
  IF v_cnt <> 5 THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_OUTBOX_POLICY_COUNT_FAIL: expected 5, got %', v_cnt;
  END IF;

  SELECT COALESCE(array_agg(a.attname::TEXT ORDER BY a.attname), ARRAY[]::TEXT[])
  INTO v_select_cols
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = 'auth_internal.challenge_delivery_outbox'::regclass
    AND a.attnum > 0
    AND NOT a.attisdropped
    AND pg_catalog.has_column_privilege('newtoz_auth_reg_owner', a.attrelid, a.attnum, 'SELECT');

  IF v_select_cols <> ARRAY['expires_at', 'id', 'state', 'updated_at'] THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_SELECT_COLS_MISMATCH: expected {expires_at,id,state,updated_at}, got %', v_select_cols;
  END IF;

  SELECT COALESCE(array_agg(a.attname::TEXT ORDER BY a.attname), ARRAY[]::TEXT[])
  INTO v_update_cols
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = 'auth_internal.challenge_delivery_outbox'::regclass
    AND a.attnum > 0
    AND NOT a.attisdropped
    AND pg_catalog.has_column_privilege('newtoz_auth_reg_owner', a.attrelid, a.attnum, 'UPDATE');

  IF v_update_cols <> ARRAY['updated_at'] THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_UPDATE_COLS_MISMATCH: expected {updated_at}, got %', v_update_cols;
  END IF;

  IF NOT pg_catalog.has_table_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'DELETE') THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_DELETE_PRIV_LOST';
  END IF;

  SELECT COALESCE(pg_catalog.md5(pg_catalog.string_agg(row_sig, E'\n' ORDER BY row_sig)), 'EMPTY')
  INTO v_post_other_grants_dig
  FROM (
    SELECT 'T|' || COALESCE(pg_catalog.pg_get_userbyid(x.grantee), 'PUBLIC') || '|' || x.privilege_type || '|' || x.is_grantable::TEXT AS row_sig
    FROM pg_catalog.pg_class c,
         LATERAL pg_catalog.aclexplode(COALESCE(c.relacl, ARRAY[]::aclitem[])) x
    WHERE c.oid = 'auth_internal.challenge_delivery_outbox'::regclass
      AND x.grantee <> 'newtoz_auth_reg_owner'::regrole
    UNION ALL
    SELECT 'C|' || a.attname || '|' || COALESCE(pg_catalog.pg_get_userbyid(x.grantee), 'PUBLIC') || '|' || x.privilege_type || '|' || x.is_grantable::TEXT AS row_sig
    FROM pg_catalog.pg_attribute a,
         LATERAL pg_catalog.aclexplode(COALESCE(a.attacl, ARRAY[]::aclitem[])) x
    WHERE a.attrelid = 'auth_internal.challenge_delivery_outbox'::regclass
      AND a.attnum > 0
      AND NOT a.attisdropped
      AND x.grantee <> 'newtoz_auth_reg_owner'::regrole
  ) s;

  IF v_post_other_grants_dig IS DISTINCT FROM v_pre_other_grants_dig THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_OTHER_ROLE_GRANTS_DRIFT';
  END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT c.relispartition
    AND c.relrowsecurity IS TRUE
    AND c.relforcerowsecurity IS TRUE;
  IF v_cnt <> 60 THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_PUBLIC_FORCE_RLS_FAIL: expected 60, got %', v_cnt;
  END IF;

  SELECT pg_catalog.md5(pg_catalog.string_agg(
    schemaname || '|' || tablename || '|' || policyname || '|' || permissive || '|' ||
    array_to_string(roles, ',') || '|' || cmd || '|' ||
    COALESCE(qual, '<NULL>') || '|' || COALESCE(with_check, '<NULL>'),
    E'\n' ORDER BY tablename, policyname
  )) INTO v_post_public_pol_dig
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public';

  IF v_post_public_pol_dig IS DISTINCT FROM v_pre_public_pol_dig THEN
    RAISE EXCEPTION 'ROLLBACK_POSTFLIGHT_PUBLIC_POLICIES_DRIFT';
  END IF;
END;
$$;

COMMIT;
