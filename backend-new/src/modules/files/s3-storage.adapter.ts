import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { SECURITY_CONSTANTS } from "../../common/constants/security";
import { AppError } from "../../common/errors/app-error";
import {
  PresignedDownloadResult,
  PresignedUploadResult,
  PrivateStorageAdapter,
  StorageObjectHeadResult,
} from "./storage.adapter";

export interface S3StorageConfig {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle?: boolean;
}

export interface StoragePutObjectParams {
  storageKey: string;
  body: Buffer | Uint8Array | string;
  mimeType: string;
  metadata?: Record<string, string>;
}

export interface StorageGetObjectResult {
  body: Buffer;
  mimeType?: string;
  sizeBytes?: number;
  metadata?: Record<string, string>;
}

const VALID_MIME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]{0,126}\/[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]{0,126}$/;

/**
 * Validates S3 object keys to prevent path traversal, leading slashes, null bytes, or control characters.
 */
export function validateStorageKey(storageKey: string): string {
  const key = storageKey.trim();
  if (!key || key.length > 1024) {
    throw AppError.badRequest("Invalid storage key length", "INVALID_STORAGE_KEY");
  }
  if (key.startsWith("/") || key.includes("..") || key.includes("\\") || /[\x00-\x1f\x7f]/.test(key)) {
    throw AppError.badRequest("Storage key contains disallowed path characters", "INVALID_STORAGE_KEY");
  }
  return key;
}

export function validateStorageMetadata(metadata?: Record<string, string>): Record<string, string> | undefined {
  if (!metadata) {
    return undefined;
  }
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(metadata)) {
    if (!/^[a-z0-9_-]{1,64}$/i.test(k)) {
      throw AppError.badRequest("Invalid storage metadata key", "INVALID_STORAGE_METADATA");
    }
    if (typeof v !== "string" || v.length > 512 || /[\r\n\x00]/.test(v)) {
      throw AppError.badRequest("Invalid storage metadata value", "INVALID_STORAGE_METADATA");
    }
    clean[k.toLowerCase()] = v;
  }
  return clean;
}

function validateMimeType(mimeType: string): string {
  const normalized = mimeType.trim();
  if (!VALID_MIME_REGEX.test(normalized)) {
    throw AppError.badRequest("Invalid MIME type", "INVALID_MIME_TYPE");
  }
  return normalized;
}

function validateTtlSeconds(ttlSeconds?: number): number {
  const ttl = ttlSeconds ?? SECURITY_CONSTANTS.PRESIGNED_URL_TTL_SECONDS;
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > 3600) {
    throw AppError.badRequest("Presigned URL TTL must be between 1 and 3600 seconds", "INVALID_PRESIGN_TTL");
  }
  return ttl;
}

/**
 * AWS SDK v3 S3-compatible private storage adapter (supports MinIO locally and AWS S3 in production).
 * Enforces private bucket access (never sets public ACLs) and validates keys & metadata.
 */
