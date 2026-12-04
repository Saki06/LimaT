import { Router } from 'express';
import {
  createAssignment,
  getAssignments,
  getAssignmentById,
  updateAssignment,
  deleteAssignment,
  submitAssignment,
  gradeSubmission,
  getAssignmentSubmissions,
  getTeacherSubmissions,
  extendAssignmentDeadline,
} from '../controllers/assignment.controller';
import { downloadAssignmentAttachment, downloadSubmissionAttachment, removeAssignmentAttachment, uploadAssignmentAttachment } from '../controllers/assignmentFile.controller';
import { authenticateToken, requireRoles } from '../middlewares/auth.middleware';
import { handlePrivateUploadError, uploadAssignmentFile } from '../middlewares/privateFileUpload.middleware';

const router = Router();

// All assignment routes require authentication
router.use(authenticateToken);

// 1. List assignments (Available for Teachers and Students)
router.get('/', getAssignments);

// 2. Get all submissions for teacher review desk (Teacher / Admin)
router.get('/teacher/submissions', requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'), getTeacherSubmissions);
router.get('/files/:assetId', downloadAssignmentAttachment);
router.get('/submissions/:submissionId/file', downloadSubmissionAttachment);

// 3. Get specific assignment by ID
router.get('/:id', getAssignmentById);

// 3. Create a new assignment (Teacher / Admin)
router.post('/', requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'), createAssignment);
router.post('/:id/attachment', requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'), (req, res, next) => uploadAssignmentFile(req, res, (error) => {
  if (handlePrivateUploadError(error, res)) return;
  next();
}), uploadAssignmentAttachment);
router.delete('/:id/attachment', requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'), removeAssignmentAttachment);

// 4. Update assignment (Teacher / Admin)
router.put('/:id', requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'), updateAssignment);

// 5. Delete assignment (Teacher / Admin)
router.delete('/:id', requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'), deleteAssignment);

// 6. Student submit assignment
router.post('/:id/submit', requireRoles('STUDENT'), (req, res, next) => uploadAssignmentFile(req, res, (error) => {
  if (handlePrivateUploadError(error, res)) return;
  next();
}), submitAssignment);

// 7. Grade student submission (Teacher / Admin)
router.patch('/submissions/:submissionId/grade', requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'), gradeSubmission);

// 8. Get all submissions for an assignment (Teacher / Admin)
router.get('/:id/submissions', requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'), getAssignmentSubmissions);

// 9. Extend assignment or quiz deadline (Teacher / Admin)
router.patch('/:id/extend-deadline', requireRoles('TEACHER', 'ADMIN', 'SUPER_ADMIN'), extendAssignmentDeadline);

export default router;
