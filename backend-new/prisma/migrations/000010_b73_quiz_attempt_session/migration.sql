-- ============================================================================
-- Migration 000010: B7.3 QuizAttemptSession + B12-G01
-- REQUIRES Stage-1 authority (OWNER TO newtoz_security_owner).
-- Preserves 000003 zero-USING(TRUE) invariant on public.* and 000005 migrator isolation.
-- ============================================================================

-- 1. Parent composite unique on Quiz for tenant-scoped FK
ALTER TABLE public."Quiz"
  ADD CONSTRAINT uq_quiz_id_tenant UNIQUE (id, tenant_id);

-- 2. Enum & Table
CREATE TYPE public."QuizAttemptSessionStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'EXPIRED');

CREATE TABLE public."QuizAttemptSession" (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  tenant_id UUID NOT NULL,
  quiz_id UUID NOT NULL,
  student_id UUID NOT NULL,
  attempt_number INTEGER NOT NULL CHECK (attempt_number >= 1),
  submission_key TEXT NOT NULL UNIQUE,
  status public."QuizAttemptSessionStatus" NOT NULL DEFAULT 'IN_PROGRESS'::public."QuizAttemptSessionStatus",
  started_at TIMESTAMPTZ(6) NOT NULL,
  expires_at TIMESTAMPTZ(6) NOT NULL CHECK (expires_at > started_at),
  submitted_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT uq_quiz_session_quiz_student_attempt UNIQUE (quiz_id, student_id, attempt_number),
  CONSTRAINT fk_quiz_session_quiz_tenant FOREIGN KEY (quiz_id, tenant_id)
    REFERENCES public."Quiz" (id, tenant_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_quiz_session_student FOREIGN KEY (student_id)
    REFERENCES public."StudentProfile" (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_quiz_session_tenant FOREIGN KEY (tenant_id)
    REFERENCES public."Tenant" (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX uq_quiz_session_active_per_student
  ON public."QuizAttemptSession" (quiz_id, student_id)
  WHERE status = 'IN_PROGRESS'::public."QuizAttemptSessionStatus";

CREATE INDEX idx_quiz_session_tenant_quiz_student
  ON public."QuizAttemptSession" (tenant_id, quiz_id, student_id);

-- 3. Enable + FORCE RLS on QuizAttemptSession
ALTER TABLE public."QuizAttemptSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."QuizAttemptSession" FORCE ROW LEVEL SECURITY;

-- 4. Least-privilege table & column grants
REVOKE ALL ON public."QuizAttemptSession" FROM PUBLIC;
GRANT SELECT ON public."QuizAttemptSession" TO newtoz_user_role;
GRANT SELECT, UPDATE (status, submitted_at, updated_at) ON public."QuizAttemptSession" TO newtoz_worker_role;
GRANT SELECT ON public."QuizAttemptSession" TO newtoz_admin_role, newtoz_superadmin_role;
GRANT SELECT, INSERT, UPDATE (status, updated_at) ON public."QuizAttemptSession" TO newtoz_security_owner;

GRANT SELECT (id, tenant_id, course_id, duration_minutes, max_attempts, due_date, status, deleted_at)
  ON public."Quiz" TO newtoz_security_owner;
GRANT SELECT (quiz_id, student_id, attempt_number)
  ON public."QuizAttempt" TO newtoz_security_owner;

-- 5. Role-scope existing Quiz & QuizAttempt SELECT policies + add sec_owner leaf policies
ALTER POLICY rls_quiz_select ON public."Quiz"
  TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role;
CREATE POLICY rls_quiz_select_sec_owner ON public."Quiz"
  FOR SELECT TO newtoz_security_owner
  USING (status = 'PUBLISHED'::public."AssignmentStatus" AND deleted_at IS NULL);

ALTER POLICY rls_quiz_attempt_select ON public."QuizAttempt"
  TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role;
CREATE POLICY rls_quiz_attempt_select_sec_owner ON public."QuizAttempt"
  FOR SELECT TO newtoz_security_owner
  USING (quiz_id IS NOT NULL);

-- 6. Explicit FOR SELECT policies on QuizAttemptSession (R2-B73-02)
CREATE POLICY rls_quiz_session_select_user ON public."QuizAttemptSession"
  FOR SELECT TO newtoz_user_role
  USING (
    security_internal.app_context_is_valid()
    AND (
      (pg_catalog.current_setting('app.verified_role', TRUE) = 'STUDENT'
        AND student_id = ANY (security_internal.app_target_student_ids()))
      OR (pg_catalog.current_setting('app.verified_role', TRUE) = 'TEACHER'
        AND tenant_id::text = pg_catalog.current_setting('app.verified_tenant_id', TRUE))
    )
  );

CREATE POLICY rls_quiz_session_select_worker ON public."QuizAttemptSession"
  FOR SELECT TO newtoz_worker_role
  USING (quiz_id IS NOT NULL);

CREATE POLICY rls_quiz_session_select_admin ON public."QuizAttemptSession"
  FOR SELECT TO newtoz_admin_role, newtoz_superadmin_role
  USING (quiz_id IS NOT NULL);

-- 7. Narrow per-command policies for newtoz_security_owner (R2-B73-03 — zero USING (TRUE))
CREATE POLICY rls_quiz_session_sec_owner_select ON public."QuizAttemptSession"
  FOR SELECT TO newtoz_security_owner
  USING (quiz_id IS NOT NULL);

CREATE POLICY rls_quiz_session_sec_owner_insert ON public."QuizAttemptSession"
  FOR INSERT TO newtoz_security_owner
  WITH CHECK (status = 'IN_PROGRESS'::public."QuizAttemptSessionStatus");

CREATE POLICY rls_quiz_session_sec_owner_update ON public."QuizAttemptSession"
  FOR UPDATE TO newtoz_security_owner
  USING (status = 'IN_PROGRESS'::public."QuizAttemptSessionStatus")
  WITH CHECK (status = 'EXPIRED'::public."QuizAttemptSessionStatus");

-- 8. Mandatory B12-G01 Worker UPDATE policy (USING + WITH CHECK)
CREATE POLICY rls_quiz_session_worker_update ON public."QuizAttemptSession"
  FOR UPDATE TO newtoz_worker_role
  USING (status = 'IN_PROGRESS'::public."QuizAttemptSessionStatus")
  WITH CHECK (
    (status = 'SUBMITTED'::public."QuizAttemptSessionStatus" AND submitted_at IS NOT NULL)
    OR (status = 'EXPIRED'::public."QuizAttemptSessionStatus" AND submitted_at IS NULL)
  );

-- 9. SECURITY DEFINER start_or_resume_quiz_attempt_session(p_quiz_id UUID)
CREATE OR REPLACE FUNCTION security_internal.start_or_resume_quiz_attempt_session(
  p_quiz_id uuid
) RETURNS TABLE (
  session_id uuid,
  attempt_number integer,
  submission_key text,
  started_at timestamptz,
  expires_at timestamptz,
  resumed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_grace interval := pg_catalog.make_interval(secs => 15);
  v_user_id uuid;
  v_role public."Role";
  v_student_id uuid;
  v_tenant_id uuid;
  v_course_id uuid;
  v_duration_minutes integer;
  v_max_attempts integer;
  v_due_date timestamptz;
  v_next_attempt integer;
  v_existing RECORD;
  v_new_id uuid;
  v_new_key text;
  v_new_expires timestamptz;
BEGIN
  IF p_quiz_id IS NULL THEN
    RAISE EXCEPTION 'p_quiz_id must not be null' USING ERRCODE = '22004';
  END IF;
  IF NOT security_internal.app_context_is_valid() THEN
    RAISE EXCEPTION 'Verified actor context required' USING ERRCODE = '42501';
  END IF;

  v_user_id := NULLIF(pg_catalog.current_setting('app.verified_user_id', TRUE), '')::uuid;
  v_role := NULLIF(pg_catalog.current_setting('app.verified_role', TRUE), '')::public."Role";
  IF v_user_id IS NULL OR v_role IS DISTINCT FROM 'STUDENT'::public."Role" THEN
    RAISE EXCEPTION 'Only STUDENT actors may start a quiz session' USING ERRCODE = '42501';
  END IF;

  SELECT sp.id INTO v_student_id
  FROM public."StudentProfile" sp
  WHERE sp.user_id = v_user_id AND sp.deleted_at IS NULL
  LIMIT 1;
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Student profile not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT q.tenant_id, q.course_id, q.duration_minutes, q.max_attempts, q.due_date
  INTO v_tenant_id, v_course_id, v_duration_minutes, v_max_attempts, v_due_date
  FROM public."Quiz" q
  WHERE q.id = p_quiz_id
    AND q.status = 'PUBLISHED'::public."AssignmentStatus"
    AND q.deleted_at IS NULL;
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Published quiz not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_due_date IS NOT NULL AND v_due_date <= v_now THEN
    RAISE EXCEPTION 'Quiz due date has passed' USING ERRCODE = 'P0001';
  END IF;
  IF NOT security_internal.app_has_course_entitlement(v_course_id) THEN
    RAISE EXCEPTION 'Course entitlement required' USING ERRCODE = '42501';
  END IF;

  -- 64-bit advisory lock matching quiz-grader.worker.ts
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('quiz_session:' || v_student_id::text || ':' || p_quiz_id::text, 0)
  );

  -- Expire any stale IN_PROGRESS session past expires_at + 15s grace
  UPDATE public."QuizAttemptSession" s
  SET status = 'EXPIRED'::public."QuizAttemptSessionStatus",
      updated_at = v_now
  WHERE s.quiz_id = p_quiz_id
    AND s.student_id = v_student_id
    AND s.status = 'IN_PROGRESS'::public."QuizAttemptSessionStatus"
    AND (s.expires_at + v_grace) <= v_now;

  -- Resume live IN_PROGRESS session if present
  SELECT s.id, s.attempt_number, s.submission_key, s.started_at, s.expires_at
  INTO v_existing
  FROM public."QuizAttemptSession" s
  WHERE s.quiz_id = p_quiz_id
    AND s.student_id = v_student_id
    AND s.status = 'IN_PROGRESS'::public."QuizAttemptSessionStatus"
  LIMIT 1;

  IF FOUND THEN
    RETURN QUERY SELECT v_existing.id, v_existing.attempt_number, v_existing.submission_key,
                        v_existing.started_at, v_existing.expires_at, TRUE;
    RETURN;
  END IF;

  -- Deduplicated attempt number across QuizAttempt and QuizAttemptSession
  SELECT COALESCE(pg_catalog.max(u.attempt_number), 0) + 1 INTO v_next_attempt
  FROM (
    SELECT qa.attempt_number FROM public."QuizAttempt" qa
    WHERE qa.quiz_id = p_quiz_id AND qa.student_id = v_student_id
    UNION
    SELECT qs.attempt_number FROM public."QuizAttemptSession" qs
    WHERE qs.quiz_id = p_quiz_id AND qs.student_id = v_student_id
  ) u;

  IF v_max_attempts IS NOT NULL AND v_next_attempt > v_max_attempts THEN
    RAISE EXCEPTION 'Maximum quiz attempts reached' USING ERRCODE = 'P0001';
  END IF;

  v_new_key := pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '');
  v_new_expires := v_now + pg_catalog.make_interval(mins => COALESCE(v_duration_minutes, 60));

  INSERT INTO public."QuizAttemptSession" (
    tenant_id, quiz_id, student_id, attempt_number, submission_key,
    status, started_at, expires_at, created_at, updated_at
  ) VALUES (
    v_tenant_id, p_quiz_id, v_student_id, v_next_attempt, v_new_key,
    'IN_PROGRESS'::public."QuizAttemptSessionStatus", v_now, v_new_expires, v_now, v_now
  )
  RETURNING id INTO v_new_id;

  RETURN QUERY SELECT v_new_id, v_next_attempt, v_new_key, v_now, v_new_expires, FALSE;
END;
$$;

ALTER FUNCTION security_internal.start_or_resume_quiz_attempt_session(uuid) OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.start_or_resume_quiz_attempt_session(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION security_internal.start_or_resume_quiz_attempt_session(uuid) TO newtoz_user_role;
