"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import Image from "next/image";
import { useApp } from "@/context/AppContext";
import {
  Home,
  GraduationCap,
  CreditCard,
  Award,
  Bell,
  Calendar,
  Trophy,
  Sparkles,
  User as UserIcon,
  ChevronDown,
  Menu,
  X,
  CheckCheck,
  LogOut
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Announcement } from "@/types/lms";

export function ParentNavbar() {
  const {
    currentView,
    setCurrentView,
    currentUser,
    authUser,
    announcements,
    setIsLanding,
    setLandingPortal,
    logoutUser
  } = useApp();

  // Dropdown States
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Notification read state
  const [readAnnouncementIds, setReadAnnouncementIds] = useState<string[]>([]);
  const [selectedAnnouncementModal, setSelectedAnnouncementModal] = useState<Announcement | null>(null);

  // Refs for click outside
  const profileRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);

  // Parent Profile Data
  const parentName: string =
    typeof authUser?.name === "string" && authUser.name.trim()
      ? authUser.name.trim()
      : typeof currentUser?.name === "string" && currentUser.name.trim()
      ? currentUser.name.trim()
      : "Parent / Guardian";

  const parentEmail: string =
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

  const parentInitials: string = parentName.charAt(0).toUpperCase();

  // Storage key for read notifications
  const readStorageKey = `lms_read_announcements_${currentUser?.id || authUser?.id || "parent"}`;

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

  // Close all dropdowns when Escape is pressed
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsProfileOpen(false);
        setIsNotificationsOpen(false);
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
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleNavigate = (view: string) => {
    setCurrentView(view);
    setIsProfileOpen(false);
    setIsNotificationsOpen(false);
    setIsMobileMenuOpen(false);
  };

  // All exact Parent navigation options
  const parentNavItems = [
    { id: "dashboard", label: "Tuition Overview", icon: Home },
    { id: "tuition_classes", label: "Enrolled Tutors", icon: GraduationCap },
    { id: "fees", label: "Fees & Bank Slips", icon: CreditCard },
    { id: "progress", label: "Assignments & Marks", icon: Award },
    { id: "assessments", label: "Assessment Schedule", icon: Calendar },
    { id: "sports", label: "Sports", icon: Trophy },
    { id: "circulars", label: "Tutor Announcements", icon: Bell },
    { id: "connect", label: "Find More Tutors", icon: Sparkles }
  ];

  const isNavActive = (id: string) => {
    if (id === "dashboard") {
      return currentView === "dashboard" || currentView === "overview" || currentView === "home";
    }
    if (id === "sports") {
      return currentView === "sports" || currentView.startsWith("sports_") || currentView === "school_life";
    }
    return currentView === id;
  };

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
            </div>

            {/* Brand Title and Tagline */}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-lg sm:text-xl tracking-tight text-[#064E3B] leading-none">
                  Newtoz
                </span>
              </div>
              <p className="text-[9px] uppercase tracking-widest text-slate-500 font-bold hidden sm:block mt-1 leading-none">
                Shape Your Future
              </p>
            </div>
          </div>
        </div>

        {/* Right: Notifications, Parent Profile & Mobile Hamburger */}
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
                              {item.targetAudience || "Parents"}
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
                    onClick={() => handleNavigate("circulars")}
                    className="text-xs font-bold text-[#059669] hover:text-[#064E3B] hover:underline cursor-pointer"
                  >
                    All Tutor Announcements →
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Parent Profile Dropdown */}
          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => {
                setIsProfileOpen(!isProfileOpen);
                setIsNotificationsOpen(false);
              }}
              className="min-h-[44px] flex items-center gap-2.5 pl-2 sm:pl-3 pr-2 py-1 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-50 transition-all cursor-pointer group"
              title="Parent Profile & Settings"
            >
              {/* Avatar / Initials */}
              <div className="h-9 w-9 rounded-xl bg-[#064E3B] text-white flex items-center justify-center font-bold text-xs shadow-xs overflow-hidden shrink-0 ring-2 ring-[#059669]/20 group-hover:scale-105 transition-transform">
                {avatarUrl ? (
                  <Image
                    src={avatarUrl}
                    alt={parentName}
                    width={36}
                    height={36}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                ) : (
                  parentInitials
                )}
              </div>

              {/* Parent Name & Role (Desktop) */}
              <div className="hidden md:block text-left">
                <p className="text-xs font-bold text-slate-900 group-hover:text-[#064E3B] transition-colors leading-tight truncate max-w-[140px]">
                  {parentName}
                </p>
                <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                  Parent Portal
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
                    <div className="h-10 w-10 rounded-xl bg-[#064E3B] text-white flex items-center justify-center font-bold text-sm shrink-0 overflow-hidden">
                      {avatarUrl ? (
                        <Image
                          src={avatarUrl}
                          alt={parentName}
                          width={40}
                          height={40}
                          unoptimized
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        parentInitials
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900 truncate">{parentName}</p>
                      {parentEmail && (
                        <p className="text-[10.5px] text-slate-500 truncate mt-0.5">{parentEmail}</p>
                      )}
                      <span className="inline-block mt-1 px-1.5 py-0.5 rounded-md bg-emerald-100 text-[#064E3B] text-[9px] font-black uppercase tracking-wider">
                        Parent / Guardian
                      </span>
                    </div>
                  </div>
                </div>

                {/* Menu Actions */}
                <div className="space-y-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => handleNavigate("profile")}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:text-[#064E3B] hover:bg-emerald-50 transition-colors font-semibold text-left cursor-pointer"
                  >
                    <UserIcon className="h-4 w-4 text-slate-400" />
                    <span>My Profile</span>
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
            aria-label="Toggle parent mobile menu"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center p-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            {isMobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* LEVEL 2: PREMIUM EMERALD HORIZONTAL NAVIGATION BAR        */}
      {/* ========================================================= */}
      <nav className="hidden lg:block bg-[#064E3B] text-white border-b border-[#047857] shadow-sm">
        <div className="px-4 sm:px-6 lg:px-8 flex items-center justify-between h-12">
          {/* Main Navigation Links - All Parent Sidebar Options Preserved */}
          <div className="flex items-center gap-1 xl:gap-2 overflow-x-auto no-scrollbar">
            {parentNavItems.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? "bg-[#059669] text-white shadow-xs"
                      : "text-emerald-100/90 hover:text-white hover:bg-[#047857]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      {/* ========================================================= */}
      {/* MOBILE NAVIGATION DRAWER                                  */}
      {/* ========================================================= */}
      {isMobileMenuOpen && (
        <div className="lg:hidden border-b border-slate-200 bg-white shadow-xl animate-in slide-in-from-top-2 duration-200">
          <div className="px-4 py-3 space-y-1">
            {parentNavItems.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? "bg-[#064E3B] text-white shadow-xs"
                      : "text-slate-700 hover:bg-emerald-50 hover:text-[#064E3B]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}

            <div className="h-px bg-slate-100 my-2" />

            <button
              type="button"
              onClick={() => handleNavigate("profile")}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                currentView === "profile"
                  ? "bg-[#064E3B] text-white shadow-xs"
                  : "text-slate-700 hover:bg-emerald-50 hover:text-[#064E3B]"
              }`}
            >
              <UserIcon className="h-4 w-4 shrink-0" />
              <span>My Profile</span>
            </button>

            <button
              type="button"
              onClick={() => logoutUser()}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-all cursor-pointer"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}

      {/* Announcement Detail Modal */}
      {selectedAnnouncementModal && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedAnnouncementModal(null)}
          title={selectedAnnouncementModal.title}
          description={`Published ${selectedAnnouncementModal.publishedAt}`}
        >
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed whitespace-pre-wrap">
              {selectedAnnouncementModal.message}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedAnnouncementModal(null)}
                className="px-4 py-2 rounded-xl bg-[#064E3B] text-white font-bold text-xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
    </header>
  );
}
