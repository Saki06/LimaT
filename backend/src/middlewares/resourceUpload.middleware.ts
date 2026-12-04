import multer from 'multer';
import path from 'path';
import { Request } from 'express';

export const MAX_RESOURCE_FILE_SIZE = 100 * 1024 * 1024;
const allowedExtensions = new Set([
  '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.epub', '.zip',
  '.txt', '.jpg', '.jpeg', '.png', '.webp', '.mp4',
]);

export const uploadResourceFileMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_RESOURCE_FILE_SIZE,
    files: 1,
  },
  fileFilter: (_req: Request, file: Express.Multer.File, callback: multer.FileFilterCallback) => {
    const extension = path.extname(file.originalname.replace(/\\/g, '/')).toLowerCase();
    if (!allowedExtensions.has(extension)) return callback(new Error('Unsupported file format.'));
    callback(null, true);
  },
});
