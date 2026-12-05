import { Router } from 'express';
import {
  getMyStudentProfile,
  updateMyStudentProfile,
  getStudentDashboardOverview,
  getMyCourses,
  enrollInCourse,
  getMyPackages,
  subscribePackage,
  getMyPurchases,
  checkoutPackage,
  getMyAssignments,
  getMyResults,
  getMyLiveClasses,
  joinMyLiveClass,
  getMyTimetable,
  getMyLibraryResources,
  getGuardianRequests,
  respondToGuardianRequest,
  getCompletedLessons,
  toggleLessonCompletion,
} from '../controllers/student.controller';
import { submitAssignment } from '../controllers/assignment.controller';
import { authenticateToken, requireRoles } from '../middlewares/auth.middleware';
import { handlePrivateUploadError, uploadAssignmentFile } from '../middlewares/privateFileUpload.middleware';
import { uploadPaymentEvidence } from '../middlewares/privateFileUpload.middleware';
import { checkoutPackageWithEvidence } from '../controllers/packagePayment.controller';

const router = Router();

// All student routes require authentication and STUDENT role (BUG-P9-01 fix)
router.use(authenticateToken);
router.use(requireRoles('STUDENT'));

// 1. Student Profile
router.get('/me', getMyStudentProfile);
router.put('/me', updateMyStudentProfile);

// 2. Student Dashboard Overview Cockpit (KPIs, Enrolled Courses, Upcoming Live, Pending Homework)
router.get('/dashboard', getStudentDashboardOverview);

// 3. Courses & Learning
router.get('/my-courses', getMyCourses);
router.post('/courses/:courseId/enroll', enrollInCourse);
router.get('/completed-lessons', getCompletedLessons);
router.post('/completed-lessons/toggle', toggleLessonCompletion);

// 4. Packages & Subscriptions / Tuition Payments
router.get('/my-packages', getMyPackages);
router.post('/packages/:packageId/subscribe', (req, res, next) => uploadPaymentEvidence(req, res, (error) => {
  if (handlePrivateUploadError(error, res)) return;
  next();
}), checkoutPackageWithEvidence);
router.post('/packages/:packageId/checkout', (req, res, next) => uploadPaymentEvidence(req, res, (error) => {
  if (handlePrivateUploadError(error, res)) return;
  next();
}), checkoutPackageWithEvidence);
router.get('/my-purchases', getMyPurchases);

// 5. Assignments & Homework Submissions
router.get('/my-assignments', getMyAssignments);
router.post('/assignments/:assignmentId/submit', (req, res, next) => uploadAssignmentFile(req, res, (error) => {
  if (handlePrivateUploadError(error, res)) return;
  next();
}), submitAssignment);

// 6. Academic Results & Grades
router.get('/my-results', getMyResults);

// 7. Live Video Masterclasses & Attendance
router.get('/my-live-classes', getMyLiveClasses);
router.post('/live-classes/:sessionId/join', joinMyLiveClass);

// 8. Weekly Academic Timetable
router.get('/my-timetable', getMyTimetable);

// 9. Study Resources & Past Papers
router.get('/my-resources', getMyLibraryResources);

// 10. Guardian Link Requests
router.get('/guardian-requests', getGuardianRequests);
router.post('/guardian-requests/:requestId/respond', respondToGuardianRequest);

export default router;
