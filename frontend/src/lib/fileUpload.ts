/**
 * S3 Presigned Upload & Download Client for Newtoz LMS backend-new.
 *
 * Implements the exact 3-step lifecycle:
 * 1. POST /api/v1/files/presign-upload -> { fileAsset, uploadUrl, method, requiredHeaders }
 * 2. PUT <uploadUrl> (direct to storage; NEVER forwards LMS Bearer token)
 * 3. POST /api/v1/files/:fileId/confirm -> confirmed FileAsset (AVAILABLE)
 */

import { ApiError, apiRequest } from './httpClient';

export type FileAssetCategory =
  | 'PACKAGE_PAYMENT_EVIDENCE'
  | 'SAAS_PAYMENT_EVIDENCE'
  | 'SPORTS_PAYMENT_EVIDENCE'
  | 'ASSIGNMENT_ATTACHMENT'
  | 'ASSIGNMENT_SUBMISSION'
  | 'LIBRARY_RESOURCE'
  | 'LESSON_MATERIAL'
  | 'PROFILE_AVATAR';

export type FileAssetEntityType =
  | 'PACKAGE_SUBSCRIPTION'
  | 'TENANT_SUBSCRIPTION'
  | 'SPORTS_PAYMENT'
  | 'ASSIGNMENT'
  | 'ASSIGNMENT_SUBMISSION'
  | 'LIBRARY_RESOURCE'
  | 'LESSON'
  | 'USER';

export const ALLOWED_CATEGORY_ENTITY_PAIRS: Readonly<Record<FileAssetCategory, FileAssetEntityType>> =
  Object.freeze({
    PACKAGE_PAYMENT_EVIDENCE: 'PACKAGE_SUBSCRIPTION',
    SAAS_PAYMENT_EVIDENCE: 'TENANT_SUBSCRIPTION',
    SPORTS_PAYMENT_EVIDENCE: 'SPORTS_PAYMENT',
    ASSIGNMENT_ATTACHMENT: 'ASSIGNMENT',
    ASSIGNMENT_SUBMISSION: 'ASSIGNMENT_SUBMISSION',
    LIBRARY_RESOURCE: 'LIBRARY_RESOURCE',
    LESSON_MATERIAL: 'LESSON',
    PROFILE_AVATAR: 'USER',
  });

export const ALLOWED_UPLOAD_MIME_TYPES = new Set<string>([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
]);

export const MAX_UPLOAD_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB backend limit

export interface PresignUploadResponse {
  fileAsset: {
    id: string;
    tenantId: string;
    category: FileAssetCategory;
    entityType: FileAssetEntityType;
    entityId: string;
    originalFileName: string;
    mimeType: string;
    sizeBytes: string | number;
    status: string;
  };
  uploadUrl: string;
  method?: string;
  requiredHeaders?: Record<string, string>;
  expiresInSeconds?: number;
}

export interface ConfirmedFileAsset {
  id: string;
  tenantId: string;
  category: FileAssetCategory;
  entityType: FileAssetEntityType;
  entityId: string;
  originalFileName: string;
  mimeType: string;
  sizeBytes: string | number;
  status: 'AVAILABLE' | string;
}

export interface UploadFileAssetParams {
  file: File;
  category: FileAssetCategory;
  entityId: string;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

// Guards against duplicate confirm-upload calls for the same fileAssetId
const confirmingOrConfirmedFileIds = new Set<string>();

export function validateUploadFile(file: File, category: FileAssetCategory): void {
  if (!ALLOWED_CATEGORY_ENTITY_PAIRS[category]) {
    throw new ApiError({
      status: 400,
      code: 'INVALID_FILE_CATEGORY',
      message: `Unsupported file category: ${category}`,
    });
  }
  if (!file || file.size <= 0) {
    throw new ApiError({
      status: 400,
      code: 'EMPTY_FILE',
      message: 'Selected file is empty.',
    });
  }
  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    throw new ApiError({
      status: 400,
      code: 'FILE_TOO_LARGE',
      message: `File exceeds the maximum allowed size of ${Math.round(MAX_UPLOAD_SIZE_BYTES / (1024 * 1024))} MB.`,
    });
  }
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(file.type)) {
    throw new ApiError({
      status: 400,
      code: 'UNSUPPORTED_MIME_TYPE',
      message: `Unsupported file type "${file.type || 'unknown'}". Allowed types: PDF, MP4, JPEG, PNG, WEBP, DOCX, PPTX, XLSX, TXT.`,
    });
  }
}

