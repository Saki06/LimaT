/**
 * Temporary read compatibility for pre-FileAsset HTTPS and inline receipt references.
 * New writes must use multipart private storage and must not call this helper.
 */
export const safeLegacyFileReference = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length > 14_000_000) return null;
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
  const privateRoute = new RegExp(`^/api/(?:resources/files/${uuid}|assignments/files/${uuid}|assignments/submissions/${uuid}/file|sports/payments/${uuid}/slip|packages/subscriptions/${uuid}/slip|subscription/requests/${uuid}/slip|super-admin/avatars/${uuid})$`, 'i');
  if (privateRoute.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return value;
  } catch { /* not an absolute HTTPS URL */ }
  if (/^data:(application\/pdf|image\/(?:jpeg|png|webp));base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
  return null;
};
