-- ============================================================================
-- NEWTOZ LMS — PHASE 2.2 SECURITY MIGRATION (POSTGRESQL 17)
-- 000002_indexes_triggers_rls_and_checks/migration.sql
-- ============================================================================
-- Implements:
--   A. Functional Unique (2), Partial Unique (6), and Partial Hot-Path (7) Indexes
--   B. CHECK Constraints (XOR target, FileAsset pairs, money, marks, dates)
--   C. 8 Least-Privileged NOBYPASSRLS PostgreSQL Roles (zero hardcoded passwords)
--   D. security_internal Schema, WAL-Logged Nonces & 9 SECURITY DEFINER Functions
--   E. Table Grants, 7 Column-Level GRANT/REVOKE Rules & Immutable Ledgers
--   F. 8 BEFORE UPDATE Triggers
--   G. ENABLE + FORCE ROW LEVEL SECURITY on all 60 public tables + 240 RLS Policies
-- ============================================================================

-- ============================================================================
-- SECTION A: FUNCTIONAL UNIQUE, PARTIAL UNIQUE & PARTIAL HOT-PATH INDEXES
-- ============================================================================

-- 1. Functional Case-Insensitive Unique Indexes (2)
CREATE UNIQUE INDEX "uq_user_email_lower"
  ON public."User" (LOWER("email"));

CREATE UNIQUE INDEX "uq_sports_location_lower"
  ON public."SportsLocation" (
    LOWER("name"),
    "type",
    COALESCE("parent_location_id", '00000000-0000-0000-0000-000000000000'::uuid)
  );

-- 2. Partial Unique Indexes (6)
CREATE UNIQUE INDEX "uq_package_subscription_bank_ref"
  ON public."PackageSubscription" ("bank_ref_no")
  WHERE "bank_ref_no" IS NOT NULL;

CREATE UNIQUE INDEX "uq_package_subscription_pending_student_pkg"
  ON public."PackageSubscription" ("student_id", "package_id")
  WHERE "status" = 'PENDING';

CREATE UNIQUE INDEX "uq_sports_payment_bank_ref"
  ON public."SportsRegistrationPayment" ("bank_ref_no")
  WHERE "bank_ref_no" IS NOT NULL;

CREATE UNIQUE INDEX "uq_parent_student_link_active_or_pending"
  ON public."ParentStudentLink" ("parent_id", "student_id")
  WHERE "status" IN ('PENDING', 'ACTIVE');

CREATE UNIQUE INDEX "uq_course_module_order_active"
  ON public."CourseModule" ("course_id", "order_index")
  WHERE "deleted_at" IS NULL;

CREATE UNIQUE INDEX "uq_lesson_order_active"
  ON public."Lesson" ("module_id", "order_index")
  WHERE "deleted_at" IS NULL;

-- 3. Partial Hot-Path Indexes (7)
CREATE INDEX "idx_user_active_tenant_role"
  ON public."User" ("tenant_id", "role", "is_active")
  WHERE "deleted_at" IS NULL;

CREATE INDEX "idx_user_pending_anonymization"
  ON public."User" ("deleted_at")
  WHERE "deleted_at" IS NOT NULL AND "anonymized_at" IS NULL;

CREATE INDEX "idx_teacher_profile_active_directory"
  ON public."TeacherProfile" ("district", "specialization")
  WHERE "deleted_at" IS NULL;

CREATE INDEX "idx_package_active_published"
  ON public."Package" ("tenant_id", "is_published")
  WHERE "deleted_at" IS NULL;

CREATE INDEX "idx_library_resource_active_catalog"
  ON public."LibraryResource" ("tenant_id", "visibility", "resource_type")
  WHERE "deleted_at" IS NULL;

CREATE INDEX "idx_chat_message_unread"
  ON public."ChatMessage" ("receiver_id", "read_at")
  WHERE "read_at" IS NULL;

CREATE INDEX "idx_notification_dispatch_retry_queue"
  ON public."NotificationDispatch" ("status", "next_retry_at")
  WHERE "status" IN ('QUEUED', 'FAILED');

-- ============================================================================
-- SECTION B: CHECK CONSTRAINTS
-- ============================================================================

-- 1. PaymentTransaction XOR Target
ALTER TABLE public."PaymentTransaction"
  ADD CONSTRAINT "chk_payment_tx_single_target"
  CHECK (num_nonnulls("package_subscription_id", "tenant_subscription_id", "sports_payment_id") = 1);

-- 2. FileAsset Polymorphic Category <-> EntityType Integrity
ALTER TABLE public."FileAsset"
  ADD CONSTRAINT "chk_file_asset_category_entity_pair"
  CHECK (
    ("category" = 'PACKAGE_PAYMENT_EVIDENCE' AND "entity_type" = 'PACKAGE_SUBSCRIPTION') OR
    ("category" = 'SAAS_PAYMENT_EVIDENCE'    AND "entity_type" = 'TENANT_SUBSCRIPTION')  OR
    ("category" = 'SPORTS_PAYMENT_EVIDENCE'  AND "entity_type" = 'SPORTS_PAYMENT')       OR
    ("category" = 'ASSIGNMENT_ATTACHMENT'    AND "entity_type" = 'ASSIGNMENT')           OR
    ("category" = 'ASSIGNMENT_SUBMISSION'    AND "entity_type" = 'ASSIGNMENT_SUBMISSION') OR
    ("category" = 'LIBRARY_RESOURCE'         AND "entity_type" = 'LIBRARY_RESOURCE')     OR
    ("category" = 'LESSON_MATERIAL'          AND "entity_type" = 'LESSON')               OR
    ("category" = 'PROFILE_AVATAR'           AND "entity_type" = 'USER')
  ),
  ADD CONSTRAINT "chk_file_asset_size_non_negative"
  CHECK ("size_bytes" >= 0);

-- 3. Quiz Retake & Attempt Bounds
ALTER TABLE public."Quiz"
  ADD CONSTRAINT "chk_quiz_max_attempts"
  CHECK ("max_attempts" IS NULL OR "max_attempts" >= 1),
  ADD CONSTRAINT "chk_quiz_max_marks_positive"
  CHECK ("max_marks" > 0);

ALTER TABLE public."QuizAttempt"
  ADD CONSTRAINT "chk_quiz_attempt_number_positive"
  CHECK ("attempt_number" >= 1),
  ADD CONSTRAINT "chk_quiz_attempt_scores_valid"
  CHECK ("score" >= 0 AND "max_score" > 0 AND "percentage" >= 0 AND "percentage" <= 100);

-- 4. Monetary Non-Negativity
ALTER TABLE public."Package"
  ADD CONSTRAINT "chk_package_price_non_negative" CHECK ("price_lkr" >= 0),
  ADD CONSTRAINT "chk_package_duration_positive"  CHECK ("duration_days" > 0);

ALTER TABLE public."PackageSubscription"
  ADD CONSTRAINT "chk_package_sub_amount_non_negative" CHECK ("paid_amount_lkr" >= 0),
  ADD CONSTRAINT "chk_package_sub_date_range"          CHECK ("end_date" >= "start_date");

ALTER TABLE public."TenantSubscription"
  ADD CONSTRAINT "chk_tenant_sub_amount_non_negative" CHECK ("amount_lkr" >= 0),
  ADD CONSTRAINT "chk_tenant_sub_date_range"          CHECK ("end_date" >= "start_date");

ALTER TABLE public."PaymentTransaction"
  ADD CONSTRAINT "chk_payment_tx_amount_non_negative" CHECK ("amount_lkr" >= 0);

ALTER TABLE public."SportsEvent"
  ADD CONSTRAINT "chk_sports_event_fee_non_negative" CHECK ("fee_lkr" >= 0);

ALTER TABLE public."SportsRegistration"
  ADD CONSTRAINT "chk_sports_reg_amounts_non_negative"
  CHECK ("total_amount_lkr" >= 0 AND "event_fee_lkr" >= 0);

ALTER TABLE public."SportsRegistrationPayment"
  ADD CONSTRAINT "chk_sports_payment_amount_non_negative" CHECK ("amount" >= 0);

-- 5. Marks & Time Ranges
ALTER TABLE public."Assignment"
  ADD CONSTRAINT "chk_assignment_max_marks_positive" CHECK ("max_marks" > 0);

ALTER TABLE public."AssignmentSubmission"
  ADD CONSTRAINT "chk_submission_marks_non_negative"
  CHECK ("marks_obtained" IS NULL OR "marks_obtained" >= 0);

ALTER TABLE public."LiveClassSession"
  ADD CONSTRAINT "chk_live_class_time_range" CHECK ("end_time" > "start_time");

ALTER TABLE public."LiveClassAttendance"
  ADD CONSTRAINT "chk_live_attendance_time_range"
  CHECK ("left_at" IS NULL OR "left_at" >= "joined_at"),
  ADD CONSTRAINT "chk_live_attendance_duration_non_negative"
  CHECK ("duration_seconds" >= 0);

-- ============================================================================
-- SECTION C: 8 LEAST-PRIVILEGED NOBYPASSRLS POSTGRESQL ROLES
-- (Passwords / IAM auth are provisioned externally; ZERO hardcoded secrets)
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_user_role') THEN
    CREATE ROLE newtoz_user_role LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_broker_role') THEN
    CREATE ROLE newtoz_broker_role LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_admin_role') THEN
    CREATE ROLE newtoz_admin_role LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_superadmin_role') THEN
    CREATE ROLE newtoz_superadmin_role LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_worker_role') THEN
    CREATE ROLE newtoz_worker_role LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_security_owner') THEN
    CREATE ROLE newtoz_security_owner NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_key_rotator') THEN
    CREATE ROLE newtoz_key_rotator LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_migrator') THEN
    CREATE ROLE newtoz_migrator LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

-- Only CI/CD migrator may SET ROLE newtoz_security_owner during DDL deployment
GRANT newtoz_security_owner TO newtoz_migrator;

-- Lock down public schema creation and database TEMP tables
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO
  newtoz_user_role,
  newtoz_broker_role,
  newtoz_admin_role,
  newtoz_superadmin_role,
  newtoz_worker_role,
  newtoz_security_owner,
  newtoz_key_rotator,
  newtoz_migrator;

DO $$
BEGIN
  EXECUTE format(
    'REVOKE TEMP ON DATABASE %I FROM PUBLIC, newtoz_user_role, newtoz_broker_role, newtoz_worker_role, newtoz_key_rotator',
    current_database()
  );
  EXECUTE format(
    'GRANT CONNECT ON DATABASE %I TO newtoz_user_role, newtoz_broker_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role, newtoz_key_rotator, newtoz_migrator',
    current_database()
  );
END
$$;

-- ============================================================================
-- SECTION D: security_internal SCHEMA, WAL-LOGGED NONCES & 9 SECURITY DEFINER FUNCTIONS
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS security_internal AUTHORIZATION newtoz_security_owner;
REVOKE ALL ON SCHEMA security_internal FROM PUBLIC;

-- Install pgcrypto inside security_internal so SET search_path = pg_catalog, security_internal resolves hmac()
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA security_internal;

ALTER DEFAULT PRIVILEGES FOR ROLE newtoz_security_owner IN SCHEMA security_internal
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Signing keys table (owned by NOLOGIN newtoz_security_owner; zero direct runtime table grants)
CREATE TABLE security_internal.context_signing_keys (
  key_id         TEXT PRIMARY KEY,
  secret_bytes   BYTEA NOT NULL,
  is_active      BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  deactivated_at TIMESTAMPTZ(6)
);
ALTER TABLE security_internal.context_signing_keys OWNER TO newtoz_security_owner;
REVOKE ALL ON TABLE security_internal.context_signing_keys FROM PUBLIC;

