-- ============================================================================
-- Migration 000012: C.2 Eight-Table FileAsset Reference Guard + Case-2 Trigger
-- REQUIRES Stage-1 authority (OWNER TO newtoz_security_owner).
-- ============================================================================

-- 1. Minimum column-level SELECT grants for newtoz_security_owner
GRANT SELECT (slip_file_asset_id)       ON public."PackageSubscription"       TO newtoz_security_owner;
GRANT SELECT (slip_file_asset_id)       ON public."TenantSubscription"        TO newtoz_security_owner;
GRANT SELECT (avatar_file_asset_id)     ON public."SuperAdminProfile"         TO newtoz_security_owner;
GRANT SELECT (file_asset_id)            ON public."Lesson"                    TO newtoz_security_owner;
GRANT SELECT (attachment_file_asset_id) ON public."Assignment"                TO newtoz_security_owner;
GRANT SELECT (submission_file_asset_id) ON public."AssignmentSubmission"      TO newtoz_security_owner;
GRANT SELECT (file_asset_id)            ON public."LibraryResource"           TO newtoz_security_owner;
GRANT SELECT (slip_file_asset_id)       ON public."SportsRegistrationPayment" TO newtoz_security_owner;
GRANT SELECT (id, status)               ON public."FileAsset"                 TO newtoz_security_owner;

-- 2. Role-scope PUBLIC-scoped SELECT policies (preserving newtoz_worker_role on TenantSubscription & FileAsset)
ALTER POLICY rls_tenant_sub_select         ON public."TenantSubscription"        TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role;
ALTER POLICY rls_superadmin_profile_select ON public."SuperAdminProfile"         TO newtoz_superadmin_role;
ALTER POLICY rls_assignment_select         ON public."Assignment"                TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role;
ALTER POLICY rls_assignment_sub_select     ON public."AssignmentSubmission"      TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role;
ALTER POLICY rls_library_res_select        ON public."LibraryResource"           TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role;
ALTER POLICY rls_sports_pay_select         ON public."SportsRegistrationPayment" TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role;
ALTER POLICY rls_file_asset_select         ON public."FileAsset"                 TO newtoz_user_role, newtoz_admin_role, newtoz_superadmin_role, newtoz_worker_role;

-- 3. Narrow *_sec_owner leaf SELECT policies (zero USING (TRUE))
CREATE POLICY rls_tenant_sub_select_sec_owner         ON public."TenantSubscription"        FOR SELECT TO newtoz_security_owner USING (slip_file_asset_id IS NOT NULL);
CREATE POLICY rls_superadmin_profile_select_sec_owner ON public."SuperAdminProfile"         FOR SELECT TO newtoz_security_owner USING (avatar_file_asset_id IS NOT NULL);
CREATE POLICY rls_lesson_file_ref_select_sec_owner    ON public."Lesson"                    FOR SELECT TO newtoz_security_owner USING (file_asset_id IS NOT NULL);
CREATE POLICY rls_assignment_select_sec_owner         ON public."Assignment"                FOR SELECT TO newtoz_security_owner USING (attachment_file_asset_id IS NOT NULL);
CREATE POLICY rls_assignment_sub_select_sec_owner     ON public."AssignmentSubmission"      FOR SELECT TO newtoz_security_owner USING (submission_file_asset_id IS NOT NULL);
CREATE POLICY rls_library_res_select_sec_owner        ON public."LibraryResource"           FOR SELECT TO newtoz_security_owner USING (file_asset_id IS NOT NULL);
CREATE POLICY rls_sports_pay_select_sec_owner         ON public."SportsRegistrationPayment" FOR SELECT TO newtoz_security_owner USING (slip_file_asset_id IS NOT NULL);
CREATE POLICY rls_file_asset_select_sec_owner         ON public."FileAsset"                 FOR SELECT TO newtoz_security_owner USING (id IS NOT NULL);

-- 4. Non-status-filtered partial indexes on all 8 FK columns (R2-C2-04)
CREATE INDEX idx_pkg_sub_slip_asset_all         ON public."PackageSubscription"       (slip_file_asset_id)       WHERE slip_file_asset_id IS NOT NULL;
CREATE INDEX idx_tenant_sub_slip_asset_all      ON public."TenantSubscription"        (slip_file_asset_id)       WHERE slip_file_asset_id IS NOT NULL;
CREATE INDEX idx_superadmin_avatar_asset_all    ON public."SuperAdminProfile"         (avatar_file_asset_id)     WHERE avatar_file_asset_id IS NOT NULL;
CREATE INDEX idx_lesson_file_asset_all          ON public."Lesson"                    (file_asset_id)            WHERE file_asset_id IS NOT NULL;
CREATE INDEX idx_assignment_attach_asset_all    ON public."Assignment"                (attachment_file_asset_id) WHERE attachment_file_asset_id IS NOT NULL;
CREATE INDEX idx_assignment_sub_file_asset_all  ON public."AssignmentSubmission"      (submission_file_asset_id) WHERE submission_file_asset_id IS NOT NULL;
CREATE INDEX idx_library_res_file_asset_all     ON public."LibraryResource"           (file_asset_id)            WHERE file_asset_id IS NOT NULL;
CREATE INDEX idx_sports_pay_slip_asset_all      ON public."SportsRegistrationPayment" (slip_file_asset_id)       WHERE slip_file_asset_id IS NOT NULL;

