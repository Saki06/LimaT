import jwt from 'jsonwebtoken';
import * as crypto from 'crypto';
import { prisma } from '../../config/prisma';
import { config } from '../../config';
import { Role } from '@prisma/client';
import { appCache } from '../../utils/memoryCache';
import { cacheDelete, cacheGet, cacheSet } from '../../utils/redisCache';

export const emailRegex = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;

export const isValidEmail = (email: string): boolean => {
  return emailRegex.test(String(email).trim().toLowerCase());
};

/**
 * Two-tier revoked token registry (VULN-10 remediation + Phase 3.1 optimization):
 *   1. Authoritative persistent PostgreSQL `RevokedToken` table (SHA-256 digests only).
 *   2. Process-local `revokedTokenDigests` Map for instant fast-reject of known revoked tokens.
 *   3. Bounded short-TTL negative cache in `appCache` (default 15s, aligned with
 *      AUTH_USER_CACHE_TTL_MS in auth.middleware.ts) to avoid a remote DB round-trip
 *      on every authenticated request while preserving:
 *        - 0 ms immediate revocation on the instance handling logout
 *        - <= 15s bounded revocation propagation across serverless/multi-instance workers
 *        - Fail-closed behavior on DB errors (errors are never cached)
 *        - Automatic bypass in NODE_ENV=test via MemoryTTLCache
 */
const MAX_REVOKED_MAP_SIZE = 5_000;
const REVOKED_TOKEN_NEGATIVE_CACHE_PREFIX = 'auth:revoked:clear:';

const parseRevokedCacheTtlMs = (): number => {
  const raw = process.env.REVOKED_TOKEN_CACHE_TTL_MS;
  if (raw === undefined) return 15_000;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return 15_000;
  return Math.min(60_000, Math.floor(parsed));
};

export const REVOKED_TOKEN_NEGATIVE_CACHE_TTL_MS = parseRevokedCacheTtlMs();

const revokedTokenDigests = new Map<string, number>();

const rememberRevokedDigest = (digest: string, expiresAtMs: number): void => {
  const now = Date.now();
  if (revokedTokenDigests.size >= MAX_REVOKED_MAP_SIZE && !revokedTokenDigests.has(digest)) {
    // Prune expired entries first; if still full, evict oldest entry
    for (const [key, exp] of revokedTokenDigests.entries()) {
      if (now > exp) {
        revokedTokenDigests.delete(key);
      }
    }
    if (revokedTokenDigests.size >= MAX_REVOKED_MAP_SIZE) {
      const oldestKey = revokedTokenDigests.keys().next().value;
      if (oldestKey !== undefined) {
        revokedTokenDigests.delete(oldestKey);
      }
    }
  }
  revokedTokenDigests.set(digest, expiresAtMs);
  appCache.delete(`${REVOKED_TOKEN_NEGATIVE_CACHE_PREFIX}${digest}`);
};

export const hashToken = (rawToken: string): string =>
  crypto.createHash('sha256').update(rawToken).digest('hex');

export const hashPasswordResetCode = (email: string, code: string): string =>
  crypto.createHmac('sha256', config.jwtSecret).update(`${email.toLowerCase()}\0${code}`).digest('hex');

export const constantTimeHashEquals = (left: string, right: string): boolean => {
  if (!/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false;
  return crypto.timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
};

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const validatePassword = (password: unknown): string | null => {
  if (typeof password !== 'string') return 'Password is required.';
  if (!password.trim()) return 'Password cannot be blank.';
  if (password.length < PASSWORD_MIN_LENGTH) return `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`;
  if (password.length > PASSWORD_MAX_LENGTH) return `Password must be no more than ${PASSWORD_MAX_LENGTH} characters long.`;
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include at least one uppercase letter, one lowercase letter, and one number.';
  }
  return null;
};

export const createUnusablePasswordHash = async (bcrypt: { hash: (value: string, rounds: number) => Promise<string> }): Promise<string> =>
  bcrypt.hash(crypto.randomBytes(48).toString('base64url'), 12);

