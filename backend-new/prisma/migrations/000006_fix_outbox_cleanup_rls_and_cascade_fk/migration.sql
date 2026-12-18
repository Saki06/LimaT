-- ============================================================================
-- Newtoz LMS — Phase A.6 DB Remediation: Migration 000006
-- Fix auth_internal.challenge_delivery_outbox cleanup RLS (Option 1A) and
-- ON DELETE CASCADE FK owner column privilege (Option 2A)
--
-- Approved Decisions & Invariants:
--   - Blocker 1 (Option 1A): Add rls_outbox_update_cleanup FOR UPDATE
--     TO newtoz_auth_reg_owner with exact cleanup USING predicate and
--     WITH CHECK (FALSE) so SELECT ... FOR UPDATE SKIP LOCKED succeeds while
--     actual UPDATE statements remain mathematically blocked.
--   - Blocker 2 (Option 2A): GRANT SELECT (challenge_id) ON
--     auth_internal.challenge_delivery_outbox TO newtoz_auth_reg_owner so
--     PostgreSQL RI_FKey_cascade_del succeeds on parent challenge deletion.
--   - Zero changes to migrations 000001-000005, public RLS policies (254),
--     60/60 FORCE RLS tables, role attributes, or other roles' grants.
--   - Strict LIFO rollback order: rollback-000006.sql BEFORE rollback-000005.sql.
-- ============================================================================

BEGIN;

-- ============================================================================
-- SECTION 1: MANDATORY FAIL-CLOSED PREFLIGHT & PRE-STATE SNAPSHOT
-- ============================================================================

CREATE TEMP TABLE pg_temp._m000006_state (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) ON COMMIT DROP;

DO $$
DECLARE
  v_cnt                   INTEGER;
  v_exec_is_super         BOOLEAN;
  v_select_cols           TEXT[];
  v_update_cols           TEXT[];
  v_select_cleanup_qual   TEXT;
  v_delete_cleanup_qual   TEXT;
  v_public_pol_digest     TEXT;
  v_other_grants_digest   TEXT;
  v_other_outbox_pol_dig  TEXT;
  v_role                  TEXT;