-- 5. VOLATILE SECURITY DEFINER is_file_asset_referenced(uuid) (R2-C2-02)
CREATE OR REPLACE FUNCTION security_internal.is_file_asset_referenced(p_file_asset_id uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
BEGIN
  IF p_file_asset_id IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN (
    EXISTS (SELECT 1 FROM public."PackageSubscription"         WHERE slip_file_asset_id       = p_file_asset_id)
    OR EXISTS (SELECT 1 FROM public."TenantSubscription"       WHERE slip_file_asset_id       = p_file_asset_id)
    OR EXISTS (SELECT 1 FROM public."SuperAdminProfile"        WHERE avatar_file_asset_id     = p_file_asset_id)
    OR EXISTS (SELECT 1 FROM public."Lesson"                   WHERE file_asset_id            = p_file_asset_id)
    OR EXISTS (SELECT 1 FROM public."Assignment"               WHERE attachment_file_asset_id = p_file_asset_id)
    OR EXISTS (SELECT 1 FROM public."AssignmentSubmission"     WHERE submission_file_asset_id = p_file_asset_id)
    OR EXISTS (SELECT 1 FROM public."LibraryResource"          WHERE file_asset_id            = p_file_asset_id)
    OR EXISTS (SELECT 1 FROM public."SportsRegistrationPayment" WHERE slip_file_asset_id      = p_file_asset_id)
  );
END;
$$;
ALTER FUNCTION security_internal.is_file_asset_referenced(uuid) OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.is_file_asset_referenced(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION security_internal.is_file_asset_referenced(uuid) TO newtoz_worker_role;

-- 6. DB-Level Case-2 Race Closure Trigger (R2-C2-01)
CREATE OR REPLACE FUNCTION security_internal.prevent_deleted_file_asset_reference()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_col text := TG_ARGV[0];
  v_new_id uuid;
  v_old_id uuid;
  v_status public."FileAssetStatus";
BEGIN
  v_new_id := NULLIF(pg_catalog.to_jsonb(NEW) ->> v_col, '')::uuid;
  IF v_new_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    v_old_id := NULLIF(pg_catalog.to_jsonb(OLD) ->> v_col, '')::uuid;
    IF v_old_id IS NOT DISTINCT FROM v_new_id THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT fa.status INTO v_status
  FROM public."FileAsset" fa
  WHERE fa.id = v_new_id;

  IF v_status IN ('DELETE_PENDING'::public."FileAssetStatus", 'DELETED'::public."FileAssetStatus") THEN
    RAISE EXCEPTION 'FILE_ASSET_NOT_ATTACHABLE: FileAsset % has status %', v_new_id, v_status
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;
ALTER FUNCTION security_internal.prevent_deleted_file_asset_reference() OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.prevent_deleted_file_asset_reference() FROM PUBLIC;

-- AFTER triggers fire alphabetically after PostgreSQL's RI_ConstraintTrigger_c_* FK triggers,
-- which already acquire FOR KEY SHARE on public."FileAsset" (serializing behind C.2 FOR UPDATE
-- without requiring any UPDATE grant on FileAsset for newtoz_security_owner).
CREATE TRIGGER trg_pkg_sub_guard_file_asset         AFTER INSERT OR UPDATE OF slip_file_asset_id       ON public."PackageSubscription"       FOR EACH ROW EXECUTE FUNCTION security_internal.prevent_deleted_file_asset_reference('slip_file_asset_id');
CREATE TRIGGER trg_tenant_sub_guard_file_asset      AFTER INSERT OR UPDATE OF slip_file_asset_id       ON public."TenantSubscription"        FOR EACH ROW EXECUTE FUNCTION security_internal.prevent_deleted_file_asset_reference('slip_file_asset_id');
CREATE TRIGGER trg_superadmin_guard_file_asset      AFTER INSERT OR UPDATE OF avatar_file_asset_id     ON public."SuperAdminProfile"         FOR EACH ROW EXECUTE FUNCTION security_internal.prevent_deleted_file_asset_reference('avatar_file_asset_id');
CREATE TRIGGER trg_lesson_guard_file_asset          AFTER INSERT OR UPDATE OF file_asset_id            ON public."Lesson"                    FOR EACH ROW EXECUTE FUNCTION security_internal.prevent_deleted_file_asset_reference('file_asset_id');
CREATE TRIGGER trg_assignment_guard_file_asset      AFTER INSERT OR UPDATE OF attachment_file_asset_id ON public."Assignment"                FOR EACH ROW EXECUTE FUNCTION security_internal.prevent_deleted_file_asset_reference('attachment_file_asset_id');
CREATE TRIGGER trg_assignment_sub_guard_file_asset  AFTER INSERT OR UPDATE OF submission_file_asset_id ON public."AssignmentSubmission"      FOR EACH ROW EXECUTE FUNCTION security_internal.prevent_deleted_file_asset_reference('submission_file_asset_id');
CREATE TRIGGER trg_library_res_guard_file_asset     AFTER INSERT OR UPDATE OF file_asset_id            ON public."LibraryResource"           FOR EACH ROW EXECUTE FUNCTION security_internal.prevent_deleted_file_asset_reference('file_asset_id');
CREATE TRIGGER trg_sports_pay_guard_file_asset      AFTER INSERT OR UPDATE OF slip_file_asset_id       ON public."SportsRegistrationPayment" FOR EACH ROW EXECUTE FUNCTION security_internal.prevent_deleted_file_asset_reference('slip_file_asset_id');
