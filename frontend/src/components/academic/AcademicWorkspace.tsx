"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, BookOpen, CalendarDays, CheckCircle2, GraduationCap, LoaderCircle, RefreshCw, Users } from "lucide-react";
import { api } from "@/lib/api";
import { useApp } from "@/context/AppContext";

type WorkspaceRole = "admin" | "teacher" | "student" | "parent";
interface AcademicUserRef {
  firstName?: string;
  lastName?: string;
  email?: string;
}

interface AcademicEntityRef {
  id?: string;
  name?: string;
  title?: string;
  code?: string;
  gradeLevel?: string;
  academicYearId?: string;
  isActive?: boolean;
  user?: AcademicUserRef;
  subject?: { id?: string; name?: string; code?: string };
  teacher?: { id?: string; user?: AcademicUserRef };
  academicYear?: { id?: string; name?: string; terms?: Row[] };
  terms?: Row[];
}

interface Row {
  id: string;
  name?: string;
  title?: string;
  code?: string;
  grade?: string;
  gradeLevel?: string;
  status?: string;
  previousStatus?: string;
  newStatus?: string;
  isActive?: boolean;
  isPendingApproval?: boolean;
  isRejected?: boolean;
  academicYearId?: string;
  classId?: string;
  classTeacherId?: string;
  sectionId?: string;
  classSubjectId?: string;
  termId?: string;
  studentId?: string;
  teacherId?: string;
  subjectId?: string;
  dayOfWeek?: number;
  startMinute?: number;
  endMinute?: number;
  room?: string;
  effectiveFrom?: string | Date | null;
  effectiveUntil?: string | Date | null;
  startDate?: string | Date | null;
  endDate?: string | Date | null;
  date?: string | Date | null;
  attendanceDate?: string | Date | null;
  createdAt?: string | Date | null;
  updatedAt?: string | Date | null;
  dueDate?: string | Date | null;
  scheduledAt?: string | Date | null;
  marks?: number;
  maxMarks?: number;
  previousMarks?: number;
  newMarks?: number;
  totalMarks?: number;
  totalMaxMarks?: number;
  averagePercent?: number;
  percentage?: number;
  present?: number;
  absent?: number;
  late?: number;
  excused?: number;
  total?: number;
  page?: number;
  pageSize?: number;
  reason?: string;
  remarks?: string;
  note?: string;
  weight?: number;
  assessmentType?: string;
  published?: boolean;
  isPublished?: boolean;
  locked?: boolean;
  isLocked?: boolean;
  user?: AcademicUserRef;
  changedBy?: AcademicUserRef;
  student?: AcademicEntityRef;
  teacher?: AcademicEntityRef;
  subject?: AcademicEntityRef;
  schoolClass?: AcademicEntityRef & { sections?: Row[]; subjectAssignments?: Row[] };
  section?: AcademicEntityRef;
  term?: AcademicEntityRef;
  academicYear?: AcademicEntityRef;
  classSubject?: AcademicEntityRef;
  assessment?: AcademicEntityRef;
  assessmentMark?: { student?: AcademicEntityRef };
  session?: {
    schoolClass?: AcademicEntityRef;
    section?: AcademicEntityRef;
    classSubject?: AcademicEntityRef;
    attendanceDate?: string | Date | null;
  };
  beforeSnapshot?: Row;
  afterSnapshot?: Row;
  previousSnapshot?: Row;
  newSnapshot?: Row;
  before?: Row;
  after?: Row;
  subjects?: Row[];
  sections?: Row[];
  subjectAssignments?: Row[];
  studentAssignments?: Array<{ student?: Row }>;
  terms?: Row[];
  students?: Row[];
  corrections?: Row[];
  items?: Row[];
  records?: Row[];
  marksList?: Row[];
  entries?: Row[];
  enrollments?: Row[];
  [key: string]: unknown;
}
type PageState = { page: number; pageSize: number; total: number };
const EMPTY_PAGE: PageState = { page: 1, pageSize: 25, total: 0 };

interface AcademicWorkspaceProps {
  role: WorkspaceRole;
  studentId?: string;
}

function today() { return new Date().toISOString().slice(0, 10); }

function dateInput(value?: string | Date | null) {
  return value ? new Date(value).toISOString().slice(0, 10) : "";
}
function dateTimeInput(value?: string | Date | null) {
  if (!value) return "";
  const parsed = new Date(value);
  parsed.setMinutes(parsed.getMinutes() - parsed.getTimezoneOffset());
  return parsed.toISOString().slice(0, 16);
}

function ResultSnapshot({ snapshot, subjects, title, labels }: { snapshot?: Row; subjects: Row[]; title: string; labels: Record<string, string> }) {
  if (!snapshot) return null;
  const rows: Row[] = Array.isArray(snapshot.subjects) ? snapshot.subjects : [];
  return <div className="space-y-1">
    <p>{title}: {snapshot.averagePercent ?? snapshot.totalMarks}{snapshot.averagePercent !== undefined ? "%" : ""}</p>
    {rows.map((row, index) => {
      const assignmentId = row.classSubjectId || row.classSubject?.id;
      const subjectName = subjects.find((subject) => subject.classSubjectId === assignmentId)?.classSubject?.subject?.name || labels.subject;
      return <p key={`${assignmentId || index}-${index}`} className="pl-2 text-slate-600">{subjectName}: {row.totalMarks ?? row.marks} / {row.totalMaxMarks ?? row.maxMarks}</p>;
    })}
  </div>;
}

