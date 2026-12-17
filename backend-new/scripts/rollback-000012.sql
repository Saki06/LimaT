-- ============================================================================
-- Rollback 000012: Reverses C.2 Eight-Table FileAsset Reference Guard
-- Strict LIFO: runs FIRST before rollback-000011.sql. 100% lossless.
-- ============================================================================

DROP TRIGGER IF EXISTS trg_pkg_sub_guard_file_asset        ON public."PackageSubscription";
DROP TRIGGER IF EXISTS trg_tenant_sub_guard_file_asset     ON public."TenantSubscription";
DROP TRIGGER IF EXISTS trg_superadmin_guard_file_asset     ON public."SuperAdminProfile";
DROP TRIGGER IF EXISTS trg_lesson_guard_file_asset         ON public."Lesson";
DROP TRIGGER IF EXISTS trg_assignment_guard_file_asset     ON public."Assignment";
DROP TRIGGER IF EXISTS trg_assignment_sub_guard_file_asset ON public."AssignmentSubmission";
DROP TRIGGER IF EXISTS trg_library_res_guard_file_asset    ON public."LibraryResource";
DROP TRIGGER IF EXISTS trg_sports_pay_guard_file_asset     ON public."SportsRegistrationPayment";

DROP FUNCTION IF EXISTS security_internal.prevent_deleted_file_asset_reference();

REVOKE ALL ON FUNCTION security_internal.is_file_asset_referenced(uuid) FROM newtoz_worker_role;
DROP FUNCTION IF EXISTS security_internal.is_file_asset_referenced(uuid);

DROP INDEX IF EXISTS public.idx_pkg_sub_slip_asset_all;
DROP INDEX IF EXISTS public.idx_tenant_sub_slip_asset_all;
DROP INDEX IF EXISTS public.idx_superadmin_avatar_asset_all;
DROP INDEX IF EXISTS public.idx_lesson_file_asset_all;
DROP INDEX IF EXISTS public.idx_assignment_attach_asset_all;
DROP INDEX IF EXISTS public.idx_assignment_sub_file_asset_all;
DROP INDEX IF EXISTS public.idx_library_res_file_asset_all;
DROP INDEX IF EXISTS public.idx_sports_pay_slip_asset_all;

DROP POLICY IF EXISTS rls_tenant_sub_select_sec_owner         ON public."TenantSubscription";
DROP POLICY IF EXISTS rls_superadmin_profile_select_sec_owner ON public."SuperAdminProfile";
DROP POLICY IF EXISTS rls_lesson_file_ref_select_sec_owner    ON public."Lesson";
DROP POLICY IF EXISTS rls_assignment_select_sec_owner         ON public."Assignment";
DROP POLICY IF EXISTS rls_assignment_sub_select_sec_owner     ON public."AssignmentSubmission";
DROP POLICY IF EXISTS rls_library_res_select_sec_owner        ON public."LibraryResource";
DROP POLICY IF EXISTS rls_sports_pay_select_sec_owner         ON public."SportsRegistrationPayment";
DROP POLICY IF EXISTS rls_file_asset_select_sec_owner         ON public."FileAsset";

ALTER POLICY rls_tenant_sub_select         ON public."TenantSubscription"        TO PUBLIC;
ALTER POLICY rls_superadmin_profile_select ON public."SuperAdminProfile"         TO PUBLIC;
ALTER POLICY rls_assignment_select         ON public."Assignment"                TO PUBLIC;
ALTER POLICY rls_assignment_sub_select     ON public."AssignmentSubmission"      TO PUBLIC;
ALTER POLICY rls_library_res_select        ON public."LibraryResource"           TO PUBLIC;
ALTER POLICY rls_sports_pay_select         ON public."SportsRegistrationPayment" TO PUBLIC;
ALTER POLICY rls_file_asset_select         ON public."FileAsset"                 TO PUBLIC;

REVOKE SELECT (slip_file_asset_id)       ON public."PackageSubscription"       FROM newtoz_security_owner;
REVOKE SELECT (slip_file_asset_id)       ON public."TenantSubscription"        FROM newtoz_security_owner;
REVOKE SELECT (avatar_file_asset_id)     ON public."SuperAdminProfile"         FROM newtoz_security_owner;
REVOKE SELECT (file_asset_id)            ON public."Lesson"                    FROM newtoz_security_owner;
REVOKE SELECT (attachment_file_asset_id) ON public."Assignment"                FROM newtoz_security_owner;
REVOKE SELECT (submission_file_asset_id) ON public."AssignmentSubmission"      FROM newtoz_security_owner;
REVOKE SELECT (file_asset_id)            ON public."LibraryResource"           FROM newtoz_security_owner;
REVOKE SELECT (slip_file_asset_id)       ON public."SportsRegistrationPayment" FROM newtoz_security_owner;
REVOKE SELECT (id, status)               ON public."FileAsset"                 FROM newtoz_security_owner;
