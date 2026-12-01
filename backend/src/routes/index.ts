import { Router } from 'express';
import authRoutes from './auth.routes';
import tenantRoutes from './tenant.routes';
import subscriptionRoutes from './subscription.routes';
import sportsRoutes from './sports.routes';
import courseRoutes from './course.routes';
import packageRoutes from './package.routes';
import liveClassRoutes from './liveClass.routes';
import assignmentRoutes from './assignment.routes';
import resourceRoutes from './resource.routes';
import teacherRoutes from './teacher.routes';
import superAdminProfileRoutes from './superAdminProfile.routes';
import studentRoutes from './student.routes';
import announcementRoutes from './announcement.routes';
import quizRoutes from './quiz.routes';
import adminRoutes from './admin.routes';
import parentRoutes from './parent.routes';
import referralRoutes from './referral.routes';

const router = Router();

// Health check endpoint
router.get('/health', (req, res) => {
  res.status(200).json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    service: 'LMS Enterprise Backend API',
    version: '1.0.0',
  });
});

// Mounted sub-routes
router.use('/auth', authRoutes);
router.use('/tenants', tenantRoutes);
router.use('/subscription', subscriptionRoutes);
router.use('/sports', sportsRoutes);
router.use('/courses', courseRoutes);
router.use('/packages', packageRoutes);
router.use('/live-classes', liveClassRoutes);
router.use('/assignments', assignmentRoutes);
router.use('/resources', resourceRoutes);
router.use('/teachers', teacherRoutes);
router.use('/super-admin', superAdminProfileRoutes);
router.use('/students', studentRoutes);
router.use('/announcements', announcementRoutes);
router.use('/quizzes', quizRoutes);
router.use('/admin', adminRoutes);
router.use('/parents', parentRoutes);
router.use('/referrals', referralRoutes);

export default router;