function TimetableEntryEditor({ entry, years, initialClasses, initialPage, initialPageSize, initialTotal, directoryYearId, labels, saving, onSave }: {
  entry: Row; years: Row[]; initialClasses: Row[]; initialPage: number; initialPageSize: number; initialTotal: number; directoryYearId: string; labels: Record<string, string>; saving: boolean;
  onSave: (id: string, values: Record<string, unknown>) => void;
}) {
  const [yearId, setYearId] = useState(entry.academicYearId);
  const [classOptions, setClassOptions] = useState(initialClasses);
  const [classPage, setClassPage] = useState(initialPage);
  const [classPageSize, setClassPageSize] = useState(initialPageSize);
  const [classTotal, setClassTotal] = useState(initialTotal);
  const [useDirectoryPage, setUseDirectoryPage] = useState(entry.academicYearId === directoryYearId);
  const [classId, setClassId] = useState(entry.classId);
  const [sectionId, setSectionId] = useState(entry.sectionId);
  const [subjectId, setSubjectId] = useState(entry.classSubjectId);
  const [termId, setTermId] = useState(entry.termId || "");

  useEffect(() => {
    let active = true;
    if (useDirectoryPage && yearId === directoryYearId) {
      Promise.resolve().then(() => {
        if (!active) return;
        setClassOptions(initialClasses);
        setClassPage(initialPage);
        setClassPageSize(initialPageSize);
        setClassTotal(initialTotal);
      });
      return () => { active = false; };
    }
    void api.academic.classes(yearId, { page: String(classPage), pageSize: String(classPageSize) }).then((response) => {
      if (active) {
        setClassOptions(response.data?.items || []);
        setClassPage(Number(response.data?.page) || classPage);
        setClassTotal(Number(response.data?.total) || 0);
      }
    }).catch(() => { if (active) setClassOptions([]); });
    return () => { active = false; };
  }, [yearId, classPage, classPageSize, useDirectoryPage, directoryYearId, initialPage, initialPageSize, initialTotal, initialClasses]);

  const schoolClass = classOptions.find((row) => row.id === classId) || (entry.schoolClass?.id === classId ? entry.schoolClass : null);
  const sections: Row[] = schoolClass?.sections || [];
  const assignments: Row[] = schoolClass?.subjectAssignments || [];
  const selectedAssignment = assignments.find((row) => row.id === subjectId);
  const termOptions = years.flatMap((year) => year.terms || []).filter((term) => term.academicYearId === yearId || term.academicYear?.id === yearId);
  const classTotalPages = Math.max(1, Math.ceil(classTotal / classPageSize));

  return <form onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave(entry.id, {
      academicYearId: yearId, termId: termId || null, classId, sectionId, classSubjectId: subjectId,
      dayOfWeek: Number(form.get("dayOfWeek")), startMinute: Number(form.get("startMinute")), endMinute: Number(form.get("endMinute")),
      room: String(form.get("room") || ""), effectiveFrom: String(form.get("effectiveFrom") || "") || null,
      effectiveUntil: String(form.get("effectiveUntil") || "") || null, isActive: form.get("isActive") === "on",
    });
  }} className="grid gap-3 rounded-xl border border-slate-100 p-3 sm:grid-cols-2">
    <div className="sm:col-span-2 flex flex-wrap items-start justify-between gap-2">
      <p className="text-xs font-bold">{schoolClass?.name || entry.schoolClass?.name} / {entry.section?.name} · {selectedAssignment?.subject?.name || entry.classSubject?.subject?.name}</p>
      <span className="text-[10px] text-slate-600">{labels.teacher}: {selectedAssignment?.teacher?.user ? `${selectedAssignment.teacher.user.firstName} ${selectedAssignment.teacher.user.lastName}` : `${entry.teacher?.user?.firstName || ""} ${entry.teacher?.user?.lastName || ""}`}</span>
    </div>
    <label className="text-[10px] font-semibold">{labels.academicYear}<select aria-label={labels.academicYear} value={yearId} onChange={(event) => { setYearId(event.target.value); setClassPage(1); setUseDirectoryPage(false); setClassId(""); setSectionId(""); setSubjectId(""); setTermId(""); }} className="mt-1 h-10 w-full rounded-lg border px-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500">{years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}</select></label>
    <label className="text-[10px] font-semibold">{labels.term}<select aria-label={labels.term} value={termId} onChange={(event) => setTermId(event.target.value)} className="mt-1 h-10 w-full rounded-lg border px-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"><option value="">{labels.noTerm}</option>{termOptions.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}</select></label>
    <label className="text-[10px] font-semibold">{labels.className}<select aria-label={labels.className} required value={classId} onChange={(event) => { setClassId(event.target.value); setSectionId(""); setSubjectId(""); }} className="mt-1 h-10 w-full rounded-lg border px-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"><option value="">{labels.className}</option>{entry.schoolClass?.id === classId && !classOptions.some((row) => row.id === classId) && <option value={classId}>{entry.schoolClass?.gradeLevel} · {entry.schoolClass?.name}</option>}{classOptions.map((row) => <option key={row.id} value={row.id}>{row.gradeLevel} · {row.name}</option>)}</select></label>
    <label className="text-[10px] font-semibold">{labels.section}<select aria-label={labels.section} required value={sectionId} onChange={(event) => setSectionId(event.target.value)} className="mt-1 h-10 w-full rounded-lg border px-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"><option value="">{labels.section}</option>{sections.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
    <label className="text-[10px] font-semibold">{labels.subject}<select aria-label={labels.subject} required value={subjectId} onChange={(event) => setSubjectId(event.target.value)} className="mt-1 h-10 w-full rounded-lg border px-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"><option value="">{labels.subject}</option>{assignments.map((row) => <option key={row.id} value={row.id}>{row.subject?.name}</option>)}</select></label>
    <label className="text-[10px] font-semibold">{labels.dayOfWeek}<input name="dayOfWeek" type="number" min="0" max="6" defaultValue={entry.dayOfWeek} required className="mt-1 h-10 w-full rounded-lg border px-2 text-xs" /></label>
    <label className="text-[10px] font-semibold">{labels.startMinute}<input name="startMinute" type="number" min="0" max="1439" defaultValue={entry.startMinute} required className="mt-1 h-10 w-full rounded-lg border px-2 text-xs" /></label>
    <label className="text-[10px] font-semibold">{labels.endMinute}<input name="endMinute" type="number" min="1" max="1440" defaultValue={entry.endMinute} required className="mt-1 h-10 w-full rounded-lg border px-2 text-xs" /></label>
    <label className="text-[10px] font-semibold">{labels.room}<input name="room" defaultValue={entry.room || ""} className="mt-1 h-10 w-full rounded-lg border px-2 text-xs" /></label>
    <label className="text-[10px] font-semibold">{labels.startDate}<input name="effectiveFrom" type="date" defaultValue={dateInput(entry.effectiveFrom)} className="mt-1 h-10 w-full rounded-lg border px-2 text-xs" /></label>
    <label className="text-[10px] font-semibold">{labels.endDate}<input name="effectiveUntil" type="date" defaultValue={dateInput(entry.effectiveUntil)} className="mt-1 h-10 w-full rounded-lg border px-2 text-xs" /></label>
    <label className="flex min-h-10 items-center gap-2 text-xs font-semibold"><input name="isActive" type="checkbox" defaultChecked={entry.isActive} className="h-4 w-4 accent-emerald-700" />{labels.activeStatus}</label>
    {classTotal > classPageSize && <nav aria-label={labels.pagination} className="flex flex-wrap items-center justify-between gap-2 text-[10px] sm:col-span-2"><span aria-live="polite">{labels.page} {classPage} {labels.of} {classTotalPages} · {classTotal} {labels.records}</span><div className="flex flex-wrap items-center gap-2"><label className="flex items-center gap-1">{labels.pageSize}<select aria-label={labels.pageSize} value={classPageSize} onChange={(event) => { setClassPageSize(Number(event.target.value)); setClassPage(1); setUseDirectoryPage(false); }} className="min-h-9 rounded-lg border px-2 focus:outline-none focus:ring-2 focus:ring-emerald-500">{[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}</select></label><button type="button" onClick={() => { setUseDirectoryPage(false); setClassPage((page) => Math.max(1, page - 1)); }} disabled={classPage <= 1} className="min-h-9 rounded-lg border px-3 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-40">{labels.previous}</button><button type="button" onClick={() => { setUseDirectoryPage(false); setClassPage((page) => Math.min(classTotalPages, page + 1)); }} disabled={classPage >= classTotalPages} className="min-h-9 rounded-lg border px-3 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-40">{labels.next}</button></div></nav>}
    <button disabled={saving || !classId || !sectionId || !subjectId} className="min-h-10 rounded-lg bg-[#0d5c4d] px-3 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-50 sm:col-span-2">{labels.save}</button>
  </form>;
}

export function AcademicWorkspace({ role, studentId: linkedStudentId }: AcademicWorkspaceProps) {
  const { t } = useApp();
  const labels = t.academic;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [years, setYears] = useState<Row[]>([]);
  const [classes, setClasses] = useState<Row[]>([]);
  const [subjects, setSubjects] = useState<Row[]>([]);
  const [teachers, setTeachers] = useState<Row[]>([]);
  const [students, setStudents] = useState<Row[]>([]);
  const [children, setChildren] = useState<Row[]>([]);
  const [childId, setChildId] = useState(linkedStudentId || "");
  const [teacherClasses, setTeacherClasses] = useState<Row[]>([]);
  const [assessments, setAssessments] = useState<Row[]>([]);
  const [timetable, setTimetable] = useState<Row[]>([]);
  const [attendance, setAttendance] = useState<Row[]>([]);
  const [attendanceSummary, setAttendanceSummary] = useState<Record<string, number>>({});
  const [results, setResults] = useState<Row[]>([]);
  const [classHistory, setClassHistory] = useState<Row[]>([]);
  const [adminAttendance, setAdminAttendance] = useState<Row[]>([]);
  const [adminTimetable, setAdminTimetable] = useState<Row[]>([]);
  const [adminResults, setAdminResults] = useState<Row[]>([]);
  const [resultCorrections, setResultCorrections] = useState<Row[]>([]);
  const [attendanceCorrections, setAttendanceCorrections] = useState<Row[]>([]);
  const [markCorrections, setMarkCorrections] = useState<Row[]>([]);
  const [correctionContext, setCorrectionContext] = useState<Row | null>(null);
  const [attendanceHistoryLoading, setAttendanceHistoryLoading] = useState(false);
  const [resultHistoryLoading, setResultHistoryLoading] = useState(false);
  const [markHistoryLoading, setMarkHistoryLoading] = useState(false);
  const [academicPeriods, setAcademicPeriods] = useState<Row[]>([]);
  const [pages, setPages] = useState<Record<string, PageState>>({});
  const [selectedResultId, setSelectedResultId] = useState("");
  const [selectedAttendanceId, setSelectedAttendanceId] = useState("");
  const [attendanceCorrectionReason, setAttendanceCorrectionReason] = useState("");
  const [resultCorrectionReason, setResultCorrectionReason] = useState("");
  const [resultCorrectionValues, setResultCorrectionValues] = useState<Record<string, { marks: string; max: string }>>({});
  const [attendanceDate, setAttendanceDate] = useState(today());
  const [adminAttendanceFrom, setAdminAttendanceFrom] = useState("");
  const [adminAttendanceTo, setAdminAttendanceTo] = useState("");
  const [selectedYearId, setSelectedYearId] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSectionId, setSelectedSectionId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedClassSubjectId, setSelectedClassSubjectId] = useState("");
  const [selectedTeacherId, setSelectedTeacherId] = useState("");
  const [selectedClassTeacherId, setSelectedClassTeacherId] = useState<string | undefined>(undefined);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [selectedTermId, setSelectedTermId] = useState("");
  const [selectedAssessmentId, setSelectedAssessmentId] = useState("");
  const [attendanceStatuses, setAttendanceStatuses] = useState<Record<string, string>>({});
  const [markValues, setMarkValues] = useState<Record<string, string>>({});
  const [markCorrectionReason, setMarkCorrectionReason] = useState("");

  function pageParams(key: string) {
    const state = pages[key] || EMPTY_PAGE;
    return { page: String(state.page), pageSize: String(state.pageSize) };
  }
  function rememberPage(key: string, data: { page?: unknown; pageSize?: unknown; total?: unknown }) {
    setPages((previous) => {
      const current = previous[key] || EMPTY_PAGE;
      const next = { page: Number(data?.page) || current.page, pageSize: Number(data?.pageSize) || current.pageSize, total: Number(data?.total) || 0 };
      if (current.page === next.page && current.pageSize === next.pageSize && current.total === next.total) return previous;
      return { ...previous, [key]: next };
    });
  }
  function changePage(key: string, value: number) {
    setPages((previous) => ({ ...previous, [key]: { ...(previous[key] || EMPTY_PAGE), page: value } }));
  }
  function changePageSize(key: string, value: number) {
    setPages((previous) => ({ ...previous, [key]: { ...(previous[key] || EMPTY_PAGE), page: 1, pageSize: value } }));
  }
  function resetPages() {
    setPages((previous) => {
      const reset = Object.fromEntries(Object.entries(previous).map(([key, value]) => [key, { ...value, page: 1 }]));
      return Object.entries(reset).every(([key, value]) => value.page === previous[key]?.page) ? previous : reset;
    });
  }
  function pagination(key: string) {
    const state = pages[key] || EMPTY_PAGE;
    const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
    if (state.total <= state.pageSize && state.page === 1) return null;
    return <nav aria-label={labels.pagination} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
      <p aria-live="polite" className="text-slate-600">{labels.page} {state.page} {labels.of} {totalPages} · {state.total} {labels.records}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-slate-600">{labels.pageSize}<select aria-label={labels.pageSize} value={state.pageSize} onChange={(event) => changePageSize(key, Number(event.target.value))} className="min-h-9 rounded-lg border border-slate-200 bg-white px-2 focus:outline-none focus:ring-2 focus:ring-emerald-500">{[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}</select></label>
        <button type="button" onClick={() => changePage(key, Math.max(1, state.page - 1))} disabled={state.page <= 1 || loading} className="min-h-9 rounded-lg border border-slate-200 px-3 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-40">{labels.previous}</button>
        <button type="button" onClick={() => changePage(key, Math.min(totalPages, state.page + 1))} disabled={state.page >= totalPages || loading} className="min-h-9 rounded-lg border border-slate-200 px-3 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-40">{labels.next}</button>
      </div>
    </nav>;
  }

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (role === "admin") {
        const [yearRes, classRes, subjectRes, directoryRes] = await Promise.all([
          api.academic.years(pageParams("years")), api.academic.classes(selectedYearId || undefined, pageParams("classes")), api.academic.subjects(pageParams("subjects")), api.academic.directory(pageParams("directory")),
        ]);
        const yearRows = yearRes.data?.items || [];
        const classRows = classRes.data?.items || [];
        setYears(yearRows);
        setClasses(classRows);
        setSubjects(subjectRes.data?.items || []);
        rememberPage("years", yearRes.data || {});
        rememberPage("classes", classRes.data || {});
        rememberPage("subjects", subjectRes.data || {});
        setTeachers(directoryRes.data?.teachers || []);
        setStudents(directoryRes.data?.students || []);
        rememberPage("directory", directoryRes.data || {});
        const [historyRes, attendanceRes, timetableRes, resultRes] = await Promise.all([
          api.academic.classAssignments({ classId: selectedClassId || undefined, ...pageParams("classHistory") }),
          api.academic.attendanceRecords({ classId: selectedClassId || undefined, from: adminAttendanceFrom || undefined, to: adminAttendanceTo || undefined, ...pageParams("adminAttendance") }),
          api.academic.timetableEntries({ academicYearId: selectedYearId || undefined, includeInactive: "true", ...pageParams("adminTimetable") }),
          api.academic.resultsAdmin(selectedTermId || undefined, selectedSectionId || undefined, pageParams("adminResults")),
        ]);
        setClassHistory(historyRes.data?.items || []);
        setAdminAttendance(attendanceRes.data?.items || []);
        setAdminTimetable(timetableRes.data?.items || []);
        setAdminResults(resultRes.data?.items || []);
        rememberPage("classHistory", historyRes.data || {});
        rememberPage("adminAttendance", attendanceRes.data || {});
        rememberPage("adminTimetable", timetableRes.data || {});
        rememberPage("adminResults", resultRes.data || {});
        if (!selectedYearId && yearRows[0]) setSelectedYearId(yearRows.find((row: Row) => row.isActive)?.id || yearRows[0].id);
        if (!selectedClassId && classRows[0]) setSelectedClassId(classRows[0].id);
      } else if (role === "teacher") {
        const [classRes, assessmentRes] = await Promise.all([api.academic.teacherClasses(pageParams("teacherClasses")), api.academic.assessments(undefined, pageParams("assessments"))]);
        const classRows = classRes.data?.items || [];
        setTeacherClasses(classRows);
        setAssessments(assessmentRes.data?.items || []);
        rememberPage("teacherClasses", classRes.data || {});
        rememberPage("assessments", assessmentRes.data || {});
        if (!selectedClassId && classRows[0]) setSelectedClassId(classRows[0].id);
        if (!selectedAssessmentId && assessmentRes.data?.items?.[0]) setSelectedAssessmentId(assessmentRes.data.items[0].id);
      } else if (role === "parent") {
        let activeId = linkedStudentId || "";
        if (!activeId) {
          const childRes = await api.parents.getMyChildren();
          const approved = (childRes?.data || []).filter((child: Row) => !child.isPendingApproval && !child.isRejected);
          setChildren(approved);
          activeId = approved.find((child: Row) => child.id === childId)?.id || approved[0]?.id || "";
          if (activeId !== childId) setChildId(activeId);
        }
        if (activeId) {
          const [periodRes, timeRes, attendanceRes, resultRes] = await Promise.all([
            api.academic.periods(activeId),
            api.academic.timetable(activeId, { ...pageParams("timetable"), ...(selectedYearId ? { academicYearId: selectedYearId } : {}), ...(selectedTermId ? { termId: selectedTermId } : {}) }),
            api.academic.attendance(activeId, { ...pageParams("attendance"), ...(selectedYearId ? { academicYearId: selectedYearId } : {}), ...(selectedTermId ? { termId: selectedTermId } : {}) }),
            api.academic.results(activeId, { ...pageParams("results"), ...(selectedYearId ? { academicYearId: selectedYearId } : {}), ...(selectedTermId ? { termId: selectedTermId } : {}) }),
          ]);
          const periods = periodRes.data || [];
          setAcademicPeriods(periods);
          if (!selectedYearId && periods[0]) setSelectedYearId(periods.find((period: Row) => period.isActive)?.id || periods[0].id);
          setTimetable(timeRes.data?.items || []);
          rememberPage("timetable", timeRes.data || {});
          setAttendance(attendanceRes.data?.items || []);
          setAttendanceSummary((attendanceRes.data?.summary as Record<string, number>) || {});
          setResults(resultRes.data?.items || []);
          rememberPage("attendance", attendanceRes.data || {});
          rememberPage("results", resultRes.data || {});
        } else {
          setAcademicPeriods([]); setTimetable([]); setAttendance([]); setAttendanceSummary({}); setResults([]);
        }
      } else {
        const [periodRes, timeRes, attendanceRes, resultRes] = await Promise.all([
          api.academic.periods(),
          api.academic.timetable(undefined, { ...pageParams("timetable"), ...(selectedYearId ? { academicYearId: selectedYearId } : {}), ...(selectedTermId ? { termId: selectedTermId } : {}) }),
          api.academic.attendance(undefined, { ...pageParams("attendance"), ...(selectedYearId ? { academicYearId: selectedYearId } : {}), ...(selectedTermId ? { termId: selectedTermId } : {}) }),
          api.academic.results(undefined, { ...pageParams("results"), ...(selectedYearId ? { academicYearId: selectedYearId } : {}), ...(selectedTermId ? { termId: selectedTermId } : {}) }),
        ]);
        const periods = periodRes.data || [];
        setAcademicPeriods(periods);
        if (!selectedYearId && periods[0]) setSelectedYearId(periods.find((period: Row) => period.isActive)?.id || periods[0].id);
        setTimetable(timeRes.data?.items || []);
        rememberPage("timetable", timeRes.data || {});
        setAttendance(attendanceRes.data?.items || []);
        setAttendanceSummary((attendanceRes.data?.summary as Record<string, number>) || {});
        setResults(resultRes.data?.items || []);
        rememberPage("attendance", attendanceRes.data || {});
        rememberPage("results", resultRes.data || {});
      }
    } catch {
      setError(labels.academicLoadError);
    } finally {
      setLoading(false);
    }
  }, [role, selectedYearId, selectedClassId, selectedSectionId, selectedTermId, selectedAssessmentId, linkedStudentId, childId, adminAttendanceFrom, adminAttendanceTo, pages, labels.academicLoadError]);

  useEffect(() => { void refresh(); }, [refresh]);

  const selectedClass = useMemo(() => (role === "teacher" ? teacherClasses : classes).find((row) => row.id === selectedClassId), [classes, teacherClasses, selectedClassId, role]);
  const sections: Row[] = selectedClass?.sections || [];
  const selectedSection = sections.find((section) => section.id === selectedSectionId) || sections[0];
  const terms = years.flatMap((year) => year.terms || []);
  const selectedSubjectAssignment = (selectedClass?.subjectAssignments || []).find((row: Row) => row.id === selectedSubjectId);
  const selectedAssessment = assessments.find((row) => row.id === selectedAssessmentId);
  const teacherRoster: Row[] = (selectedSection?.studentAssignments || []).map((row) => row.student).filter((s): s is Row => Boolean(s));
  const assessmentClass = teacherClasses.find((row) => row.id === selectedAssessment?.classId);
  const assessmentSections: Row[] = selectedAssessment?.sectionId ? (assessmentClass?.sections || []).filter((section: Row) => section.id === selectedAssessment.sectionId) : (assessmentClass?.sections || []);
  const assessmentRoster: Row[] = assessmentSections.flatMap((section: Row) => (section.studentAssignments || []).map((row) => row.student).filter((s): s is Row => Boolean(s)));
  const teacherTerms: Row[] = selectedClass?.academicYear?.terms || [];

  useEffect(() => {
    if (role !== "teacher" || !selectedAssessmentId) {
      setMarkCorrections([]);
      setCorrectionContext(null);
      setMarkHistoryLoading(false);
      return;
    }
    let active = true;
    setMarkHistoryLoading(true);
    void api.academic.assessmentCorrections(selectedAssessmentId, pageParams("markCorrections")).then((response) => {
      if (!active) return;
      setMarkCorrections(response.data?.items || []);
      setCorrectionContext((response.data?.assessment as Row | undefined) || null);
      rememberPage("markCorrections", response.data || {});
    }).catch(() => { if (active) setError(labels.academicLoadError); }).finally(() => { if (active) setMarkHistoryLoading(false); });
    return () => { active = false; };
  }, [role, selectedAssessmentId, pages.markCorrections?.page, pages.markCorrections?.pageSize, labels.academicLoadError]);

  useEffect(() => {
    if (role !== "admin" || !selectedAttendanceId) {
      setAttendanceCorrections([]);
      setAttendanceHistoryLoading(false);
      return;
    }
    let active = true;
    setAttendanceHistoryLoading(true);
    void api.academic.attendanceCorrections(selectedAttendanceId, pageParams("attendanceCorrections")).then((response) => {
      if (!active) return;
      setAttendanceCorrections(response.data?.items || []);
      setCorrectionContext((response.data?.record as Row | undefined) || null);
      rememberPage("attendanceCorrections", response.data || {});
    }).catch(() => { if (active) setError(labels.academicLoadError); }).finally(() => { if (active) setAttendanceHistoryLoading(false); });
    return () => { active = false; };
  }, [role, selectedAttendanceId, pages.attendanceCorrections?.page, pages.attendanceCorrections?.pageSize, labels.academicLoadError]);

  useEffect(() => {
    if (role !== "admin" || !selectedResultId) {
      setResultCorrections([]);
      setResultHistoryLoading(false);
      return;
    }
    let active = true;
    setResultHistoryLoading(true);
    void api.academic.resultCorrections(selectedResultId, pageParams("resultCorrections")).then((response) => {
      if (!active) return;
      setResultCorrections(response.data?.items || []);
      setCorrectionContext((response.data?.result as Row | undefined) || null);
      rememberPage("resultCorrections", response.data || {});
    }).catch(() => { if (active) setError(labels.academicLoadError); }).finally(() => { if (active) setResultHistoryLoading(false); });
    return () => { active = false; };
  }, [role, selectedResultId, pages.resultCorrections?.page, pages.resultCorrections?.pageSize, labels.academicLoadError]);

  async function save(action: () => Promise<unknown>) {
    setSaving(true); setError(""); setNotice("");
    try {
      await action();
      setNotice(labels.saved);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : labels.academicLoadError);
    } finally { setSaving(false); }
  }

  function select(label: string, value: string, onChange: (value: string) => void, options: Row[], placeholder: string, valueKey = "id", title: (row: Row) => string = (row) => row.name || row.title || "") {
    return <label className="block text-xs font-semibold text-slate-700">{label}<select aria-label={label} value={value} onChange={(event) => { const selected = event.target.value; resetPages(); if (label === labels.academicYear && onChange === setSelectedYearId) { setSelectedTermId(""); setSelectedClassId(""); setSelectedSectionId(""); setSelectedClassSubjectId(""); setSelectedSubjectId(""); } if (label === labels.className && onChange === setSelectedClassId) { setSelectedSectionId(""); setSelectedClassSubjectId(""); setSelectedSubjectId(""); } onChange(selected); }} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100"><option value="">{placeholder}</option>{options.map((row) => <option key={String(row[valueKey] ?? "")} value={String(row[valueKey] ?? "")}>{title(row)}</option>)}</select></label>;
  }
  function card(children: React.ReactNode, title: string, icon: React.ReactNode = <BookOpen className="h-4 w-4" />) {
    return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><h2 className="mb-4 flex items-center gap-2 text-sm font-black text-[#0d2b26]">{icon}{title}</h2>{children}</section>;
  }
  function actionButton(label: string, onClick?: () => void, disabled = false) {
    return <button type="submit" onClick={onClick} disabled={disabled || saving} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#0d5c4d] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#09483d] disabled:cursor-not-allowed disabled:opacity-50">{saving && <LoaderCircle className="h-4 w-4 animate-spin" />}{saving ? labels.working : label}</button>;
  }

  return (
    <div className={role === "parent" ? "w-full space-y-5" : "mx-auto w-full max-w-7xl space-y-5 px-3 py-5 sm:px-6 lg:px-8"}>
      {role !== "parent" && (
        <header className="flex flex-col gap-3 rounded-2xl bg-gradient-to-r from-[#0d5c4d] to-[#17856d] p-5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-100">{labels.canonicalTitle}</p><h1 className="mt-1 text-xl font-black sm:text-2xl">{role === "admin" ? labels.academicYear : role === "teacher" ? labels.attendance : labels.timetable}</h1></div>
          <button type="button" onClick={() => void refresh()} disabled={loading} aria-label={labels.academicRetry} className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-xl bg-white/15 px-3 text-xs font-bold text-white hover:bg-white/25 disabled:opacity-50 sm:self-auto"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />{labels.academicRetry}</button>
        </header>
      )}

      {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {notice && <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{notice}</div>}
      {loading ? <div className="flex min-h-40 items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white text-sm text-slate-500"><LoaderCircle className="h-5 w-5 animate-spin text-emerald-700" />{labels.academicLoading}</div> : null}

      {!loading && role === "admin" && <div className="grid gap-4 lg:grid-cols-2">
        {card(<form onSubmit={(event) => { event.preventDefault(); const f = new FormData(event.currentTarget); void save(() => api.academic.createYear({ name: String(f.get("name")), startDate: String(f.get("start")), endDate: String(f.get("end")), isActive: f.get("active") === "on" })); }} className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold text-slate-700">{labels.yearName}<input required name="name" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><label className="flex items-center gap-2 self-end pb-2 text-xs font-semibold text-slate-700"><input name="active" type="checkbox" className="h-4 w-4 accent-emerald-700" />{labels.activeYear}</label><label className="block text-xs font-semibold text-slate-700">{labels.startDate}<input required name="start" type="date" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><label className="block text-xs font-semibold text-slate-700">{labels.endDate}<input required name="end" type="date" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><div className="sm:col-span-2">{actionButton(labels.createYear)}</div></form>, labels.createYear, <CalendarDays className="h-4 w-4" />)}

        {card(<div className="space-y-3"><div className="max-w-sm">{select(labels.academicYear, selectedYearId, setSelectedYearId, years, labels.academicYear)}</div><form onSubmit={(event) => { event.preventDefault(); const f = new FormData(event.currentTarget); void save(() => api.academic.createTerm(selectedYearId, { name: String(f.get("name")), startDate: String(f.get("start")), endDate: String(f.get("end")) })); }} className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold text-slate-700">{labels.termName}<input required name="name" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><label className="block text-xs font-semibold text-slate-700">{labels.startDate}<input required name="start" type="date" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><label className="block text-xs font-semibold text-slate-700">{labels.endDate}<input required name="end" type="date" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><div className="self-end">{actionButton(labels.createTerm, undefined, !selectedYearId)}</div></form></div>, labels.term, <CalendarDays className="h-4 w-4" />)}

        {card(<div className="space-y-3"><form onSubmit={(event) => { event.preventDefault(); const f = new FormData(event.currentTarget); void save(() => api.academic.createClass({ academicYearId: selectedYearId, name: String(f.get("name")), gradeLevel: String(f.get("grade")) })); }} className="grid gap-3 sm:grid-cols-2">{select(labels.academicYear, selectedYearId, setSelectedYearId, years, labels.academicYear)}<label className="block text-xs font-semibold text-slate-700">{labels.className}<input required name="name" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><label className="block text-xs font-semibold text-slate-700">{labels.gradeLevel}<input required name="grade" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><div className="self-end">{actionButton(labels.createClass, undefined, !selectedYearId)}</div></form>{pagination("classes")}</div>, labels.createClass, <GraduationCap className="h-4 w-4" />)}

        {card(<div className="space-y-4"><form onSubmit={(event) => { event.preventDefault(); const f = new FormData(event.currentTarget); void save(() => api.academic.createSection(selectedClassId, String(f.get("name")))); }} className="grid gap-3 sm:grid-cols-2">{select(labels.className, selectedClassId, (value) => { setSelectedClassId(value); setSelectedSectionId(""); }, classes, labels.className, "id", (row) => `${row.gradeLevel} · ${row.name}`)}<label className="block text-xs font-semibold text-slate-700">{labels.sectionName}<input required name="name" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><div className="sm:col-span-2">{actionButton(labels.createSection, undefined, !selectedClassId)}</div></form>{pagination("classes")}<form onSubmit={(event) => { event.preventDefault(); const f = new FormData(event.currentTarget); void save(() => api.academic.createSubject({ code: String(f.get("code")), name: String(f.get("name")) })); }} className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2"><label className="block text-xs font-semibold text-slate-700">{labels.subjectCode}<input required name="code" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><label className="block text-xs font-semibold text-slate-700">{labels.subjectName}<input required name="name" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><div className="sm:col-span-2">{actionButton(labels.createSubject)}</div></form>{pagination("subjects")}</div>, labels.subject, <BookOpen className="h-4 w-4" />)}

        {card(<div className="space-y-4"><form onSubmit={(event) => { event.preventDefault(); void save(() => api.academic.assignSubject({ academicYearId: selectedYearId, classId: selectedClassId, subjectId: selectedSubjectId, teacherId: selectedTeacherId })); }} className="grid gap-3 sm:grid-cols-2">{select(labels.academicYear, selectedYearId, setSelectedYearId, years, labels.academicYear)}{select(labels.className, selectedClassId, setSelectedClassId, classes, labels.className, "id", (row) => `${row.gradeLevel} · ${row.name}`)}{select(labels.subject, selectedSubjectId, setSelectedSubjectId, subjects, labels.subject)}{select(labels.teacher, selectedTeacherId, setSelectedTeacherId, teachers, labels.teacher, "id", (row) => `${row.name} · ${row.code}`)}<div className="sm:col-span-2">{actionButton(labels.assignTeacher, undefined, !selectedYearId || !selectedClassId || !selectedSubjectId || !selectedTeacherId)}</div></form><form onSubmit={(event) => { event.preventDefault(); void save(() => api.academic.assignStudent({ studentId: selectedStudentId, academicYearId: selectedYearId, classId: selectedClassId, sectionId: selectedSectionId, startDate: today() })); }} className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">{select(labels.className, selectedClassId, setSelectedClassId, classes, labels.className, "id", (row) => `${row.gradeLevel} · ${row.name}`)}{select(labels.section, selectedSectionId, setSelectedSectionId, sections, labels.section)}{select(labels.student, selectedStudentId, setSelectedStudentId, students, labels.student, "id", (row) => `${row.name} · ${row.code}`)}<div className="self-end">{actionButton(labels.assignStudent, undefined, !selectedClassId || !selectedSectionId || !selectedStudentId || !selectedYearId)}</div></form></div>, labels.assignStudent, <Users className="h-4 w-4" />)}

        {card(<div className="space-y-3">{select(labels.term, selectedTermId, setSelectedTermId, terms, labels.term, "id", (row) => `${row.academicYear?.name || ""} · ${row.name}`)}{select(labels.section, selectedSectionId, setSelectedSectionId, classes.flatMap((row) => row.sections || []), labels.section, "id", (row) => row.name || "")}<div className="flex flex-wrap gap-2"><button type="button" onClick={() => void save(() => api.academic.generateResults(selectedTermId, selectedSectionId))} disabled={!selectedTermId || !selectedSectionId || saving} className="min-h-10 rounded-xl border border-emerald-800 px-4 text-xs font-bold text-emerald-900 hover:bg-emerald-50 disabled:opacity-50">{labels.generate}</button><button type="button" onClick={() => void save(() => api.academic.publishResults(selectedTermId, selectedSectionId))} disabled={!selectedTermId || !selectedSectionId || saving} className="min-h-10 rounded-xl bg-emerald-800 px-4 text-xs font-bold text-white hover:bg-emerald-900 disabled:opacity-50">{labels.publish}</button></div></div>, labels.assessmentResults, <CheckCircle2 className="h-4 w-4" />)}
        {card(<div className="space-y-3">{pagination("directory")}</div>, labels.directory, <Users className="h-4 w-4" />)}
      </div>}

      {!loading && role === "admin" && <div className="grid gap-4 lg:grid-cols-2">
        {card(<div className="space-y-4">
          <div className="space-y-2">{years.map((year) => <div key={year.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 p-3"><div><p className="text-xs font-bold">{year.name}</p><p className="text-[11px] text-slate-500">{new Date(year.startDate || 0).toLocaleDateString()} – {new Date(year.endDate || 0).toLocaleDateString()} · {year.isActive ? labels.activeStatus : labels.inactiveStatus}</p></div><button type="button" onClick={() => void save(() => api.academic.updateYear(year.id, { isActive: !year.isActive }))} className="min-h-9 rounded-lg border border-emerald-800 px-3 text-xs font-bold text-emerald-900">{year.isActive ? labels.makeInactive : labels.makeActive}</button></div>)}</div>{pagination("years")}
          <div className="border-t border-slate-100 pt-3">{terms.map((term) => <div key={term.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2"><span className="text-xs">{term.academicYear?.name} · {term.name} · {term.isActive ? labels.activeStatus : labels.inactiveStatus}</span><button type="button" onClick={() => void save(() => api.academic.updateTerm(term.id, { isActive: !term.isActive }))} className="min-h-9 rounded-lg border border-emerald-800 px-3 text-xs font-bold text-emerald-900">{term.isActive ? labels.makeInactive : labels.makeActive}</button></div>)}</div>
          <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">{select(labels.className, selectedClassId, (value) => { setSelectedClassId(value); setSelectedClassTeacherId(undefined); }, classes, labels.className, "id", (row) => `${row.gradeLevel} · ${row.name}`)}{select(labels.classTeacher, selectedClassTeacherId ?? selectedClass?.classTeacherId ?? "", setSelectedClassTeacherId, teachers, labels.classTeacher, "id", (row) => row.name || row.code || "")}<button type="button" onClick={() => void save(() => api.academic.updateClass(selectedClassId, { classTeacherId: (selectedClassTeacherId ?? selectedClass?.classTeacherId) || null }))} disabled={!selectedClassId || saving} className="min-h-10 rounded-xl bg-[#0d5c4d] px-4 text-xs font-bold text-white disabled:opacity-50">{labels.save}</button></div>
        </div>, labels.makeActive, <CalendarDays className="h-4 w-4" />)}
        {card(<div className="space-y-3">{classHistory.length === 0 ? <p className="text-xs text-slate-500">{labels.academicEmpty}</p> : <div className="max-h-96 space-y-2 overflow-auto">{classHistory.map((assignment) => <article key={assignment.id} className="rounded-xl border border-slate-100 p-3"><p className="text-xs font-bold">{assignment.student?.user?.firstName} {assignment.student?.user?.lastName}</p><p className="mt-1 text-[11px] text-slate-600">{assignment.academicYear?.name} · {assignment.schoolClass?.gradeLevel} · {assignment.schoolClass?.name} / {assignment.section?.name}</p><p className="mt-1 text-[10px] text-slate-500">{assignment.startDate ? new Date(assignment.startDate).toLocaleDateString() : ""} – {assignment.endDate ? new Date(assignment.endDate).toLocaleDateString() : labels.activeStatus}</p></article>)}</div>}{pagination("classHistory")}</div>, labels.academicHistory, <Users className="h-4 w-4" />)}
      </div>}

      {!loading && role === "admin" && <div className="grid gap-4 lg:grid-cols-2">
        {card(
          <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void save(() => api.academic.createTimetable({
              academicYearId: selectedYearId,
              termId: selectedTermId || undefined,
              classId: selectedClassId,
              sectionId: selectedSectionId,
              classSubjectId: selectedClassSubjectId,
              dayOfWeek: Number(form.get("day")),
              startMinute: Number(form.get("start")),
              endMinute: Number(form.get("end")),
              room: String(form.get("room") || ""),
              effectiveFrom: String(form.get("effectiveFrom") || "") || undefined,
              effectiveUntil: String(form.get("effectiveUntil") || "") || undefined,
            }));
          }} className="grid gap-3 sm:grid-cols-2">
            {select(labels.academicYear, selectedYearId, setSelectedYearId, years, labels.academicYear)}
            {select(labels.className, selectedClassId, setSelectedClassId, classes, labels.className, "id", (row) => `${row.gradeLevel} · ${row.name}`)}
            {select(labels.section, selectedSectionId, setSelectedSectionId, sections, labels.section)}
            {select(labels.subject, selectedClassSubjectId, setSelectedClassSubjectId, selectedClass?.subjectAssignments || [], labels.subject, "id", (row) => row.subject?.name || "")}
            <label className="block text-xs font-semibold text-slate-700">{labels.dayOfWeek}<input required name="day" type="number" min="0" max="6" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
            <label className="block text-xs font-semibold text-slate-700">{labels.startMinute}<input required name="start" type="number" min="0" max="1439" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
            <label className="block text-xs font-semibold text-slate-700">{labels.endMinute}<input required name="end" type="number" min="1" max="1440" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
            <label className="block text-xs font-semibold text-slate-700">{labels.room}<input name="room" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
            <label className="block text-xs font-semibold text-slate-700">{labels.startDate}<input name="effectiveFrom" type="date" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
            <label className="block text-xs font-semibold text-slate-700">{labels.endDate}<input name="effectiveUntil" type="date" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
            <div className="sm:col-span-2">{actionButton(labels.timetable, undefined, !selectedYearId || !selectedClassId || !selectedSectionId || !selectedClassSubjectId)}</div>
          </form>, labels.timetable, <CalendarDays className="h-4 w-4" />
        )}
        {card(
          <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            try {
              const bands = JSON.parse(String(form.get("bands")));
              void save(() => api.academic.gradingScale({ name: String(form.get("name")), bands }));
            } catch { setError(labels.academicLoadError); }
          }} className="grid gap-3">
            <label className="block text-xs font-semibold text-slate-700">{labels.gradingScale}<input required name="name" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
            <label className="block text-xs font-semibold text-slate-700">{labels.gradingBands}<textarea required name="bands" defaultValue={'[{"label":"A","minimumPercent":75,"maximumPercent":100},{"label":"B","minimumPercent":65,"maximumPercent":74.99},{"label":"C","minimumPercent":55,"maximumPercent":64.99},{"label":"S","minimumPercent":35,"maximumPercent":54.99},{"label":"F","minimumPercent":0,"maximumPercent":34.99}]'} className="mt-1 min-h-28 w-full rounded-xl border border-slate-200 p-3 font-mono text-[10px]" /></label>
            {actionButton(labels.gradingScale)}
          </form>, labels.gradingScale, <CheckCircle2 className="h-4 w-4" />
        )}
        {card(
          <form onSubmit={(event) => {
            event.preventDefault();
            void save(() => api.academic.enrollSubject({ studentId: selectedStudentId, classSubjectId: selectedClassSubjectId }));
          }} className="grid gap-3">
            {select(labels.className, selectedClassId, setSelectedClassId, classes, labels.className, "id", (row) => `${row.gradeLevel} · ${row.name}`)}
            {select(labels.subject, selectedClassSubjectId, setSelectedClassSubjectId, selectedClass?.subjectAssignments || [], labels.subject, "id", (row) => row.subject?.name || "")}
            {select(labels.student, selectedStudentId, setSelectedStudentId, students, labels.student, "id", (row) => `${row.name} · ${row.code}`)}
            {actionButton(labels.assignStudent, undefined, !selectedClassId || !selectedClassSubjectId || !selectedStudentId)}
          </form>, labels.assignStudent, <Users className="h-4 w-4" />
        )}
      </div>}

      {!loading && role === "admin" && <div className="grid gap-4 lg:grid-cols-2">
        {card(<div className="space-y-3">{adminTimetable.length === 0 ? <p className="text-xs text-slate-500">{labels.academicEmpty}</p> : <div className="max-h-[34rem] space-y-3 overflow-auto">{adminTimetable.map((entry) => <TimetableEntryEditor key={entry.id} entry={entry} years={years} initialClasses={classes} initialPage={pages.classes?.page || 1} initialPageSize={pages.classes?.pageSize || 25} initialTotal={pages.classes?.total || classes.length} directoryYearId={selectedYearId} labels={labels} saving={saving} onSave={(entryId, values) => void save(() => api.academic.updateTimetableEntry(entryId, values))} />)}</div>}{pagination("adminTimetable")}</div>, labels.timetable, <CalendarDays className="h-4 w-4" />)}
        {card(<div className="space-y-3"><div className="grid gap-2 sm:grid-cols-2"><label className="text-xs font-semibold">{labels.startDate}<input aria-label={labels.startDate} type="date" value={adminAttendanceFrom} onChange={(event) => { setAdminAttendanceFrom(event.target.value); changePage("adminAttendance", 1); }} className="mt-1 h-10 w-full rounded-lg border px-3 focus:outline-none focus:ring-2 focus:ring-emerald-500" /></label><label className="text-xs font-semibold">{labels.endDate}<input aria-label={labels.endDate} type="date" value={adminAttendanceTo} onChange={(event) => { setAdminAttendanceTo(event.target.value); changePage("adminAttendance", 1); }} className="mt-1 h-10 w-full rounded-lg border px-3 focus:outline-none focus:ring-2 focus:ring-emerald-500" /></label></div>{adminAttendance.length === 0 ? <p className="text-xs text-slate-500">{labels.academicEmpty}</p> : <div className="max-h-80 space-y-2 overflow-auto">{adminAttendance.map((record) => <button key={record.id} type="button" aria-pressed={selectedAttendanceId === record.id} onClick={() => { changePage("attendanceCorrections", 1); setSelectedAttendanceId(record.id); }} className={`w-full rounded-xl border p-3 text-left focus:outline-none focus:ring-2 focus:ring-emerald-500 ${selectedAttendanceId === record.id ? "border-emerald-700 bg-emerald-50" : "border-slate-100"}`}><span className="block text-xs font-bold">{record.student?.user?.firstName} {record.student?.user?.lastName} · {record.session?.schoolClass?.name} / {record.session?.section?.name}</span><span className="mt-1 block text-[10px] text-slate-500">{new Date(record.session?.attendanceDate || 0).toLocaleDateString()} · {labels.currentStatus}: {labels[record.status?.toLowerCase() as keyof typeof labels] || record.status} · {record.corrections?.length || 0}</span></button>)}</div>}{pagination("adminAttendance")}
          {selectedAttendanceId && <><form onSubmit={(event) => { event.preventDefault(); void save(() => api.academic.correctAttendance(selectedAttendanceId, { status: (new FormData(event.currentTarget).get("status") as "PRESENT" | "ABSENT" | "LATE" | "EXCUSED"), reason: attendanceCorrectionReason })); }} className="grid gap-3 border-t border-slate-100 pt-3"><label className="text-xs font-semibold">{labels.attendance}<select name="status" defaultValue={adminAttendance.find((row) => row.id === selectedAttendanceId)?.status} className="mt-1 h-10 w-full rounded-xl border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">{["PRESENT", "ABSENT", "LATE", "EXCUSED"].map((status) => <option key={status} value={status}>{labels[status.toLowerCase() as keyof typeof labels] || status}</option>)}</select></label><label className="text-xs font-semibold">{labels.correctionReason}<textarea required minLength={3} maxLength={500} value={attendanceCorrectionReason} onChange={(event) => setAttendanceCorrectionReason(event.target.value)} className="mt-1 min-h-20 w-full rounded-xl border p-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" /></label><button disabled={saving || !attendanceCorrectionReason.trim()} className="min-h-10 rounded-xl bg-[#0d5c4d] px-4 text-xs font-bold text-white disabled:opacity-50">{labels.applyCorrection}</button></form>
            <section aria-label={labels.correctionHistory} className="space-y-2 border-t border-slate-100 pt-3"><h3 className="text-xs font-bold">{labels.correctionHistory} · {correctionContext?.student?.user?.firstName} {correctionContext?.student?.user?.lastName} · {correctionContext?.session?.schoolClass?.name}/{correctionContext?.session?.section?.name}{correctionContext?.session?.classSubject?.subject?.name ? ` · ${correctionContext.session.classSubject.subject.name}` : ""}</h3><p className="text-[10px] text-slate-600">{labels.currentStatus}: {labels[correctionContext?.status?.toLowerCase() as keyof typeof labels] || correctionContext?.status}</p>{attendanceHistoryLoading ? <p className="text-xs text-slate-500">{labels.academicLoading}</p> : attendanceCorrections.length === 0 ? <p className="text-xs text-slate-500">{labels.noCorrections}</p> : attendanceCorrections.map((item) => <article key={item.id} className="rounded-lg border border-slate-100 p-2 text-[10px]"><p>{labels.beforeCorrection}: {labels[item.previousStatus?.toLowerCase() as keyof typeof labels] || item.previousStatus} → {labels.afterCorrection}: {labels[item.newStatus?.toLowerCase() as keyof typeof labels] || item.newStatus}</p><p className="mt-1">{labels.correctionReason}: {item.reason}</p><p className="mt-1 text-slate-500">{labels.correctedBy}: {item.changedBy ? `${item.changedBy.firstName} ${item.changedBy.lastName}` : labels.unknownActor} · {new Date(item.createdAt || 0).toLocaleString()}</p></article>)}{pagination("attendanceCorrections")}</section></>}
        </div>, labels.attendanceCorrections, <Users className="h-4 w-4" />)}
        {card(<div className="space-y-3">{select(labels.assessmentResults, selectedResultId, (value) => { setSelectedResultId(value); changePage("resultCorrections", 1); const result = adminResults.find((row) => row.id === value); setResultCorrectionValues(Object.fromEntries((result?.subjects || []).map((subject: Row) => [subject.classSubjectId, { marks: String(subject.totalMarks), max: String(subject.totalMaxMarks) }]))); }, adminResults, labels.assessmentResults, "id", (row) => `${row.student?.user?.firstName} ${row.student?.user?.lastName} · ${row.term?.name} · ${row.status}`)}{pagination("adminResults")}
          {selectedResultId && <><div className="rounded-lg bg-slate-50 p-2 text-xs"><p className="font-bold">{correctionContext?.student?.user?.firstName} {correctionContext?.student?.user?.lastName} · {correctionContext?.term?.academicYear?.name} · {correctionContext?.term?.name}</p><p>{correctionContext?.schoolClass?.gradeLevel} · {correctionContext?.schoolClass?.name} / {correctionContext?.section?.name} · {labels.currentStatus}: {correctionContext?.status ? (labels[String(correctionContext.status).toLowerCase() as keyof typeof labels] || correctionContext.status) : ""}</p></div><div className="max-h-64 space-y-2 overflow-auto">{(adminResults.find((row) => row.id === selectedResultId)?.subjects || []).map((subject: Row) => <label key={subject.id} className="grid grid-cols-[1fr_5rem_5rem] items-center gap-2 text-[10px] font-semibold">{subject.classSubject?.subject?.name}<input aria-label={`${subject.classSubject?.subject?.name} ${labels.subjectMarks}`} type="number" min="0" step="0.01" value={resultCorrectionValues[subject.classSubjectId || ""]?.marks ?? ""} onChange={(event) => setResultCorrectionValues((prior) => ({ ...prior, [subject.classSubjectId || ""]: { ...prior[subject.classSubjectId || ""], marks: event.target.value } }))} className="h-9 rounded-lg border px-2" /><input aria-label={`${subject.classSubject?.subject?.name} ${labels.maximumMarks}`} type="number" min="0.01" step="0.01" value={resultCorrectionValues[subject.classSubjectId || ""]?.max ?? ""} onChange={(event) => setResultCorrectionValues((prior) => ({ ...prior, [subject.classSubjectId || ""]: { ...prior[subject.classSubjectId || ""], max: event.target.value } }))} className="h-9 rounded-lg border px-2" /></label>)}</div><label className="text-xs font-semibold">{labels.correctionReason}<textarea required minLength={3} maxLength={500} value={resultCorrectionReason} onChange={(event) => setResultCorrectionReason(event.target.value)} className="mt-1 min-h-20 w-full rounded-xl border p-3 text-sm" /></label><button type="button" disabled={saving || !resultCorrectionReason.trim()} onClick={() => { const result = adminResults.find((row) => row.id === selectedResultId); void save(() => api.academic.correctResult(selectedResultId, { reason: resultCorrectionReason, subjects: (result?.subjects || []).map((subject: Row) => ({ classSubjectId: subject.classSubjectId || "", totalMarks: Number(resultCorrectionValues[subject.classSubjectId || ""]?.marks), totalMaxMarks: Number(resultCorrectionValues[subject.classSubjectId || ""]?.max) })) })); }} className="min-h-10 rounded-xl bg-[#0d5c4d] px-4 text-xs font-bold text-white disabled:opacity-50">{labels.correctMarks}</button><h3 className="pt-2 text-xs font-bold">{labels.correctionHistory}</h3>{resultHistoryLoading ? <p className="text-xs text-slate-500">{labels.academicLoading}</p> : resultCorrections.length === 0 ? <p className="text-xs text-slate-500">{labels.noCorrections}</p> : resultCorrections.map((correction) => <details key={correction.id} className="rounded-lg border border-slate-100 p-2 text-[10px]"><summary className="cursor-pointer">{new Date(correction.createdAt || 0).toLocaleString()} · {correction.reason}</summary><div className="mt-2 space-y-1"><p>{labels.correctedBy}: {correction.changedBy ? `${correction.changedBy.firstName} ${correction.changedBy.lastName}` : labels.unknownActor}</p><ResultSnapshot snapshot={correction.beforeSnapshot} subjects={correctionContext?.subjects || []} title={labels.beforeCorrection} labels={labels} /><ResultSnapshot snapshot={correction.afterSnapshot} subjects={correctionContext?.subjects || []} title={labels.afterCorrection} labels={labels} /></div></details>)}{pagination("resultCorrections")}</>}
        </div>, labels.resultCorrections, <CheckCircle2 className="h-4 w-4" />)}
      </div>}

      {!loading && role === "teacher" && <div className="grid gap-4 lg:grid-cols-2">
        {card(<div className="space-y-4">{select(labels.className, selectedClassId, setSelectedClassId, teacherClasses, labels.className, "id", (row) => `${row.gradeLevel} · ${row.name}`)}{select(labels.section, selectedSection?.id || "", setSelectedSectionId, sections, labels.section)}{select(labels.teacherSubjectAttendance, selectedClassSubjectId, setSelectedClassSubjectId, selectedClass?.subjectAssignments || [], labels.teacherSubjectAttendance, "id", (row) => row.subject?.name || "")}
          <label className="block text-xs font-semibold text-slate-700">{labels.attendanceDate}<input aria-label={labels.attendanceDate} type="date" value={attendanceDate} onChange={(event) => setAttendanceDate(event.target.value)} className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
          {teacherRoster.length === 0 ? <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">{labels.academicEmpty}</p> : <div className="max-h-80 space-y-2 overflow-auto">{teacherRoster.map((student: Row) => <div key={student.id} className="grid grid-cols-[1fr_9rem] items-center gap-3 rounded-xl border border-slate-100 p-2"><span className="text-xs font-semibold text-slate-800">{student.user?.firstName} {student.user?.lastName}</span><select aria-label={`${student.user?.firstName} ${student.user?.lastName}`} value={attendanceStatuses[student.id] || "PRESENT"} onChange={(event) => setAttendanceStatuses((previous) => ({ ...previous, [student.id]: event.target.value }))} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs"><option value="PRESENT">{labels.present}</option><option value="ABSENT">{labels.absent}</option><option value="LATE">{labels.late}</option><option value="EXCUSED">{labels.excused}</option></select></div>)}</div>}
          <button type="button" onClick={() => void save(() => api.academic.submitAttendance({ classId: selectedClassId, sectionId: selectedSection?.id, classSubjectId: selectedClassSubjectId || undefined, attendanceDate, records: teacherRoster.map((student: Row) => ({ studentId: student.id, status: (attendanceStatuses[student.id] || "PRESENT") as "PRESENT" | "ABSENT" | "LATE" | "EXCUSED" })) }))} disabled={!selectedClassId || !selectedSection?.id || teacherRoster.length === 0 || saving} className="min-h-10 rounded-xl bg-[#0d5c4d] px-4 text-xs font-bold text-white disabled:opacity-50">{labels.submitAttendance}</button></div>, labels.attendance, <Users className="h-4 w-4" />)}
        {card(<div className="space-y-4"><form onSubmit={(event) => { event.preventDefault(); const f = new FormData(event.currentTarget); const scheduledValue = String(f.get("scheduledAt") || ""); void save(() => api.academic.createAssessment({ termId: selectedTermId, classId: selectedClassId, classSubjectId: selectedSubjectId, title: String(f.get("title")), assessmentType: String(f.get("type")), maxMarks: Number(f.get("maximum")), scheduledAt: scheduledValue ? new Date(scheduledValue).toISOString() : undefined })); }} className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold text-slate-700">{labels.className}<select required value={selectedClassId} onChange={(event) => { setSelectedClassId(event.target.value); setSelectedSubjectId(""); }} className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm">{teacherClasses.map((row) => <option key={row.id} value={row.id}>{row.gradeLevel} · {row.name}</option>)}</select></label>{select(labels.term, selectedTermId, setSelectedTermId, teacherTerms, labels.term)}{select(labels.subject, selectedSubjectId, setSelectedSubjectId, selectedClass?.subjectAssignments || [], labels.subject, "id", (row) => row.subject?.name || "") }<label className="block text-xs font-semibold text-slate-700">{labels.assessmentTitle}<input required name="title" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><label className="block text-xs font-semibold text-slate-700">{labels.assessmentType}<input required name="type" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><label className="block text-xs font-semibold text-slate-700">{labels.maximumMarks}<input required name="maximum" min="0.01" step="0.01" type="number" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><label className="block text-xs font-semibold text-slate-700">{labels.assessmentDateTime}<input name="scheduledAt" type="datetime-local" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label><div className="sm:col-span-2">{actionButton(labels.createAssessment, undefined, !selectedClassId || !selectedSubjectId || !selectedTermId)}</div></form><div className="space-y-3 border-t border-slate-100 pt-4">{select(labels.selectAssessment, selectedAssessmentId, setSelectedAssessmentId, assessments, labels.selectAssessment, "id", (row) => `${row.title} · ${row.schoolClass?.name}`)}{selectedAssessment && assessmentRoster.length > 0 && <div className="max-h-64 space-y-2 overflow-auto">{assessmentRoster.map((student: Row) => <label key={student.id} className="grid grid-cols-[1fr_7rem] items-center gap-3 rounded-xl border border-slate-100 p-2 text-xs font-semibold text-slate-800">{student.user?.firstName} {student.user?.lastName}<input aria-label={`${student.user?.firstName} ${student.user?.lastName} ${labels.maximumMarks}`} type="number" min="0" max={selectedAssessment.maxMarks} step="0.01" value={markValues[student.id] ?? ""} onChange={(event) => setMarkValues((previous) => ({ ...previous, [student.id]: event.target.value }))} className="h-9 rounded-lg border border-slate-200 px-2 text-xs" /></label>)}</div>}
          {["PUBLISHED", "COMPLETED"].includes(selectedAssessment?.status || "") && <label className="block text-xs font-semibold">{labels.correctionReason}<textarea required value={markCorrectionReason} onChange={(event) => setMarkCorrectionReason(event.target.value)} className="mt-1 min-h-20 w-full rounded-xl border p-3 text-sm" /></label>}
          <div className="flex flex-wrap gap-2"><button type="button" onClick={() => { const changedMarks = assessmentRoster.filter((student: Row) => markValues[student.id] !== undefined && markValues[student.id] !== "").map((student: Row) => ({ studentId: student.id, marks: Number(markValues[student.id]) })); void save(() => ["PUBLISHED", "COMPLETED"].includes(selectedAssessment?.status || "") ? api.academic.correctAssessmentMarks(selectedAssessmentId, changedMarks, markCorrectionReason) : api.academic.markAssessment(selectedAssessmentId, changedMarks)); }} disabled={!selectedAssessmentId || !assessmentRoster.length || saving || (["PUBLISHED", "COMPLETED"].includes(selectedAssessment?.status || "") && !markCorrectionReason.trim())} className="min-h-10 rounded-xl border border-emerald-800 px-4 text-xs font-bold text-emerald-900 hover:bg-emerald-50 disabled:opacity-50">{["PUBLISHED", "COMPLETED"].includes(selectedAssessment?.status || "") ? labels.correctMarks : labels.saveMarks}</button><button type="button" onClick={() => void save(() => api.academic.publishAssessment(selectedAssessmentId))} disabled={!selectedAssessmentId || ["PUBLISHED", "COMPLETED"].includes(selectedAssessment?.status || "") || saving} className="min-h-10 rounded-xl bg-emerald-800 px-4 text-xs font-bold text-white disabled:opacity-50">{labels.publish}</button></div></div></div>, labels.assessmentResults, <CheckCircle2 className="h-4 w-4" />)}
        {card(<div className="space-y-4">{pagination("teacherClasses")}{pagination("assessments")}{!selectedAssessment ? <p className="text-xs text-slate-500">{labels.academicEmpty}</p> : <>
          <div className="rounded-lg bg-slate-50 p-3 text-xs"><p className="font-bold">{selectedAssessment.schoolClass?.gradeLevel} · {selectedAssessment.schoolClass?.name} / {selectedAssessment.section?.name || labels.noSection}</p><p>{selectedAssessment.classSubject?.subject?.name} · {selectedAssessment.term?.academicYear?.name} · {selectedAssessment.term?.name}</p><p>{labels.currentStatus}: {labels[String(selectedAssessment.status).toLowerCase() as keyof typeof labels] || selectedAssessment.status}</p></div>
          <form key={selectedAssessment.id} onSubmit={(event) => { event.preventDefault(); const f = new FormData(event.currentTarget); const scheduledValue = String(f.get("scheduledAt") || ""); void save(() => api.academic.updateAssessment(selectedAssessment.id, { title: String(f.get("title")), assessmentType: String(f.get("type")), maxMarks: Number(f.get("maximum")), scheduledAt: scheduledValue ? new Date(scheduledValue).toISOString() : null })); }} className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold">{labels.assessmentTitle}<input name="title" aria-label={labels.assessmentTitle} required maxLength={120} defaultValue={selectedAssessment.title} disabled={!['DRAFT', 'SCHEDULED'].includes(selectedAssessment.status || "")} className="mt-1 h-10 w-full rounded-lg border px-3 text-sm disabled:bg-slate-100" /></label>
            <label className="text-xs font-semibold">{labels.assessmentType}<input name="type" aria-label={labels.assessmentType} required maxLength={40} defaultValue={selectedAssessment.assessmentType} disabled={!['DRAFT', 'SCHEDULED'].includes(selectedAssessment.status || "")} className="mt-1 h-10 w-full rounded-lg border px-3 text-sm disabled:bg-slate-100" /></label>
            <label className="text-xs font-semibold">{labels.maximumMarks}<input name="maximum" aria-label={labels.maximumMarks} type="number" min="0.01" max="100000" step="0.01" required defaultValue={selectedAssessment.maxMarks} disabled={!['DRAFT', 'SCHEDULED'].includes(selectedAssessment.status || "")} className="mt-1 h-10 w-full rounded-lg border px-3 text-sm disabled:bg-slate-100" /></label>
            <label className="text-xs font-semibold">{labels.assessmentDateTime}<input name="scheduledAt" aria-label={labels.assessmentDateTime} type="datetime-local" defaultValue={dateTimeInput(selectedAssessment.scheduledAt)} disabled={!['DRAFT', 'SCHEDULED'].includes(selectedAssessment.status || "")} className="mt-1 h-10 w-full rounded-lg border px-3 text-sm disabled:bg-slate-100" /></label>
            {!['DRAFT', 'SCHEDULED'].includes(selectedAssessment.status || "") ? <p className="text-xs text-amber-800 sm:col-span-2">{labels.rescheduleNotAllowed}</p> : <button disabled={saving} className="min-h-10 rounded-xl bg-[#0d5c4d] px-4 text-xs font-bold text-white disabled:opacity-50 sm:col-span-2">{labels.saveSchedule}</button>}
          </form>
          <section aria-label={labels.correctionHistory} className="space-y-2 border-t border-slate-100 pt-3"><h3 className="text-xs font-bold">{labels.markCorrectionHistory}</h3>{markHistoryLoading ? <p className="text-xs text-slate-500">{labels.academicLoading}</p> : markCorrections.length === 0 ? <p className="text-xs text-slate-500">{labels.noCorrections}</p> : markCorrections.map((item) => <article key={item.id} className="rounded-lg border border-slate-100 p-2 text-[10px]"><p className="font-semibold">{item.assessmentMark?.student?.user?.firstName} {item.assessmentMark?.student?.user?.lastName} · {selectedAssessment.classSubject?.subject?.name}</p><p>{labels.beforeCorrection}: {item.previousMarks} → {labels.afterCorrection}: {item.newMarks}</p><p>{labels.correctionReason}: {item.reason}</p><p className="text-slate-500">{labels.correctedBy}: {item.changedBy ? `${item.changedBy.firstName} ${item.changedBy.lastName}` : labels.unknownActor} · {new Date(item.createdAt || 0).toLocaleString()}</p></article>)}{pagination("markCorrections")}</section>
        </>}</div>, labels.historyNavigation, <CheckCircle2 className="h-4 w-4" />)}
      </div>}

      {!loading && role === "parent" && !linkedStudentId && children.length === 0 && <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{labels.noChild}</p>}
      {!loading && (role === "student" || role === "parent") && (role !== "parent" || Boolean(linkedStudentId) || children.length > 0) && <>
        {role === "parent" && !linkedStudentId && <div className="max-w-md">{select(labels.student, childId, (value) => { resetPages(); setChildId(value); setSelectedYearId(""); setSelectedTermId(""); }, children, labels.student, "id", (row) => `${row.name} · ${row.grade || ""}`)}</div>}
        {role !== "parent" && (
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2">
            {select(labels.academicYear, selectedYearId, (value) => { setSelectedYearId(value); setSelectedTermId(""); }, academicPeriods, labels.allPeriods)}
            {select(labels.term, selectedTermId, setSelectedTermId, academicPeriods.find((period) => period.id === selectedYearId)?.terms || [], labels.allTerms)}
          </div>
        )}
        <div className="grid gap-4 lg:grid-cols-3">
          {card(timetable.length === 0 ? <p className="text-xs text-slate-500">{labels.academicEmpty}</p> : <div className="space-y-2">{timetable.map((entry) => <article key={entry.id} className="rounded-xl border border-slate-100 p-3"><h3 className="text-xs font-bold text-slate-900">{entry.classSubject?.subject?.name} · {entry.schoolClass?.name} / {entry.section?.name}</h3><p className="text-[10px] font-semibold">{entry.isActive ? labels.activeStatus : labels.inactiveStatus}</p><p className="mt-1 text-[11px] text-slate-500">{[new Date(2026, 0, 4 + (entry.dayOfWeek ?? 0)).toLocaleDateString(undefined, { weekday: "long" }), `${String(Math.floor((entry.startMinute ?? 0) / 60)).padStart(2, "0")}:${String((entry.startMinute ?? 0) % 60).padStart(2, "0")}`, `${String(Math.floor((entry.endMinute ?? 0) / 60)).padStart(2, "0")}:${String((entry.endMinute ?? 0) % 60).padStart(2, "0")}`, entry.room].filter(Boolean).join(" · ")}</p></article>)}</div>, labels.timetable, <CalendarDays className="h-4 w-4" />)}
          {card(<div className="space-y-3">{Object.entries(attendanceSummary).length > 0 && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{["PRESENT", "ABSENT", "LATE", "EXCUSED"].map((status) => <div key={status} className="rounded-lg bg-slate-50 p-2 text-center"><p className="text-[10px] font-semibold text-slate-500">{labels[status.toLowerCase() as keyof typeof labels]}</p><p className="text-sm font-black text-[#0d5c4d]">{attendanceSummary[status] || 0}</p></div>)}</div>}{attendance.length === 0 ? <p className="text-xs text-slate-500">{labels.academicEmpty}</p> : <div className="max-h-80 space-y-2 overflow-auto">{attendance.map((record) => <article key={record.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 p-3"><div><p className="text-xs font-bold text-slate-900">{record.session?.schoolClass?.name} · {record.session?.section?.name}{record.session?.classSubject?.subject?.name ? ` · ${record.session.classSubject.subject.name}` : ""}</p><p className="mt-1 text-[11px] text-slate-500">{new Date(record.session?.attendanceDate || 0).toLocaleDateString()}</p></div><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-800">{labels[record.status?.toLowerCase() as keyof typeof labels] || record.status}</span></article>)}</div>}</div>, labels.attendanceSummary, <Users className="h-4 w-4" />)}
          {card(results.length === 0 ? <p className="text-xs text-slate-500">{labels.academicEmpty}</p> : <div className="space-y-3">{results.map((result) => <article key={result.id} className="rounded-xl border border-slate-100 p-3"><div className="flex items-start justify-between gap-3"><div><h3 className="text-xs font-bold text-slate-900">{result.term?.academicYear?.name} · {result.term?.name}</h3><p className="mt-1 text-[11px] text-slate-500">{result.schoolClass?.gradeLevel} · {result.schoolClass?.name} / {result.section?.name}</p></div><span className="shrink-0 text-sm font-black text-emerald-800">{result.averagePercent}%</span></div><div className="mt-3 space-y-1">{result.subjects?.map((subject: Row) => <div key={subject.id} className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px]"><span className="font-semibold">{subject.classSubject?.subject?.name}</span><span>{subject.totalMarks} / {subject.totalMaxMarks} · {subject.grade || `${subject.averagePercent}%`}</span></div>)}</div></article>)}</div>, labels.assessmentResults, <GraduationCap className="h-4 w-4" />)}
          {card(<div className="space-y-3">{pagination("timetable")}{pagination("attendance")}{pagination("results")}</div>, labels.historyNavigation, <CalendarDays className="h-4 w-4" />)}
        </div>
      </>}
    </div>
  );
}
