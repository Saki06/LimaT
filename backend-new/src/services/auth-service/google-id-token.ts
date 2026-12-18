import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { AppError } from "../../common/errors/app-error";

interface GoogleJwk extends crypto.JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

interface GoogleJwksCache {
  keys: GoogleJwk[];
  fetchedAtMs: number;
}

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  givenName: string;
  familyName: string;
  picture: string | null;
}

const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const JWKS_TTL_MS = 60 * 60 * 1000; // 1 hour
const GOOGLE_ISSUERS: [string, ...string[]] = ["https://accounts.google.com", "accounts.google.com"];
const DEFAULT_DEV_GOOGLE_CLIENT_ID =
  "786252089709-nac7u469ercpt25hqjg1jkavga6d70hp.apps.googleusercontent.com";

let jwksCache: GoogleJwksCache | null = null;

async function fetchGoogleJwks(forceRefresh = false): Promise<GoogleJwk[]> {
  if (!forceRefresh && jwksCache && Date.now() - jwksCache.fetchedAtMs < JWKS_TTL_MS) {
    return jwksCache.keys;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(GOOGLE_JWKS_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Google JWKS HTTP ${res.status}`);
    }
    const body = (await res.json()) as { keys?: GoogleJwk[] };
    if (!Array.isArray(body?.keys) || body.keys.length === 0) {
      throw new Error("Google JWKS response contained no keys");
    }
    jwksCache = { keys: body.keys, fetchedAtMs: Date.now() };
    return body.keys;
  } catch (err) {
    if (jwksCache && jwksCache.keys.length > 0) {
      return jwksCache.keys;
    }
    throw AppError.serviceUnavailable(
      `Unable to reach Google OAuth certificate authority: ${err instanceof Error ? err.message : "network error"}`,
      "GOOGLE_JWKS_UNAVAILABLE"
    );
  } finally {
    clearTimeout(timer);
  }
}

function getAllowedGoogleClientIds(): string[] {
  const configured = (process.env.GOOGLE_CLIENT_ID || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (configured.length > 0) {
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw AppError.serviceUnavailable(
      "GOOGLE_CLIENT_ID is not configured on the authentication service",
      "GOOGLE_OAUTH_NOT_CONFIGURED"
    );
  }
  return [DEFAULT_DEV_GOOGLE_CLIENT_ID];
}

/**
 * Cryptographically verifies a Google Identity Services ID token (JWT) against
 * Google's live RS256 JWKS certificates, enforcing issuer, audience, expiry, and email_verified.
 */
export async function verifyGoogleIdToken(idToken: string): Promise<VerifiedGoogleIdentity> {
  const decodedComplete = jwt.decode(idToken, { complete: true });
  if (!decodedComplete || typeof decodedComplete === "string" || !decodedComplete.header?.kid) {
    throw AppError.unauthorized("Invalid Google ID token format", "INVALID_GOOGLE_TOKEN");
  }

  const kid = decodedComplete.header.kid;
  let keys = await fetchGoogleJwks(false);
  let jwk = keys.find((k) => k.kid === kid);
  if (!jwk) {
    keys = await fetchGoogleJwks(true);
    jwk = keys.find((k) => k.kid === kid);
  }
  if (!jwk) {
    throw AppError.unauthorized("Google signing key not recognized", "INVALID_GOOGLE_TOKEN");
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
  const allowedAudiences = getAllowedGoogleClientIds();

  let payload: jwt.JwtPayload;
  try {
    const verified = jwt.verify(idToken, publicKey, {
      algorithms: ["RS256"],
      issuer: GOOGLE_ISSUERS,
      audience: allowedAudiences.length === 1 ? allowedAudiences[0] : (allowedAudiences as [string, ...string[]]),
    });
    if (typeof verified === "string") {
      throw new Error("Unexpected string JWT payload");
    }
    payload = verified;
  } catch {
    throw AppError.unauthorized("Google ID token verification failed or expired", "INVALID_GOOGLE_TOKEN");
  }

  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const emailVerified = payload.email_verified === true;
  if (!email || !emailVerified || !payload.sub) {
    throw AppError.unauthorized("Google account email is not verified", "GOOGLE_EMAIL_UNVERIFIED");
  }

  return {
    sub: String(payload.sub),
    email,
    emailVerified,
    givenName: typeof payload.given_name === "string" ? payload.given_name.trim() : "",
    familyName: typeof payload.family_name === "string" ? payload.family_name.trim() : "",
    picture: typeof payload.picture === "string" ? payload.picture.trim() : null,
  };
}
