-- ============================================================================
-- Rollback 000009: Reverses B7.5 Composite Tenant Foreign Keys
-- Strict LIFO: must run AFTER rollback-000010.sql. 100% lossless.
-- Restores legacy single-column FKs BEFORE dropping composite FKs, then
-- verifies zero pg_depend dependents before dropping parent uniques.
-- ============================================================================

ALTER TABLE public."LiveClassSession"
  ADD CONSTRAINT "LiveClassSession_course_id_fkey"
    FOREIGN KEY (course_id) REFERENCES public."Course" (id)
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."LiveClassSession"
  ADD CONSTRAINT "LiveClassSession_package_id_fkey"
    FOREIGN KEY (package_id) REFERENCES public."Package" (id)
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."LiveClassSession"
  DROP CONSTRAINT IF EXISTS fk_live_class_course_tenant,
  DROP CONSTRAINT IF EXISTS fk_live_class_package_tenant;

DO $$
DECLARE
  v_deps bigint;
BEGIN
  SELECT pg_catalog.count(*) INTO v_deps
  FROM pg_catalog.pg_depend d
  JOIN pg_catalog.pg_constraint c ON c.oid = d.refobjid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
  WHERE n.nspname = 'public'
    AND c.conname IN ('uq_course_id_tenant', 'uq_package_id_tenant')
    AND d.deptype = 'n'
    AND d.classid = 'pg_catalog.pg_constraint'::regclass;

  IF v_deps > 0 THEN
    RAISE EXCEPTION 'rollback-000009 blocked: % remaining constraint dependents reference uq_course_id_tenant or uq_package_id_tenant', v_deps;
  END IF;
END $$;

ALTER TABLE public."Course"  DROP CONSTRAINT IF EXISTS uq_course_id_tenant;
ALTER TABLE public."Package" DROP CONSTRAINT IF EXISTS uq_package_id_tenant;