-- Durable WAL-logged nonce table (survives PostgreSQL crash/restart)
CREATE TABLE security_internal.used_context_nonces (
  nonce      UUID PRIMARY KEY,
  bound_txid XID8 NOT NULL UNIQUE,
  user_id    UUID NOT NULL,
  key_id     TEXT NOT NULL REFERENCES security_internal.context_signing_keys(key_id) ON DELETE RESTRICT,
  ts         BIGINT NOT NULL,
  expires_at TIMESTAMPTZ(6) NOT NULL
);
CREATE INDEX idx_used_context_nonces_expires_at
  ON security_internal.used_context_nonces (expires_at);
ALTER TABLE security_internal.used_context_nonces OWNER TO newtoz_security_owner;
REVOKE ALL ON TABLE security_internal.used_context_nonces FROM PUBLIC;

-- Internal constant-time hex comparison helper (not granted to any runtime role)
CREATE OR REPLACE FUNCTION security_internal.const_time_eq(p_a TEXT, p_b TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
STRICT
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_len_a INTEGER := pg_catalog.octet_length(p_a);
  v_len_b INTEGER := pg_catalog.octet_length(p_b);
  v_diff  INTEGER := 0;
  v_i     INTEGER;
BEGIN
  IF v_len_a <> v_len_b THEN
    RETURN FALSE;
  END IF;
  FOR v_i IN 1..v_len_a LOOP
    v_diff := v_diff | (pg_catalog.get_byte(pg_catalog.convert_to(p_a, 'UTF8'), v_i - 1) # pg_catalog.get_byte(pg_catalog.convert_to(p_b, 'UTF8'), v_i - 1));
  END LOOP;
  RETURN v_diff = 0;
END;
$$;
ALTER FUNCTION security_internal.const_time_eq(TEXT, TEXT) OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.const_time_eq(TEXT, TEXT) FROM PUBLIC;

-- 1. bind_nonce_to_tx() — EXCLUSIVE EXECUTE to newtoz_broker_role (autocommit outside business tx)
CREATE OR REPLACE FUNCTION security_internal.bind_nonce_to_tx(
  p_key_id      TEXT,
  p_user_id     UUID,
  p_nonce       UUID,
  p_ts          BIGINT,
  p_target_txid XID8,
  p_hmac        TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_secret   BYTEA;
  v_now_ep   BIGINT;
  v_payload  TEXT;
  v_expected TEXT;
BEGIN
  IF p_key_id IS NULL OR p_user_id IS NULL OR p_nonce IS NULL OR p_ts IS NULL OR p_target_txid IS NULL OR p_hmac IS NULL THEN
    RAISE EXCEPTION 'Invalid nonce binding parameters' USING ERRCODE = '42501';
  END IF;

  v_now_ep := pg_catalog.floor(pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()))::BIGINT;
  IF pg_catalog.abs(v_now_ep - p_ts) > 30 THEN
    RAISE EXCEPTION 'Expired or skewed nonce timestamp' USING ERRCODE = '42501';
  END IF;

  SELECT k.secret_bytes
    INTO v_secret
    FROM security_internal.context_signing_keys k
   WHERE k.key_id = p_key_id
     AND k.is_active = TRUE;

  IF v_secret IS NULL THEN
    RAISE EXCEPTION 'Unknown or inactive signing key' USING ERRCODE = '42501';
  END IF;

  v_payload  := p_key_id || ':' || p_user_id::TEXT || ':' || p_nonce::TEXT || ':' || p_ts::TEXT || ':' || p_target_txid::TEXT;
  v_expected := pg_catalog.encode(security_internal.hmac(pg_catalog.convert_to(v_payload, 'UTF8'), v_secret, 'sha256'), 'hex');

  IF NOT security_internal.const_time_eq(pg_catalog.lower(p_hmac), v_expected) THEN
    RAISE EXCEPTION 'Invalid context HMAC signature' USING ERRCODE = '42501';
  END IF;

  INSERT INTO security_internal.used_context_nonces (nonce, bound_txid, user_id, key_id, ts, expires_at)
  VALUES (p_nonce, p_target_txid, p_user_id, p_key_id, p_ts, pg_catalog.clock_timestamp() + INTERVAL '60 seconds');
END;
$$;
ALTER FUNCTION security_internal.bind_nonce_to_tx(TEXT, UUID, UUID, BIGINT, XID8, TEXT) OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.bind_nonce_to_tx(TEXT, UUID, UUID, BIGINT, XID8, TEXT) FROM PUBLIC;

-- 2. app_set_verified_actor() — EXCLUSIVE EXECUTE to newtoz_user_role (read-only on nonces, fail-closed)
CREATE OR REPLACE FUNCTION security_internal.app_set_verified_actor(
  p_nonce UUID,
  p_hmac  TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_txid       XID8 := pg_catalog.pg_current_xact_id();
  v_user_id    UUID;
  v_key_id     TEXT;
  v_ts         BIGINT;
  v_secret     BYTEA;
  v_payload    TEXT;
  v_expected   TEXT;
  v_role       TEXT;
  v_tenant_id  UUID;
  v_student_id UUID;
  v_parent_id  UUID;
  v_proof_in   TEXT;
  v_proof      TEXT;
BEGIN
  -- Reject mid-transaction actor re-binding
  IF NULLIF(pg_catalog.current_setting('app.context_proof', TRUE), '') IS NOT NULL THEN
    RAISE EXCEPTION 'Actor context already bound in this transaction' USING ERRCODE = '42501';
  END IF;

  IF p_nonce IS NULL OR p_hmac IS NULL THEN
    RAISE EXCEPTION 'Missing nonce or HMAC' USING ERRCODE = '42501';
  END IF;

  SELECT n.user_id, n.key_id, n.ts
    INTO v_user_id, v_key_id, v_ts
    FROM security_internal.used_context_nonces n
   WHERE n.nonce = p_nonce
     AND n.bound_txid = v_txid
     AND n.expires_at > pg_catalog.clock_timestamp();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Invalid, expired, or mismatched transaction nonce' USING ERRCODE = '42501';
  END IF;

  SELECT k.secret_bytes
    INTO v_secret
    FROM security_internal.context_signing_keys k
   WHERE k.key_id = v_key_id
     AND k.is_active = TRUE;

  IF v_secret IS NULL THEN
    RAISE EXCEPTION 'Signing key no longer active' USING ERRCODE = '42501';
  END IF;

  v_payload  := v_key_id || ':' || v_user_id::TEXT || ':' || p_nonce::TEXT || ':' || v_ts::TEXT || ':' || v_txid::TEXT;
  v_expected := pg_catalog.encode(security_internal.hmac(pg_catalog.convert_to(v_payload, 'UTF8'), v_secret, 'sha256'), 'hex');

  IF NOT security_internal.const_time_eq(pg_catalog.lower(p_hmac), v_expected) THEN
    RAISE EXCEPTION 'Context HMAC mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT u.role::TEXT, u.tenant_id
    INTO v_role, v_tenant_id
    FROM public."User" u
   WHERE u.id = v_user_id
     AND u.is_active = TRUE
     AND u.deleted_at IS NULL;

  IF v_role IS NULL OR v_role NOT IN ('STUDENT', 'PARENT', 'TEACHER') THEN
    RAISE EXCEPTION 'Actor is inactive, deleted, or not eligible for user role' USING ERRCODE = '42501';
  END IF;

  IF v_role = 'STUDENT' THEN
    SELECT sp.id INTO v_student_id
      FROM public."StudentProfile" sp
     WHERE sp.user_id = v_user_id AND sp.deleted_at IS NULL;
  ELSIF v_role = 'PARENT' THEN
    SELECT pp.id INTO v_parent_id
      FROM public."ParentProfile" pp
     WHERE pp.user_id = v_user_id AND pp.deleted_at IS NULL;
  END IF;

  v_proof_in := v_txid::TEXT || ':' || v_user_id::TEXT || ':' || v_role || ':' ||
                COALESCE(v_tenant_id::TEXT, '') || ':' ||
                COALESCE(v_student_id::TEXT, '') || ':' ||
                COALESCE(v_parent_id::TEXT, '');
  v_proof := pg_catalog.encode(security_internal.hmac(pg_catalog.convert_to(v_proof_in, 'UTF8'), v_secret, 'sha256'), 'hex');

  PERFORM pg_catalog.set_config('app.verified_user_id', v_user_id::TEXT, TRUE);
  PERFORM pg_catalog.set_config('app.verified_role', v_role, TRUE);
  PERFORM pg_catalog.set_config('app.verified_tenant_id', COALESCE(v_tenant_id::TEXT, ''), TRUE);
  PERFORM pg_catalog.set_config('app.verified_student_id', COALESCE(v_student_id::TEXT, ''), TRUE);
  PERFORM pg_catalog.set_config('app.verified_parent_id', COALESCE(v_parent_id::TEXT, ''), TRUE);
  PERFORM pg_catalog.set_config('app.context_key_id', v_key_id, TRUE);
  PERFORM pg_catalog.set_config('app.context_proof', v_proof, TRUE);
END;
$$;
ALTER FUNCTION security_internal.app_set_verified_actor(UUID, TEXT) OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.app_set_verified_actor(UUID, TEXT) FROM PUBLIC;

-- 3. app_context_is_valid() — cryptographically verifies transaction-bound GUCs
CREATE OR REPLACE FUNCTION security_internal.app_context_is_valid()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_txid       XID8 := pg_catalog.pg_current_xact_id_if_assigned();
  v_user_id    TEXT := NULLIF(pg_catalog.current_setting('app.verified_user_id', TRUE), '');
  v_role       TEXT := NULLIF(pg_catalog.current_setting('app.verified_role', TRUE), '');
  v_tenant_id  TEXT := COALESCE(pg_catalog.current_setting('app.verified_tenant_id', TRUE), '');
  v_student_id TEXT := COALESCE(pg_catalog.current_setting('app.verified_student_id', TRUE), '');
  v_parent_id  TEXT := COALESCE(pg_catalog.current_setting('app.verified_parent_id', TRUE), '');
  v_key_id     TEXT := NULLIF(pg_catalog.current_setting('app.context_key_id', TRUE), '');
  v_proof      TEXT := NULLIF(pg_catalog.current_setting('app.context_proof', TRUE), '');
  v_secret     BYTEA;
  v_expected   TEXT;
BEGIN
  IF v_txid IS NULL OR v_user_id IS NULL OR v_role IS NULL OR v_key_id IS NULL OR v_proof IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT k.secret_bytes
    INTO v_secret
    FROM security_internal.context_signing_keys k
   WHERE k.key_id = v_key_id
     AND k.is_active = TRUE;

  IF v_secret IS NULL THEN
    RETURN FALSE;
  END IF;

  v_expected := pg_catalog.encode(
    security_internal.hmac(
      pg_catalog.convert_to(v_txid::TEXT || ':' || v_user_id || ':' || v_role || ':' || v_tenant_id || ':' || v_student_id || ':' || v_parent_id, 'UTF8'),
      v_secret,
      'sha256'
    ),
    'hex'
  );

  RETURN security_internal.const_time_eq(v_proof, v_expected);
END;
$$;
ALTER FUNCTION security_internal.app_context_is_valid() OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.app_context_is_valid() FROM PUBLIC;

-- 4. app_target_student_ids() — verified Student self or Parent's ACTIVE linked children
CREATE OR REPLACE FUNCTION security_internal.app_target_student_ids()
RETURNS UUID[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_role       TEXT;
  v_student_id UUID;
  v_parent_id  UUID;
  v_result     UUID[];
BEGIN
  IF NOT security_internal.app_context_is_valid() THEN
    RETURN ARRAY[]::UUID[];
  END IF;

  v_role := pg_catalog.current_setting('app.verified_role', TRUE);

  IF v_role = 'STUDENT' THEN
    v_student_id := NULLIF(pg_catalog.current_setting('app.verified_student_id', TRUE), '')::UUID;
    IF v_student_id IS NULL THEN
      RETURN ARRAY[]::UUID[];
    END IF;
    RETURN ARRAY[v_student_id];
  ELSIF v_role = 'PARENT' THEN
    v_parent_id := NULLIF(pg_catalog.current_setting('app.verified_parent_id', TRUE), '')::UUID;
    IF v_parent_id IS NULL THEN
      RETURN ARRAY[]::UUID[];
    END IF;
    SELECT COALESCE(pg_catalog.array_agg(l.student_id), ARRAY[]::UUID[])
      INTO v_result
      FROM public."ParentStudentLink" l
     WHERE l.parent_id = v_parent_id
       AND l.status = 'ACTIVE';
    RETURN v_result;
  END IF;

  RETURN ARRAY[]::UUID[];
END;
$$;
ALTER FUNCTION security_internal.app_target_student_ids() OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.app_target_student_ids() FROM PUBLIC;

-- 5. app_has_course_entitlement(p_course_id) — resource-specific entitlement check
CREATE OR REPLACE FUNCTION security_internal.app_has_course_entitlement(p_course_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_sids UUID[];
BEGIN
  IF p_course_id IS NULL OR NOT security_internal.app_context_is_valid() THEN
    RETURN FALSE;
  END IF;

  v_sids := security_internal.app_target_student_ids();
  IF pg_catalog.cardinality(v_sids) = 0 THEN
    RETURN FALSE;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public."Enrollment" e
     WHERE e.course_id = p_course_id
       AND e.student_id = ANY(v_sids)
       AND e.status = 'ACTIVE'
       AND (e.expires_at IS NULL OR e.expires_at > NOW())
  ) THEN
    RETURN TRUE;
  END IF;

  RETURN EXISTS (
    SELECT 1
      FROM public."PackageSubscription" ps
      JOIN public."PackageCourse" pc ON pc.package_id = ps.package_id
     WHERE pc.course_id = p_course_id
       AND ps.student_id = ANY(v_sids)
       AND ps.status = 'ACTIVE'
       AND ps.end_date >= NOW()
  );
END;
$$;
ALTER FUNCTION security_internal.app_has_course_entitlement(UUID) OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.app_has_course_entitlement(UUID) FROM PUBLIC;

-- 6. app_has_package_entitlement(p_package_id)
CREATE OR REPLACE FUNCTION security_internal.app_has_package_entitlement(p_package_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_sids UUID[];
BEGIN
  IF p_package_id IS NULL OR NOT security_internal.app_context_is_valid() THEN
    RETURN FALSE;
  END IF;

  v_sids := security_internal.app_target_student_ids();
  IF pg_catalog.cardinality(v_sids) = 0 THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
      FROM public."PackageSubscription" ps
     WHERE ps.package_id = p_package_id
       AND ps.student_id = ANY(v_sids)
       AND ps.status = 'ACTIVE'
       AND ps.end_date >= NOW()
  );
END;
$$;
ALTER FUNCTION security_internal.app_has_package_entitlement(UUID) OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.app_has_package_entitlement(UUID) FROM PUBLIC;

-- 7. purge_expired_context_nonces() — zero-arg PG 17 CTE batch delete with FOR UPDATE SKIP LOCKED
CREATE OR REPLACE FUNCTION security_internal.purge_expired_context_nonces()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_deleted INTEGER;
BEGIN
  WITH doomed AS (
    SELECT n.nonce
      FROM security_internal.used_context_nonces n
     WHERE n.expires_at < NOW() - INTERVAL '5 minutes'
     ORDER BY n.expires_at ASC
     LIMIT 10000
       FOR UPDATE SKIP LOCKED
  )
  DELETE FROM security_internal.used_context_nonces u
   USING doomed d
   WHERE u.nonce = d.nonce;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;
ALTER FUNCTION security_internal.purge_expired_context_nonces() OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.purge_expired_context_nonces() FROM PUBLIC;

-- 8. upsert_context_signing_key() — EXCLUSIVE EXECUTE to newtoz_key_rotator + atomic AuditLog
CREATE OR REPLACE FUNCTION security_internal.upsert_context_signing_key(
  p_key_id       TEXT,
  p_secret_bytes BYTEA
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_existing BYTEA;
BEGIN
  IF p_key_id IS NULL OR p_key_id !~ '^[a-zA-Z0-9_-]{8,64}$' THEN
    RAISE EXCEPTION 'Invalid key_id format (must match ^[a-zA-Z0-9_-]{8,64}$)' USING ERRCODE = '22023';
  END IF;

  IF p_secret_bytes IS NULL OR pg_catalog.octet_length(p_secret_bytes) < 32 THEN
    RAISE EXCEPTION 'Signing key material must be at least 32 bytes' USING ERRCODE = '22023';
  END IF;

  SELECT k.secret_bytes
    INTO v_existing
    FROM security_internal.context_signing_keys k
   WHERE k.key_id = p_key_id
     FOR UPDATE;

  IF v_existing IS NOT NULL THEN
    IF v_existing <> p_secret_bytes THEN
      RAISE EXCEPTION 'Cannot overwrite existing key_id with different key material' USING ERRCODE = '23505';
    END IF;
    UPDATE security_internal.context_signing_keys
       SET is_active = TRUE, deactivated_at = NULL
     WHERE key_id = p_key_id;
  ELSE
    INSERT INTO security_internal.context_signing_keys (key_id, secret_bytes, is_active)
    VALUES (p_key_id, p_secret_bytes, TRUE);
  END IF;

  INSERT INTO public."AuditLog" (id, action, entity_type, entity_id, metadata_json, created_at)
  VALUES (
    security_internal.gen_random_uuid(),
    'CONFIG_UPDATE'::public."AuditAction",
    'CONTEXT_SIGNING_KEY',
    NULL,
    pg_catalog.jsonb_build_object('operation', 'UPSERT_KEY', 'keyId', p_key_id),
    NOW()
  );
END;
$$;
ALTER FUNCTION security_internal.upsert_context_signing_key(TEXT, BYTEA) OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.upsert_context_signing_key(TEXT, BYTEA) FROM PUBLIC;

-- 9. deactivate_context_signing_key() — EXCLUSIVE EXECUTE to newtoz_key_rotator + last-active-key guard
CREATE OR REPLACE FUNCTION security_internal.deactivate_context_signing_key(
  p_key_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_remaining INTEGER;
  v_updated   INTEGER;
BEGIN
  IF p_key_id IS NULL THEN
    RAISE EXCEPTION 'key_id is required' USING ERRCODE = '22023';
  END IF;

  -- Lock all active signing keys to prevent concurrent last-key deactivation race
  PERFORM 1
     FROM security_internal.context_signing_keys k
    WHERE k.is_active = TRUE
      FOR UPDATE;

  SELECT pg_catalog.count(*)
    INTO v_remaining
    FROM security_internal.context_signing_keys k
   WHERE k.is_active = TRUE
     AND k.key_id <> p_key_id;

  IF v_remaining < 1 THEN
    RAISE EXCEPTION 'Cannot deactivate the last active signing key' USING ERRCODE = 'P0001';
  END IF;

  UPDATE security_internal.context_signing_keys
     SET is_active = FALSE,
         deactivated_at = NOW()
   WHERE key_id = p_key_id
     AND is_active = TRUE;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Signing key not found or already inactive' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public."AuditLog" (id, action, entity_type, entity_id, metadata_json, created_at)
  VALUES (
    security_internal.gen_random_uuid(),
    'CONFIG_UPDATE'::public."AuditAction",
    'CONTEXT_SIGNING_KEY',
    NULL,
    pg_catalog.jsonb_build_object('operation', 'DEACTIVATE_KEY', 'keyId', p_key_id),
    NOW()
  );
END;
$$;
ALTER FUNCTION security_internal.deactivate_context_signing_key(TEXT) OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.deactivate_context_signing_key(TEXT) FROM PUBLIC;

-- Explicit minimal schema USAGE and function EXECUTE grants
GRANT USAGE ON SCHEMA security_internal TO
  newtoz_user_role,
  newtoz_broker_role,
  newtoz_admin_role,
  newtoz_superadmin_role,
  newtoz_worker_role,
  newtoz_key_rotator;

GRANT EXECUTE ON FUNCTION security_internal.bind_nonce_to_tx(TEXT, UUID, UUID, BIGINT, XID8, TEXT) TO newtoz_broker_role;
GRANT EXECUTE ON FUNCTION security_internal.purge_expired_context_nonces() TO newtoz_broker_role;

GRANT EXECUTE ON FUNCTION security_internal.app_set_verified_actor(UUID, TEXT) TO newtoz_user_role;
-- Read-only RLS helper functions (return false / empty when no verified user context exists; zero table writes)
GRANT EXECUTE ON FUNCTION security_internal.app_context_is_valid() TO newtoz_user_role, newtoz_broker_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role;
GRANT EXECUTE ON FUNCTION security_internal.app_target_student_ids() TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role;
GRANT EXECUTE ON FUNCTION security_internal.app_has_course_entitlement(UUID) TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role;
GRANT EXECUTE ON FUNCTION security_internal.app_has_package_entitlement(UUID) TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role;

GRANT EXECUTE ON FUNCTION security_internal.upsert_context_signing_key(TEXT, BYTEA) TO newtoz_key_rotator;
GRANT EXECUTE ON FUNCTION security_internal.deactivate_context_signing_key(TEXT) TO newtoz_key_rotator;

-- ============================================================================
-- SECTION E: TABLE GRANTS, 7 COLUMN-LEVEL GRANT/REVOKE RULES & IMMUTABLE LEDGERS
-- ============================================================================

-- Start from clean least-privilege baseline: REVOKE ALL on all public tables from PUBLIC
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

-- 1. newtoz_security_owner (NOLOGIN, NOBYPASSRLS):
--    Column-restricted SELECT on the 7 identity/entitlement tables ONLY + narrow AuditLog INSERT exception
GRANT SELECT (id, role, tenant_id, is_active, deleted_at) ON public."User" TO newtoz_security_owner;
GRANT SELECT (id, user_id, deleted_at) ON public."StudentProfile" TO newtoz_security_owner;
GRANT SELECT (id, user_id, deleted_at) ON public."ParentProfile" TO newtoz_security_owner;
GRANT SELECT (parent_id, student_id, status) ON public."ParentStudentLink" TO newtoz_security_owner;
GRANT SELECT (package_id, course_id) ON public."PackageCourse" TO newtoz_security_owner;
GRANT SELECT (tenant_id, student_id, package_id, status, end_date) ON public."PackageSubscription" TO newtoz_security_owner;
GRANT SELECT (tenant_id, student_id, course_id, status, expires_at) ON public."Enrollment" TO newtoz_security_owner;
GRANT INSERT (id, action, entity_type, entity_id, metadata_json, created_at) ON public."AuditLog" TO newtoz_security_owner;

-- 2. newtoz_broker_role (LOGIN, NOBYPASSRLS):
--    Column-restricted SELECT on User & RevokedToken ONLY; ZERO writes to any table
GRANT SELECT (id, is_active, deleted_at, token_version) ON public."User" TO newtoz_broker_role;
GRANT SELECT (token_hash, expires_at) ON public."RevokedToken" TO newtoz_broker_role;

-- 3. newtoz_key_rotator (LOGIN, NOBYPASSRLS):
--    ZERO direct table grants on any public.* or security_internal.* table

-- 4. newtoz_user_role (api-user / realtime):
--    SELECT/INSERT/UPDATE/DELETE only on user-accessible tables (RLS + col-grants + triggers enforce exact scope)
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public."Tenant",
  public."TenantFeatureConfig",
  public."TenantSubscription",
  public."FileAsset",
  public."TeacherProfile",
  public."StudentProfile",
  public."ParentProfile",
  public."ParentStudentLink",
  public."Package",
  public."PackageCourse",
  public."PackageSubscription",
  public."PaymentTransaction",
  public."Course",
  public."CourseModule",
  public."Lesson",
  public."Enrollment",
  public."StudentLessonCompletion",
  public."Assignment",
  public."AssignmentSubmission",
  public."Quiz",
  public."QuizQuestion",
  public."QuizQuestionAnswer",
  public."QuizAttempt",
  public."LiveClassSession",
  public."LiveClassAttendance",
  public."LibraryResource",
  public."SavedLibraryResource",
  public."Announcement",
  public."AnnouncementRead",
  public."ChatMessage",
  public."Notification",
  public."NotificationChannelConfig",
  public."NotificationTemplate",
  public."ReferralSettings",
  public."StudentReferral",
  public."ReferralOffer",
  public."ReferralOfferAssignment",
  public."SportsLocation",
  public."SportsEvent",
  public."SportsDiscipline",
  public."SportsRegistration",
  public."SportsTeam",
  public."SportsTournament",
  public."SportsFixture",
  public."SportsRegistrationPayment",
  public."SportsTeamMember",
  public."SportsTeamInvitation",
  public."AthleteProfile",
  public."TournamentBracket",
  public."BracketMatch",
  public."LiveMatchUpdate"
TO newtoz_user_role;

GRANT SELECT ON public."User" TO newtoz_user_role;

-- 5. newtoz_admin_role (api-admin — Central ADMIN only; denied SuperAdminProfile, NotificationChannelConfig, auth tokens)
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public."User",
  public."Tenant",
  public."TenantFeatureConfig",
  public."TenantSubscription",
  public."FileAsset",
  public."TeacherProfile",
  public."StudentProfile",
  public."ParentProfile",
  public."ParentStudentLink",
  public."Package",
  public."PackageCourse",
  public."PackageSubscription",
  public."PaymentTransaction",
  public."Course",
  public."CourseModule",
  public."Lesson",
  public."Enrollment",
  public."StudentLessonCompletion",
  public."Assignment",
  public."AssignmentSubmission",
  public."Quiz",
  public."QuizQuestion",
  public."QuizQuestionAnswer",
  public."QuizAttempt",
  public."LiveClassSession",
  public."LiveClassAttendance",
  public."LibraryResource",
  public."SavedLibraryResource",
  public."Announcement",
  public."AnnouncementRead",
  public."ChatMessage",
  public."Notification",
  public."NotificationTemplate",
  public."NotificationDispatch",
  public."ReferralSettings",
  public."StudentReferral",
  public."ReferralOffer",
  public."ReferralOfferAssignment",
  public."SportsLocation",
  public."SportsEvent",
  public."SportsDiscipline",
  public."SportsRegistration",
  public."SportsTeam",
  public."SportsTournament",
  public."SportsFixture",
  public."SportsRegistrationPayment",
  public."SportsTeamMember",
  public."SportsTeamInvitation",
  public."AthleteProfile",
  public."TournamentBracket",
  public."BracketMatch",
  public."LiveMatchUpdate"
TO newtoz_admin_role;

GRANT SELECT, INSERT ON public."AuditLog" TO newtoz_admin_role;
GRANT SELECT ON public."NotificationDeliveryAttempt", public."PaymentWebhookEvent" TO newtoz_admin_role;

-- 6. newtoz_superadmin_role (api-superadmin)
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO newtoz_superadmin_role;
REVOKE ALL ON public."RefreshToken", public."RevokedToken", public."EmailVerificationToken" FROM newtoz_superadmin_role;

-- 7. newtoz_worker_role (general background worker)
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public."User",
  public."RefreshToken",
  public."RevokedToken",
  public."EmailVerificationToken",
  public."Tenant",
  public."TenantFeatureConfig",
  public."TenantSubscription",
  public."FileAsset",
  public."TeacherProfile",
  public."StudentProfile",
  public."ParentProfile",
  public."PackageSubscription",
  public."PaymentTransaction",
  public."Enrollment",
  public."Quiz",
  public."QuizQuestion",
  public."QuizQuestionAnswer",
  public."QuizAttempt",
  public."Notification",
  public."NotificationChannelConfig",
  public."NotificationTemplate",
  public."NotificationDispatch",
  public."StudentReferral",
  public."ReferralOfferAssignment"
TO newtoz_worker_role;

GRANT INSERT ON public."AuditLog", public."NotificationDeliveryAttempt" TO newtoz_worker_role;
GRANT SELECT ON public."NotificationDeliveryAttempt" TO newtoz_worker_role;
GRANT SELECT, INSERT ON public."PaymentWebhookEvent" TO newtoz_worker_role;

-- ============================================================================
-- 7 COLUMN-LEVEL GRANT/REVOKE UPDATE RULES
-- ============================================================================

-- Col-Rule 1: User
REVOKE UPDATE ON public."User" FROM newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role;
GRANT UPDATE (first_name, last_name, avatar_url, updated_at) ON public."User" TO newtoz_user_role;
GRANT UPDATE (first_name, last_name, avatar_url, updated_at, is_active, deleted_at) ON public."User" TO newtoz_admin_role, newtoz_superadmin_role;

-- Col-Rule 2: Notification
REVOKE UPDATE ON public."Notification" FROM newtoz_user_role;
GRANT UPDATE (is_read, read_at) ON public."Notification" TO newtoz_user_role;

-- Col-Rule 3: LiveClassAttendance
REVOKE UPDATE ON public."LiveClassAttendance" FROM newtoz_user_role;
GRANT UPDATE (left_at, duration_seconds, updated_at) ON public."LiveClassAttendance" TO newtoz_user_role;

-- Col-Rule 4: StudentProfile (immutable identity/referral columns revoked from newtoz_user_role)
REVOKE UPDATE ON public."StudentProfile" FROM newtoz_user_role;
GRANT UPDATE (phone_number, grade_level, section, medium, district, dob, gender, address, bio, updated_at)
  ON public."StudentProfile" TO newtoz_user_role;

-- Col-Rule 5: PackageSubscription (approval columns only for newtoz_user_role)
REVOKE UPDATE ON public."PackageSubscription" FROM newtoz_user_role;
GRANT UPDATE (status, approved_by_user_id, approved_at, receipt_no, payment_notes, start_date, end_date, updated_at)
  ON public."PackageSubscription" TO newtoz_user_role;

-- Col-Rule 6: FileAsset (lifecycle columns only for newtoz_user_role)
REVOKE UPDATE ON public."FileAsset" FROM newtoz_user_role;
GRANT UPDATE (status, updated_at, deleted_at) ON public."FileAsset" TO newtoz_user_role;

-- Col-Rule 7: PaymentWebhookEvent (worker-only processed_at/processing_error updates)
REVOKE UPDATE ON public."PaymentWebhookEvent" FROM newtoz_worker_role, newtoz_superadmin_role, newtoz_admin_role, newtoz_user_role;
GRANT UPDATE (processed_at, processing_error) ON public."PaymentWebhookEvent" TO newtoz_worker_role;

-- ============================================================================
-- IMMUTABLE LEDGER RESTRICTIONS (ALL NON-MIGRATOR ROLES)
-- ============================================================================

REVOKE UPDATE, DELETE, TRUNCATE ON public."AuditLog" FROM
  PUBLIC, newtoz_user_role, newtoz_broker_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role, newtoz_security_owner, newtoz_key_rotator;

REVOKE UPDATE, DELETE, TRUNCATE ON public."NotificationDeliveryAttempt" FROM
  PUBLIC, newtoz_user_role, newtoz_broker_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role, newtoz_security_owner, newtoz_key_rotator;

REVOKE DELETE, TRUNCATE ON public."PaymentWebhookEvent" FROM
  PUBLIC, newtoz_user_role, newtoz_broker_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role, newtoz_security_owner, newtoz_key_rotator;

-- ============================================================================
-- SECTION F: ALL 8 BEFORE UPDATE TRIGGERS
-- ============================================================================

-- Trigger 1: enforce_user_column_update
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
CREATE TRIGGER trg_enforce_user_column_update
  BEFORE UPDATE ON public."User"
  FOR EACH ROW EXECUTE FUNCTION security_internal.enforce_user_column_update();

-- Trigger 2: enforce_assignment_submission_update
CREATE OR REPLACE FUNCTION security_internal.enforce_assignment_submission_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role') THEN
    RETURN NEW;
  END IF;

  IF NOT security_internal.app_context_is_valid() THEN
    RAISE EXCEPTION 'Verified context required for AssignmentSubmission update' USING ERRCODE = '42501';
  END IF;

  v_role := pg_catalog.current_setting('app.verified_role', TRUE);

  IF v_role = 'STUDENT' THEN
    IF OLD.status NOT IN ('NOT_SUBMITTED', 'SUBMITTED') THEN
      RAISE EXCEPTION 'Student cannot modify graded AssignmentSubmission' USING ERRCODE = '42501';
    END IF;
    IF NEW.marks_obtained IS DISTINCT FROM OLD.marks_obtained
       OR NEW.teacher_feedback IS DISTINCT FROM OLD.teacher_feedback
       OR NEW.marked_at IS DISTINCT FROM OLD.marked_at
       OR NEW.student_id IS DISTINCT FROM OLD.student_id
       OR NEW.assignment_id IS DISTINCT FROM OLD.assignment_id
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.status NOT IN ('NOT_SUBMITTED', 'SUBMITTED') THEN
      RAISE EXCEPTION 'Student cannot modify grading columns on AssignmentSubmission' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  ELSIF v_role = 'TEACHER' THEN
    IF NEW.text_content IS DISTINCT FROM OLD.text_content
       OR NEW.submission_file_asset_id IS DISTINCT FROM OLD.submission_file_asset_id
       OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
       OR NEW.student_id IS DISTINCT FROM OLD.student_id
       OR NEW.assignment_id IS DISTINCT FROM OLD.assignment_id
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.status NOT IN ('MARKED', 'RESULT_RELEASED') THEN
      RAISE EXCEPTION 'Tutor can only update grading columns on AssignmentSubmission' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Unauthorized AssignmentSubmission update' USING ERRCODE = '42501';
END;
$$;
ALTER FUNCTION security_internal.enforce_assignment_submission_update() OWNER TO newtoz_security_owner;
CREATE TRIGGER trg_enforce_assignment_submission_update
  BEFORE UPDATE ON public."AssignmentSubmission"
  FOR EACH ROW EXECUTE FUNCTION security_internal.enforce_assignment_submission_update();

-- Trigger 3: enforce_chat_message_asymmetric_update
CREATE OR REPLACE FUNCTION security_internal.enforce_chat_message_asymmetric_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_uid TEXT;
BEGIN
  IF current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role') THEN
    RETURN NEW;
  END IF;

  IF NOT security_internal.app_context_is_valid() THEN
    RAISE EXCEPTION 'Verified context required for ChatMessage update' USING ERRCODE = '42501';
  END IF;

  IF NEW.content IS DISTINCT FROM OLD.content
     OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
     OR NEW.receiver_id IS DISTINCT FROM OLD.receiver_id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'ChatMessage content and participants are immutable' USING ERRCODE = '42501';
  END IF;

  v_uid := pg_catalog.current_setting('app.verified_user_id', TRUE);

  IF OLD.receiver_id::TEXT = v_uid THEN
    IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
      RAISE EXCEPTION 'Receiver can only update read_at on ChatMessage' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  ELSIF OLD.sender_id::TEXT = v_uid THEN
    IF NEW.read_at IS DISTINCT FROM OLD.read_at THEN
      RAISE EXCEPTION 'Sender can only soft-delete ChatMessage' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Unauthorized ChatMessage update' USING ERRCODE = '42501';
END;
$$;
ALTER FUNCTION security_internal.enforce_chat_message_asymmetric_update() OWNER TO newtoz_security_owner;
CREATE TRIGGER trg_enforce_chat_message_asymmetric_update
  BEFORE UPDATE ON public."ChatMessage"
  FOR EACH ROW EXECUTE FUNCTION security_internal.enforce_chat_message_asymmetric_update();

-- Trigger 4: enforce_parent_student_link_transition
CREATE OR REPLACE FUNCTION security_internal.enforce_parent_student_link_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_sid TEXT;
  v_pid TEXT;
BEGIN
  IF NEW.parent_id IS DISTINCT FROM OLD.parent_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'ParentStudentLink participant FKs are immutable' USING ERRCODE = '42501';
  END IF;

  IF current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role') THEN
    RETURN NEW;
  END IF;

  IF NOT security_internal.app_context_is_valid() THEN
    RAISE EXCEPTION 'Verified context required for ParentStudentLink update' USING ERRCODE = '42501';
  END IF;

  v_sid := pg_catalog.current_setting('app.verified_student_id', TRUE);
  v_pid := pg_catalog.current_setting('app.verified_parent_id', TRUE);

  IF OLD.status = 'PENDING' AND NEW.status IN ('ACTIVE', 'REJECTED') THEN
    IF OLD.student_id::TEXT <> v_sid THEN
      RAISE EXCEPTION 'Only the target student can accept or reject a guardian link request' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  ELSIF NEW.status = 'REVOKED' THEN
    IF OLD.status = 'PENDING' AND OLD.parent_id::TEXT = v_pid THEN
      RETURN NEW;
    ELSIF OLD.status = 'ACTIVE' AND (OLD.parent_id::TEXT = v_pid OR OLD.student_id::TEXT = v_sid) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Unauthorized ParentStudentLink revocation' USING ERRCODE = '42501';
  END IF;

  RAISE EXCEPTION 'Invalid ParentStudentLink status transition (% -> %)', OLD.status, NEW.status USING ERRCODE = '42501';
END;
$$;
ALTER FUNCTION security_internal.enforce_parent_student_link_transition() OWNER TO newtoz_security_owner;
CREATE TRIGGER trg_enforce_parent_student_link_transition
  BEFORE UPDATE ON public."ParentStudentLink"
  FOR EACH ROW EXECUTE FUNCTION security_internal.enforce_parent_student_link_transition();

-- Trigger 5: enforce_tenant_column_update
CREATE OR REPLACE FUNCTION security_internal.enforce_tenant_column_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, security_internal
AS $$
BEGIN
  IF current_user = 'newtoz_superadmin_role' THEN
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.plan IS DISTINCT FROM OLD.plan
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.slug IS DISTINCT FROM OLD.slug
     OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'Only SUPER_ADMIN may modify Tenant status, plan, type, slug, or deleted_at' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;
ALTER FUNCTION security_internal.enforce_tenant_column_update() OWNER TO newtoz_security_owner;
CREATE TRIGGER trg_enforce_tenant_column_update
  BEFORE UPDATE ON public."Tenant"
  FOR EACH ROW EXECUTE FUNCTION security_internal.enforce_tenant_column_update();

-- Trigger 6: enforce_teacher_profile_update
CREATE OR REPLACE FUNCTION security_internal.enforce_teacher_profile_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, security_internal
AS $$
BEGIN
  IF current_user = 'newtoz_user_role' THEN
    IF NEW.is_verified IS DISTINCT FROM OLD.is_verified
       OR NEW.rating IS DISTINCT FROM OLD.rating
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
      RAISE EXCEPTION 'Tutor cannot self-verify or alter protected TeacherProfile columns' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION security_internal.enforce_teacher_profile_update() OWNER TO newtoz_security_owner;
CREATE TRIGGER trg_enforce_teacher_profile_update
  BEFORE UPDATE ON public."TeacherProfile"
  FOR EACH ROW EXECUTE FUNCTION security_internal.enforce_teacher_profile_update();

-- Trigger 7: enforce_student_profile_update
CREATE OR REPLACE FUNCTION security_internal.enforce_student_profile_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, security_internal
AS $$
BEGIN
  IF current_user = 'newtoz_user_role' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.student_id_no IS DISTINCT FROM OLD.student_id_no
       OR NEW.referral_code IS DISTINCT FROM OLD.referral_code
       OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
      RAISE EXCEPTION 'Student cannot modify immutable StudentProfile columns or deleted_at' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION security_internal.enforce_student_profile_update() OWNER TO newtoz_security_owner;
CREATE TRIGGER trg_enforce_student_profile_update
  BEFORE UPDATE ON public."StudentProfile"
  FOR EACH ROW EXECUTE FUNCTION security_internal.enforce_student_profile_update();

-- Trigger 8: enforce_sports_invitation_update
CREATE OR REPLACE FUNCTION security_internal.enforce_sports_invitation_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_uid TEXT;
BEGIN
  IF current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role') THEN
    RETURN NEW;
  END IF;

  IF NOT security_internal.app_context_is_valid() THEN
    RAISE EXCEPTION 'Verified context required for SportsTeamInvitation update' USING ERRCODE = '42501';
  END IF;

  v_uid := pg_catalog.current_setting('app.verified_user_id', TRUE);

  IF OLD.user_id::TEXT = v_uid THEN
    IF NEW.team_id IS DISTINCT FROM OLD.team_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.invite_code IS DISTINCT FROM OLD.invite_code
       OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
       OR OLD.status <> 'PENDING'
       OR NEW.status NOT IN ('ACCEPTED', 'REJECTED') THEN
      RAISE EXCEPTION 'Invited student may only accept or reject a PENDING SportsTeamInvitation' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;
ALTER FUNCTION security_internal.enforce_sports_invitation_update() OWNER TO newtoz_security_owner;
CREATE TRIGGER trg_enforce_sports_invitation_update
  BEFORE UPDATE ON public."SportsTeamInvitation"
  FOR EACH ROW EXECUTE FUNCTION security_internal.enforce_sports_invitation_update();

-- ============================================================================
-- SECTION G: ENABLE + FORCE ROW LEVEL SECURITY ON ALL 60 PUBLIC TABLES
--            & ALL 240 OPERATION-LEVEL RLS POLICIES (60 x 4)
-- ============================================================================

DO $$
DECLARE
  v_tbl TEXT;
  v_tables TEXT[] := ARRAY[
    'User','RefreshToken','RevokedToken','EmailVerificationToken',
    'Tenant','TenantFeatureConfig','TenantSubscription','SuperAdminProfile',
    'FileAsset','AuditLog','TeacherProfile',
    'Package','PackageCourse','PackageSubscription','PaymentTransaction','PaymentWebhookEvent',
    'Course','CourseModule','Lesson','Enrollment',
    'StudentProfile','StudentLessonCompletion',
    'ParentProfile','ParentStudentLink',
    'Assignment','AssignmentSubmission',
    'Quiz','QuizQuestion','QuizQuestionAnswer','QuizAttempt',
    'LiveClassSession','LiveClassAttendance',
    'LibraryResource','SavedLibraryResource',
    'Announcement','AnnouncementRead','ChatMessage','Notification',
    'NotificationChannelConfig','NotificationTemplate','NotificationDispatch','NotificationDeliveryAttempt',
    'ReferralSettings','StudentReferral','ReferralOffer','ReferralOfferAssignment',
    'SportsLocation','SportsEvent','SportsDiscipline','SportsRegistration',
    'SportsTeam','SportsTournament','SportsFixture','SportsRegistrationPayment',
    'SportsTeamMember','SportsTeamInvitation','AthleteProfile',
    'TournamentBracket','BracketMatch','LiveMatchUpdate'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', v_tbl);
  END LOOP;
END
$$;

-- ----------------------------------------------------------------------------
-- MODULE 1: auth (Models 1-4 -> Policies 1-16)
-- ----------------------------------------------------------------------------

-- 1. User
CREATE POLICY rls_user_select ON public."User" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role', 'newtoz_broker_role', 'newtoz_security_owner')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND id::TEXT = current_setting('app.verified_user_id', TRUE))
);
CREATE POLICY rls_user_insert ON public."User" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role')
);
CREATE POLICY rls_user_update ON public."User" FOR UPDATE USING (
  current_user IN ('newtoz_worker_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_admin_role' AND role NOT IN ('ADMIN', 'SUPER_ADMIN'))
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND id::TEXT = current_setting('app.verified_user_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_worker_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_admin_role' AND role NOT IN ('ADMIN', 'SUPER_ADMIN'))
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND id::TEXT = current_setting('app.verified_user_id', TRUE))
);
CREATE POLICY rls_user_delete ON public."User" FOR DELETE USING (FALSE);

-- 2. RefreshToken
CREATE POLICY rls_refresh_token_select ON public."RefreshToken" FOR SELECT USING (current_user = 'newtoz_worker_role');
CREATE POLICY rls_refresh_token_insert ON public."RefreshToken" FOR INSERT WITH CHECK (current_user = 'newtoz_worker_role');
CREATE POLICY rls_refresh_token_update ON public."RefreshToken" FOR UPDATE USING (current_user = 'newtoz_worker_role') WITH CHECK (current_user = 'newtoz_worker_role');
CREATE POLICY rls_refresh_token_delete ON public."RefreshToken" FOR DELETE USING (current_user = 'newtoz_worker_role');

-- 3. RevokedToken
CREATE POLICY rls_revoked_token_select ON public."RevokedToken" FOR SELECT USING (current_user IN ('newtoz_worker_role', 'newtoz_broker_role'));
CREATE POLICY rls_revoked_token_insert ON public."RevokedToken" FOR INSERT WITH CHECK (current_user = 'newtoz_worker_role');
CREATE POLICY rls_revoked_token_update ON public."RevokedToken" FOR UPDATE USING (FALSE);
CREATE POLICY rls_revoked_token_delete ON public."RevokedToken" FOR DELETE USING (current_user = 'newtoz_worker_role');

-- 4. EmailVerificationToken
CREATE POLICY rls_email_verif_select ON public."EmailVerificationToken" FOR SELECT USING (current_user = 'newtoz_worker_role');
CREATE POLICY rls_email_verif_insert ON public."EmailVerificationToken" FOR INSERT WITH CHECK (current_user = 'newtoz_worker_role');
CREATE POLICY rls_email_verif_update ON public."EmailVerificationToken" FOR UPDATE USING (current_user = 'newtoz_worker_role') WITH CHECK (current_user = 'newtoz_worker_role');
CREATE POLICY rls_email_verif_delete ON public."EmailVerificationToken" FOR DELETE USING (current_user = 'newtoz_worker_role');

-- ----------------------------------------------------------------------------
-- MODULE 2: tenant (Models 5-8 -> Policies 17-32)
-- ----------------------------------------------------------------------------

-- 5. Tenant
CREATE POLICY rls_tenant_select ON public."Tenant" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND status = 'ACTIVE' AND deleted_at IS NULL)
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_tenant_insert ON public."Tenant" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_worker_role', 'newtoz_superadmin_role')
);
CREATE POLICY rls_tenant_update ON public."Tenant" FOR UPDATE USING (
  current_user = 'newtoz_superadmin_role'
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND id::TEXT = current_setting('app.verified_tenant_id', TRUE))
) WITH CHECK (
  current_user = 'newtoz_superadmin_role'
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_tenant_delete ON public."Tenant" FOR DELETE USING (FALSE);

-- 6. TenantFeatureConfig
CREATE POLICY rls_tenant_feature_cfg_select ON public."TenantFeatureConfig" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_tenant_feature_cfg_insert ON public."TenantFeatureConfig" FOR INSERT WITH CHECK (current_user IN ('newtoz_superadmin_role', 'newtoz_worker_role'));
CREATE POLICY rls_tenant_feature_cfg_update ON public."TenantFeatureConfig" FOR UPDATE USING (current_user = 'newtoz_superadmin_role') WITH CHECK (current_user = 'newtoz_superadmin_role');
CREATE POLICY rls_tenant_feature_cfg_delete ON public."TenantFeatureConfig" FOR DELETE USING (FALSE);

-- 7. TenantSubscription
CREATE POLICY rls_tenant_sub_select ON public."TenantSubscription" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_tenant_sub_insert ON public."TenantSubscription" FOR INSERT WITH CHECK (
  current_user = 'newtoz_superadmin_role'
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE) AND status = 'PENDING')
);
CREATE POLICY rls_tenant_sub_update ON public."TenantSubscription" FOR UPDATE USING (current_user IN ('newtoz_superadmin_role', 'newtoz_worker_role')) WITH CHECK (current_user IN ('newtoz_superadmin_role', 'newtoz_worker_role'));
CREATE POLICY rls_tenant_sub_delete ON public."TenantSubscription" FOR DELETE USING (FALSE);

