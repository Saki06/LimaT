"use client";

import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/context/AppContext";
import type { QuizAttemptRecord } from "@/types/lms";
import {
  HelpCircle,
  Clock,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  Sparkles,
  BookOpen,
  Lock
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { CountdownBadge } from "@/components/shared/CountdownBadge";

export function QuizViews() {
  const { quizzes, selectedQuizId, setSelectedQuizId, submitQuizAttempt, fetchQuizzes, setCurrentView, addToast, t } = useApp();

  // Always refresh quizzes on mount so completed attempts immediately show score instead of stale "Start Exam"
  useEffect(() => {
    void fetchQuizzes();
  }, [fetchQuizzes]);

  // Stable render timestamp refreshed every 30s so due-date comparisons stay React 19 pure
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Once due date is finished, automatically remove from student quiz portal (results viewed in Academic Progress)
  const availableQuizzes = useMemo(() => {
    return quizzes.filter((q) => {
      const isPastDue = q.dueDate ? new Date(q.dueDate).getTime() <= nowMs : false;
      return !isPastDue;
    });
  }, [quizzes, nowMs]);

  const currentQuiz = availableQuizzes.find((q) => q.id === selectedQuizId) || availableQuizzes[0] || null;
  const [isPlaying, setIsPlaying] = useState(false);
  const [isStartingAttempt, setIsStartingAttempt] = useState(false);
  const [loadedQuestionsByQuizId, setLoadedQuestionsByQuizId] = useState<
    Record<string, NonNullable<typeof currentQuiz>["questions"]>
  >({});
  const [activeAttemptToken, setActiveAttemptToken] = useState<string | null>(null);
  const [attemptStartedAtMs, setAttemptStartedAtMs] = useState<number>(0);
  const isSubmittingRef = useRef(false);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<QuizAttemptRecord["answers"]>({});
  const [secondsRemaining, setSecondsRemaining] = useState(600);
  const [isResultModalOpen, setIsResultModalOpen] = useState(false);
  const [evaluationResult, setEvaluationResult] = useState<{
    score: number;
    totalMarks: number;
  } | null>(null);

  const normalizeBackendQuestions = useCallback(
    (rawList: unknown): NonNullable<typeof currentQuiz>["questions"] => {
      if (!Array.isArray(rawList)) return [];
      return rawList.map((raw) => {
        const q = raw as Record<string, unknown>;
        const rawType = String(q.type || q.questionType || "mcq").toLowerCase();
        const type: "mcq" | "true_false" | "multi_select" | "short_answer" | "numerical" =
          rawType === "true_false" || rawType === "true-false"
            ? "true_false"
            : rawType === "multi_select" || rawType === "multi-select"
              ? "multi_select"
              : rawType === "short_answer" || rawType === "short-answer"
                ? "short_answer"
                : rawType === "numerical"
                  ? "numerical"
                  : "mcq";
        const rawOpts = Array.isArray(q.options)
          ? q.options
          : Array.isArray(q.optionsJson)
            ? q.optionsJson
            : [];
        const options = rawOpts.map((opt) =>
          typeof opt === "string"
            ? opt
            : opt && typeof opt === "object" && "text" in (opt as Record<string, unknown>)
              ? String((opt as Record<string, unknown>).text)
              : String(opt)
        );
        return {
          id: String(q.id || ""),
          questionText: String(q.questionText || q.text || q.prompt || ""),
          type,
          options,
          marks: Number(q.marks) || 1,
        };
      });
    },
    []
  );

  // Fetch full student-safe questions for the selected quiz when list response omits questions[]
  useEffect(() => {
    const qId = currentQuiz?.id;
    if (!qId) return;
    if (Array.isArray(currentQuiz.questions) && currentQuiz.questions.length > 0) return;
    if (loadedQuestionsByQuizId[qId] && loadedQuestionsByQuizId[qId].length > 0) return;

    let cancelled = false;
    void api.quizzes
      .getById(qId)
      .then((res) => {
        if (cancelled || !res?.success || !res.data) return;
        const normalized = normalizeBackendQuestions((res.data as { questions?: unknown }).questions);
        if (normalized.length > 0) {
          setLoadedQuestionsByQuizId((prev) => ({ ...prev, [qId]: normalized }));
        }
      })
      .catch(() => {
        // Ignore preview fetch failure; handleStartQuiz will retry explicitly
      });
    return () => {
      cancelled = true;
    };
  }, [currentQuiz?.id, currentQuiz?.questions, loadedQuestionsByQuizId, normalizeBackendQuestions]);

  const questions =
    (currentQuiz?.questions && currentQuiz.questions.length > 0
      ? currentQuiz.questions
      : currentQuiz?.id
        ? loadedQuestionsByQuizId[currentQuiz.id] || []
        : []);
  const activeQuestion = questions[currentQuestionIndex] || null;
  const isLastQuestion = questions.length > 0 && currentQuestionIndex === questions.length - 1;

  const handleAutoSubmit = useCallback(async () => {
    if (!currentQuiz || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsPlaying(false);
    try {
      const elapsedSeconds = attemptStartedAtMs > 0
        ? Math.max(0, Math.round((Date.now() - attemptStartedAtMs) / 1000))
        : undefined;
      const score = await submitQuizAttempt(currentQuiz.id, selectedAnswers, {
        attemptToken: activeAttemptToken || undefined,
        timeSpentSeconds: elapsedSeconds,
      });
      setActiveAttemptToken(null);
      setEvaluationResult({
        score,
        totalMarks: currentQuiz.totalMarks
      });
      setIsResultModalOpen(true);
    } catch {
      // Error notification already handled by submitQuizAttempt
    } finally {
      isSubmittingRef.current = false;
    }
  }, [currentQuiz, selectedAnswers, submitQuizAttempt, activeAttemptToken, attemptStartedAtMs]);

  const handleAutoSubmitRef = useRef(handleAutoSubmit);
  useEffect(() => {
    handleAutoSubmitRef.current = handleAutoSubmit;
  }, [handleAutoSubmit]);

  useEffect(() => {
    if (!isPlaying) return;
    const interval = setInterval(() => {
      setSecondsRemaining((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [isPlaying]);

  useEffect(() => {
    if (!isPlaying || secondsRemaining > 0) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        handleAutoSubmitRef.current();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isPlaying, secondsRemaining]);

  const handleStartQuiz = async () => {
    if (!currentQuiz || isStartingAttempt) return;
    const alreadyAttempted =
      currentQuiz.userAttempt?.score !== undefined ||
      currentQuiz.userAttempt?.status === "submitted" ||
      currentQuiz.userAttempt?.status === "result_released";
    if (alreadyAttempted && !currentQuiz.allowRetake) return;

    setIsStartingAttempt(true);
    try {
      const [started, detailRes] = await Promise.all([
        api.quizzes.startAttempt(currentQuiz.id),
        questions.length > 0 ? Promise.resolve(null) : api.quizzes.getById(currentQuiz.id),
      ]);
      const attemptToken = started?.data?.attemptToken;
      if (!attemptToken) {
        throw new Error("Quiz server did not issue a signed attempt token.");
      }

      const rawFetchedQuestions =
        (Array.isArray(started.data.questions) && started.data.questions.length > 0
          ? started.data.questions
          : (detailRes?.data as { questions?: unknown } | undefined)?.questions) ?? [];
      const normalizedQuestions = normalizeBackendQuestions(rawFetchedQuestions);
      if (normalizedQuestions.length > 0) {
        setLoadedQuestionsByQuizId((prev) => ({ ...prev, [currentQuiz.id]: normalizedQuestions }));
      }

      const expiresAtMs = started.data.expiresAt ? new Date(started.data.expiresAt).getTime() : 0;
      const serverSeconds = expiresAtMs > Date.now()
        ? Math.max(1, Math.floor((expiresAtMs - Date.now()) / 1000))
        : (started.data.durationMinutes || currentQuiz.durationMinutes || 10) * 60;

      setActiveAttemptToken(attemptToken);
      setAttemptStartedAtMs(Date.now());
      setCurrentQuestionIndex(0);
      setSelectedAnswers({});
      setSecondsRemaining(serverSeconds);
      setIsPlaying(true);
    } catch (err: unknown) {
      addToast({
        type: "error",
        title: "Cannot Start Quiz",
        message: err instanceof Error ? err.message : "Unable to start timed quiz attempt.",
      });
    } finally {
      setIsStartingAttempt(false);
    }
  };

  const handleToggleMultiOption = (questionId: string, optionIndex: number) => {
    setSelectedAnswers((prev) => {
      const curr = Array.isArray(prev[questionId]) ? (prev[questionId] as number[]) : [];
      const next = curr.includes(optionIndex)
        ? curr.filter((i) => i !== optionIndex)
        : [...curr, optionIndex];
      return { ...prev, [questionId]: next };
    });
  };

  const handleSelectOption = (questionId: string, optionIndex: number) => {
    setSelectedAnswers((prev) => ({
      ...prev,
      [questionId]: optionIndex
    }));
  };

  const formatTimer = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#e6ece8]">
        <div>
          <button
            type="button"
            onClick={() => (isPlaying ? setIsPlaying(false) : setCurrentView("dashboard"))}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0d5c4d] hover:text-[#083e34] mb-2 cursor-pointer transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
            <span>{isPlaying ? "Back to Exams" : "Back to Dashboard"}</span>
          </button>
          <h1 className="text-2xl font-black text-[#0d2b26]">{t.nav.quizzes}</h1>
          <p className="text-xs text-slate-500 mt-1">
            Test your subject mastery with formal timed examinations and instant evaluation.
          </p>
        </div>
      </div>

      {/* Quiz Selector when multiple quizzes exist */}
      {!isPlaying && availableQuizzes.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {availableQuizzes.map((qz) => {
            const isSelected = (selectedQuizId || availableQuizzes[0]?.id) === qz.id;
            const hasAttempted = qz.userAttempt?.score !== undefined;

            return (
              <button
                key={qz.id}
                type="button"
                onClick={() => setSelectedQuizId(qz.id)}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 max-w-[240px] sm:max-w-none cursor-pointer border ${
                  isSelected
                    ? "bg-[#0d5c4d] text-white border-[#0d5c4d] shadow-xs"
                    : "bg-white text-slate-700 border-[#e6ece8] hover:border-slate-300"
                }`}
              >
                <span className="truncate">{qz.title}</span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                    isSelected
                      ? "bg-white/20 text-white"
                      : hasAttempted
                      ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {hasAttempted ? `${qz.userAttempt?.score}/${qz.totalMarks} Marks` : `${qz.durationMinutes}m`}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {!currentQuiz ? (
        <div className="p-12 text-center rounded-3xl border border-dashed border-[#d6ede6] bg-[#fbfdfc] space-y-3">
          <div className="h-12 w-12 rounded-2xl bg-emerald-50 text-[#0d5c4d] flex items-center justify-center mx-auto">
            <HelpCircle className="h-6 w-6" />
          </div>
          <h3 className="text-base font-extrabold text-[#0d2b26]">No Quizzes Available</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            There are no interactive quizzes published for your enrolled courses yet. Check back when your tutors release practice quizzes.
          </p>
        </div>
      ) : !isPlaying ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          <Card className="border-[#e6ece8] bg-white shadow-xs">
            <CardHeader className="p-6 border-b border-[#e6ece8]">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-bold text-[#0d5c4d]">{currentQuiz.subjectName}</span>
                <div className="flex items-center gap-2">
                  {currentQuiz.dueDate && (
                    <CountdownBadge dueDate={currentQuiz.dueDate} />
                  )}
                  <Badge variant="warning">
                    {currentQuiz.durationMinutes} Minutes
                  </Badge>
                </div>
              </div>
              <CardTitle className="text-xl font-black text-[#0d2b26] mt-2">
                {currentQuiz.title}
              </CardTitle>
              <p className="text-xs text-slate-500 mt-2">{currentQuiz.instructions}</p>
            </CardHeader>

            <CardContent className="p-4 sm:p-6 space-y-4">
              <div className="grid grid-cols-3 gap-2 sm:gap-3 text-center">
                <div className="p-2.5 sm:p-3.5 rounded-xl bg-[#f8faf9] border border-[#e6ece8] flex flex-col items-center justify-center">
                  <p className="text-[11px] sm:text-xs text-slate-500 font-semibold whitespace-nowrap">Questions</p>
                  <p className="text-lg sm:text-xl font-bold text-[#0d2b26] mt-1 leading-none">{currentQuiz.totalQuestions}</p>
                </div>
                <div className="p-2.5 sm:p-3.5 rounded-xl bg-[#f8faf9] border border-[#e6ece8] flex flex-col items-center justify-center">
                  <p className="text-[11px] sm:text-xs text-slate-500 font-semibold whitespace-nowrap">Total Marks</p>
                  <p className="text-lg sm:text-xl font-bold text-[#0d5c4d] mt-1 leading-none">{currentQuiz.totalMarks}</p>
                </div>
                <div className="p-2.5 sm:p-3.5 rounded-xl bg-[#f8faf9] border border-[#e6ece8] flex flex-col items-center justify-center">
                  <p className="text-[11px] sm:text-xs text-slate-500 font-semibold whitespace-nowrap">Time Limit</p>
                  <p className="text-lg sm:text-xl font-bold text-[#b47a16] mt-1 leading-none">{currentQuiz.durationMinutes}m</p>
                </div>
              </div>

              {currentQuiz.userAttempt?.score !== undefined ? (
                <div className="p-4 sm:p-6 rounded-2xl bg-[#ecf8f5] border border-[#c4e9e0] text-center space-y-3">
                  <p className="text-xs text-[#0d5c4d] font-bold uppercase tracking-wider">
                    Previous Attempt Score
                  </p>
                  <p className="text-3xl font-black text-[#0d5c4d]">
                    {currentQuiz.userAttempt.score} / {currentQuiz.totalMarks}
                  </p>
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 sm:gap-3 pt-1">
                    <Button
                      onClick={() => setIsResultModalOpen(true)}
                      variant="outline"
                      size="sm"
                      className="w-full sm:w-auto justify-center border-[#c4e9e0] text-[#0d5c4d] text-xs font-bold hover:bg-[#def3ee]"
                    >
                      <BookOpen className="h-3.5 w-3.5 mr-1.5 shrink-0" />
                      View Result
                    </Button>
                    {currentQuiz.allowRetake ? (
                      <Button
                        onClick={handleStartQuiz}
                        size="sm"
                        className="w-full sm:w-auto justify-center bg-[#0d5c4d] hover:bg-[#083e34] text-white text-xs font-bold cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5 mr-1.5 shrink-0" />
                        Retake Exam
                      </Button>
                    ) : (
                      <div className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-500 text-xs font-semibold whitespace-nowrap">
                        <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span>Single Attempt (Retakes Disabled)</span>
                      </div>
                    )}
                  </div>
                </div>
              ) : currentQuiz.userAttempt?.status === "submitted" || currentQuiz.userAttempt?.status === "result_released" ? (
                <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200 text-center space-y-2">
                  <p className="text-xs text-amber-800 font-bold uppercase tracking-wider">
                    Attempt Submitted
                  </p>
                  <p className="text-xs text-amber-700">
                    Your quiz attempt has been recorded and is awaiting evaluation.
                  </p>
                </div>
              ) : (currentQuiz.dueDate && new Date(currentQuiz.dueDate).getTime() <= nowMs) ? (
                <div className="p-6 rounded-2xl bg-rose-50 border border-rose-200 text-center space-y-2">
                  <p className="text-xs text-rose-800 font-bold uppercase tracking-wider">
                    Quiz Window Closed
                  </p>
                  <p className="text-xs text-rose-600">
                    The scheduled deadline for this quiz has expired. Ask your tutor if you need extra time to complete this quiz.
                  </p>
                </div>
              ) : (
                <Button
                  onClick={handleStartQuiz}
                  className="w-full bg-[#0d5c4d] hover:bg-[#083e34] text-white font-bold h-12 gap-2 shadow-sm"
                >
                  <Sparkles className="h-4 w-4" />
                  {t.academic.takeQuiz}
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Guidelines */}
          <div className="p-6 rounded-2xl bg-white border border-[#e6ece8] space-y-3.5 shadow-xs">
            <h3 className="text-sm font-extrabold text-[#0d2b26] flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#0d5c4d]" />
              Examination Guidelines
            </h3>
            <ul className="text-xs text-slate-600 space-y-2.5 list-disc list-inside leading-relaxed">
              <li>Once started, the timer will count down and submit automatically at 00:00.</li>
              <li>Each question is evaluated immediately upon submission.</li>
              <li>Supports Single Choice, Multi-Select Checkboxes, True/False, and Fill-in-Blank questions.</li>
              <li>Your score is released after submission. Answer keys and solution details are not shown here.</li>
            </ul>
          </div>
        </div>
      ) : (
        /* Live Quiz Player */
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="flex items-center justify-between p-4 rounded-2xl bg-white border border-[#e6ece8] shadow-xs">
            <div>
              <p className="text-xs text-slate-500 font-semibold">{currentQuiz.title}</p>
              <p className="text-sm font-black text-[#0d2b26]">
                Question {currentQuestionIndex + 1} of {questions.length}
              </p>
            </div>

            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 font-mono text-sm font-bold">
              <Clock className="h-4 w-4 animate-pulse" />
              <span>{formatTimer(secondsRemaining)}</span>
            </div>
          </div>

          <Card className="border-[#e6ece8] bg-white shadow-md p-6 space-y-6">
            {activeQuestion ? (
              <>
                <div className="flex items-center justify-between">
                  <Badge variant="success" className="uppercase text-[10px]">
                    {(activeQuestion.type || "mcq").replace("_", " ")}
                  </Badge>
              <span className="text-xs font-bold text-slate-500">
                Question {currentQuestionIndex + 1}
              </span>
            </div>

            <h3 className="text-lg font-bold text-[#0d2b26] leading-relaxed">
              {activeQuestion.questionText}
            </h3>

            {/* QUESTION INPUTS BY TYPE */}
            <div className="space-y-3">
              {/* Type: MCQ or True/False */}
              {(activeQuestion.type === "mcq" || activeQuestion.type === "true_false") && (
                <div className="space-y-2.5">
                  {activeQuestion.options?.map((option, idx) => {
                    const isSelected = selectedAnswers[activeQuestion.id] === idx;

                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSelectOption(activeQuestion.id, idx)}
                        className={`w-full p-4 rounded-xl border text-left text-sm font-semibold transition-all flex items-center justify-between cursor-pointer ${
                          isSelected
                            ? "bg-[#ecf8f5] border-[#0d5c4d] text-[#0d5c4d] shadow-xs ring-1 ring-[#0d5c4d]"
                            : "bg-[#f8faf9] border-[#e6ece8] text-slate-700 hover:bg-[#edf4f1]"
                        }`}
                      >
                        <span>{option}</span>
                        <span
                          className={`h-6 w-6 rounded-full border flex items-center justify-center text-xs font-bold ${
                            isSelected
                              ? "border-[#0d5c4d] bg-[#0d5c4d] text-white"
                              : "border-slate-300 text-slate-500"
                          }`}
                        >
                          {String.fromCharCode(65 + idx)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Type: Multi-Select (Checkboxes) */}
              {activeQuestion.type === "multi_select" && (
                <div className="space-y-2.5">
                  <p className="text-xs text-slate-500 font-medium pb-1">
                    ☑️ Select all correct choices that apply:
                  </p>
                  {activeQuestion.options?.map((option, idx) => {
                    const currentArr: number[] = Array.isArray(selectedAnswers[activeQuestion.id])
                      ? (selectedAnswers[activeQuestion.id] as number[])
                      : [];
                    const isSelected = currentArr.includes(idx);

                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleToggleMultiOption(activeQuestion.id, idx)}
                        className={`w-full p-4 rounded-xl border text-left text-sm font-semibold transition-all flex items-center justify-between cursor-pointer ${
                          isSelected
                            ? "bg-[#ecf8f5] border-[#0d5c4d] text-[#0d5c4d] shadow-xs ring-1 ring-[#0d5c4d]"
                            : "bg-[#f8faf9] border-[#e6ece8] text-slate-700 hover:bg-[#edf4f1]"
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            readOnly
                            className="h-4 w-4 rounded text-[#0d5c4d] focus:ring-[#0d5c4d] pointer-events-none"
                          />
                          <span>{option}</span>
                        </div>
                        <span
                          className={`h-6 w-6 rounded-lg border flex items-center justify-center text-xs font-bold ${
                            isSelected
                              ? "border-[#0d5c4d] bg-[#0d5c4d] text-white"
                              : "border-slate-300 text-slate-500"
                          }`}
                        >
                          {String.fromCharCode(65 + idx)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Type: Short Answer or Numerical */}
              {(activeQuestion.type === "short_answer" || activeQuestion.type === "numerical") && (
                <div className="space-y-3 p-5 rounded-2xl bg-[#f8faf9] border border-[#e6ece8]">
                  <label className="block text-xs font-bold text-slate-700">
                    {activeQuestion.type === "numerical"
                      ? "Enter Numerical Solution:"
                      : "Type Your Answer Phrase / Key Term:"}
                  </label>
                  <input
                    type={activeQuestion.type === "numerical" ? "number" : "text"}
                    value={String(selectedAnswers[activeQuestion.id] ?? "")}
                    onChange={(e) =>
                      setSelectedAnswers((prev) => ({
                        ...prev,
                        [activeQuestion.id]: e.target.value
                      }))
                    }
                    placeholder={
                      activeQuestion.type === "numerical"
                        ? "e.g. 120 or 9.8"
                        : "Type your answer here..."
                    }
                    className="w-full text-sm p-3.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0d5c4d] font-semibold text-slate-800 bg-white"
                  />
                  <p className="text-[11px] text-slate-500 italic">
                    {activeQuestion.type === "numerical"
                      ? "Enter numbers only. Decimals are supported."
                      : "Answers are evaluated case-insensitively."}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-4 border-t border-[#e6ece8]">
              <Button
                variant="outline"
                disabled={currentQuestionIndex === 0}
                onClick={() => setCurrentQuestionIndex((prev) => prev - 1)}
                className="w-full sm:w-auto justify-center text-xs sm:text-sm"
              >
                Previous Question
              </Button>

              {isLastQuestion ? (
                <Button
                  onClick={handleAutoSubmit}
                  className="w-full sm:w-auto justify-center bg-[#0d5c4d] hover:bg-[#083e34] text-white font-bold gap-2 cursor-pointer text-xs sm:text-sm"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span className="truncate">{t.academic.submitQuiz}</span>
                </Button>
              ) : (
                <Button
                  onClick={() => setCurrentQuestionIndex((prev) => prev + 1)}
                  className="w-full sm:w-auto justify-center bg-[#0d5c4d] hover:bg-[#083e34] text-white font-bold gap-1.5 cursor-pointer text-xs sm:text-sm"
                >
                  Next Question <ArrowRight className="h-4 w-4 shrink-0" />
                </Button>
              )}
            </div>
          </>
        ) : (
          <div className="p-8 text-center text-xs text-slate-500">
            No active question available.
          </div>
        )}
      </Card>
    </div>
  )}

  {/* Quiz result modal shows only the server-issued overall result. */}
  {currentQuiz && (
    <Modal
      isOpen={isResultModalOpen}
      onClose={() => setIsResultModalOpen(false)}
      title="Examination Results & Score Sheet"
      description={currentQuiz.title}
      maxWidth="max-w-3xl"
    >
        <div className="space-y-6">
          {/* Top Score Summary */}
          <div className="p-6 rounded-2xl bg-[#ecf8f5] border border-[#c4e9e0] text-center space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#0d5c4d]">
              Evaluation Completed Instantly
            </span>
            <p className="text-4xl font-black text-[#0d5c4d]">
              {currentQuiz.userAttempt?.score !== undefined ? currentQuiz.userAttempt.score : (evaluationResult?.score || 0)} / {currentQuiz.totalMarks}
            </p>
            <p className="text-xs font-bold text-slate-600">
              Score: {Math.round((((currentQuiz.userAttempt?.score !== undefined ? currentQuiz.userAttempt.score : evaluationResult?.score) || 0) / currentQuiz.totalMarks) * 100)}% Proficiency
            </p>
          </div>

          <p className="text-center text-sm text-slate-600">
            Your result was calculated securely by the quiz service. Question-level answers and solutions are not included in student results.
          </p>
          <div className="flex justify-end pt-3 border-t border-slate-100">
            <Button
              onClick={() => setIsResultModalOpen(false)}
              className="bg-[#0d5c4d] hover:bg-[#083e34] text-white font-bold"
            >
              Done & Return to Home
            </Button>
          </div>
        </div>
      </Modal>
  )}
    </div>
  );
}