export class S3PrivateStorageAdapter implements PrivateStorageAdapter {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: S3StorageConfig) {
    if (!config.bucket || !config.region || !config.accessKeyId || !config.secretAccessKey) {
      throw new Error("S3PrivateStorageAdapter requires bucket, region, accessKeyId, and secretAccessKey");
    }
    this.bucket = config.bucket;
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint || undefined,
      forcePathStyle: config.forcePathStyle ?? Boolean(config.endpoint),
      maxAttempts: 3,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  async putObject(params: StoragePutObjectParams): Promise<{ storageKey: string; sizeBytes: number; etag?: string }> {
    const key = validateStorageKey(params.storageKey);
    const contentType = validateMimeType(params.mimeType);
    const metadata = validateStorageMetadata(params.metadata);
    const bodyBuffer = Buffer.isBuffer(params.body) ? params.body : Buffer.from(params.body);

    if (bodyBuffer.byteLength === 0 || bodyBuffer.byteLength > SECURITY_CONSTANTS.MAX_UPLOAD_SIZE_BYTES) {
      throw AppError.badRequest("File size exceeds allowed bounds", "INVALID_FILE_SIZE");
    }

    const result = await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: bodyBuffer,
        ContentType: contentType,
        ContentLength: bodyBuffer.byteLength,
        Metadata: metadata,
        // Never set ACL: "public-read" — all objects remain strictly private
      })
    );

    return {
      storageKey: key,
      sizeBytes: bodyBuffer.byteLength,
      etag: result.ETag,
    };
  }

  async getObject(params: { storageKey: string }): Promise<StorageGetObjectResult> {
    const key = validateStorageKey(params.storageKey);
    const result = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      })
    );

    if (result.ContentLength !== undefined && Number(result.ContentLength) > SECURITY_CONSTANTS.MAX_UPLOAD_SIZE_BYTES) {
      throw AppError.badRequest("Storage object exceeds maximum allowed size", "FILE_TOO_LARGE");
    }

    const bytes = result.Body ? await result.Body.transformToByteArray() : new Uint8Array();
    if (bytes.byteLength > SECURITY_CONSTANTS.MAX_UPLOAD_SIZE_BYTES) {
      throw AppError.badRequest("Storage object exceeds maximum allowed size", "FILE_TOO_LARGE");
    }
    return {
      body: Buffer.from(bytes),
      mimeType: result.ContentType,
      sizeBytes: result.ContentLength !== undefined ? Number(result.ContentLength) : bytes.byteLength,
      metadata: result.Metadata,
    };
  }

  async headObject(params: { storageKey: string; signal?: AbortSignal }): Promise<StorageObjectHeadResult> {
    const key = validateStorageKey(params.storageKey);
    try {
      // C.1: Enforce explicit 5s AbortSignal timeout so S3 stalls cannot hang callers
      const result = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
        { abortSignal: params.signal ?? AbortSignal.timeout(5_000) }
      );
      return {
        exists: true,
        sizeBytes: result.ContentLength !== undefined ? Number(result.ContentLength) : undefined,
        mimeType: result.ContentType,
      };
    } catch (err) {
      const s3Err = err as S3ServiceException & { $metadata?: { httpStatusCode?: number } };
      if (
        s3Err?.name === "NotFound" ||
        s3Err?.name === "NoSuchKey" ||
        s3Err?.$metadata?.httpStatusCode === 404
      ) {
        return { exists: false };
      }
      if (s3Err?.name === "AbortError" || s3Err?.name === "TimeoutError") {
        throw AppError.serviceUnavailable("Storage object verification timed out", "STORAGE_TIMEOUT");
      }
      if (s3Err?.name === "AccessDenied" || s3Err?.$metadata?.httpStatusCode === 403) {
        throw AppError.serviceUnavailable("Storage object verification access denied", "STORAGE_ACCESS_ERROR");
      }
      throw AppError.serviceUnavailable("Storage service unavailable during verification", "STORAGE_UNAVAILABLE");
    }
  }

  async deleteObject(params: { storageKey: string; signal?: AbortSignal }): Promise<void> {
    const key = validateStorageKey(params.storageKey);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
      { abortSignal: params.signal ?? AbortSignal.timeout(5_000) }
    );
  }

  async createPresignedUploadUrl(params: {
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
    ttlSeconds?: number;
  }): Promise<PresignedUploadResult> {
    const key = validateStorageKey(params.storageKey);
    const contentType = validateMimeType(params.mimeType);
    const ttl = validateTtlSeconds(params.ttlSeconds);

    if (!Number.isInteger(params.sizeBytes) || params.sizeBytes <= 0 || params.sizeBytes > SECURITY_CONSTANTS.MAX_UPLOAD_SIZE_BYTES) {
      throw AppError.badRequest("Invalid upload sizeBytes", "INVALID_FILE_SIZE");
    }

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: contentType,
      ContentLength: params.sizeBytes,
    });

    const uploadUrl = await getSignedUrl(this.client, command, { expiresIn: ttl });
    return {
      uploadUrl,
      storageKey: key,
      expiresInSeconds: ttl,
      method: "PUT",
    };
  }

  async createPresignedDownloadUrl(params: {
    storageKey: string;
    ttlSeconds?: number;
    originalFileName?: string;
    mimeType?: string;
  }): Promise<PresignedDownloadResult> {
    const key = validateStorageKey(params.storageKey);
    const ttl = validateTtlSeconds(params.ttlSeconds);
    const safeName = (params.originalFileName ?? "download").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);

    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentDisposition: `attachment; filename="${safeName}"`,
      ...(params.mimeType ? { ResponseContentType: params.mimeType } : {}),
    });

    const downloadUrl = await getSignedUrl(this.client, command, { expiresIn: ttl });
    return {
      downloadUrl,
      expiresInSeconds: ttl,
    };
  }

  destroy(): void {
    this.client.destroy();
  }
}