-- 8. SuperAdminProfile
CREATE POLICY rls_superadmin_profile_select ON public."SuperAdminProfile" FOR SELECT USING (current_user = 'newtoz_superadmin_role');
CREATE POLICY rls_superadmin_profile_insert ON public."SuperAdminProfile" FOR INSERT WITH CHECK (current_user = 'newtoz_superadmin_role');
CREATE POLICY rls_superadmin_profile_update ON public."SuperAdminProfile" FOR UPDATE USING (current_user = 'newtoz_superadmin_role') WITH CHECK (current_user = 'newtoz_superadmin_role');
CREATE POLICY rls_superadmin_profile_delete ON public."SuperAdminProfile" FOR DELETE USING (FALSE);

-- ----------------------------------------------------------------------------
-- MODULE 3-5: files, admin, tutor (Models 9-11 -> Policies 33-44)
-- ----------------------------------------------------------------------------

-- 9. FileAsset
CREATE POLICY rls_file_asset_select ON public."FileAsset" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR uploader_id::TEXT = current_setting('app.verified_user_id', TRUE)
  ))
);
CREATE POLICY rls_file_asset_insert ON public."FileAsset" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND uploader_id::TEXT = current_setting('app.verified_user_id', TRUE))
);
CREATE POLICY rls_file_asset_update ON public."FileAsset" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR uploader_id::TEXT = current_setting('app.verified_user_id', TRUE)
  ))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid())
);
CREATE POLICY rls_file_asset_delete ON public."FileAsset" FOR DELETE USING (FALSE);

