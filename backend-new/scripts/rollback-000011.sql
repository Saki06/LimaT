-- ============================================================================
-- Rollback 000011: Reverses B7.4 Transactional Audit Persistence + B12-G02
-- Strict LIFO: must run AFTER rollback-000012.sql.
-- 100% lossless for public."AuditLog" (preserves all audit rows).
-- ============================================================================

REVOKE ALL ON FUNCTION security_internal.purge_expired_audit_idempotency_keys(integer) FROM newtoz_worker_role;
DROP FUNCTION IF EXISTS security_internal.purge_expired_audit_idempotency_keys(integer);

REVOKE ALL ON FUNCTION security_internal.append_audit_log(
  text, public."AuditAction", text, text, text, jsonb, jsonb, jsonb, text, text
) FROM newtoz_user_role;
DROP FUNCTION IF EXISTS security_internal.append_audit_log(
  text, public."AuditAction", text, text, text, jsonb, jsonb, jsonb, text, text
);

DROP POLICY IF EXISTS rls_audit_log_insert_verified_app ON public."AuditLog";

REVOKE INSERT (
  tenant_id, actor_user_id, actor_role, reason,
  before_json, after_json, request_id, ip_address
) ON public."AuditLog" FROM newtoz_security_owner;

DROP TABLE IF EXISTS security_internal.audit_idempotency_keys;
