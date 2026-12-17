-- ============================================================================
-- Rollback 000010: Reverses B7.3 QuizAttemptSession + B12-G01
-- Strict LIFO: must run AFTER rollback-000011.sql.
-- ============================================================================

REVOKE ALL ON FUNCTION security_internal.start_or_resume_quiz_attempt_session(uuid) FROM newtoz_user_role;
DROP FUNCTION IF EXISTS security_internal.start_or_resume_quiz_attempt_session(uuid);

DROP POLICY IF EXISTS rls_quiz_session_worker_update     ON public."QuizAttemptSession";
DROP POLICY IF EXISTS rls_quiz_session_sec_owner_update  ON public."QuizAttemptSession";
DROP POLICY IF EXISTS rls_quiz_session_sec_owner_insert  ON public."QuizAttemptSession";
DROP POLICY IF EXISTS rls_quiz_session_sec_owner_select  ON public."QuizAttemptSession";
DROP POLICY IF EXISTS rls_quiz_session_select_admin      ON public."QuizAttemptSession";
DROP POLICY IF EXISTS rls_quiz_session_select_worker     ON public."QuizAttemptSession";
DROP POLICY IF EXISTS rls_quiz_session_select_user       ON public."QuizAttemptSession";

DROP TABLE IF EXISTS public."QuizAttemptSession";
DROP TYPE  IF EXISTS public."QuizAttemptSessionStatus";

DROP POLICY IF EXISTS rls_quiz_select_sec_owner         ON public."Quiz";
DROP POLICY IF EXISTS rls_quiz_attempt_select_sec_owner ON public."QuizAttempt";

ALTER POLICY rls_quiz_select         ON public."Quiz"        TO PUBLIC;
ALTER POLICY rls_quiz_attempt_select ON public."QuizAttempt" TO PUBLIC;

REVOKE SELECT (id, tenant_id, course_id, duration_minutes, max_attempts, due_date, status, deleted_at)
  ON public."Quiz" FROM newtoz_security_owner;
REVOKE SELECT (quiz_id, student_id, attempt_number)
  ON public."QuizAttempt" FROM newtoz_security_owner;

ALTER TABLE public."Quiz" DROP CONSTRAINT IF EXISTS uq_quiz_id_tenant;
