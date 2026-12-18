"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { downloadResourceDocument } from "@/lib/resourceDownload";
import {
  BookOpen,
  Users,
  CheckCircle2,
  Clock,
  Layers,
  FileText,
  Plus,
  Send,
  ClipboardCheck,
  Eye,
  Bell,
  Check,
  BarChart3,
  Calendar,
  AlertCircle,
  Search,
  UploadCloud,
  Video,
  Presentation,
  FileUp,
  X,
  Link2,
  Trash2,
  Paperclip,
  Film,
  FileCheck,
  Edit3,
  Copy,
  Download,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  MoreVertical,
  GraduationCap,
  CheckCheck,
  HelpCircle,
  RotateCcw,
  RefreshCw,
  ExternalLink
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from "recharts";
import { Assignment, Course, Announcement, Quiz, QuizAttemptRecord, LibraryResource } from "@/types/lms";
import { QuizBuilderModal } from "./QuizBuilderModal";
import { ResourceUploadModal } from "./ResourceUploadModal";
import { CustomSelect } from "@/components/ui/custom-select";

const getDefaultFutureDueDate = (daysAhead = 7): string => {
  const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}T23:59`;
};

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

const toDatePart = (val?: string | null): string => {
  const dt = toDatetimeLocalValue(val);
  return dt ? dt.split("T")[0] || "" : "";
};

const toTimePart = (val?: string | null): string => {
  const dt = toDatetimeLocalValue(val);
  return dt && dt.includes("T") ? dt.split("T")[1]?.slice(0, 5) || "23:59" : "23:59";
};

function TopicDropdown({
  value,
  options,
  onChange,
}: {
  value: string;
  options: string[];
  onChange: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const displayLabel =
    value === "__custom__"
      ? "✍️ Other / Custom Topic..."
      : value || options[0] || "Select topic...";

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <span className="truncate flex-1">{displayLabel}</span>
        <ChevronDown
          className={`h-4 w-4 text-slate-500 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="absolute left-0 right-0 mt-1 z-50 max-h-52 overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-lg py-1">
          {options.map((topStr) => {
            const isSelected = value === topStr;
            return (
              <button
                key={topStr}
                type="button"
                onClick={() => {
                  onChange(topStr);
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 text-left text-xs leading-snug whitespace-normal break-words transition-colors cursor-pointer ${isSelected
                  ? "bg-primary text-white font-semibold"
                  : "text-slate-800 hover:bg-primary-soft"
                  }`}
              >
                {topStr}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              onChange("__custom__");
              setOpen(false);
            }}
            className={`w-full px-3 py-2 text-left text-xs leading-snug whitespace-normal break-words border-t border-slate-100 transition-colors cursor-pointer ${value === "__custom__"
              ? "bg-primary text-white font-semibold"
              : "text-slate-700 hover:bg-primary-soft"
              }`}
          >
            ✍️ Other / Custom Topic...
          </button>
        </div>
      )}
    </div>
  );
}

function CourseDropdown({
  value,
  options,
  onChange,
  prefix = "📚 ",
  placeholder = "Select course...",
  triggerClassName = "w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-primary flex items-center justify-between gap-2 text-left cursor-pointer",
}: {
  value: string;
  options: { id: string; title: string }[];
  onChange: (id: string) => void;
  prefix?: string;
  placeholder?: string;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const selected = options.find((o) => o.id === value) || options[0];

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={triggerClassName}
      >
        <span className="truncate flex-1">
          {selected ? `${prefix}${selected.title}` : placeholder}
        </span>
        <ChevronDown
          className={`h-4 w-4 text-slate-500 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="absolute left-0 right-0 mt-1 z-50 max-h-52 overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-lg py-1">
          {options.map((c) => {
            const isSelected = c.id === value;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  onChange(c.id);
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 text-left text-xs leading-snug whitespace-normal break-words transition-colors cursor-pointer ${isSelected
                  ? "bg-primary text-white font-semibold"
                  : "text-slate-800 hover:bg-primary-soft"
                  }`}
              >
                {prefix}{c.title}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function DatePickerDropdown({
  value,
  onChange,
}: {
  value: string; // YYYY-MM-DD
  onChange: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const initialDate = useMemo(() => {
    if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, d] = value.split("-").map(Number);
      return new Date(y, m - 1, d);
    }
    return new Date();
  }, [value]);

  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      setViewYear(initialDate.getFullYear());
      setViewMonth(initialDate.getMonth());
    });
    return () => {
      cancelled = true;
    };
  }, [open, initialDate]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const firstDayIdx = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7; // Mon=0..Sun=6
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

  const cells: { day: number; inMonth: boolean; iso: string }[] = [];
  for (let i = firstDayIdx - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const dt = new Date(viewYear, viewMonth - 1, d);
    cells.push({
      day: d,
      inMonth: false,
      iso: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      day: d,
      inMonth: true,
      iso: `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    });
  }
  while (cells.length < 42) {
    const d = cells.length - (firstDayIdx + daysInMonth) + 1;
    const dt = new Date(viewYear, viewMonth + 1, d);
    cells.push({
      day: d,
      inMonth: false,
      iso: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    });
  }

  const displayLabel = value && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`
    : "Select date";

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <span className="truncate font-medium">{displayLabel}</span>
        <Calendar className="h-3.5 w-3.5 text-slate-500 shrink-0" />
      </button>
      {open && (
        <div className="absolute left-0 mt-1.5 z-50 w-[256px] max-w-[calc(100vw-2.5rem)] rounded-2xl bg-white border border-slate-200 shadow-xl p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-black text-foreground">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="h-7 w-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="h-7 w-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((wd) => (
              <span key={wd} className="text-[10px] font-bold text-slate-400 py-1">
                {wd}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center">
            {cells.map((c) => {
              const isSelected = c.iso === value;
              return (
                <button
                  key={c.iso}
                  type="button"
                  onClick={() => {
                    onChange(c.iso);
                    setOpen(false);
                  }}
                  className={`h-7 w-full rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${isSelected
                    ? "bg-primary text-white font-bold shadow-xs"
                    : c.inMonth
                      ? "text-slate-800 hover:bg-primary-soft"
                      : "text-slate-300 hover:bg-slate-50"
                    }`}
                >
                  {c.day}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2 mt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
              className="text-[11px] font-bold text-slate-500 hover:text-rose-600 cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
                onChange(todayIso);
                setOpen(false);
              }}
              className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
            >
              Today
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function TimePickerDropdown({
  value,
  onChange,
}: {
  value: string; // HH:mm
  onChange: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const [curHour, curMin] = useMemo(() => {
    const parts = (value || "23:59").split(":");
    return [parts[0]?.padStart(2, "0") || "23", parts[1]?.padStart(2, "0") || "59"];
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
  const minutes = ["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55", "59"];

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <span className="truncate font-medium">{curHour}:{curMin}</span>
        <Clock className="h-3.5 w-3.5 text-slate-500 shrink-0" />
      </button>
      {open && (
        <div className="absolute right-0 mt-1.5 z-50 w-44 rounded-2xl bg-white border border-slate-200 shadow-xl p-2.5">
          <div className="grid grid-cols-2 gap-1.5 text-center mb-1.5">
            <span className="text-[10px] font-bold uppercase text-slate-400">Hour</span>
            <span className="text-[10px] font-bold uppercase text-slate-400">Min</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div className="max-h-40 overflow-y-auto space-y-0.5 pr-0.5">
              {hours.map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => onChange(`${h}:${curMin}`)}
                  className={`w-full py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${h === curHour
                    ? "bg-primary text-white font-bold"
                    : "text-slate-700 hover:bg-primary-soft"
                    }`}
                >
                  {h}
                </button>
              ))}
            </div>
            <div className="max-h-40 overflow-y-auto space-y-0.5 pr-0.5">
              {minutes.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    onChange(`${curHour}:${m}`);
                    setOpen(false);
                  }}
                  className={`w-full py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${m === curMin
                    ? "bg-primary text-white font-bold"
                    : "text-slate-700 hover:bg-primary-soft"
                    }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function NoticeActionsMenu({
  onView,
  onEdit,
  onDelete,
}: {
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  return (
    <div ref={menuRef} className="relative sm:hidden shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="h-7 w-7 rounded-lg flex items-center justify-center text-slate-500 hover:text-primary hover:bg-primary-soft transition-colors cursor-pointer"
        aria-label="Notice actions"
      >
        <MoreVertical className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 bottom-8 z-50 w-32 rounded-xl bg-white border border-slate-200 shadow-lg py-1">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onView();
            }}
            className="w-full px-3 py-1.5 text-left text-xs font-bold text-slate-700 hover:bg-primary-soft hover:text-primary flex items-center gap-2 cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5 shrink-0" />
            <span>View</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
            className="w-full px-3 py-1.5 text-left text-xs font-bold text-slate-700 hover:bg-primary-soft hover:text-primary flex items-center gap-2 cursor-pointer"
          >
            <Edit3 className="h-3.5 w-3.5 shrink-0" />
            <span>Edit</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
            className="w-full px-3 py-1.5 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer border-t border-slate-100"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            <span>Delete</span>
          </button>
        </div>
      )}
    </div>
  );
}

interface TeacherPackageItem {
  id?: string;
  title?: string;
  name?: string;
  grade?: string;
}

type PackagesApiResponse =
  | TeacherPackageItem[]
  | { packages?: TeacherPackageItem[]; data?: TeacherPackageItem[] };

interface ScheduleItem {
  period: string;
  time: string;
  course: string;
  courseId: string;
  topic: string;
  classRoom: string;
  deliveryMode: "physical" | "live_online";
  type: string;
  status: "completed" | "in_progress" | "upcoming";
  studentsCount: number;
  meetingUrl?: string;
  meetingId?: string;
  passcode?: string;
}

interface RawScheduleCourse {
  id?: string | null;
  title?: string | null;
}

interface RawTeacherScheduleItem {
  id?: string;
  period?: string | null;
  time?: string | null;
  course?: string | RawScheduleCourse | null;
  courseId?: string | null;
  title?: string | null;
  topic?: string | null;
  subject?: string | null;
  classRoom?: string | null;
  platform?: string | null;
  deliveryMode?: "physical" | "live_online" | null;
  type?: string | null;
  status?: string | null;
  studentsCount?: number | null;
  meetingUrl?: string | null;
  meetingLink?: string | null;
  meetingId?: string | null;
  passcode?: string | null;
  startTime?: string | null;
  endTime?: string | null;
}

function resolveScheduleCourseTitle(course: string | RawScheduleCourse | null | undefined, fallbackTitle?: string | null): string {
  if (typeof course === "string") {
    const trimmed = course.trim();
    if (trimmed) return trimmed;
  } else if (course && typeof course === "object" && typeof course.title === "string") {
    const trimmed = course.title.trim();
    if (trimmed) return trimmed;
  }
  if (typeof fallbackTitle === "string" && fallbackTitle.trim()) {
    return fallbackTitle.trim();
  }
  return "Live Class Session";
}

function formatScheduleTimeRange(startTime?: string | null, endTime?: string | null, fallbackTime?: string | null): string {
  if (typeof fallbackTime === "string" && fallbackTime.trim()) return fallbackTime.trim();
  const fmt = (iso?: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };
  const s = fmt(startTime);
  const e = fmt(endTime);
  if (s && e) return `${s} – ${e}`;
  return s || e || "Scheduled";
}

function normalizeScheduleStatus(rawStatus?: string | null): ScheduleItem["status"] {
  const s = String(rawStatus || "").trim().toUpperCase();
  if (s === "LIVE" || s === "IN_PROGRESS" || s === "ACTIVE") return "in_progress";
  if (s === "COMPLETED" || s === "ENDED" || s === "FINISHED" || s === "CANCELLED") return "completed";
  return "upcoming";
}

function normalizeTeacherScheduleItem(raw: RawTeacherScheduleItem, index: number): ScheduleItem {
  const courseObj = raw.course && typeof raw.course === "object" ? raw.course : null;
  const resolvedCourseId = String(raw.courseId || courseObj?.id || "");
  const resolvedMeetingUrl =
    (typeof raw.meetingUrl === "string" && raw.meetingUrl.trim() ? raw.meetingUrl.trim() : undefined) ||
    (typeof raw.meetingLink === "string" && raw.meetingLink.trim() ? raw.meetingLink.trim() : undefined);
  const resolvedCourseTitle = resolveScheduleCourseTitle(raw.course, raw.subject || raw.title);
  const resolvedTopic =
    (typeof raw.topic === "string" && raw.topic.trim() ? raw.topic.trim() : "") ||
    (typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : "") ||
    resolvedCourseTitle;
  const resolvedPlatform = typeof raw.platform === "string" && raw.platform.trim() ? raw.platform.trim() : "";
  const resolvedDeliveryMode: ScheduleItem["deliveryMode"] =
    raw.deliveryMode === "physical" || raw.deliveryMode === "live_online"
      ? raw.deliveryMode
      : resolvedMeetingUrl || resolvedPlatform
        ? "live_online"
        : "physical";

  return {
    period: (typeof raw.period === "string" && raw.period.trim()) || `Session ${index + 1}`,
    time: formatScheduleTimeRange(raw.startTime, raw.endTime, raw.time),
    course: resolvedCourseTitle,
    courseId: resolvedCourseId,
    topic: resolvedTopic,
    classRoom:
      (typeof raw.classRoom === "string" && raw.classRoom.trim()) ||
      (resolvedPlatform ? resolvedPlatform.replace(/_/g, " ") : "Online Studio"),
    deliveryMode: resolvedDeliveryMode,
    type: (typeof raw.type === "string" && raw.type.trim()) || "Live Class",
    status: normalizeScheduleStatus(raw.status),
    studentsCount: typeof raw.studentsCount === "number" && Number.isFinite(raw.studentsCount) ? raw.studentsCount : 0,
    meetingUrl: resolvedMeetingUrl,
    meetingId: typeof raw.meetingId === "string" && raw.meetingId.trim() ? raw.meetingId.trim() : undefined,
    passcode: typeof raw.passcode === "string" && raw.passcode.trim() ? raw.passcode.trim() : undefined,
  };
}

interface TeacherDashboardData {
  kpis?: {
    totalEnrolledStudents?: number;
    activeBatchesCount?: number;
    pendingReviewsCount?: number;
    liveSessionsTodayCount?: number;
  };
  todaySchedule?: ScheduleItem[];
}

interface TeacherViewsProps {
  initialTab?: "home" | "grading" | "assignments" | "analytics";
  initialSubTab?: "assignments" | "quizzes" | "resources";
}

export function TeacherViews({ initialTab = "home", initialSubTab = "assignments" }: TeacherViewsProps) {
  const {
    courses,
    assignments,
    submissions,
    fetchAssignments,
    fetchSubmissions,
    gradeSubmission,
    createAssignment,
    updateAssignment,
    deleteAssignment,
    createLesson,
    quizzes,
    createQuiz,
    updateQuiz,
    deleteQuiz,
    fetchQuizzes,
    announcements,
    createAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
    currentView,
    setCurrentView,
    setSelectedCourseId,
    currentUser,
    t,
    activeTenant,
    libraryResources,
    createLibraryResource,
    updateLibraryResource,
    deleteLibraryResource,
    recordResourceView,
    recordResourceDownload,
    fetchLibraryResources,
    loadCourseSyllabus,
    teacherProfile,
    refreshTeacherProfile,
    isFeatureEnabled,
    addToast
  } = useApp();

  // Tutor profile is hydrated and deduplicated via React Query in AppContext.
  // Subjects this tutor teaches: profile specializations + subjects of their own courses
  const teacherSubjectOptions: string[] = useMemo(() => {
    const set = new Set<string>();
    (teacherProfile?.specialization || "")
      .split(",")
      .map((s: string) => s.trim())
      .filter(Boolean)
      .forEach((s: string) => set.add(s));
    return Array.from(set);
  }, [teacherProfile]);

  // Filter courses strictly for this individual Tutor's workspace
  const teacherCourses: Course[] = useMemo(() => {
    const isGlobalAdmin = currentUser?.role === "admin" || currentUser?.role === "super_admin";
    if (isGlobalAdmin) return courses;
    const myProfileId = teacherProfile?.id;
    const matched = courses.filter(
      (c) =>
        (c.teacherId && myProfileId && c.teacherId === myProfileId) ||
        (c.teacherId && currentUser?.id && c.teacherId === currentUser.id) ||
        (c.teacherName && currentUser?.name && c.teacherName.toLowerCase() === currentUser.name.toLowerCase())
    );
    return matched.length > 0 ? matched : courses;
  }, [courses, currentUser, teacherProfile]);

  // Tutor's study packages — deduplicated by primitive userId via React Query (fixes x5 cascade)
  const teacherUserId = currentUser?.id && currentUser.id !== "unauthenticated" ? currentUser.id : "";
  const tutorPackagesQuery = useQuery({
    queryKey: queryKeys.teacherMyPackages(teacherUserId || "anon"),
    queryFn: async () => {
      try {
        const res = (await api.packages.getMyPackages()) as PackagesApiResponse;
        const list = Array.isArray(res) ? res : res?.packages || res?.data || [];
        if (Array.isArray(list) && list.length > 0) {
          return list;
        }
      } catch {
        // Fallback to public catalog below
      }
      try {
        const allRes = (await api.packages.getAll()) as PackagesApiResponse;
        const allList = Array.isArray(allRes) ? allRes : allRes?.packages || allRes?.data || [];
        return Array.isArray(allList) ? allList : [];
      } catch {
        return [] as TeacherPackageItem[];
      }
    },
    enabled: Boolean(teacherUserId),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const tutorPackages: TeacherPackageItem[] = useMemo(
    () => tutorPackagesQuery.data ?? [],
    [tutorPackagesQuery.data]
  );

  // Target Batch / Audience options for notices & announcements
  const teacherBatchOptions = useMemo(() => {
    const list: { label: string; value: string }[] = [
      { label: "👥 All Enrolled Students (All Batches)", value: "All Enrolled Students" },
    ];

    teacherCourses.forEach((c) => {
      const label = `📚 ${c.title}`;
      const value = c.title;
      if (!list.some((item) => item.value === value)) {
        list.push({ label, value });
      }
    });

    tutorPackages.forEach((pkg) => {
      const title = pkg.title || pkg.name;
      if (title && !list.some((item) => item.value === title)) {
        list.push({
          label: `📦 ${title}${pkg.grade ? ` (${pkg.grade})` : ""}`,
          value: title,
        });
      }
    });

    return list;
  }, [teacherCourses, tutorPackages]);

  // Only regular written assignments (excluding online quizzes which are handled in Quizzes tab)
  const writtenAssignments = useMemo(
    () => (assignments || []).filter((a) => a.topicName !== "ONLINE_QUIZ" && a.attachmentName !== "QUIZ_CONFIG"),
    [assignments]
  );

  const [activeTab, setActiveTab] = useState<"home" | "grading" | "assignments" | "analytics">(
    currentView === "assignments" || currentView === "quizzes" || currentView === "resources" || currentView === "materials" || currentView === "library"
      ? "assignments"
      : currentView === "submissions"
        ? "grading"
        : currentView === "analytics"
          ? "analytics"
          : initialTab
  );

  const [courseworkSubTab, setCourseworkSubTab] = useState<"assignments" | "quizzes" | "resources">(
    initialSubTab || (currentView === "quizzes" ? "quizzes" : currentView === "resources" || currentView === "materials" || currentView === "library" ? "resources" : "assignments")
  );
  const [isQuizModalOpen, setIsQuizModalOpen] = useState(false);
  const [quizToEdit, setQuizToEdit] = useState<Quiz | null>(null);
  const [previewQuiz, setPreviewQuiz] = useState<Quiz | null>(null);
  const [previewAnswers, setPreviewAnswers] = useState<QuizAttemptRecord["answers"]>({});
  const [previewResult, setPreviewResult] = useState<{ score: number; totalMarks: number } | null>(null);
  const [expandedQuizId, setExpandedQuizId] = useState<string | null>(null);

  // Resources & Tutes State
  const [isResourceModalOpen, setIsResourceModalOpen] = useState(false);
  const [resourceToEdit, setResourceToEdit] = useState<LibraryResource | null>(null);
  const [inspectingResource, setInspectingResource] = useState<LibraryResource | null>(null);
  const [protectedResourcePreviewUrl, setProtectedResourcePreviewUrl] = useState<string | null>(null);
  const [resourceTypeFilter, setResourceTypeFilter] = useState<"all" | "tute" | "past_paper" | "book">("all");
  const [resourceVisibilityFilter, setResourceVisibilityFilter] = useState<"all" | "public" | "subscribers_only">("all");
  const [resourceSearch, setResourceSearch] = useState<string>("");
  const [resourceViewerTab, setResourceViewerTab] = useState<"document" | "marking" | "toc">("document");

  useEffect(() => {
    let active = true;
    const fileUrl = inspectingResource?.fileUrl;
    const isPrivateApiFile = typeof fileUrl === 'string' && /^\/api\/resources\/files\/[0-9a-f-]{36}$/i.test(fileUrl);
    Promise.resolve().then(() => {
      if (active) setProtectedResourcePreviewUrl(null);
    });
    if (!isPrivateApiFile || !fileUrl) {
      return () => {
        active = false;
      };
    }
    let objectUrl: string | null = null;
    api.resources.getFileBlob(fileUrl).then((blob) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setProtectedResourcePreviewUrl(objectUrl);
    }).catch(() => {
      if (active) setProtectedResourcePreviewUrl(null);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [inspectingResource?.fileUrl]);
  const [resourceViewerPage, setResourceViewerPage] = useState<number>(1);
  const [resourceViewerZoom, setResourceViewerZoom] = useState<number>(100);
  const [isRefreshingResources, setIsRefreshingResources] = useState(false);
  const [isRefreshingQuizzes, setIsRefreshingQuizzes] = useState(false);

  // Extend Deadline State & Handler
  const [isExtendModalOpen, setIsExtendModalOpen] = useState(false);
  const [extendingItem, setExtendingItem] = useState<{ id: string; title: string; dueDate?: string; isQuiz?: boolean } | null>(null);
  const [extensionOption, setExtensionOption] = useState<"+4h" | "+6h" | "+24h" | "+48h" | "custom">("+6h");
  const [customExtensionDate, setCustomExtensionDate] = useState<string>("");
  const [isExtendingLoading, setIsExtendingLoading] = useState(false);

  const handleOpenExtendModal = (item: { id: string; title: string; dueDate?: string }, isQuiz: boolean = false) => {
    setExtendingItem({ ...item, isQuiz });
    setExtensionOption("+6h");
    setCustomExtensionDate("");
    setIsExtendModalOpen(true);
  };

  const handleConfirmExtendDeadline = async () => {
    if (!extendingItem) return;
    try {
      setIsExtendingLoading(true);
      const payload: { extensionHours?: number; newDueDate?: string } = {};
      if (extensionOption === "+4h") payload.extensionHours = 4;
      else if (extensionOption === "+6h") payload.extensionHours = 6;
      else if (extensionOption === "+24h") payload.extensionHours = 24;
      else if (extensionOption === "+48h") payload.extensionHours = 48;
      else if (extensionOption === "custom") {
        if (!customExtensionDate) {
          addToast({ type: "error", title: "Date Required", message: "Please select a custom deadline date & time." });
          setIsExtendingLoading(false);
          return;
        }
        payload.newDueDate = new Date(customExtensionDate).toISOString();
      }

      if (extendingItem.isQuiz) {
        await api.quizzes.extendDeadline(extendingItem.id, payload);
        await fetchQuizzes();
      } else {
        await api.assignments.extendDeadline(extendingItem.id, payload);
        await fetchAssignments();
      }

      addToast({
        type: "success",
        title: "Deadline Extended",
        message: `Successfully extended deadline for "${extendingItem.title}". Students now have more time to submit.`
      });
      setIsExtendModalOpen(false);
      setExtendingItem(null);
    } catch (err: unknown) {
      addToast({
        type: "error",
        title: "Extension Failed",
        message: err instanceof Error ? err.message : "Could not extend submission deadline."
      });
    } finally {
      setIsExtendingLoading(false);
    }
  };

  // Release Results Confirmation Modal State
  const [isReleaseConfirmModalOpen, setIsReleaseConfirmModalOpen] = useState(false);

  const handleConfirmRelease = () => {
    if (!activeSubmission) return;
    gradeSubmission(activeSubmission.id, Number(marksInput), feedbackInput, true);
    setIsReleaseConfirmModalOpen(false);
  };

  // Sync tab if currentView changes externally from sidebar
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      if (currentView === "assignments") {
        setActiveTab("assignments");
        setCourseworkSubTab("assignments");
      } else if (currentView === "quizzes") {
        setActiveTab("assignments");
        setCourseworkSubTab("quizzes");
      } else if (currentView === "resources" || currentView === "materials" || currentView === "library" || currentView === "tutes") {
        setActiveTab("assignments");
        setCourseworkSubTab("resources");
      } else if (currentView === "submissions") {
        setActiveTab("grading");
      } else if (currentView === "analytics") {
        setActiveTab("analytics");
      } else if (currentView === "dashboard") {
        setActiveTab("home");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentView]);

  // Fall back to assignments if an active sub-tab's feature flag is turned off
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      if (courseworkSubTab === "quizzes" && !isFeatureEnabled("sub_syllabus_quizzes") && !isFeatureEnabled("sub_assign_model_exams")) {
        setCourseworkSubTab("assignments");
      }
      if (courseworkSubTab === "resources" && !isFeatureEnabled("past_papers_library") && !isFeatureEnabled("sub_syllabus_past_papers")) {
        setCourseworkSubTab("assignments");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [courseworkSubTab, isFeatureEnabled]);

  // Lazy-load teacher library resources only when entering the Resources sub-tab
  const resourcesLoadedRef = useRef(false);
  useEffect(() => {
    if (activeTab === "assignments" && courseworkSubTab === "resources" && libraryResources.length === 0 && !resourcesLoadedRef.current) {
      resourcesLoadedRef.current = true;
      void fetchLibraryResources();
    }
  }, [activeTab, courseworkSubTab, libraryResources.length, fetchLibraryResources]);


  const [selectedSubId, setSelectedSubId] = useState<string>(submissions[0]?.id || "");
  const [subFilter, setSubFilter] = useState<"all" | "pending" | "marked" | "released">("pending");
  const [assignmentFilter, setAssignmentFilter] = useState<string>("all");
  const [marksInput, setMarksInput] = useState<number>(85);
  const [feedbackInput, setFeedbackInput] = useState<string>("");
  const [searchStudent, setSearchStudent] = useState<string>("");
  const [isAnswerSheetModalOpen, setIsAnswerSheetModalOpen] = useState(false);
  const [docZoom, setDocZoom] = useState<number>(100);
  const [privateDocPreview, setPrivateDocPreview] = useState<{ url: string; mimeType: string } | null>(null);
  const [isLoadingDocPreview, setIsLoadingDocPreview] = useState(false);
  const [docPreviewError, setDocPreviewError] = useState<string | null>(null);

  // Modals
  const [isCreateAsgModalOpen, setIsCreateAsgModalOpen] = useState(false);
  const [isCreateLessonModalOpen, setIsCreateLessonModalOpen] = useState(false);
  const [isCreateAnnouncementModalOpen, setIsCreateAnnouncementModalOpen] = useState(false);

  // Live Teacher Dashboard State
  const [dashboardData, setDashboardData] = useState<TeacherDashboardData | null>(null);
  const [isDashboardLoading, setIsDashboardLoading] = useState(false);

  const loadTeacherDashboard = async () => {
    try {
      setIsDashboardLoading(true);
      const res = await api.teachers.getDashboard();
      if (res && res.success && res.data) {
        const rawData = res.data as TeacherDashboardData & { todaySchedule?: RawTeacherScheduleItem[] };
        const normalizedSchedule: ScheduleItem[] = Array.isArray(rawData.todaySchedule)
          ? rawData.todaySchedule.map((item, idx) => normalizeTeacherScheduleItem(item, idx))
          : [];
        setDashboardData({
          ...rawData,
          todaySchedule: normalizedSchedule,
        });
      }
    } catch (err) {
      console.warn("Could not load teacher dashboard from backend:", err);
    } finally {
      setIsDashboardLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (activeTab === "home") {
      Promise.resolve().then(() => {
        if (!cancelled) {
          void loadTeacherDashboard();
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  // Live Class Stream Modal State
  const [liveClassSession, setLiveClassSession] = useState<{
    course: string;
    courseId?: string;
    topic: string;
    time: string;
    period: string;
    classRoom: string;
    deliveryMode: "physical" | "live_online";
    meetingUrl?: string;
    meetingId?: string;
    passcode?: string;
    studentsCount: number;
    status: "completed" | "in_progress" | "upcoming";
  } | null>(null);

  const [copiedInvite, setCopiedInvite] = useState(false);

  const handleCopyInvite = (url?: string) => {
    const link = url || "https://meet.google.com/lms-math-13";
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(link);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2500);
    }
  };

  // New assignment form state
  const [newTitle, setNewTitle] = useState("");
  const [newTopic, setNewTopic] = useState("Unit 1: Quadratic Functions");
  const [customTopic, setCustomTopic] = useState("");
  const [newDueDate, setNewDueDate] = useState(() => getDefaultFutureDueDate(7));
  const [newMaxMarks, setNewMaxMarks] = useState(100);
  const [newInstructions, setNewInstructions] = useState("");
  const [newCourseId, setNewCourseId] = useState(teacherCourses[0]?.id || courses[0]?.id || "");
  const [asgPdfFile, setAsgPdfFile] = useState<{ name: string; size: string } | null>(null);
  const [asgUploadFile, setAsgUploadFile] = useState<File | null>(null);

  // Edit assignment form state
  const [isEditAsgModalOpen, setIsEditAsgModalOpen] = useState(false);
  const [editingAsgId, setEditingAsgId] = useState("");
  const [editCourseId, setEditCourseId] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editTopic, setEditTopic] = useState("");
  const [editCustomTopic, setEditCustomTopic] = useState("");
  const [editMaxMarks, setEditMaxMarks] = useState(100);
  const [editDueDate, setEditDueDate] = useState("");
  const [editInstructions, setEditInstructions] = useState("");
  const [editAsgPdfFile, setEditAsgPdfFile] = useState<{ name: string; size: string } | null>(null);
  const [editAsgUploadFile, setEditAsgUploadFile] = useState<File | null>(null);

  // Dynamically extract syllabus units & topics for the chosen assignment course
  const currentAsgCourse = teacherCourses.find((c) => c.id === newCourseId) || courses.find((c) => c.id === newCourseId) || teacherCourses[0] || courses[0];
  const asgAvailableTopics = useMemo(() => {
    if (!currentAsgCourse?.units || currentAsgCourse.units.length === 0) return [];
    return currentAsgCourse.units.flatMap((u) =>
      u.topics.map((t) => `${u.title} • ${t.title}`)
    );
  }, [currentAsgCourse]);

  const currentEditAsgCourse = courses.find((c) => c.id === editCourseId) || courses[0];
  const editAsgAvailableTopics = useMemo(() => {
    if (!currentEditAsgCourse?.units || currentEditAsgCourse.units.length === 0) return [];
    return currentEditAsgCourse.units.flatMap((u) =>
      u.topics.map((t) => `${u.title} • ${t.title}`)
    );
  }, [currentEditAsgCourse]);

  // Filter study materials & past papers uploaded by or belonging to this teacher
  const myTeacherResources: LibraryResource[] = useMemo(() => {
    return libraryResources.filter((r) => {
      const isAuthor =
        r.author === currentUser?.name ||
        (teacherProfile?.id && r.teacherId === teacherProfile.id) ||
        r.teacherId === currentUser?.id ||
        Boolean(r.isOwner);
      const isSubjectMatch = teacherCourses.some(
        (c) =>
          (r.subject && c.subjectId === r.subject) ||
          (r.subject && c.title.toLowerCase().includes(r.subject.toLowerCase())) ||
          (r.subject && r.subject.toLowerCase().includes(c.title.toLowerCase()))
      );
      return isAuthor || isSubjectMatch || r.id.startsWith("lib_") || r.id.startsWith("tute_") || r.id.startsWith("pp_");
    });
  }, [libraryResources, currentUser, teacherCourses]);

  const filteredTeacherResources: LibraryResource[] = useMemo(() => {
    return myTeacherResources.filter((r) => {
      if (resourceTypeFilter !== "all" && r.resourceType !== resourceTypeFilter) return false;
      if (resourceVisibilityFilter !== "all" && r.visibility !== resourceVisibilityFilter) return false;
      if (resourceSearch.trim()) {
        const q = resourceSearch.toLowerCase();
        return (
          r.title.toLowerCase().includes(q) ||
          (r.topic && r.topic.toLowerCase().includes(q)) ||
          r.subject.toLowerCase().includes(q) ||
          (r.description && r.description.toLowerCase().includes(q)) ||
          (r.year && String(r.year).includes(q))
        );
      }
      return true;
    });
  }, [myTeacherResources, resourceTypeFilter, resourceVisibilityFilter, resourceSearch]);

  const handleDownloadResource = async (resource: LibraryResource) => {
    try {
      const downloaded = await downloadResourceDocument(resource);
      if (!downloaded) {
        addToast({ type: "error", title: t.common.fileDownloadFailedTitle, message: t.common.fileDownloadFailed });
        return;
      }
      recordResourceDownload(resource.id);
    } catch {
      addToast({ type: "error", title: t.common.fileDownloadFailedTitle, message: t.common.fileDownloadFailed });
    }
  };

  // New lesson form state with full multi-format upload support
  const [lessonCourseId, setLessonCourseId] = useState(courses[0]?.id || "");
  const [lessonUnitId, setLessonUnitId] = useState("");
  const [lessonTopicId, setLessonTopicId] = useState("");
  const [lessonTitle, setLessonTitle] = useState("");
  const [lessonDescription, setLessonDescription] = useState("");
  const [lessonContentType, setLessonContentType] = useState<"pdf" | "slides" | "video" | "rich_text">("pdf");
  const [lessonBody, setLessonBody] = useState("");
  const [lessonVideoUrl, setLessonVideoUrl] = useState("");
  const [lessonVideoDuration, setLessonVideoDuration] = useState("45 mins");
  const [lessonSlidesCount, setLessonSlidesCount] = useState<number>(10);
  const [uploadedMainFile, setUploadedMainFile] = useState<{ name: string; size: string; type: string } | null>(null);
  const [supplementaryFiles, setSupplementaryFiles] = useState<{ name: string; size: string; type: string }[]>([]);

  // Synchronize target units and topics based on selected course
  const currentLessonCourse = courses.find((c) => c.id === lessonCourseId) || courses[0];
  const currentUnits = currentLessonCourse?.units || [];
  const activeSelectedUnit = currentUnits.find((u) => u.id === lessonUnitId) || currentUnits[0];
  const currentTopics = activeSelectedUnit?.topics || [];
  const activeSelectedTopic = currentTopics.find((t) => t.id === lessonTopicId) || currentTopics[0];

  // Hydrate full course syllabus on demand when opening course-dependent modals
  useEffect(() => {
    if (isCreateAsgModalOpen && currentAsgCourse && !currentAsgCourse.syllabusLoaded) {
      void loadCourseSyllabus(currentAsgCourse.id);
    }
  }, [isCreateAsgModalOpen, currentAsgCourse, loadCourseSyllabus]);

  useEffect(() => {
    if (isEditAsgModalOpen && currentEditAsgCourse && !currentEditAsgCourse.syllabusLoaded) {
      void loadCourseSyllabus(currentEditAsgCourse.id);
    }
  }, [isEditAsgModalOpen, currentEditAsgCourse, loadCourseSyllabus]);

  useEffect(() => {
    if (isCreateLessonModalOpen && currentLessonCourse && !currentLessonCourse.syllabusLoaded) {
      void loadCourseSyllabus(currentLessonCourse.id);
    }
  }, [isCreateLessonModalOpen, currentLessonCourse, loadCourseSyllabus]);

  const handleMainFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const sizeStr = (file.size / (1024 * 1024)).toFixed(1) + " MB";
      const fileExt = file.name.split(".").pop()?.toUpperCase() || "PDF";
      setUploadedMainFile({
        name: file.name,
        size: sizeStr,
        type: fileExt
      });
      if (!lessonTitle) {
        const cleanName = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ");
        setLessonTitle(cleanName);
      }
    }
  };

  const handleSupplementaryFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const sizeStr = (file.size / (1024 * 1024)).toFixed(1) + " MB";
      const fileExt = file.name.split(".").pop()?.toUpperCase() || "PDF";
      setSupplementaryFiles((prev) => [
        ...prev,
        { name: file.name, size: sizeStr, type: fileExt }
      ]);
    }
  };

  const removeSupplementaryFile = (index: number) => {
    setSupplementaryFiles((prev) => prev.filter((_, i) => i !== index));
  };

  // New announcement / notice form state
  const [annTitle, setAnnTitle] = useState("");
  const [annMessage, setAnnMessage] = useState("");
  const [annAudience, setAnnAudience] = useState("All Enrolled Students");
  const [customAudience, setCustomAudience] = useState("");
  const [annPriority, setAnnPriority] = useState<"normal" | "high">("normal");

  // Edit announcement / notice state
  const [editingNotice, setEditingNotice] = useState<Announcement | null>(null);
  const [isEditAnnouncementModalOpen, setIsEditAnnouncementModalOpen] = useState(false);
  const [editAnnTitle, setEditAnnTitle] = useState("");
  const [editAnnMessage, setEditAnnMessage] = useState("");
  const [editAnnAudience, setEditAnnAudience] = useState("All Enrolled Students");
  const [editCustomAudience, setEditCustomAudience] = useState("");
  const [editAnnPriority, setEditAnnPriority] = useState<"normal" | "high">("normal");

  // View announcement modal state
  const [viewingNotice, setViewingNotice] = useState<Announcement | null>(null);

  const QUICK_FEEDBACK_PILLS = [
    "Excellent derivation with clear step-by-step mathematical working!",
    "Good attempt; please double-check calculations in question 2.",
    "Formula applied correctly, but final units or graph notation are missing.",
    "Partially correct. Please revisit syllabus unit theory before the exam.",
    "Incomplete submission. Please resubmit the remaining questions.",
  ];

  const getALGrade = (score: number, max: number) => {
    const pct = max > 0 ? (score / max) * 100 : 0;
    if (pct >= 75) return { grade: "A", label: "Distinction", color: "text-emerald-700 bg-emerald-50 border-emerald-300" };
    if (pct >= 65) return { grade: "B", label: "Very Good", color: "text-blue-700 bg-blue-50 border-blue-300" };
    if (pct >= 55) return { grade: "C", label: "Credit", color: "text-amber-700 bg-amber-50 border-amber-300" };
    if (pct >= 35) return { grade: "S", label: "Ordinary Pass", color: "text-orange-700 bg-orange-50 border-orange-300" };
    return { grade: "F", label: "Referral / Weak", color: "text-rose-700 bg-rose-50 border-rose-300" };
  };

  // Filtered submissions for Grading Desk
  const filteredSubmissions = submissions.filter((s) => {
    if (assignmentFilter !== "all" && s.assignmentId !== assignmentFilter) return false;
    if (searchStudent.trim() && !s.studentName.toLowerCase().includes(searchStudent.toLowerCase())) return false;
    if (subFilter === "pending") return s.status === "submitted";
    if (subFilter === "marked") return s.status === "marked";
    if (subFilter === "released") return s.status === "result_released";
    return true;
  });

  const activeSubmission =
    submissions.find((s) => s.id === selectedSubId) || filteredSubmissions[0] || submissions[0];

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;
    const url = activeSubmission?.fileAttachmentUrl;

    if (!isAnswerSheetModalOpen || !url || !url.startsWith("/api/")) {
      Promise.resolve().then(() => {
        if (cancelled) return;
        setPrivateDocPreview(null);
        setDocPreviewError(null);
        setIsLoadingDocPreview(false);
      });
      return () => {
        cancelled = true;
      };
    }

    Promise.resolve().then(() => {
      if (cancelled) return;
      setIsLoadingDocPreview(true);
      setDocPreviewError(null);
    });

    api.privateFiles
      .fetchBlobUrl(url)
      .then((res) => {
        if (cancelled) {
          URL.revokeObjectURL(res.url);
          return;
        }
        createdUrl = res.url;
        setPrivateDocPreview(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setPrivateDocPreview(null);
          setDocPreviewError(err instanceof Error ? err.message : "Could not load file preview.");
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingDocPreview(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [isAnswerSheetModalOpen, activeSubmission?.fileAttachmentUrl]);

  // Update inputs when active submission changes
  useEffect(() => {
    let cancelled = false;
    if (activeSubmission) {
      Promise.resolve().then(() => {
        if (cancelled) return;
        setMarksInput(activeSubmission.marksObtained ?? Math.round(activeSubmission.maxMarks * 0.85));
        setFeedbackInput(activeSubmission.teacherFeedback || "");
      });
    }
    return () => {
      cancelled = true;
    };
  }, [activeSubmission]);

  const handleSaveGrade = (release: boolean) => {
    if (!activeSubmission) return;
    gradeSubmission(activeSubmission.id, Number(marksInput), feedbackInput, release);
  };

  const handleGradeAndNext = (release: boolean) => {
    if (!activeSubmission) return;
    gradeSubmission(activeSubmission.id, Number(marksInput), feedbackInput, release);
    const currentIndex = filteredSubmissions.findIndex((s) => s.id === activeSubmission.id);
    if (currentIndex >= 0 && currentIndex < filteredSubmissions.length - 1) {
      setSelectedSubId(filteredSubmissions[currentIndex + 1].id);
    }
  };

  const handleBatchRelease = () => {
    const draftSubs = submissions.filter((s) => s.status === "marked");
    if (draftSubs.length === 0) return;
    draftSubs.forEach((sub) => {
      gradeSubmission(
        sub.id,
        sub.marksObtained ?? Math.round(sub.maxMarks * 0.75),
        sub.teacherFeedback || "Evaluated by tutor.",
        true
      );
    });
  };

  const handleAsgFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const sizeStr = (file.size / (1024 * 1024)).toFixed(1) + " MB";
      setAsgPdfFile({ name: file.name, size: sizeStr });
      setAsgUploadFile(file);
    }
  };

  const handleEditAsgFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const sizeStr = (file.size / (1024 * 1024)).toFixed(1) + " MB";
      setEditAsgPdfFile({ name: file.name, size: sizeStr });
      setEditAsgUploadFile(file);
    }
  };

  const handleOpenEditAssignment = (asg: Assignment) => {
    setEditingAsgId(asg.id);
    setEditCourseId(asg.courseId || courses[0]?.id || "");
    setEditTitle(asg.title);
    setEditTopic(asg.topicName);
    setEditMaxMarks(asg.maxMarks);
    setEditDueDate(asg.dueDate);
    setEditInstructions(asg.instructions);
    if (asg.attachmentName) {
      setEditAsgPdfFile({ name: asg.attachmentName, size: "PDF Document" });
      setEditAsgUploadFile(null);
    } else {
      setEditAsgPdfFile(null);
      setEditAsgUploadFile(null);
    }
    setIsEditAsgModalOpen(true);
  };

  const requirePackageCourseForAction = (actionLabel: string): boolean => {
    if (teacherCourses.length === 0) {
      addToast({
        type: "warning",
        title: "Create a Package First",
        message: `Please create a Package in Tutor Connect before creating ${actionLabel}.`,
      });
      return false;
    }
    return true;
  };

  const handleCreateAssignmentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle) return;
    if (!requirePackageCourseForAction("an assignment")) return;
    const targetCourse = teacherCourses.find((c) => c.id === newCourseId) || teacherCourses[0];
    if (!targetCourse) return;
    const finalTopic = newTopic === "__custom__" ? customTopic || "General Topic" : newTopic;
    createAssignment({
      courseId: targetCourse.id,
      subjectName: targetCourse.title,
      title: newTitle,
      topicName: finalTopic,
      dueDate: newDueDate,
      maxMarks: Number(newMaxMarks),
      instructions: newInstructions,
      attachmentName: asgPdfFile?.name
    }, asgUploadFile || undefined);
    setIsCreateAsgModalOpen(false);
    setNewTitle("");
    setNewDueDate(getDefaultFutureDueDate(7));
    setNewInstructions("");
    setCustomTopic("");
    setAsgPdfFile(null);
    setAsgUploadFile(null);
  };

  const handleUpdateAssignmentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAsgId || !editTitle) return;
    const targetCourse = courses.find((c) => c.id === editCourseId) || courses[0];
    const finalTopic = editTopic === "__custom__" ? editCustomTopic || "General Topic" : editTopic;
    updateAssignment(editingAsgId, {
      courseId: targetCourse?.id || editCourseId,
      subjectName: targetCourse?.title,
      title: editTitle,
      topicName: finalTopic,
      dueDate: editDueDate,
      maxMarks: Number(editMaxMarks),
      instructions: editInstructions,
      attachmentName: editAsgPdfFile ? editAsgPdfFile.name : undefined
    }, editAsgUploadFile || undefined);
    setIsEditAsgModalOpen(false);
  };

  const handleCreateLessonSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonTitle) return;
    const targetCourse = courses.find((c) => c.id === lessonCourseId) || courses[0];
    const targetUnit = targetCourse.units.find((u) => u.id === lessonUnitId) || targetCourse.units[0];
    const targetTopic = targetUnit?.topics.find((t) => t.id === lessonTopicId) || targetUnit?.topics[0];

    const allAttachments = [...supplementaryFiles];
    if (uploadedMainFile) {
      allAttachments.unshift(uploadedMainFile);
    }

    let generatedBody = lessonBody;
    if (!generatedBody.trim()) {
      if (lessonContentType === "pdf") {
        generatedBody = `Official curriculum PDF study guide: ${uploadedMainFile?.name || "Curriculum_Lecture_Guide.pdf"}\n\nStudents can read and download this comprehensive reference material with worked examples and exercise problems.`;
      } else if (lessonContentType === "slides") {
        generatedBody = `Presentation Slide Deck (${lessonSlidesCount} slides)\nFile: ${uploadedMainFile?.name || "Presentation_Slides.pptx"}\n\nReview each slide deck step-by-step for key diagrams, definitions, and exam techniques.`;
      } else if (lessonContentType === "video") {
        generatedBody = `Classroom Video Recording (${lessonVideoDuration})\nVideo Link: ${lessonVideoUrl || "https://meet.google.com/class-recording"}\nFile: ${uploadedMainFile?.name || "Video Lecture"}\n\nFull HD classroom lecture covering core principles, step-by-step problem solving, and past paper proofs.`;
      } else {
        generatedBody = "Detailed lecture material, definitions, and theory study notes.";
      }
    }

    if (targetUnit && targetTopic) {
      createLesson(targetCourse.id, targetUnit.id, targetTopic.id, {
        title: lessonTitle,
        description: lessonDescription || (lessonContentType === "pdf" ? "Coursework PDF study material" : lessonContentType === "slides" ? "Classroom presentation slides" : lessonContentType === "video" ? "Classroom video recording" : "Interactive theory lecture"),
        contentType: lessonContentType,
        contentBody: generatedBody,
        videoUrl: lessonVideoUrl,
        slidesCount: lessonSlidesCount,
        attachments: allAttachments
      });
    }

    setIsCreateLessonModalOpen(false);
    setLessonTitle("");
    setLessonDescription("");
    setLessonBody("");
    setLessonVideoUrl("");
    setUploadedMainFile(null);
    setSupplementaryFiles([]);
  };

  const handleCreateAnnouncementSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim()) return;
    const resolvedAudience =
      annAudience === "__custom__"
        ? (customAudience.trim() || "All Enrolled Students")
        : annAudience;

    createAnnouncement({
      title: annTitle.trim(),
      message: annMessage.trim(),
      targetAudience: resolvedAudience,
      priority: annPriority,
      authorName: currentUser.name || activeTenant?.adminName || "Tutor",
      authorRole: "Tutor"
    });
    setIsCreateAnnouncementModalOpen(false);
    setAnnTitle("");
    setAnnMessage("");
    setCustomAudience("");
    setAnnAudience("All Enrolled Students");
  };

  const handleOpenEditNotice = (notice: Announcement) => {
    setEditingNotice(notice);
    setEditAnnTitle(notice.title);
    setEditAnnMessage(notice.message);
    const match = teacherBatchOptions.some((opt) => opt.value === notice.targetAudience);
    if (match) {
      setEditAnnAudience(notice.targetAudience);
      setEditCustomAudience("");
    } else {
      setEditAnnAudience("__custom__");
      setEditCustomAudience(notice.targetAudience);
    }
    setEditAnnPriority(notice.priority === "urgent" || notice.priority === "high" ? "high" : "normal");
    setIsEditAnnouncementModalOpen(true);
  };

  const handleEditAnnouncementSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingNotice || !editAnnTitle.trim()) return;
    const resolvedAudience =
      editAnnAudience === "__custom__"
        ? (editCustomAudience.trim() || "All Enrolled Students")
        : editAnnAudience;

    updateAnnouncement(editingNotice.id, {
      title: editAnnTitle.trim(),
      message: editAnnMessage.trim(),
      targetAudience: resolvedAudience,
      priority: editAnnPriority
    });
    setIsEditAnnouncementModalOpen(false);
    setEditingNotice(null);
    setEditCustomAudience("");
  };

  const handleDeleteNotice = (id: string) => {
    deleteAnnouncement(id);
  };

  // Sri Lanka G.C.E A/L Grade Distribution (Calculated from real submissions)
  const gradeDistribution = useMemo(() => {
    let a = 0, b = 0, c = 0, s = 0, w = 0;
    submissions.forEach((sub) => {
      if (sub.marksObtained != null) {
        const score = (Number(sub.marksObtained) / (Number(sub.maxMarks) || 100)) * 100;
        if (!isNaN(score)) {
          if (score >= 75) a++;
          else if (score >= 65) b++;
          else if (score >= 55) c++;
          else if (score >= 40) s++;
          else w++;
        }
      }
    });
    return [
      { grade: "A (75-100%)", count: a, fill: "var(--color-primary)" },
      { grade: "B (65-74%)", count: b, fill: "var(--color-secondary)" },
      { grade: "C (55-64%)", count: c, fill: "var(--color-accent)" },
      { grade: "S (40-54%)", count: s, fill: "#e59f20" },
      { grade: "W (<40%)", count: w, fill: "#e11d48" }
    ];
  }, [submissions]);

  const studentRoster = useMemo(() => {
    const studentMap = new Map<string, { name: string; index: string; class: string; submitted: number; totalScore: number; gradedCount: number }>();
    submissions.forEach((sub) => {
      const studentId = sub.studentId || sub.studentName || "student";
      const existing = studentMap.get(studentId) || {
        name: sub.studentName || "Student",
        index: sub.studentId?.slice(-8).toUpperCase() || "STU-001",
        class: sub.assignmentTitle || "Enrolled Course",
        submitted: 0,
        totalScore: 0,
        gradedCount: 0,
      };
      existing.submitted += 1;
      if (sub.marksObtained != null) {
        const score = (Number(sub.marksObtained) / (Number(sub.maxMarks) || 100)) * 100;
        if (!isNaN(score)) {
          existing.totalScore += score;
          existing.gradedCount += 1;
        }
      }
      studentMap.set(studentId, existing);
    });

    return Array.from(studentMap.values()).map((st) => {
      const avg = st.gradedCount > 0 ? Math.round(st.totalScore / st.gradedCount) : null;
      let status = "Enrolled";
      if (avg !== null) {
        if (avg >= 75) status = "Distinction";
        else if (avg >= 65) status = "Merit";
        else if (avg >= 55) status = "Credit";
        else status = "Pass";
      }
      return {
        name: st.name,
        index: st.index,
        class: st.class,
        submitted: st.submitted,
        avg: avg !== null ? `${avg}%` : "Pending",
        status,
      };
    });
  }, [submissions]);

  const benchmarkStats = useMemo(() => {
    if (submissions.length === 0) {
      return { classAvg: "N/A", onTimeRate: "N/A", needingSupport: 0 };
    }
    let totalScore = 0;
    let gradedCount = 0;
    let onTimeCount = 0;
    let needingSupport = 0;

    submissions.forEach((s) => {
      if (s.marksObtained != null) {
        const score = (Number(s.marksObtained) / (Number(s.maxMarks) || 100)) * 100;
        if (!isNaN(score)) {
          totalScore += score;
          gradedCount += 1;
          if (score < 50) needingSupport += 1;
        }
      }
      if (s.status !== "not_submitted") {
        onTimeCount += 1;
      }
    });

    const classAvg = gradedCount > 0 ? `${(totalScore / gradedCount).toFixed(1)}%` : "N/A";
    const onTimeRate = `${((onTimeCount / submissions.length) * 100).toFixed(1)}%`;

    return { classAvg, onTimeRate, needingSupport };
  }, [submissions]);

  // Executive Overview KPIs (Powered by live cloud database)
  const totalEnrolledStudents = dashboardData?.kpis?.totalEnrolledStudents ?? 0;
  const activeBatchesCount = dashboardData?.kpis?.activeBatchesCount ?? teacherCourses.length;
  const pendingReviewsCount = dashboardData?.kpis?.pendingReviewsCount ?? submissions.filter((s) => s.status === "submitted").length;

  const currentSchedule: ScheduleItem[] = dashboardData?.todaySchedule || [];

  const liveSessionsTodayCount = dashboardData?.kpis?.liveSessionsTodayCount ?? currentSchedule.length;
  const liveNowSession = currentSchedule.find((s) => s.status === "in_progress");

  return (
    <div className="space-y-1.5 sm:space-y-6 animate-in fade-in duration-300">
      {/* Teacher Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 pb-2 sm:pb-4 border-b border-border">
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h1 className="text-xl sm:text-2xl font-black text-foreground leading-tight">
              {currentView === "submissions"
                ? "Submissions & Grading Desk"
                : activeTab === "assignments"
                  ? (courseworkSubTab === "quizzes"
                    ? "Interactive MCQ Quizzes"
                    : courseworkSubTab === "resources"
                      ? "Resource, Past Paper & Tute Upload Hub"
                      : "Course Assignments")
                  : "Teaching Studio"}
            </h1>
            {(currentView === "submissions" || (activeTab === "assignments" && courseworkSubTab === "resources")) && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  if (currentView === "submissions") {
                    await fetchSubmissions?.();
                    await fetchAssignments?.();
                  } else {
                    setIsRefreshingResources(true);
                    await fetchLibraryResources();
                    setIsRefreshingResources(false);
                  }
                }}
                disabled={activeTab === "assignments" && courseworkSubTab === "resources" && isRefreshingResources}
                className="h-8 w-8 sm:h-9 sm:w-auto px-0 sm:px-3 rounded-xl border-slate-200 text-xs font-bold text-slate-700 hover:text-primary hover:bg-slate-50 flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs shrink-0"
                title={currentView === "submissions" ? "Refresh Submissions from Cloud Database" : "Refresh Study Materials"}
                aria-label={currentView === "submissions" ? "Refresh Submissions" : "Refresh Study Materials"}
              >
                <RefreshCw className={`h-3.5 w-3.5 text-primary ${activeTab === "assignments" && courseworkSubTab === "resources" && isRefreshingResources ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">
                  {activeTab === "assignments" && courseworkSubTab === "resources" && isRefreshingResources ? "Refreshing..." : "Refresh"}
                </span>
              </Button>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {currentView === "submissions"
              ? "Review student submissions, assign marks based on curriculum rubrics, and release results."
              : activeTab === "assignments"
                ? (courseworkSubTab === "quizzes"
                  ? "Build, test, and publish interactive multiple choice diagnostic quizzes."
                  : courseworkSubTab === "resources"
                    ? "Publish class tutes, past papers, model exams, and revision guides. Set access controls (Public or Subscribers Only)."
                    : "Publish and manage coursework assignments, problem sets, and submission deadlines.")
                : "Overview of your classes, student performance analytics, and institutional activity."}
          </p>
        </div>

      </div>


      {/* HOME VIEW: TEACHER DAILY COCKPIT & OPERATIONS DASHBOARD */}
      {activeTab === "home" && (
        <div className="space-y-6">
          {/* Quick Action Hub Bar */}
          <div className="bg-gradient-to-r from-primary via-primary to-primary rounded-2xl p-4 sm:p-5 text-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-4">
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] sm:text-xs text-white/85 font-semibold truncate">
                  Welcome back, {currentUser?.name || "Teacher"}
                </span>
                <button
                  type="button"
                  onClick={() => loadTeacherDashboard()}
                  disabled={isDashboardLoading}
                  className="sm:hidden h-8 w-8 rounded-lg bg-white/15 hover:bg-white/25 text-white border border-white/20 flex items-center justify-center shrink-0 cursor-pointer backdrop-blur-xs disabled:opacity-60"
                  title="Refresh Studio Dashboard"
                  aria-label="Refresh Studio Dashboard"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isDashboardLoading ? "animate-spin" : ""}`} />
                </button>
              </div>
              <h2 className="text-base sm:text-lg font-black text-white mt-1 leading-snug">
                Teaching &amp; Assessment Control Center
              </h2>
              <p className="text-[11px] sm:text-xs text-white/80 mt-0.5 leading-relaxed">
                Manage today&apos;s lectures, evaluate incoming submissions, and update your batch syllabi.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2.5 w-full md:w-auto shrink-0">
              <Button
                onClick={() => loadTeacherDashboard()}
                disabled={isDashboardLoading}
                className="hidden sm:inline-flex bg-white/15 hover:bg-white/25 text-white border border-white/20 font-bold text-xs cursor-pointer backdrop-blur-xs items-center gap-1.5"
                title="Refresh Studio Dashboard from Cloud Database"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isDashboardLoading ? "animate-spin" : ""}`} />
                {isDashboardLoading ? "Refreshing..." : "Refresh"}
              </Button>
              <Button
                onClick={() => {
                  if (!requirePackageCourseForAction("an assignment")) return;
                  setIsCreateAsgModalOpen(true);
                }}
                className="col-span-2 sm:col-span-1 w-full sm:w-auto justify-center h-8 sm:h-10 px-2.5 sm:px-4 rounded-lg sm:rounded-xl bg-white text-primary hover:bg-emerald-50 font-bold text-[11px] sm:text-xs shadow-xs cursor-pointer"
              >
                <Plus className="h-3 w-3 sm:h-3.5 sm:w-3.5 mr-1 shrink-0" /> Create Assignment
              </Button>
              <Button
                onClick={() => setIsCreateLessonModalOpen(true)}
                className={`${isFeatureEnabled("sub_batches_announcements") ? "" : "col-span-2"} w-full sm:w-auto justify-center h-8 sm:h-10 px-2.5 sm:px-4 rounded-lg sm:rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/20 font-bold text-[11px] sm:text-xs cursor-pointer backdrop-blur-xs`}
              >
                <UploadCloud className="h-3 w-3 sm:h-3.5 sm:w-3.5 mr-1 shrink-0" /> Add Lesson
              </Button>
              {isFeatureEnabled("sub_batches_announcements") && (
                <Button
                  onClick={() => setIsCreateAnnouncementModalOpen(true)}
                  className="w-full sm:w-auto justify-center h-8 sm:h-10 px-2.5 sm:px-4 rounded-lg sm:rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/20 font-bold text-[11px] sm:text-xs cursor-pointer backdrop-blur-xs"
                >
                  <Bell className="h-3 w-3 sm:h-3.5 sm:w-3.5 mr-1 shrink-0" /> Post Notice
                </Button>
              )}
            </div>
          </div>

          {/* Top 4 Executive KPI Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
            {/* Card 1: Total Enrolled Students */}
            <Card
              onClick={() => setCurrentView("connect")}
              className="border-border bg-white hover:border-primary-soft-border hover:bg-emerald-50/20 transition-all duration-200 shadow-2xs hover:shadow-xs group cursor-pointer h-full"
            >
              <CardContent className="p-3 sm:p-4 h-full flex flex-col justify-between gap-2">
                <div className="flex items-start justify-between gap-1.5">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 leading-tight">
                    Enrolled Students
                  </span>
                  <div className="h-7 w-7 sm:h-10 sm:w-10 rounded-lg sm:rounded-2xl bg-primary-soft text-primary flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <Users className="h-3.5 w-3.5 sm:h-5 sm:w-5" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <span className="text-xl sm:text-2xl font-black text-foreground leading-none">
                      {totalEnrolledStudents}
                    </span>
                    <Badge variant="outline" className="text-[8px] sm:text-[10px] !px-1.5 !py-0 sm:!px-2 sm:!py-0.5 leading-tight font-semibold text-emerald-700 bg-emerald-50 border-emerald-200 whitespace-nowrap">
                      {totalEnrolledStudents > 0 ? "Active" : "None"}
                    </Badge>
                  </div>
                  <p className="text-[10px] sm:text-[11px] text-primary font-semibold flex items-center gap-0.5 sm:gap-1 whitespace-nowrap">
                    <span>Subscribers Roster</span> <ChevronRight className="h-3 w-3 shrink-0" />
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Card 2: Active Batches */}
            <Card
              onClick={() => {
                if (teacherCourses[0]?.id) {
                  setSelectedCourseId(teacherCourses[0].id);
                  setCurrentView("course-detail");
                }
              }}
              className="border-border bg-white hover:border-primary-soft-border transition-all duration-200 shadow-2xs hover:shadow-xs group cursor-pointer h-full"
            >
              <CardContent className="p-3 sm:p-4 h-full flex flex-col justify-between gap-2">
                <div className="flex items-start justify-between gap-1.5">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 leading-tight">
                    Active Batches
                  </span>
                  <div className="h-7 w-7 sm:h-10 sm:w-10 rounded-lg sm:rounded-2xl bg-primary-soft text-primary flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <BookOpen className="h-3.5 w-3.5 sm:h-5 sm:w-5" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <span className="text-xl sm:text-2xl font-black text-foreground leading-none">
                      {activeBatchesCount}
                    </span>
                    <Badge variant="outline" className="text-[8px] sm:text-[10px] !px-1.5 !py-0 sm:!px-2 sm:!py-0.5 leading-tight font-semibold text-teal-700 bg-teal-50 border-teal-200 whitespace-nowrap">
                      A/L Curricula
                    </Badge>
                  </div>
                  <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium flex items-center gap-0.5 sm:gap-1 whitespace-nowrap">
                    <span>{teacherCourses.length > 0 ? `${teacherCourses.length} Active Batches` : "No Active Batches"}</span> <ChevronRight className="h-3 w-3 text-slate-400 shrink-0" />
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Card 3: Pending Reviews */}
            <Card
              onClick={() => {
                setSubFilter("pending");
                setActiveTab("grading");
                setCurrentView("submissions");
              }}
              className="border-border bg-white hover:border-amber-300 hover:bg-amber-50/20 transition-all duration-200 shadow-2xs hover:shadow-xs group cursor-pointer h-full"
            >
              <CardContent className="p-3 sm:p-4 h-full flex flex-col justify-between gap-2">
                <div className="flex items-start justify-between gap-1.5">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 leading-tight">
                    Pending Reviews
                  </span>
                  <div className="h-7 w-7 sm:h-10 sm:w-10 rounded-lg sm:rounded-2xl bg-accent-soft text-accent-hover flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <ClipboardCheck className="h-3.5 w-3.5 sm:h-5 sm:w-5" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <span className="text-xl sm:text-2xl font-black text-amber-900 leading-none">
                      {pendingReviewsCount}
                    </span>
                    <Badge variant="warning" className="text-[8px] sm:text-[10px] !px-1.5 !py-0 sm:!px-2 sm:!py-0.5 leading-tight font-bold whitespace-nowrap">
                      Needs Marking
                    </Badge>
                  </div>
                  <p className="text-[10px] sm:text-[11px] text-amber-700 font-semibold flex items-center gap-0.5 sm:gap-1 whitespace-nowrap">
                    <span>Open Grading Desk</span> <ChevronRight className="h-3 w-3 shrink-0" />
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Card 4: Today's Live Sessions */}
            <Card
              onClick={() => {
                if (liveNowSession) {
                  setLiveClassSession(liveNowSession);
                } else if (currentSchedule[0]) {
                  setLiveClassSession(currentSchedule[0]);
                }
              }}
              className="border-border bg-white hover:border-rose-300 hover:bg-rose-50/20 transition-all duration-200 shadow-2xs hover:shadow-xs group cursor-pointer h-full"
            >
              <CardContent className="p-3 sm:p-4 h-full flex flex-col justify-between gap-2">
                <div className="flex items-start justify-between gap-1.5">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 leading-tight">
                    Today&apos;s Live
                  </span>
                  <div className="h-7 w-7 sm:h-10 sm:w-10 rounded-lg sm:rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <Video className="h-3.5 w-3.5 sm:h-5 sm:w-5" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <span className="text-xl sm:text-2xl font-black text-rose-950 leading-none">
                      {liveSessionsTodayCount}
                    </span>
                    {liveNowSession ? (
                      <span className="inline-flex items-center gap-1 text-[8px] sm:text-[10px] font-black uppercase tracking-wider px-1.5 py-0 sm:px-2 sm:py-0.5 leading-tight rounded-full bg-rose-100 text-rose-700 border border-rose-200 whitespace-nowrap">
                        <span className="h-1.5 w-1.5 rounded-full bg-rose-600 animate-pulse" /> Live Now
                      </span>
                    ) : (
                      <Badge variant="outline" className="text-[8px] sm:text-[10px] !px-1.5 !py-0 sm:!px-2 sm:!py-0.5 leading-tight text-slate-600 border-slate-200 whitespace-nowrap">
                        Scheduled
                      </Badge>
                    )}
                  </div>
                  <p className="text-[10px] sm:text-[11px] text-rose-700 font-semibold flex items-center gap-0.5 sm:gap-1 whitespace-nowrap">
                    <span>{liveNowSession ? "Join Live Stream" : "View Timetable"}</span> <ChevronRight className="h-3 w-3 shrink-0" />
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Grid Layout: Left Column (Timetable & Active Classes & Submissions) + Right Column (Action Required & Doubts) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Main Column (8 cols) */}
            <div className="lg:col-span-8 space-y-6">
              {/* 1. Today's Class Schedule (Timeline) */}
              <Card className="border-border bg-white shadow-2xs">
                <CardHeader className="p-4 sm:p-5 pb-3 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                      <Calendar className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="text-sm font-black text-foreground leading-snug">
                        Today&apos;s Teaching Schedule &amp; Timetable
                      </CardTitle>
                      <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 leading-relaxed">
                        Today&apos;s scheduled live batch streams, interactive Google Meet sessions, and student clinics.
                      </p>
                    </div>
                  </div>
                  <Badge variant="outline" className="w-fit whitespace-nowrap shrink-0 text-[11px] sm:text-xs border-primary-soft-border text-primary bg-primary-soft">
                    {liveSessionsTodayCount} Sessions Today
                  </Badge>
                </CardHeader>
                <CardContent className="p-5 space-y-3">
                  {currentSchedule.map((item, idx) => (
                    <div
                      key={idx}
                      className={`p-3.5 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${item.status === "in_progress"
                        ? item.deliveryMode === "live_online"
                          ? "bg-rose-50/40 border-rose-200 shadow-2xs"
                          : "bg-primary-soft/60 border-[#a2dfd2] shadow-2xs"
                        : item.status === "completed"
                          ? "bg-surface-muted border-border opacity-80"
                          : "bg-white border-border hover:border-[#b2e5d9]"
                        }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 shrink-0">
                          {item.status === "completed" ? (
                            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                          ) : item.status === "in_progress" ? (
                            item.deliveryMode === "live_online" ? (
                              <div className="relative flex items-center justify-center">
                                <span className="animate-ping absolute inline-flex h-3 w-3 rounded-full bg-rose-400 opacity-75"></span>
                                <Video className="h-5 w-5 text-rose-600 relative" />
                              </div>
                            ) : (
                              <div className="relative flex items-center justify-center">
                                <span className="animate-ping absolute inline-flex h-3 w-3 rounded-full bg-emerald-400 opacity-75"></span>
                                <Clock className="h-5 w-5 text-primary relative" />
                              </div>
                            )
                          ) : (
                            <Clock className="h-5 w-5 text-slate-400" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-black text-foreground">
                              {resolveScheduleCourseTitle(item.course, item.topic)}
                            </span>

                            {/* Delivery Mode Badge */}
                            {item.deliveryMode === "live_online" ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200">
                                <span className="h-1.5 w-1.5 rounded-full bg-rose-600 animate-pulse" /> Live Online
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                🏢 Physical Campus
                              </span>
                            )}

                            {/* Status Badge */}
                            <Badge
                              variant="outline"
                              className={`text-[10px] font-bold py-0 h-4 ${item.status === "in_progress"
                                ? item.deliveryMode === "live_online"
                                  ? "bg-rose-500 text-white border-rose-500 animate-pulse"
                                  : "bg-emerald-100 text-emerald-800 border-emerald-300 animate-pulse"
                                : item.status === "completed"
                                  ? "bg-slate-100 text-slate-600 border-slate-200"
                                  : "bg-amber-50 text-amber-700 border-amber-200"
                                }`}
                            >
                              {item.status === "in_progress"
                                ? "Happening Now"
                                : item.status === "completed"
                                  ? "Concluded"
                                  : "Upcoming"}
                            </Badge>

                            <span className="text-[11px] text-slate-500 font-mono font-medium">
                              {item.period} · {item.time}
                            </span>
                          </div>

                          <p className="text-xs font-medium text-slate-700 mt-1 flex items-center gap-1.5">
                            <span className="font-semibold text-primary">{item.type}:</span> {item.topic}
                          </p>

                          <div className="flex items-center gap-3 mt-1.5 text-[11px] text-slate-500">
                            <span className="flex items-center gap-1">
                              <span className="font-semibold text-slate-600">Venue:</span> {item.classRoom}
                            </span>
                            <span>•</span>
                            <span className="flex items-center gap-1">
                              <Users className="h-3 w-3" /> {item.studentsCount} Students
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Action buttons */}
                      <div className="shrink-0 flex items-center gap-2 self-end sm:self-center">
                        {item.status === "in_progress" ? (
                          item.deliveryMode === "live_online" ? (
                            <Button
                              size="sm"
                              onClick={() => setLiveClassSession(item)}
                              className="bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs cursor-pointer gap-1.5 animate-pulse"
                            >
                              <Video className="h-3.5 w-3.5" /> Join Live Class →
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() => {
                                setSelectedCourseId(item.courseId);
                                setCurrentView("course-detail");
                              }}
                              className="bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-2xs"
                            >
                              Class Studio →
                            </Button>
                          )
                        ) : item.status === "upcoming" ? (
                          item.deliveryMode === "live_online" ? (
                            <Button
                              size="sm"
                              onClick={() => setLiveClassSession(item)}
                              className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold gap-1.5 cursor-pointer"
                            >
                              <Video className="h-3.5 w-3.5 text-rose-400" /> Start Live Stream
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedCourseId(item.courseId);
                                setCurrentView("course-detail");
                              }}
                              className="border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold"
                            >
                              View Plan
                            </Button>
                          )
                        ) : (
                          <span className="text-[11px] font-bold text-slate-400">Class Finished</span>
                        )}
                      </div>
                    </div>
                  ))}
                  {currentSchedule.length === 0 && (
                    <div className="py-8 text-center text-xs text-slate-400">
                      No live sessions or lectures scheduled for today.
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* 2. My Active Classes & Syllabus Coverage */}
              <Card className="border-border bg-white shadow-2xs">
                <CardHeader className="p-4 sm:p-5 pb-3 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                      <BookOpen className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="text-sm font-black text-foreground leading-snug">
                        My Active Batches &amp; Syllabus Coverage
                      </CardTitle>
                      <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 leading-relaxed">
                        Curriculum pacing and lecture repository across your assigned classrooms
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setIsCreateLessonModalOpen(true)}
                    className="w-fit whitespace-nowrap shrink-0 self-start sm:self-auto text-[11px] sm:text-xs text-primary hover:text-primary-hover bg-primary-soft sm:bg-transparent hover:bg-primary-soft sm:hover:bg-primary-soft font-bold px-2.5 py-1 sm:p-0 h-auto rounded-lg"
                  >
                    + Add Lesson
                  </Button>
                </CardHeader>
                <CardContent className="p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {teacherCourses.length === 0 ? (
                      <div className="col-span-full p-8 rounded-xl border border-dashed border-slate-200 text-center bg-slate-50/50 space-y-3">
                        <BookOpen className="h-10 w-10 text-slate-300 mx-auto" />
                        <div>
                          <h4 className="text-sm font-bold text-slate-700">No Courses Created Yet</h4>
                          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                            As an independent tutor, you can design and publish your own courses and masterclasses.
                          </p>
                        </div>
                        <Button
                          size="sm"
                          onClick={() => setCurrentView("syllabus")}
                          className="bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-xl cursor-pointer"
                        >
                          + Go to Syllabus Builder to Create Course
                        </Button>
                      </div>
                    ) : (
                      teacherCourses.map((course) => {
                        const totalLessons = course.totalLessons ?? 0;
                        const completedLessons = course.completedLessons ?? 0;
                        const progressPct = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;
                        const courseAsgs = assignments.filter((a) => a.courseId === course.id);

                        return (
                          <div
                            key={course.id}
                            className="p-4 rounded-xl border border-border hover:border-[#b2e5d9] bg-white shadow-2xs space-y-3 transition-all"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h4 className="text-sm font-black text-foreground line-clamp-1">{course.title}</h4>
                                <p className="text-[11px] text-slate-500">{course.gradeName || "Advanced Level"}</p>
                              </div>
                              <div className="h-8 w-8 rounded-lg bg-primary-soft text-primary flex items-center justify-center shrink-0">
                                <BookOpen className="h-4 w-4" />
                              </div>
                            </div>

                            {/* Syllabus progress bar */}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-slate-500 font-medium">Syllabus Covered</span>
                                <span className="font-bold text-primary">{progressPct}% ({completedLessons}/{totalLessons} lessons)</span>
                              </div>
                              <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-[#0d5c4d] to-[#158066] rounded-full transition-all duration-500"
                                  style={{ width: `${progressPct}%` }}
                                />
                              </div>
                            </div>

                            {/* Stats info */}
                            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100 text-xs">
                              <div>
                                <span className="text-slate-400 block text-[10px] uppercase font-bold">Units / Topics</span>
                                <span className="font-bold text-slate-700">{course.units?.length || 0} Units Active</span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[10px] uppercase font-bold">Assignments</span>
                                <span className="font-bold text-slate-700">{courseAsgs.length} Coursework Sets</span>
                              </div>
                            </div>

                            {/* Card actions */}
                            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                              <Button
                                size="sm"
                                onClick={() => {
                                  setSelectedCourseId(course.id);
                                  setCurrentView("course-detail");
                                }}
                                className="flex-1 bg-primary-soft hover:bg-[#d8f2ec] text-primary text-xs font-bold border border-primary-border"
                              >
                                Open Syllabus →
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setActiveTab("assignments");
                                  setCourseworkSubTab("assignments");
                                  setCurrentView("assignments");
                                  setAssignmentFilter(course.id);
                                }}
                                className="text-xs border-slate-200 text-slate-700 hover:bg-slate-50 font-medium"
                              >
                                Assignments
                              </Button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* 3. Recent Student Submissions Feed */}
              <Card className="border-border bg-white shadow-2xs">
                <CardHeader className="p-4 sm:p-5 pb-3 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-accent-soft text-accent-hover flex items-center justify-center shrink-0">
                      <ClipboardCheck className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="text-sm font-black text-foreground leading-snug">
                        Recent Student Submissions Feed
                      </CardTitle>
                      <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 leading-relaxed">
                        Incoming student hand-ins awaiting marks or recently evaluated
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => {
                      setActiveTab("grading");
                      setCurrentView("submissions");
                    }}
                    variant="outline"
                    className="w-fit whitespace-nowrap shrink-0 self-start sm:self-auto h-8 px-2.5 sm:px-3 border-primary-soft-border text-primary font-bold text-[11px] sm:text-xs hover:bg-primary-soft"
                  >
                    View All Submissions →
                  </Button>
                </CardHeader>
                <div className="divide-y divide-border">
                  {submissions.slice(0, 5).map((sub) => {
                    const isPending = sub.status === "submitted";
                    const asg = assignments.find((a) => a.id === sub.assignmentId);

                    return (
                      <div
                        key={sub.id}
                        className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:bg-background transition-colors"
                      >
                        <div className="flex items-start sm:items-center gap-3 min-w-0">
                          <div className="h-9 w-9 rounded-full bg-border text-slate-700 font-bold text-xs flex items-center justify-center shrink-0">
                            {sub.studentName.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                              <span className="text-xs font-bold text-slate-900 truncate">{sub.studentName}</span>
                              <Badge
                                variant={
                                  isPending
                                    ? "warning"
                                    : sub.status === "result_released"
                                      ? "success"
                                      : "default"
                                }
                                className="text-[10px] py-0 shrink-0"
                              >
                                {isPending ? "Pending Review" : sub.status === "result_released" ? "Released" : "Marked"}
                              </Badge>
                            </div>
                            <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                              {asg?.title || sub.assignmentTitle || "Coursework Assignment"}
                            </p>
                            <span className="text-[10.5px] sm:text-[11px] text-slate-400 font-mono block mt-0.5">
                              Submitted: {sub.submittedAt}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-2 pl-12 sm:pl-0 w-full sm:w-auto shrink-0">
                          {isPending ? (
                            <Button
                              size="sm"
                              onClick={() => {
                                setSelectedSubId(sub.id);
                                setSubFilter("pending");
                                setActiveTab("grading");
                                setCurrentView("submissions");
                              }}
                              className="h-8 px-3 bg-primary hover:bg-primary-hover text-white text-[11px] sm:text-xs font-bold shadow-2xs"
                            >
                              Grade Now →
                            </Button>
                          ) : (
                            <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
                              <span className="text-[11px] sm:text-xs font-black text-primary bg-primary-soft px-2.5 py-1 rounded-md border border-primary-soft-border">
                                {sub.marksObtained != null ? sub.marksObtained : "-"}/{sub.maxMarks || 100}
                              </span>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setSelectedSubId(sub.id);
                                  setActiveTab("grading");
                                  setCurrentView("submissions");
                                }}
                                className="text-xs border-slate-200 text-slate-700 hover:bg-slate-50"
                              >
                                Review
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>

              {/* 4. Learning Feed Broadcasts & Notices (Tutor Feed Management) */}
              {isFeatureEnabled("sub_batches_announcements") && (
                <Card className="border-border bg-white shadow-2xs">
                  <CardHeader className="p-4 sm:p-5 pb-3 border-b border-border flex flex-row items-start sm:items-center justify-between gap-2.5">
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                      <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                        <Bell className="h-4 w-4 sm:h-5 sm:w-5" />
                      </div>
                      <div className="min-w-0">
                        <CardTitle className="text-sm font-black text-foreground leading-snug">
                          Learning Feed Broadcasts &amp; Notices
                        </CardTitle>
                        <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 leading-relaxed">
                          Live updates and materials broadcast directly to your students&apos; Learning Feed
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => setIsCreateAnnouncementModalOpen(true)}
                      className="h-7 sm:h-9 px-2 sm:px-3 rounded-lg sm:rounded-xl bg-[#0d5c4d] hover:bg-[#083e34] text-white font-bold text-[10px] sm:text-xs shadow-xs cursor-pointer gap-1 sm:gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" /> Post Notice
                    </Button>
                  </CardHeader>
                  <CardContent className="p-5 space-y-3">
                    {announcements.length > 0 ? (
                      announcements.map((item) => (
                        <div
                          key={item.id}
                          className="p-4 rounded-xl border border-[#e6ece8] hover:border-[#b2e5d9] bg-white shadow-2xs space-y-2.5 transition-all"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-black text-[#0d2b26]">{item.title}</span>
                              <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                                {item.targetAudience}
                              </span>
                              {item.priority === "high" || item.priority === "urgent" ? (
                                <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-black uppercase tracking-wider">
                                  Urgent
                                </span>
                              ) : null}
                            </div>
                            <span className="text-[11px] text-slate-400 font-mono shrink-0">
                              {item.publishedAt}
                            </span>
                          </div>

                          <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed whitespace-pre-line">
                            {item.message}
                          </p>

                          <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 text-xs">
                            <span className="text-[11px] text-slate-500 font-medium truncate">
                              Author: <strong className="text-slate-800">{item.authorName}</strong>
                            </span>

                            {/* Mobile 3-dot actions menu */}
                            <NoticeActionsMenu
                              onView={() => setViewingNotice(item)}
                              onEdit={() => handleOpenEditNotice(item)}
                              onDelete={() => handleDeleteNotice(item.id)}
                            />

                            {/* Desktop inline actions */}
                            <div className="hidden sm:flex items-center justify-end gap-1.5 shrink-0">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setViewingNotice(item)}
                                className="h-7 px-2 text-xs text-slate-600 hover:text-[#0d5c4d] hover:bg-[#ecf8f5] font-bold cursor-pointer"
                              >
                                <Eye className="h-3.5 w-3.5 mr-1 shrink-0" /> View
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleOpenEditNotice(item)}
                                className="h-7 px-2 text-xs text-slate-600 hover:text-[#0d5c4d] hover:bg-[#ecf8f5] font-bold cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5 mr-1 shrink-0" /> Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleDeleteNotice(item.id)}
                                className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-50 font-bold cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5 mr-1 shrink-0" /> Delete
                              </Button>
                            </div>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="p-8 text-center rounded-xl border border-dashed border-slate-200 bg-[#fbfdfc] space-y-2">
                        <Bell className="h-6 w-6 text-slate-400 mx-auto" />
                        <p className="text-xs font-bold text-slate-600">No broadcast notices yet</p>
                        <p className="text-[11px] text-slate-400">Click &quot;Post Notice&quot; above to publish updates directly to your students&apos; Learning Feed.</p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>

            {/* Right Column (4 cols) - Pending Tasks & Student Doubts & Notices */}
            <div className="lg:col-span-4 space-y-6">
              {/* Action Required / Pending Tasks */}
              <Card className="border-border bg-white shadow-2xs">
                <CardHeader className="p-5 pb-3 border-b border-border">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-black text-foreground flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 text-amber-500" />
                      Action Required
                    </CardTitle>
                    <Badge variant="warning" className="text-[10px]">
                      {submissions.filter((s) => s.status === "submitted").length + 2} Tasks
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="p-5 space-y-3">
                  {/* Task 1: Grade submissions */}
                  <div className="p-3 rounded-xl bg-accent-soft border border-[#fde4af] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-accent-hover">Grading Backlog</span>
                      <span className="text-[10px] font-bold bg-accent-hover text-white px-1.5 py-0.5 rounded-full">
                        Priority
                      </span>
                    </div>
                    <p className="text-xs text-slate-700">
                      {submissions.filter((s) => s.status === "submitted").length} student submissions are waiting for your evaluation.
                    </p>
                    <Button
                      size="sm"
                      onClick={() => {
                        setSubFilter("pending");
                        setActiveTab("grading");
                        setCurrentView("submissions");
                      }}
                      className="w-full bg-accent-hover hover:bg-[#925f0e] text-white text-xs font-bold mt-1"
                    >
                      Open Grading Desk
                    </Button>
                  </div>

                  {/* Task 2: Release Results */}
                  <div className="p-3 rounded-xl bg-primary-soft border border-primary-soft-border space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-primary">Pending Release</span>
                      <span className="text-[10px] font-bold text-slate-500">Term 1</span>
                    </div>
                    <p className="text-xs text-slate-700">
                      Marked papers for Quadratic Functions ready to be published to student portals.
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSubFilter("marked");
                        setActiveTab("grading");
                        setCurrentView("submissions");
                      }}
                      className="w-full border-primary text-primary hover:bg-primary-soft text-xs font-bold mt-1"
                    >
                      Review &amp; Release
                    </Button>
                  </div>

                  {/* Task 3: Upcoming Due Date (real DB assignments) */}
                  {(() => {
                    const todayStart = new Date();
                    todayStart.setHours(0, 0, 0, 0);
                    const nextDeadline = assignments
                      .filter(
                        (a) =>
                          a.status === "published" &&
                          a.dueDate &&
                          !Number.isNaN(new Date(a.dueDate).getTime()) &&
                          new Date(a.dueDate) >= todayStart
                      )
                      .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())[0];
                    return (
                      <div className="p-3 rounded-xl bg-background border border-border space-y-1">
                        <span className="text-xs font-bold text-slate-700">Upcoming Assignment Deadline</span>
                        <p className="text-xs text-slate-500">
                          {nextDeadline
                            ? `"${nextDeadline.title}" due on ${new Date(nextDeadline.dueDate).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}.`
                            : "No upcoming assignment deadlines."}
                        </p>
                      </div>
                    );
                  })()}
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: Submissions Review & Grading Desk (Section 6.4) */}
      {activeTab === "grading" && (() => {
        const totalSubs = submissions.length;
        const pendingCount = submissions.filter((s) => s.status === "submitted").length;
        const draftCount = submissions.filter((s) => s.status === "marked").length;
        const releasedCount = submissions.filter((s) => s.status === "result_released").length;
        const evaluatedSubs = submissions.filter((s) => s.marksObtained !== undefined);
        const avgScore = evaluatedSubs.length > 0
          ? Math.round(evaluatedSubs.reduce((acc, curr) => acc + (curr.marksObtained || 0), 0) / evaluatedSubs.length)
          : 0;

        return (
          <div className="space-y-5">
            {/* Batch Controls */}
            {draftCount > 0 && (
              <div className="flex items-center justify-start sm:justify-end gap-2">
                <Button
                  onClick={handleBatchRelease}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-9 px-4 rounded-xl shadow-xs flex items-center gap-2 cursor-pointer transition-all animate-in fade-in"
                >
                  <CheckCheck className="h-4 w-4" />
                  Release All Graded Drafts ({draftCount})
                </Button>
              </div>
            )}

            {/* Quick KPI Metric Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3.5">
              <div className="p-3 sm:p-4 rounded-2xl bg-white border border-border shadow-2xs flex flex-col justify-between">
                <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400 block truncate">Total Received</span>
                <span className="text-xl sm:text-2xl font-black text-slate-900 leading-none mt-1.5 block">{totalSubs}</span>
              </div>

              <div className="p-3 sm:p-4 rounded-2xl bg-amber-50/70 border border-amber-200 shadow-2xs flex flex-col justify-between">
                <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-700 block truncate">Pending Evaluation</span>
                <span className="text-xl sm:text-2xl font-black text-amber-900 leading-none mt-1.5 block">{pendingCount}</span>
              </div>

              <div className="p-3 sm:p-4 rounded-2xl bg-blue-50/70 border border-blue-200 shadow-2xs flex flex-col justify-between">
                <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-blue-700 block truncate">Draft Saved</span>
                <span className="text-xl sm:text-2xl font-black text-blue-900 leading-none mt-1.5 block">{draftCount}</span>
              </div>

              <div className="p-3 sm:p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 shadow-2xs flex flex-col justify-between">
                <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-emerald-700 block truncate">Class Average</span>
                <span className="text-xl sm:text-2xl font-black text-emerald-900 leading-none mt-1.5 block">{avgScore}%</span>
              </div>
            </div>

            {/* Filter & Search Bar */}
            <div className="p-3 bg-white border border-border rounded-2xl shadow-2xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                {/* Assignment Filter */}
                <CustomSelect
                  value={assignmentFilter}
                  onChange={(e) => setAssignmentFilter(e.target.value)}
                  className="h-9 px-3 rounded-xl bg-background border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
                >
                  <option value="all">📚 All Course Assignments ({assignments.length})</option>
                  {assignments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title} ({a.subjectName || "A/L"})
                    </option>
                  ))}
                </CustomSelect>

                {/* Status Tabs */}
                <div className="flex items-center bg-border p-1 rounded-xl">
                  <button
                    onClick={() => setSubFilter("pending")}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${subFilter === "pending"
                      ? "bg-[#f3b738] text-slate-950 shadow-xs"
                      : "text-slate-600 hover:text-primary"
                      }`}
                  >
                    Pending ({pendingCount})
                  </button>
                  <button
                    onClick={() => setSubFilter("marked")}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${subFilter === "marked"
                      ? "bg-slate-800 text-white shadow-xs"
                      : "text-slate-600 hover:text-primary"
                      }`}
                  >
                    Draft ({draftCount})
                  </button>
                  <button
                    onClick={() => setSubFilter("released")}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${subFilter === "released"
                      ? "bg-primary text-white shadow-xs"
                      : "text-slate-600 hover:text-primary"
                      }`}
                  >
                    Released ({releasedCount})
                  </button>
                  <button
                    onClick={() => setSubFilter("all")}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${subFilter === "all"
                      ? "bg-primary text-white shadow-xs"
                      : "text-slate-600 hover:text-primary"
                      }`}
                  >
                    All ({totalSubs})
                  </button>
                </div>
              </div>

              {/* Search Student Input */}
              <div className="relative min-w-[240px]">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Filter student name..."
                  value={searchStudent}
                  onChange={(e) => setSearchStudent(e.target.value)}
                  className="w-full h-9 pl-9 pr-8 rounded-xl bg-background border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-primary"
                />
                {searchStudent && (
                  <button
                    type="button"
                    aria-label="Clear student search"
                    onClick={() => setSearchStudent("")}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Main Submissions Workspace Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Submissions Queue (5 cols) */}
              <div className="lg:col-span-5 space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Submissions Queue ({filteredSubmissions.length})
                  </p>
                  <span className="text-[11px] text-slate-400">Click to evaluate</span>
                </div>

                {filteredSubmissions.length === 0 ? (
                  <div className="p-10 text-center bg-white border border-border rounded-2xl text-xs text-slate-500">
                    <ClipboardCheck className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    No submissions matching this filter or search query.
                  </div>
                ) : (
                  filteredSubmissions.map((sub) => {
                    const isSelected = activeSubmission?.id === sub.id;
                    const gradeInfo = sub.marksObtained !== undefined ? getALGrade(sub.marksObtained, sub.maxMarks) : null;
                    const initials = sub.studentName
                      .split(" ")
                      .map((n) => n[0])
                      .slice(0, 2)
                      .join("")
                      .toUpperCase();

                    return (
                      <div
                        key={sub.id}
                        onClick={() => setSelectedSubId(sub.id)}
                        className={`p-4 rounded-2xl border cursor-pointer transition-all ${isSelected
                          ? "bg-white border-primary shadow-md ring-2 ring-primary/15 -translate-y-0.5"
                          : "bg-white border-border hover:border-primary-border hover:bg-[#fafcfb] shadow-2xs"
                          }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className={`h-9 w-9 rounded-xl overflow-hidden flex items-center justify-center text-xs font-black shrink-0 ${isSelected ? "bg-primary text-white" : "bg-primary-soft text-primary"
                            }`}>
                            {sub.studentAvatar ? (
                              <img src={sub.studentAvatar} alt={sub.studentName} className="h-full w-full object-cover" />
                            ) : (
                              initials
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-xs font-black text-slate-900 truncate">{sub.studentName}</span>
                              <Badge
                                variant={
                                  sub.status === "result_released"
                                    ? "success"
                                    : sub.status === "marked"
                                      ? "default"
                                      : "warning"
                                }
                                className="text-[10px] shrink-0"
                              >
                                {sub.status === "result_released"
                                  ? "Released"
                                  : sub.status === "marked"
                                    ? "Draft Saved"
                                    : "Pending Review"}
                              </Badge>
                            </div>

                            <p className="text-[11px] text-primary font-bold truncate mt-0.5">
                              {sub.assignmentTitle}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-slate-400 mt-3 pt-2.5 border-t border-slate-100">
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {sub.submittedAt}
                          </span>

                          {sub.marksObtained !== undefined && gradeInfo ? (
                            <span className={`px-2 py-0.5 rounded-md font-mono font-bold text-[10px] border ${gradeInfo.color}`}>
                              {sub.marksObtained}/{sub.maxMarks} • {gradeInfo.grade} ({gradeInfo.label})
                            </span>
                          ) : (
                            <span className="text-amber-600 font-bold text-[10px] flex items-center gap-1">
                              <AlertCircle className="h-3 w-3" /> Awaiting Marks
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Right Column: Grading Desk & Feedback Composer (7 cols) */}
              <div className="lg:col-span-7">
                {activeSubmission ? (
                  <Card className="border-border bg-white shadow-2xs p-4 sm:p-6 space-y-4 sm:space-y-6">
                    {/* Header */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3 pb-3.5 sm:pb-4 border-b border-border">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-xl sm:rounded-2xl overflow-hidden bg-gradient-to-br from-primary to-primary text-white flex items-center justify-center font-black text-xs sm:text-sm shadow-xs shrink-0 mt-0.5">
                          {activeSubmission.studentAvatar ? (
                            <img src={activeSubmission.studentAvatar} alt={activeSubmission.studentName} className="h-full w-full object-cover" />
                          ) : (
                            activeSubmission.studentName
                              .split(" ")
                              .map((n) => n[0])
                              .slice(0, 2)
                              .join("")
                              .toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                            <h3 className="text-base sm:text-lg font-black text-foreground leading-snug">
                              {activeSubmission.studentName}
                            </h3>
                            <Badge
                              variant={
                                activeSubmission.status === "result_released"
                                  ? "success"
                                  : activeSubmission.status === "marked"
                                    ? "default"
                                    : "warning"
                              }
                              className="text-[10px] whitespace-nowrap shrink-0"
                            >
                              {activeSubmission.status === "result_released"
                                ? "Marks Released"
                                : activeSubmission.status === "marked"
                                  ? "Draft Saved"
                                  : "Awaiting Evaluation"}
                            </Badge>
                          </div>
                          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 font-medium leading-relaxed">
                            {activeSubmission.assignmentTitle} &bull; Submitted: {activeSubmission.submittedAt}
                          </p>
                        </div>
                      </div>

                      <Badge variant="outline" className="text-[11px] sm:text-xs font-mono font-bold bg-background border-slate-300 self-start whitespace-nowrap shrink-0 ml-[52px] sm:ml-0">
                        Max Marks: {activeSubmission.maxMarks}
                      </Badge>
                    </div>

                    {/* Student's answer text and file */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5 min-w-0">
                          <FileText className="h-4 w-4 text-primary shrink-0" />
                          <span>Student&apos;s Submitted Work &amp; Solution:</span>
                        </p>
                        {activeSubmission.textContent && (
                          <button
                            onClick={() => {
                              navigator.clipboard?.writeText(activeSubmission.textContent || "");
                            }}
                            className="text-[11px] text-slate-400 hover:text-slate-700 flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            <Copy className="h-3 w-3" /> Copy
                          </button>
                        )}
                      </div>

                      <div className="p-3 sm:p-4 rounded-xl bg-background border border-border text-xs sm:text-sm text-slate-800 leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] overflow-x-auto max-w-full font-sans">
                        {activeSubmission.textContent || "No written response text was entered. Please inspect attached answer sheet file below."}
                      </div>

                      {activeSubmission.fileAttachmentName && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-xl bg-primary-soft border border-primary-soft-border gap-2">
                          <div className="flex items-center gap-2.5 text-primary font-bold text-xs min-w-0">
                            <div className="p-2 rounded-lg bg-white border border-primary-soft-border shadow-2xs shrink-0">
                              <FileCheck className="h-4 w-4 text-primary" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-slate-900 font-black">{activeSubmission.fileAttachmentName}</p>
                              <span className="text-[10px] text-slate-500 font-normal">Candidate Solution Answer Sheet &bull; PDF Document</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setDocZoom(100);
                                setIsAnswerSheetModalOpen(true);
                              }}
                              className="h-8 text-xs font-bold text-primary border-primary-soft-border hover:bg-white bg-white/70 cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5 mr-1" /> Inspect Answer Sheet
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Teacher Marks Entry, Sri Lankan A/L Grade & Quick Feedback */}
                    <div className="space-y-4 pt-4 border-t border-border">
                      <div>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 mb-2.5 sm:mb-2">
                          <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                            <GraduationCap className="h-4 w-4 text-primary shrink-0" />
                            <span>Marks &amp; A/L Grade Classification:</span>
                          </label>

                          {/* Calculated Grade Badge */}
                          {(() => {
                            const currentGrade = getALGrade(Number(marksInput), activeSubmission.maxMarks);
                            return (
                              <span className={`px-2.5 py-0.5 rounded-lg font-bold text-[11px] sm:text-xs border whitespace-nowrap self-start sm:self-auto ${currentGrade.color}`}>
                                Grade: {currentGrade.grade} ({currentGrade.label})
                              </span>
                            );
                          })()}
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                          {/* Number Input */}
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              max={activeSubmission.maxMarks}
                              value={marksInput}
                              onChange={(e) => setMarksInput(Math.min(activeSubmission.maxMarks, Math.max(0, Number(e.target.value))))}
                              className="w-24 h-10 px-3 rounded-xl bg-background border border-slate-300 text-slate-900 font-mono font-black text-xl focus:outline-none focus:border-primary"
                            />
                            <span className="text-xs font-bold text-slate-500">
                              / {activeSubmission.maxMarks}
                            </span>
                          </div>

                          {/* Interactive Range Slider */}
                          <div className="flex-1 flex items-center gap-3">
                            <input
                              type="range"
                              min={0}
                              max={activeSubmission.maxMarks}
                              value={marksInput}
                              onChange={(e) => setMarksInput(Number(e.target.value))}
                              className="flex-1 accent-primary h-2 bg-slate-200 rounded-lg cursor-pointer"
                            />
                            <span className="font-mono font-bold text-xs text-primary w-12 text-right">
                              {Math.round((Number(marksInput) / activeSubmission.maxMarks) * 100)}%
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Quick Feedback Presets */}
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Quick Feedback Presets (1-Click Insert):
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {QUICK_FEEDBACK_PILLS.map((pill, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                setFeedbackInput((prev) =>
                                  prev ? `${prev} ${pill}` : pill
                                );
                              }}
                              className="text-[11px] px-2.5 py-1 rounded-lg bg-border text-slate-700 hover:bg-primary-soft hover:text-primary border border-slate-200 transition-colors text-left cursor-pointer"
                            >
                              {pill}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Feedback Textarea */}
                      <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                          {t.academic.teacherFeedback}
                        </label>
                        <textarea
                          rows={3}
                          value={feedbackInput}
                          onChange={(e) => setFeedbackInput(e.target.value)}
                          placeholder="Add personalized feedback, areas of improvement, and commendations..."
                          className="w-full p-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-primary"
                        />
                      </div>

                      {/* Actions: Save Draft vs Release Results vs Save & Next */}
                      <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-between gap-2 sm:gap-3 pt-3 border-t border-slate-100">
                        <Button
                          variant="outline"
                          onClick={() => handleSaveGrade(false)}
                          className="w-full sm:w-auto justify-center h-9 px-2.5 sm:px-4 text-[11px] sm:text-xs font-bold border-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                        >
                          Save Marks as Draft
                        </Button>

                        <div className="contents sm:flex sm:items-center sm:gap-2.5">
                          <Button
                            variant="outline"
                            onClick={() => handleGradeAndNext(false)}
                            className="w-full sm:w-auto justify-center h-9 px-2.5 sm:px-4 text-[11px] sm:text-xs font-bold border-primary-soft-border text-primary hover:bg-primary-soft cursor-pointer whitespace-nowrap"
                          >
                            Save &amp; Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
                          </Button>

                          {activeSubmission.status === "result_released" ? (
                            <Button
                              onClick={() => setIsReleaseConfirmModalOpen(true)}
                              className="col-span-2 w-full sm:w-auto justify-center h-9 bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-2 text-xs shadow-sm cursor-pointer"
                              title="Results already released. Click to update marks/feedback and re-release."
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              <span>Released</span>
                            </Button>
                          ) : (
                            <Button
                              onClick={() => setIsReleaseConfirmModalOpen(true)}
                              className="col-span-2 w-full sm:w-auto justify-center h-9 bg-primary hover:bg-primary-hover text-white font-bold gap-2 text-xs shadow-sm cursor-pointer"
                            >
                              <Send className="h-4 w-4" />
                              <span>{t.academic.releaseResults || "Release Results to Student"}</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </Card>
                ) : (
                  <div className="p-12 text-center bg-white border border-border rounded-2xl text-xs text-slate-500">
                    <ClipboardCheck className="h-10 w-10 mx-auto text-slate-300 mb-2" />
                    Select a student submission from the queue on the left to grade.
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* TAB 2: Course Assignments & Quizzes Manager */}
      {activeTab === "assignments" && (
        <div className="space-y-3 sm:space-y-5">
          {/* SubTab Segmented Controller: Assignments vs Quizzes vs Resources */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 p-1.5 sm:p-2 bg-background border border-border rounded-xl sm:rounded-2xl">
            {courseworkSubTab === "resources" ? (
              <div className="flex items-center gap-2 px-2.5 py-1">
                <BookOpen className="h-4 w-4 text-primary" />
                <span className="text-xs font-bold text-slate-800">
                  Past Papers, Tutes &amp; Study Materials ({myTeacherResources.length})
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-white rounded-xl border border-slate-200 shadow-2xs w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    setCourseworkSubTab("assignments");
                    setCurrentView("assignments");
                  }}
                  className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${courseworkSubTab === "assignments"
                    ? "bg-primary text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                    }`}
                >
                  <FileText className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                  <span>
                    <span className="hidden sm:inline">Written </span>Assignments ({writtenAssignments.length})
                  </span>
                </button>

                {(isFeatureEnabled("sub_syllabus_quizzes") || isFeatureEnabled("sub_assign_model_exams")) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCourseworkSubTab("quizzes");
                      setCurrentView("quizzes");
                    }}
                    className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${courseworkSubTab === "quizzes"
                      ? "bg-primary text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                      }`}
                  >
                    <GraduationCap className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                    <span>
                      <span className="hidden sm:inline">Online </span>Quizzes<span className="hidden sm:inline"> &amp; MCQs</span> ({quizzes.length})
                    </span>
                    <span className={`hidden sm:inline-block text-[10px] px-1.5 py-0.5 rounded-full font-bold ${courseworkSubTab === "quizzes" ? "bg-white/20 text-white" : "bg-primary-soft text-primary"
                      }`}>
                      Interactive
                    </span>
                  </button>
                )}
              </div>
            )}

            {courseworkSubTab === "assignments" ? (
              <Button
                onClick={() => {
                  if (!requirePackageCourseForAction("an assignment")) return;
                  setIsCreateAsgModalOpen(true);
                }}
                className="w-full sm:w-auto justify-center h-8 sm:h-9 rounded-lg sm:rounded-xl bg-primary hover:bg-primary-hover text-white font-bold gap-1.5 text-xs shadow-xs cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" /> Create Assignment
              </Button>
            ) : courseworkSubTab === "quizzes" ? (
              <Button
                onClick={() => {
                  if (!requirePackageCourseForAction("a quiz")) return;
                  setQuizToEdit(null);
                  setIsQuizModalOpen(true);
                }}
                className="w-full sm:w-auto justify-center h-8 sm:h-9 rounded-lg sm:rounded-xl bg-primary hover:bg-primary-hover text-white font-bold gap-1.5 text-xs shadow-xs cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" /> Create MCQ Quiz
              </Button>
            ) : (
              <Button
                onClick={() => {
                  setResourceToEdit(null);
                  setIsResourceModalOpen(true);
                }}
                className="w-full sm:w-auto justify-center bg-primary hover:bg-primary-hover text-white font-bold gap-1.5 text-xs shadow-xs cursor-pointer h-9 sm:h-8 rounded-xl whitespace-nowrap"
              >
                <UploadCloud className="h-3.5 w-3.5 shrink-0" /> Upload Material
              </Button>
            )}
          </div>

          {/* SUB-VIEW 1: Written Assignments */}
          {courseworkSubTab === "assignments" && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-foreground flex items-center gap-2">
                    <FileText className="h-5 w-5 text-primary" />
                    Course Assignments Manager
                  </h2>
                  <p className="text-xs text-slate-500">
                    Track homework tasks, deadline compliance, and launch grading sessions.
                  </p>
                </div>
              </div>

              {writtenAssignments.length === 0 ? (
                <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-2xl p-6 bg-slate-50/50">
                  <FileText className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm font-bold text-slate-600">No Written Assignments Published</p>
                  <p className="text-xs text-slate-400 mt-1">Click &quot;+ Create Assignment&quot; to publish your first homework or coursework task.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {writtenAssignments.map((asg) => {
                    const submissionCount = submissions.filter((s) => s.assignmentId === asg.id).length;
                    const pendingCount = submissions.filter(
                      (s) => s.assignmentId === asg.id && s.status === "submitted"
                    ).length;
                    const enrolledCount = totalEnrolledStudents > 0 ? totalEnrolledStudents : 0;
                    const progressPct = enrolledCount > 0
                      ? Math.min(100, Math.round((submissionCount / enrolledCount) * 100))
                      : (submissionCount > 0 ? 100 : 0);

                    return (
                      <Card key={asg.id} className="border-border bg-white shadow-2xs hover:shadow-xs transition-shadow">
                        <CardHeader className="p-4 sm:p-5 pb-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap flex-1 min-w-0">
                              <span className="text-[11px] sm:text-xs font-black text-primary bg-primary-soft border border-primary-soft-border px-2.5 py-0.5 rounded-full truncate max-w-full">
                                📚 {asg.subjectName || teacherCourses[0]?.title || "Course"}
                              </span>
                              <Badge variant="outline" className="text-[10px] font-bold text-slate-700 bg-slate-50 border-slate-200 truncate max-w-full">
                                {asg.topicName}
                              </Badge>
                            </div>
                            <Badge variant="outline" className="text-[11px] sm:text-xs font-mono font-bold whitespace-nowrap shrink-0">
                              {asg.maxMarks} Marks
                            </Badge>
                          </div>
                          <CardTitle className="text-base font-black text-foreground mt-2 break-words">
                            {asg.title}
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="p-4 sm:p-5 pt-0 space-y-3.5 sm:space-y-4">
                          <p className="text-xs text-slate-600 line-clamp-2 break-words">
                            {asg.instructions}
                          </p>

                          {asg.attachmentName && (
                            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-primary-soft border border-primary-border text-xs text-primary">
                              <FileText className="h-4 w-4 shrink-0 text-primary" />
                              <span className="font-bold truncate flex-1">{asg.attachmentName}</span>
                              <span className="text-[10px] font-mono uppercase bg-white/80 px-2 py-0.5 rounded border border-primary-border shrink-0">
                                Question PDF
                              </span>
                            </div>
                          )}

                          <div className="p-3 rounded-xl bg-surface-muted border border-border space-y-2">
                            <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs font-semibold text-slate-700">
                              <span className="whitespace-nowrap">Submissions<span className="hidden sm:inline"> Progress</span></span>
                              <span className="whitespace-nowrap text-right">
                                {enrolledCount > 0
                                  ? `${submissionCount} / ${enrolledCount} Enrolled (${progressPct}%)`
                                  : `${submissionCount} Submitted (0 Enrolled)`}
                              </span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className="h-full bg-[#0d5c4d] rounded-full transition-all duration-300"
                                style={{ width: `${progressPct}%` }}
                              ></div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500 pt-1">
                              <span className="flex items-center gap-1.5 text-[#b47a16] font-bold">
                                <Clock className="h-3 w-3 shrink-0" />
                                <span>
                                  Due:{" "}
                                  {(() => {
                                    if (!asg.dueDate) return "No due date";
                                    const d = new Date(asg.dueDate);
                                    if (Number.isNaN(d.getTime())) return asg.dueDate;
                                    const datePart = d.toLocaleDateString("en-US", {
                                      month: "short",
                                      day: "numeric",
                                      year: "numeric",
                                    });
                                    const hasTime = asg.dueDate.includes("T");
                                    if (!hasTime) return datePart;
                                    const timePart = d.toLocaleTimeString("en-US", {
                                      hour: "numeric",
                                      minute: "2-digit",
                                      hour12: true,
                                    });
                                    return `${datePart} • ${timePart}`;
                                  })()}
                                </span>
                              </span>
                              {pendingCount > 0 && (
                                <span className="text-[#b47a16] font-bold">
                                  {pendingCount} Pending Review
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                            <div className="flex items-center justify-between sm:justify-start gap-1.5 w-full sm:w-auto">
                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleOpenEditAssignment(asg)}
                                  className="border-primary-border text-primary hover:bg-primary-soft text-[11px] sm:text-xs font-bold gap-1 cursor-pointer h-8 px-2.5"
                                  title="Edit Assignment"
                                >
                                  <Edit3 className="h-3.5 w-3.5 shrink-0" />
                                  <span>Edit</span>
                                </Button>

                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleOpenExtendModal(asg, false)}
                                  className="border-amber-200 text-amber-700 hover:bg-amber-50 text-[11px] sm:text-xs font-bold gap-1 cursor-pointer h-8 px-2.5"
                                  title="Extend Submission Deadline"
                                >
                                  <Clock className="h-3.5 w-3.5 shrink-0" />
                                  <span>Extend</span>
                                </Button>
                              </div>

                              <button
                                onClick={() => {
                                  if (confirm(`Remove assignment "${asg.title}"?`)) {
                                    deleteAssignment(asg.id);
                                  }
                                }}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                                title="Delete Assignment"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>

                            <Button
                              size="sm"
                              onClick={() => {
                                setAssignmentFilter(asg.id);
                                setCurrentView("submissions");
                                setActiveTab("grading");
                              }}
                              className="w-full sm:w-auto justify-center bg-[#0d5c4d] hover:bg-[#083e34] text-white font-bold text-xs gap-1.5 shadow-2xs h-9 sm:h-8 cursor-pointer whitespace-nowrap"
                            >
                              <ClipboardCheck className="h-3.5 w-3.5 shrink-0" /> Review Submissions
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SUB-VIEW 2: Online Quizzes & MCQ Arena */}
          {courseworkSubTab === "quizzes" && (isFeatureEnabled("sub_syllabus_quizzes") || isFeatureEnabled("sub_assign_model_exams")) && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-foreground flex items-center gap-2">
                    <GraduationCap className="h-5 w-5 text-primary" />
                    Online Quizzes & Timed Examination Arena
                  </h2>
                  <p className="text-xs text-slate-500">
                    Construct automated multiple-choice tests, inspect answer keys, and simulate candidate tests.
                  </p>
                </div>
              </div>

              {quizzes.length === 0 ? (
                <div className="p-8 text-center rounded-2xl border-2 border-dashed border-slate-200 bg-white space-y-3">
                  <div className="p-3 bg-primary-soft text-primary rounded-full w-fit mx-auto">
                    <HelpCircle className="h-6 w-6" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-800">No Online Quizzes Yet</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Create your first interactive MCQ quiz with automated grading and instant rationale.
                  </p>
                  <Button
                    onClick={() => {
                      setQuizToEdit(null);
                      setIsQuizModalOpen(true);
                    }}
                    className="bg-primary text-white font-bold text-xs"
                  >
                    <Plus className="h-4 w-4 mr-1" /> Create First Quiz
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {quizzes.map((quiz) => {
                    const isExpanded = expandedQuizId === quiz.id;

                    return (
                      <Card key={quiz.id} className="border-border bg-white shadow-2xs hover:shadow-xs transition-shadow">
                        <CardHeader className="p-4 sm:p-5 pb-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <span className="w-fit max-w-full truncate text-[11px] sm:text-xs font-black text-primary bg-primary-soft border border-primary-soft-border px-2.5 py-0.5 rounded-full">
                              📚 {quiz.subjectName || teacherCourses[0]?.title || "Course"}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge
                                variant={quiz.status === "published" ? "success" : "secondary"}
                                className="text-[10px] uppercase font-bold whitespace-nowrap shrink-0"
                              >
                                {quiz.status === "published" ? "🟢 Published" : "🟡 Draft"}
                              </Badge>
                              <Badge variant="outline" className="text-[10px] sm:text-xs font-mono font-bold whitespace-nowrap shrink-0">
                                {quiz.totalMarks} Marks
                              </Badge>
                              <Badge variant="outline" className={`text-[10px] sm:text-[11px] font-bold whitespace-nowrap shrink-0 ${quiz.allowRetake
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                : "bg-slate-50 text-slate-600 border-slate-200"
                                }`}>
                                {quiz.allowRetake ? "🔄 Retakes Allowed" : "🔒 1 Attempt Only"}
                              </Badge>
                            </div>
                          </div>
                          <CardTitle className="text-base font-black text-foreground mt-2 leading-snug">
                            {quiz.title}
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="p-4 sm:p-5 pt-0 space-y-3.5 sm:space-y-4">
                          <p className="text-xs text-slate-600 line-clamp-2">
                            {quiz.instructions}
                          </p>

                          {/* Metric stats pills */}
                          <div className="grid grid-cols-3 gap-2 text-center text-xs">
                            <div className="p-2.5 rounded-xl bg-background border border-border">
                              <span className="text-slate-400 block text-[10px] font-bold uppercase">Time Limit</span>
                              <span className="font-bold text-accent-hover flex items-center justify-center gap-1 mt-0.5">
                                <Clock className="h-3 w-3" /> {quiz.durationMinutes}m
                              </span>
                            </div>
                            <div className="p-2.5 rounded-xl bg-background border border-border">
                              <span className="text-slate-400 block text-[10px] font-bold uppercase">Questions</span>
                              <span className="font-bold text-slate-800 mt-0.5 block">
                                {quiz.totalQuestions || (quiz.questions || []).length} MCQs
                              </span>
                            </div>
                            <div className="p-2.5 rounded-xl bg-background border border-border">
                              <span className="text-slate-400 block text-[10px] font-bold uppercase">Due Date</span>
                              <span className="font-bold text-slate-700 text-[11px] mt-0.5 block truncate">
                                {quiz.dueDate ? quiz.dueDate.split(" ")[0] : "No limit"}
                              </span>
                            </div>
                          </div>

                          {/* Cohort attempts & average banner */}
                          {quiz.attempts && quiz.attempts.length > 0 && (
                            <div className="flex items-center justify-between gap-1.5 px-2 py-1.5 sm:p-2.5 rounded-lg sm:rounded-xl bg-primary-soft border border-primary-soft-border text-[10px] sm:text-xs">
                              <span className="text-primary font-bold sm:font-black flex items-center gap-1 sm:gap-1.5 min-w-0 truncate">
                                <Users className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                                <span className="truncate">{quiz.attempts.length} Candidates Submitted</span>
                              </span>
                              <span className="font-mono font-bold sm:font-black text-slate-800 text-[10px] sm:text-xs whitespace-nowrap shrink-0">
                                Cohort Avg: {Math.round(quiz.attempts.reduce((acc, a) => acc + a.percentage, 0) / quiz.attempts.length)}%
                              </span>
                            </div>
                          )}

                          {/* Question list preview toggle */}
                          <div className="border border-slate-100 rounded-xl overflow-hidden bg-slate-50/50">
                            <button
                              type="button"
                              onClick={() => setExpandedQuizId(isExpanded ? null : quiz.id)}
                              className="w-full px-3 py-2.5 text-[11px] sm:text-xs font-bold text-slate-700 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 cursor-pointer"
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                <HelpCircle className="h-3.5 w-3.5 text-primary shrink-0" />
                                <span className="truncate">Inspect Questions &amp; Keys ({(quiz.questions || []).length})</span>
                              </span>
                              <span className="text-slate-400 text-[10px] whitespace-nowrap shrink-0">
                                {isExpanded ? "▲ Hide" : "▼ Preview"}
                              </span>
                            </button>

                            {isExpanded && (
                              <div className="p-3 pt-0 space-y-2 border-t border-slate-200/60 max-h-60 overflow-y-auto">
                                {(quiz.questions || []).map((q, qIdx) => (
                                  <div
                                    key={q.id || qIdx}
                                    className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs space-y-1.5"
                                  >
                                    <div className="flex items-center justify-between">
                                      <span className="font-bold text-primary">
                                        Q{qIdx + 1}. {q.type.toUpperCase()} ({q.marks} Marks)
                                      </span>
                                      <span className="text-[10px] font-mono text-emerald-700 font-bold">
                                        Answer:{" "}
                                        {Array.isArray(q.correctAnswer)
                                          ? q.correctAnswer.map((idx) => String.fromCharCode(65 + Number(idx))).join(", ")
                                          : typeof q.correctAnswer === "number"
                                            ? `Choice ${String.fromCharCode(65 + q.correctAnswer)}`
                                            : String(q.correctAnswer)}
                                      </span>
                                    </div>
                                    <p className="font-medium text-slate-800 line-clamp-2">
                                      {q.questionText}
                                    </p>
                                    {q.options && q.options.length > 0 && (
                                      <div className="grid grid-cols-2 gap-1 text-[11px] pt-1">
                                        {q.options.map((opt, oIdx) => {
                                          const isOptionCorrect = Array.isArray(q.correctAnswer)
                                            ? q.correctAnswer.map(Number).includes(oIdx)
                                            : oIdx === Number(q.correctAnswer);

                                          return (
                                            <div
                                              key={oIdx}
                                              className={`px-2 py-0.5 rounded text-[10px] truncate ${isOptionCorrect
                                                ? "bg-emerald-50 text-emerald-800 font-bold border border-emerald-200"
                                                : "text-slate-500"
                                                }`}
                                            >
                                              {String.fromCharCode(65 + oIdx)}. {opt}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                    {q.explanation && (
                                      <p className="text-[10px] text-slate-500 italic pt-1 border-t border-slate-100">
                                        Rationale: {q.explanation}
                                      </p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Action Footer */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                            <div className="flex items-center justify-between sm:justify-start gap-1.5 w-full sm:w-auto">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setQuizToEdit(quiz);
                                    setIsQuizModalOpen(true);
                                  }}
                                  className="border-primary-soft-border text-primary hover:bg-primary-soft text-[11px] sm:text-xs font-bold gap-1 cursor-pointer h-8 px-2.5"
                                  title="Edit Quiz Questions"
                                >
                                  <Edit3 className="h-3.5 w-3.5 shrink-0" />
                                  <span>Edit</span>
                                </Button>

                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleOpenExtendModal(quiz, true)}
                                  className="border-amber-200 text-amber-700 hover:bg-amber-50 text-[11px] sm:text-xs font-bold gap-1 cursor-pointer h-8 px-2.5"
                                  title="Extend Submission Deadline"
                                >
                                  <Clock className="h-3.5 w-3.5 shrink-0" />
                                  <span>Extend</span>
                                </Button>

                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={async () => {
                                    const nextState = !quiz.allowRetake;
                                    await updateQuiz(quiz.id, { allowRetake: nextState });
                                    addToast({
                                      type: "success",
                                      title: nextState ? "Retakes Allowed" : "Retakes Disabled",
                                      message: nextState
                                        ? `Students are now allowed to retake "${quiz.title}".`
                                        : `Retakes disabled for "${quiz.title}". Candidates can only submit once.`
                                    });
                                  }}
                                  className={`text-[11px] sm:text-xs font-bold gap-1 cursor-pointer h-8 px-2.5 whitespace-nowrap ${quiz.allowRetake
                                    ? "border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100"
                                    : "border-slate-200 text-slate-600 bg-slate-50 hover:bg-slate-100"
                                    }`}
                                  title={quiz.allowRetake ? "Click to lock to single attempt" : "Click to allow student retakes"}
                                >
                                  <RotateCcw className="h-3 w-3 shrink-0" />
                                  <span>{quiz.allowRetake ? "Retakes" : "No Retake"}</span>
                                </Button>
                              </div>

                              <button
                                onClick={() => {
                                  if (confirm(`Delete quiz "${quiz.title}"?`)) {
                                    deleteQuiz(quiz.id);
                                  }
                                }}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                                title="Delete Quiz"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>

                            <Button
                              size="sm"
                              onClick={() => {
                                setPreviewQuiz(quiz);
                                setPreviewAnswers({});
                                setPreviewResult(null);
                              }}
                              className="w-full sm:w-auto justify-center bg-primary hover:bg-primary-hover text-white font-bold text-xs gap-1.5 shadow-2xs h-9 sm:h-8 cursor-pointer whitespace-nowrap"
                            >
                              <Eye className="h-3.5 w-3.5 shrink-0" /> Test as Student
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SUB-VIEW 3: Tutes & Study Materials Hub */}
          {courseworkSubTab === "resources" && (isFeatureEnabled("past_papers_library") || isFeatureEnabled("sub_syllabus_past_papers")) && (
            <div className="space-y-5">

              {/* KPI Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="p-3 sm:p-3.5 rounded-2xl bg-white border border-border shadow-2xs flex flex-col justify-between">
                  <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider block truncate">Total Materials</span>
                  <div className="flex items-center justify-between gap-1.5 mt-1.5">
                    <span className="text-xl font-black text-foreground leading-none">{myTeacherResources.length}</span>
                    <Badge variant="outline" className="text-[9px] sm:text-[10px] px-1.5 sm:px-2 py-0.5 font-bold text-primary bg-primary-soft border-primary-soft-border whitespace-nowrap shrink-0">
                      Active
                    </Badge>
                  </div>
                </div>

                <div className="p-3 sm:p-3.5 rounded-2xl bg-white border border-border shadow-2xs flex flex-col justify-between">
                  <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider block truncate">Class Tutes</span>
                  <div className="flex items-center justify-between gap-1.5 mt-1.5">
                    <span className="text-xl font-black text-primary leading-none">
                      {myTeacherResources.filter((r) => r.resourceType === "tute").length}
                    </span>
                    <span className="text-[10px] text-slate-400 font-medium whitespace-nowrap shrink-0">Handouts</span>
                  </div>
                </div>

                <div className="p-3 sm:p-3.5 rounded-2xl bg-white border border-border shadow-2xs flex flex-col justify-between">
                  <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider block truncate">Past Papers &amp; Models</span>
                  <div className="flex items-center justify-between gap-1.5 mt-1.5">
                    <span className="text-xl font-black text-amber-600 leading-none">
                      {myTeacherResources.filter((r) => r.resourceType === "past_paper").length}
                    </span>
                    <span className="text-[10px] text-slate-400 font-medium whitespace-nowrap shrink-0">Exam Sets</span>
                  </div>
                </div>

                <div className="p-3 sm:p-3.5 rounded-2xl bg-white border border-border shadow-2xs flex flex-col justify-between">
                  <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider block truncate">Subscribers-Only</span>
                  <div className="flex items-center justify-between gap-1.5 mt-1.5">
                    <span className="text-xl font-black text-slate-800 leading-none">
                      {myTeacherResources.filter((r) => r.visibility === "subscribers_only").length}
                    </span>
                    <Badge variant="warning" className="text-[9px] sm:text-[10px] px-1.5 sm:px-2 py-0.5 whitespace-nowrap shrink-0">
                      🔒 Protected
                    </Badge>
                  </div>
                </div>
              </div>

              {/* Filter & Search Bar */}
              <div className="p-3 bg-white border border-border rounded-2xl shadow-2xs space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  {/* Search box */}
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      value={resourceSearch}
                      onChange={(e) => setResourceSearch(e.target.value)}
                      placeholder="Search by title, syllabus topic, year (e.g. 2025), or subject..."
                      className="w-full pl-9 pr-8 h-9 rounded-xl bg-background border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-primary"
                    />
                    {resourceSearch && (
                      <button
                        type="button"
                        aria-label="Clear resource search"
                        onClick={() => setResourceSearch("")}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {/* Visibility Filter */}
                  <div className="flex items-center gap-2 w-full md:w-auto shrink-0">
                    <span className="text-xs font-bold text-slate-500 whitespace-nowrap shrink-0">Access:</span>
                    <CustomSelect
                      value={resourceVisibilityFilter}
                      onChange={(e) => setResourceVisibilityFilter(e.target.value as "all" | "public" | "subscribers_only")}
                      containerClassName="flex-1 md:w-auto"
                      className="w-full md:w-auto h-9 px-3 rounded-xl bg-background border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
                    >
                      <option value="all">All Access Levels</option>
                      <option value="public">🌐 Public Access</option>
                      <option value="subscribers_only">🔒 Subscribers Only</option>
                    </CustomSelect>
                  </div>
                </div>

                {/* Type pills filter */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-1.5 pt-2.5 border-t border-slate-100">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider shrink-0 sm:mr-1">Type:</span>
                  <div className="grid grid-cols-2 sm:flex sm:items-center sm:flex-wrap gap-1.5 w-full sm:w-auto">
                    {[
                      { id: "all" as const, label: "All Items", mobileLabel: "All Items", count: myTeacherResources.length },
                      {
                        id: "tute" as const,
                        label: "📝 Class Tutes",
                        mobileLabel: "📝 Class Tutes",
                        count: myTeacherResources.filter((r) => r.resourceType === "tute").length
                      },
                      {
                        id: "past_paper" as const,
                        label: "📑 Past Papers & Model Exams",
                        mobileLabel: "📑 Past Papers",
                        count: myTeacherResources.filter((r) => r.resourceType === "past_paper").length
                      },
                      {
                        id: "book" as const,
                        label: "📖 Books & Guides",
                        mobileLabel: "📖 Books & Guides",
                        count: myTeacherResources.filter((r) => r.resourceType === "book").length
                      }
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setResourceTypeFilter(tab.id)}
                        className={`w-full sm:w-auto flex items-center justify-center text-[11px] sm:text-xs px-2 sm:px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap truncate ${resourceTypeFilter === tab.id
                          ? "bg-primary text-white shadow-xs"
                          : "bg-surface-muted text-slate-600 hover:bg-slate-100 border border-slate-200"
                          }`}
                      >
                        <span className="sm:hidden truncate">{tab.mobileLabel} ({tab.count})</span>
                        <span className="hidden sm:inline">{tab.label} ({tab.count})</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Resource Card Grid */}
              {filteredTeacherResources.length === 0 ? (
                <div className="p-10 text-center rounded-2xl border-2 border-dashed border-slate-200 bg-white space-y-3">
                  <div className="p-3 bg-primary-soft text-primary rounded-full w-fit mx-auto">
                    <BookOpen className="h-6 w-6" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-800">No Study Materials Found</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {resourceSearch || resourceTypeFilter !== "all" || resourceVisibilityFilter !== "all"
                      ? "No materials match the chosen filter criteria. Try clearing the search or switching types."
                      : "Upload your first PDF tute, model exam paper, or study guide for your students."}
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-2">
                    {(resourceSearch || resourceTypeFilter !== "all" || resourceVisibilityFilter !== "all") && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setResourceSearch("");
                          setResourceTypeFilter("all");
                          setResourceVisibilityFilter("all");
                        }}
                        className="text-xs font-bold"
                      >
                        Clear Filters
                      </Button>
                    )}
                    <Button
                      size="sm"
                      onClick={() => {
                        setResourceToEdit(null);
                        setIsResourceModalOpen(true);
                      }}
                      className="bg-primary hover:bg-primary-hover text-white font-bold text-xs"
                    >
                      <UploadCloud className="h-3.5 w-3.5 mr-1" /> Upload Material
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredTeacherResources.map((res) => {
                    const isTute = res.resourceType === "tute";
                    const isPastPaper = res.resourceType === "past_paper";
                    const isSubscribersOnly = res.visibility === "subscribers_only";

                    return (
                      <Card
                        key={res.id}
                        className="border-border bg-white shadow-2xs hover:shadow-sm transition-all overflow-hidden flex flex-col justify-between"
                      >
                        {/* Cover Image Banner */}
                        <div className="relative h-32 w-full bg-slate-900 overflow-hidden">
                          <Image
                            src={res.coverImage || "https://images.unsplash.com/photo-1635070041078-e363dbe005cb?w=600&auto=format&fit=crop&q=80"}
                            alt={res.title}
                            fill
                            unoptimized
                            sizes="(max-width: 768px) 100vw, 33vw"
                            className="object-cover opacity-75 group-hover:scale-105 transition-transform duration-500"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />

                          {/* Top Badges */}
                          <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1.5 flex-wrap">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-black/60 text-white backdrop-blur-xs border border-white/20">
                              {isTute ? "📝 Class Tute" : isPastPaper ? "📑 Past Paper" : "📖 Study Guide"}
                            </span>

                            <Badge
                              variant={isSubscribersOnly ? "warning" : "success"}
                              className="text-[10px] font-bold shadow-xs backdrop-blur-xs"
                            >
                              {isSubscribersOnly ? "🔒 Subscribers" : "🌐 Public"}
                            </Badge>
                          </div>

                          {/* Bottom info on banner */}
                          <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-white text-[11px] font-bold">
                            <span className="truncate max-w-[180px] bg-primary/90 px-2 py-0.5 rounded-md backdrop-blur-xs border border-white/10">
                              📚 {res.subject}
                            </span>
                            {res.year && (
                              <span className="bg-amber-500/90 text-white px-2 py-0.5 rounded-md font-mono text-[10px]">
                                {res.year} A/L
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Card Content Body */}
                        <CardContent className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                          <div className="space-y-2">
                            {res.topic && (
                              <p className="text-[11px] font-bold text-primary truncate">
                                📌 {res.topic}
                              </p>
                            )}

                            <h3 className="text-sm font-black text-foreground line-clamp-2 leading-snug" title={res.title}>
                              {res.title}
                            </h3>

                            <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                              {res.description || "Curriculum-aligned lecture guide with worked solutions."}
                            </p>

                            {/* Past Paper Specific Badges */}
                            {isPastPaper && (
                              <div className="flex flex-wrap gap-1 pt-1">
                                {res.medium && (
                                  <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                                    🗣️ {res.medium} Medium
                                  </span>
                                )}
                                {res.paperPart && (
                                  <span className="text-[10px] px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                                    {res.paperPart}
                                  </span>
                                )}
                                {res.hasMarkingScheme && (
                                  <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold flex items-center gap-0.5">
                                    <Check className="h-3 w-3" /> Marking Scheme
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Specs and stats pill */}
                            <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-100">
                              <span className="font-mono text-slate-500 font-semibold">
                                {res.fileType || "PDF"}{res.fileSize ? ` • ${res.fileSize}` : ""}{res.pageCount ? ` • ${res.pageCount} Pages` : ""}
                              </span>
                              <span className="flex items-center gap-2">
                                <span className="flex items-center gap-0.5" title="Student Views">
                                  <Eye className="h-3 w-3 text-slate-400" /> {res.viewsCount || 0}
                                </span>
                                <span className="flex items-center gap-0.5 text-primary font-bold" title="Downloads">
                                  <Download className="h-3 w-3" /> {res.downloadsCount || 0}
                                </span>
                              </span>
                            </div>
                          </div>

                          {/* Draft / Published status strip */}
                          {res.status === "draft" || res.status === "unpublished" ? (
                            <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-amber-50 border border-amber-200">
                              <span className="text-[11px] font-bold text-amber-800">
                                🟡 {res.status === "draft" ? "Draft" : "Unpublished"} — hidden from students
                              </span>
                              <Button
                                size="sm"
                                onClick={() => updateLibraryResource(res.id, { status: "published" })}
                                className="h-6 text-[11px] font-bold bg-primary hover:bg-primary-hover text-white px-2.5 cursor-pointer"
                                title="Publish this material to students"
                              >
                                Publish
                              </Button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-emerald-50 border border-emerald-200">
                              <span className="text-[11px] font-bold text-emerald-800">
                                🟢 Published — visible to students
                              </span>
                              <button
                                type="button"
                                onClick={() => updateLibraryResource(res.id, { status: "unpublished" })}
                                className="text-[11px] font-bold text-slate-600 hover:text-rose-600 underline cursor-pointer"
                                title="Hide this material from students"
                              >
                                Unpublish
                              </button>
                            </div>
                          )}

                          {/* Actions Footer */}
                          <div className="flex items-center justify-between gap-1.5 pt-3 border-t border-slate-100">
                            <div className="flex items-center gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  recordResourceView(res.id);
                                  setInspectingResource(res);
                                  setResourceViewerPage(1);
                                  setResourceViewerTab("document");
                                }}
                                className="h-7 text-xs font-bold text-primary border-primary-soft-border hover:bg-primary-soft px-2 cursor-pointer"
                                title="Inspect & Read Document"
                              >
                                <Eye className="h-3.5 w-3.5 mr-1" /> Read
                              </Button>

                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setResourceToEdit(res);
                                  setIsResourceModalOpen(true);
                                }}
                                className="h-7 text-xs font-bold text-slate-700 hover:bg-slate-50 px-2 cursor-pointer"
                                title="Edit Material"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </Button>

                              <button
                                type="button"
                                onClick={() => {
                                  if (confirm(`Delete material "${res.title}" from library?`)) {
                                    deleteLibraryResource(res.id);
                                  }
                                }}
                                className="h-7 w-7 flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                title="Delete Material"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <Button
                              size="sm"
                              onClick={() => handleDownloadResource(res)}
                              className="h-7 text-xs font-bold bg-primary hover:bg-primary-hover text-white gap-1 px-2.5 cursor-pointer shadow-2xs"
                              title="Download File"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>Download</span>
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Class Performance Analytics (Section 6.5) */}
      {activeTab === "analytics" && (
        <div className="space-y-6">
          <div>
            <h2 className="text-base font-extrabold text-foreground flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-primary" />
              Class Performance Analytics (Section 6.5)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cohorts mark distributions conforming to Sri Lankan G.C.E A/L grading benchmarks.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Chart Column (7 cols) */}
            <Card className="lg:col-span-7 border-border bg-white shadow-2xs">
              <CardHeader className="p-6 pb-2">
                <CardTitle className="text-sm font-black text-foreground">
                  Marks Grade Distribution
                </CardTitle>
                <p className="text-xs text-slate-500">
                  Breakdown of evaluated student submissions across benchmark bands.
                </p>
              </CardHeader>
              <CardContent className="p-6 pt-2">
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={gradeDistribution}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                      <XAxis dataKey="grade" stroke="#94a3b8" fontSize={11} />
                      <YAxis stroke="#94a3b8" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--color-primary)",
                          borderColor: "var(--color-primary)",
                          color: "#fff",
                          borderRadius: "12px",
                          fontSize: "12px"
                        }}
                      />
                      <Bar dataKey="count" radius={[6, 6, 0, 0]} fill="var(--color-primary)" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            {/* Benchmark Summary (5 cols) */}
            <Card className="lg:col-span-5 border-border bg-white shadow-2xs">
              <CardHeader className="p-6 pb-2">
                <CardTitle className="text-sm font-black text-foreground">
                  Faculty Benchmark Indicators
                </CardTitle>
              </CardHeader>
              <CardContent className="p-6 space-y-4">
                <div className="p-3.5 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-between">
                  <div>
                    <p className="text-xs text-primary font-bold">Class Average</p>
                    <p className="text-xl font-black text-foreground mt-0.5">{benchmarkStats.classAvg}</p>
                  </div>
                  <Badge variant={benchmarkStats.classAvg !== "N/A" ? "success" : "outline"}>
                    {benchmarkStats.classAvg !== "N/A" ? "Live Calculated" : "No Data"}
                  </Badge>
                </div>

                <div className="p-3.5 rounded-xl bg-background border border-border flex items-center justify-between">
                  <div>
                    <p className="text-xs text-slate-600 font-bold">On-Time Submission Rate</p>
                    <p className="text-xl font-black text-foreground mt-0.5">{benchmarkStats.onTimeRate}</p>
                  </div>
                  <Badge variant="outline">Submissions</Badge>
                </div>

                <div className="p-3.5 rounded-xl bg-accent-soft border border-[#fde4af] flex items-center justify-between">
                  <div>
                    <p className="text-xs text-accent-hover font-bold">Students Needing Support</p>
                    <p className="text-xl font-black text-foreground mt-0.5">{benchmarkStats.needingSupport} Students</p>
                  </div>
                  <Badge variant={benchmarkStats.needingSupport > 0 ? "warning" : "outline"}>
                    {benchmarkStats.needingSupport > 0 ? "Follow-up" : "Normal"}
                  </Badge>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Student Roster Table */}
          <Card className="border-border bg-white shadow-2xs">
            <CardHeader className="p-6 pb-3 border-b border-border">
              <CardTitle className="text-sm font-black text-foreground">
                Student Performance Roster
              </CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-background text-slate-500 font-bold uppercase tracking-wider border-b border-border">
                  <tr>
                    <th className="py-3 px-4">Student Name</th>
                    <th className="py-3 px-4">Index No</th>
                    <th className="py-3 px-4">Class</th>
                    <th className="py-3 px-4">Submitted</th>
                    <th className="py-3 px-4">Average</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {studentRoster.map((st, i) => (
                    <tr key={i} className="hover:bg-background">
                      <td className="py-3 px-4 font-bold text-slate-900">{st.name}</td>
                      <td className="py-3 px-4 font-mono text-slate-500">{st.index}</td>
                      <td className="py-3 px-4 text-slate-600">{st.class}</td>
                      <td className="py-3 px-4 text-slate-600">{st.submitted}</td>
                      <td className="py-3 px-4 font-mono font-bold text-primary">{st.avg}</td>
                      <td className="py-3 px-4">
                        <Badge
                          variant={
                            st.status === "Distinction"
                              ? "success"
                              : st.status === "Merit"
                                ? "default"
                                : "warning"
                          }
                        >
                          {st.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                  {studentRoster.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-slate-400">
                        No student submission records available yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Modal: Create Assignment */}
      <Modal
        isOpen={isCreateAsgModalOpen}
        onClose={() => setIsCreateAsgModalOpen(false)}
        title="Create New Assignment"
        description="Publish problem sets, lab guides, or questions to enrolled students."
      >
        <form onSubmit={handleCreateAssignmentSubmit} className="space-y-4">
          {/* Subject / Course & Syllabus Topic Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Subject / Course <span className="text-rose-500">*</span>
              </label>
              <CourseDropdown
                value={newCourseId}
                options={teacherCourses}
                onChange={(val) => {
                  setNewCourseId(val);
                  const selectedC = courses.find((c) => c.id === val);
                  if (selectedC?.units?.[0]?.topics?.[0]) {
                    setNewTopic(`${selectedC.units[0].title} • ${selectedC.units[0].topics[0].title}`);
                  }
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Syllabus Unit / Topic
              </label>
              {asgAvailableTopics.length > 0 ? (
                <div className="space-y-1.5">
                  <TopicDropdown
                    value={newTopic}
                    options={asgAvailableTopics}
                    onChange={setNewTopic}
                  />
                  {newTopic === "__custom__" && (
                    <input
                      type="text"
                      required
                      placeholder="Type custom topic name..."
                      value={customTopic}
                      onChange={(e) => setCustomTopic(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-amber-50/50 border border-amber-300 text-xs text-slate-900"
                    />
                  )}
                </div>
              ) : (
                <input
                  type="text"
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  placeholder="e.g. Unit 1: Quadratic Functions"
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
                />
              )}
            </div>
          </div>

          <div>
            <label className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
              Assignment Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Differentiation Proofs Set 02"
              className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Maximum Marks
              </label>
              <input
                type="number"
                value={newMaxMarks}
                onChange={(e) => setNewMaxMarks(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Due Date
              </label>
              <DatePickerDropdown
                value={toDatePart(newDueDate)}
                onChange={(dateVal) => {
                  setNewDueDate(dateVal ? `${dateVal}T${toTimePart(newDueDate)}` : "");
                }}
              />
            </div>
            <div>
              <label className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Due Time
              </label>
              <TimePickerDropdown
                value={toTimePart(newDueDate)}
                onChange={(timeVal) => {
                  const dateVal = toDatePart(newDueDate) || new Date().toISOString().slice(0, 10);
                  setNewDueDate(`${dateVal}T${timeVal || "23:59"}`);
                }}
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
              Instructions & Problem Description
            </label>
            <textarea
              rows={4}
              value={newInstructions}
              onChange={(e) => setNewInstructions(e.target.value)}
              placeholder="Detailed guidelines and formatting requirements..."
              className="w-full p-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
              Attach Assignment Question Paper / PDF (Optional)
            </label>
            {asgPdfFile ? (
              <div className="flex items-center justify-between p-3 rounded-xl bg-white border border-primary-soft-border text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center font-bold shrink-0">
                    <FileUp className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800 truncate">{asgPdfFile.name}</p>
                    <p className="text-[10px] text-slate-400 font-mono">{asgPdfFile.size}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAsgPdfFile(null)}
                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                  title="Remove Attachment"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-2 p-3 border-2 border-dashed border-primary-soft-border hover:border-primary bg-background rounded-xl cursor-pointer transition-colors group">
                <UploadCloud className="h-4 w-4 sm:h-5 sm:w-5 text-primary shrink-0 group-hover:scale-110 transition-transform" />
                <span className="text-[11px] sm:text-xs font-bold text-foreground leading-snug">
                  Upload Assignment PDF (.pdf)
                </span>
                <input
                  type="file"
                  accept=".pdf"
                  onChange={handleAsgFileUpload}
                  className="hidden"
                />
              </label>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2.5 sm:gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsCreateAsgModalOpen(false)}
              className="w-full sm:w-auto justify-center h-9 text-xs font-bold"
            >
              Cancel
            </Button>
            <Button type="submit" className="w-full sm:w-auto justify-center h-9 bg-primary hover:bg-primary-hover text-white text-xs font-bold cursor-pointer">
              Publish Assignment
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Edit Assignment */}
      <Modal
        isOpen={isEditAsgModalOpen}
        onClose={() => setIsEditAsgModalOpen(false)}
        title="Edit Assignment"
        description="Update assignment problem sets, deadlines, or question paper documents."
      >
        <form onSubmit={handleUpdateAssignmentSubmit} className="space-y-4">
          {/* Subject / Course & Syllabus Topic Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Subject / Course <span className="text-rose-500">*</span>
              </label>
              <CourseDropdown
                value={editCourseId}
                options={teacherCourses}
                onChange={(val) => {
                  setEditCourseId(val);
                  const selectedC = courses.find((c) => c.id === val);
                  if (selectedC?.units?.[0]?.topics?.[0]) {
                    setEditTopic(`${selectedC.units[0].title} • ${selectedC.units[0].topics[0].title}`);
                  }
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Syllabus Unit / Topic
              </label>
              {editAsgAvailableTopics.length > 0 ? (
                <div className="space-y-1.5">
                  <TopicDropdown
                    value={editTopic}
                    options={editAsgAvailableTopics}
                    onChange={setEditTopic}
                  />
                  {editTopic === "__custom__" && (
                    <input
                      type="text"
                      required
                      placeholder="Type custom topic name..."
                      value={editCustomTopic}
                      onChange={(e) => setEditCustomTopic(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-amber-50/50 border border-amber-300 text-xs text-slate-900"
                    />
                  )}
                </div>
              ) : (
                <input
                  type="text"
                  value={editTopic}
                  onChange={(e) => setEditTopic(e.target.value)}
                  placeholder="e.g. Unit 1: Quadratic Functions"
                  className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
                />
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
              Assignment Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="e.g. Differentiation Proofs Set 02"
              className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Maximum Marks
              </label>
              <input
                type="number"
                value={editMaxMarks}
                onChange={(e) => setEditMaxMarks(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Due Date
              </label>
              <DatePickerDropdown
                value={toDatePart(editDueDate)}
                onChange={(dateVal) => {
                  setEditDueDate(dateVal ? `${dateVal}T${toTimePart(editDueDate)}` : "");
                }}
              />
            </div>
            <div>
              <label className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Due Time
              </label>
              <TimePickerDropdown
                value={toTimePart(editDueDate)}
                onChange={(timeVal) => {
                  const dateVal = toDatePart(editDueDate) || new Date().toISOString().slice(0, 10);
                  setEditDueDate(`${dateVal}T${timeVal || "23:59"}`);
                }}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
              Instructions & Problem Description
            </label>
            <textarea
              rows={4}
              value={editInstructions}
              onChange={(e) => setEditInstructions(e.target.value)}
              placeholder="Detailed guidelines and formatting requirements..."
              className="w-full p-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
              Attached Assignment Question Paper / PDF
            </label>
            {editAsgPdfFile ? (
              <div className="flex items-center justify-between p-3 rounded-xl bg-white border border-primary-soft-border text-xs">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
                    <FileUp className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="font-bold text-slate-800">{editAsgPdfFile.name}</p>
                    <p className="text-[10px] text-slate-400 font-mono">{editAsgPdfFile.size}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditAsgPdfFile(null)}
                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                  title="Remove Attachment"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-2 p-3.5 border-2 border-dashed border-primary-soft-border hover:border-primary bg-background rounded-xl cursor-pointer transition-colors group">
                <UploadCloud className="h-5 w-5 text-primary group-hover:scale-110 transition-transform" />
                <span className="text-xs font-bold text-foreground">
                  Upload / Replace Assignment PDF Document (.pdf)
                </span>
                <input
                  type="file"
                  accept=".pdf"
                  onChange={handleEditAsgFileUpload}
                  className="hidden"
                />
              </label>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsEditAsgModalOpen(false)}
              className="h-8 sm:h-9 px-3 sm:px-4 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold"
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" className="h-8 sm:h-9 px-3 sm:px-4 rounded-lg sm:rounded-xl bg-primary hover:bg-primary-hover text-white text-[11px] sm:text-xs font-bold cursor-pointer">
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Create Lesson (Multi-Format: PDF, Slides, Video, Theory Notes) */}
      <Modal
        isOpen={isCreateLessonModalOpen}
        onClose={() => setIsCreateLessonModalOpen(false)}
        title="Add New Lesson to Syllabus"
        description="Upload coursework PDF documents, classroom presentation slides, or video lectures."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleCreateLessonSubmit} className="space-y-4">
          {/* Target Course, Unit & Topic Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-background p-3.5 rounded-2xl border border-border">
            {/* Target Course */}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-foreground mb-1">
                Target Course
              </label>
              <CourseDropdown
                value={lessonCourseId}
                options={teacherCourses}
                prefix=""
                placeholder="Select course..."
                triggerClassName="w-full h-9 px-2.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 font-semibold focus:outline-none focus:border-primary flex items-center justify-between gap-2 text-left cursor-pointer"
                onChange={(val) => {
                  setLessonCourseId(val);
                  const crs = courses.find((c) => c.id === val);
                  if (crs && crs.units[0]) {
                    setLessonUnitId(crs.units[0].id);
                    if (crs.units[0].topics[0]) {
                      setLessonTopicId(crs.units[0].topics[0].id);
                    }
                  }
                }}
              />
            </div>

            {/* Unit / Module */}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-foreground mb-1">
                Unit / Module
              </label>
              <CourseDropdown
                value={activeSelectedUnit?.id || ""}
                options={currentUnits}
                prefix=""
                placeholder="Select unit..."
                triggerClassName="w-full h-9 px-2.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 font-semibold focus:outline-none focus:border-primary flex items-center justify-between gap-2 text-left cursor-pointer"
                onChange={(val) => {
                  setLessonUnitId(val);
                  const u = currentUnits.find((unit) => unit.id === val);
                  if (u && u.topics[0]) {
                    setLessonTopicId(u.topics[0].id);
                  }
                }}
              />
            </div>

            {/* Syllabus Topic */}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-foreground mb-1">
                Syllabus Topic
              </label>
              <CourseDropdown
                value={activeSelectedTopic?.id || ""}
                options={currentTopics}
                prefix=""
                placeholder="Select topic..."
                triggerClassName="w-full h-9 px-2.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 font-semibold focus:outline-none focus:border-primary flex items-center justify-between gap-2 text-left cursor-pointer"
                onChange={setLessonTopicId}
              />
            </div>
          </div>

          {/* Lesson Title & Brief Description */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-foreground mb-1">
                Lesson Title <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={lessonTitle}
                onChange={(e) => setLessonTitle(e.target.value)}
                placeholder="e.g. Lesson 4: Integration by Substitution"
                className="w-full h-10 px-3.5 rounded-xl bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-foreground mb-1">
                Short Description
              </label>
              <input
                type="text"
                value={lessonDescription}
                onChange={(e) => setLessonDescription(e.target.value)}
                placeholder="e.g. Theory notes, worked proofs, and revision problem sheet"
                className="w-full h-10 px-3.5 rounded-xl bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
            </div>
          </div>

          {/* Delivery Format Picker */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-foreground mb-1.5">
              Select Lesson Delivery Format:
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => setLessonContentType("pdf")}
                className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between ${lessonContentType === "pdf"
                  ? "bg-primary-soft border-primary shadow-2xs ring-1 ring-primary"
                  : "bg-white border-slate-200 hover:border-slate-300"
                  }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <div className="h-8 w-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
                    <FileText className="h-4 w-4" />
                  </div>
                  {lessonContentType === "pdf" && (
                    <span className="h-2 w-2 rounded-full bg-primary" />
                  )}
                </div>
                <div>
                  <p className="font-extrabold text-xs text-foreground">PDF Document</p>
                  <p className="text-[10px] text-slate-500">Worksheet / Notes</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setLessonContentType("slides")}
                className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between ${lessonContentType === "slides"
                  ? "bg-primary-soft border-primary shadow-2xs ring-1 ring-primary"
                  : "bg-white border-slate-200 hover:border-slate-300"
                  }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <div className="h-8 w-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
                    <Presentation className="h-4 w-4" />
                  </div>
                  {lessonContentType === "slides" && (
                    <span className="h-2 w-2 rounded-full bg-primary" />
                  )}
                </div>
                <div>
                  <p className="font-extrabold text-xs text-foreground">Presentation Slides</p>
                  <p className="text-[10px] text-slate-500">PPTX / Slide Deck</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setLessonContentType("video")}
                className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between ${lessonContentType === "video"
                  ? "bg-primary-soft border-primary shadow-2xs ring-1 ring-primary"
                  : "bg-white border-slate-200 hover:border-slate-300"
                  }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <div className="h-8 w-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                    <Video className="h-4 w-4" />
                  </div>
                  {lessonContentType === "video" && (
                    <span className="h-2 w-2 rounded-full bg-primary" />
                  )}
                </div>
                <div>
                  <p className="font-extrabold text-xs text-foreground">Video Lecture</p>
                  <p className="text-[10px] text-slate-500">Recording / URL</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setLessonContentType("rich_text")}
                className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between ${lessonContentType === "rich_text"
                  ? "bg-primary-soft border-primary shadow-2xs ring-1 ring-primary"
                  : "bg-white border-slate-200 hover:border-slate-300"
                  }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold">
                    <Layers className="h-4 w-4" />
                  </div>
                  {lessonContentType === "rich_text" && (
                    <span className="h-2 w-2 rounded-full bg-primary" />
                  )}
                </div>
                <div>
                  <p className="font-extrabold text-xs text-foreground">Theory Notes</p>
                  <p className="text-[10px] text-slate-500">Rich Text &amp; Math</p>
                </div>
              </button>
            </div>
          </div>

          {/* Dynamic Content Panel by Format */}
          {lessonContentType === "pdf" && (
            <div className="p-4 rounded-2xl bg-background border border-border space-y-3">
              <label className="block text-xs font-bold uppercase tracking-wider text-foreground">
                Upload Coursework PDF File:
              </label>

              {uploadedMainFile ? (
                <div className="flex items-center justify-between p-3 rounded-xl bg-white border border-emerald-200 shadow-2xs">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="font-bold text-xs text-foreground">{uploadedMainFile.name}</p>
                      <p className="text-[10px] text-emerald-600 font-semibold">
                        {uploadedMainFile.size} • Ready for classroom distribution
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove uploaded file"
                    onClick={() => setUploadedMainFile(null)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-primary-soft-border hover:border-primary bg-white rounded-2xl cursor-pointer transition-colors group">
                  <UploadCloud className="h-8 w-8 text-primary group-hover:scale-110 transition-transform mb-2" />
                  <p className="text-xs font-bold text-foreground">
                    Click to browse or drag &amp; drop PDF document
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Supports .pdf textbooks, worksheets, and lecture summaries (up to 50MB)
                  </p>
                  <input
                    type="file"
                    accept=".pdf"
                    onChange={handleMainFileUpload}
                    className="hidden"
                  />
                </label>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Optional Document Study Notes &amp; Highlights:
                </label>
                <textarea
                  rows={2}
                  value={lessonBody}
                  onChange={(e) => setLessonBody(e.target.value)}
                  placeholder="Outline key learning outcomes, pages to focus on, or homework exercise numbers..."
                  className="w-full p-2.5 rounded-xl bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
                />
              </div>
            </div>
          )}

          {lessonContentType === "slides" && (
            <div className="p-4 rounded-2xl bg-background border border-border space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-foreground leading-snug">
                  Upload Presentation Slide Deck:
                </label>
                <div className="flex items-center justify-between sm:justify-end gap-2 text-xs text-slate-600 font-semibold shrink-0">
                  <span className="whitespace-nowrap">Number of Slides:</span>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={lessonSlidesCount}
                    onChange={(e) => setLessonSlidesCount(Number(e.target.value))}
                    className="w-16 h-8 px-2 text-center rounded-lg bg-white border border-slate-300 text-xs font-bold focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              {uploadedMainFile ? (
                <div className="flex items-center justify-between p-3 rounded-xl bg-white border border-emerald-200 shadow-2xs">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center font-bold">
                      <Presentation className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="font-bold text-xs text-foreground">{uploadedMainFile.name}</p>
                      <p className="text-[10px] text-emerald-600 font-semibold">
                        {uploadedMainFile.size} • {lessonSlidesCount} Interactive Slides Loaded
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove uploaded file"
                    onClick={() => setUploadedMainFile(null)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-primary-soft-border hover:border-primary bg-white rounded-2xl cursor-pointer transition-colors group">
                  <Presentation className="h-8 w-8 text-purple-600 group-hover:scale-110 transition-transform mb-2" />
                  <p className="text-xs font-bold text-foreground">
                    Click to browse or drag &amp; drop Presentation Slides
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Supports Microsoft PowerPoint (.pptx, .ppt) and PDF slide decks
                  </p>
                  <input
                    type="file"
                    accept=".pptx,.ppt,.pdf"
                    onChange={handleMainFileUpload}
                    className="hidden"
                  />
                </label>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Slide Deck Summary &amp; Speaker Points:
                </label>
                <textarea
                  rows={2}
                  value={lessonBody}
                  onChange={(e) => setLessonBody(e.target.value)}
                  placeholder="Key slide takeaways, diagrams breakdown, and topics covered..."
                  className="w-full p-2.5 rounded-xl bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
                />
              </div>
            </div>
          )}

          {lessonContentType === "video" && (
            <div className="p-3.5 sm:p-4 rounded-2xl bg-background border border-border space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-foreground leading-snug">
                  Video Lecture Source:
                </label>
                <div className="flex items-center justify-between sm:justify-end gap-2 text-xs text-slate-600 font-semibold shrink-0">
                  <span className="whitespace-nowrap">Class Duration:</span>
                  <input
                    type="text"
                    value={lessonVideoDuration}
                    onChange={(e) => setLessonVideoDuration(e.target.value)}
                    placeholder="e.g. 45 mins"
                    className="w-20 h-7 px-1.5 text-center rounded-lg bg-white border border-slate-300 text-[11px] font-bold focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              {/* Video URL Input */}
              <div>
                <label className="text-[11px] font-bold text-slate-600 mb-1.5 flex items-start gap-1.5 leading-snug">
                  <Link2 className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
                  <span>Paste Online Video URL (YouTube, Vimeo, Google Drive, or Google Meet recording):</span>
                </label>
                <input
                  type="url"
                  value={lessonVideoUrl}
                  onChange={(e) => setLessonVideoUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... or https://meet.google.com/xyz-record"
                  className="w-full h-10 px-3 rounded-xl bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
                />
              </div>

              <div className="text-center text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                — OR UPLOAD LOCAL VIDEO RECORDING —
              </div>

              {uploadedMainFile ? (
                <div className="flex items-center justify-between p-3 rounded-xl bg-white border border-emerald-200 shadow-2xs">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold shrink-0">
                      <Film className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-xs text-foreground truncate">{uploadedMainFile.name}</p>
                      <p className="text-[10px] text-emerald-600 font-semibold">
                        {uploadedMainFile.size} • Video uploaded &amp; ready to stream
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove uploaded file"
                    onClick={() => setUploadedMainFile(null)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center text-center p-4 border-2 border-dashed border-primary-soft-border hover:border-primary bg-white rounded-2xl cursor-pointer transition-colors group">
                  <Video className="h-6 w-6 text-blue-600 group-hover:scale-110 transition-transform mb-1.5" />
                  <p className="text-xs font-bold text-foreground leading-snug">
                    Click to browse or drop video file (.mp4, .webm, .mov)
                  </p>
                  <input
                    type="file"
                    accept="video/*"
                    onChange={handleMainFileUpload}
                    className="hidden"
                  />
                </label>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Video Description &amp; Lecture Chapters:
                </label>
                <textarea
                  rows={2}
                  value={lessonBody}
                  onChange={(e) => setLessonBody(e.target.value)}
                  placeholder="Classroom agenda, timestamp chapters, and key problem proofs covered in the recording..."
                  className="w-full p-2.5 rounded-xl bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
                />
              </div>
            </div>
          )}

          {lessonContentType === "rich_text" && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-foreground mb-1">
                Lesson Content Body / Theory Notes
              </label>
              <textarea
                rows={5}
                value={lessonBody}
                onChange={(e) => setLessonBody(e.target.value)}
                placeholder="Enter comprehensive lecture text, key equations, derivations, and worked examples..."
                className="w-full p-3 rounded-xl bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
              />
            </div>
          )}

          {/* Supplementary Attachments Bar */}
          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex items-start sm:items-center justify-between gap-2.5">
              <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-foreground flex items-start sm:items-center gap-1.5 min-w-0 leading-snug">
                <Paperclip className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5 sm:mt-0" />
                <span>Attach Supplementary Materials (Worksheets / Past Papers / PDFs):</span>
              </label>
              <label className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-primary-soft hover:bg-primary-soft-border text-primary text-[11px] sm:text-xs font-bold cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap shrink-0">
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>Add File</span>
                <input
                  type="file"
                  onChange={handleSupplementaryFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            {supplementaryFiles.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {supplementaryFiles.map((file, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-background border border-slate-200 text-xs"
                  >
                    <FileText className="h-3.5 w-3.5 text-primary" />
                    <span className="font-semibold text-slate-800">{file.name}</span>
                    <span className="text-[10px] text-slate-400">({file.size})</span>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => removeSupplementaryFile(idx)}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Modal Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-2.5 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsCreateLessonModalOpen(false)}
              className="h-8 sm:h-9 px-3 sm:px-4 rounded-lg sm:rounded-xl border-slate-300 font-bold text-[11px] sm:text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              className="h-8 sm:h-9 px-3 sm:px-4 bg-primary hover:bg-primary-hover text-white font-bold text-[11px] sm:text-xs rounded-lg sm:rounded-xl shadow-xs gap-1.5"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>Add to Syllabus</span>
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Create Announcement / Feed Update */}
      <Modal
        isOpen={isCreateAnnouncementModalOpen}
        onClose={() => setIsCreateAnnouncementModalOpen(false)}
        title="Publish Notice & Learning Feed Update"
        description="Post lecture notes, paper discussions, or batch notices directly to your students' Learning Feed."
      >
        <form onSubmit={handleCreateAnnouncementSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
              Notice Title
            </label>
            <input
              type="text"
              required
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder="e.g. 2024 Provincial Model Paper Analysis & Vault Notes"
              className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Target Batch
              </label>
              <CustomSelect
                value={annAudience}
                onChange={(e) => setAnnAudience(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
              >
                {teacherBatchOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
                <option value="__custom__">✏️ Other / Custom Batch Name...</option>
              </CustomSelect>
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Priority
              </label>
              <CustomSelect
                value={annPriority}
                onChange={(e) => setAnnPriority(e.target.value as "normal" | "high")}
                className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
              >
                <option value="normal">Standard Notice</option>
                <option value="high">High Priority / Urgent</option>
              </CustomSelect>
            </div>
          </div>

          {annAudience === "__custom__" && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Custom Batch Name
              </label>
              <input
                type="text"
                required
                value={customAudience}
                onChange={(e) => setCustomAudience(e.target.value)}
                placeholder="e.g. 2026 A/L Revision Batch, Saturday Group A"
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
              Message Content
            </label>
            <textarea
              rows={4}
              required
              value={annMessage}
              onChange={(e) => setAnnMessage(e.target.value)}
              placeholder="Enter lecture details, topics covered, download instructions, or live session reminders..."
              className="w-full p-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsCreateAnnouncementModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" className="bg-primary hover:bg-primary-hover text-white font-bold cursor-pointer">
              Publish to Learning Feed
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Edit Announcement / Feed Update */}
      <Modal
        isOpen={isEditAnnouncementModalOpen}
        onClose={() => {
          setIsEditAnnouncementModalOpen(false);
          setEditingNotice(null);
        }}
        title="Edit Learning Feed Notice"
        description="Update the notice title, target batch, or content for your students."
      >
        <form onSubmit={handleEditAnnouncementSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
              Notice Title
            </label>
            <input
              type="text"
              required
              value={editAnnTitle}
              onChange={(e) => setEditAnnTitle(e.target.value)}
              className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Target Batch
              </label>
              <CustomSelect
                value={editAnnAudience}
                onChange={(e) => setEditAnnAudience(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
              >
                {teacherBatchOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
                <option value="__custom__">✏️ Other / Custom Batch Name...</option>
              </CustomSelect>
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Priority
              </label>
              <CustomSelect
                value={editAnnPriority}
                onChange={(e) => setEditAnnPriority(e.target.value as "normal" | "high")}
                className="w-full h-10 px-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
              >
                <option value="normal">Standard Notice</option>
                <option value="high">High Priority / Urgent</option>
              </CustomSelect>
            </div>
          </div>

          {editAnnAudience === "__custom__" && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Custom Batch Name
              </label>
              <input
                type="text"
                required
                value={editCustomAudience}
                onChange={(e) => setEditCustomAudience(e.target.value)}
                placeholder="e.g. 2026 A/L Revision Batch, Saturday Group A"
                className="w-full h-10 px-3.5 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
              Message Content
            </label>
            <textarea
              rows={4}
              required
              value={editAnnMessage}
              onChange={(e) => setEditAnnMessage(e.target.value)}
              className="w-full p-3 rounded-xl bg-background border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setIsEditAnnouncementModalOpen(false);
                setEditingNotice(null);
              }}
              className="h-8 sm:h-9 px-3 sm:px-4 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold"
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" className="h-8 sm:h-9 px-3 sm:px-4 rounded-lg sm:rounded-xl bg-primary hover:bg-primary-hover text-white text-[11px] sm:text-xs font-bold cursor-pointer">
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: View Notice Details */}
      <Modal
        isOpen={!!viewingNotice}
        onClose={() => setViewingNotice(null)}
        title={viewingNotice?.title || "Notice Details"}
        description={`Target: ${viewingNotice?.targetAudience || "All Students"} • Published: ${viewingNotice?.publishedAt || "Recently"}`}
      >
        {viewingNotice && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-background border border-border space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Author: <strong className="text-slate-800">{viewingNotice.authorName}</strong></span>
                <span className="font-mono">{viewingNotice.publishedAt}</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line pt-2 border-t border-slate-200">
                {viewingNotice.message}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const noticeToEdit = viewingNotice;
                  setViewingNotice(null);
                  handleOpenEditNotice(noticeToEdit);
                }}
                className="text-xs font-bold cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5 mr-1" /> Edit Notice
              </Button>
              <Button
                size="sm"
                onClick={() => setViewingNotice(null)}
                className="bg-primary hover:bg-primary-hover text-white text-xs font-bold cursor-pointer"
              >
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* LIVE VIRTUAL CLASSROOM STUDIO MODAL */}
      <Modal
        isOpen={!!liveClassSession}
        onClose={() => setLiveClassSession(null)}
        title="Live Virtual Classroom Studio"
      >
        {liveClassSession && (
          <div className="space-y-5">
            <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-foreground text-white space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-2.5 w-2.5 rounded-full bg-rose-500 animate-ping" />
                  <span className="text-xs font-bold uppercase tracking-wider text-rose-400">
                    Live Broadcast Hub
                  </span>
                </div>
                <Badge className="bg-rose-500/20 text-rose-300 border border-rose-400/30 text-[10px]">
                  1080p HD Stream
                </Badge>
              </div>

              <div>
                <h3 className="text-base font-black text-white">
                  {resolveScheduleCourseTitle(liveClassSession.course, liveClassSession.topic)}
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">{liveClassSession.topic}</p>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10 text-xs">
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Time &amp; Period</span>
                  <span className="font-semibold text-white">{liveClassSession.period} ({liveClassSession.time})</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Online Attendance</span>
                  <span className="font-semibold text-emerald-400">{liveClassSession.studentsCount} Students Online</span>
                </div>
              </div>
            </div>

            {/* Room Connection Details */}
            <div className="p-4 rounded-xl bg-background border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-900">Virtual Room Meeting Link</p>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">{liveClassSession.meetingUrl || "https://meet.google.com/lms-math-13"}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleCopyInvite(liveClassSession.meetingUrl)}
                  className="text-xs border-slate-300 text-slate-700 hover:bg-white font-bold cursor-pointer"
                >
                  {copiedInvite ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 mr-1" /> Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 mr-1" /> Copy Link
                    </>
                  )}
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 text-xs">
                <div>
                  <span className="text-slate-500 block text-[11px]">Room ID:</span>
                  <span className="font-mono font-bold text-slate-900">{liveClassSession.meetingId || "NWN-MATH-LIVE-992"}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Host Passcode:</span>
                  <span className="font-mono font-bold text-slate-900">{liveClassSession.passcode || "774921"}</span>
                </div>
              </div>
            </div>

            {/* Live Actions */}
            <div className="space-y-2">
              <Button
                onClick={() => {
                  window.open(liveClassSession.meetingUrl || "https://meet.google.com/lms-math-13", "_blank");
                }}
                className="w-full bg-rose-600 hover:bg-rose-700 text-white font-black text-sm h-11 shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Video className="h-4 w-4" />
                Launch Virtual Meeting Room (Google Meet / Zoom) ↗
              </Button>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    if (liveClassSession.courseId) {
                      setSelectedCourseId(liveClassSession.courseId);
                      setCurrentView("course-detail");
                    }
                    setLiveClassSession(null);
                  }}
                  className="border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold"
                >
                  Open Syllabus &amp; Notes
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setLiveClassSession(null)}
                  className="border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold"
                >
                  Close Studio
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Student Answer Sheet Inspector */}
      <Modal
        isOpen={isAnswerSheetModalOpen}
        onClose={() => setIsAnswerSheetModalOpen(false)}
        title="Candidate Answer Script Inspector"
        description={`${activeSubmission?.studentName || "Student"} • ${activeSubmission?.assignmentTitle || "Assignment"}`}
        maxWidth="max-w-4xl"
      >
        <div className="space-y-4">
          {/* Top toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-900 text-white rounded-2xl">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-mono font-bold bg-slate-800 px-2.5 py-1 rounded-lg text-slate-300 truncate max-w-xs">
                📄 {activeSubmission?.fileAttachmentName || "Candidate_Answer_Script.pdf"}
              </span>
              <span className="text-xs text-slate-400">
                Candidate: {activeSubmission?.studentName}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDocZoom((z) => Math.max(50, z - 10))}
                className="h-7 text-xs border-slate-700 bg-slate-800 text-white hover:bg-slate-700 cursor-pointer"
              >
                <ZoomOut className="h-3.5 w-3.5 mr-1" /> Zoom Out
              </Button>
              <span className="text-xs font-mono font-bold text-emerald-400 px-1">{docZoom}%</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDocZoom((z) => Math.min(200, z + 10))}
                className="h-7 text-xs border-slate-700 bg-slate-800 text-white hover:bg-slate-700 cursor-pointer"
              >
                <ZoomIn className="h-3.5 w-3.5 mr-1" /> Zoom In
              </Button>
              {activeSubmission?.fileAttachmentUrl && (
                <Button
                  size="sm"
                  onClick={() => {
                    void api.privateFiles.open(activeSubmission.fileAttachmentUrl!, activeSubmission.fileAttachmentName || "Candidate_Answer_Script.pdf");
                  }}
                  className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold ml-1 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 mr-1" /> Download
                </Button>
              )}
              {activeSubmission?.fileAttachmentUrl && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void api.privateFiles.open(activeSubmission.fileAttachmentUrl!, activeSubmission.fileAttachmentName)}
                  className="h-7 text-xs border-slate-700 bg-slate-800 text-white hover:bg-slate-700 font-bold ml-1 cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5 mr-1" /> Open in New Tab
                </Button>
              )}
            </div>
          </div>

          {/* Actual Student Submitted Answer Sheet Viewer */}
          <div className="overflow-hidden rounded-2xl bg-slate-100 border border-slate-200">
            {activeSubmission?.fileAttachmentUrl ? (() => {
              const isPrivateApiFile = activeSubmission.fileAttachmentUrl.startsWith("/api/");
              if (isPrivateApiFile && isLoadingDocPreview) {
                return (
                  <div className="p-12 text-center rounded-2xl bg-white space-y-3">
                    <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
                    <p className="text-xs font-semibold text-slate-500">Loading answer script preview...</p>
                  </div>
                );
              }
              if (isPrivateApiFile && (docPreviewError || !privateDocPreview?.url)) {
                return (
                  <div className="p-12 text-center rounded-2xl bg-white space-y-3">
                    <FileCheck className="h-12 w-12 text-primary mx-auto opacity-70" />
                    <h4 className="text-base font-bold text-slate-800">Private submission file</h4>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      {docPreviewError || "Open or download the file through the authenticated review action above."}
                    </p>
                  </div>
                );
              }
              const resolvedUrl = isPrivateApiFile ? privateDocPreview!.url : activeSubmission.fileAttachmentUrl;
              const isImageFile =
                (isPrivateApiFile && privateDocPreview?.mimeType.startsWith("image/")) ||
                activeSubmission.fileAttachmentUrl.startsWith("data:image/") ||
                /\.(png|jpe?g|webp|gif)$/i.test(activeSubmission.fileAttachmentName || "");

              if (isImageFile) {
                return (
                  <div className="overflow-auto max-h-[72vh] flex items-center justify-center p-4 bg-slate-100">
                    <img
                      src={resolvedUrl}
                      alt={activeSubmission.fileAttachmentName || "Candidate Script"}
                      style={{ transform: `scale(${docZoom / 100})`, transformOrigin: "top center", transition: "transform 0.15s ease-out" }}
                      className="max-w-full rounded-xl shadow-lg border border-slate-300 object-contain"
                    />
                  </div>
                );
              }

              return (
                <div className="w-full h-[72vh] bg-slate-900 rounded-2xl overflow-hidden flex flex-col">
                  <iframe
                    src={resolvedUrl}
                    title={activeSubmission.fileAttachmentName || "Candidate Answer Script"}
                    className="w-full flex-1 border-0 rounded-2xl bg-white"
                  />
                </div>
              );
            })() : (
              <div className="p-12 text-center rounded-2xl bg-white space-y-3">
                <FileCheck className="h-12 w-12 text-primary mx-auto opacity-70" />
                <h4 className="text-base font-bold text-slate-800">{activeSubmission?.fileAttachmentName || "Document Attached"}</h4>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Student submitted this answer script file. The document is archived in the secure LMS vault.
                </p>
              </div>
            )}
          </div>

          <div className="flex justify-end pt-2">
            <Button
              variant="outline"
              onClick={() => setIsAnswerSheetModalOpen(false)}
              className="text-xs font-bold border-slate-300 cursor-pointer"
            >
              Close Inspector
            </Button>
          </div>
        </div>
      </Modal>

      {/* QUIZ BUILDER MODAL */}
      <QuizBuilderModal
        isOpen={isQuizModalOpen}
        onClose={() => {
          setIsQuizModalOpen(false);
          setQuizToEdit(null);
        }}
        quizToEdit={quizToEdit}
        courses={teacherCourses}
        onSave={(data) => {
          if (quizToEdit) {
            updateQuiz(quizToEdit.id, data);
          } else {
            createQuiz(data);
          }
        }}
      />

      {/* TUTOR TEST PREVIEW MODAL */}
      {previewQuiz && (
        <Modal
          isOpen={Boolean(previewQuiz)}
          onClose={() => {
            setPreviewQuiz(null);
            setPreviewResult(null);
          }}
          title={
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-primary-soft text-primary">
                <Eye className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-foreground">
                  Candidate Exam Simulation & Diagnostic Preview
                </h3>
                <p className="text-xs text-slate-500 font-normal">
                  Testing &ldquo;{previewQuiz.title}&rdquo; as an enrolled student.
                </p>
              </div>
            </div>
          }
          size="lg"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between p-3 rounded-xl bg-background border border-border text-xs font-bold">
              <span className="text-primary">📚 {previewQuiz.subjectName}</span>
              <span className="text-slate-600">⏱️ {previewQuiz.durationMinutes} Minutes</span>
              <span className="text-slate-800">🏆 {previewQuiz.totalMarks} Total Marks</span>
            </div>

            {previewResult ? (
              <div className="p-6 rounded-2xl bg-primary-soft border border-primary-soft-border text-center space-y-3">
                <span className="text-xs font-bold uppercase tracking-wider text-primary">
                  Instant Automated Result
                </span>
                <p className="text-3xl font-black text-primary">
                  Score: {previewResult.score} / {previewResult.totalMarks}
                </p>
                <p className="text-xs text-slate-600">
                  {Math.round((previewResult.score / previewResult.totalMarks) * 100)}% Proficiency Benchmark
                </p>
                <Button
                  onClick={() => {
                    setPreviewAnswers({});
                    setPreviewResult(null);
                  }}
                  variant="outline"
                  size="sm"
                  className="border-primary-soft-border text-primary text-xs font-bold"
                >
                  <RotateCcw className="h-3.5 w-3.5 mr-1" /> Try Again
                </Button>
              </div>
            ) : (
              <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
                {(previewQuiz.questions || []).map((q, idx) => (
                  <div key={q.id || idx} className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-primary">
                        Question {idx + 1} of {(previewQuiz.questions || []).length}
                      </span>
                      <span className="text-xs font-mono font-bold text-slate-500">
                        {q.marks} Marks
                      </span>
                    </div>

                    <p className="text-xs font-bold text-foreground leading-relaxed">
                      {q.questionText}
                    </p>

                    {/* Question Options or Text Inputs */}
                    {(q.type === "mcq" || q.type === "true_false") && (
                      <div className="space-y-1.5 pt-1">
                        {q.options?.map((opt, optIdx) => {
                          const isChosen = previewAnswers[q.id] === optIdx;

                          return (
                            <button
                              key={optIdx}
                              type="button"
                              onClick={() =>
                                setPreviewAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: optIdx
                                }))
                              }
                              className={`w-full text-left p-2.5 rounded-xl text-xs font-medium flex items-center gap-2.5 border transition-all cursor-pointer ${isChosen
                                ? "bg-primary-soft border-primary text-primary font-bold"
                                : "bg-surface-muted border-slate-200 hover:border-slate-300 text-slate-700"
                                }`}
                            >
                              <span
                                className={`h-5 w-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${isChosen ? "bg-primary text-white" : "bg-slate-200 text-slate-600"
                                  }`}
                              >
                                {String.fromCharCode(65 + optIdx)}
                              </span>
                              <span>{opt}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {q.type === "multi_select" && (
                      <div className="space-y-1.5 pt-1">
                        <p className="text-[11px] text-slate-500 font-medium">☑️ Select all that apply:</p>
                        {q.options?.map((opt, optIdx) => {
                          const currArr: number[] = Array.isArray(previewAnswers[q.id])
                            ? (previewAnswers[q.id] as number[])
                            : [];
                          const isChosen = currArr.includes(optIdx);

                          return (
                            <button
                              key={optIdx}
                              type="button"
                              onClick={() => {
                                const nextArr = isChosen
                                  ? currArr.filter((i) => i !== optIdx)
                                  : [...currArr, optIdx];
                                setPreviewAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: nextArr
                                }));
                              }}
                              className={`w-full text-left p-2.5 rounded-xl text-xs font-medium flex items-center gap-2.5 border transition-all cursor-pointer ${isChosen
                                ? "bg-primary-soft border-primary text-primary font-bold"
                                : "bg-surface-muted border-slate-200 hover:border-slate-300 text-slate-700"
                                }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChosen}
                                readOnly
                                className="h-4 w-4 rounded text-primary pointer-events-none"
                              />
                              <span>{opt}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {(q.type === "short_answer" || q.type === "numerical") && (
                      <div className="pt-1">
                        <input
                          type={q.type === "numerical" ? "number" : "text"}
                          value={String(previewAnswers[q.id] ?? "")}
                          onChange={(e) =>
                            setPreviewAnswers((prev) => ({
                              ...prev,
                              [q.id]: e.target.value
                            }))
                          }
                          placeholder={
                            q.type === "numerical" ? "Enter numerical value..." : "Type answer phrase..."
                          }
                          className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-primary font-semibold text-slate-800 bg-white"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-slate-200">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setPreviewQuiz(null);
                  setPreviewResult(null);
                }}
                className="text-xs font-bold"
              >
                Close Simulation
              </Button>

              {!previewResult && (
                <Button
                  size="sm"
                  onClick={() => {
                    let score = 0;
                    previewQuiz.questions.forEach((q) => {
                      const studentAns = previewAnswers[q.id];
                      if (studentAns !== undefined && studentAns !== null && studentAns !== "") {
                        const marks = Number(q.marks) || 10;
                        if (q.type === "short_answer" || q.type === "numerical") {
                          if (
                            String(studentAns).trim().toLowerCase() ===
                            String(q.correctAnswer).trim().toLowerCase()
                          ) {
                            score += marks;
                          }
                        } else if (q.type === "multi_select") {
                          const correctArr = Array.isArray(q.correctAnswer)
                            ? q.correctAnswer.map(String).sort()
                            : [String(q.correctAnswer)];
                          const studentArr = Array.isArray(studentAns)
                            ? studentAns.map(String).sort()
                            : [String(studentAns)];
                          if (
                            studentArr.length === correctArr.length &&
                            studentArr.every((v, i) => v === correctArr[i])
                          ) {
                            score += marks;
                          }
                        } else {
                          if (String(studentAns) === String(q.correctAnswer)) {
                            score += marks;
                          }
                        }
                      }
                    });
                    setPreviewResult({ score, totalMarks: previewQuiz.totalMarks });
                  }}
                  className="bg-primary hover:bg-primary-hover text-white font-bold text-xs"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Evaluate Test Attempt
                </Button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* Modal: Upload & Edit Resource */}
      <ResourceUploadModal
        isOpen={isResourceModalOpen}
        onClose={() => {
          setIsResourceModalOpen(false);
          setResourceToEdit(null);
        }}
        resourceToEdit={resourceToEdit}
        courses={teacherCourses}
        subjectOptions={teacherSubjectOptions}
        onSave={(data, publish) => {
          if (resourceToEdit) {
            updateLibraryResource(resourceToEdit.id, {
              ...data,
              status: publish ? "published" : "draft"
            });
          } else {
            createLibraryResource({
              ...data,
              status: publish ? "published" : "draft",
              author: currentUser?.name || "Tutor",
              teacherId: currentUser?.id
            });
          }
          setIsResourceModalOpen(false);
          setResourceToEdit(null);
        }}
      />

      {/* Modal: Interactive Document Reader & Inspection */}
      {inspectingResource && (
        <Modal
          isOpen={true}
          onClose={() => setInspectingResource(null)}
          title={
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-primary-soft text-primary">
                <BookOpen className="h-4 w-4" />
              </span>
              <span className="truncate max-w-[400px]">{inspectingResource.title}</span>
              <Badge
                variant={inspectingResource.visibility === "subscribers_only" ? "warning" : "success"}
                className="text-[10px]"
              >
                {inspectingResource.visibility === "subscribers_only" ? "🔒 Subscribers Only" : "🌐 Public"}
              </Badge>
            </div>
          }
          size="xl"
        >
          <div className="space-y-4">
            {/* Toolbar: Sub-tabs (Document Reader vs Marking Scheme vs Table of Contents) */}
            {(!inspectingResource.fileUrl || inspectingResource.hasMarkingScheme) && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2 bg-background rounded-xl border border-slate-200">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setResourceViewerTab("document")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${resourceViewerTab === "document"
                      ? "bg-primary text-white"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                  >
                    📄 Document
                  </button>

                  {inspectingResource.hasMarkingScheme && isFeatureEnabled("sub_assign_teacher_rubrics") && (
                    <button
                      type="button"
                      onClick={() => setResourceViewerTab("marking")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 ${resourceViewerTab === "marking"
                        ? "bg-primary text-white"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                        }`}
                    >
                      <span>📑 Marking Scheme &amp; Answers</span>
                      <Badge variant="success" className="text-[9px] px-1 py-0">
                        Verified
                      </Badge>
                    </button>
                  )}

                  {!inspectingResource.fileUrl && (
                    <button
                      type="button"
                      onClick={() => setResourceViewerTab("toc")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${resourceViewerTab === "toc"
                        ? "bg-primary text-white"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                        }`}
                    >
                      📑 Table of Contents
                    </button>
                  )}
                </div>

                {/* Zoom & Page Stepper only for mock generated reader */}
                {resourceViewerTab === "document" && !inspectingResource.fileUrl && (
                  <div className="flex items-center gap-2 self-end sm:self-auto text-xs">
                    <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200">
                      <button
                        onClick={() => setResourceViewerZoom((z) => Math.max(75, z - 10))}
                        className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                        title="Zoom Out"
                      >
                        <ZoomOut className="h-3.5 w-3.5" />
                      </button>
                      <span className="font-mono font-bold text-[11px] w-10 text-center">{resourceViewerZoom}%</span>
                      <button
                        onClick={() => setResourceViewerZoom((z) => Math.min(150, z + 10))}
                        className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                        title="Zoom In"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200">
                      <button
                        disabled={resourceViewerPage <= 1}
                        onClick={() => setResourceViewerPage((p) => Math.max(1, p - 1))}
                        className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                      >
                        ◀
                      </button>
                      <span className="font-mono text-[11px] font-bold">
                        Page {resourceViewerPage} of {inspectingResource.pageCount || 20}
                      </span>
                      <button
                        disabled={resourceViewerPage >= (inspectingResource.pageCount || 20)}
                        onClick={() => setResourceViewerPage((p) => Math.min(inspectingResource.pageCount || 20, p + 1))}
                        className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                      >
                        ▶
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 1 (real file): Uploaded material viewer */}
            {resourceViewerTab === "document" && inspectingResource.fileUrl && (
              <div className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-100">
                {inspectingResource.fileType === "PDF" ? (
                  <iframe
                    src={/^\/api\/resources\/files\/[0-9a-f-]{36}$/i.test(inspectingResource.fileUrl)
                      ? (protectedResourcePreviewUrl || "about:blank")
                      : inspectingResource.fileUrl}
                    title={inspectingResource.fileName || inspectingResource.title}
                    className="w-full h-[650px] bg-white border-0"
                  />
                ) : (
                  <div className="p-8 flex flex-col items-center gap-3 text-center">
                    <FileText className="h-10 w-10 text-primary" />
                    <p className="text-sm font-bold text-slate-900">
                      {inspectingResource.fileName || inspectingResource.title}
                    </p>
                    <p className="text-xs text-slate-600">
                      {inspectingResource.fileType} • {inspectingResource.fileSize} — preview is available for PDF files only.
                    </p>
                    {inspectingResource.allowDownload && <button
                      type="button"
                      onClick={() => handleDownloadResource(inspectingResource)}
                      className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold"
                    >
                      Download File
                    </button>}
                  </div>
                )}
              </div>
            )}

            {/* TAB 1: Document Page Reader Preview (sample, when no real file) */}
            {resourceViewerTab === "document" && !inspectingResource.fileUrl && (
              <div className="p-4 bg-slate-100 rounded-2xl border border-slate-200 overflow-y-auto max-h-[500px] flex justify-center">
                <div
                  className="bg-white rounded-xl shadow-md border border-slate-300 p-8 text-slate-900 transition-all font-serif"
                  style={{
                    width: `${Math.round(620 * (resourceViewerZoom / 100))}px`,
                    minHeight: "750px"
                  }}
                >
                  {/* Institutional Header */}
                  <div className="border-b-2 border-slate-900 pb-4 mb-6 flex items-start justify-between">
                    <div>
                      <p className="text-[10px] uppercase font-sans font-black tracking-widest text-slate-500">
                        SRI LANKA G.C.E. (A/L) EDUCATIONAL WORKSPACE &bull; ADVANCED LEVEL
                      </p>
                      <h2 className="text-xl font-black font-sans text-slate-900 mt-1">
                        {inspectingResource.subject}
                      </h2>
                      {inspectingResource.topic && (
                        <p className="text-xs font-sans font-bold text-primary mt-0.5">
                          {inspectingResource.topic}
                        </p>
                      )}
                    </div>

                    <div className="text-right text-xs font-sans">
                      <span className="font-mono font-black text-slate-800 block">
                        {inspectingResource.year ? `${inspectingResource.year} Examination` : "Curriculum Tute"}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {inspectingResource.resourceType.toUpperCase()} &bull; Page {resourceViewerPage}
                      </span>
                    </div>
                  </div>

                  {/* Document Page Simulated Content */}
                  <div className="space-y-6 text-sm text-slate-800 leading-relaxed font-sans">
                    <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 text-xs space-y-1">
                      <span className="font-bold text-amber-900 uppercase tracking-wide block">
                        Tutor Overview &amp; Study Objective:
                      </span>
                      <p className="text-amber-800">
                        {inspectingResource.description ||
                          "This document presents verified mathematical derivations, theorems, and model problems intended to prepare candidates for examination mastery."}
                      </p>
                    </div>

                    {/* Problem / Section Sample */}
                    <div className="space-y-3 font-mono text-xs">
                      <p className="font-bold text-foreground font-sans text-sm">
                        Section {resourceViewerPage}: Structured Problem Formulation &amp; Analysis
                      </p>
                      <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                        <p className="font-bold text-slate-700">Problem {resourceViewerPage}.1:</p>
                        <p className="text-slate-800 italic font-serif text-sm">
                          {inspectingResource.subject.toLowerCase().includes("math")
                            ? `Let f(x) = ax² + bx + c, where a ≠ 0 and roots are α, β. Prove that α + β = -b/a and αβ = c/a. Hence, find the cubic equation whose roots are α², β² and α + β.`
                            : inspectingResource.subject.toLowerCase().includes("phys")
                              ? `A uniform solid sphere of mass M and radius R rolls without slipping down an inclined plane of angle θ. Calculate the linear acceleration and the frictional force acting at the point of contact.`
                              : `Examine the reaction kinetics and thermodynamic equilibrium of the system at temperature T = 298K. Determine the reaction quotient Q and compare with Kc.`}
                        </p>
                      </div>

                      <div className="p-4 bg-primary-soft rounded-xl border border-primary-soft-border space-y-2">
                        <p className="font-bold text-primary font-sans text-xs">
                          Faculty Solution &amp; Step-by-Step Derivation:
                        </p>
                        <p className="text-slate-800 text-xs font-sans leading-relaxed">
                          Applying standard algebraic decomposition and symmetric polynomial transformations:
                          <br />
                          1. Express sum of roots: S = (α² + β²) + (α + β) = (α + β)² - 2αβ + (α + β).
                          <br />
                          2. Express pairwise products and constant term: P = α²β²(α + β).
                          <br />
                          3. Substitute given coefficients and verify discriminants Δ &gt; 0.
                        </p>
                      </div>
                    </div>

                    {/* Watermark / Footer */}
                    <div className="pt-6 border-t border-slate-200 flex items-center justify-between text-[10px] text-slate-400 font-sans">
                      <span>Author: {inspectingResource.author}</span>
                      <span>Sri Lankan National Examination Portal</span>
                      <span>Page {resourceViewerPage} of {inspectingResource.pageCount || 20}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: Marking Scheme & Model Answers */}
            {resourceViewerTab === "marking" && isFeatureEnabled("sub_assign_teacher_rubrics") && (
              <div className="p-5 bg-white rounded-2xl border border-slate-200 space-y-4 max-h-[500px] overflow-y-auto">
                <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-900 space-y-1">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                    <span className="font-black text-emerald-950">
                      Official Marking Scheme &amp; Evaluation Guide
                    </span>
                  </div>
                  <p className="text-emerald-800">
                    {inspectingResource.markingSchemeNotes ||
                      "Detailed marks allocation scheme prepared strictly adhering to Department of Examinations conventions."}
                  </p>
                </div>

                <div className="space-y-3">
                  {[
                    {
                      section: "Part A — Question 1 (Algebra)",
                      step1: "Correct setup of quadratic discriminant formula: Δ = b² - 4ac",
                      marks1: "03 Marks (Method)",
                      step2: "Condition for real and distinct roots Δ > 0 correctly established",
                      marks2: "04 Marks (Accuracy)",
                      step3: "Final simplified inequality correctly derived and bounded",
                      marks3: "03 Marks (Final)"
                    },
                    {
                      section: "Part A — Question 2 (Calculus)",
                      step1: "First derivative f'(x) found using chain rule",
                      marks1: "04 Marks (Method)",
                      step2: "Critical stationary points set to zero and solved",
                      marks2: "03 Marks (Accuracy)",
                      step3: "Second derivative test applied to verify local maximum",
                      marks3: "03 Marks (Conclusion)"
                    }
                  ].map((rubric, idx) => (
                    <div key={idx} className="p-4 rounded-xl bg-background border border-slate-200 text-xs space-y-2">
                      <p className="font-black text-foreground">{rubric.section}</p>
                      <div className="space-y-1.5 pl-2 border-l-2 border-primary">
                        <div className="flex items-center justify-between text-slate-700">
                          <span>&bull; {rubric.step1}</span>
                          <span className="font-mono font-bold text-primary">{rubric.marks1}</span>
                        </div>
                        <div className="flex items-center justify-between text-slate-700">
                          <span>&bull; {rubric.step2}</span>
                          <span className="font-mono font-bold text-primary">{rubric.marks2}</span>
                        </div>
                        <div className="flex items-center justify-between text-slate-700">
                          <span>&bull; {rubric.step3}</span>
                          <span className="font-mono font-bold text-primary">{rubric.marks3}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 3: Table of Contents */}
            {resourceViewerTab === "toc" && (
              <div className="p-5 bg-white rounded-2xl border border-slate-200 space-y-3 max-h-[500px] overflow-y-auto">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Curriculum Table of Contents &amp; Sections:
                </h4>
                <div className="divide-y divide-slate-100">
                  {(inspectingResource.tableOfContents && inspectingResource.tableOfContents.length > 0
                    ? inspectingResource.tableOfContents
                    : [
                      { title: "Unit Overview, Formula Sheet & Definitions", page: 1 },
                      { title: "Standard Problem Set & Worked Examples", page: 5 },
                      { title: "Past Examination Questions (2018 - 2024)", page: 12 },
                      { title: "Speed Drill Model Questions & Solutions", page: 18 }
                    ]
                  ).map((item, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setResourceViewerPage(item.page);
                        setResourceViewerTab("document");
                      }}
                      className="w-full py-3 flex items-center justify-between hover:bg-slate-50 px-2 rounded-lg text-left cursor-pointer transition-colors"
                    >
                      <span className="text-xs font-bold text-slate-800">
                        {i + 1}. {item.title}
                      </span>
                      <span className="font-mono text-xs font-bold text-primary bg-primary-soft px-2.5 py-0.5 rounded-full">
                        Page {item.page} &rarr;
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Modal Footer */}
            <div className="flex items-center justify-between pt-3 border-t border-slate-200">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setInspectingResource(null)}
                className="text-xs font-bold"
              >
                Close Viewer
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={() => handleDownloadResource(inspectingResource)}
                  className="bg-primary hover:bg-primary-hover text-white font-bold text-xs gap-1.5"
                >
                  <Download className="h-3.5 w-3.5" /> Download Full Document
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Extend Deadline Modal */}
      {isExtendModalOpen && extendingItem && (
        <Modal
          isOpen={isExtendModalOpen}
          onClose={() => {
            if (!isExtendingLoading) {
              setIsExtendModalOpen(false);
              setExtendingItem(null);
            }
          }}
          title={`Extend Deadline — ${extendingItem.isQuiz ? "Online Quiz" : "Assignment"}`}
        >
          <div className="space-y-5 p-1">
            <div className="rounded-2xl bg-amber-50/70 border border-amber-200 p-4">
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <Clock className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-amber-900">{extendingItem.title}</h4>
                  <p className="text-xs text-amber-700 mt-0.5">
                    Current Due Date: <span className="font-bold">{extendingItem.dueDate ? new Date(extendingItem.dueDate).toLocaleString() : "None"}</span>
                  </p>
                  <p className="text-[11px] text-amber-600 mt-1">
                    Extending will immediately restore this coursework on the student portal and update their live countdown timer.
                  </p>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                Choose Extra Time / Extension Duration:
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {([
                  { id: "+4h", label: "+4 Hours", desc: "Short grace window" },
                  { id: "+6h", label: "+6 Hours", desc: "Recommended extra window" },
                  { id: "+24h", label: "+1 Day (24h)", desc: "Next day submission" },
                  { id: "+48h", label: "+2 Days (48h)", desc: "Weekend extension" },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setExtensionOption(opt.id)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${extensionOption === opt.id
                      ? "bg-primary text-white border-primary shadow-sm"
                      : "bg-white text-slate-700 border-slate-200 hover:border-primary/50"
                      }`}
                  >
                    <p className="text-xs font-black">{opt.label}</p>
                    <p className={`text-[10px] mt-0.5 ${extensionOption === opt.id ? "text-emerald-100" : "text-slate-500"}`}>
                      {opt.desc}
                    </p>
                  </button>
                ))}
              </div>

              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setExtensionOption("custom")}
                  className={`w-full p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between text-xs font-bold ${extensionOption === "custom"
                    ? "bg-primary-soft border-primary text-primary"
                    : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                    }`}
                >
                  <span>Pick a specific Custom Date &amp; Time</span>
                  <span className="text-[11px] font-semibold">Custom &rarr;</span>
                </button>

                {extensionOption === "custom" && (
                  <div className="mt-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      New Due Date &amp; Time:
                    </label>
                    <input
                      type="datetime-local"
                      value={customExtensionDate}
                      onChange={(e) => setCustomExtensionDate(e.target.value)}
                      className="w-full h-10 px-3 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
              <Button
                variant="outline"
                size="sm"
                disabled={isExtendingLoading}
                onClick={() => {
                  setIsExtendModalOpen(false);
                  setExtendingItem(null);
                }}
                className="text-xs font-bold cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={isExtendingLoading}
                onClick={handleConfirmExtendDeadline}
                className="bg-primary hover:bg-primary-hover text-white font-bold text-xs gap-1.5 shadow-sm cursor-pointer"
              >
                <Clock className="h-3.5 w-3.5" />
                <span>{isExtendingLoading ? "Extending..." : "Apply Extension"}</span>
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Confirmation Modal for Releasing Results to Student */}
      {isReleaseConfirmModalOpen && activeSubmission && (
        <Modal
          isOpen={isReleaseConfirmModalOpen}
          onClose={() => setIsReleaseConfirmModalOpen(false)}
          title="Confirm Result Release"
        >
          <div className="space-y-4 p-1">
            <div className="p-4 rounded-2xl bg-primary-soft border border-primary-soft-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 uppercase">Student</span>
                <span className="text-xs font-black text-foreground">{activeSubmission.studentName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 uppercase">Coursework</span>
                <span className="text-xs font-bold text-slate-700 truncate max-w-[260px]">{activeSubmission.assignmentTitle}</span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-primary-soft-border">
                <span className="text-xs font-bold text-slate-500 uppercase">Score to Release</span>
                <span className="text-sm font-black text-primary">
                  {marksInput} / {activeSubmission.maxMarks} Marks
                </span>
              </div>
            </div>

            {feedbackInput ? (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                <span className="text-[11px] font-bold uppercase text-slate-500 block">Feedback to Student:</span>
                <p className="text-slate-700 italic leading-relaxed whitespace-pre-wrap">&ldquo;{feedbackInput}&rdquo;</p>
              </div>
            ) : null}

            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <p>
                Once released, <strong>{activeSubmission.studentName}</strong> will immediately receive this grade and feedback in their student portal.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsReleaseConfirmModalOpen(false)}
                className="text-xs font-bold cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleConfirmRelease}
                className="bg-primary hover:bg-primary-hover text-white font-bold text-xs gap-1.5 shadow-sm cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Confirm &amp; Release</span>
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
