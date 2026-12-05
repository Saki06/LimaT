import { Router } from 'express';
import {
  createPackage,
  listPackages,
  getMyPackages,
  getPackageById,
  updatePackage,
  deletePackage,
  subscribeToPackage,
  getPackageSubscribers,
  getAllTeacherSubscribers,
  getSubscriptionSlip,
  verifyBankSlip,
} from '../controllers/package.controller';
import { authenticateToken, optionalAuthenticateToken, requireRoles } from '../middlewares/auth.middleware';
import { checkoutPackageWithEvidence, downloadPackagePaymentEvidence } from '../controllers/packagePayment.controller';
import { handlePrivateUploadError, uploadPaymentEvidence } from '../middlewares/privateFileUpload.middleware';

const router = Router();

// 1. Public Package Catalog (Browse Plans)
router.get('/', listPackages);

// 2. Tutor's Own Created Packages
router.get(
  '/my-packages',
  authenticateToken,
  requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'),
  getMyPackages
);

// 2b. Tutor's Subscribers across all packages
router.get(
  '/teacher/subscribers',
  authenticateToken,
  requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'),
  getAllTeacherSubscribers
);

router.get('/subscriptions/:subscriptionId/slip', authenticateToken, downloadPackagePaymentEvidence);

// 2c. On-demand authenticated payment slip metadata
router.get(
  '/subscriptions/:subscriptionId/slip/details',
  authenticateToken,
  getSubscriptionSlip
);

// 2d. Verify / Approve or Reject Bank Deposit Slip
router.patch(
  '/subscriptions/:subscriptionId/verify',
  authenticateToken,
  requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'),
  verifyBankSlip
);

// 3. Single Package Details
router.get('/:id', optionalAuthenticateToken, getPackageById);

// 4. Create New Package (Tutor / Admin)
router.post(
  '/',
  authenticateToken,
  requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'),
  createPackage
);

// 5. Update Package
router.put(
  '/:id',
  authenticateToken,
  requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'),
  updatePackage
);

// 6. Delete / Archive Package
router.delete(
  '/:id',
  authenticateToken,
  requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'),
  deletePackage
);

// 7. Student Subscribe to Package
router.post(
  '/:id/subscribe',
  authenticateToken,
  requireRoles('STUDENT'),
  (req, res, next) => uploadPaymentEvidence(req, res, (error) => {
    if (handlePrivateUploadError(error, res)) return;
    next();
  }),
  (req, _res, next) => { req.params.packageId = req.params.id; next(); },
  checkoutPackageWithEvidence
);

// 8. View Subscribers for a Package (Tutor / Admin)
router.get(
  '/:id/subscribers',
  authenticateToken,
  requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'),
  getPackageSubscribers
);

export default router;
