export const SECURITY_CONSTANTS = {
  ACCESS_TOKEN_TTL_SECONDS: 15 * 60, // 15 minutes
  REFRESH_TOKEN_TTL_DAYS: 14,
  EMAIL_TOKEN_TTL_MINUTES: 60,
  NONCE_SKEW_MAX_SECONDS: 30,
  MAX_UPLOAD_SIZE_BYTES: 25 * 1024 * 1024, // 25 MB
  PRESIGNED_URL_TTL_SECONDS: 300, // 5 minutes
  ALLOWED_MIME_TYPES: [
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
    "video/mp4",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ] as const,
} as const;
