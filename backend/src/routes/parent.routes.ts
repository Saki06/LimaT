import { Router } from 'express';
import {
  getMyChildren,
  getParentDashboardOverview,
  submitLeaveRequest,
  submitDepositSlip,
  getMyParentProfile,
  updateMyParentProfile,
  linkChildStudent,
  unlinkChildStudent,
  getMyChildrenSportsAchievements,
} from '../controllers/parent.controller';
import { authenticateToken, requireRoles } from '../middlewares/auth.middleware';
import { handlePrivateUploadError, uploadPaymentEvidence } from '../middlewares/privateFileUpload.middleware';

const router = Router();

// All parent routes require authentication and PARENT role (BUG-P9-01 fix)
router.use(authenticateToken);
router.use(requireRoles('PARENT'));

// 0. Current Parent Profile
router.get('/me', getMyParentProfile);
router.put('/me', updateMyParentProfile);

// 1. Children profiles with live academic standing
router.get('/children', getMyChildren);
router.post('/link-child', linkChildStudent);
router.delete('/unlink-child/:studentId', unlinkChildStudent);
router.get('/sports-achievements', getMyChildrenSportsAchievements);

// 2. Parent Dashboard Cockpit
router.get('/dashboard', getParentDashboardOverview);

// 3. Leave application submission
router.post('/leave-request', submitLeaveRequest);

// 4. Bank deposit slip upload for tuition fee
router.post('/deposit-slip', (req, res, next) => uploadPaymentEvidence(req, res, (error) => {
  if (handlePrivateUploadError(error, res)) return;
  next();
}), submitDepositSlip);

export default router;
