"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import Image from "next/image";
import { useApp } from "@/context/AppContext";
import {
  LayoutDashboard,
  Layers,
  Video,
  FileText,
  GraduationCap,
  HelpCircle,
  ClipboardCheck,
  Library,
  Package,
  Bell,
  User as UserIcon,
  ChevronDown,
  Menu,
  X,
  CheckCheck,
  LogOut,
  Sparkles,
  ExternalLink,
  ChevronRight,
  Plus,
  BookOpen,
  Calendar,
  Award
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Announcement } from "@/types/lms";

export function TeacherNavbar() {
  const {
    currentRole,
    currentView,
    setCurrentView,
    currentUser,
    authUser,
    announcements,
    readAnnouncementIds,
    markAnnouncementsRead,
    assignments,
    submissions,
    timetable,
    isFeatureEnabled,
    setIsLanding,
    setLandingPortal,
    logoutUser
  } = useApp();

  // Dropdown States
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isAssignmentsDropdownOpen, setIsAssignmentsDropdownOpen] = useState(false);
  const [isCreateDropdownOpen, setIsCreateDropdownOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Notification modal state
  const [selectedAnnouncementModal, setSelectedAnnouncementModal] = useState<Announcement | null>(null);

  // Refs for click outside
  const profileRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const assignmentsRef = useRef<HTMLDivElement>(null);
  const createRef = useRef<HTMLDivElement>(null);

  // Teacher Profile Data
  const teacherName: string =
    typeof currentUser?.name === "string" && currentUser.name.trim() && currentUser.name !== "Guest"
      ? currentUser.name.trim()
      : typeof authUser?.name === "string" && authUser.name.trim()
      ? authUser.name.trim()
      : "Tutor";

  const teacherEmail: string =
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

  const teacherInitials: string = teacherName.charAt(0).toUpperCase();

  const myUserId = authUser?.id || currentUser?.id || "";

  // Exclude announcements authored by this tutor and student/parent-only notices from the notification bell
  const bellAnnouncements = useMemo(() => {
    return announcements.filter((a) => {
      const authorId =
        (a as Announcement & { authorUserId?: string; authorId?: string }).authorUserId ||
        (a as Announcement & { authorId?: string }).authorId;
      if (myUserId && authorId && authorId === myUserId) {
        return false;
      }
      const audience = String(a.targetAudience || "ALL").toUpperCase();
      if (audience === "STUDENTS" || audience === "PARENTS") {
        return false;
      }
      return true;
    });
  }, [announcements, myUserId]);

  const unreadAnnouncements = useMemo(
    () => bellAnnouncements.filter((a) => !a.isRead && !readAnnouncementIds.includes(a.id)),
    [bellAnnouncements, readAnnouncementIds]
  );
  const unreadCount = unreadAnnouncements.length;
  const hasUnread = unreadCount > 0;

  // Active live classes count
  const activeLiveCount = useMemo(
    () => timetable.filter((t) => Boolean(t.isLiveNow)).length,
    [timetable]
  );

  // Pending reviews count (prefer live submissions state once loaded so grading/releasing immediately updates to 0)
  const pendingReviewCount = useMemo(() => {
    if (submissions && submissions.length > 0) {
      return submissions.filter((s) => s.status === "submitted").length;
    }
    return (assignments || []).reduce((acc, a) => acc + (a.pendingReviewCount || 0), 0);
  }, [submissions, assignments]);

  // Close all dropdowns when Escape is pressed
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsProfileOpen(false);
        setIsNotificationsOpen(false);
        setIsAssignmentsDropdownOpen(false);
        setIsCreateDropdownOpen(false);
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
      if (assignmentsRef.current && !assignmentsRef.current.contains(target)) {
        setIsAssignmentsDropdownOpen(false);
      }
      if (createRef.current && !createRef.current.contains(target)) {
        setIsCreateDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Navigation handler
  const handleNavigate = (view: string) => {
    setCurrentView(view);
    setIsProfileOpen(false);
    setIsAssignmentsDropdownOpen(false);
    setIsCreateDropdownOpen(false);
    setIsMobileMenuOpen(false);
  };

  // Active state helpers - Matching every sidebar section
  const isDashboardActive =
    currentView === "dashboard" || currentView === "overview" || currentView === "home";
  const isSyllabusActive =
    currentView === "syllabus" ||
    currentView === "courses" ||
    currentView === "syllabus_builder" ||
    currentView === "course-detail" ||
    currentView === "course_detail";
  const isLiveActive = currentView === "live_schedule" || currentView === "liveSchedule";
  const isAssignmentsActive = currentView === "assignments";
  const isQuizzesActive = currentView === "quizzes";
  const isSubmissionsActive = currentView === "submissions";
  const isLibraryActive =
    currentView === "library" ||
    currentView === "past_papers" ||
    currentView === "pastPapers" ||
    currentView === "resources" ||
    currentView === "materials" ||
    currentView === "tutes";
  const isConnectActive = currentView === "connect" || currentView === "connect_admin";
  const isAnnouncementsActive = currentView === "announcements" || currentView === "batches";
  const isProfileActive = currentView === "profile";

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
            {/* Mascot Avatar with Glow */}
            <div className="relative h-10 w-10 sm:h-11 sm:w-11 rounded-2xl bg-gradient-to-tr from-cyan-400 via-emerald-400 to-amber-300 p-0.5 shadow-sm group-hover:scale-105 transition-all shrink-0 ring-2 ring-emerald-500/20">
              <Image
                src="/images/tozy_icon.jpg"
                alt="Tozy - Newtoz Mascot"
                width={44}
                height={44}
                unoptimized
                className="w-full h-full object-cover rounded-[14px] bg-white"
              />
            </div>

            {/* Brand Title and Tagline */}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-lg sm:text-xl tracking-tight text-primary leading-none">
                  Newtoz
                </span>
              </div>
              <p className="text-[9px] uppercase tracking-widest text-slate-500 font-bold hidden sm:block mt-1 leading-none">
                Shape Your Future
              </p>
            </div>
          </div>
        </div>

        {/* Right: Quick Create, Notifications, Teacher Profile & Mobile Hamburger */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Quick Create Dropdown */}
          <div className="relative" ref={createRef}>
            <button
              type="button"
              onClick={() => {
                setIsCreateDropdownOpen(!isCreateDropdownOpen);
                setIsNotificationsOpen(false);
                setIsProfileOpen(false);
              }}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create</span>
              <ChevronDown
                className={`h-3 w-3 text-emerald-200 transition-transform ${
                  isCreateDropdownOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {isCreateDropdownOpen && (
              <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl z-50 animate-in fade-in zoom-in-95">
                <button
                  type="button"
                  onClick={() => handleNavigate("syllabus")}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:text-primary hover:bg-emerald-50 transition-colors font-semibold text-xs text-left cursor-pointer"
                >
                  <Layers className="h-4 w-4 text-primary" />
                  <div>
                    <p className="font-bold">Course / Unit</p>
                    <p className="text-[10px] text-slate-400">Add lessons &amp; syllabus</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate("assignments")}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:text-primary hover:bg-emerald-50 transition-colors font-semibold text-xs text-left cursor-pointer"
                >
                  <FileText className="h-4 w-4 text-amber-600" />
                  <div>
                    <p className="font-bold">Assignment</p>
                    <p className="text-[10px] text-slate-400">Homework or coursework task</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate("quizzes")}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:text-primary hover:bg-emerald-50 transition-colors font-semibold text-xs text-left cursor-pointer"
                >
                  <HelpCircle className="h-4 w-4 text-purple-600" />
                  <div>
                    <p className="font-bold">MCQ Online Quiz</p>
                    <p className="text-[10px] text-slate-400">Timed multiple choice quiz</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate("library")}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:text-primary hover:bg-emerald-50 transition-colors font-semibold text-xs text-left cursor-pointer"
                >
                  <Library className="h-4 w-4 text-blue-600" />
                  <div>
                    <p className="font-bold">Past Paper / Resource</p>
                    <p className="text-[10px] text-slate-400">Upload PDF notes or papers</p>
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* Notifications Dropdown */}
          <div className="relative" ref={notificationsRef}>
            <button
              type="button"
              aria-label="Notifications & Circulars"
              onClick={() => {
                setIsNotificationsOpen(!isNotificationsOpen);
                setIsProfileOpen(false);
                setIsCreateDropdownOpen(false);
              }}
              className={`relative min-h-[44px] min-w-[44px] flex items-center justify-center p-2.5 rounded-xl border transition-all cursor-pointer ${
                isNotificationsOpen
                  ? "bg-primary-soft text-primary border-emerald-300"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 border-transparent hover:border-slate-200"
              }`}
              title="Notifications & Notices"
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
              <div className="fixed inset-x-3 top-[68px] sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 w-auto sm:w-96 sm:max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl z-50 animate-in fade-in zoom-in-95">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <p className="font-extrabold text-sm text-primary">Announcements</p>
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
                        onClick={() => markAnnouncementsRead(bellAnnouncements.map((a) => a.id))}
                        className="text-[10px] text-primary font-bold hover:underline cursor-pointer flex items-center gap-1"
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
                  {bellAnnouncements.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      No notices published currently.
                    </div>
                  ) : (
                    bellAnnouncements.slice(0, 6).map((item) => {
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
                              {item.targetAudience || "All Batches"}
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
                    className="text-xs font-bold text-primary hover:text-primary hover:underline cursor-pointer"
                  >
                    View All Circulars →
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Teacher Profile Dropdown */}
          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => {
                setIsProfileOpen(!isProfileOpen);
                setIsNotificationsOpen(false);
                setIsCreateDropdownOpen(false);
              }}
              className="min-h-[44px] flex items-center gap-2.5 pl-2 sm:pl-3 pr-2 py-1 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-50 transition-all cursor-pointer group"
              title="Tutor Profile & Studio"
            >
              {/* Avatar / Initials */}
              <div className="h-9 w-9 rounded-xl bg-primary text-white flex items-center justify-center font-bold text-xs shadow-xs overflow-hidden shrink-0 ring-2 ring-primary/20 group-hover:scale-105 transition-transform">
                {avatarUrl ? (
                  <Image
                    src={avatarUrl}
                    alt={teacherName}
                    width={36}
                    height={36}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                ) : (
                  teacherInitials
                )}
              </div>

              {/* Teacher Name & Title (Desktop) */}
              <div className="hidden md:block text-left">
                <p className="text-xs font-bold text-slate-900 group-hover:text-primary transition-colors leading-tight truncate max-w-[130px]">
                  {teacherName}
                </p>
                <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                  Tutor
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
                <div className="p-3 bg-background rounded-xl border border-slate-100 mb-2">
                  <div className="flex items-center gap-2.5">
                    <div className="h-10 w-10 rounded-xl bg-primary text-white flex items-center justify-center font-bold text-sm shrink-0">
                      {avatarUrl ? (
                        <Image
                          src={avatarUrl}
                          alt={teacherName}
                          width={40}
                          height={40}
                          unoptimized
                          className="h-full w-full object-cover rounded-xl"
                        />
                      ) : (
                        teacherInitials
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{teacherName}</p>
                      <p className="text-[10px] text-slate-500 truncate">{teacherEmail || "Tutor"}</p>
                    </div>
                  </div>
                </div>

                {/* Profile Actions */}
                <div className="space-y-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => handleNavigate("profile")}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:text-primary hover:bg-emerald-50 transition-colors font-semibold text-left cursor-pointer"
                  >
                    <UserIcon className="h-4 w-4 text-slate-400" />
                    <span>My Profile &amp; Bio</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("connect")}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:text-primary hover:bg-emerald-50 transition-colors font-semibold text-left cursor-pointer"
                  >
                    <Package className="h-4 w-4 text-slate-400" />
                    <span>Packages &amp; Tuition Hubs</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("announcements")}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:text-primary hover:bg-emerald-50 transition-colors font-semibold text-left cursor-pointer"
                  >
                    <Bell className="h-4 w-4 text-slate-400" />
                    <span>Post Class Notice</span>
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
            aria-label="Toggle tutor mobile menu"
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
      <nav className="hidden lg:block bg-primary text-white border-b border-primary-hover shadow-sm relative z-30 overflow-visible">
        <div className="px-4 sm:px-6 lg:px-8 flex items-center justify-between h-12 overflow-visible">
          {/* Main Navigation Links - All Sections Directly Available */}
          <div className="flex items-center gap-1 xl:gap-2 overflow-visible">
            {/* 1. Dashboard Overview */}
            <button
              type="button"
              onClick={() => handleNavigate("dashboard")}
              className={`flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                isDashboardActive
                  ? "bg-primary text-white shadow-xs"
                  : "text-emerald-100/90 hover:text-white hover:bg-primary-hover"
              }`}
            >
              <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
              <span>Overview</span>
            </button>

            {/* 2. Packages & Syllabus */}
            <button
              type="button"
              onClick={() => handleNavigate("syllabus")}
              className={`flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                isSyllabusActive
                  ? "bg-primary text-white shadow-xs"
                  : "text-emerald-100/90 hover:text-white hover:bg-primary-hover"
              }`}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span>Packages &amp; Syllabus</span>
            </button>

            {/* 3. Live Video Classes */}
            <button
              type="button"
              onClick={() => handleNavigate("live_schedule")}
              className={`flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer relative whitespace-nowrap shrink-0 ${
                isLiveActive
                  ? "bg-primary text-white shadow-xs"
                  : "text-emerald-100/90 hover:text-white hover:bg-primary-hover"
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

            {/* 4. Assignments & Assessments Dropdown (Click & Hover Supported) */}
            <div
              className="relative"
              ref={assignmentsRef}
              onMouseEnter={() => setIsAssignmentsDropdownOpen(true)}
              onMouseLeave={() => setIsAssignmentsDropdownOpen(false)}
            >
              <button
                type="button"
                onClick={() => setIsAssignmentsDropdownOpen((prev) => !prev)}
                className={`flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  isAssignmentsActive || isQuizzesActive || isSubmissionsActive
                    ? "bg-primary text-white shadow-xs"
                    : "text-emerald-100/90 hover:text-white hover:bg-primary-hover"
                }`}
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>Assignments</span>
                {pendingReviewCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-amber-400 text-slate-950">
                    {pendingReviewCount}
                  </span>
                )}
                <ChevronDown
                  className={`h-3 w-3 text-emerald-200 transition-transform ${
                    isAssignmentsDropdownOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {/* Dropdown Menu - Fully visible outside navbar */}
              {isAssignmentsDropdownOpen && (
                <div className="absolute left-0 top-full pt-1.5 w-64 z-50 animate-in fade-in zoom-in-95">
                  <div className="rounded-xl border border-slate-200 bg-white py-1.5 shadow-2xl">
                    <button
                      type="button"
                      onClick={() => handleNavigate("assignments")}
                      className={`w-full flex items-center justify-between px-3.5 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                        isAssignmentsActive
                          ? "bg-emerald-50 text-primary font-bold border-l-2 border-primary"
                          : "text-slate-700 hover:bg-emerald-50/70 hover:text-primary"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <FileText className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <div>
                          <p className="font-bold">Assignments</p>
                          <p className="text-[10px] text-slate-400">Manage tasks &amp; homework</p>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNavigate("quizzes")}
                      className={`w-full flex items-center justify-between px-3.5 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                        isQuizzesActive
                          ? "bg-emerald-50 text-primary font-bold border-l-2 border-primary"
                          : "text-slate-700 hover:bg-emerald-50/70 hover:text-primary"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <GraduationCap className="h-3.5 w-3.5 text-purple-600 shrink-0" />
                        <div>
                          <p className="font-bold">Online Quizzes (MCQ)</p>
                          <p className="text-[10px] text-slate-400">Timed exam evaluation</p>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNavigate("submissions")}
                      className={`w-full flex items-center justify-between px-3.5 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                        isSubmissionsActive
                          ? "bg-emerald-50 text-primary font-bold border-l-2 border-primary"
                          : "text-slate-700 hover:bg-emerald-50/70 hover:text-primary"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <ClipboardCheck className="h-3.5 w-3.5 text-primary shrink-0" />
                        <div>
                          <p className="font-bold">Review Submissions</p>
                          <p className="text-[10px] text-slate-400">Grade &amp; return marks</p>
                        </div>
                      </div>
                      {pendingReviewCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                          {pendingReviewCount} due
                        </span>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 7. Past Papers & Tutes */}
            <button
              type="button"
              onClick={() => handleNavigate("library")}
              className={`flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                isLibraryActive
                  ? "bg-primary text-white shadow-xs"
                  : "text-emerald-100/90 hover:text-white hover:bg-primary-hover"
              }`}
            >
              <Library className="h-3.5 w-3.5 shrink-0" />
              <span>Past Papers &amp; Tutes</span>
            </button>

            {/* 8. Packages & Subscribers */}
            <button
              type="button"
              onClick={() => handleNavigate("connect")}
              className={`flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                isConnectActive
                  ? "bg-primary text-white shadow-xs"
                  : "text-emerald-100/90 hover:text-white hover:bg-primary-hover"
              }`}
            >
              <Package className="h-3.5 w-3.5 shrink-0" />
              <span>Packages &amp; Subscribers</span>
            </button>

            {/* 9. Notice Board & Circulars */}
            <button
              type="button"
              onClick={() => handleNavigate("announcements")}
              className={`flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                isAnnouncementsActive
                  ? "bg-primary text-white shadow-xs"
                  : "text-emerald-100/90 hover:text-white hover:bg-primary-hover"
              }`}
            >
              <Bell className="h-3.5 w-3.5 shrink-0" />
              <span>Notice Board</span>
              {hasUnread && (
                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-amber-400 text-slate-950">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>

          {/* Right Status Badge */}
          <div className="flex items-center gap-2.5 text-xs text-emerald-100/90 shrink-0 pl-2">
            {pendingReviewCount > 0 ? (
              <button
                type="button"
                onClick={() => handleNavigate("submissions")}
                className="px-2.5 py-1 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-black transition-colors cursor-pointer flex items-center gap-1.5 shadow-2xs whitespace-nowrap"
              >
                <ClipboardCheck className="h-3 w-3" />
                <span>{pendingReviewCount} Needs Grading</span>
              </button>
            ) : (
              <span className="hidden xl:inline text-[11px] font-medium text-emerald-200/80 whitespace-nowrap">
                Tutor Control Workspace
              </span>
            )}
          </div>
        </div>
      </nav>

      {/* ========================================================= */}
      {/* MOBILE NAVIGATION DRAWER                                 */}
      {/* ========================================================= */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-[70] lg:hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setIsMobileMenuOpen(false)}
          />

          {/* Drawer Menu Panel */}
          <div className="fixed inset-y-0 right-0 w-[260px] max-w-[76vw] bg-white shadow-2xl flex flex-col z-[70] animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="p-4 bg-primary text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-xl bg-white/10 flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden">
                  {avatarUrl ? (
                    <Image
                      src={avatarUrl}
                      alt={teacherName}
                      width={36}
                      height={36}
                      unoptimized
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    teacherInitials
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate leading-tight">{teacherName}</p>
                  <p className="text-[10px] text-emerald-200 truncate mt-0.5">Tutor</p>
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

            {/* Drawer Navigation List - All 10 Sections Categorized */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* 1. Academics & Teaching Group */}
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2 px-1">
                  Academics &amp; Teaching
                </p>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => handleNavigate("dashboard")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isDashboardActive
                        ? "bg-primary-soft text-primary border-l-4 border-primary"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <LayoutDashboard className="h-4 w-4 text-primary" />
                      <span>Overview</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("syllabus")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isSyllabusActive
                        ? "bg-primary-soft text-primary border-l-4 border-primary"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Layers className="h-4 w-4 text-primary" />
                      <span>Packages &amp; Syllabus</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("live_schedule")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isLiveActive
                        ? "bg-primary-soft text-primary border-l-4 border-primary"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Video className="h-4 w-4 text-primary" />
                      <span>Live Video Classes</span>
                    </div>
                    {activeLiveCount > 0 ? (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-400 text-slate-900 uppercase">
                        Live
                      </span>
                    ) : (
                      <ChevronRight className="h-4 w-4 text-slate-300" />
                    )}
                  </button>
                </div>
              </div>

              {/* 2. Assessments & Grading Group */}
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2 px-1">
                  Assessments &amp; Review
                </p>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => handleNavigate("assignments")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isAssignmentsActive
                        ? "bg-primary-soft text-primary border-l-4 border-primary"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <FileText className="h-4 w-4 text-amber-600" />
                      <span>Assignments</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("quizzes")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isQuizzesActive
                        ? "bg-primary-soft text-primary border-l-4 border-primary"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <GraduationCap className="h-4 w-4 text-purple-600" />
                      <span>Online Quizzes (MCQ)</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("submissions")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isSubmissionsActive
                        ? "bg-primary-soft text-primary border-l-4 border-primary"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <ClipboardCheck className="h-4 w-4 text-primary" />
                      <span>Review Submissions</span>
                    </div>
                    {pendingReviewCount > 0 ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                        {pendingReviewCount} due
                      </span>
                    ) : (
                      <ChevronRight className="h-4 w-4 text-slate-300" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("library")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isLibraryActive
                        ? "bg-primary-soft text-primary border-l-4 border-primary"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Library className="h-4 w-4 text-primary" />
                      <span>Past Papers &amp; Tutes</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>
                </div>
              </div>

              {/* 3. Tuition & Notices Group */}
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2 px-1">
                  Tuition &amp; Communication
                </p>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => handleNavigate("connect")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isConnectActive
                        ? "bg-primary-soft text-primary border-l-4 border-primary"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Package className="h-4 w-4 text-primary" />
                      <span>Packages &amp; Subscribers</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("announcements")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isAnnouncementsActive
                        ? "bg-primary-soft text-primary border-l-4 border-primary"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Bell className="h-4 w-4 text-primary" />
                      <span>Notice Board &amp; Circulars</span>
                    </div>
                    {hasUnread && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                        {unreadCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigate("profile")}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      isProfileActive
                        ? "bg-primary-soft text-primary border-l-4 border-primary"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <UserIcon className="h-4 w-4 text-primary" />
                      <span>My Profile</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>
                </div>
              </div>
            </div>

            {/* Drawer Footer with Sign Out */}
            <div className="p-4 border-t border-slate-100 bg-slate-50">
              <button
                type="button"
                onClick={() => logoutUser()}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-rose-200 text-rose-600 font-bold text-xs hover:bg-rose-50 transition-colors shadow-2xs cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Announcement Detail Modal */}
      {selectedAnnouncementModal && (
        <Modal
          isOpen={Boolean(selectedAnnouncementModal)}
          onClose={() => setSelectedAnnouncementModal(null)}
          title={
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-50 text-primary">
                <Bell className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 leading-tight">
                  {selectedAnnouncementModal.title}
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Published: {selectedAnnouncementModal.publishedAt}
                </p>
              </div>
            </div>
          }
        >
          <div className="space-y-4 py-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                Target: {selectedAnnouncementModal.targetAudience || "All Batches"}
              </span>
              <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                Official Notice
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 text-slate-800 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap">
              {selectedAnnouncementModal.message}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedAnnouncementModal(null)}
                className="px-5 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover transition-colors cursor-pointer"
              >
                Close Notice
              </button>
            </div>
          </div>
        </Modal>
      )}
    </header>
  );
}
