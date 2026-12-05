import { Router } from 'express';
import multer from 'multer';
import {
  createResource,
  getResources,
  getResourceById,
  updateResource,
  deleteResource,
  recordResourceView,
  recordResourceDownload,
  uploadResourceFileController,
  downloadResourceFileController,
  getSavedResourceIds,
  toggleSavedResource,
} from '../controllers/resource.controller';
import { uploadResourceFileMiddleware } from '../middlewares/resourceUpload.middleware';
import {
  authenticateToken,
  optionalAuthenticateToken,
  requireRoles,
} from '../middlewares/auth.middleware';

const router = Router();
const uploadSingleResourceFile = uploadResourceFileMiddleware.single('file');

// Upload to private object storage. The returned reference is staged and can
// only be attached to a resource by its uploader in the same tenant.
router.post(
  '/upload-file',
  authenticateToken,
  requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'),
  (req, res, next) => uploadSingleResourceFile(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
        success: false,
        message: error.code === 'LIMIT_FILE_SIZE'
          ? 'The file exceeds the 100 MB upload limit.'
          : 'Invalid file upload.',
      });
      return;
    }
    if (error) {
      res.status(400).json({ success: false, message: 'Unsupported file name or format.' });
      return;
    }
    next();
  }),
  uploadResourceFileController
);

// Private by default; only explicitly public published resources allow guests.
router.get('/files/:filename', optionalAuthenticateToken, downloadResourceFileController);

// 1. List educational resources (Public + Subscribers-Only access control)
router.get('/', optionalAuthenticateToken, getResources);

// 1b. Saved / bookmarked resources for authenticated user (must come before /:id)
router.get('/saved', authenticateToken, getSavedResourceIds);
router.post('/:id/save', authenticateToken, toggleSavedResource);

// 2. Get specific resource details
router.get('/:id', optionalAuthenticateToken, getResourceById);

// 3. Create a new resource (Teacher / Admin)
router.post(
  '/',
  authenticateToken,
  requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'),
  createResource
);

// 4. Update resource (Teacher / Admin)
router.put(
  '/:id',
  authenticateToken,
  requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'),
  updateResource
);

// 5. Delete resource (Teacher / Admin)
router.delete(
  '/:id',
  authenticateToken,
  requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'),
  deleteResource
);

// 6. Record resource view
router.post('/:id/view', optionalAuthenticateToken, recordResourceView);

// 7. Record resource download
router.post('/:id/download', optionalAuthenticateToken, recordResourceDownload);

export default router;
