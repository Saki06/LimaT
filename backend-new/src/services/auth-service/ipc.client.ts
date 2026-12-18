import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { AppError } from "../../common/errors/app-error";
import { AuthTokenPair, PublicUserDto } from "../../modules/auth/auth.types";
import {
  InternalChangePasswordInput,
  InternalCompleteRegistrationInput,
  InternalCompleteSoloTutorInput,
  InternalGoogleLoginInput,
  InternalLoginInput,
  InternalLogoutInput,
  InternalRefreshInput,
  InternalResetPasswordInput,
  InternalVerifyEmailInput,
} from "./auth-service.schemas";

export const AUTH_SERVICE_IPC_HEADER = "x-auth-service-token";
const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_MAX_RESPONSE_BYTES = 64 * 1024; // 64 KB hard cap

const SAFE_PUBLIC_401_CODES = new Set<string>([
  "INVALID_CREDENTIALS",
  "INVALID_CURRENT_PASSWORD",
  "REFRESH_TOKEN_REPLAY",
  "REFRESH_TOKEN_EXPIRED",
  "ACCOUNT_INACTIVE_OR_UNVERIFIED",
  "TENANT_SUSPENDED",
  "INVALID_REFRESH_TOKEN",
  "INVALID_GOOGLE_TOKEN",
  "GOOGLE_EMAIL_UNVERIFIED",
]);

const SAFE_PUBLIC_400_CODES = new Set<string>([
  "VALIDATION_ERROR",
  "INVALID_VERIFICATION_TOKEN",
  "INVALID_RESET_TOKEN",
  "INVALID_OR_EXPIRED_CHALLENGE",
  "SAME_PASSWORD",
]);

const SAFE_PUBLIC_409_CODES = new Set<string>(["EMAIL_CONFLICT", "SLUG_CONFLICT"]);
const SAFE_PUBLIC_404_CODES = new Set<string>(["ACCOUNT_NOT_FOUND"]);

export interface AuthServiceClient {
  completeRegistration(input: InternalCompleteRegistrationInput): Promise<{
    user: PublicUserDto;
    studentProfileId: string | null;
    parentProfileId: string | null;
  }>;
  completeSoloTutorOnboarding(input: InternalCompleteSoloTutorInput): Promise<{
    tenantId: string;
    tenantSlug: string;
    userId: string;
    teacherProfileId: string;
  }>;
  login(input: InternalLoginInput): Promise<{ user: PublicUserDto; tokens: AuthTokenPair }>;
  googleLogin?(input: InternalGoogleLoginInput): Promise<{ user: PublicUserDto; tokens: AuthTokenPair }>;
  refresh(input: InternalRefreshInput): Promise<{ tokens: AuthTokenPair }>;
  logout(input: InternalLogoutInput): Promise<{ loggedOut: true }>;
  verifyEmail(input: InternalVerifyEmailInput): Promise<{ verified: true; userId: string; email: string }>;
  resetPassword(input: InternalResetPasswordInput): Promise<{ passwordReset: true }>;
  changePassword(input: InternalChangePasswordInput): Promise<{ changed: true; tokenVersion: number }>;
  isHealthy?(): Promise<boolean>;
}

export interface HttpAuthServiceClientOptions {
  baseUrl: string;
  timeoutMs?: number;
  maxResponseBytes?: number;
  sharedAuthToken?: string;
  caCertPath?: string;
  clientCertPath?: string;
  clientKeyPath?: string;
  requireHttps?: boolean;
}

function validateTokenPair(tokens?: Partial<AuthTokenPair>): AuthTokenPair {
  if (
    !tokens ||
    typeof tokens.accessToken !== "string" ||
    tokens.accessToken.length < 10 ||
    typeof tokens.refreshToken !== "string" ||
    tokens.refreshToken.length < 32 ||
    typeof tokens.expiresInSeconds !== "number" ||
    !Number.isFinite(tokens.expiresInSeconds) ||
    tokens.expiresInSeconds <= 0
  ) {
    throw AppError.serviceUnavailable("Invalid response from authentication service", "AUTH_SERVICE_INVALID_RESPONSE");
  }
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresInSeconds: tokens.expiresInSeconds,
  };
}

