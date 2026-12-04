export interface CursorPaginationMeta {
  limit: number;
  hasMore: boolean;
  nextCursor: string | null;
  total?: number;
  page?: number;
  totalPages?: number;
}

/**
 * Appends incoming records to an existing list while guaranteeing zero duplicates
 * by `id` (preserving existing order and updating any matching record in place).
 */
export function mergeUniqueById<T extends { id: string }>(
  existing: T[],
  incoming: T[]
): T[] {
  if (incoming.length === 0) return existing;
  const indexById = new Map<string, number>();
  const result = existing.map((item, idx) => {
    indexById.set(item.id, idx);
    return item;
  });

  for (const item of incoming) {
    const existingIndex = indexById.get(item.id);
    if (existingIndex !== undefined) {
      result[existingIndex] = item;
    } else {
      indexById.set(item.id, result.length);
      result.push(item);
    }
  }

  return result;
}
