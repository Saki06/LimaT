import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { appCache } from '../utils/memoryCache';

function getUserScope(req: Request): string {
  const auth = req.headers.authorization;
  if (!auth) return 'anon';
  return crypto.createHash('sha256').update(auth).digest('hex').slice(0, 16);
}

/**
 * Short-TTL response cache middleware for read-heavy API route groups.
 * - Caches 2xx GET JSON responses scoped by auth token hash + full URL.
 * - Automatically invalidates the namespace (and optional linked namespaces)
 *   whenever any POST / PUT / PATCH / DELETE succeeds.
 */
export function responseCache(
  namespace: string,
  ttlMs = 30_000,
  alsoInvalidatePrefixes: string[] = []
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (process.env.NODE_ENV === 'test') {
      next();
      return;
    }

    const method = req.method.toUpperCase();

    // Mutating requests invalidate cached GET responses for this namespace
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 400) {
          appCache.deleteByPrefix(`http:${namespace}:`);
          for (const prefix of alsoInvalidatePrefixes) {
            appCache.deleteByPrefix(prefix);
          }
        }
      });
      next();
      return;
    }

    if (method !== 'GET') {
      next();
      return;
    }

    // Allow callers to explicitly bypass cache if needed
    if (req.headers['cache-control']?.includes('no-cache') || req.query._fresh === '1') {
      next();
      return;
    }

    const scope = getUserScope(req);
    const cacheKey = `http:${namespace}:${scope}:${req.originalUrl}`;

    const cached = appCache.get<{ statusCode: number; body: unknown }>(cacheKey);
    if (cached !== undefined) {
      res.setHeader('X-Cache', 'HIT');
      res.status(cached.statusCode).json(cached.body);
      return;
    }

    res.setHeader('X-Cache', 'MISS');

    const originalJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        appCache.set(cacheKey, { statusCode: res.statusCode, body }, ttlMs);
      }
      return originalJson(body);
    }) as Response['json'];

    next();
  };
}
