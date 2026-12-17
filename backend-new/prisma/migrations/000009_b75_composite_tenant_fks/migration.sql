-- ============================================================================
-- Migration 000009: B7.5 Composite Tenant Foreign Keys on LiveClassSession
-- Stage-2 (newtoz_migrator) compatible. 100% lossless LIFO rollback.
-- Uses PostgreSQL MATCH SIMPLE semantics for nullable course_id / package_id.
-- ============================================================================

-- Preflight: Fail closed if any LiveClassSession has an orphaned or cross-tenant course_id / package_id
DO $$
DECLARE
  v_bad_course bigint;
  v_bad_package bigint;
BEGIN
  SELECT pg_catalog.count(*) INTO v_bad_course
  FROM public."LiveClassSession" l
  WHERE l.course_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public."Course" c
      WHERE c.id = l.course_id AND c.tenant_id = l.tenant_id
    );

  IF v_bad_course > 0 THEN
    RAISE EXCEPTION 'B7.5 preflight failed: % LiveClassSession rows reference a missing or cross-tenant Course', v_bad_course;
  END IF;

  SELECT pg_catalog.count(*) INTO v_bad_package
  FROM public."LiveClassSession" l
  WHERE l.package_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public."Package" p
      WHERE p.id = l.package_id AND p.tenant_id = l.tenant_id
    );

  IF v_bad_package > 0 THEN
    RAISE EXCEPTION 'B7.5 preflight failed: % LiveClassSession rows reference a missing or cross-tenant Package', v_bad_package;
  END IF;
END $$;

-- Step 1: Parent composite unique constraints
ALTER TABLE public."Course"
  ADD CONSTRAINT uq_course_id_tenant UNIQUE (id, tenant_id);

ALTER TABLE public."Package"
  ADD CONSTRAINT uq_package_id_tenant UNIQUE (id, tenant_id);

-- Step 2: Composite tenant-enforced foreign keys (MATCH SIMPLE default)
ALTER TABLE public."LiveClassSession"
  ADD CONSTRAINT fk_live_class_course_tenant
    FOREIGN KEY (course_id, tenant_id)
    REFERENCES public."Course" (id, tenant_id)
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE public."LiveClassSession"
  ADD CONSTRAINT fk_live_class_package_tenant
    FOREIGN KEY (package_id, tenant_id)
    REFERENCES public."Package" (id, tenant_id)
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Step 3: Drop legacy single-column foreign keys
ALTER TABLE public."LiveClassSession"
  DROP CONSTRAINT IF EXISTS "LiveClassSession_course_id_fkey",
  DROP CONSTRAINT IF EXISTS "LiveClassSession_package_id_fkey";
