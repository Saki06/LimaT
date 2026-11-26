"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import Image from "next/image";
import { useApp } from "@/context/AppContext";
import {
  LayoutDashboard,
  BookOpen,
  Video,
  FileText,
  GraduationCap,
  HelpCircle,
  Award,
  Bell,
  Library,
  Layers,
  Calendar,
  TrendingUp,
  Users,
  Trophy,
  ChevronDown,
  Menu,
  X,
  CheckCheck,
  LogOut,
  User as UserIcon,
  Sparkles,
  ExternalLink,
  ChevronRight
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Announcement } from "@/types/lms";

export function StudentNavbar() {
  const {
    currentRole,
    currentView,
    setCurrentView,
    currentUser,
    authUser,
    announcements,
    assignments,
    submissions,
    quizzes,
    timetable,
    isFeatureEnabled,
    setIsLanding,
    setLandingPortal,
    logoutUser
  } = useApp();

  // Dropdown States
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isExamsDropdownOpen, setIsExamsDropdownOpen] = useState(false);
  const [isMoreDropdownOpen, setIsMoreDropdownOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Notification read state
  const [readAnnouncementIds, setReadAnnouncementIds] = useState<string[]>([]);
  const [selectedAnnouncementModal, setSelectedAnnouncementModal] = useState<Announcement | null>(null);

  // Refs for click outside
  const profileRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const examsRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);

  // Student Profile Data
  const studentName: string =
    typeof authUser?.name === "string" && authUser.name.trim()
      ? authUser.name.trim()
      : typeof currentUser?.name === "string" && currentUser.name.trim()
      ? currentUser.name.trim()
      : "Student";

  const studentGrade: string =
    typeof authUser?.grade === "string" && authUser.grade.trim()
      ? authUser.grade.trim()
      : typeof authUser?.studentProfile?.gradeLevel === "string" && authUser.studentProfile.gradeLevel.trim()
      ? authUser.studentProfile.gradeLevel.trim()
      : typeof currentUser?.grade === "string" && currentUser.grade.trim()
      ? currentUser.grade.trim()
      : "Grade 10";

  const studentEmail: string =
    typeof authUser?.email === "string"
      ? authUser.email
      : typeof currentUser?.email === "string"
      ? currentUser.email
      : "";

  const avatarUrl: string | null =
    typeof authUser?.avatarUrl === "string"
      ? authUser.avatarUrl
      : typeof currentUser?.avatar === "string"
      ? currentUser.avatar
      : null;

  const studentInitials: string = studentName.charAt(0).toUpperCase();

  // Storage key for read notifications
  const readStorageKey = `lms_read_announcements_${currentUser?.id || authUser?.id || "student"}`;

  // Read stored announcement IDs
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem(readStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setReadAnnouncementIds(parsed);
          return;
        }
      }
    } catch {
      // ignore parse error
    }
    setReadAnnouncementIds([]);
  }, [readStorageKey]);

  // Mark announcements read
  const markAnnouncementsRead = (idsToMark: string[]) => {
    setReadAnnouncementIds((prev) => {
      const merged = Array.from(new Set([...prev, ...idsToMark]));
      if (typeof window !== "undefined") {
        localStorage.setItem(readStorageKey, JSON.stringify(merged));
      }
      return merged;
    });
  };

  const unreadAnnouncements = useMemo(
    () => announcements.filter((a) => !readAnnouncementIds.includes(a.id)),
    [announcements, readAnnouncementIds]
  );
  const unreadCount = unreadAnnouncements.length;
  const hasUnread = unreadCount > 0;

  // Active live classes count
  const activeLiveCount = useMemo(
    () => timetable.filter((t) => Boolean(t.isLiveNow)).length,
    [timetable]
  );

  // Active / Pending homework assignments count (excluding quizzes and already-submitted tasks)
  const pendingAssignmentsCount = useMemo(() => {
    const currentStudentId = currentUser?.id || authUser?.userId || authUser?.id;
    return (assignments || []).filter((a) => {
      // 1. Must be published
      if (a.status?.toLowerCase() === "draft") return false;

      // 2. Filter out online quizzes (handled in Online Quizzes section)
      if (a.topicName === "ONLINE_QUIZ") return false;

      // 3. Check if already submitted via mySubmission on assignment
      if (a.mySubmission) {
        const status = String(a.mySubmission.status || "").toLowerCase();
        if (status === "submitted" || status === "marked" || status === "result_released") {
          return false;
        }
      }

      // 4. Check if already submitted in AppContext submissions
      if (submissions && submissions.length > 0) {
        const sub = submissions.find(
          (s) => s.assignmentId === a.id && (!s.studentId || s.studentId === currentStudentId)
        );
        if (sub) {
          const status = String(sub.status || "").toLowerCase();
          if (status === "submitted" || status === "marked" || status === "result_released") {
            return false;
          }
        }
      }

      return true;
    }).length;
  }, [assignments, submissions, currentUser?.id, authUser?.userId, authUser?.id]);

  // Close all dropdowns when Escape is pressed
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsProfileOpen(false);
        setIsNotificationsOpen(false);
        setIsExamsDropdownOpen(false);
        setIsMoreDropdownOpen(false);
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (profileRef.current && !profileRef.current.contains(target)) {
        setIsProfileOpen(false);
      }
      if (notificationsRef.current && !notificationsRef.current.contains(target)) {
        setIsNotificationsOpen(false);
      }
      if (examsRef.current && !examsRef.current.contains(target)) {
        setIsExamsDropdownOpen(false);
      }
      if (moreRef.current && !moreRef.current.contains(target)) {
        setIsMoreDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Navigation handler
  const handleNavigate = (view: string) => {
    setCurrentView(view);
    setIsProfileOpen(false);
    setIsExamsDropdownOpen(false);
    setIsMoreDropdownOpen(false);
    setIsMobileMenuOpen(false);
  };

  // Active state helpers
  const isDashboardActive = currentView === "dashboard";
  const isCoursesActive = currentView === "courses" || currentView === "my_learning";
  const isLiveActive = currentView === "live_schedule" || currentView === "liveSchedule";
  const isAssessmentsActive =
    currentView === "assignments" ||
    currentView === "quizzes" ||
    currentView === "exams" ||
    currentView === "results";
  const isAnnouncementsActive = currentView === "announcements";
  const isSportsActive = currentView === "sports" || currentView === "sports_tournaments";
  const isMoreActive = [
    "library",
    "past_papers",
    "pastPapers",
    "timetable",
    "student_timetable",
    "progress",
    "connect"
  ].includes(currentView);

  return (
    <header className="w-full sticky top-0 z-40 bg-white select-none">
      {/* ========================================================= */}
      {/* LEVEL 1: WHITE BRANDING HEADER                            */}
      {/* ========================================================= */}
      <div className="h-16 px-4 sm:px-6 lg:px-8 border-b border-slate-200/80 flex items-center justify-between gap-4">
        {/* Left: Branding & Mascot */}
        <div className="flex items-center gap-3 min-w-0">
          <div
            onClick={() => {
              setIsLanding(true);
              setLandingPortal("gateway");
            }}
            className="flex items-center gap-2.5 sm:gap-3 cursor-pointer group shrink-0"
            title="Return to Newtoz Landing"
          >
            {/* Mascot Avatar with Premium Glow */}
            <div className="relative h-10 w-10 sm:h-11 sm:w-11 rounded-2xl bg-gradient-to-tr from-cyan-400 via-emerald-400 to-amber-300 p-0.5 shadow-sm group-hover:scale-105 transition-all shrink-0 ring-2 ring-emerald-500/20">
              <Image
                src="/images/tozy_icon.jpg"
                alt="Tozy - Newtoz Mascot"
                width={44}
                height={44}
                unoptimized
                className="w-full h-full object-cover rounded-[14px] bg-white"
              />
              <span className="absolute -top-1 -right-1 text-xs animate-bounce pointer-events-none">✨</span>
            </div>

            {/* Brand Title and Tagline */}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-lg sm:text-xl tracking-tight text-[#064E3B] leading-none">
                  Newtoz
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#D1FAE5] text-[#064E3B] border border-emerald-200 uppercase tracking-wider">
                  <Sparkles className="h-2.5 w-2.5 text-[#059669]" />
                  Student Portal
                </span>
              </div>
              <p className="text-[9px] uppercase tracking-widest text-slate-500 font-bold hidden sm:block mt-1 leading-none">
                Shape Your Future
              </p>
            </div>
          </div>
        </div>

        {/* Right: Notifications, Student Profile & Mobile Hamburger */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Notifications Dropdown */}
          <div className="relative" ref={notificationsRef}>
            <button
              type="button"
              aria-label="Notifications & Circulars"
              onClick={() => {
                setIsNotificationsOpen(!isNotificationsOpen);
                setIsProfileOpen(false);
              }}
              className={`relative min-h-[44px] min-w-[44px] flex items-center justify-center p-2.5 rounded-xl border transition-all cursor-pointer ${
                isNotificationsOpen
                  ? "bg-[#D1FAE5] text-[#064E3B] border-emerald-300"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 border-transparent hover:border-slate-200"
              }`}
              title="Notifications & Circulars"
            >
              <Bell className="h-4 w-4" />
              {hasUnread && (
                <span className="absolute top-2 right-2 flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500 ring-2 ring-white" />
                </span>
              )}
            </button>

            {/* Notification Popover Panel */}
            {isNotificationsOpen && (
              <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl z-50 animate-in fade-in zoom-in-95">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <p className="font-extrabold text-sm text-[#064E3B]">Announcements</p>
                    {hasUnread && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                        {unreadCount} New
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {hasUnread && (
                      <button
                        type="button"
                        onClick={() => markAnnouncementsRead(announcements.map((a) => a.id))}
                        className="text-[10px] text-[#059669] font-bold hover:underline cursor-pointer flex items-center gap-1"
                      >
                        <CheckCheck className="h-3 w-3" />
                        <span>Mark read</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Close notifications"
                      onClick={() => setIsNotificationsOpen(false)}
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 space-y-2 max-h-72 overflow-y-auto pr-1">
                  {announcements.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      No notices published currently.
                    </div>
                  ) : (
                    announcements.slice(0, 6).map((item) => {
                      const isUnread = !readAnnouncementIds.includes(item.id);
                      return (
                        <div
                          key={item.id}
                          onClick={() => {
                            setSelectedAnnouncementModal(item);
                            markAnnouncementsRead([item.id]);
                            setIsNotificationsOpen(false);
                          }}
                          className={`p-2.5 rounded-xl text-left cursor-pointer transition-all border ${
                            isUnread
                              ? "bg-emerald-50/50 hover:bg-emerald-50 border-emerald-200/60"
                              : "hover:bg-slate-50 border-slate-100"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 truncate max-w-[120px]">
                              {item.targetAudience || "All Students"}
                            </span>
                            <span className="text-[9.5px] text-slate-400 shrink-0 font-medium">
                              {item.publishedAt}
                            </span>
                          </div>
                          <p className="text-xs font-bold text-slate-800 line-clamp-1">{item.title}</p>
                          <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">{item.message}</p>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="pt-3 mt-2 border-t border-slate-100 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      handleNavigate("announcements");
                      setIsNotificationsOpen(false);
                    }}
                    className="text-xs font-bold text-[#059669] hover:text-[#064E3B] hover:underline cursor-pointer"
                  >
                    All Circulars Feed →
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Student Profile Dropdown */}
          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => {
                setIsProfileOpen(!isProfileOpen);
                setIsNotificationsOpen(false);
              }}
              className="min-h-[44px] flex items-center gap-2.5 pl-2 sm:pl-3 pr-2 py-1 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-50 transition-all cursor-pointer group"
              title="Student Profile & Settings"
            >
              {/* Avatar / Initials */}
              <div className="h-9 w-9 rounded-xl bg-[#064E3B] text-white flex items-center justify-center font-bold text-xs shadow-xs overflow-hidden shrink-0 ring-2 ring-[#059669]/20 group-hover:scale-105 transition-transform">
                {avatarUrl ? (
                  <Image
                    src={avatarUrl}
                    alt={studentName}
                    width={36}
                    height={36}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                ) : (
                  studentInitials
                )}
              </div>

              {/* Student Name & Grade (Desktop) */}
              <div className="hidden md:block text-left">
                <p className="text-xs font-bold text-slate-900 group-hover:text-[#064E3B] transition-colors leading-tight truncate max-w-[120px]">
                  {studentName}
                </p>
                <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                  {studentGrade}
                </p>
              </div>

              <ChevronDown
                className={`h-3.5 w-3.5 text-slate-400 group-hover:text-slate-600 transition-transform ${
                  isProfileOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {/* Profile Dropdown Menu */}
            {isProfileOpen && (
              <div className="absolute right-0 top-full mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl z-50 animate-in fade-in zoom-in-95">
                {/* User Info Header */}
                <div className="p-3 bg-[#F8FAFC] rounded-xl border border-slate-100 mb-2">
                  <div className="flex items-center gap-2.5">
                    <div className="h-10 w-10 rounded-xl bg-[#064E3B] text-white flex items-center justify-center font-bold text-sm shrink-0">
                      {avatarUrl ? (
                        <Image
                          src={avatarUrl}
                          alt={studentName}
                          width={40}
                          height={40}
                          unoptimized
                          className="h-full w-full object-cover rounded-xl"
                        />
                      ) : (
                        studentInitials
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{studentName}</p>
                      <p className="text-[10px] text-slate-500 truncate">{studentEmail || studentGrade}</p>
                      <span className="inline-block px-1.5 py-0.2 rounded text-[9px] font-black uppercase tracking-wider bg-[#D1FAE5] text-[#064E3B] mt-1">
                        Active Student
                      </span>
                    </div>
                  </div>
                </div>

                {/* Profile Actions */}
                <div className="space-y-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => handleNavigate("profile")}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:text-[#064E3B] hover:bg-emerald-50 transition-colors font-semibold text-left cursor-pointer"
                  >
                    <UserIcon className="h-4 w-4 text-slate-400" />
                    <span>My Profile Settings</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("timetable")}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:text-[#064E3B] hover:bg-emerald-50 transition-colors font-semibold text-left cursor-pointer"
                  >
                    <Calendar className="h-4 w-4 text-slate-400" />
                    <span>Academic Timetable</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("progress")}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:text-[#064E3B] hover:bg-emerald-50 transition-colors font-semibold text-left cursor-pointer"
                  >
                    <TrendingUp className="h-4 w-4 text-slate-400" />
                    <span>Learning Progress</span>
                  </button>

                  <div className="h-px bg-slate-100 my-1" />

                  <button
                    type="button"
                    onClick={() => logoutUser()}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-50 transition-colors font-bold text-left cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Mobile Menu Hamburger Button */}
          <button
            type="button"
            aria-label="Toggle student mobile menu"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center p-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            {isMobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* LEVEL 2: PREMIUM EMERALD HORIZONTAL NAVIGATION BAR       */}
      {/* ========================================================= */}
      <nav className="hidden lg:block bg-[#064E3B] text-white border-b border-[#047857] shadow-sm">
        <div className="px-4 sm:px-6 lg:px-8 flex items-center justify-between h-12">
          {/* Main Navigation Links */}
          <div className="flex items-center gap-1 xl:gap-2">
            {/* 1. Dashboard */}
            <button
              type="button"
              onClick={() => handleNavigate("dashboard")}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                isDashboardActive
                  ? "bg-[#059669] text-white shadow-xs"
                  : "text-emerald-100/90 hover:text-white hover:bg-[#047857]"
              }`}
            >
              <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
              <span>Dashboard</span>
            </button>

            {/* 2. My Courses */}
            <button
              type="button"
              onClick={() => handleNavigate("courses")}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                isCoursesActive
                  ? "bg-[#059669] text-white shadow-xs"
                  : "text-emerald-100/90 hover:text-white hover:bg-[#047857]"
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span>My Courses</span>
            </button>

            {/* 3. Live Classes */}
            {isFeatureEnabled("live_broadcast_studio") && (
              <button
                type="button"
                onClick={() => handleNavigate("live_schedule")}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer relative ${
                  isLiveActive
                    ? "bg-[#059669] text-white shadow-xs"
                    : "text-emerald-100/90 hover:text-white hover:bg-[#047857]"
                }`}
              >
                <Video className="h-3.5 w-3.5 shrink-0" />
                <span>Live Classes</span>
                {activeLiveCount > 0 && (
                  <span className="flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[9px] font-black uppercase bg-amber-400 text-slate-950">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-600 animate-pulse" />
                    Live
                  </span>
                )}
              </button>
            )}

            {/* 4. Unified Assignments & Exams Dropdown */}
            <div className="relative" ref={examsRef}>
              <button
                type="button"
                onClick={() => {
                  setIsExamsDropdownOpen(!isExamsDropdownOpen);
                  setIsMoreDropdownOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  isAssessmentsActive
                    ? "bg-[#059669] text-white shadow-xs"
                    : "text-emerald-100/90 hover:text-white hover:bg-[#047857]"
                }`}
              >
                <GraduationCap className="h-3.5 w-3.5 shrink-0" />
                <span>Assignments &amp; Exams</span>
                {pendingAssignmentsCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[9.5px] font-bold bg-[#D1FAE5] text-[#064E3B]">
                    {pendingAssignmentsCount}
                  </span>
                )}
                <ChevronDown
                  className={`h-3 w-3 text-emerald-200 transition-transform ${
                    isExamsDropdownOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {/* Assignments & Exams Dropdown Menu */}
              {isExamsDropdownOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-60 rounded-xl border border-slate-200 bg-white py-1.5 shadow-2xl z-50 animate-in fade-in zoom-in-95">
                  <button
                    type="button"
                    onClick={() => handleNavigate("assignments")}
                    className={`w-full flex items-center justify-between px-3.5 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                      currentView === "assignments"
                        ? "bg-emerald-50 text-[#064E3B] font-bold border-l-2 border-[#059669]"
                        : "text-slate-700 hover:bg-emerald-50/70 hover:text-[#064E3B]"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <FileText className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                      <span>Assignments</span>
                    </div>
                    {pendingAssignmentsCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#D1FAE5] text-[#064E3B]">
                        {pendingAssignmentsCount} due
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("quizzes")}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                      currentView === "quizzes"
                        ? "bg-emerald-50 text-[#064E3B] font-bold border-l-2 border-[#059669]"
                        : "text-slate-700 hover:bg-emerald-50/70 hover:text-[#064E3B]"
                    }`}
                  >
                    <HelpCircle className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                    <span>Online Quizzes (MCQ)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("results")}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                      currentView === "results"
                        ? "bg-emerald-50 text-[#064E3B] font-bold border-l-2 border-[#059669]"
                        : "text-slate-700 hover:bg-emerald-50/70 hover:text-[#064E3B]"
                    }`}
                  >
                    <Award className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                    <span>Exam Results</span>
                  </button>
                </div>
              )}
            </div>

            {/* 6. Announcements */}
            <button
              type="button"
              onClick={() => handleNavigate("announcements")}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                isAnnouncementsActive
                  ? "bg-[#059669] text-white shadow-xs"
                  : "text-emerald-100/90 hover:text-white hover:bg-[#047857]"
              }`}
            >
              <Bell className="h-3.5 w-3.5 shrink-0" />
              <span>Announcements</span>
            </button>

            {/* 7. Sports & Tournaments */}
            <button
              type="button"
              onClick={() => handleNavigate("sports")}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                isSportsActive
                  ? "bg-[#059669] text-white shadow-xs"
                  : "text-emerald-100/90 hover:text-white hover:bg-[#047857]"
              }`}
            >
              <Trophy className="h-3.5 w-3.5 shrink-0" />
              <span>Sports &amp; Tournaments</span>
            </button>

            {/* 8. More Dropdown */}
            <div className="relative" ref={moreRef}>
              <button
                type="button"
                onClick={() => {
                  setIsMoreDropdownOpen(!isMoreDropdownOpen);
                  setIsExamsDropdownOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  isMoreActive
                    ? "bg-[#059669] text-white shadow-xs"
                    : "text-emerald-100/90 hover:text-white hover:bg-[#047857]"
                }`}
              >
                <span>More</span>
                <ChevronDown
                  className={`h-3 w-3 text-emerald-200 transition-transform ${
                    isMoreDropdownOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {/* More Dropdown Menu */}
              {isMoreDropdownOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-56 rounded-xl border border-slate-200 bg-white py-1.5 shadow-2xl z-50 animate-in fade-in zoom-in-95">
                  <button
                    type="button"
                    onClick={() => handleNavigate("library")}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                      currentView === "library"
                        ? "bg-emerald-50 text-[#064E3B] font-bold border-l-2 border-[#059669]"
                        : "text-slate-700 hover:bg-emerald-50/70 hover:text-[#064E3B]"
                    }`}
                  >
                    <Library className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                    <span>Study Library</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("past_papers")}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                      currentView === "past_papers" || currentView === "pastPapers"
                        ? "bg-emerald-50 text-[#064E3B] font-bold border-l-2 border-[#059669]"
                        : "text-slate-700 hover:bg-emerald-50/70 hover:text-[#064E3B]"
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                    <span>Past Papers & Tutes</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("timetable")}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                      currentView === "timetable" || currentView === "student_timetable"
                        ? "bg-emerald-50 text-[#064E3B] font-bold border-l-2 border-[#059669]"
                        : "text-slate-700 hover:bg-emerald-50/70 hover:text-[#064E3B]"
                    }`}
                  >
                    <Calendar className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                    <span>Timetable & Schedule</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("progress")}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                      currentView === "progress"
                        ? "bg-emerald-50 text-[#064E3B] font-bold border-l-2 border-[#059669]"
                        : "text-slate-700 hover:bg-emerald-50/70 hover:text-[#064E3B]"
                    }`}
                  >
                    <TrendingUp className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                    <span>Learning Progress</span>
                  </button>

                  {isFeatureEnabled("tuition_subscriptions") && (
                    <button
                      type="button"
                      onClick={() => handleNavigate("connect")}
                      className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                        currentView === "connect"
                          ? "bg-emerald-50 text-[#064E3B] font-bold border-l-2 border-[#059669]"
                          : "text-slate-700 hover:bg-emerald-50/70 hover:text-[#064E3B]"
                      }`}
                    >
                      <Users className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                      <span>Find Tutors (Connect)</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right helper info */}
          <div className="flex items-center gap-3 text-xs text-emerald-100/90">
            <span className="hidden xl:inline text-[11px] font-medium text-emerald-200/80">
              Newtoz Modern Learning Workspace
            </span>
            <button
              type="button"
              onClick={() => handleNavigate("timetable")}
              className="px-2.5 py-1 rounded-md bg-[#047857] hover:bg-[#059669] text-white text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Calendar className="h-3 w-3" />
              <span>Timetable</span>
            </button>
          </div>
        </div>
      </nav>

      {/* ========================================================= */}
      {/* MOBILE NAVIGATION DRAWER                                 */}
      {/* ========================================================= */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setIsMobileMenuOpen(false)}
          />

          {/* Drawer Menu Panel */}
          <div className="fixed inset-y-0 right-0 w-80 max-w-[85vw] bg-white shadow-2xl flex flex-col z-50 animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="p-4 bg-[#064E3B] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-xl bg-white/10 flex items-center justify-center font-bold text-xs shrink-0">
                  {studentInitials}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate leading-tight">{studentName}</p>
                  <p className="text-[10px] text-emerald-200 truncate mt-0.5">{studentGrade}</p>
                </div>
              </div>

              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setIsMobileMenuOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center p-2 rounded-xl text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Drawer Navigation List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Primary Core Section */}
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2 px-1">
                  Core Learning
                </p>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => handleNavigate("dashboard")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isDashboardActive
                        ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <LayoutDashboard className="h-4 w-4 text-[#059669]" />
                      <span>Dashboard</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("courses")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isCoursesActive
                        ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <BookOpen className="h-4 w-4 text-[#059669]" />
                      <span>My Courses</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  {isFeatureEnabled("live_broadcast_studio") && (
                    <button
                      type="button"
                      onClick={() => handleNavigate("live_schedule")}
                      className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        isLiveActive
                          ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                          : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Video className="h-4 w-4 text-[#059669]" />
                        <span>Live Classes</span>
                      </div>
                      {activeLiveCount > 0 ? (
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-amber-400 text-slate-950">
                          Live
                        </span>
                      ) : (
                        <ChevronRight className="h-4 w-4 text-slate-300" />
                      )}
                    </button>
                  )}

                </div>
              </div>

              {/* Assignments & Exams Section */}
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2 px-1">
                  Assignments &amp; Exams
                </p>
                <div className="space-y-1">
                  {isFeatureEnabled("assignments_grading") && (
                    <button
                      type="button"
                      onClick={() => handleNavigate("assignments")}
                      className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        currentView === "assignments"
                          ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                          : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <FileText className="h-4 w-4 text-[#059669]" />
                        <span>Assignments</span>
                      </div>
                      {pendingAssignmentsCount > 0 ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#D1FAE5] text-[#064E3B]">
                          {pendingAssignmentsCount}
                        </span>
                      ) : (
                        <ChevronRight className="h-4 w-4 text-slate-300" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleNavigate("quizzes")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      currentView === "quizzes"
                        ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <HelpCircle className="h-4 w-4 text-[#059669]" />
                      <span>Online Quizzes (MCQ)</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("results")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      currentView === "results"
                        ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Award className="h-4 w-4 text-[#059669]" />
                      <span>Exam Results</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>
                </div>
              </div>

              {/* Campus & Community Section */}
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2 px-1">
                  Campus & Resources
                </p>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => handleNavigate("announcements")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isAnnouncementsActive
                        ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Bell className="h-4 w-4 text-[#059669]" />
                      <span>Announcements</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("timetable")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      currentView === "timetable" || currentView === "student_timetable"
                        ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Calendar className="h-4 w-4 text-[#059669]" />
                      <span>Timetable & Schedule</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("library")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      currentView === "library"
                        ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Library className="h-4 w-4 text-[#059669]" />
                      <span>Study Library</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("past_papers")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      currentView === "past_papers" || currentView === "pastPapers"
                        ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Layers className="h-4 w-4 text-[#059669]" />
                      <span>Past Papers & Tutes</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("progress")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      currentView === "progress"
                        ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <TrendingUp className="h-4 w-4 text-[#059669]" />
                      <span>Learning Progress</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  {isFeatureEnabled("tuition_subscriptions") && (
                    <button
                      type="button"
                      onClick={() => handleNavigate("connect")}
                      className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        currentView === "connect"
                          ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                          : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Users className="h-4 w-4 text-[#059669]" />
                        <span>Find Tutors (Connect)</span>
                      </div>
                      <ChevronRight className="h-4 w-4 text-slate-300" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleNavigate("sports")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      currentView === "sports" || currentView === "sports_tournaments"
                        ? "bg-[#D1FAE5] text-[#064E3B] border-l-4 border-[#059669]"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Trophy className="h-4 w-4 text-[#059669]" />
                      <span>Sports & Tournaments</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>
                </div>
              </div>
            </div>

            {/* Drawer Footer */}
            <div className="p-4 border-t border-slate-100 bg-slate-50 space-y-2">
              <button
                type="button"
                onClick={() => handleNavigate("profile")}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <UserIcon className="h-4 w-4 text-slate-500" />
                <span>My Profile Settings</span>
              </button>

              <button
                type="button"
                onClick={() => logoutUser()}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold text-xs hover:bg-rose-100 transition-colors cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* INDIVIDUAL ANNOUNCEMENT DETAIL MODAL                     */}
      {/* ========================================================= */}
      <Modal
        isOpen={!!selectedAnnouncementModal}
        onClose={() => setSelectedAnnouncementModal(null)}
        title="Official Circular & Notice"
      >
        {selectedAnnouncementModal && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Badge
                  variant={selectedAnnouncementModal.priority === "high" ? "warning" : "emerald"}
                  className="text-[10px] uppercase font-bold"
                >
                  {selectedAnnouncementModal.priority === "high" ? "Urgent / Important" : "Official Notice"}
                </Badge>
                <span className="text-xs text-slate-500">• {selectedAnnouncementModal.targetAudience}</span>
              </div>
              <span className="text-xs font-mono font-semibold text-slate-400">
                {selectedAnnouncementModal.publishedAt}
              </span>
            </div>

            <div>
              <h3 className="text-lg font-black text-[#064E3B]">
                {selectedAnnouncementModal.title}
              </h3>
            </div>

            <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 text-sm text-slate-800 leading-relaxed whitespace-pre-line space-y-2 max-h-[50vh] overflow-y-auto">
              {selectedAnnouncementModal.message}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
              <div className="flex items-center gap-2 text-slate-600">
                <div className="h-7 w-7 rounded-full bg-[#D1FAE5] text-[#064E3B] font-bold text-xs flex items-center justify-center">
                  {selectedAnnouncementModal.authorName.charAt(0)}
                </div>
                <div>
                  <span className="font-bold text-slate-800">{selectedAnnouncementModal.authorName}</span>
                  <span className="text-[11px] text-slate-400 ml-1">({selectedAnnouncementModal.authorRole})</span>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAnnouncementModal(null);
                    handleNavigate("announcements");
                  }}
                  className="text-xs font-bold text-[#059669] hover:underline cursor-pointer"
                >
                  All Circulars Feed →
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedAnnouncementModal(null)}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </header>
  );
}