BEGIN
  -- 1.0 Cooperating transaction-scoped advisory lock
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('newtoz_m000006_outbox_cleanup_rls', 0)
  );

  -- 1.1 Require clean session identity (no accidental SET ROLE active)
  IF current_user <> session_user THEN
    RAISE EXCEPTION 'PREFLIGHT_UNEXPECTED_SET_ROLE: current_user (%) <> session_user (%)',
      current_user, session_user USING ERRCODE = '42501';
  END IF;

  -- 1.2 Verify executor authority to assume table owner newtoz_auth_reg_owner
  SELECT r.rolsuper INTO v_exec_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = current_user;

  IF v_exec_is_super IS NOT TRUE
     AND NOT pg_catalog.pg_has_role(current_user, 'newtoz_auth_reg_owner', 'SET') THEN
    RAISE EXCEPTION 'PREFLIGHT_NO_OWNER_SET_ROLE: executor % cannot SET ROLE newtoz_auth_reg_owner',
      current_user USING ERRCODE = '42501';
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

  -- 1.4 Verify exact newtoz_auth_reg_owner role attributes (NOLOGIN, NOBYPASSRLS, NOINHERIT)
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_roles
  WHERE rolname = 'newtoz_auth_reg_owner'
    AND rolsuper IS FALSE
    AND rolinherit IS FALSE
    AND rolcreaterole IS FALSE
    AND rolcreatedb IS FALSE
    AND rolcanlogin IS FALSE
    AND rolreplication IS FALSE
    AND rolbypassrls IS FALSE;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'PREFLIGHT_REG_OWNER_ATTR_MISMATCH';
  END IF;

  -- 1.5 Verify 000004 auth_internal schema + table ownership + FORCE RLS
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_namespace
    WHERE nspname = 'auth_internal'
      AND pg_catalog.pg_get_userbyid(nspowner) = 'newtoz_auth_reg_owner'
  ) THEN
    RAISE EXCEPTION 'PREFLIGHT_000004_MISSING: auth_internal schema missing or wrong owner';
  END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'auth_internal'
    AND c.relname IN ('challenge_delivery_outbox', 'pending_registration_challenges')
    AND c.relkind = 'r'
    AND pg_catalog.pg_get_userbyid(c.relowner) = 'newtoz_auth_reg_owner'
    AND c.relrowsecurity IS TRUE
    AND c.relforcerowsecurity IS TRUE;
  IF v_cnt <> 2 THEN
    RAISE EXCEPTION 'PREFLIGHT_AUTH_TABLES_MISMATCH: expected 2 FORCE RLS tables owned by newtoz_auth_reg_owner, got %', v_cnt;
  END IF;

  -- 1.6 Verify 000005 C6-B is applied (zero newtoz_security_owner -> newtoz_migrator memberships)
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_auth_members
  WHERE roleid = 'newtoz_security_owner'::regrole
    AND member = 'newtoz_migrator'::regrole;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'PREFLIGHT_000005_NOT_APPLIED: expected 0 security_owner->migrator rows, got %', v_cnt;
  END IF;

  -- 1.7 Verify 60/60 public base tables have ENABLE + FORCE RLS
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT c.relispartition
    AND c.relrowsecurity IS TRUE
    AND c.relforcerowsecurity IS TRUE;
  IF v_cnt <> 60 THEN
    RAISE EXCEPTION 'PREFLIGHT_PUBLIC_FORCE_RLS_FAIL: expected 60, got %', v_cnt;
  END IF;

  -- 1.8 Verify exact 254 public RLS policies and snapshot their canonical digest
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public';
  IF v_cnt <> 254 THEN
    RAISE EXCEPTION 'PREFLIGHT_PUBLIC_RLS_COUNT_FAIL: expected 254, got %', v_cnt;
  END IF;

  SELECT pg_catalog.md5(pg_catalog.string_agg(
    schemaname || '|' || tablename || '|' || policyname || '|' || permissive || '|' ||
    array_to_string(roles, ',') || '|' || cmd || '|' ||
    COALESCE(qual, '<NULL>') || '|' || COALESCE(with_check, '<NULL>'),
    E'\n' ORDER BY tablename, policyname
  )) INTO v_public_pol_digest
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public';

  -- 1.9 Verify exact pre-state policies on auth_internal.challenge_delivery_outbox (5 policies, no rls_outbox_update_cleanup)
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'auth_internal'
    AND tablename = 'challenge_delivery_outbox';
  IF v_cnt <> 5 THEN
    RAISE EXCEPTION 'PREFLIGHT_OUTBOX_POLICY_COUNT_FAIL: expected 5 pre-000006 policies, got %', v_cnt;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'auth_internal'
      AND tablename = 'challenge_delivery_outbox'
      AND policyname = 'rls_outbox_update_cleanup'
  ) THEN
    RAISE EXCEPTION 'PREFLIGHT_POLICY_ALREADY_EXISTS: rls_outbox_update_cleanup already exists';
  END IF;

  SELECT qual INTO v_select_cleanup_qual
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'auth_internal'
    AND tablename = 'challenge_delivery_outbox'
    AND policyname = 'rls_outbox_select_cleanup'
    AND cmd = 'SELECT'
    AND roles = ARRAY['newtoz_auth_reg_owner']::name[];
  IF v_select_cleanup_qual IS NULL THEN
    RAISE EXCEPTION 'PREFLIGHT_MISSING_SELECT_CLEANUP_POLICY';
  END IF;

  SELECT qual INTO v_delete_cleanup_qual
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'auth_internal'
    AND tablename = 'challenge_delivery_outbox'
    AND policyname = 'rls_outbox_delete'
    AND cmd = 'DELETE'
    AND roles = ARRAY['newtoz_auth_reg_owner']::name[];
  IF v_delete_cleanup_qual IS NULL OR v_delete_cleanup_qual <> v_select_cleanup_qual THEN
    RAISE EXCEPTION 'PREFLIGHT_CLEANUP_POLICY_QUAL_MISMATCH';
  END IF;

  SELECT pg_catalog.md5(pg_catalog.string_agg(
    policyname || '|' || permissive || '|' || array_to_string(roles, ',') || '|' || cmd || '|' ||
    COALESCE(qual, '<NULL>') || '|' || COALESCE(with_check, '<NULL>'),
    E'\n' ORDER BY policyname
  )) INTO v_other_outbox_pol_dig
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'auth_internal'
    AND tablename = 'challenge_delivery_outbox';

  -- 1.10 Verify exact pre-state column privileges for newtoz_auth_reg_owner on challenge_delivery_outbox
  SELECT COALESCE(array_agg(a.attname::TEXT ORDER BY a.attname), ARRAY[]::TEXT[])
  INTO v_select_cols
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = 'auth_internal.challenge_delivery_outbox'::regclass
    AND a.attnum > 0
    AND NOT a.attisdropped
    AND pg_catalog.has_column_privilege('newtoz_auth_reg_owner', a.attrelid, a.attnum, 'SELECT');

  IF v_select_cols <> ARRAY['expires_at', 'id', 'state', 'updated_at'] THEN
    RAISE EXCEPTION 'PREFLIGHT_PRE_SELECT_COLS_MISMATCH: expected {expires_at,id,state,updated_at}, got %', v_select_cols;
  END IF;

  SELECT COALESCE(array_agg(a.attname::TEXT ORDER BY a.attname), ARRAY[]::TEXT[])
  INTO v_update_cols
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = 'auth_internal.challenge_delivery_outbox'::regclass
    AND a.attnum > 0
    AND NOT a.attisdropped
    AND pg_catalog.has_column_privilege('newtoz_auth_reg_owner', a.attrelid, a.attnum, 'UPDATE');

  IF v_update_cols <> ARRAY['updated_at'] THEN
    RAISE EXCEPTION 'PREFLIGHT_PRE_UPDATE_COLS_MISMATCH: expected {updated_at}, got %', v_update_cols;
  END IF;

  IF NOT pg_catalog.has_table_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'DELETE')
     OR pg_catalog.has_table_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'INSERT')
     OR pg_catalog.has_table_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'TRUNCATE')
     OR pg_catalog.has_table_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'REFERENCES')
     OR pg_catalog.has_table_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'TRIGGER') THEN
    RAISE EXCEPTION 'PREFLIGHT_PRE_TABLE_PRIVS_MISMATCH';
  END IF;

  -- 1.11 Snapshot all other roles' table + column privileges on challenge_delivery_outbox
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

  INSERT INTO pg_temp._m000006_state(key, value) VALUES
    ('public_pol_digest', v_public_pol_digest),
    ('cleanup_qual', v_select_cleanup_qual),
    ('other_outbox_pol_digest', v_other_outbox_pol_dig),
    ('other_grants_digest', v_other_grants_digest);