async function uploadBytesToPresignedUrl(
  uploadUrl: string,
  file: File,
  method: string,
  requiredHeaders: Record<string, string>,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal
): Promise<void> {
  // Never forward Authorization headers to presigned S3 URLs
  const safeHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(requiredHeaders)) {
    if (k.toLowerCase() !== 'authorization') {
      safeHeaders[k] = v;
    }
  }
  if (!safeHeaders['Content-Type'] && !safeHeaders['content-type'] && file.type) {
    safeHeaders['Content-Type'] = file.type;
  }

  onProgress?.(5);
  const response = await fetch(uploadUrl, {
    method: method || 'PUT',
    headers: safeHeaders,
    body: file,
    signal,
  });

  if (!response.ok) {
    const isExpired = response.status === 403 || response.status === 400;
    throw new ApiError({
      status: response.status,
      code: isExpired ? 'PRESIGNED_URL_EXPIRED_OR_REJECTED' : 'STORAGE_UPLOAD_FAILED',
      message: isExpired
        ? 'Upload URL expired or was rejected by storage. Please retry the upload.'
        : `File upload failed with storage status ${response.status}.`,
    });
  }
  onProgress?.(85);
}

/**
 * Full 3-step presigned upload lifecycle. Returns ONLY a confirmed FileAsset.
 */
export async function uploadFileAsset(params: UploadFileAssetParams): Promise<ConfirmedFileAsset> {
  const { file, category, entityId, onProgress, signal } = params;
  validateUploadFile(file, category);
  const entityType = ALLOWED_CATEGORY_ENTITY_PAIRS[category];

  // Step 1: Request presigned upload URL
  const presignRes = await apiRequest<PresignUploadResponse>('/files/presign-upload', {
    method: 'POST',
    body: {
      category,
      entityType,
      entityId,
      originalFileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
    },
    signal,
  });

  const presign = presignRes.data;
  if (!presign?.fileAsset?.id || !presign.uploadUrl) {
    throw new ApiError({
      status: 502,
      code: 'INVALID_PRESIGN_RESPONSE',
      message: 'Backend did not return a valid presigned upload URL.',
    });
  }

  // Step 2: Upload bytes directly to presigned URL
  await uploadBytesToPresignedUrl(
    presign.uploadUrl,
    file,
    presign.method || 'PUT',
    presign.requiredHeaders || {},
    onProgress,
    signal
  );

  // Step 3: Confirm upload (with duplicate confirmation guard)
  const fileId = presign.fileAsset.id;
  if (confirmingOrConfirmedFileIds.has(fileId)) {
    throw new ApiError({
      status: 409,
      code: 'DUPLICATE_UPLOAD_CONFIRMATION',
      message: 'Upload confirmation is already in progress or completed for this file.',
    });
  }

  confirmingOrConfirmedFileIds.add(fileId);
  try {
    const confirmRes = await apiRequest<
      { fileAsset?: ConfirmedFileAsset; alreadyConfirmed?: boolean } & Partial<ConfirmedFileAsset>
    >(`/files/${encodeURIComponent(fileId)}/confirm`, {
      method: 'POST',
      signal,
    });
    const confirmedAsset: ConfirmedFileAsset | null = confirmRes.data?.fileAsset
      ? confirmRes.data.fileAsset
      : confirmRes.data?.id && confirmRes.data?.status
        ? (confirmRes.data as ConfirmedFileAsset)
        : null;

    if (!confirmedAsset || !confirmedAsset.id || confirmedAsset.status !== 'AVAILABLE') {
      throw new ApiError({
        status: 502,
        code: 'INVALID_UPLOAD_CONFIRM_RESPONSE',
        message: 'Backend returned an invalid file upload confirmation response.',
      });
    }

    onProgress?.(100);
    return confirmedAsset;
  } catch (err) {
    confirmingOrConfirmedFileIds.delete(fileId);
    throw err;
  }
}

export async function getPresignedDownloadUrl(
  fileId: string,
  signal?: AbortSignal
): Promise<{ downloadUrl: string; fileName?: string; mimeType?: string }> {
  const res = await apiRequest<{
    downloadUrl: string;
    originalFileName?: string;
    mimeType?: string;
  }>(`/files/${encodeURIComponent(fileId)}/presign-download`, {
    method: 'GET',
    signal,
  });
  if (!res.data?.downloadUrl) {
    throw new ApiError({
      status: 502,
      code: 'INVALID_DOWNLOAD_URL',
      message: 'Backend did not return a valid presigned download URL.',
    });
  }
  return {
    downloadUrl: res.data.downloadUrl,
    fileName: res.data.originalFileName,
    mimeType: res.data.mimeType,
  };
}
