-- ============================================================================
-- Rollback 000007: Reverses B7.1 Bank Reference Canonicalization
-- Strict LIFO: must run AFTER rollback-000008.sql.
-- Conditionally data-blocked if cross-tenant or REJECTED+ACTIVE bank_ref_no
-- duplicates exist (fails closed before recreating legacy global index).
-- ============================================================================

DO $$
DECLARE
  v_dups bigint;
BEGIN
  SELECT pg_catalog.count(*) INTO v_dups
  FROM (
    SELECT bank_ref_no
    FROM public."PackageSubscription"
    WHERE bank_ref_no IS NOT NULL
    GROUP BY bank_ref_no
    HAVING pg_catalog.count(*) > 1
  ) d;

  IF v_dups > 0 THEN
    RAISE EXCEPTION 'rollback-000007 blocked: % duplicate bank_ref_no values exist across tenants or REJECTED rows; cannot restore legacy global uq_package_subscription_bank_ref without data loss', v_dups;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_package_subscription_bank_ref
  ON public."PackageSubscription" (bank_ref_no)
  WHERE bank_ref_no IS NOT NULL;

DROP INDEX IF EXISTS public.uq_package_subscription_bank_ref_active;

ALTER TABLE public."PackageSubscription"
  DROP CONSTRAINT IF EXISTS chk_pkg_sub_bank_ref_canonical;
