import crypto from "node:crypto";
import { SECURITY_CONSTANTS } from "../../common/constants/security";

export interface PresignedUploadResult {
  uploadUrl: string;
  storageKey: string;
  expiresInSeconds: number;
  method: "PUT";
}

export interface PresignedDownloadResult {
  downloadUrl: string;
  expiresInSeconds: number;
}

export interface StorageObjectHeadResult {
  exists: boolean;
  sizeBytes?: number;
  mimeType?: string;
}

/**
 * Private S3-compatible storage abstraction.
 * AWS SDK v3 S3Client + getSignedUrl + HeadObjectCommand plugs directly into this interface.
 */
export interface PrivateStorageAdapter {
  createPresignedUploadUrl(params: {
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
    ttlSeconds?: number;
  }): Promise<PresignedUploadResult>;

  createPresignedDownloadUrl(params: {
    storageKey: string;
    ttlSeconds?: number;
    originalFileName?: string;
    mimeType?: string;
  }): Promise<PresignedDownloadResult>;

  headObject(params: { storageKey: string; signal?: AbortSignal }): Promise<StorageObjectHeadResult>;

  deleteObject(params: { storageKey: string; signal?: AbortSignal }): Promise<void>;
}

export class StubPrivateStorageAdapter implements PrivateStorageAdapter {
  private readonly objects = new Map<string, { sizeBytes: number; mimeType: string }>();

  constructor(
    private readonly bucket: string,
    private readonly region: string
  ) {}

  /** Test/dev helper to simulate a client completing a PUT to the presigned S3 URL. */
  putObjectForTest(storageKey: string, meta: { sizeBytes: number; mimeType: string }): void {
    this.objects.set(storageKey, { sizeBytes: meta.sizeBytes, mimeType: meta.mimeType });
  }

  /** Test/dev helper to remove a simulated object. */
  deleteObjectForTest(storageKey: string): void {
    this.objects.delete(storageKey);
  }

  async createPresignedUploadUrl(params: {
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
    ttlSeconds?: number;
  }): Promise<PresignedUploadResult> {
    const ttl = params.ttlSeconds ?? SECURITY_CONSTANTS.PRESIGNED_URL_TTL_SECONDS;
    const sig = crypto.randomBytes(16).toString("hex");
    return {
      uploadUrl: `https://${this.bucket}.s3.${this.region}.amazonaws.com/${encodeURI(params.storageKey)}?X-Amz-Expires=${ttl}&X-Amz-Signature=${sig}`,
      storageKey: params.storageKey,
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
    const ttl = params.ttlSeconds ?? SECURITY_CONSTANTS.PRESIGNED_URL_TTL_SECONDS;
    const sig = crypto.randomBytes(16).toString("hex");
    const safeName = (params.originalFileName ?? "download").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
    const disp = encodeURIComponent(`attachment; filename="${safeName}"`);
    return {
      downloadUrl: `https://${this.bucket}.s3.${this.region}.amazonaws.com/${encodeURI(params.storageKey)}?X-Amz-Expires=${ttl}&response-content-disposition=${disp}&X-Amz-Signature=${sig}`,
      expiresInSeconds: ttl,
    };
  }

  async headObject(params: { storageKey: string; signal?: AbortSignal }): Promise<StorageObjectHeadResult> {
    if (params.signal?.aborted) {
      const err = new Error("Storage headObject aborted");
      err.name = "TimeoutError";
      throw err;
    }
    const found = this.objects.get(params.storageKey);
    if (!found) {
      return { exists: false };
    }
    return {
      exists: true,
      sizeBytes: found.sizeBytes,
      mimeType: found.mimeType,
    };
  }

  async deleteObject(params: { storageKey: string; signal?: AbortSignal }): Promise<void> {
    if (params.signal?.aborted) {
      const err = new Error("Storage deleteObject aborted");
      err.name = "TimeoutError";
      throw err;
    }
    this.objects.delete(params.storageKey);
  }
}
