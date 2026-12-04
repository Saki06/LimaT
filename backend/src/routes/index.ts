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
import chatRoutes from './chat.routes';
import academicRoutes from './academic.routes';
import { responseCache } from '../middlewares/cache.middleware';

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

// Mounted sub-routes (read-heavy catalog routes use short TTL cache with automatic write invalidation)
router.use('/auth', authRoutes);
router.use('/tenants', tenantRoutes);
router.use('/subscription', subscriptionRoutes);
router.use('/sports', responseCache('sports', 30_000), sportsRoutes);
router.use('/courses', responseCache('courses', 30_000, ['http:teachers:', 'chat:enrollment:']), courseRoutes);
router.use('/packages', responseCache('packages', 30_000, ['http:teachers:', 'chat:enrollment:']), packageRoutes);
router.use('/live-classes', responseCache('live-classes', 20_000), liveClassRoutes);
router.use('/assignments', responseCache('assignments', 20_000), assignmentRoutes);
router.use('/resources', responseCache('resources', 30_000), resourceRoutes);
router.use('/teachers', responseCache('teachers', 30_000, ['http:courses:', 'http:packages:']), teacherRoutes);
router.use('/super-admin', superAdminProfileRoutes);
router.use('/students', studentRoutes);
router.use('/announcements', responseCache('announcements', 30_000), announcementRoutes);
router.use('/quizzes', responseCache('quizzes', 30_000), quizRoutes);
router.use('/admin', adminRoutes);
router.use('/parents', parentRoutes);
router.use('/referrals', referralRoutes);
router.use('/chat', chatRoutes);
router.use('/academic', academicRoutes);

export default router;
