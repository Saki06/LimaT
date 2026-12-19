import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Validates that a password is 8–128 non-blank characters and includes
 * at least one uppercase letter, one lowercase letter, and one digit.
 */
export function isValidPasswordPolicy(password: string): boolean {
  return (
    password.length >= 8 &&
    password.length <= 128 &&
    Boolean(password.trim()) &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password)
  );
}

/**
 * Parses an external URL and returns a normalized string ONLY if its scheme is http: or https:.
 * Blocks javascript:, data:, vbscript:, and malformed URLs to prevent Stored XSS.
 */
export function getSafeHttpUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

const YOUTUBE_HOSTNAMES = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

const TELEGRAM_HOSTNAMES = new Set([
  "t.me",
  "telegram.me",
  "telegram.org",
  "web.telegram.org",
]);

const GOOGLE_MEET_HOSTNAMES = new Set([
  "meet.google.com",
]);

const WHATSAPP_HOSTNAMES = new Set([
  "wa.me",
  "api.whatsapp.com",
  "web.whatsapp.com",
]);

/**
 * Validates that a URL is a safe HTTPS (or optionally HTTP) URL whose exact hostname
 * matches one of the allowed provider hostnames. Rejects deceptive subdomains/lookalikes
 * and embedded credentials.
 */
export function getSafeProviderUrl(
  raw: string | null | undefined,
  allowedHostnames: ReadonlySet<string> | readonly string[],
  options?: { allowHttp?: boolean }
): string | null {
  const safe = getSafeHttpUrl(raw);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    if (!options?.allowHttp && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    const allowed = Array.isArray(allowedHostnames)
      ? allowedHostnames.some((h) => h.toLowerCase() === host)
      : (allowedHostnames as ReadonlySet<string>).has(host);
    return allowed ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function getSafeYouTubeUrl(raw?: string | null): string | null {
  return getSafeProviderUrl(raw, YOUTUBE_HOSTNAMES);
}

export function getSafeTelegramUrl(raw?: string | null): string | null {
  return getSafeProviderUrl(raw, TELEGRAM_HOSTNAMES);
}

export function getSafeGoogleMeetUrl(raw?: string | null): string | null {
  return getSafeProviderUrl(raw, GOOGLE_MEET_HOSTNAMES);
}

export function getSafeWhatsAppUrl(raw?: string | null): string | null {
  return getSafeProviderUrl(raw, WHATSAPP_HOSTNAMES);
}

/**
 * Extracts a validated YouTube video ID using strict URL parsing and exact hostname
 * allowlisting, returning a fixed youtube-nocookie.com embed URL.
 */
export function getSafeYouTubeEmbedUrl(raw?: string | null): string | null {
  const safe = getSafeYouTubeUrl(raw);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    let videoId: string | null = null;

    if (host === "youtu.be") {
      videoId = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
    } else if (parsed.pathname.startsWith("/watch")) {
      videoId = parsed.searchParams.get("v");
    } else {
      const segments = parsed.pathname.split("/").filter(Boolean);
      if (
        segments.length >= 2 &&
        (segments[0] === "embed" || segments[0] === "shorts" || segments[0] === "live")
      ) {
        videoId = segments[1];
      }
    }

    if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return `https://www.youtube-nocookie.com/embed/${videoId}`;
    }
    return null;
  } catch {
    return null;
  }
}

const VIMEO_HOSTNAMES = new Set([
  "vimeo.com",
  "www.vimeo.com",
  "player.vimeo.com",
]);

/**
 * Extracts a validated YouTube or Vimeo embed URL using strict URL parsing,
 * exact hostname allowlisting, and strict video ID validation.
 */
export function getSafeVideoEmbedUrl(raw?: string | null): string | null {
  const yt = getSafeYouTubeEmbedUrl(raw);
  if (yt) return yt;

  const safeVimeo = getSafeProviderUrl(raw, VIMEO_HOSTNAMES);
  if (!safeVimeo) return null;
  try {
    const parsed = new URL(safeVimeo);
    const segments = parsed.pathname.split("/").filter(Boolean);
    const candidate =
      parsed.hostname.toLowerCase() === "player.vimeo.com" && segments[0] === "video"
        ? segments[1]
        : segments[0];
    if (candidate && /^\d{4,15}$/.test(candidate)) {
      return `https://player.vimeo.com/video/${candidate}`;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Validates that a document URL is a public HTTPS URL before embedding or opening it in
 * Microsoft Office Online Viewer. Rejects http:, javascript:, data:, blob:, loopback hosts,
 * embedded credentials, and malformed URLs.
 */
export function getSafeOfficeViewerUrl(
  raw?: string | null,
  mode: "embed" | "view" = "embed"
): string | null {
  const safe = getSafeHttpUrl(raw);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") {
      return null;
    }
    const endpoint = mode === "view" ? "view.aspx" : "embed.aspx";
    return `https://view.officeapps.live.com/op/${endpoint}?src=${encodeURIComponent(parsed.toString())}`;
  } catch {
    return null;
  }
}

/**
 * Allows safe http:, https:, or blob: URLs for resource previews/downloads while blocking javascript:/data:.
 */
export function getSafeResourceUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "blob:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Escapes HTML special characters for safe interpolation inside HTML templates.
 */
export function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
