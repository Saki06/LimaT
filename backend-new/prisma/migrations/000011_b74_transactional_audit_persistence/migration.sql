-- ============================================================================
-- Migration 000011: B7.4 Transactional Audit Persistence + B12-G02
-- REQUIRES Stage-1 authority (OWNER TO newtoz_security_owner).
-- Approved Option 1: security_internal.audit_idempotency_keys does NOT use FORCE RLS,
-- matching baseline security_internal.used_context_nonces (000002:252-263).
-- ============================================================================

-- 1. Idempotency tracking table (owned by newtoz_security_owner, REVOKE ALL FROM PUBLIC, no FORCE RLS)
CREATE TABLE security_internal.audit_idempotency_keys (
  scope_tenant_id UUID NOT NULL,
  scope_actor_id UUID NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL,
  audit_log_id UUID NOT NULL,
  audit_created_at TIMESTAMPTZ(6) NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  PRIMARY KEY (scope_tenant_id, scope_actor_id, idempotency_key)
);

CREATE INDEX idx_audit_idempotency_keys_created_at
  ON security_internal.audit_idempotency_keys (created_at);

ALTER TABLE security_internal.audit_idempotency_keys OWNER TO newtoz_security_owner;
REVOKE ALL ON TABLE security_internal.audit_idempotency_keys FROM PUBLIC;

-- 2. Complete the remaining 8 column-level INSERT grants on public."AuditLog" for newtoz_security_owner
GRANT INSERT (
  tenant_id, actor_user_id, actor_role, reason,
  before_json, after_json, request_id, ip_address
) ON public."AuditLog" TO newtoz_security_owner;

-- 3. Narrow INSERT RLS policy for verified app actors (restores actor_role check — R2-B74-03)
CREATE POLICY rls_audit_log_insert_verified_app ON public."AuditLog"
  FOR INSERT TO newtoz_security_owner
  WITH CHECK (
    security_internal.app_context_is_valid()
    AND tenant_id IS NOT NULL
    AND tenant_id::text = pg_catalog.current_setting('app.verified_tenant_id', TRUE)
    AND actor_user_id IS NOT NULL
    AND actor_user_id::text = pg_catalog.current_setting('app.verified_user_id', TRUE)
    AND actor_role IS NOT NULL
    AND actor_role::text = pg_catalog.current_setting('app.verified_role', TRUE)
  );