/**
 * Private-VPC IPC client used by `api-user` to call the dedicated `auth-service`.
 * Enforces mandatory authenticated IPC (shared token or mTLS), strict timeout,
 * bounded response size, strict response shape validation, and fail-closed error mapping.
 * Never falls back to direct database access and never logs tokens or IPC secrets.
 */
export class HttpAuthServiceClient implements AuthServiceClient {
  private readonly baseUrl: URL;
  private readonly timeoutMs: number;
  private readonly maxResponseBytes: number;
  private readonly sharedAuthToken?: string;
  private readonly tlsOptions?: https.RequestOptions;

  constructor(options: HttpAuthServiceClientOptions) {
    // WCR-M02 & WCR-L01: Reject literal and percent-encoded traversal, backslashes, and CRLF before URL normalization
    if (
      options.baseUrl.includes("..") ||
      options.baseUrl.includes("\\") ||
      /[\r\n]/.test(options.baseUrl) ||
      /%(?:2e|5c|0d|0a)/i.test(options.baseUrl)
    ) {
      throw new Error(`SECURITY VIOLATION (C.6): Invalid AUTH_SERVICE_URL basePath in '${options.baseUrl}'`);
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(options.baseUrl);
    } catch {
      throw new Error("Invalid AUTH_SERVICE_URL: must be a valid http:// or https:// URL");
    }
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error(`Invalid AUTH_SERVICE_URL protocol: ${parsedUrl.protocol}`);
    }
    if (parsedUrl.username || parsedUrl.password) {
      throw new Error("SECURITY VIOLATION (C.6): AUTH_SERVICE_URL must not contain embedded credentials");
    }
    if (parsedUrl.search || parsedUrl.hash) {
      throw new Error("SECURITY VIOLATION (C.6): AUTH_SERVICE_URL must not contain query or hash fragments");
    }
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(parsedUrl.pathname);
    } catch {
      throw new Error(`SECURITY VIOLATION (C.6): Invalid percent-encoding in AUTH_SERVICE_URL basePath '${parsedUrl.pathname}'`);
    }
    if (
      parsedUrl.pathname.includes("..") ||
      parsedUrl.pathname.includes("\\") ||
      /[\r\n]/.test(parsedUrl.pathname) ||
      decodedPath.includes("..") ||
      decodedPath.includes("\\") ||
      /[\r\n]/.test(decodedPath)
    ) {
      throw new Error(`SECURITY VIOLATION (C.6): Invalid AUTH_SERVICE_URL basePath '${parsedUrl.pathname}'`);
    }
    if (options.requireHttps && parsedUrl.protocol !== "https:") {
      throw new Error("SECURITY VIOLATION (C.6): AUTH_SERVICE_URL must use https:// when requireHttps is enabled");
    }

    const hasMtls = Boolean(options.caCertPath && options.clientCertPath && options.clientKeyPath);
    const hasPartialTls =
      Boolean(options.caCertPath || options.clientCertPath || options.clientKeyPath) && !hasMtls;
    if (hasPartialTls) {
      throw new Error(
        "Invalid auth-service client mTLS config: caCertPath, clientCertPath, and clientKeyPath must all be set together"
      );
    }

    const hasSharedToken = Boolean(options.sharedAuthToken && options.sharedAuthToken.length >= 32);
    if (!hasMtls && !hasSharedToken) {
      throw new Error(
        "SECURITY VIOLATION: HttpAuthServiceClient requires mTLS or a sharedAuthToken (>= 32 chars)"
      );
    }
    if (hasMtls && parsedUrl.protocol !== "https:") {
      throw new Error("Invalid auth-service client config: mTLS requires https:// AUTH_SERVICE_URL");
    }

    const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeout) || timeout < 100 || timeout > 30_000) {
      throw new Error(`Invalid auth-service timeoutMs (C.6): expected 100..30000 (got ${timeout})`);
    }

    this.baseUrl = parsedUrl;
    this.timeoutMs = timeout;
    this.maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
    this.sharedAuthToken = options.sharedAuthToken;

    if (hasMtls) {
      this.tlsOptions = {
        ca: fs.readFileSync(options.caCertPath!),
        cert: fs.readFileSync(options.clientCertPath!),
        key: fs.readFileSync(options.clientKeyPath!),
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
      };
    } else if (this.baseUrl.protocol === "https:") {
      this.tlsOptions = {
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
      };
    }
  }

  async completeRegistration(input: InternalCompleteRegistrationInput): Promise<{
    user: PublicUserDto;
    studentProfileId: string | null;
    parentProfileId: string | null;
  }> {
    const data = await this.postInternal<{
      user?: PublicUserDto;
      studentProfileId?: string | null;
      parentProfileId?: string | null;
    }>("/internal/auth/register/complete", {
      challengeToken: input.challengeToken,
      password: input.password,
      firstName: input.firstName,
      lastName: input.lastName,
    });
    const user = data?.user;
    if (!user || typeof user.id !== "string" || typeof user.email !== "string" || typeof user.role !== "string") {
      throw AppError.serviceUnavailable("Invalid registration response from authentication service", "AUTH_SERVICE_INVALID_RESPONSE");
    }
    return {
      user,
      studentProfileId: data.studentProfileId ?? null,
      parentProfileId: data.parentProfileId ?? null,
    };
  }

  async completeSoloTutorOnboarding(input: InternalCompleteSoloTutorInput): Promise<{
    tenantId: string;
    tenantSlug: string;
    userId: string;
    teacherProfileId: string;
  }> {
    const data = await this.postInternal<{
      tenantId?: string;
      tenantSlug?: string;
      userId?: string;
      teacherProfileId?: string;
    }>("/internal/auth/teachers/onboard/complete", {
      challengeToken: input.challengeToken,
      password: input.password,
      firstName: input.firstName,
      lastName: input.lastName,
      studioName: input.studioName,
      slug: input.slug,
      specialization: input.specialization ?? null,
      district: input.district ?? null,
      bio: input.bio ?? null,
      mediums: input.mediums,
      contactPhone: input.contactPhone ?? null,
    });
    if (
      typeof data?.tenantId !== "string" ||
      typeof data?.tenantSlug !== "string" ||
      typeof data?.userId !== "string" ||
      typeof data?.teacherProfileId !== "string"
    ) {
      throw AppError.serviceUnavailable("Invalid onboarding response from authentication service", "AUTH_SERVICE_INVALID_RESPONSE");
    }
    return {
      tenantId: data.tenantId,
      tenantSlug: data.tenantSlug,
      userId: data.userId,
      teacherProfileId: data.teacherProfileId,
    };
  }

  async login(input: InternalLoginInput): Promise<{ user: PublicUserDto; tokens: AuthTokenPair }> {
    const data = await this.postInternal<{ user?: PublicUserDto; tokens?: Partial<AuthTokenPair> }>(
      "/internal/auth/login",
      {
        email: input.email,
        password: input.password,
        userAgent: input.userAgent ?? null,
        ipAddress: input.ipAddress ?? null,
      }
    );
    const tokens = validateTokenPair(data?.tokens);
    const user = data?.user;
    if (
      !user ||
      typeof user.id !== "string" ||
      typeof user.email !== "string" ||
      typeof user.role !== "string" ||
      user.emailVerified !== true
    ) {
      throw AppError.serviceUnavailable("Invalid user payload from authentication service", "AUTH_SERVICE_INVALID_RESPONSE");
    }
    return { user, tokens };
  }

  async googleLogin(input: InternalGoogleLoginInput): Promise<{ user: PublicUserDto; tokens: AuthTokenPair }> {
    const data = await this.postInternal<{ user?: PublicUserDto; tokens?: Partial<AuthTokenPair> }>(
      "/internal/auth/google",
      {
        credential: input.credential,
        userAgent: input.userAgent ?? null,
        ipAddress: input.ipAddress ?? null,
      }
    );
    const tokens = validateTokenPair(data?.tokens);
    const user = data?.user;
    if (
      !user ||
      typeof user.id !== "string" ||
      typeof user.email !== "string" ||
      typeof user.role !== "string"
    ) {
      throw AppError.serviceUnavailable("Invalid Google login response from authentication service", "AUTH_SERVICE_INVALID_RESPONSE");
    }
    return { user, tokens };
  }

  async refresh(input: InternalRefreshInput): Promise<{ tokens: AuthTokenPair }> {
    const data = await this.postInternal<{ tokens?: Partial<AuthTokenPair> }>("/internal/auth/refresh", {
      refreshToken: input.refreshToken,
      userAgent: input.userAgent ?? null,
      ipAddress: input.ipAddress ?? null,
    });
    return { tokens: validateTokenPair(data?.tokens) };
  }

  async logout(input: InternalLogoutInput): Promise<{ loggedOut: true }> {
    const data = await this.postInternal<{ loggedOut?: boolean }>("/internal/auth/logout", {
      accessToken: input.accessToken,
      refreshToken: input.refreshToken ?? null,
    });
    if (data?.loggedOut !== true) {
      throw AppError.serviceUnavailable("Invalid logout response from authentication service", "AUTH_SERVICE_INVALID_RESPONSE");
    }
    return { loggedOut: true };
  }

  async verifyEmail(input: InternalVerifyEmailInput): Promise<{ verified: true; userId: string; email: string }> {
    const data = await this.postInternal<{ verified?: boolean; userId?: string; email?: string }>(
      "/internal/auth/verify-email",
      { token: input.token }
    );
    if (data?.verified !== true || typeof data.userId !== "string" || typeof data.email !== "string") {
      throw AppError.serviceUnavailable("Invalid verify-email response from authentication service", "AUTH_SERVICE_INVALID_RESPONSE");
    }
    return { verified: true, userId: data.userId, email: data.email };
  }

  async resetPassword(input: InternalResetPasswordInput): Promise<{ passwordReset: true }> {
    const data = await this.postInternal<{ passwordReset?: boolean }>("/internal/auth/reset-password", {
      token: input.token,
      newPassword: input.newPassword,
    });
    if (data?.passwordReset !== true) {
      throw AppError.serviceUnavailable("Invalid reset-password response from authentication service", "AUTH_SERVICE_INVALID_RESPONSE");
    }
    return { passwordReset: true };
  }

  async changePassword(input: InternalChangePasswordInput): Promise<{ changed: true; tokenVersion: number }> {
    const data = await this.postInternal<{ changed?: boolean; tokenVersion?: number }>(
      "/internal/auth/change-password",
      {
        userId: input.userId,
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
      }
    );
    if (data?.changed !== true || typeof data.tokenVersion !== "number") {
      throw AppError.serviceUnavailable(
        "Invalid change-password response from authentication service",
        "AUTH_SERVICE_INVALID_RESPONSE"
      );
    }
    return { changed: true, tokenVersion: data.tokenVersion };
  }

  private postInternal<TData>(endpointPath: string, payload: Record<string, unknown>): Promise<TData> {
    const body = JSON.stringify(payload);
    const isHttps = this.baseUrl.protocol === "https:";
    const transport = isHttps ? https : http;
    const basePath = this.baseUrl.pathname.replace(/\/+$/, "");
    const fullPath = `${basePath}${endpointPath}`;

    return new Promise<TData>((resolve, reject) => {
      let settled = false;
      let deadlineTimer: NodeJS.Timeout | undefined;
      const clearDeadline = () => {
        if (deadlineTimer) {
          clearTimeout(deadlineTimer);
          deadlineTimer = undefined;
        }
      };
      const fail = (err: AppError) => {
        if (settled) return;
        settled = true;
        clearDeadline();
        reject(err);
      };
      const succeed = (data: TData) => {
        if (settled) return;
        settled = true;
        clearDeadline();
        resolve(data);
      };

      const req = transport.request(
        {
          protocol: this.baseUrl.protocol,
          hostname: this.baseUrl.hostname,
          port: this.baseUrl.port || (isHttps ? 443 : 80),
          path: fullPath,
          method: "POST",
          timeout: this.timeoutMs,
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(body),
            ...(this.sharedAuthToken ? { [AUTH_SERVICE_IPC_HEADER]: this.sharedAuthToken } : {}),
          },
          ...(isHttps && this.tlsOptions ? this.tlsOptions : {}),
        },
        (res) => {
          const chunks: Buffer[] = [];
          let totalBytes = 0;

          res.on("data", (chunk: Buffer | string) => {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "utf8");
            totalBytes += buf.length;
            if (totalBytes > this.maxResponseBytes) {
              req.destroy();
              res.destroy();
              fail(
                AppError.serviceUnavailable(
                  "Authentication service response exceeded size limit",
                  "AUTH_SERVICE_RESPONSE_TOO_LARGE"
                )
              );
              return;
            }
            chunks.push(buf);
          });

          res.on("end", () => {
            if (settled) return;
            const raw = Buffer.concat(chunks).toString("utf8");
            const status = res.statusCode ?? 503;

            let parsed: { success?: boolean; code?: string; message?: string; data?: TData };
            try {
              parsed = JSON.parse(raw) as { success?: boolean; code?: string; message?: string; data?: TData };
            } catch {
              fail(
                AppError.serviceUnavailable(
                  "Malformed response from authentication service",
                  "AUTH_SERVICE_MALFORMED_RESPONSE"
                )
              );
              return;
            }

            if (status >= 200 && status < 300) {
              if (parsed.success !== true || parsed.data === undefined) {
                fail(
                  AppError.serviceUnavailable(
                    "Invalid envelope from authentication service",
                    "AUTH_SERVICE_INVALID_RESPONSE"
                  )
                );
                return;
              }
              succeed(parsed.data);
              return;
            }

            if (status === 401 && typeof parsed.code === "string" && SAFE_PUBLIC_401_CODES.has(parsed.code)) {
              fail(AppError.unauthorized(parsed.message || "Authentication failed", parsed.code));
              return;
            }

            if (
              status === 401 &&
              (parsed.code === "AUTH_IPC_UNAUTHORIZED" || parsed.code === "AUTH_IPC_MTLS_REQUIRED")
            ) {
              fail(
                AppError.serviceUnavailable(
                  "Authentication service IPC rejected",
                  "AUTH_SERVICE_IPC_FAILED"
                )
              );
              return;
            }

            if (status === 400 && typeof parsed.code === "string" && SAFE_PUBLIC_400_CODES.has(parsed.code)) {
              fail(AppError.badRequest(parsed.message || "Invalid authentication request", parsed.code));
              return;
            }

            if (status === 409 && typeof parsed.code === "string" && SAFE_PUBLIC_409_CODES.has(parsed.code)) {
              fail(AppError.conflict(parsed.message || "Conflict", parsed.code));
              return;
            }

            if (status === 404 && typeof parsed.code === "string" && SAFE_PUBLIC_404_CODES.has(parsed.code)) {
              fail(AppError.notFound(parsed.message || "Account not found", parsed.code));
              return;
            }

            fail(AppError.serviceUnavailable("Authentication service unavailable", "AUTH_SERVICE_UNAVAILABLE"));
          });

          res.on("error", () => {
            fail(AppError.serviceUnavailable("Authentication service stream error", "AUTH_SERVICE_UNAVAILABLE"));
          });
        }
      );

      // WCR-L02: Enforce total wall-clock deadline (not just idle socket timeout)
      deadlineTimer = setTimeout(() => {
        req.destroy();
        fail(AppError.serviceUnavailable("Authentication service request timed out", "AUTH_SERVICE_TIMEOUT"));
      }, this.timeoutMs);
      deadlineTimer.unref();

      req.on("timeout", () => {
        req.destroy();
        fail(AppError.serviceUnavailable("Authentication service request timed out", "AUTH_SERVICE_TIMEOUT"));
      });

      req.on("error", () => {
        fail(AppError.serviceUnavailable("Authentication service unreachable", "AUTH_SERVICE_UNREACHABLE"));
      });

      req.write(body);
      req.end();
    });
  }

  async isHealthy(): Promise<boolean> {
    const isHttps = this.baseUrl.protocol === "https:";
    const transport = isHttps ? https : http;
    // WBR-L04: Respect baseUrl.pathname (basePath) and attach res.on("error")
    const basePath = this.baseUrl.pathname === "/" ? "" : this.baseUrl.pathname.replace(/\/+$/, "");
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      const req = transport.request(
        {
          protocol: this.baseUrl.protocol,
          hostname: this.baseUrl.hostname,
          port: this.baseUrl.port || (isHttps ? 443 : 80),
          path: `${basePath}/health/ready`,
          method: "GET",
          timeout: Math.min(this.timeoutMs, 1500),
          ...(isHttps && this.tlsOptions ? this.tlsOptions : {}),
        },
        (res) => {
          res.on("error", () => finish(false));
          res.resume();
          finish((res.statusCode ?? 503) >= 200 && (res.statusCode ?? 503) < 300);
        }
      );
      req.on("timeout", () => {
        req.destroy();
        finish(false);
      });
      req.on("error", () => finish(false));
      req.end();
    });
  }
}