-- 10. AuditLog (narrow SEC INSERT exception for CONFIG_UPDATE / CONTEXT_SIGNING_KEY only)
CREATE POLICY rls_audit_log_select ON public."AuditLog" FOR SELECT USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_audit_log_insert ON public."AuditLog" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_security_owner' AND action = 'CONFIG_UPDATE' AND entity_type = 'CONTEXT_SIGNING_KEY')
);
CREATE POLICY rls_audit_log_update ON public."AuditLog" FOR UPDATE USING (FALSE);
CREATE POLICY rls_audit_log_delete ON public."AuditLog" FOR DELETE USING (FALSE);

-- 11. TeacherProfile
CREATE POLICY rls_teacher_profile_select ON public."TeacherProfile" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
  OR (current_user = 'newtoz_user_role' AND is_verified = TRUE AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id = tenant_id AND t.status = 'ACTIVE' AND t.type = 'SOLO_TUTOR' AND t.deleted_at IS NULL))
);
CREATE POLICY rls_teacher_profile_insert ON public."TeacherProfile" FOR INSERT WITH CHECK (current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_teacher_profile_update ON public."TeacherProfile" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND user_id::TEXT = current_setting('app.verified_user_id', TRUE) AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND user_id::TEXT = current_setting('app.verified_user_id', TRUE) AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_teacher_profile_delete ON public."TeacherProfile" FOR DELETE USING (FALSE);

-- ----------------------------------------------------------------------------
-- MODULE 6: commerce (Models 12-16 -> Policies 45-64)
-- ----------------------------------------------------------------------------

-- 12. Package
CREATE POLICY rls_package_select ON public."Package" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
  OR (current_user = 'newtoz_user_role' AND is_published = TRUE AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id = tenant_id AND t.status = 'ACTIVE' AND t.deleted_at IS NULL))
);
CREATE POLICY rls_package_insert ON public."Package" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_package_update ON public."Package" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_package_delete ON public."Package" FOR DELETE USING (FALSE);