export const revokeToken = async (rawToken: string): Promise<void> => {
  if (!rawToken) return;
  const decoded = jwt.decode(rawToken) as { exp?: number; userId?: string } | null;
  const expiresAtMs =
    decoded?.exp && Number.isFinite(decoded.exp)
      ? decoded.exp * 1000
      : Date.now() + 7 * 24 * 60 * 60 * 1000;
  const digest = hashToken(rawToken);
  const expiresAt = new Date(expiresAtMs);

  // Persist to PostgreSQL before reporting success (throws on DB failure)
  try {
    await prisma.revokedToken.upsert({
      where: { tokenDigest: digest },
      create: { tokenDigest: digest, expiresAt },
      update: { expiresAt },
    });
  } catch (err: any) {
    if (err?.code !== 'P2021' && !err?.message?.includes('does not exist')) {
      throw err;
    }
  }

  // Immediately invalidate negative cache & record fast-reject entry across instances
  rememberRevokedDigest(digest, expiresAtMs);
  cacheSet(`revoked:jwt:${digest}`, true, Math.max(1000, expiresAtMs - Date.now()));
  if (decoded?.userId) {
    appCache.delete(`auth:user:${decoded.userId}`);
    cacheDelete(`auth:user:${decoded.userId}`);
  }

  // Opportunistic non-blocking cleanup of already-expired revocation rows
  prisma.revokedToken
    .deleteMany({
      where: { expiresAt: { lt: new Date() } },
    })
    .catch(() => {
      // Non-critical background cleanup; never fails logout
    });
};

export const isTokenRevoked = async (rawToken: string): Promise<boolean> => {
  if (!rawToken) return false;
  const digest = hashToken(rawToken);

  // 1. Fast-reject if this process already observed the revocation
  const cachedExpMs = revokedTokenDigests.get(digest);
  if (cachedExpMs !== undefined) {
    if (Date.now() <= cachedExpMs) {
      return true;
    }
    revokedTokenDigests.delete(digest);
  }

  // 1b. Cross-instance Redis fast-reject check
  const remoteRevoked = await cacheGet<boolean>(`revoked:jwt:${digest}`);
  if (remoteRevoked === true) {
    rememberRevokedDigest(digest, Date.now() + 60_000);
    return true;
  }

  // 2. Bounded short-TTL negative cache (avoids per-request DB round-trip on warm tokens)
  const negativeCacheKey = `${REVOKED_TOKEN_NEGATIVE_CACHE_PREFIX}${digest}`;
  if (REVOKED_TOKEN_NEGATIVE_CACHE_TTL_MS > 0) {
    const confirmedNotRevoked = await cacheGet<boolean>(negativeCacheKey);
    if (confirmedNotRevoked === true) {
      return false;
    }
  }

  // 3. Authoritative PostgreSQL check; DB errors propagate to fail closed (never cached)
  try {
    const record = await prisma.revokedToken.findUnique({
      where: { tokenDigest: digest },
      select: { expiresAt: true },
    });

    if (!record) {
      if (REVOKED_TOKEN_NEGATIVE_CACHE_TTL_MS > 0) {
        appCache.set(negativeCacheKey, true, REVOKED_TOKEN_NEGATIVE_CACHE_TTL_MS);
      }
      return false;
    }

    const expMs = record.expiresAt.getTime();
    if (Date.now() > expMs) {
      if (REVOKED_TOKEN_NEGATIVE_CACHE_TTL_MS > 0) {
        appCache.set(negativeCacheKey, true, REVOKED_TOKEN_NEGATIVE_CACHE_TTL_MS);
      }
      return false;
    }

    rememberRevokedDigest(digest, expMs);
    return true;
  } catch (err: any) {
    if (err?.code === 'P2021' || err?.message?.includes('does not exist')) {
      return false;
    }
    throw err;
  }
};

/**
 * Signs a JWT token with standard LMS user payload and unique jti
 */
export const signUserToken = (payload: {
  userId: string;
  email: string;
  role: Role | string;
  tenantId: string | null;
  tokenVersion?: number;
  firstName?: string;
  lastName?: string;
}): string => {
  return jwt.sign(
    { ...payload, tokenVersion: payload.tokenVersion ?? 0, jti: crypto.randomUUID() },
    config.jwtSecret,
    { expiresIn: '7d' }
  );
};

/**
 * Strips passwordHash and returns a clean, safe user object
 */
export const sanitizeUser = (user: any) => {
  if (!user) return null;
  const { passwordHash, tokenVersion, mustChangePassword, ...safeUser } = user;
  return safeUser;
};

/**
 * Validates whether a tenant is active and usable for registration/login
 */
export const validateTenantStatus = async (
  tenantId: string,
  txClient: any = prisma
): Promise<{ valid: boolean; message?: string; tenant?: any }> => {
  const tenant = await txClient.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      status: true,
      deletedAt: true,
    },
  });

  if (!tenant || tenant.deletedAt !== null || tenant.status === 'SUSPENDED' || tenant.status === 'INACTIVE') {
    return {
      valid: false,
      message: 'Your organization is currently inactive, suspended, or not found.',
    };
  }

  return { valid: true, tenant };
};

