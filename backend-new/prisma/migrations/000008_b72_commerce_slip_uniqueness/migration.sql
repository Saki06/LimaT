-- ============================================================================
-- Migration 000008: B7.2 PackageSubscription Slip FileAsset Uniqueness
-- Stage-2 (newtoz_migrator) compatible. 100% lossless rollback.
-- ============================================================================

-- Preflight: Fail closed if any active/pending/expired slip_file_asset_id is reused
DO $$
DECLARE
  v_dups bigint;
BEGIN
  SELECT pg_catalog.count(*) INTO v_dups
  FROM (
    SELECT slip_file_asset_id
    FROM public."PackageSubscription"
    WHERE slip_file_asset_id IS NOT NULL
      AND status <> 'REJECTED'::public."SubscriptionStatus"
    GROUP BY slip_file_asset_id
    HAVING pg_catalog.count(*) > 1
  ) d;

  IF v_dups > 0 THEN
    RAISE EXCEPTION 'B7.2 preflight failed: % duplicate active slip_file_asset_id values exist', v_dups;
  END IF;
END $$;

CREATE UNIQUE INDEX uq_package_subscription_slip_asset_active
  ON public."PackageSubscription" (slip_file_asset_id)
  WHERE slip_file_asset_id IS NOT NULL
    AND status <> 'REJECTED'::public."SubscriptionStatus";
