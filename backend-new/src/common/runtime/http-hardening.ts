import http from "node:http";
import https from "node:https";

export interface HttpTimeoutOptions {
  keepAliveTimeoutMs?: number;
  headersTimeoutMs?: number;
  requestTimeoutMs?: number;
}

/**
 * Applies production-safe HTTP server timeouts (B1-M12):
 * - keepAliveTimeout = 65s (exceeds typical 60s ALB idle timeout to prevent intermittent 502s)
 * - headersTimeout = 66s (must exceed keepAliveTimeout)
 * - requestTimeout = 30s (bounds slowloris / hung requests)
 */
export function applyHttpServerTimeouts(
  server: http.Server | https.Server,
  opts: HttpTimeoutOptions = {}
): void {
  const keepAlive = opts.keepAliveTimeoutMs ?? 65_000;
  const headers = opts.headersTimeoutMs ?? keepAlive + 1_000;
  const request = opts.requestTimeoutMs ?? 30_000;

  server.keepAliveTimeout = keepAlive;
  server.headersTimeout = headers;
  server.requestTimeout = request;
}

/**
 * Closes an HTTP/HTTPS server with a hard deadline (B1-M12) so open keep-alive
 * sockets cannot hang rolling deployments indefinitely.
 */
export async function closeServerWithDeadline(
  server: http.Server | https.Server,
  deadlineMs = 10_000
): Promise<void> {
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      if (typeof server.closeAllConnections === "function") {
        server.closeAllConnections();
      }
      finish();
    }, deadlineMs);
    timer.unref();

    server.close(() => finish());
    if (typeof server.closeIdleConnections === "function") {
      server.closeIdleConnections();
    }
  });
}

/**
 * Installs sanitized `unhandledRejection` and `uncaughtException` handlers (B1-M12)
 * without leaking raw error stacks/request objects or secrets.
 */
export function installProcessFatalHandlers(
  log: { fatal: (obj: Record<string, unknown>, msg: string) => void },
  onFatal?: () => Promise<void> | void
): void {
  let handling = false;
  const handle = (event: string, err: unknown) => {
    const safeErr =
      err instanceof Error
        ? { name: err.name, message: err.message }
        : { message: typeof err === "string" ? err.slice(0, 300) : "Unknown fatal error" };
    log.fatal({ event, error: safeErr }, "Fatal unhandled process error");
    if (handling) return;
    handling = true;
    Promise.resolve(onFatal?.())
      .catch(() => {})
      .finally(() => {
        process.exit(1);
      });
  };

  process.on("unhandledRejection", (reason) => handle("unhandledRejection", reason));
  process.on("uncaughtException", (error) => handle("uncaughtException", error));
}
