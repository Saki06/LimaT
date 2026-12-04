import { Router } from 'express';
import { authenticateToken, requireRoles } from '../middlewares/auth.middleware';
import {
  assignStudent, assignSubject, correctAttendance, createAssessment, createAttendanceSession,
  createClass, createSection, createSubject, createTerm, createTimetableEntry, createYear,
  correctAssessmentMarks, correctTermResult, createGradingScale, enrollStudentSubject, generateTermResults, getAcademicDirectory, getAcademicSummary, getMyAttendance, getMyResults, getMyTimetable, getTermResultCorrections,
  getAcademicPeriods, getAttendanceCorrections, getAssessmentMarkCorrections,
  listAttendanceRecords, listStudentClassAssignments, listTimetableEntries, updateTimetableEntry, updateAssessment,
  listAssessments, listClasses, listResults, listSubjects, listTeacherClasses, listTerms,
  listYears, publishAssessment, publishTermResults, submitAssessmentMarks, updateClass, updateSubject, updateTerm, updateYear, withdrawStudentSubject,
} from '../controllers/academic.controller';

const router = Router();
router.use(authenticateToken);

router.get('/years', requireRoles('ADMIN', 'SUPER_ADMIN'), listYears);
router.post('/years', requireRoles('ADMIN', 'SUPER_ADMIN'), createYear);
router.patch('/years/:yearId', requireRoles('ADMIN', 'SUPER_ADMIN'), updateYear);
router.get('/years/:yearId/terms', requireRoles('ADMIN', 'SUPER_ADMIN'), listTerms);
router.post('/years/:yearId/terms', requireRoles('ADMIN', 'SUPER_ADMIN'), createTerm);
router.patch('/terms/:termId', requireRoles('ADMIN', 'SUPER_ADMIN'), updateTerm);

router.get('/classes', requireRoles('ADMIN', 'SUPER_ADMIN'), listClasses);
router.post('/classes', requireRoles('ADMIN', 'SUPER_ADMIN'), createClass);
router.patch('/classes/:classId', requireRoles('ADMIN', 'SUPER_ADMIN'), updateClass);
router.post('/classes/:classId/sections', requireRoles('ADMIN', 'SUPER_ADMIN'), createSection);
router.post('/class-assignments', requireRoles('ADMIN', 'SUPER_ADMIN'), assignStudent);
router.get('/class-assignments', requireRoles('ADMIN', 'SUPER_ADMIN'), listStudentClassAssignments);

router.get('/subjects', requireRoles('ADMIN', 'SUPER_ADMIN'), listSubjects);
router.post('/subjects', requireRoles('ADMIN', 'SUPER_ADMIN'), createSubject);
router.patch('/subjects/:subjectId', requireRoles('ADMIN', 'SUPER_ADMIN'), updateSubject);
router.post('/subject-assignments', requireRoles('ADMIN', 'SUPER_ADMIN'), assignSubject);
router.post('/subject-enrollments', requireRoles('ADMIN', 'SUPER_ADMIN'), enrollStudentSubject);
router.patch('/subject-enrollments/:enrollmentId/withdraw', requireRoles('ADMIN', 'SUPER_ADMIN'), withdrawStudentSubject);
router.post('/grading-scales', requireRoles('ADMIN', 'SUPER_ADMIN'), createGradingScale);
router.get('/directory', requireRoles('ADMIN', 'SUPER_ADMIN'), getAcademicDirectory);

router.get('/teacher/classes', requireRoles('TEACHER'), listTeacherClasses);
router.post('/attendance/sessions', requireRoles('TEACHER'), createAttendanceSession);
router.get('/attendance/me', requireRoles('STUDENT', 'PARENT'), getMyAttendance);
router.get('/attendance/records', requireRoles('ADMIN', 'SUPER_ADMIN'), listAttendanceRecords);
router.get('/attendance/records/:recordId/corrections', requireRoles('ADMIN', 'SUPER_ADMIN'), getAttendanceCorrections);
router.patch('/attendance/records/:recordId', requireRoles('ADMIN', 'SUPER_ADMIN'), correctAttendance);

router.get('/timetable/me', requireRoles('STUDENT', 'PARENT', 'TEACHER', 'ADMIN', 'SUPER_ADMIN'), getMyTimetable);
router.get('/periods/me', requireRoles('STUDENT', 'PARENT'), getAcademicPeriods);
router.get('/timetable/entries', requireRoles('ADMIN', 'SUPER_ADMIN'), listTimetableEntries);
router.post('/timetable', requireRoles('ADMIN', 'SUPER_ADMIN'), createTimetableEntry);
router.patch('/timetable/entries/:entryId', requireRoles('ADMIN', 'SUPER_ADMIN'), updateTimetableEntry);

router.get('/assessments', requireRoles('ADMIN', 'SUPER_ADMIN', 'TEACHER', 'STUDENT', 'PARENT'), listAssessments);
router.post('/assessments', requireRoles('ADMIN', 'SUPER_ADMIN', 'TEACHER'), createAssessment);
router.patch('/assessments/:assessmentId', requireRoles('ADMIN', 'SUPER_ADMIN', 'TEACHER'), updateAssessment);
router.get('/assessments/:assessmentId/corrections', requireRoles('ADMIN', 'SUPER_ADMIN', 'TEACHER'), getAssessmentMarkCorrections);
router.put('/assessments/:assessmentId/marks', requireRoles('TEACHER'), submitAssessmentMarks);
router.put('/assessments/:assessmentId/marks/correct', requireRoles('ADMIN', 'SUPER_ADMIN', 'TEACHER'), correctAssessmentMarks);
router.patch('/assessments/:assessmentId/publish', requireRoles('ADMIN', 'SUPER_ADMIN', 'TEACHER'), publishAssessment);

router.post('/results/generate', requireRoles('ADMIN', 'SUPER_ADMIN'), generateTermResults);
router.get('/results/me', requireRoles('STUDENT', 'PARENT'), getMyResults);
router.get('/results', requireRoles('ADMIN', 'SUPER_ADMIN'), listResults);
router.patch('/results/:resultId/correct', requireRoles('ADMIN', 'SUPER_ADMIN'), correctTermResult);
router.get('/results/:resultId/corrections', requireRoles('ADMIN', 'SUPER_ADMIN'), getTermResultCorrections);
router.patch('/terms/:termId/sections/:sectionId/results/publish', requireRoles('ADMIN', 'SUPER_ADMIN'), publishTermResults);
router.get('/reports/summary', requireRoles('ADMIN', 'SUPER_ADMIN'), getAcademicSummary);

export default router;
