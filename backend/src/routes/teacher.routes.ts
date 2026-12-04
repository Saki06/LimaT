import { Router } from 'express';
import {
  getMyTeacherProfile,
  updateMyTeacherProfile,
  getPublicTutorProfile,
  getTutorsMarketplace,
  getMyTeacherDashboard,
} from '../controllers/teacher.controller';
import { authenticateToken, requireRoles } from '../middlewares/auth.middleware';

const router = Router();

// Public marketplace directory to search & filter tutors
router.get('/marketplace', getTutorsMarketplace);

// Public route to view tutor profile (for students & visitors)
router.get('/public/:slugOrId', getPublicTutorProfile);

// Protected routes (for the authenticated teacher)
router.get('/me/dashboard', authenticateToken, requireRoles('TEACHER'), getMyTeacherDashboard);
router.get('/me', authenticateToken, requireRoles('TEACHER'), getMyTeacherProfile);
router.put('/me', authenticateToken, requireRoles('TEACHER'), updateMyTeacherProfile);

export default router;
