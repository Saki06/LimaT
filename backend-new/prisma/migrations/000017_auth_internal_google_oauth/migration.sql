-- 000017_auth_internal_google_oauth
-- Additive SECURITY DEFINER function for Google OAuth sign-in via auth-service (newtoz_auth_role).
-- Preserves strict auth role isolation (zero direct public.* access for newtoz_auth_role).

BEGIN;

CREATE OR REPLACE FUNCTION auth_internal.authenticate_google_and_issue_refresh(
  p_email TEXT,
  p_refresh_token_hash TEXT,
  p_family_id UUID,
  p_expires_at TIMESTAMPTZ,
  p_user_agent TEXT,
  p_ip_address TEXT
)
RETURNS TABLE (
  authenticated BOOLEAN,
  user_id UUID,
  tenant_id UUID,
  email TEXT,
  first_name TEXT,
  last_name TEXT,
  role TEXT,
  email_verified BOOLEAN,
  token_version INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_user RECORD;
  v_clean_email TEXT := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')));
BEGIN
  PERFORM pg_catalog.set_config('auth_internal.target_at_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_challenge_hash', '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_email',          '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_evt_hash',       '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_family',      '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_rt_hash',        '', TRUE);
  PERFORM pg_catalog.set_config('auth_internal.target_user_id',        '', TRUE);

  IF v_clean_email = ''
     OR pg_catalog.length(COALESCE(p_refresh_token_hash, '')) <> 64
     OR p_expires_at <= pg_catalog.now()
     OR p_expires_at > pg_catalog.now() + INTERVAL '30 days' THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::BOOLEAN, NULL::INTEGER;
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('auth_internal.target_email', v_clean_email, TRUE);

  SELECT u.id, u.tenant_id, u.email, u.first_name, u.last_name,
         u.role::TEXT AS role_text, u.email_verified, u.token_version
  INTO v_user
  FROM public."User" u
  WHERE pg_catalog.lower(u.email) = v_clean_email
    AND u.is_active = TRUE
    AND u.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::BOOLEAN, NULL::INTEGER;
    RETURN;
  END IF;

  UPDATE public."User"
  SET last_login_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE id = v_user.id;

  INSERT INTO public."RefreshToken" (id, user_id, token_hash, family_id, user_agent, ip_address, expires_at, created_at)
  VALUES (pg_catalog.gen_random_uuid(), v_user.id, p_refresh_token_hash, p_family_id, p_user_agent, p_ip_address, p_expires_at, pg_catalog.now());

  RETURN QUERY SELECT TRUE, v_user.id, v_user.tenant_id, v_user.email, v_user.first_name, v_user.last_name, v_user.role_text, TRUE, v_user.token_version;
END;
$$;

ALTER FUNCTION auth_internal.authenticate_google_and_issue_refresh(TEXT, TEXT, UUID, TIMESTAMPTZ, TEXT, TEXT) OWNER TO newtoz_auth_login_owner;
REVOKE ALL ON FUNCTION auth_internal.authenticate_google_and_issue_refresh(TEXT, TEXT, UUID, TIMESTAMPTZ, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_internal.authenticate_google_and_issue_refresh(TEXT, TEXT, UUID, TIMESTAMPTZ, TEXT, TEXT) TO newtoz_auth_role;

COMMIT;
