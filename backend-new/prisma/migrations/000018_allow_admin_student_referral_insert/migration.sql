-- Allow newtoz_admin_role and newtoz_superadmin_role (in addition to newtoz_worker_role)
-- to insert StudentReferral rows during verified student registration, matching rls_student_ref_update.
DROP POLICY IF EXISTS rls_student_ref_insert ON "StudentReferral";
CREATE POLICY rls_student_ref_insert ON "StudentReferral"
  FOR INSERT
  WITH CHECK (
    CURRENT_USER = ANY (ARRAY['newtoz_worker_role'::name, 'newtoz_admin_role'::name, 'newtoz_superadmin_role'::name])
  );
