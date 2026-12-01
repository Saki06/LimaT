import { Router } from 'express';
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

// Upload raw resource file (PDF, Office, etc. up to 100MB)
router.post(
  '/upload-file',
  authenticateToken,
  requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'),
  uploadResourceFileMiddleware.single('file'),
  uploadResourceFileController
);

// Serve / download uploaded resource file
router.get('/files/:filename', downloadResourceFileController);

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
router.post('/:id/view', recordResourceView);

// 7. Record resource download
router.post('/:id/download', recordResourceDownload);

export default router;