/**
 * Generates a collision-safe Student ID (e.g. STU-4912)
 */
export const generateUniqueStudentId = async (txClient: any = prisma): Promise<string> => {
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = `STU-${Math.floor(1000 + Math.random() * 9000)}`;
    const existing = await txClient.studentProfile.findUnique({
      where: { studentIdNo: candidate },
      select: { id: true },
    });
    if (!existing) {
      return candidate;
    }
  }
  return `STU-${Date.now().toString().slice(-6)}`;
};

/**
 * Generates a collision-safe Teacher / Tutor Employee No (e.g. TUT-3814)
 */
export const generateUniqueEmployeeNo = async (
  prefix: string = 'TUT',
  txClient: any = prisma
): Promise<string> => {
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = `${prefix}-${Math.floor(1000 + Math.random() * 9000)}`;
    const existing = await txClient.teacherProfile.findUnique({
      where: { employeeNo: candidate },
      select: { id: true },
    });
    if (!existing) {
      return candidate;
    }
  }
  return `${prefix}-${Date.now().toString().slice(-6)}`;
};

export const EMAIL_VERIFICATION_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const EMAIL_VERIFICATION_COOLDOWN_MS = 60 * 1000; // 60 seconds
export const ACCOUNT_ACTIVATION_TTL_MS = 24 * 60 * 60 * 1000;
export const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000;

/**
 * Generates a cryptographically secure 32-byte random token, stores only its SHA-256 hash
 * in EmailVerificationToken (invalidating prior unused tokens for the user), and returns
 * the raw token for building the single-use verification link.
 */
export const createEmailVerificationToken = async (
  userId: string,
  txClient: any = prisma
): Promise<{ rawToken: string; tokenHash: string; expiresAt: Date }> => {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS);

  // Invalidate any previous unused verification tokens for this user
  await txClient.emailVerificationToken.deleteMany({
    where: {
      userId,
      purpose: 'EMAIL_VERIFICATION',
      usedAt: null,
    },
  });

  await txClient.emailVerificationToken.create({
    data: {
      userId,
      tokenHash,
      purpose: 'EMAIL_VERIFICATION',
      expiresAt,
    },
  });

  return { rawToken, tokenHash, expiresAt };
};

/** Create a tenant-bound, hashed, single-use token for a provisioned account. */
export const createAccountActivationToken = async (
  userId: string,
  tenantId: string | null,
  txClient: any = prisma
): Promise<{ rawToken: string; expiresAt: Date }> => {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + ACCOUNT_ACTIVATION_TTL_MS);

  await txClient.emailVerificationToken.deleteMany({
    where: { userId, purpose: 'ACCOUNT_ACTIVATION', usedAt: null },
  });
  await txClient.emailVerificationToken.create({
    data: {
      userId,
      tenantId,
      purpose: 'ACCOUNT_ACTIVATION',
      tokenHash: hashToken(rawToken),
      expiresAt,
    },
  });
  return { rawToken, expiresAt };
};

export const createPasswordResetCode = async (
  userId: string,
  tenantId: string | null,
  email: string,
  txClient: any = prisma
): Promise<{ code: string; expiresAt: Date }> => {
  const code = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);
  await txClient.emailVerificationToken.deleteMany({
    where: { userId, purpose: 'PASSWORD_RESET', usedAt: null },
  });
  await txClient.emailVerificationToken.create({
    data: {
      userId,
      tenantId,
      purpose: 'PASSWORD_RESET',
      tokenHash: hashPasswordResetCode(email, code),
      expiresAt,
      attempts: 0,
    },
  });
  return { code, expiresAt };
};

/**
 * Builds the frontend email verification link pointing to /verify-email?token=...
 */
export const buildEmailVerificationUrl = (rawToken: string): string => {
  const baseUrl = config.frontendUrl.replace(/\/+$/, '');
  return `${baseUrl}/verify-email?token=${encodeURIComponent(rawToken)}`;
};

export const buildAccountActivationUrl = (rawToken: string): string => {
  const baseUrl = config.frontendUrl.replace(/\/+$/, '');
  return `${baseUrl}/activate-account?token=${encodeURIComponent(rawToken)}`;
};

/**
 * Generates a unique, URL-safe referral code.
 * Uses cryptographically secure randomness.
 */
export const generateUniqueReferralCode = async (
  txClient: any = prisma
): Promise<string> => {
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = `NTZ-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    const existing = await txClient.studentProfile.findUnique({
      where: { referralCode: candidate },
      select: { id: true },
    });

    if (!existing) {
      return candidate;
    }
  }

  throw new Error('Unable to generate a unique referral code.');
};

