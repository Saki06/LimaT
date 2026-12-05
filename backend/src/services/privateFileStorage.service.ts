import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Readable } from 'stream';

export interface PrivateObjectInput {
  key: string;
  body: Buffer;
  contentType: string;
}

let cachedClient: S3Client | null = null;
let cachedBucket: string | null = null;

const storageConfig = () => {
  const bucket = process.env.FILE_STORAGE_BUCKET?.trim();
  const region = process.env.FILE_STORAGE_REGION?.trim();
  const endpoint = process.env.FILE_STORAGE_ENDPOINT?.trim();
  const accessKeyId = process.env.FILE_STORAGE_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.FILE_STORAGE_SECRET_ACCESS_KEY;

  if (!bucket || !region) {
    throw new Error('Persistent private file storage is not configured.');
  }
  if (Boolean(accessKeyId) !== Boolean(secretAccessKey)) {
    throw new Error('Persistent private file storage credentials are incomplete.');
  }
  if (endpoint) {
    let parsedEndpoint: URL;
    try {
      parsedEndpoint = new URL(endpoint);
    } catch {
      throw new Error('Persistent private file storage endpoint is invalid.');
    }
    if (parsedEndpoint.protocol !== 'https:' && process.env.NODE_ENV === 'production') {
      throw new Error('Production file storage endpoints must use HTTPS.');
    }
    if (!['https:', 'http:'].includes(parsedEndpoint.protocol)) {
      throw new Error('Persistent private file storage endpoint is invalid.');
    }
  }

  return {
    bucket,
    region,
    endpoint,
    accessKeyId,
    secretAccessKey,
    forcePathStyle: process.env.FILE_STORAGE_FORCE_PATH_STYLE === 'true',
  };
};

const getStorage = () => {
  const config = storageConfig();
  if (!cachedClient || cachedBucket !== config.bucket) {
    cachedClient?.destroy();
    cachedClient = new S3Client({
      region: config.region,
      ...(config.endpoint ? { endpoint: config.endpoint } : {}),
      forcePathStyle: config.forcePathStyle,
      ...(config.accessKeyId && config.secretAccessKey
        ? { credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } }
        : {}),
    });
    cachedBucket = config.bucket;
  }
  return { client: cachedClient, bucket: config.bucket };
};

export const assertPrivateStorageConfigured = (): void => {
  storageConfig();
};

export const putPrivateObject = async ({ key, body, contentType }: PrivateObjectInput): Promise<void> => {
  const { client, bucket } = getStorage();
  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentLength: body.byteLength,
    ContentType: contentType,
  }));
};

export const getPrivateObject = async (key: string): Promise<Readable> => {
  const { client, bucket } = getStorage();
  const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!result.Body) throw new Error('Stored file is unavailable.');
  if (result.Body instanceof Readable) return result.Body;
  if ('transformToWebStream' in result.Body && typeof result.Body.transformToWebStream === 'function') {
    return Readable.fromWeb(result.Body.transformToWebStream() as any);
  }
  throw new Error('Stored file is unavailable.');
};

export const deletePrivateObject = async (key: string): Promise<void> => {
  const { client, bucket } = getStorage();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
};
