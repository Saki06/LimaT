const trustedPublicImageHosts = new Set(['images.unsplash.com', 'lh3.googleusercontent.com', 'googleusercontent.com']);

/** Public profile artwork is deliberately limited to curated HTTPS providers. */
export const isSafePublicImageReference = (value: unknown): boolean => {
  if (value === null || value === undefined || value === '') return true;
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && [...trustedPublicImageHosts].some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
};