-- 13. PackageCourse
CREATE POLICY rls_package_course_select ON public."PackageCourse" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_security_owner')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
  OR (current_user = 'newtoz_user_role' AND EXISTS (SELECT 1 FROM public."Package" p WHERE p.id = package_id AND p.is_published = TRUE AND p.deleted_at IS NULL))
);
CREATE POLICY rls_package_course_insert ON public."PackageCourse" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_package_course_update ON public."PackageCourse" FOR UPDATE USING (FALSE);
CREATE POLICY rls_package_course_delete ON public."PackageCourse" FOR DELETE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);

-- 14. PackageSubscription
CREATE POLICY rls_package_sub_select ON public."PackageSubscription" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role', 'newtoz_security_owner')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND student_id = ANY(security_internal.app_target_student_ids()))
  ))
);
CREATE POLICY rls_package_sub_insert ON public."PackageSubscription" FOR INSERT WITH CHECK (
  current_user = 'newtoz_worker_role'
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND student_id = ANY(security_internal.app_target_student_ids()) AND status = 'PENDING')
);
CREATE POLICY rls_package_sub_update ON public."PackageSubscription" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_package_sub_delete ON public."PackageSubscription" FOR DELETE USING (FALSE);

-- 15. PaymentTransaction
CREATE POLICY rls_payment_tx_select ON public."PaymentTransaction" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND (
      EXISTS (SELECT 1 FROM public."PackageSubscription" ps WHERE ps.id = package_subscription_id AND ps.student_id = ANY(security_internal.app_target_student_ids()))
      OR EXISTS (SELECT 1 FROM public."SportsRegistrationPayment" sp JOIN public."SportsRegistration" sr ON sr.id = sp.registration_id WHERE sp.id = sports_payment_id AND sr.user_id::TEXT = current_setting('app.verified_user_id', TRUE))
    ))
  ))
);
CREATE POLICY rls_payment_tx_insert ON public."PaymentTransaction" FOR INSERT WITH CHECK (
  current_user = 'newtoz_worker_role'
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid())
);
CREATE POLICY rls_payment_tx_update ON public."PaymentTransaction" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_payment_tx_delete ON public."PaymentTransaction" FOR DELETE USING (FALSE);