-- 4. SECURITY DEFINER append_audit_log(...)
CREATE OR REPLACE FUNCTION security_internal.append_audit_log(
  p_idempotency_key text,
  p_action public."AuditAction",
  p_entity_type text,
  p_entity_id text,
  p_reason text DEFAULT NULL,
  p_before_json jsonb DEFAULT NULL,
  p_after_json jsonb DEFAULT NULL,
  p_metadata_json jsonb DEFAULT NULL,
  p_request_id text DEFAULT NULL,
  p_ip_address text DEFAULT NULL
) RETURNS TABLE (
  audit_log_id uuid,
  audit_created_at timestamptz,
  deduplicated boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_tenant_id uuid;
  v_actor_id uuid;
  v_actor_role public."Role";
  v_scope_tenant uuid;
  v_payload_sha256 text;
  v_new_id uuid := pg_catalog.gen_random_uuid();
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_inserted_key text;
  v_existing RECORD;
BEGIN
  IF NOT security_internal.app_context_is_valid() THEN
    RAISE EXCEPTION 'Verified actor context required' USING ERRCODE = '42501';
  END IF;
  IF p_idempotency_key IS NULL OR pg_catalog.btrim(p_idempotency_key) = '' OR pg_catalog.char_length(p_idempotency_key) > 200 THEN
    RAISE EXCEPTION 'Invalid p_idempotency_key' USING ERRCODE = '22023';
  END IF;
  IF p_action IS NULL OR p_entity_type IS NULL OR pg_catalog.btrim(p_entity_type) = '' THEN
    RAISE EXCEPTION 'p_action and p_entity_type are required' USING ERRCODE = '22023';
  END IF;
  IF (p_before_json IS NOT NULL AND (pg_catalog.jsonb_typeof(p_before_json) <> 'object' OR pg_catalog.octet_length(p_before_json::text) > 65536))
     OR (p_after_json IS NOT NULL AND (pg_catalog.jsonb_typeof(p_after_json) <> 'object' OR pg_catalog.octet_length(p_after_json::text) > 65536))
     OR (p_metadata_json IS NOT NULL AND (pg_catalog.jsonb_typeof(p_metadata_json) <> 'object' OR pg_catalog.octet_length(p_metadata_json::text) > 65536)) THEN
    RAISE EXCEPTION 'JSONB audit fields must be objects <= 65536 bytes' USING ERRCODE = '22023';
  END IF;

  v_tenant_id := NULLIF(pg_catalog.current_setting('app.verified_tenant_id', TRUE), '')::uuid;
  v_actor_id := NULLIF(pg_catalog.current_setting('app.verified_user_id', TRUE), '')::uuid;
  v_actor_role := NULLIF(pg_catalog.current_setting('app.verified_role', TRUE), '')::public."Role";
  IF v_tenant_id IS NULL OR v_actor_id IS NULL OR v_actor_role IS NULL THEN
    RAISE EXCEPTION 'Incomplete verified actor context' USING ERRCODE = '42501';
  END IF;

  v_scope_tenant := COALESCE(v_tenant_id, '00000000-0000-0000-0000-000000000000'::uuid);

  v_payload_sha256 := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'tenant_id', v_tenant_id,
          'actor_user_id', v_actor_id,
          'actor_role', v_actor_role,
          'action', p_action,
          'entity_type', p_entity_type,
          'entity_id', p_entity_id,
          'reason', p_reason,
          'before_json', p_before_json,
          'after_json', p_after_json,
          'metadata_json', p_metadata_json,
          'request_id', p_request_id,
          'ip_address', p_ip_address
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  INSERT INTO security_internal.audit_idempotency_keys (
    scope_tenant_id, scope_actor_id, idempotency_key,
    payload_sha256, audit_log_id, audit_created_at, created_at
  ) VALUES (
    v_scope_tenant, v_actor_id, p_idempotency_key,
    v_payload_sha256, v_new_id, v_now, v_now
  )
  ON CONFLICT (scope_tenant_id, scope_actor_id, idempotency_key) DO NOTHING
  RETURNING idempotency_key INTO v_inserted_key;

  IF v_inserted_key IS NOT NULL THEN
    INSERT INTO public."AuditLog" (
      id, tenant_id, actor_user_id, actor_role, action,
      entity_type, entity_id, reason, before_json, after_json,
      metadata_json, request_id, ip_address, created_at
    ) VALUES (
      v_new_id, v_tenant_id, v_actor_id, v_actor_role, p_action,
      p_entity_type, NULLIF(pg_catalog.btrim(p_entity_id), '')::uuid, p_reason, p_before_json, p_after_json,
      p_metadata_json, p_request_id, p_ip_address, v_now
    );
    RETURN QUERY SELECT v_new_id, v_now, FALSE;
    RETURN;
  END IF;

  SELECT k.payload_sha256, k.audit_log_id, k.audit_created_at
  INTO v_existing
  FROM security_internal.audit_idempotency_keys k
  WHERE k.scope_tenant_id = v_scope_tenant
    AND k.scope_actor_id = v_actor_id
    AND k.idempotency_key = p_idempotency_key;

  IF v_existing.payload_sha256 IS DISTINCT FROM v_payload_sha256 THEN
    RAISE EXCEPTION 'AUDIT_IDEMPOTENCY_PAYLOAD_MISMATCH' USING ERRCODE = '23505';
  END IF;

  RETURN QUERY SELECT v_existing.audit_log_id, v_existing.audit_created_at, TRUE;
END;
$$;

ALTER FUNCTION security_internal.append_audit_log(
  text, public."AuditAction", text, text, text, jsonb, jsonb, jsonb, text, text
) OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.append_audit_log(
  text, public."AuditAction", text, text, text, jsonb, jsonb, jsonb, text, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION security_internal.append_audit_log(
  text, public."AuditAction", text, text, text, jsonb, jsonb, jsonb, text, text
) TO newtoz_user_role;

-- 5. Mandatory B12-G02 Purge Function (never touches public."AuditLog")
CREATE OR REPLACE FUNCTION security_internal.purge_expired_audit_idempotency_keys(
  p_retention_days integer DEFAULT 30
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, security_internal
AS $$
DECLARE
  v_deleted integer := 0;
BEGIN
  IF p_retention_days IS NULL OR p_retention_days < 1 OR p_retention_days > 3650 THEN
    RAISE EXCEPTION 'Invalid p_retention_days: must be between 1 and 3650' USING ERRCODE = '22023';
  END IF;

  WITH expired AS (
    SELECT scope_tenant_id, scope_actor_id, idempotency_key
    FROM security_internal.audit_idempotency_keys
    WHERE created_at < pg_catalog.clock_timestamp() - pg_catalog.make_interval(days => p_retention_days)
    ORDER BY created_at ASC
    LIMIT 10000
    FOR UPDATE SKIP LOCKED
  ),
  removed AS (
    DELETE FROM security_internal.audit_idempotency_keys k
    USING expired e
    WHERE k.scope_tenant_id = e.scope_tenant_id
      AND k.scope_actor_id = e.scope_actor_id
      AND k.idempotency_key = e.idempotency_key
    RETURNING 1
  )
  SELECT pg_catalog.count(*)::integer INTO v_deleted FROM removed;
  RETURN v_deleted;
END;
$$;

ALTER FUNCTION security_internal.purge_expired_audit_idempotency_keys(integer) OWNER TO newtoz_security_owner;
REVOKE ALL ON FUNCTION security_internal.purge_expired_audit_idempotency_keys(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION security_internal.purge_expired_audit_idempotency_keys(integer) TO newtoz_worker_role;
