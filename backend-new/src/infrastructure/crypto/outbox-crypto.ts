import crypto from "node:crypto";

const AES_ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const HEX_KEY_REGEX = /^[0-9a-fA-F]{64}$/;

export interface OutboxEncryptionAad {
  deliveryJobId: string;
  emailLower: string;
  intent: "STUDENT" | "PARENT" | "SOLO_TUTOR";
  keyVersion: string;
}

function serializeAad(aad: OutboxEncryptionAad): Buffer {
  return Buffer.from(`${aad.deliveryJobId}|${aad.emailLower}|${aad.intent}|${aad.keyVersion}`, "utf8");
}

/**
 * Authenticated AES-256-GCM encryption for `auth_internal.challenge_delivery_outbox`.
 * Fails closed when the 256-bit key is missing or malformed — zero plaintext fallback.
 * Binary format: IV (12 bytes) || GCM AuthTag (16 bytes) || Ciphertext (N bytes).
 */
export class OutboxTokenCipher {
  private readonly key: Buffer;
  public readonly keyVersion: string;

  constructor(keyHex: string | undefined, keyVersion = "v1") {
    if (!keyHex || !HEX_KEY_REGEX.test(keyHex)) {
      throw new Error(
        "SECURITY VIOLATION: OUTBOX_ENCRYPTION_KEY_HEX must be a valid 64-character hex string (256-bit AES key)"
      );
    }
    if (!keyVersion || keyVersion.trim().length === 0 || keyVersion.length > 32) {
      throw new Error("Invalid OUTBOX_ENCRYPTION_KEY_VERSION");
    }
    this.key = Buffer.from(keyHex, "hex");
    this.keyVersion = keyVersion.trim();
  }

  encrypt(plaintextToken: string, aad: OutboxEncryptionAad): Buffer {
    const isNumericOtp = /^\d{6}$/.test(plaintextToken);
    if (!plaintextToken || (!isNumericOtp && plaintextToken.length < 16)) {
      throw new Error("Refusing to encrypt empty or weak challenge token");
    }
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv(AES_ALGORITHM, this.key, iv, {
      authTagLength: AUTH_TAG_BYTES,
    });
    cipher.setAAD(serializeAad(aad));
    const encrypted = Buffer.concat([cipher.update(plaintextToken, "utf8"), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([iv, authTag, encrypted]);
  }

  decrypt(ciphertextBundle: Buffer, aad: OutboxEncryptionAad): string {
    if (!Buffer.isBuffer(ciphertextBundle) || ciphertextBundle.length <= IV_BYTES + AUTH_TAG_BYTES) {
      throw new Error("OUTBOX_DECRYPT_INVALID_PAYLOAD");
    }
    const iv = ciphertextBundle.subarray(0, IV_BYTES);
    const authTag = ciphertextBundle.subarray(IV_BYTES, IV_BYTES + AUTH_TAG_BYTES);
    const ciphertext = ciphertextBundle.subarray(IV_BYTES + AUTH_TAG_BYTES);

    const decipher = crypto.createDecipheriv(AES_ALGORITHM, this.key, iv, {
      authTagLength: AUTH_TAG_BYTES,
    });
    decipher.setAAD(serializeAad(aad));
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("utf8");
  }
}
