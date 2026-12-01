import { Router } from 'express';
import {
  getMyReferralDashboard,
  getAdminReferralAnalytics,
} from '../controllers/referral.controller';
import { authenticateToken, requireRoles } from '../middlewares/auth.middleware';

const router = Router();

router.use(authenticateToken);

// Student referral dashboard — STUDENT only
router.get(
  '/me',
  requireRoles('STUDENT'),
  getMyReferralDashboard
);

// Tenant Admin referral analytics — ADMIN only
router.get(
  '/admin/analytics',
  requireRoles('ADMIN'),
  getAdminReferralAnalytics
);

export default router;