-- 16. PaymentWebhookEvent
CREATE POLICY rls_payment_webhook_select ON public."PaymentWebhookEvent" FOR SELECT USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role'));
CREATE POLICY rls_payment_webhook_insert ON public."PaymentWebhookEvent" FOR INSERT WITH CHECK (current_user = 'newtoz_worker_role');
CREATE POLICY rls_payment_webhook_update ON public."PaymentWebhookEvent" FOR UPDATE USING (current_user = 'newtoz_worker_role') WITH CHECK (current_user = 'newtoz_worker_role');
CREATE POLICY rls_payment_webhook_delete ON public."PaymentWebhookEvent" FOR DELETE USING (FALSE);

-- ----------------------------------------------------------------------------
-- MODULE 7: courses (Models 17-20 -> Policies 65-80)
-- ----------------------------------------------------------------------------

-- 17. Course
CREATE POLICY rls_course_select ON public."Course" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
  OR (current_user = 'newtoz_user_role' AND is_published = TRUE AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id = tenant_id AND t.status = 'ACTIVE' AND t.deleted_at IS NULL))
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND security_internal.app_has_course_entitlement(id))
);
CREATE POLICY rls_course_insert ON public."Course" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_course_update ON public."Course" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_course_delete ON public."Course" FOR DELETE USING (FALSE);

-- 18. CourseModule
CREATE POLICY rls_course_module_select ON public."CourseModule" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
  OR (current_user = 'newtoz_user_role' AND is_published = TRUE AND deleted_at IS NULL AND security_internal.app_has_course_entitlement(course_id))
  OR (current_user = 'newtoz_user_role' AND is_published = TRUE AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM public."Lesson" l WHERE l.module_id = "CourseModule".id AND l.is_free_preview = TRUE AND l.is_published = TRUE AND l.deleted_at IS NULL))
);
CREATE POLICY rls_course_module_insert ON public."CourseModule" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_course_module_update ON public."CourseModule" FOR UPDATE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
) WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_course_module_delete ON public."CourseModule" FOR DELETE USING (FALSE);

-- 19. Lesson
CREATE POLICY rls_lesson_select ON public."Lesson" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
  OR (current_user = 'newtoz_user_role' AND is_free_preview = TRUE AND is_published = TRUE AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM public."Course" c JOIN public."CourseModule" m ON m.course_id = c.id WHERE c.id = "Lesson".course_id AND m.id = "Lesson".module_id AND c.is_published = TRUE AND c.deleted_at IS NULL AND m.is_published = TRUE AND m.deleted_at IS NULL))
  OR (current_user = 'newtoz_user_role' AND is_published = TRUE AND deleted_at IS NULL AND security_internal.app_has_course_entitlement(course_id))
);
CREATE POLICY rls_lesson_insert ON public."Lesson" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_lesson_update ON public."Lesson" FOR UPDATE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
) WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_lesson_delete ON public."Lesson" FOR DELETE USING (FALSE);

-- 20. Enrollment
CREATE POLICY rls_enrollment_select ON public."Enrollment" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role', 'newtoz_security_owner')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND student_id = ANY(security_internal.app_target_student_ids()))
  ))
);
CREATE POLICY rls_enrollment_insert ON public."Enrollment" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_enrollment_update ON public."Enrollment" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_enrollment_delete ON public."Enrollment" FOR DELETE USING (FALSE);

-- ----------------------------------------------------------------------------
-- MODULES 8-11: student, parent, assignments, quizzes (Models 21-30 -> Policies 81-120)
-- ----------------------------------------------------------------------------

-- 21. StudentProfile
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
CREATE POLICY rls_student_profile_insert ON public."StudentProfile" FOR INSERT WITH CHECK (current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_student_profile_update ON public."StudentProfile" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE))
);
CREATE POLICY rls_student_profile_delete ON public."StudentProfile" FOR DELETE USING (FALSE);

-- 22. StudentLessonCompletion
CREATE POLICY rls_student_lesson_comp_select ON public."StudentLessonCompletion" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND student_id = ANY(security_internal.app_target_student_ids()))
  ))
);
CREATE POLICY rls_student_lesson_comp_insert ON public."StudentLessonCompletion" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'STUDENT' AND student_id::TEXT = current_setting('app.verified_student_id', TRUE) AND security_internal.app_has_course_entitlement(course_id)
);
CREATE POLICY rls_student_lesson_comp_update ON public."StudentLessonCompletion" FOR UPDATE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'STUDENT' AND student_id::TEXT = current_setting('app.verified_student_id', TRUE)
) WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'STUDENT' AND student_id::TEXT = current_setting('app.verified_student_id', TRUE)
);
CREATE POLICY rls_student_lesson_comp_delete ON public."StudentLessonCompletion" FOR DELETE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'STUDENT' AND student_id::TEXT = current_setting('app.verified_student_id', TRUE)
);

-- 23. ParentProfile
CREATE POLICY rls_parent_profile_select ON public."ParentProfile" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role', 'newtoz_security_owner')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE))
);
CREATE POLICY rls_parent_profile_insert ON public."ParentProfile" FOR INSERT WITH CHECK (current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_parent_profile_update ON public."ParentProfile" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE))
);
CREATE POLICY rls_parent_profile_delete ON public."ParentProfile" FOR DELETE USING (FALSE);

-- 24. ParentStudentLink
CREATE POLICY rls_parent_student_link_select ON public."ParentStudentLink" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_security_owner')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    parent_id::TEXT = current_setting('app.verified_parent_id', TRUE)
    OR student_id::TEXT = current_setting('app.verified_student_id', TRUE)
  ))
);
CREATE POLICY rls_parent_student_link_insert ON public."ParentStudentLink" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'PARENT' AND parent_id::TEXT = current_setting('app.verified_parent_id', TRUE) AND status = 'PENDING')
);
CREATE POLICY rls_parent_student_link_update ON public."ParentStudentLink" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    parent_id::TEXT = current_setting('app.verified_parent_id', TRUE)
    OR student_id::TEXT = current_setting('app.verified_student_id', TRUE)
  ))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid())
);
CREATE POLICY rls_parent_student_link_delete ON public."ParentStudentLink" FOR DELETE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));

