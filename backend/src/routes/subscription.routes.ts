import { Router } from 'express';
import { authenticateToken, requireRoles } from '../middlewares/auth.middleware';
import {
  getMySubscription,
  submitPaymentRequest,
  cancelPaymentRequest,
  listPaymentRequests,
  getPaymentRequestSlip,
  decidePaymentRequest,
  getBankDetails,
  updateBankDetails,
  getPlatformPaymentMethods,
  updatePlatformPaymentMethods,
  downloadTenantPlanPaymentEvidence,
} from '../controllers/subscription.controller';
import { handlePrivateUploadError, uploadPaymentEvidence } from '../middlewares/privateFileUpload.middleware';

const router = Router();

// Public: view active platform payment options (available to all students/visitors)
router.get('/payment-methods', getPlatformPaymentMethods);

router.use(authenticateToken);

// Tutor (self-service): view plan, submit / cancel a bank-transfer payment
router.get('/me', requireRoles('TEACHER', 'ADMIN'), getMySubscription);
router.post('/me/payment-request', requireRoles('TEACHER', 'ADMIN'), (req, res, next) => uploadPaymentEvidence(req, res, (error) => {
  if (handlePrivateUploadError(error, res)) return;
  next();
}), submitPaymentRequest);
router.delete('/me/payment-request', requireRoles('TEACHER', 'ADMIN'), cancelPaymentRequest);

// Super Admin: verify payments & manage platform bank account details & payment policies
router.get('/requests', requireRoles('SUPER_ADMIN'), listPaymentRequests);
router.get('/requests/:tenantId/slip', requireRoles('SUPER_ADMIN'), downloadTenantPlanPaymentEvidence);
router.get('/requests/:tenantId/slip/details', requireRoles('SUPER_ADMIN', 'ADMIN', 'TEACHER'), getPaymentRequestSlip);
router.patch('/requests/:tenantId', requireRoles('SUPER_ADMIN'), decidePaymentRequest);
router.get('/bank-details', requireRoles('SUPER_ADMIN'), getBankDetails);
router.put('/bank-details', requireRoles('SUPER_ADMIN'), updateBankDetails);
router.put('/payment-methods', requireRoles('SUPER_ADMIN'), updatePlatformPaymentMethods);

export default router;