END;
$$;

-- ============================================================================
-- SECTION 2: NARROWLY SCOPED REMEDIATION (AS TABLE OWNER newtoz_auth_reg_owner)
-- ============================================================================

SET LOCAL ROLE newtoz_auth_reg_owner;

-- Blocker 1 (Option 1A): Allow SELECT ... FOR UPDATE SKIP LOCKED on cleanup-eligible
-- rows while mathematically blocking all actual UPDATE writes via WITH CHECK (FALSE).
CREATE POLICY rls_outbox_update_cleanup
  ON auth_internal.challenge_delivery_outbox
  FOR UPDATE
  TO newtoz_auth_reg_owner
  USING (
    current_user = 'newtoz_auth_reg_owner'
    AND (
      (state IN ('SENT', 'FAILED', 'EXPIRED') AND updated_at < pg_catalog.clock_timestamp() - INTERVAL '1 day')
      OR expires_at < pg_catalog.clock_timestamp() - INTERVAL '1 hour'
    )
  )
  WITH CHECK (FALSE);

-- Blocker 2 (Option 2A): Grant SELECT on challenge_id FK column only so
-- PostgreSQL RI_FKey_cascade_del succeeds when deleting parent challenges.
GRANT SELECT (challenge_id)
  ON auth_internal.challenge_delivery_outbox TO newtoz_auth_reg_owner;