-- 25. Assignment
CREATE POLICY rls_assignment_select ON public."Assignment" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND status = 'PUBLISHED' AND deleted_at IS NULL AND security_internal.app_has_course_entitlement(course_id))
  ))
);
CREATE POLICY rls_assignment_insert ON public."Assignment" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_assignment_update ON public."Assignment" FOR UPDATE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
) WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_assignment_delete ON public."Assignment" FOR DELETE USING (FALSE);

-- 26. AssignmentSubmission
CREATE POLICY rls_assignment_sub_select ON public."AssignmentSubmission" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND student_id = ANY(security_internal.app_target_student_ids()))
  ))
);
CREATE POLICY rls_assignment_sub_insert ON public."AssignmentSubmission" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'STUDENT' AND student_id::TEXT = current_setting('app.verified_student_id', TRUE)
  AND EXISTS (SELECT 1 FROM public."Assignment" a WHERE a.id = assignment_id AND a.status = 'PUBLISHED' AND a.deleted_at IS NULL AND security_internal.app_has_course_entitlement(a.course_id))
);
CREATE POLICY rls_assignment_sub_update ON public."AssignmentSubmission" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_setting('app.verified_role', TRUE) = 'STUDENT' AND student_id::TEXT = current_setting('app.verified_student_id', TRUE))
  ))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid())
);
CREATE POLICY rls_assignment_sub_delete ON public."AssignmentSubmission" FOR DELETE USING (FALSE);

-- 27. Quiz
CREATE POLICY rls_quiz_select ON public."Quiz" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND status = 'PUBLISHED' AND deleted_at IS NULL AND security_internal.app_has_course_entitlement(course_id))
  ))
);
CREATE POLICY rls_quiz_insert ON public."Quiz" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_quiz_update ON public."Quiz" FOR UPDATE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
) WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_quiz_delete ON public."Quiz" FOR DELETE USING (FALSE);

-- 28. QuizQuestion
CREATE POLICY rls_quiz_question_select ON public."QuizQuestion" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND EXISTS (SELECT 1 FROM public."Quiz" q WHERE q.id = quiz_id AND q.status = 'PUBLISHED' AND q.deleted_at IS NULL AND security_internal.app_has_course_entitlement(q.course_id)))
  ))
);
CREATE POLICY rls_quiz_question_insert ON public."QuizQuestion" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_quiz_question_update ON public."QuizQuestion" FOR UPDATE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
) WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_quiz_question_delete ON public."QuizQuestion" FOR DELETE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);

-- 29. QuizQuestionAnswer (Permanently invisible to STUDENT & PARENT)
CREATE POLICY rls_quiz_answer_select ON public."QuizQuestionAnswer" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_quiz_answer_insert ON public."QuizQuestionAnswer" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_quiz_answer_update ON public."QuizQuestionAnswer" FOR UPDATE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
) WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_quiz_answer_delete ON public."QuizQuestionAnswer" FOR DELETE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);

-- 30. QuizAttempt (INSERT by newtoz_worker_role ONLY)
CREATE POLICY rls_quiz_attempt_select ON public."QuizAttempt" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND student_id = ANY(security_internal.app_target_student_ids()))
  ))
);
CREATE POLICY rls_quiz_attempt_insert ON public."QuizAttempt" FOR INSERT WITH CHECK (current_user = 'newtoz_worker_role');
CREATE POLICY rls_quiz_attempt_update ON public."QuizAttempt" FOR UPDATE USING (FALSE);
CREATE POLICY rls_quiz_attempt_delete ON public."QuizAttempt" FOR DELETE USING (FALSE);

-- ----------------------------------------------------------------------------
-- MODULES 12-15: live-classes, resources, communications, referrals (Models 31-46 -> Policies 121-184)
-- ----------------------------------------------------------------------------

-- 31. LiveClassSession
CREATE POLICY rls_live_class_select ON public."LiveClassSession" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND deleted_at IS NULL AND (
      (course_id IS NOT NULL AND security_internal.app_has_course_entitlement(course_id))
      OR (package_id IS NOT NULL AND security_internal.app_has_package_entitlement(package_id))
    ))
  ))
);
CREATE POLICY rls_live_class_insert ON public."LiveClassSession" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_live_class_update ON public."LiveClassSession" FOR UPDATE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
) WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE)
);
CREATE POLICY rls_live_class_delete ON public."LiveClassSession" FOR DELETE USING (FALSE);

-- 32. LiveClassAttendance
CREATE POLICY rls_live_attendance_select ON public."LiveClassAttendance" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    (current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
    OR (current_setting('app.verified_role', TRUE) IN ('STUDENT', 'PARENT') AND student_id = ANY(security_internal.app_target_student_ids()))
  ))
);
CREATE POLICY rls_live_attendance_insert ON public."LiveClassAttendance" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'STUDENT' AND student_id::TEXT = current_setting('app.verified_student_id', TRUE)
  AND EXISTS (SELECT 1 FROM public."LiveClassSession" s WHERE s.id = session_id AND s.deleted_at IS NULL AND ((s.course_id IS NOT NULL AND security_internal.app_has_course_entitlement(s.course_id)) OR (s.package_id IS NOT NULL AND security_internal.app_has_package_entitlement(s.package_id))))
);
CREATE POLICY rls_live_attendance_update ON public."LiveClassAttendance" FOR UPDATE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'STUDENT' AND student_id::TEXT = current_setting('app.verified_student_id', TRUE)
) WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'STUDENT' AND student_id::TEXT = current_setting('app.verified_student_id', TRUE)
);
CREATE POLICY rls_live_attendance_delete ON public."LiveClassAttendance" FOR DELETE USING (FALSE);

-- 33. LibraryResource
CREATE POLICY rls_library_res_select ON public."LibraryResource" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
  OR (current_user = 'newtoz_user_role' AND visibility = 'PUBLIC' AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id = tenant_id AND t.status = 'ACTIVE' AND t.deleted_at IS NULL))
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND visibility = 'SUBSCRIBERS_ONLY' AND deleted_at IS NULL AND package_id IS NOT NULL AND security_internal.app_has_package_entitlement(package_id))
);
CREATE POLICY rls_library_res_insert ON public."LibraryResource" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_library_res_update ON public."LibraryResource" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_library_res_delete ON public."LibraryResource" FOR DELETE USING (FALSE);

-- 34. SavedLibraryResource
CREATE POLICY rls_saved_lib_select ON public."SavedLibraryResource" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE))
);
CREATE POLICY rls_saved_lib_insert ON public."SavedLibraryResource" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE)
  AND EXISTS (SELECT 1 FROM public."LibraryResource" r WHERE r.id = resource_id)
);
CREATE POLICY rls_saved_lib_update ON public."SavedLibraryResource" FOR UPDATE USING (FALSE);
CREATE POLICY rls_saved_lib_delete ON public."SavedLibraryResource" FOR DELETE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE)
);

-- 35. Announcement
CREATE POLICY rls_announcement_select ON public."Announcement" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
  OR (current_user = 'newtoz_user_role' AND deleted_at IS NULL AND (
    EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id = "Announcement".tenant_id AND t.type = 'PLATFORM_COMMON')
    OR (security_internal.app_context_is_valid() AND EXISTS (SELECT 1 FROM public."Enrollment" e WHERE e.tenant_id = "Announcement".tenant_id AND e.student_id = ANY(security_internal.app_target_student_ids()) AND e.status = 'ACTIVE'))
  ))
);
CREATE POLICY rls_announcement_insert ON public."Announcement" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_announcement_update ON public."Announcement" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_announcement_delete ON public."Announcement" FOR DELETE USING (FALSE);

-- 36. AnnouncementRead
CREATE POLICY rls_announcement_read_select ON public."AnnouncementRead" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE))
);
CREATE POLICY rls_announcement_read_insert ON public."AnnouncementRead" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE)
);
CREATE POLICY rls_announcement_read_update ON public."AnnouncementRead" FOR UPDATE USING (FALSE);
CREATE POLICY rls_announcement_read_delete ON public."AnnouncementRead" FOR DELETE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE)
);

-- 37. ChatMessage
CREATE POLICY rls_chat_msg_select ON public."ChatMessage" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND deleted_at IS NULL AND (
    sender_id::TEXT = current_setting('app.verified_user_id', TRUE)
    OR receiver_id::TEXT = current_setting('app.verified_user_id', TRUE)
  ))
);
CREATE POLICY rls_chat_msg_insert ON public."ChatMessage" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid()
  AND sender_id::TEXT = current_setting('app.verified_user_id', TRUE)
  AND sender_id <> receiver_id
);
CREATE POLICY rls_chat_msg_update ON public."ChatMessage" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    sender_id::TEXT = current_setting('app.verified_user_id', TRUE)
    OR receiver_id::TEXT = current_setting('app.verified_user_id', TRUE)
  ))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid())
);
CREATE POLICY rls_chat_msg_delete ON public."ChatMessage" FOR DELETE USING (FALSE);

-- 38. Notification
CREATE POLICY rls_notification_select ON public."Notification" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND recipient_id::TEXT = current_setting('app.verified_user_id', TRUE))
);
CREATE POLICY rls_notification_insert ON public."Notification" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_notification_update ON public."Notification" FOR UPDATE USING (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND recipient_id::TEXT = current_setting('app.verified_user_id', TRUE)
) WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND recipient_id::TEXT = current_setting('app.verified_user_id', TRUE)
);
CREATE POLICY rls_notification_delete ON public."Notification" FOR DELETE USING (FALSE);

-- 39. NotificationChannelConfig (newtoz_admin_role, MU, PUB DENIED)
CREATE POLICY rls_notif_chan_cfg_select ON public."NotificationChannelConfig" FOR SELECT USING (
  current_user IN ('newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_notif_chan_cfg_insert ON public."NotificationChannelConfig" FOR INSERT WITH CHECK (
  current_user = 'newtoz_superadmin_role'
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_notif_chan_cfg_update ON public."NotificationChannelConfig" FOR UPDATE USING (
  current_user = 'newtoz_superadmin_role'
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
) WITH CHECK (
  current_user = 'newtoz_superadmin_role'
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_notif_chan_cfg_delete ON public."NotificationChannelConfig" FOR DELETE USING (
  current_user = 'newtoz_superadmin_role'
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);

-- 40. NotificationTemplate
CREATE POLICY rls_notif_tpl_select ON public."NotificationTemplate" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_notif_tpl_insert ON public."NotificationTemplate" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_notif_tpl_update ON public."NotificationTemplate" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);
CREATE POLICY rls_notif_tpl_delete ON public."NotificationTemplate" FOR DELETE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'TEACHER' AND tenant_id::TEXT = current_setting('app.verified_tenant_id', TRUE))
);

-- 41. NotificationDispatch
CREATE POLICY rls_notif_dispatch_select ON public."NotificationDispatch" FOR SELECT USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role'));
CREATE POLICY rls_notif_dispatch_insert ON public."NotificationDispatch" FOR INSERT WITH CHECK (current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_notif_dispatch_update ON public."NotificationDispatch" FOR UPDATE USING (current_user = 'newtoz_worker_role') WITH CHECK (current_user = 'newtoz_worker_role');
CREATE POLICY rls_notif_dispatch_delete ON public."NotificationDispatch" FOR DELETE USING (current_user = 'newtoz_worker_role');

-- 42. NotificationDeliveryAttempt (Immutable partitioned ledger)
CREATE POLICY rls_notif_attempt_select ON public."NotificationDeliveryAttempt" FOR SELECT USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role'));
CREATE POLICY rls_notif_attempt_insert ON public."NotificationDeliveryAttempt" FOR INSERT WITH CHECK (current_user = 'newtoz_worker_role');
CREATE POLICY rls_notif_attempt_update ON public."NotificationDeliveryAttempt" FOR UPDATE USING (FALSE);
CREATE POLICY rls_notif_attempt_delete ON public."NotificationDeliveryAttempt" FOR DELETE USING (FALSE);

-- 43. ReferralSettings
CREATE POLICY rls_ref_settings_select ON public."ReferralSettings" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'STUDENT')
);
CREATE POLICY rls_ref_settings_insert ON public."ReferralSettings" FOR INSERT WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_ref_settings_update ON public."ReferralSettings" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_ref_settings_delete ON public."ReferralSettings" FOR DELETE USING (FALSE);

