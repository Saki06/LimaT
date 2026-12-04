
import multer from 'multer';
import { Request } from 'express';

const MAX_AVATAR_SIZE = 2 * 1024 * 1024;

const allowedMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const fileFilter = (
  _req: Request,
  file: Express.Multer.File,
  callback: multer.FileFilterCallback
) => {
  if (!allowedMimeTypes.has(file.mimetype)) {
    callback(
      new Error('Only JPG, PNG and WebP images are allowed')
    );
    return;
  }

  callback(null, true);
};

export const uploadSuperAdminAvatar = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_AVATAR_SIZE,
    files: 1,
  },
  fileFilter,
}).single('avatar');

export { MAX_AVATAR_SIZE };
