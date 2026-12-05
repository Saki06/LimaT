import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

export type ProviderChannel = 'EMAIL' | 'SMS';
export type JsonRecord = Record<string, unknown>;

export interface EncryptedProviderConfig {
  format: 'newtoz-sports-provider-config';
  version: 1;
  keyId: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

const FORMAT = 'newtoz-sports-provider-config';
const KEYRING_ENV = 'SPORTS_PROVIDER_ENCRYPTION_KEYRING';
const ACTIVE_KEY_ENV = 'SPORTS_PROVIDER_ENCRYPTION_ACTIVE_KEY_ID';
const SECRET_FIELD_PATTERN = /(secret|password|token|api.?key|access.?key|private.?key|credential|auth.?key)/i;
const SAFE_KEY_ID = /^[a-zA-Z0-9._-]{1,64}$/;
const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

interface Keyring {
  activeKeyId: string;
  keys: Map<string, Buffer>;
}

const loadKeyring = (): Keyring => {
  const rawKeyring = process.env[KEYRING_ENV];
  const activeKeyId = process.env[ACTIVE_KEY_ENV]?.trim();
  if (!rawKeyring || !activeKeyId || !SAFE_KEY_ID.test(activeKeyId)) {
    throw new Error('Sports provider encryption is not configured.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawKeyring);
  } catch {
    throw new Error('Sports provider encryption configuration is invalid.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Sports provider encryption configuration is invalid.');
  }

  const keys = new Map<string, Buffer>();
  for (const [keyId, encoded] of Object.entries(parsed as Record<string, unknown>)) {
    if (!SAFE_KEY_ID.test(keyId) || typeof encoded !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) {
      throw new Error('Sports provider encryption configuration is invalid.');
    }
    const key = Buffer.from(encoded, 'base64');
    if (key.length !== 32 || key.toString('base64') !== encoded) {
      throw new Error('Sports provider encryption configuration is invalid.');
    }
    keys.set(keyId, key);
  }
  if (!keys.has(activeKeyId)) {
    throw new Error('Active sports provider encryption key is unavailable.');
  }
  return { activeKeyId, keys };
};

const buildAad = (tenantId: string, channel: ProviderChannel, provider: string, field: string): Buffer => {
  if (!tenantId || !provider || !['EMAIL', 'SMS'].includes(channel) || field !== 'providerConfig') {
    throw new Error('Invalid sports provider encryption context.');
  }
  return Buffer.from(JSON.stringify({ app: 'newtoz-lms', tenantId, channel, provider, field }), 'utf8');
};

export const isEncryptedProviderConfig = (value: unknown): value is EncryptedProviderConfig => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const envelope = value as Record<string, unknown>;
  return envelope.format === FORMAT && typeof envelope.version === 'number';
};

export const encryptProviderConfig = (
  tenantId: string,
  channel: ProviderChannel,
  provider: string,
  config: JsonRecord,
): EncryptedProviderConfig => {
  if (!validateSafeObject(config)) throw new Error('Provider configuration must be a JSON object.');
  const { activeKeyId, keys } = loadKeyring();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keys.get(activeKeyId)!, iv);
  cipher.setAAD(buildAad(tenantId, channel, provider, 'providerConfig'));
  const ciphertext = Buffer.concat([
    cipher.update(Buffer.from(JSON.stringify(config), 'utf8')),
    cipher.final(),
  ]);
  return {
    format: FORMAT,
    version: 1,
    keyId: activeKeyId,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
};

export const decryptProviderConfig = (
  tenantId: string,
  channel: ProviderChannel,
  provider: string,
  value: unknown,
): JsonRecord => {
  try {
    if (!isEncryptedProviderConfig(value) || value.version !== 1) throw new Error('Invalid envelope.');
    const { keys } = loadKeyring();
    const envelope = value as EncryptedProviderConfig;
    const key = keys.get(envelope.keyId);
    if (!key || !/^[A-Za-z0-9._-]{1,64}$/.test(envelope.keyId)) throw new Error('Unknown key.');
    if (!/^[A-Za-z0-9+/]{16}$/.test(envelope.iv) || !/^[A-Za-z0-9+/]{22}==$/.test(envelope.tag) ||
        typeof envelope.ciphertext !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(envelope.ciphertext)) {
      throw new Error('Malformed envelope.');
    }
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0 ||
        iv.toString('base64') !== envelope.iv || tag.toString('base64') !== envelope.tag ||
        ciphertext.toString('base64') !== envelope.ciphertext) throw new Error('Malformed envelope.');

    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(buildAad(tenantId, channel, provider, 'providerConfig'));
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const config: unknown = JSON.parse(plaintext);
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Invalid config.');
    return config as JsonRecord;
  } catch {
    // Keep crypto/provider errors free of envelope values or secrets.
    throw new Error('Sports provider credentials could not be decrypted.');
  }
};

export const getActiveProviderKeyId = (): string => loadKeyring().activeKeyId;

const validateSafeObject = (value: unknown): value is JsonRecord => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const walk = (node: unknown): boolean => {
    if (Array.isArray(node)) return node.every(walk);
    if (!node || typeof node !== 'object') return true;
    return Object.entries(node as Record<string, unknown>).every(([key, child]) => !BLOCKED_KEYS.has(key) && walk(child));
  };
  return walk(value);
};

export const isProviderSecretField = (field: string): boolean => SECRET_FIELD_PATTERN.test(field);

export const mergeProviderConfig = (existing: JsonRecord, incoming: JsonRecord): JsonRecord => {
  if (!validateSafeObject(existing) || !validateSafeObject(incoming)) {
    throw new Error('Provider configuration must be a JSON object.');
  }
  const merge = (oldValue: unknown, newValue: unknown, fieldName: string): unknown => {
    if (isProviderSecretField(fieldName) &&
        (newValue === undefined || newValue === null || (typeof newValue === 'string' && newValue.trim() === ''))) {
      return oldValue;
    }
    if (newValue && typeof newValue === 'object' && !Array.isArray(newValue)) {
      const oldObject = oldValue && typeof oldValue === 'object' && !Array.isArray(oldValue)
        ? oldValue as JsonRecord
        : {};
      const merged: JsonRecord = { ...oldObject };
      for (const [key, value] of Object.entries(newValue as JsonRecord)) {
        const mergedValue = merge(oldObject[key], value, key);
        if (mergedValue === undefined) delete merged[key];
        else merged[key] = mergedValue;
      }
      return merged;
    }
    return newValue;
  };
  const result: JsonRecord = { ...existing };
  for (const [key, value] of Object.entries(incoming)) result[key] = merge(existing[key], value, key);
  return result;
};

export const removeProviderSecretField = (config: JsonRecord, field: string): JsonRecord => {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(field) || !isProviderSecretField(field)) {
    throw new Error('Invalid provider secret field.');
  }
  const result = { ...config };
  delete result[field];
  return result;
};

export const equalJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
