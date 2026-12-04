import path from 'path';

const signatures = {
  pdf: (b: Buffer) => b.length >= 5 && b.subarray(0, 5).toString('ascii') === '%PDF-',
  doc: (b: Buffer) => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])),
  zip: (b: Buffer) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && [0x03, 0x05, 0x07].includes(b[2]) && [0x04, 0x06, 0x08].includes(b[3]),
  jpeg: (b: Buffer) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  png: (b: Buffer) => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  webp: (b: Buffer) => b.length >= 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
  mp4: (b: Buffer) => b.length >= 12 && b.subarray(4, 8).toString('ascii') === 'ftyp',
};

const extensionTypes: Record<string, { mime: string; signature: keyof typeof signatures }> = {
  '.pdf': { mime: 'application/pdf', signature: 'pdf' },
  '.doc': { mime: 'application/msword', signature: 'doc' },
  '.docx': { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', signature: 'zip' },
  '.ppt': { mime: 'application/vnd.ms-powerpoint', signature: 'doc' },
  '.pptx': { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', signature: 'zip' },
  '.xls': { mime: 'application/vnd.ms-excel', signature: 'doc' },
  '.xlsx': { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', signature: 'zip' },
  '.epub': { mime: 'application/epub+zip', signature: 'zip' },
  '.zip': { mime: 'application/zip', signature: 'zip' },
  '.txt': { mime: 'text/plain', signature: 'pdf' },
  '.jpg': { mime: 'image/jpeg', signature: 'jpeg' },
  '.jpeg': { mime: 'image/jpeg', signature: 'jpeg' },
  '.png': { mime: 'image/png', signature: 'png' },
  '.webp': { mime: 'image/webp', signature: 'webp' },
  '.mp4': { mime: 'video/mp4', signature: 'mp4' },
};

export interface VerifiedFile {
  displayName: string;
  extension: string;
  mimeType: string;
}

export const validateDisplayFilename = (name: unknown): VerifiedFile | null => {
  if (typeof name !== 'string' || name.length < 1 || name.length > 255 || /[\\/\u0000-\u001f\u007f]/.test(name)) return null;
  const displayName = path.posix.basename(name).trim();
  if (!displayName || displayName === '.' || displayName === '..' || displayName.length > 180) return null;
  const extension = path.posix.extname(displayName).toLowerCase();
  const definition = extensionTypes[extension];
  if (!definition) return null;
  return { displayName, extension, mimeType: definition.mime };
};

export const verifyFileBuffer = (buffer: Buffer, name: unknown, clientMime?: string): VerifiedFile | null => {
  const verified = validateDisplayFilename(name);
  if (!verified || !Buffer.isBuffer(buffer) || buffer.length === 0) return null;
  const definition = extensionTypes[verified.extension];
  const validSignature = definition.signature === 'pdf' && verified.extension === '.txt'
    ? !buffer.subarray(0, Math.min(buffer.length, 4096)).includes(0) && buffer.toString('utf8').includes('\uFFFD') === false
    : signatures[definition.signature](buffer);
  if (!validSignature) return null;

  const normalizedClientMime = (clientMime || '').split(';')[0].trim().toLowerCase();
  const genericMime = !normalizedClientMime || normalizedClientMime === 'application/octet-stream';
  if (!genericMime && normalizedClientMime !== verified.mimeType) return null;
  return verified;
};
