"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  HelpCircle,
  Plus,
  Trash2,
  CheckCircle2,
  Clock,
  BookOpen,
  AlertCircle,
  Save,
  Copy
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Course, Quiz, QuizQuestion, QuizQuestionType } from "@/types/lms";
import { useApp } from "@/context/AppContext";
import { CustomSelect } from "@/components/ui/custom-select";

interface QuizBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  quizToEdit?: Quiz | null;
  courses: Course[];
  onSave: (quizData: Partial<Quiz>) => void;
}

const toDatetimeLocalValue = (val?: string | null): string => {
  if (!val) return "";
  const trimmed = val.trim();
  if (trimmed.includes("T")) return trimmed.slice(0, 16);
  if (trimmed.includes(" ")) return trimmed.replace(" ", "T").slice(0, 16);
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed}T23:59`;
  try {
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      const hours = String(d.getHours()).padStart(2, "0");
      const minutes = String(d.getMinutes()).padStart(2, "0");
      return `${year}-${month}-${day}T${hours}:${minutes}`;
    }
  } catch { }
  return trimmed;
};

const DEFAULT_NEW_QUESTION: QuizQuestion = {
  id: "q_new_1",
  questionText: "",
  type: "mcq",
  options: ["", "", "", "", ""],
  correctAnswer: 0,
  explanation: "",
  marks: 10
};

export function QuizBuilderModal({
  isOpen,
  onClose,
  quizToEdit,
  courses,
  onSave
}: QuizBuilderModalProps) {
  const { loadCourseSyllabus } = useApp();
  const isEditing = Boolean(quizToEdit);

  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState("");
  const [subjectName, setSubjectName] = useState(courses[0]?.title || "");
  const [topicName, setTopicName] = useState("");
  const [customTopic, setCustomTopic] = useState("");
  const [instructions, setInstructions] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [allowRetake, setAllowRetake] = useState(false);
  const [dueDate, setDueDate] = useState(() =>
    new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
  );
  const [status, setStatus] = useState<"draft" | "published">("published");
  const [questions, setQuestions] = useState<QuizQuestion[]>(() => [
    { ...DEFAULT_NEW_QUESTION, id: `q_${Date.now()}_1` }
  ]);
  const [activeQuestionIdx, setActiveQuestionIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const coursesRef = useRef(courses);

  const selectedCourse = useMemo(() => {
    return courses.find((c) => c.id === courseId) || courses[0];
  }, [courses, courseId]);

  // Hydrate course syllabus on demand so topic selector works without list payload bloat
  useEffect(() => {
    if (isOpen && selectedCourse && !selectedCourse.syllabusLoaded && !selectedCourse.id.startsWith("crs_")) {
      void loadCourseSyllabus(selectedCourse.id);
    }
  }, [isOpen, selectedCourse, loadCourseSyllabus]);

  const quizAvailableTopics = useMemo(() => {
    if (!selectedCourse?.units || selectedCourse.units.length === 0) return [];
    return selectedCourse.units.flatMap((u) =>
      u.topics.map((t) => `${u.title} • ${t.title}`)
    );
  }, [selectedCourse]);

  useEffect(() => {
    coursesRef.current = courses;
  }, [courses]);

  // Populate form if editing
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    Promise.resolve().then(() => {
      if (cancelled) return;

      if (quizToEdit) {
        setTitle(quizToEdit.title);
        setCourseId(quizToEdit.courseId);
        setSubjectName(quizToEdit.subjectName);
        setTopicName(quizToEdit.topicName || "");
        setCustomTopic("");
        setInstructions(quizToEdit.instructions);
        setDurationMinutes(quizToEdit.durationMinutes);
        setAllowRetake(Boolean(quizToEdit.allowRetake));
        setDueDate(quizToEdit.dueDate);
        setStatus(quizToEdit.status);
        setQuestions(
          quizToEdit.questions.length > 0
            ? quizToEdit.questions.map((q) => ({
              ...q,
              options: q.options || ["", "", "", ""]
            }))
            : [{ ...DEFAULT_NEW_QUESTION, id: `q_${Date.now()}_1` }]
        );
        setActiveQuestionIdx(0);
      } else {
        // Defaults for new quiz
        const defaultCourse = coursesRef.current[0];
        setTitle("");
        setCourseId(defaultCourse?.id || "");
        setSubjectName(defaultCourse?.title || "");
        setTopicName("");
        setCustomTopic("");
        setInstructions("All questions are mandatory. Please read each question carefully.");
        setDurationMinutes(15);
        setAllowRetake(false);
        setDueDate(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]);
        setStatus("published");
        setQuestions([
          { ...DEFAULT_NEW_QUESTION, id: `q_${Date.now()}_1` }
        ]);
        setActiveQuestionIdx(0);
      }
      setErrorMsg(null);
    });

    return () => {
      cancelled = true;
    };
  }, [quizToEdit, isOpen]);

  const totalCalculatedMarks = questions.reduce(
    (sum, q) => sum + (Number(q.marks) || 10),
    0
  );

  // Update question field
  const handleUpdateCurrentQuestion = <K extends keyof QuizQuestion>(
    field: K,
    value: QuizQuestion[K]
  ) => {
    setQuestions((prev) =>
      prev.map((q, idx) => {
        if (idx !== activeQuestionIdx) return q;
        return { ...q, [field]: value };
      })
    );
  };

  // Update specific option text
  const handleOptionChange = (optionIdx: number, val: string) => {
    setQuestions((prev) =>
      prev.map((q, idx) => {
        if (idx !== activeQuestionIdx) return q;
        const newOptions = [...(q.options || ["", "", "", "", ""])];
        newOptions[optionIdx] = val;
        return { ...q, options: newOptions };
      })
    );
  };

  // Add a new option to current question (up to 6 choices, supports 5 answers for A/L)
  const handleAddOptionToCurrentQuestion = () => {
    setQuestions((prev) =>
      prev.map((q, idx) => {
        if (idx !== activeQuestionIdx) return q;
        const currentOpts = q.options || [];
        if (currentOpts.length >= 6) return q;
        const nextLetter = String.fromCharCode(65 + currentOpts.length);
        const newOptions = [...currentOpts, `Option ${nextLetter}`];
        return { ...q, options: newOptions };
      })
    );
  };

  // Remove an option from current question (minimum 2 choices)
  const handleRemoveOptionFromCurrentQuestion = (optionIdxToRemove: number) => {
    setQuestions((prev) =>
      prev.map((q, idx) => {
        if (idx !== activeQuestionIdx) return q;
        const currentOpts = q.options || [];
        if (currentOpts.length <= 2) return q;
        const newOptions = currentOpts.filter((_, i) => i !== optionIdxToRemove);

        let newCorrectAnswer = q.correctAnswer;
        if (q.type === "mcq") {
          const currentCorrect = Number(q.correctAnswer);
          if (currentCorrect === optionIdxToRemove) {
            newCorrectAnswer = 0;
          } else if (currentCorrect > optionIdxToRemove) {
            newCorrectAnswer = currentCorrect - 1;
          }
        } else if (q.type === "multi_select") {
          const arr = Array.isArray(q.correctAnswer) ? q.correctAnswer.map(Number) : [];
          newCorrectAnswer = arr
            .filter((i) => i !== optionIdxToRemove)
            .map((i) => (i > optionIdxToRemove ? i - 1 : i));
        }

        return { ...q, options: newOptions, correctAnswer: newCorrectAnswer };
      })
    );
  };

  // Add new question
  const handleAddQuestion = () => {
    const newQ: QuizQuestion = {
      id: `q_${Date.now()}_${questions.length + 1}`,
      questionText: "",
      type: "mcq",
      options: ["Option A", "Option B", "Option C", "Option D", "Option E"],
      correctAnswer: 0,
      explanation: "",
      marks: 10
    };
    setQuestions((prev) => [...prev, newQ]);
    setActiveQuestionIdx(questions.length);
  };

  // Duplicate current question
  const handleDuplicateQuestion = () => {
    const currentQ = questions[activeQuestionIdx];
    if (!currentQ) return;
    const duplicated: QuizQuestion = {
      ...currentQ,
      id: `q_${Date.now()}_dup`,
      questionText: `${currentQ.questionText} (Copy)`
    };
    const newQuestions = [...questions];
    newQuestions.splice(activeQuestionIdx + 1, 0, duplicated);
    setQuestions(newQuestions);
    setActiveQuestionIdx(activeQuestionIdx + 1);
  };

  // Remove question
  const handleRemoveQuestion = (idxToRemove: number) => {
    if (questions.length <= 1) {
      setErrorMsg("A quiz must have at least one question.");
      return;
    }
    const newQuestions = questions.filter((_, idx) => idx !== idxToRemove);
    setQuestions(newQuestions);
    if (activeQuestionIdx >= newQuestions.length) {
      setActiveQuestionIdx(Math.max(0, newQuestions.length - 1));
    }
  };

  // Form submit validation
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!title.trim()) {
      setErrorMsg("Please enter a Quiz Title.");
      return;
    }

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.questionText.trim()) {
        setErrorMsg(`Question ${i + 1} has an empty question statement.`);
        setActiveQuestionIdx(i);
        return;
      }
      if (q.type === "mcq" || q.type === "multi_select") {
        const emptyOpt = q.options?.some((opt) => !opt.trim());
        if (emptyOpt) {
          setErrorMsg(`Question ${i + 1} has empty choice options. Please fill all options.`);
          setActiveQuestionIdx(i);
          return;
        }
        if (q.type === "multi_select" && (!Array.isArray(q.correctAnswer) || q.correctAnswer.length === 0)) {
          setErrorMsg(`Question ${i + 1} must have at least one correct choice checked.`);
          setActiveQuestionIdx(i);
          return;
        }
      } else if (q.type === "short_answer" || q.type === "numerical") {
        if (!String(q.correctAnswer || "").trim()) {
          setErrorMsg(`Question ${i + 1} requires an expected correct answer key.`);
          setActiveQuestionIdx(i);
          return;
        }
      }
    }

    const finalTopic = topicName === "__custom__" ? customTopic || "General Topic" : topicName;

    const payload: Partial<Quiz> = {
      title: title.trim(),
      courseId: courseId || courses[0]?.id || "",
      subjectName: subjectName || courses.find((c) => c.id === courseId)?.title || "General",
      topicName: finalTopic,
      instructions: instructions.trim() || "Follow exam instructions.",
      durationMinutes: Number(durationMinutes) || 15,
      allowRetake: Boolean(allowRetake),
      dueDate: dueDate || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
      status: status,
      totalQuestions: questions.length,
      totalMarks: totalCalculatedMarks,
      questions: questions.map((q, idx) => ({
        ...q,
        // Map numerical -> short_answer so backend/api.ts never corrupts it into an optionless MCQ (CRIT-16)
        type: q.type === "numerical" ? "short_answer" : q.type,
        id: q.id || `q_${Date.now()}_${idx + 1}`,
        marks: Number(q.marks) || 10
      }))
    };

    onSave(payload);
    onClose();
  };

  const currentQ = questions[activeQuestionIdx] || questions[0];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div>
          <h2 className="text-base sm:text-lg font-black text-foreground">
            {isEditing ? "Edit MCQ Quiz & Questions" : "Interactive MCQ Quiz Builder"}
          </h2>
          <p className="text-xs text-slate-500 font-normal mt-0.5">
            Construct timed quizzes with instant auto-grading.
          </p>
        </div>
      }
      size="xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Error Banner */}
        {errorMsg && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold animate-in fade-in">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* SECTION 1: QUIZ METADATA */}
        <div className="p-4 rounded-2xl bg-white border border-border space-y-4 shadow-2xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Quiz Title <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Speed Quiz: Quadratic Discriminant & Root Theorems"
                className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary font-semibold text-slate-800"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">Course / Subject</label>
              <CustomSelect
                value={courseId}
                onChange={(e) => {
                  setCourseId(e.target.value);
                  const found = courses.find((c) => c.id === e.target.value);
                  if (found) setSubjectName(found.title);
                }}
                className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary bg-white text-slate-800 font-semibold"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </CustomSelect>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
              Syllabus Unit / Topic
            </label>
            {quizAvailableTopics.length > 0 ? (
              <div className="space-y-1.5">
                <CustomSelect
                  value={topicName}
                  onChange={(e) => setTopicName(e.target.value)}
                  className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary bg-white text-slate-800 font-semibold"
                >
                  <option value="">🎯 General Course Quiz (All Units)</option>
                  {quizAvailableTopics.map((topStr) => (
                    <option key={topStr} value={topStr}>
                      {topStr}
                    </option>
                  ))}
                  <option value="__custom__">✍️ Other / Custom Topic...</option>
                </CustomSelect>
                {topicName === "__custom__" && (
                  <input
                    type="text"
                    required
                    placeholder="Type custom unit / topic name..."
                    value={customTopic}
                    onChange={(e) => setCustomTopic(e.target.value)}
                    className="w-full text-xs p-2 rounded-xl bg-amber-50/50 border border-amber-300 text-slate-900"
                  />
                )}
              </div>
            ) : (
              <input
                type="text"
                value={topicName}
                onChange={(e) => setTopicName(e.target.value)}
                placeholder="e.g. Unit 1: Quadratic Functions"
                className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary font-semibold text-slate-800"
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-primary" /> Time Limit (Minutes)
              </label>
              <input
                type="number"
                min={1}
                max={180}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Math.max(1, Number(e.target.value)))}
                className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary font-mono text-slate-800"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">Submission Due Date &amp; Time</label>
              <input
                type="datetime-local"
                value={toDatetimeLocalValue(dueDate)}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary font-mono text-slate-800 bg-white cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">Student Retake Policy</label>
              <CustomSelect
                value={allowRetake ? "allowed" : "disallowed"}
                onChange={(e) => setAllowRetake(e.target.value === "allowed")}
                className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary bg-white text-slate-800 font-semibold"
              >
                <option value="disallowed">🔒 Single Attempt Only</option>
                <option value="allowed">🔄 Allow Student Retakes</option>
              </CustomSelect>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">Status</label>
              <CustomSelect
                value={status}
                onChange={(e) => setStatus(e.target.value as "draft" | "published")}
                className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary bg-white text-slate-800 font-semibold"
              >
                <option value="published">🟢 Published (Live for Students)</option>
                <option value="draft">🟡 Draft (Hidden from Students)</option>
              </CustomSelect>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700">Exam Instructions & Rules</label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="e.g. 15-minute speed evaluation. 3 Questions covering Δ rules and real-valued polynomials."
              className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary text-slate-800"
            />
          </div>
        </div>

        {/* SECTION 2: QUESTIONS BUILDER TABS */}
        <div className="p-4 rounded-2xl bg-white border border-border space-y-4 shadow-2xs">
          <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full">
              {questions.map((q, idx) => (
                <button
                  key={q.id || idx}
                  type="button"
                  onClick={() => setActiveQuestionIdx(idx)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${activeQuestionIdx === idx
                    ? "bg-primary text-white shadow-xs"
                    : "bg-background text-slate-600 hover:bg-slate-200 border border-slate-200"
                    }`}
                >
                  <span>Q{idx + 1}</span>
                  <span className="text-[10px] opacity-80">({q.marks}m)</span>
                </button>
              ))}
            </div>

            <Button
              type="button"
              size="sm"
              onClick={handleAddQuestion}
              className="bg-primary-soft text-primary hover:bg-primary-soft-border border border-primary-soft-border font-bold text-xs gap-1 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Add Question
            </Button>
          </div>

          {/* ACTIVE QUESTION EDITOR CARD */}
          {currentQ && (
            <div className="space-y-4 pt-1">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto min-w-0">
                  <span className="w-fit whitespace-nowrap shrink-0 text-xs font-black text-primary bg-primary-soft px-2.5 py-1 rounded-full">
                    Question {activeQuestionIdx + 1} of {questions.length}
                  </span>

                  {/* Question Type */}
                  <CustomSelect
                    value={currentQ.type}
                    onChange={(e) => {
                      const nextType = e.target.value as QuizQuestionType;
                      handleUpdateCurrentQuestion("type", nextType);
                      if (nextType === "true_false") {
                        handleUpdateCurrentQuestion("options", ["True", "False"]);
                        handleUpdateCurrentQuestion("correctAnswer", 0);
                      } else if (nextType === "multi_select") {
                        handleUpdateCurrentQuestion(
                          "options",
                          currentQ.options && currentQ.options.length >= 2
                            ? currentQ.options
                            : ["Option A", "Option B", "Option C", "Option D", "Option E"]
                        );
                        handleUpdateCurrentQuestion("correctAnswer", [0]);
                      } else if (nextType === "short_answer") {
                        handleUpdateCurrentQuestion("options", undefined);
                        handleUpdateCurrentQuestion("correctAnswer", "quadratic");
                      } else if (nextType === "numerical") {
                        handleUpdateCurrentQuestion("options", undefined);
                        handleUpdateCurrentQuestion("correctAnswer", "10");
                      } else {
                        handleUpdateCurrentQuestion(
                          "options",
                          currentQ.options && currentQ.options.length >= 2
                            ? currentQ.options
                            : ["Option A", "Option B", "Option C", "Option D", "Option E"]
                        );
                        handleUpdateCurrentQuestion("correctAnswer", 0);
                      }
                    }}
                    className="w-full sm:w-auto max-w-full h-9 px-2.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-primary"
                  >
                    <option value="mcq">Multiple Choice (Single Correct)</option>
                    <option value="multi_select">Multiple Select (Checkboxes - Multi-Correct)</option>
                    <option value="true_false">True / False</option>
                    <option value="short_answer">Short Answer / Fill in Blank</option>
                    <option value="numerical">Numerical Value</option>
                  </CustomSelect>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <span>Marks:</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={currentQ.marks}
                      onChange={(e) =>
                        handleUpdateCurrentQuestion("marks", Math.max(1, Number(e.target.value)))
                      }
                      className="w-16 h-8 text-xs p-1 rounded-lg border border-slate-300 text-center font-mono bg-white"
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDuplicateQuestion}
                      className="text-xs text-slate-600 hover:text-slate-900 border-slate-300 h-8 px-2"
                      title="Duplicate Question"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>

                    {questions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveQuestion(activeQuestionIdx)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="Delete Question"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Question Text */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Question Statement <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={2}
                  value={currentQ.questionText}
                  onChange={(e) => handleUpdateCurrentQuestion("questionText", e.target.value)}
                  placeholder="Enter the mathematical or conceptual question here..."
                  className="w-full text-xs p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary font-semibold text-slate-800"
                />
              </div>

              {/* Options & Correct Answer Selector */}
              <div className="space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs font-bold text-slate-700">
                  <span className="leading-snug">
                    {currentQ.type === "mcq"
                      ? "Answer Choices (Select radio button for the single correct answer)"
                      : currentQ.type === "multi_select"
                        ? "Answer Choices (Check all options that are correct)"
                        : currentQ.type === "true_false"
                          ? "Designate Correct Answer"
                          : currentQ.type === "short_answer"
                            ? "Expected Answer Key (Text / Term)"
                            : "Expected Numeric Value"}
                  </span>
                  <span className="text-[11px] font-normal text-emerald-700">
                    ✓ Evaluated automatically upon student submission
                  </span>
                </div>

                <div className="space-y-2">
                  {/* TYPE 1: MCQ (Single Answer) */}
                  {currentQ.type === "mcq" && (
                    <div className="space-y-2">
                      {currentQ.options?.map((opt, optIdx) => {
                        const isCorrect = Number(currentQ.correctAnswer) === optIdx;

                        return (
                          <div
                            key={optIdx}
                            className={`flex items-center gap-2 p-2.5 rounded-xl border transition-all ${isCorrect
                              ? "bg-primary-soft border-primary shadow-2xs"
                              : "bg-white border-slate-200 hover:border-slate-300"
                              }`}
                          >
                            <label className="cursor-pointer flex items-center gap-2 shrink-0">
                              <input
                                type="radio"
                                name={`correct_answer_${currentQ.id}`}
                                checked={isCorrect}
                                onChange={() => handleUpdateCurrentQuestion("correctAnswer", optIdx)}
                                className="h-4 w-4 text-primary focus:ring-primary cursor-pointer"
                              />
                              <span
                                className={`text-xs font-black px-2 py-0.5 rounded-lg ${isCorrect
                                  ? "bg-primary text-white"
                                  : "bg-slate-100 text-slate-600"
                                  }`}
                              >
                                {String.fromCharCode(65 + optIdx)}
                              </span>
                            </label>

                            <input
                              type="text"
                              value={opt}
                              onChange={(e) => handleOptionChange(optIdx, e.target.value)}
                              placeholder={`Option ${String.fromCharCode(65 + optIdx)} choice...`}
                              className="flex-1 min-w-0 text-xs p-1.5 rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-primary bg-white font-medium text-slate-800"
                            />

                            {isCorrect && (
                              <span className="text-[11px] font-bold text-primary shrink-0 flex items-center gap-1" title="Correct Answer">
                                <CheckCircle2 className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
                                <span className="hidden sm:inline">Correct</span>
                              </span>
                            )}

                            {(currentQ.options?.length || 0) > 2 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveOptionFromCurrentQuestion(optIdx)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                                title={`Remove Option ${String.fromCharCode(65 + optIdx)}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}

                      {(currentQ.options?.length || 0) < 6 && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={handleAddOptionToCurrentQuestion}
                            className="w-fit inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-primary/40 hover:border-primary bg-primary-soft/50 hover:bg-primary-soft text-primary text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              Add Option {String.fromCharCode(65 + (currentQ.options?.length || 0))}
                              {(currentQ.options?.length || 0) === 4 ? " (5th Choice)" : ""}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TYPE 2: Multi-Select (Checkboxes) */}
                  {currentQ.type === "multi_select" && (
                    <div className="space-y-2">
                      <p className="text-[11px] text-slate-500 italic">
                        Students must check all correct options to receive credit.
                      </p>
                      {currentQ.options?.map((opt, optIdx) => {
                        const correctIndices = Array.isArray(currentQ.correctAnswer)
                          ? currentQ.correctAnswer.map(Number)
                          : [Number(currentQ.correctAnswer)];
                        const isChecked = correctIndices.includes(optIdx);

                        return (
                          <div
                            key={optIdx}
                            className={`flex items-center gap-2 p-2.5 rounded-xl border transition-all ${isChecked
                              ? "bg-primary-soft border-primary shadow-2xs"
                              : "bg-white border-slate-200 hover:border-slate-300"
                              }`}
                          >
                            <label className="cursor-pointer flex items-center gap-2 shrink-0">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  let nextArr: number[];
                                  if (e.target.checked) {
                                    nextArr = [...correctIndices, optIdx];
                                  } else {
                                    nextArr = correctIndices.filter((idx) => idx !== optIdx);
                                  }
                                  handleUpdateCurrentQuestion("correctAnswer", nextArr);
                                }}
                                className="h-4 w-4 rounded text-primary focus:ring-primary cursor-pointer"
                              />
                              <span
                                className={`text-xs font-black px-2 py-0.5 rounded-lg ${isChecked
                                  ? "bg-primary text-white"
                                  : "bg-slate-100 text-slate-600"
                                  }`}
                              >
                                {String.fromCharCode(65 + optIdx)}
                              </span>
                            </label>

                            <input
                              type="text"
                              value={opt}
                              onChange={(e) => handleOptionChange(optIdx, e.target.value)}
                              placeholder={`Option ${String.fromCharCode(65 + optIdx)} choice...`}
                              className="flex-1 min-w-0 text-xs p-1.5 rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-primary bg-white font-medium text-slate-800"
                            />

                            {isChecked && (
                              <span className="text-[11px] font-bold text-primary shrink-0 flex items-center gap-1" title="Correct Choice">
                                <CheckCircle2 className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
                                <span className="hidden sm:inline">Correct Choice</span>
                              </span>
                            )}

                            {(currentQ.options?.length || 0) > 2 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveOptionFromCurrentQuestion(optIdx)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                                title={`Remove Option ${String.fromCharCode(65 + optIdx)}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}

                      {(currentQ.options?.length || 0) < 6 && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={handleAddOptionToCurrentQuestion}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-primary/40 hover:border-primary bg-primary-soft/50 hover:bg-primary-soft text-primary text-xs font-bold transition-all cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>
                              + Add Option {String.fromCharCode(65 + (currentQ.options?.length || 0))}
                              {(currentQ.options?.length || 0) === 4 ? " (5th Choice)" : ""}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TYPE 3: True / False */}
                  {currentQ.type === "true_false" && (
                    <div className="grid grid-cols-2 gap-3">
                      {["True", "False"].map((optText, tfIdx) => {
                        const isCorrect = Number(currentQ.correctAnswer) === tfIdx;
                        return (
                          <button
                            key={optText}
                            type="button"
                            onClick={() => handleUpdateCurrentQuestion("correctAnswer", tfIdx)}
                            className={`p-3 rounded-xl border font-bold text-xs flex items-center justify-between cursor-pointer transition-all ${isCorrect
                              ? "bg-primary-soft border-primary text-primary ring-2 ring-primary"
                              : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                              }`}
                          >
                            <span>{optText}</span>
                            {isCorrect && <CheckCircle2 className="h-4 w-4 text-primary" />}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* TYPE 4: Short Answer / Fill in Blank */}
                  {currentQ.type === "short_answer" && (
                    <div className="p-3.5 rounded-xl bg-background border border-border space-y-2">
                      <p className="text-[11px] text-slate-500">
                        Type the exact keyword or short phrase students must write. Letter casing is ignored during automated grading.
                      </p>
                      <input
                        type="text"
                        value={String(currentQ.correctAnswer || "")}
                        onChange={(e) => handleUpdateCurrentQuestion("correctAnswer", e.target.value)}
                        placeholder="e.g. Parabola, 3i + 4j, Newton"
                        className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary font-bold text-slate-800 bg-white"
                      />
                    </div>
                  )}

                  {/* TYPE 5: Numerical Value */}
                  {currentQ.type === "numerical" && (
                    <div className="p-3.5 rounded-xl bg-background border border-border space-y-2">
                      <p className="text-[11px] text-slate-500">
                        Enter the numerical number answer (integer or decimal).
                      </p>
                      <input
                        type="text"
                        value={String(currentQ.correctAnswer || "")}
                        onChange={(e) => handleUpdateCurrentQuestion("correctAnswer", e.target.value)}
                        placeholder="e.g. 42, 9.8, -15"
                        className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary font-mono font-bold text-slate-800 bg-white"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Rationale / Explanation */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5 leading-snug">
                  <BookOpen className="h-3.5 w-3.5 text-primary shrink-0" />
                  <span>Explanation &amp; Solution</span>
                </label>
                <textarea
                  rows={2}
                  value={currentQ.explanation || ""}
                  onChange={(e) => handleUpdateCurrentQuestion("explanation", e.target.value)}
                  placeholder="e.g. By Vieta's formulas, sum of roots = -b / a = -(-12) / 3 = 4."
                  className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary text-slate-800"
                />
              </div>
            </div>
          )}
        </div>

        {/* FOOTER ACTIONS */}
        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-200">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-8 sm:h-9 px-3 sm:px-4 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </Button>

          <div className="flex items-center gap-2">
            <Button
              type="submit"
              size="sm"
              className="h-8 sm:h-9 px-3 sm:px-4 rounded-lg sm:rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-[11px] sm:text-xs gap-1.5 shadow-sm cursor-pointer whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5 shrink-0" />
              {isEditing ? "Save Quiz Changes" : "Publish Quiz"}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
