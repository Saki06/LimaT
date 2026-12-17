-- ============================================================================
-- Rollback 000008: Reverses B7.2 PackageSubscription Slip FileAsset Uniqueness
-- Strict LIFO: must run AFTER rollback-000009.sql. 100% lossless.
-- ============================================================================

DROP INDEX IF EXISTS public.uq_package_subscription_slip_asset_active;
