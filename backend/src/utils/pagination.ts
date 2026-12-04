/**
 * Shared cursor & offset pagination helpers for list endpoints.
 * Enforces safe default/maximum page sizes and stable cursor slicing.
 */

export interface PaginationOptions {
  defaultLimit: number;
  maxLimit: number;
}

export interface ParsedPagination {
  limit: number;
  cursor: string | null;
  page: number;
  skip: number;
}

export function parsePaginationParams(
  query: Record<string, any>,
  options: PaginationOptions
): ParsedPagination {
  const rawLimit = typeof query.limit === 'string' ? parseInt(query.limit, 10) : NaN;
  const limit = Number.isFinite(rawLimit)
    ? Math.min(options.maxLimit, Math.max(1, rawLimit))
    : options.defaultLimit;

  const rawCursor = typeof query.cursor === 'string' ? query.cursor.trim() : '';
  const cursor = rawCursor.length > 0 && rawCursor.length <= 128 ? rawCursor : null;

  const rawPage = typeof query.page === 'string' ? parseInt(query.page, 10) : NaN;
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const skip = cursor ? 0 : (page - 1) * limit;

  return { limit, cursor, page, skip };
}

export interface CursorPageResult<T> {
  items: T[];
  hasMore: boolean;
  nextCursor: string | null;
}

/**
 * Slices a `take: limit + 1` result set into the requested page size,
 * computing `hasMore` and `nextCursor` without an extra COUNT(*) query.
 */
export function buildCursorPage<T extends { id: string }>(
  rows: T[],
  limit: number
): CursorPageResult<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].id : null;
  return { items, hasMore, nextCursor };
}
