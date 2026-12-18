import { NextFunction, Request, Response } from "express";

const ALLOWED_METHODS = "GET,POST,PATCH,PUT,DELETE,OPTIONS";
const ALLOWED_HEADERS = "Authorization,Content-Type,X-Request-Id,Idempotency-Key";
const EXPOSED_HEADERS = "X-Request-Id,RateLimit-Limit,RateLimit-Remaining,RateLimit-Reset";

export function parseCorsAllowedOrigins(
  raw: string | undefined,
  options?: { requireHttps?: boolean }
): Set<string> {
  const origins = new Set<string>();
  if (!raw || raw.trim().length === 0) {
    return origins;
  }
  for (const entry of raw.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    if (trimmed === "*") {
      throw new Error("SECURITY VIOLATION (B1-M07): Wildcard '*' is forbidden in CORS_ALLOWED_ORIGINS");
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(`Invalid CORS_ALLOWED_ORIGINS entry: '${trimmed}'`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`CORS_ALLOWED_ORIGINS entry must use http:// or https://: '${trimmed}'`);
    }
    // WBR-L06: Reject insecure http:// origins in production when credentials are enabled
    if (options?.requireHttps && parsed.protocol !== "https:") {
      throw new Error(
        `SECURITY VIOLATION (WBR-L06): CORS_ALLOWED_ORIGINS entry must use https:// in production: '${trimmed}'`
      );
    }
    origins.add(parsed.origin);
  }
  return origins;
}

export function parseTrustProxySetting(raw: string | undefined): boolean | number | string {
  if (!raw || raw.trim().length === 0) {
    return false;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "false" || normalized === "0") {
    return false;
  }
  if (normalized === "true") {
    throw new Error(
      "SECURITY VIOLATION (B1-M07): TRUST_PROXY='true' blindly trusts arbitrary X-Forwarded-For headers; use an integer hop count (1-5) or 'loopback'/'uniquelocal'"
    );
  }
  if (normalized === "loopback" || normalized === "linklocal" || normalized === "uniquelocal") {
    return normalized;
  }
  if (/^[1-5]$/.test(normalized)) {
    return Number(normalized);
  }
  throw new Error(
    `Invalid TRUST_PROXY value '${raw}': use 'false', 'loopback', 'linklocal', 'uniquelocal', or hop count 1-5`
  );
}

/**
 * Strict CORS allowlist middleware (B1-M07).
 * Never emits wildcard '*' with credentials; reflects only exact allowlisted origins.
 */
export function createCorsMiddleware(allowedOrigins: Set<string>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const originHeader = req.headers.origin;
    if (!originHeader) {
      next();
      return;
    }

    res.vary("Origin");
    if (allowedOrigins.has(originHeader)) {
      res.setHeader("Access-Control-Allow-Origin", originHeader);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Methods", ALLOWED_METHODS);
      res.setHeader("Access-Control-Allow-Headers", ALLOWED_HEADERS);
      res.setHeader("Access-Control-Expose-Headers", EXPOSED_HEADERS);
      res.setHeader("Access-Control-Max-Age", "600");
    }

    if (req.method === "OPTIONS") {
      res.status(allowedOrigins.has(originHeader) ? 204 : 403).end();
      return;
    }

    next();
  };
}
