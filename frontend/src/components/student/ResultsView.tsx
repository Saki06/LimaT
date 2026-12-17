"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useApp } from "@/context/AppContext";
import { Award, MessageSquare, TrendingUp, Star, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

interface BackendStudentResultItem {
  id: string;
  grade: string;
  designation: string;
  assignmentTitle: string;
  subjectName: string;
  instructor: string;
  markedAt?: string | null;
  marksObtained: number;
  maxMarks: number;
  percentage: number;
  teacherFeedback?: string | null;
}

export function ResultsView() {
  const { submissions, currentUser, t, setCurrentView } = useApp();

  const [backendResults, setBackendResults] = useState<BackendStudentResultItem[] | null>(null);
  const [backendSummary, setBackendSummary] = useState<{
    totalEvaluated: number;
    averageScore: number;
    distinctionsCount: number;
  } | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const fetchResults = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await api.students.getMyResults();
      if (res?.success && res.data?.results) {
        setBackendResults(res.data.results);
        setBackendSummary(res.data.summary);
      }
    } catch (err) {
      console.warn("Could not load backend student results:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchResults();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchResults]);

  const localSubmissions = submissions.filter(
    (s) => s.studentId === currentUser.id && (s.status === "marked" || s.status === "result_released")
  );

  const totalTasks = backendSummary
    ? backendSummary.totalEvaluated
    : localSubmissions.length;

  const avgScore = backendSummary
    ? `${backendSummary.averageScore}%`
    : localSubmissions.length > 0
    ? `${Math.round(
        localSubmissions.reduce(
          (acc, s) => acc + ((s.marksObtained || 0) / (s.maxMarks || 100)) * 100,
          0
        ) / localSubmissions.length
      )}%`
    : "N/A";

  const getAcademicStanding = (avg: number) => {
    if (avg >= 75) return "Distinction (A)";
    if (avg >= 65) return "Very Good (B)";
    if (avg >= 55) return "Credit (C)";
    if (avg >= 35) return "Ordinary Pass (S)";
    return "Referral (F)";
  };

  const standing = backendSummary
    ? getAcademicStanding(backendSummary.averageScore)
    : "Distinction (A)";

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 pb-3 sm:pb-4 border-b border-border">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-foreground">{t.nav.results}</h1>
          <p className="text-xs text-slate-500 mt-0.5 sm:mt-1">
            Review certified teacher evaluations, numerical marks, and personalized written feedback.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCurrentView("progress")}
          className="inline-flex items-center justify-center gap-1.5 h-8 sm:h-9 px-3 sm:px-4 rounded-lg sm:rounded-xl border border-primary/30 bg-white text-[11px] sm:text-xs font-bold text-primary hover:bg-primary-soft transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          <TrendingUp className="w-3.5 h-3.5 shrink-0" />
          <span>View Syllabus Progress &amp; Analytics →</span>
        </button>
      </div>

      {/* Highlights */}
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <Card className="border-border bg-white p-2.5 sm:p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row items-center text-center sm:text-left gap-1.5 sm:gap-3.5">
            <div className="h-8 w-8 sm:h-12 sm:w-12 rounded-lg sm:rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
              <Award className="h-4 w-4 sm:h-6 sm:w-6" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] sm:text-xs text-slate-500 font-semibold leading-tight truncate">
                <span className="sm:hidden">Graded</span>
                <span className="hidden sm:inline">Total Graded Tasks</span>
              </p>
              <p className="text-base sm:text-2xl font-black text-foreground mt-0.5 leading-tight">{totalTasks}</p>
            </div>
          </div>
        </Card>

        <Card className="border-border bg-white p-2.5 sm:p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row items-center text-center sm:text-left gap-1.5 sm:gap-3.5">
            <div className="h-8 w-8 sm:h-12 sm:w-12 rounded-lg sm:rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
              <TrendingUp className="h-4 w-4 sm:h-6 sm:w-6" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] sm:text-xs text-slate-500 font-semibold leading-tight truncate">
                <span className="sm:hidden">Average</span>
                <span className="hidden sm:inline">Average Score</span>
              </p>
              <p className="text-base sm:text-2xl font-black text-primary mt-0.5 leading-tight">{avgScore}</p>
            </div>
          </div>
        </Card>

        <Card className="border-border bg-white p-2.5 sm:p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row items-center text-center sm:text-left gap-1.5 sm:gap-3.5">
            <div className="h-8 w-8 sm:h-12 sm:w-12 rounded-lg sm:rounded-xl bg-accent-soft text-accent-hover flex items-center justify-center shrink-0">
              <Star className="h-4 w-4 sm:h-6 sm:w-6" />
            </div>
            <div className="min-w-0 w-full sm:w-auto">
              <p className="text-[10px] sm:text-xs text-slate-500 font-semibold leading-tight truncate">
                <span className="sm:hidden">Standing</span>
                <span className="hidden sm:inline">Academic Standing</span>
              </p>
              <p className="text-xs sm:text-xl font-black text-accent-hover mt-0.5 leading-tight truncate">{standing}</p>
            </div>
          </div>
        </Card>
      </div>

      {/* Graded Assignments Feed */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-500 leading-tight">
            Released Coursework Evaluations
          </h2>
          <Button
            variant="ghost"
            size="sm"
            onClick={fetchResults}
            disabled={isLoading}
            className="text-xs text-slate-500 hover:text-primary shrink-0 h-8 px-2.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>

        {backendResults && backendResults.length > 0 ? (
          <div className="space-y-4">
            {backendResults.map((resItem) => (
              <Card key={resItem.id} className="border-border bg-white shadow-xs overflow-hidden">
                <div className={`p-4 sm:p-6 ${resItem.teacherFeedback ? "border-b border-border" : ""} flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <Badge variant="success" className="whitespace-nowrap">Result Released</Badge>
                      <Badge variant="outline" className="font-bold text-primary border-primary-soft-border whitespace-nowrap">
                        Grade: {resItem.grade} ({resItem.designation})
                      </Badge>
                    </div>
                    <h3 className="text-base font-black text-foreground mt-2 leading-snug">{resItem.assignmentTitle}</h3>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-1">
                      <span className="font-medium text-slate-600">{resItem.subjectName}</span>
                      <span className="text-slate-300">&bull;</span>
                      <span>Evaluated by {resItem.instructor}</span>
                      <span className="text-slate-300 hidden sm:inline">&bull;</span>
                      <span className="text-slate-400">{resItem.markedAt ? new Date(resItem.markedAt).toLocaleDateString() : 'Recent'}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:block sm:text-right pt-3 sm:pt-0 border-t border-slate-100 sm:border-t-0 shrink-0">
                    <div className="flex items-baseline gap-1 sm:justify-end">
                      <span className="text-2xl sm:text-3xl font-black text-primary leading-none">
                        {resItem.marksObtained}
                      </span>
                      <span className="text-xs sm:text-sm text-slate-500 font-bold">/ {resItem.maxMarks}</span>
                    </div>
                    <p className="text-[10px] text-slate-500 uppercase font-bold sm:mt-1 bg-slate-50 sm:bg-transparent px-2.5 py-1 sm:p-0 rounded-full">
                      Percentage: {resItem.percentage}%
                    </p>
                  </div>
                </div>

                {resItem.teacherFeedback && (
                  <CardContent className="p-4 sm:p-6 space-y-4">
                    <div className="p-3.5 sm:p-4 rounded-xl bg-primary-soft border border-primary-soft-border space-y-1.5">
                      <p className="text-xs font-bold text-primary flex items-center gap-1.5">
                        <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                        {t.academic.teacherFeedback}:
                      </p>
                      <p className="text-xs text-slate-800 leading-relaxed italic">
                        &ldquo;{resItem.teacherFeedback}&rdquo;
                      </p>
                    </div>
                  </CardContent>
                )}
              </Card>
            ))}
          </div>
        ) : localSubmissions.length > 0 ? (
          <div className="space-y-4">
            {localSubmissions.map((sub) => (
              <Card key={sub.id} className="border-border bg-white shadow-xs overflow-hidden">
                <div className="p-4 sm:p-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <Badge variant="success" className="whitespace-nowrap">Result Released</Badge>
                    <h3 className="text-base font-black text-foreground mt-2 leading-snug">{sub.assignmentTitle}</h3>
                    <p className="text-xs text-slate-500 mt-1">Submitted: {sub.submittedAt}</p>
                  </div>

                  <div className="flex items-center justify-between sm:block sm:text-right pt-3 sm:pt-0 border-t border-slate-100 sm:border-t-0 shrink-0">
                    <div className="flex items-baseline gap-1 sm:justify-end">
                      <span className="text-2xl sm:text-3xl font-black text-primary leading-none">
                        {sub.marksObtained}
                      </span>
                      <span className="text-xs sm:text-sm text-slate-500 font-bold">/ {sub.maxMarks}</span>
                    </div>
                    <p className="text-[10px] text-slate-500 uppercase font-bold sm:mt-1 bg-slate-50 sm:bg-transparent px-2.5 py-1 sm:p-0 rounded-full">
                      Total Marks
                    </p>
                  </div>
                </div>

                <CardContent className="p-4 sm:p-6 space-y-4">
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-bold uppercase text-slate-500">Your Submitted Work:</p>
                    <p className="text-xs text-slate-700 bg-background p-4 rounded-xl border border-border leading-relaxed">
                      {sub.textContent}
                    </p>
                  </div>

                  {sub.teacherFeedback && (
                    <div className="p-4 rounded-xl bg-primary-soft border border-primary-soft-border space-y-1.5">
                      <p className="text-xs font-bold text-primary flex items-center gap-1.5">
                        <MessageSquare className="h-3.5 w-3.5" />
                        {t.academic.teacherFeedback}:
                      </p>
                      <p className="text-xs text-slate-800 leading-relaxed italic">
                        &ldquo;{sub.teacherFeedback}&rdquo;
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <Card className="border-border bg-white p-8 text-center">
            <p className="text-sm text-slate-500">No evaluations released yet. Keep completing your homework and assignments!</p>
          </Card>
        )}
      </div>
    </div>
  );
}
