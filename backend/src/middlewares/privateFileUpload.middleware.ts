import multer from 'multer';
import path from 'path';
import { Request } from 'express';

const assignmentExtensions = new Set(['.pdf', '.docx', '.png', '.jpg', '.jpeg', '.webp']);
const paymentExtensions = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp']);
const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp']);

const buildUpload = (maxBytes: number, extensions: Set<string>) => multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxBytes, files: 1 },
  fileFilter: (_req: Request, file: Express.Multer.File, callback: multer.FileFilterCallback) => {
    const extension = path.extname(file.originalname.replace(/\\/g, '/')).toLowerCase();
    if (!extensions.has(extension)) return callback(new Error('Unsupported file format.'));
    callback(null, true);
  },
});

export const MAX_ASSIGNMENT_FILE_SIZE = 25 * 1024 * 1024;
export const MAX_PAYMENT_EVIDENCE_SIZE = 10 * 1024 * 1024;
export const MAX_PROFILE_IMAGE_SIZE = 5 * 1024 * 1024;

export const uploadAssignmentFile = buildUpload(MAX_ASSIGNMENT_FILE_SIZE, assignmentExtensions).single('file');
export const uploadPaymentEvidence = buildUpload(MAX_PAYMENT_EVIDENCE_SIZE, paymentExtensions).single('file');
export const uploadProfileImage = buildUpload(MAX_PROFILE_IMAGE_SIZE, imageExtensions).single('file');

export const handlePrivateUploadError = (error: unknown, res: import('express').Response): boolean => {
  if (!error) return false;
  if (error instanceof multer.MulterError) {
    res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
      success: false,
      message: error.code === 'LIMIT_FILE_SIZE' ? 'The file exceeds the upload limit.' : 'Invalid file upload.',
    });
    return true;
  }
  res.status(400).json({ success: false, message: 'Unsupported file format.' });
  return true;
};
