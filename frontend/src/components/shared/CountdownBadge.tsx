'use client';

import React, { useState, useEffect } from "react";
import { Clock } from "lucide-react";

export interface CountdownState {
  isExpired: boolean;
  isUrgent: boolean;
  formatted: string;
  totalHours: number;
}

export function useCountdown(targetDateStr?: string | null): CountdownState {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!targetDateStr) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [targetDateStr]);

  if (!targetDateStr) {
    return { isExpired: false, isUrgent: false, formatted: "Open Submission", totalHours: 999 };
  }

  const target = new Date(targetDateStr).getTime();
  if (isNaN(target)) {
    return { isExpired: false, isUrgent: false, formatted: targetDateStr, totalHours: 999 };
  }

  const diff = target - now;
  if (diff <= 0) {
    return { isExpired: true, isUrgent: true, formatted: "Deadline Expired", totalHours: 0 };
  }

  const totalHours = diff / (1000 * 60 * 60);
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diff % (1000 * 60)) / 1000);

  const pad = (n: number) => String(n).padStart(2, "0");

  // Urgent if 24 hours or less remaining
  const isUrgent = totalHours <= 24;

  let formatted = "";
  if (days >= 2) {
    formatted = `${days}d ${hours}h left`;
  } else if (days === 1) {
    formatted = `1d ${pad(hours)}h left`;
  } else {
    // Under 24h: live countdown ticking seconds!
    formatted = `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  }

  return { isExpired: false, isUrgent, formatted, totalHours };
}

export function CountdownBadge({ dueDate, className = "" }: { dueDate?: string | null; className?: string }) {
  const { isExpired, isUrgent, formatted } = useCountdown(dueDate);

  if (!dueDate) {
    return (
      <span className={`inline-flex items-center gap-1 font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md text-[11px] font-semibold ${className}`}>
        <Clock className="h-3 w-3 text-slate-400 shrink-0" />
        <span>Open</span>
      </span>
    );
  }

  if (isExpired) {
    return (
      <span className={`inline-flex items-center gap-1 font-mono font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md text-[11px] ${className}`}>
        <Clock className="h-3 w-3 text-rose-600 shrink-0" />
        <span>Closed</span>
      </span>
    );
  }

  if (isUrgent) {
    return (
      <span className={`inline-flex items-center gap-1 font-mono font-extrabold text-rose-700 bg-rose-50 border border-rose-300 px-2 py-0.5 rounded-md text-[11px] animate-pulse ${className}`}>
        <Clock className="h-3 w-3 text-rose-600 shrink-0" />
        <span>{formatted}</span>
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center gap-1 font-mono font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md text-[11px] ${className}`}>
      <Clock className="h-3 w-3 text-emerald-600 shrink-0" />
      <span>{formatted}</span>
    </span>
  );
}
