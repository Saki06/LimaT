import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import { AppError } from "../../common/errors/app-error";
import { BindNonceInput, BindNonceOutput } from "./broker.service";

export interface NonceBrokerClient {
  bindNonce(input: BindNonceInput): Promise<BindNonceOutput>;
  isHealthy?(): Promise<boolean>;
}

const MAX_BROKER_RESPONSE_BYTES = 64 * 1024;

export interface HttpNonceBrokerClientOptions {
  baseUrl: string;
  timeoutMs?: number;
  sharedAuthToken?: string;
  caCertPath?: string;
  clientCertPath?: string;
  clientKeyPath?: string;
  requireHttps?: boolean;
}

/**
 * Private-VPC IPC client used by api-user to communicate with the dedicated Nonce Broker service.
 * Supports mutual TLS (mTLS) in production and authenticated local HTTP/HTTPS in development/test.
 * Always fails closed on network, timeout, or broker errors.
 */
export class HttpNonceBrokerClient implements NonceBrokerClient {
  private readonly baseUrl: URL;
  private readonly basePath: string;
  private readonly timeoutMs: number;
  private readonly sharedAuthToken?: string;
  private readonly tlsOptions?: https.RequestOptions;

  constructor(options: HttpNonceBrokerClientOptions) {
    // WCR-L01: Reject literal and percent-encoded path traversal, backslashes, and CRLF before URL normalization
    if (
      options.baseUrl.includes("..") ||
      options.baseUrl.includes("\\") ||
      /[\r\n]/.test(options.baseUrl) ||
      /%(?:2e|5c|0d|0a)/i.test(options.baseUrl)
    ) {
      throw new Error(`SECURITY VIOLATION (C.6): Invalid Nonce Broker basePath in '${options.baseUrl}'`);
    }
    let parsed: URL;
    try {
      parsed = new URL(options.baseUrl);
    } catch {
      throw new Error(`SECURITY VIOLATION (C.6): Invalid Nonce Broker baseUrl '${options.baseUrl}'`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(
        `SECURITY VIOLATION (C.6): Nonce Broker baseUrl must use http:// or https:// (got '${parsed.protocol}')`
      );
    }
    if (parsed.username || parsed.password) {
      throw new Error("SECURITY VIOLATION (C.6): Nonce Broker baseUrl must not contain embedded credentials");
    }
    if (parsed.search || parsed.hash) {
      throw new Error("SECURITY VIOLATION (C.6): Nonce Broker baseUrl must not contain query or hash fragments");
    }
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(parsed.pathname);
    } catch {
      throw new Error(`SECURITY VIOLATION (C.6): Invalid percent-encoding in Nonce Broker basePath '${parsed.pathname}'`);
    }
    if (
      parsed.pathname.includes("..") ||
      parsed.pathname.includes("\\") ||
      /[\r\n]/.test(parsed.pathname) ||
      decodedPath.includes("..") ||
      decodedPath.includes("\\") ||
      /[\r\n]/.test(decodedPath)
    ) {
      throw new Error(`SECURITY VIOLATION (C.6): Invalid Nonce Broker basePath '${parsed.pathname}'`);
    }
    if (options.requireHttps && parsed.protocol !== "https:") {
      throw new Error("SECURITY VIOLATION (C.6): Nonce Broker baseUrl must use https:// when requireHttps is enabled");
    }

    const tlsCount = [options.caCertPath, options.clientCertPath, options.clientKeyPath].filter(Boolean).length;
    if (tlsCount > 0 && tlsCount < 3) {
      throw new Error(
        "SECURITY VIOLATION (C.6): caCertPath, clientCertPath, and clientKeyPath must all be provided together for mTLS"
      );
    }
    if (tlsCount === 3 && parsed.protocol !== "https:") {
      throw new Error("SECURITY VIOLATION (C.6): Nonce Broker baseUrl must use https:// when mTLS certificates are configured");
    }

    const timeout = options.timeoutMs ?? 3000;
    if (!Number.isFinite(timeout) || timeout < 100 || timeout > 30_000) {
      throw new Error(`Invalid Nonce Broker timeoutMs (C.6): expected 100..30000 (got ${timeout})`);
    }

    this.baseUrl = parsed;
    this.basePath = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, "");
    this.timeoutMs = timeout;
    this.sharedAuthToken = options.sharedAuthToken;