RESET ROLE;

-- ============================================================================
-- SECTION 3: MANDATORY FAIL-CLOSED POSTFLIGHT VERIFICATION
-- ============================================================================

DO $$
DECLARE
  v_cnt                   INTEGER;
  v_expected_qual         TEXT;
  v_actual_qual           TEXT;
  v_actual_with_check     TEXT;
  v_select_cols           TEXT[];
  v_update_cols           TEXT[];
  v_post_public_pol_dig   TEXT;
  v_pre_public_pol_dig    TEXT;
  v_post_other_pol_dig    TEXT;
  v_pre_other_pol_dig     TEXT;
  v_post_other_grants_dig TEXT;
  v_pre_other_grants_dig  TEXT;
BEGIN
  SELECT value INTO v_expected_qual FROM pg_temp._m000006_state WHERE key = 'cleanup_qual';
  SELECT value INTO v_pre_public_pol_dig FROM pg_temp._m000006_state WHERE key = 'public_pol_digest';
  SELECT value INTO v_pre_other_pol_dig FROM pg_temp._m000006_state WHERE key = 'other_outbox_pol_digest';
  SELECT value INTO v_pre_other_grants_dig FROM pg_temp._m000006_state WHERE key = 'other_grants_digest';

  -- 3.1 Verify exact new policy rls_outbox_update_cleanup
  SELECT qual, with_check
  INTO v_actual_qual, v_actual_with_check
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'auth_internal'
    AND tablename = 'challenge_delivery_outbox'
    AND policyname = 'rls_outbox_update_cleanup'
    AND permissive = 'PERMISSIVE'
    AND cmd = 'UPDATE'
    AND roles = ARRAY['newtoz_auth_reg_owner']::name[];

  IF v_actual_qual IS NULL OR v_actual_qual <> v_expected_qual THEN
    RAISE EXCEPTION 'POSTFLIGHT_POLICY_QUAL_MISMATCH: expected %, got %', v_expected_qual, v_actual_qual;
  END IF;

  IF v_actual_with_check IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'POSTFLIGHT_POLICY_WITH_CHECK_MISMATCH: expected false, got %', v_actual_with_check;
  END IF;

  -- 3.2 Verify total policies on challenge_delivery_outbox = 6 and original 5 unchanged
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'auth_internal'
    AND tablename = 'challenge_delivery_outbox';
  IF v_cnt <> 6 THEN
    RAISE EXCEPTION 'POSTFLIGHT_OUTBOX_POLICY_COUNT_FAIL: expected 6, got %', v_cnt;
  END IF;

  SELECT pg_catalog.md5(pg_catalog.string_agg(
    policyname || '|' || permissive || '|' || array_to_string(roles, ',') || '|' || cmd || '|' ||
    COALESCE(qual, '<NULL>') || '|' || COALESCE(with_check, '<NULL>'),
    E'\n' ORDER BY policyname
  )) INTO v_post_other_pol_dig
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'auth_internal'
    AND tablename = 'challenge_delivery_outbox'
    AND policyname <> 'rls_outbox_update_cleanup';

  IF v_post_other_pol_dig IS DISTINCT FROM v_pre_other_pol_dig THEN
    RAISE EXCEPTION 'POSTFLIGHT_EXISTING_OUTBOX_POLICIES_DRIFT';
  END IF;

  -- 3.3 Verify exact post-state column privileges for newtoz_auth_reg_owner
  SELECT COALESCE(array_agg(a.attname::TEXT ORDER BY a.attname), ARRAY[]::TEXT[])
  INTO v_select_cols
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = 'auth_internal.challenge_delivery_outbox'::regclass
    AND a.attnum > 0
    AND NOT a.attisdropped
    AND pg_catalog.has_column_privilege('newtoz_auth_reg_owner', a.attrelid, a.attnum, 'SELECT');

  IF v_select_cols <> ARRAY['challenge_id', 'expires_at', 'id', 'state', 'updated_at'] THEN
    RAISE EXCEPTION 'POSTFLIGHT_POST_SELECT_COLS_MISMATCH: expected {challenge_id,expires_at,id,state,updated_at}, got %', v_select_cols;
  END IF;

  IF pg_catalog.has_column_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'encrypted_token_ciphertext', 'SELECT') THEN
    RAISE EXCEPTION 'POSTFLIGHT_CIPHERTEXT_EXPOSURE: newtoz_auth_reg_owner must NOT have SELECT on encrypted_token_ciphertext';
  END IF;

  SELECT COALESCE(array_agg(a.attname::TEXT ORDER BY a.attname), ARRAY[]::TEXT[])
  INTO v_update_cols
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = 'auth_internal.challenge_delivery_outbox'::regclass
    AND a.attnum > 0
    AND NOT a.attisdropped
    AND pg_catalog.has_column_privilege('newtoz_auth_reg_owner', a.attrelid, a.attnum, 'UPDATE');

  IF v_update_cols <> ARRAY['updated_at'] THEN
    RAISE EXCEPTION 'POSTFLIGHT_POST_UPDATE_COLS_MISMATCH: expected {updated_at}, got %', v_update_cols;
  END IF;

  IF NOT pg_catalog.has_table_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'DELETE')
     OR pg_catalog.has_table_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'INSERT')
     OR pg_catalog.has_table_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'TRUNCATE')
     OR pg_catalog.has_table_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'REFERENCES')
     OR pg_catalog.has_table_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'TRIGGER') THEN
    RAISE EXCEPTION 'POSTFLIGHT_POST_TABLE_PRIVS_MISMATCH';
  END IF;

  -- 3.4 Verify zero privilege expansion for any other role on challenge_delivery_outbox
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
    RAISE EXCEPTION 'POSTFLIGHT_OTHER_ROLE_GRANTS_DRIFT';
  END IF;

  -- 3.5 Verify 60/60 public FORCE RLS, exact 254 public policies digest, and 000005 C6-B unchanged
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT c.relispartition
    AND c.relrowsecurity IS TRUE
    AND c.relforcerowsecurity IS TRUE;
  IF v_cnt <> 60 THEN
    RAISE EXCEPTION 'POSTFLIGHT_PUBLIC_FORCE_RLS_FAIL: expected 60, got %', v_cnt;
  END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public';
  IF v_cnt <> 254 THEN
    RAISE EXCEPTION 'POSTFLIGHT_PUBLIC_RLS_COUNT_FAIL: expected 254, got %', v_cnt;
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
    RAISE EXCEPTION 'POSTFLIGHT_PUBLIC_POLICIES_DRIFT';
  END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_auth_members
  WHERE roleid = 'newtoz_security_owner'::regrole
    AND member = 'newtoz_migrator'::regrole;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'POSTFLIGHT_000005_DRIFT: expected 0 security_owner->migrator rows, got %', v_cnt;
  END IF;

  -- 3.6 Re-verify FORCE RLS and table ownership on auth_internal tables
  SELECT COUNT(*) INTO v_cnt
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'auth_internal'
    AND c.relname IN ('challenge_delivery_outbox', 'pending_registration_challenges')
    AND c.relkind = 'r'
    AND pg_catalog.pg_get_userbyid(c.relowner) = 'newtoz_auth_reg_owner'
    AND c.relrowsecurity IS TRUE
    AND c.relforcerowsecurity IS TRUE;
  IF v_cnt <> 2 THEN
    RAISE EXCEPTION 'POSTFLIGHT_AUTH_TABLES_DRIFT: expected 2, got %', v_cnt;
  END IF;
END;
$$;

COMMIT;
