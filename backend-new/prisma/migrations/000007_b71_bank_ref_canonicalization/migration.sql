-- ============================================================================
-- Migration 000007: B7.1 Bank Reference Canonicalization (OPEN-B10-01)
-- Stage-2 (newtoz_migrator) compatible.
-- Approved Rules:
--   1. Printable ASCII only: ^[ -~]+$ (with pre-canonicalization ASCII whitespace \x09-\x0d and \x20)
--   2. Valid PG17 hex vertical tab \x0b (never \v)
--   3. COLLATE "C" deterministic upper()
--   4. Plain-column partial unique index (tenant_id, bank_ref_no)
-- ============================================================================

-- Preflight 1: Fail closed if any legacy row contains non-ASCII or disallowed control/Unicode whitespace chars
DO $$
DECLARE
  v_bad bigint;
BEGIN
  SELECT pg_catalog.count(*) INTO v_bad
  FROM public."PackageSubscription"
  WHERE bank_ref_no IS NOT NULL
    AND bank_ref_no !~ E'^[\\x09-\\x0d\\x20-\\x7e]+$';

  IF v_bad > 0 THEN
    RAISE EXCEPTION 'B7.1 preflight failed: % PackageSubscription rows contain non-ASCII or disallowed control/Unicode whitespace characters in bank_ref_no', v_bad;
  END IF;
END $$;

-- Preflight 2: Fail closed if canonicalizing produces empty/short/overlong values or same-tenant duplicates (excluding REJECTED)
DO $$
DECLARE
  v_len_bad bigint;
  v_dups bigint;
BEGIN
  SELECT pg_catalog.count(*) INTO v_len_bad
  FROM public."PackageSubscription"
  WHERE bank_ref_no IS NOT NULL
    AND pg_catalog.char_length(
          pg_catalog.upper(
            pg_catalog.regexp_replace(
              pg_catalog.btrim(bank_ref_no, E' \t\n\r\f\x0b'),
              E'[ \t\n\r\f\x0b]+',
              ' ',
              'g'
            ) COLLATE "C"
          )
        ) NOT BETWEEN 3 AND 120;

  IF v_len_bad > 0 THEN
    RAISE EXCEPTION 'B7.1 preflight failed: % PackageSubscription rows have canonical bank_ref_no length outside 3..120', v_len_bad;
  END IF;

  SELECT pg_catalog.count(*) INTO v_dups
  FROM (
    SELECT tenant_id,
           pg_catalog.upper(
             pg_catalog.regexp_replace(
               pg_catalog.btrim(bank_ref_no, E' \t\n\r\f\x0b'),
               E'[ \t\n\r\f\x0b]+',
               ' ',
               'g'
             ) COLLATE "C"
           ) AS canon_ref
    FROM public."PackageSubscription"
    WHERE bank_ref_no IS NOT NULL
      AND status <> 'REJECTED'::public."SubscriptionStatus"
    GROUP BY 1, 2
    HAVING pg_catalog.count(*) > 1
  ) d;

  IF v_dups > 0 THEN
    RAISE EXCEPTION 'B7.1 preflight failed: % duplicate (tenant_id, canonical bank_ref_no) groups exist', v_dups;
  END IF;
END $$;

-- Step 1: Backfill canonical format on existing non-null rows
UPDATE public."PackageSubscription"
SET bank_ref_no = pg_catalog.upper(
      pg_catalog.regexp_replace(
        pg_catalog.btrim(bank_ref_no, E' \t\n\r\f\x0b'),
        E'[ \t\n\r\f\x0b]+',
        ' ',
        'g'
      ) COLLATE "C"
    )
WHERE bank_ref_no IS NOT NULL
  AND bank_ref_no <> pg_catalog.upper(
      pg_catalog.regexp_replace(
        pg_catalog.btrim(bank_ref_no, E' \t\n\r\f\x0b'),
        E'[ \t\n\r\f\x0b]+',
        ' ',
        'g'
      ) COLLATE "C"
    );

-- Step 2: Enforce printable ASCII + canonical storage invariant at DB boundary
ALTER TABLE public."PackageSubscription"
  ADD CONSTRAINT chk_pkg_sub_bank_ref_canonical CHECK (
    bank_ref_no IS NULL OR (
      bank_ref_no ~ E'^[ -~]+$'
      AND pg_catalog.char_length(bank_ref_no) BETWEEN 3 AND 120
      AND bank_ref_no = pg_catalog.upper(
            pg_catalog.regexp_replace(
              pg_catalog.btrim(bank_ref_no, E' \t\n\r\f\x0b'),
              E'[ \t\n\r\f\x0b]+',
              ' ',
              'g'
            ) COLLATE "C"
          )
    )
  );

-- Step 3: Tenant-scoped partial unique index on plain columns (safe because CHECK enforces canonical storage)
CREATE UNIQUE INDEX uq_package_subscription_bank_ref_active
  ON public."PackageSubscription" (tenant_id, bank_ref_no)
  WHERE bank_ref_no IS NOT NULL
    AND status <> 'REJECTED'::public."SubscriptionStatus";

-- Step 4: Drop legacy global bank_ref_no unique index
DROP INDEX IF EXISTS public.uq_package_subscription_bank_ref;