-- 44. StudentReferral
CREATE POLICY rls_student_ref_select ON public."StudentReferral" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    referrer_student_id::TEXT = current_setting('app.verified_student_id', TRUE)
    OR referred_student_id::TEXT = current_setting('app.verified_student_id', TRUE)
  ))
);
CREATE POLICY rls_student_ref_insert ON public."StudentReferral" FOR INSERT WITH CHECK (current_user = 'newtoz_worker_role');
CREATE POLICY rls_student_ref_update ON public."StudentReferral" FOR UPDATE USING (current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_worker_role', 'newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_student_ref_delete ON public."StudentReferral" FOR DELETE USING (FALSE);

-- 45. ReferralOffer
CREATE POLICY rls_ref_offer_select ON public."ReferralOffer" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'STUDENT' AND status = 'ACTIVE')
);
CREATE POLICY rls_ref_offer_insert ON public."ReferralOffer" FOR INSERT WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_ref_offer_update ON public."ReferralOffer" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_ref_offer_delete ON public."ReferralOffer" FOR DELETE USING (FALSE);

-- 46. ReferralOfferAssignment
CREATE POLICY rls_ref_assign_select ON public."ReferralOfferAssignment" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND student_id::TEXT = current_setting('app.verified_student_id', TRUE))
);
CREATE POLICY rls_ref_assign_insert ON public."ReferralOfferAssignment" FOR INSERT WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role'));
CREATE POLICY rls_ref_assign_update ON public."ReferralOfferAssignment" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_worker_role'));
CREATE POLICY rls_ref_assign_delete ON public."ReferralOfferAssignment" FOR DELETE USING (FALSE);

-- ----------------------------------------------------------------------------
-- MODULE 16: sports (Models 47-60 -> Policies 185-240)
-- ----------------------------------------------------------------------------

-- 47. SportsLocation (Global, no tenantId; PC-only writes)
CREATE POLICY rls_sports_loc_select ON public."SportsLocation" FOR SELECT USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_user_role'));
CREATE POLICY rls_sports_loc_insert ON public."SportsLocation" FOR INSERT WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_loc_update ON public."SportsLocation" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_loc_delete ON public."SportsLocation" FOR DELETE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));

-- 48. SportsEvent (Platform-wide; PC-only writes)
CREATE POLICY rls_sports_event_select ON public."SportsEvent" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND status IN ('UPCOMING', 'LIVE', 'COMPLETED') AND deleted_at IS NULL)
);
CREATE POLICY rls_sports_event_insert ON public."SportsEvent" FOR INSERT WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_event_update ON public."SportsEvent" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_event_delete ON public."SportsEvent" FOR DELETE USING (FALSE);

-- 49. SportsDiscipline
CREATE POLICY rls_sports_disc_select ON public."SportsDiscipline" FOR SELECT USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_user_role'));
CREATE POLICY rls_sports_disc_insert ON public."SportsDiscipline" FOR INSERT WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_disc_update ON public."SportsDiscipline" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_disc_delete ON public."SportsDiscipline" FOR DELETE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));

-- 50. SportsRegistration
CREATE POLICY rls_sports_reg_select ON public."SportsRegistration" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    user_id::TEXT = current_setting('app.verified_user_id', TRUE)
    OR (current_setting('app.verified_role', TRUE) = 'PARENT' AND EXISTS (SELECT 1 FROM public."StudentProfile" sp WHERE sp.user_id = "SportsRegistration".user_id AND sp.id = ANY(security_internal.app_target_student_ids())))
    OR EXISTS (SELECT 1 FROM public."SportsTeam" st JOIN public."SportsTeamMember" stm ON stm.team_id = st.id WHERE st.coach_id::TEXT = current_setting('app.verified_user_id', TRUE) AND stm.user_id = "SportsRegistration".user_id)
  ))
);
CREATE POLICY rls_sports_reg_insert ON public."SportsRegistration" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'STUDENT' AND user_id::TEXT = current_setting('app.verified_user_id', TRUE))
);
CREATE POLICY rls_sports_reg_update ON public."SportsRegistration" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_reg_delete ON public."SportsRegistration" FOR DELETE USING (FALSE);

-- 51. SportsRegistrationPayment
CREATE POLICY rls_sports_pay_select ON public."SportsRegistrationPayment" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND EXISTS (
    SELECT 1 FROM public."SportsRegistration" sr WHERE sr.id = registration_id
  ))
);
CREATE POLICY rls_sports_pay_insert ON public."SportsRegistrationPayment" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND status IN ('PENDING', 'SUBMITTED') AND EXISTS (
    SELECT 1 FROM public."SportsRegistration" sr WHERE sr.id = registration_id
  ))
);
CREATE POLICY rls_sports_pay_update ON public."SportsRegistrationPayment" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_pay_delete ON public."SportsRegistrationPayment" FOR DELETE USING (FALSE);

-- 52. SportsTeam
CREATE POLICY rls_sports_team_select ON public."SportsTeam" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND deleted_at IS NULL)
);
CREATE POLICY rls_sports_team_insert ON public."SportsTeam" FOR INSERT WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_team_update ON public."SportsTeam" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND coach_id::TEXT = current_setting('app.verified_user_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND coach_id::TEXT = current_setting('app.verified_user_id', TRUE))
);
CREATE POLICY rls_sports_team_delete ON public."SportsTeam" FOR DELETE USING (FALSE);

-- 53. SportsTeamMember
CREATE POLICY rls_sports_member_select ON public."SportsTeamMember" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    user_id::TEXT = current_setting('app.verified_user_id', TRUE)
    OR EXISTS (SELECT 1 FROM public."SportsTeam" st WHERE st.id = team_id AND st.coach_id::TEXT = current_setting('app.verified_user_id', TRUE))
  ))
);
CREATE POLICY rls_sports_member_insert ON public."SportsTeamMember" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND EXISTS (SELECT 1 FROM public."SportsTeam" st WHERE st.id = team_id AND st.coach_id::TEXT = current_setting('app.verified_user_id', TRUE)))
);
CREATE POLICY rls_sports_member_update ON public."SportsTeamMember" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND EXISTS (SELECT 1 FROM public."SportsTeam" st WHERE st.id = team_id AND st.coach_id::TEXT = current_setting('app.verified_user_id', TRUE)))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND EXISTS (SELECT 1 FROM public."SportsTeam" st WHERE st.id = team_id AND st.coach_id::TEXT = current_setting('app.verified_user_id', TRUE)))
);
CREATE POLICY rls_sports_member_delete ON public."SportsTeamMember" FOR DELETE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND EXISTS (SELECT 1 FROM public."SportsTeam" st WHERE st.id = team_id AND st.coach_id::TEXT = current_setting('app.verified_user_id', TRUE)))
);

-- 54. SportsTeamInvitation
CREATE POLICY rls_sports_invite_select ON public."SportsTeamInvitation" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    user_id::TEXT = current_setting('app.verified_user_id', TRUE)
    OR EXISTS (SELECT 1 FROM public."SportsTeam" st WHERE st.id = team_id AND st.coach_id::TEXT = current_setting('app.verified_user_id', TRUE))
  ))
);
CREATE POLICY rls_sports_invite_insert ON public."SportsTeamInvitation" FOR INSERT WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND EXISTS (SELECT 1 FROM public."SportsTeam" st WHERE st.id = team_id AND st.coach_id::TEXT = current_setting('app.verified_user_id', TRUE)))
);
CREATE POLICY rls_sports_invite_update ON public."SportsTeamInvitation" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    user_id::TEXT = current_setting('app.verified_user_id', TRUE)
    OR EXISTS (SELECT 1 FROM public."SportsTeam" st WHERE st.id = team_id AND st.coach_id::TEXT = current_setting('app.verified_user_id', TRUE))
  ))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid())
);
CREATE POLICY rls_sports_invite_delete ON public."SportsTeamInvitation" FOR DELETE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND EXISTS (SELECT 1 FROM public."SportsTeam" st WHERE st.id = team_id AND st.coach_id::TEXT = current_setting('app.verified_user_id', TRUE)))
);

-- 55. AthleteProfile
CREATE POLICY rls_athlete_profile_select ON public."AthleteProfile" FOR SELECT USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND (
    user_id::TEXT = current_setting('app.verified_user_id', TRUE)
    OR (current_setting('app.verified_role', TRUE) = 'PARENT' AND EXISTS (SELECT 1 FROM public."StudentProfile" sp WHERE sp.user_id = "AthleteProfile".user_id AND sp.id = ANY(security_internal.app_target_student_ids())))
    OR EXISTS (SELECT 1 FROM public."SportsTeam" st JOIN public."SportsTeamMember" stm ON stm.team_id = st.id WHERE st.coach_id::TEXT = current_setting('app.verified_user_id', TRUE) AND stm.user_id = "AthleteProfile".user_id)
  ))
);
CREATE POLICY rls_athlete_profile_insert ON public."AthleteProfile" FOR INSERT WITH CHECK (
  current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND current_setting('app.verified_role', TRUE) = 'STUDENT' AND user_id::TEXT = current_setting('app.verified_user_id', TRUE)
);
CREATE POLICY rls_athlete_profile_update ON public."AthleteProfile" FOR UPDATE USING (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE))
) WITH CHECK (
  current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')
  OR (current_user = 'newtoz_user_role' AND security_internal.app_context_is_valid() AND user_id::TEXT = current_setting('app.verified_user_id', TRUE))
);
CREATE POLICY rls_athlete_profile_delete ON public."AthleteProfile" FOR DELETE USING (FALSE);

-- 56. SportsTournament
CREATE POLICY rls_sports_tourn_select ON public."SportsTournament" FOR SELECT USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_user_role'));
CREATE POLICY rls_sports_tourn_insert ON public."SportsTournament" FOR INSERT WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_tourn_update ON public."SportsTournament" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_tourn_delete ON public."SportsTournament" FOR DELETE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));

-- 57. TournamentBracket
CREATE POLICY rls_tourn_bracket_select ON public."TournamentBracket" FOR SELECT USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_user_role'));
CREATE POLICY rls_tourn_bracket_insert ON public."TournamentBracket" FOR INSERT WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_tourn_bracket_update ON public."TournamentBracket" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_tourn_bracket_delete ON public."TournamentBracket" FOR DELETE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));

-- 58. BracketMatch
CREATE POLICY rls_bracket_match_select ON public."BracketMatch" FOR SELECT USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_user_role'));
CREATE POLICY rls_bracket_match_insert ON public."BracketMatch" FOR INSERT WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_bracket_match_update ON public."BracketMatch" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_bracket_match_delete ON public."BracketMatch" FOR DELETE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));

-- 59. SportsFixture
CREATE POLICY rls_sports_fixture_select ON public."SportsFixture" FOR SELECT USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_user_role'));
CREATE POLICY rls_sports_fixture_insert ON public."SportsFixture" FOR INSERT WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_fixture_update ON public."SportsFixture" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_sports_fixture_delete ON public."SportsFixture" FOR DELETE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));

-- 60. LiveMatchUpdate
CREATE POLICY rls_live_match_upd_select ON public."LiveMatchUpdate" FOR SELECT USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role', 'newtoz_user_role'));
CREATE POLICY rls_live_match_upd_insert ON public."LiveMatchUpdate" FOR INSERT WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_live_match_upd_update ON public."LiveMatchUpdate" FOR UPDATE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role')) WITH CHECK (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
CREATE POLICY rls_live_match_upd_delete ON public."LiveMatchUpdate" FOR DELETE USING (current_user IN ('newtoz_admin_role', 'newtoz_superadmin_role'));