    if (tlsCount === 3) {
      this.tlsOptions = {
        ca: fs.readFileSync(options.caCertPath!),
        cert: fs.readFileSync(options.clientCertPath!),
        key: fs.readFileSync(options.clientKeyPath!),
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
      };
    } else if (parsed.protocol === "https:") {
      this.tlsOptions = {
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
      };
    }
  }

  async bindNonce(input: BindNonceInput): Promise<BindNonceOutput> {
    const body = JSON.stringify({
      token: input.token,
      targetTxid: input.targetTxid,
    });

    const isHttps = this.baseUrl.protocol === "https:";
    const transport = isHttps ? https : http;

    return new Promise<BindNonceOutput>((resolve, reject) => {
      let settled = false;
      let deadlineTimer: NodeJS.Timeout | undefined;
      const clearDeadline = () => {
        if (deadlineTimer) {
          clearTimeout(deadlineTimer);
          deadlineTimer = undefined;
        }
      };
      const doneResolve = (val: BindNonceOutput) => {
        if (settled) return;
        settled = true;
        clearDeadline();
        resolve(val);
      };
      const doneReject = (err: Error) => {
        if (settled) return;
        settled = true;
        clearDeadline();
        reject(err);
      };

      const req = transport.request(
        {
          protocol: this.baseUrl.protocol,
          hostname: this.baseUrl.hostname,
          port: this.baseUrl.port || (isHttps ? 443 : 80),
          path: `${this.basePath}/internal/bind-nonce`,
          method: "POST",
          timeout: this.timeoutMs,
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(body),
            ...(this.sharedAuthToken ? { "x-broker-auth": this.sharedAuthToken } : {}),
          },
          ...(isHttps && this.tlsOptions ? this.tlsOptions : {}),
        },
        (res) => {
          const chunks: Buffer[] = [];
          let totalBytes = 0;

          res.on("data", (chunk: Buffer | string) => {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "utf8");
            totalBytes += buf.byteLength;
            if (totalBytes > MAX_BROKER_RESPONSE_BYTES) {
              res.destroy();
              req.destroy();
              doneReject(
                AppError.serviceUnavailable("Nonce broker response exceeded maximum size", "BROKER_RESPONSE_TOO_LARGE")
              );
              return;
            }
            chunks.push(buf);
          });

          res.on("error", () => {
            doneReject(AppError.serviceUnavailable("Nonce broker response stream error", "BROKER_UNREACHABLE"));
          });

          res.on("end", () => {
            if (settled) return;
            const raw = Buffer.concat(chunks).toString("utf8");
            const status = res.statusCode ?? 503;
            if (status === 401 || status === 403) {
              return doneReject(AppError.unauthorized("Authentication rejected by nonce broker", "BROKER_AUTH_REJECTED"));
            }
            if (status < 200 || status >= 300) {
              return doneReject(AppError.serviceUnavailable("Nonce broker unavailable", "BROKER_UNAVAILABLE"));
            }
            try {
              const parsed = JSON.parse(raw) as { data?: BindNonceOutput };
              if (!parsed.data?.nonce || !parsed.data?.hmac) {
                return doneReject(
                  AppError.serviceUnavailable("Invalid nonce broker response", "BROKER_INVALID_RESPONSE")
                );
              }
              return doneResolve(parsed.data);
            } catch {
              return doneReject(
                AppError.serviceUnavailable("Malformed nonce broker response", "BROKER_MALFORMED_RESPONSE")
              );
            }
          });
        }
      );

      // WCR-L02: Enforce total wall-clock deadline (not just idle socket timeout)
      deadlineTimer = setTimeout(() => {
        req.destroy();
        doneReject(AppError.serviceUnavailable("Nonce broker request timed out", "BROKER_TIMEOUT"));
      }, this.timeoutMs);
      deadlineTimer.unref();

      req.on("timeout", () => {
        req.destroy();
        doneReject(AppError.serviceUnavailable("Nonce broker request timed out", "BROKER_TIMEOUT"));
      });
      req.on("error", () => {
        doneReject(AppError.serviceUnavailable("Nonce broker unreachable", "BROKER_UNREACHABLE"));
      });

      req.write(body);
      req.end();
    });
  }

  async isHealthy(): Promise<boolean> {
    const isHttps = this.baseUrl.protocol === "https:";
    const transport = isHttps ? https : http;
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
          // WBR-L04: Attach res.on("error") to prevent unhandled socket-reset crashes while draining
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
