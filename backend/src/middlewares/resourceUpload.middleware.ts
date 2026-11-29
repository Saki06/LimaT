import multer from 'multer';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { randomUUID } from 'crypto';
import { Request } from 'express';

const MAX_RESOURCE_FILE_SIZE = 100 * 1024 * 1024; // 100 MB

export const resourceDirectory = process.env.VERCEL
  ? path.join(os.tmpdir(), 'uploads', 'resources')
  : path.resolve(process.cwd(), 'uploads', 'resources');

try {
  fs.mkdirSync(resourceDirectory, { recursive: true });
} catch {
  // Ignore directory creation errors in restricted environments
}

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => {
    callback(null, resourceDirectory);
  },
  filename: (_req, file, callback) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.pdf';
    callback(null, `${randomUUID()}${ext}`);
  },
});

const allowedMimeTypes = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/epub+zip',
  'application/zip',
  'text/plain',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/octet-stream'
]);

export const uploadResourceFileMiddleware = multer({
  storage,
  limits: {
    fileSize: MAX_RESOURCE_FILE_SIZE,
    files: 1,
  },
  fileFilter: (_req: Request, file: Express.Multer.File, callback: multer.FileFilterCallback) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedMimeTypes.has(file.mimetype) || ['.pdf', '.doc', '.docx', '.epub', '.txt'].includes(ext)) {
      callback(null, true);
    } else {
      callback(new Error('Unsupported file format. Please upload PDF, Word, EPUB, or document.'));
    }
  },
});
