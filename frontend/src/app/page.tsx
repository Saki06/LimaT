"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useAppAuth, useAppUI } from "@/context/AppContext";
import { LandingView } from "@/components/auth/LandingView";
import { ToastContainer } from "@/components/ui/toast";

const Navbar = dynamic(
  () => import("@/components/layout/Navbar").then((m) => m.Navbar)
);
const Sidebar = dynamic(
  () => import("@/components/layout/Sidebar").then((m) => m.Sidebar)
);

function PortalViewFallback() {
  return (
    <div className="flex min-h-[260px] w-full items-center justify-center p-8">
      <div className="flex flex-col items-center gap-2.5">
        <div className="h-7 w-7 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        <p className="text-xs font-semibold text-slate-500">Loading workspace...</p>
      </div>
    </div>
  );
}

// Dynamically loaded floating chat (LandingView is statically imported for immediate SSR/LCP)
const FloatingChatWidget = dynamic(
  () => import("@/components/chat/FloatingChatWidget").then((m) => m.FloatingChatWidget),
  { ssr: false }
);

// Dynamically loaded Student Portal views
const StudentNavbar = dynamic(
  () => import("@/components/student/StudentNavbar").then((m) => m.StudentNavbar)
);
const StudentDashboard = dynamic(
  () => import("@/components/student/StudentDashboard").then((m) => m.StudentDashboard),
  { loading: () => <PortalViewFallback /> }
);
const CourseViews = dynamic(
  () => import("@/components/student/CourseViews").then((m) => m.CourseViews),
  { loading: () => <PortalViewFallback /> }
);
const AssignmentViews = dynamic(
  () => import("@/components/student/AssignmentViews").then((m) => m.AssignmentViews),
  { loading: () => <PortalViewFallback /> }
);
const QuizViews = dynamic(
  () => import("@/components/student/QuizViews").then((m) => m.QuizViews),
  { loading: () => <PortalViewFallback /> }
);
const ResultsView = dynamic(
  () => import("@/components/student/ResultsView").then((m) => m.ResultsView),
  { loading: () => <PortalViewFallback /> }
);
const TimetableView = dynamic(
  () => import("@/components/student/TimetableView").then((m) => m.TimetableView),
  { loading: () => <PortalViewFallback /> }
);
const StudentProgressView = dynamic(
  () => import("@/components/student/StudentProgressView").then((m) => m.StudentProgressView),
  { loading: () => <PortalViewFallback /> }
);

// Dynamically loaded Teacher / Solo Tutor Portal views
const TeacherNavbar = dynamic(
  () => import("@/components/teacher/TeacherNavbar").then((m) => m.TeacherNavbar)
);
const TeacherViews = dynamic(
  () => import("@/components/teacher/TeacherViews").then((m) => m.TeacherViews),
  { loading: () => <PortalViewFallback /> }
);
const TeacherConnectView = dynamic(
  () => import("@/components/teacher/TeacherConnectView").then((m) => m.TeacherConnectView),
  { loading: () => <PortalViewFallback /> }
);
const SyllabusBuilderView = dynamic(
  () => import("@/components/teacher/SyllabusBuilderView").then((m) => m.SyllabusBuilderView),
  { loading: () => <PortalViewFallback /> }
);
const LiveScheduleView = dynamic(
  () => import("@/components/teacher/LiveScheduleView").then((m) => m.LiveScheduleView),
  { loading: () => <PortalViewFallback /> }
);
const MySubscriptionView = dynamic(
  () => import("@/components/teacher/MySubscriptionView").then((m) => m.MySubscriptionView),
  { loading: () => <PortalViewFallback /> }
);

// Dynamically loaded Parent Portal views
const ParentNavbar = dynamic(
  () => import("@/components/parent/ParentNavbar").then((m) => m.ParentNavbar)
);
const ParentDashboardView = dynamic(
  () => import("@/components/parent/ParentPortalView").then((m) => m.ParentDashboardView),
  { loading: () => <PortalViewFallback /> }
);

// Dynamically loaded Admin & Super Admin Portal views
const AdminViews = dynamic(
  () => import("@/components/admin/AdminViews").then((m) => m.AdminViews),
  { loading: () => <PortalViewFallback /> }
);
const SuperAdminPortalView = dynamic(
  () => import("@/components/super-admin/SuperAdminPortalView").then((m) => m.SuperAdminPortalView),
  { loading: () => <PortalViewFallback /> }
);

// Dynamically loaded Shared, Sports & Academic views
const SportsView = dynamic(
  () => import("@/components/sports/student/SportsView").then((m) => m.SportsView),
  { loading: () => <PortalViewFallback /> }
);
const AcademicWorkspace = dynamic(
  () => import("@/components/academic/AcademicWorkspace").then((m) => m.AcademicWorkspace),
  { loading: () => <PortalViewFallback /> }
);
const AnnouncementsView = dynamic(
  () => import("@/components/shared/AnnouncementsView").then((m) => m.AnnouncementsView),
  { loading: () => <PortalViewFallback /> }
);
const LibraryViews = dynamic(
  () => import("@/components/shared/LibraryViews").then((m) => m.LibraryViews),
  { loading: () => <PortalViewFallback /> }
);
const EventsView = dynamic(
  () => import("@/components/shared/EventsView").then((m) => m.EventsView),
  { loading: () => <PortalViewFallback /> }
);
const ConnectView = dynamic(
  () => import("@/components/shared/ConnectView").then((m) => m.ConnectView),
  { loading: () => <PortalViewFallback /> }
);
const ProfileView = dynamic(
  () => import("@/components/shared/ProfileView").then((m) => m.ProfileView),
  { loading: () => <PortalViewFallback /> }
);

export default function HomePage() {
  const { currentRole, isLanding, setIsLanding, isSessionLoaded } = useAppAuth();
  const { currentView, theme } = useAppUI();
  const searchParams = useSearchParams();
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Only show the blocking session-restore spinner when a portal route is explicitly requested in URL.
  // For the public landing page ("/"), SSR-render LandingView immediately for fast LCP.
  const hasRequestedPortal = Boolean(searchParams.get("portal"));
  if (!isSessionLoaded && hasRequestedPortal) {
    return (
      <div className={`flex h-screen w-screen items-center justify-center ${theme === "dark" ? "dark bg-slate-950" : "bg-slate-50"}`}>
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-xs font-semibold text-slate-500">Loading...</p>
        </div>
      </div>
    );
  }

  // If user requests landing page (or before session restore when no portal is in URL)
  if (isLanding || !isSessionLoaded) {
    return (
      <div className={theme === "dark" ? "dark bg-slate-950" : "bg-slate-50"}>
        <LandingView onEnterApp={() => setIsLanding(false)} />
        <ToastContainer />
      </div>
    );
  }

  // Render view by role & route
  const renderCurrentView = () => {
    // Shared / Role Specific View Routing
    if (currentRole === "student") {
      switch (currentView) {
        case "dashboard":
          return <StudentDashboard />;
        case "profile":
          return <ProfileView />;
        case "connect":
          return <ConnectView />;
        case "my_learning":
        case "courses":
          return <CourseViews />;
        case "assignments":
          return <AssignmentViews />;
        case "quizzes":
        case "exams":
          return <QuizViews />;
        case "past_papers":
        case "pastPapers":
          return <LibraryViews key="past_papers" initialTab="past_papers" />;
        case "results":
          return <ResultsView />;
        case "progress":
          return <StudentProgressView />;
        case "library":
          return <LibraryViews key="library" initialTab="all" />;
        case "school_life":
        case "sports":
        case "sports_tournaments":
          return <SportsView key="tournaments" initialTab="tournaments" />;
        case "sports_teams":
          return <SportsView key="teams" initialTab="teams" />;
        case "sports_registration":
          return <SportsView key="registration" initialTab="registration" />;
        case "sports_check":
          return <SportsView key="check_registration" initialTab="check_registration" />;
        case "sports_fixtures":
          return <SportsView key="fixtures" initialTab="fixtures" />;
        case "sports_standings":
          return <SportsView key="standings" initialTab="standings" />;
        case "events":
          return <EventsView />;
        case "timetable":
        case "student_timetable":
          return <TimetableView />;
        case "live_schedule":
        case "liveSchedule":
          return <LiveScheduleView />;
        case "announcements":
          return <AnnouncementsView />;
        default:
          return <StudentDashboard />;
      }
    } else if (currentRole === "teacher") {
      switch (currentView) {
        case "academic_workspace":
          return <AcademicWorkspace role="teacher" />;
        case "dashboard":
          return <TeacherViews initialTab="home" />;
        case "live_schedule":
        case "liveSchedule":
          return <LiveScheduleView />;
        case "profile":
          return <ProfileView />;
        case "subscription":
          return <MySubscriptionView />;
        case "connect":
          return <TeacherConnectView />;
        case "submissions":
          return <TeacherViews initialTab="grading" />;
        case "assignments":
          return <TeacherViews initialTab="assignments" initialSubTab="assignments" />;
        case "quizzes":
          return <TeacherViews initialTab="assignments" initialSubTab="quizzes" />;
        case "courses":
        case "syllabus":
        case "course-detail":
        case "course_detail":
        case "syllabus_builder":
          return <SyllabusBuilderView />;
        case "past_papers":
        case "pastPapers":
        case "library":
        case "resources":
        case "materials":
        case "tutes":
          return <TeacherViews initialTab="assignments" initialSubTab="resources" />;
        case "batches":
        case "announcements":
          return <AnnouncementsView />;
        case "connect_admin":
          return <AdminViews initialTab="connect" />;
        case "analytics":
          return <TeacherViews initialTab="analytics" />;
        case "sports":
        case "sports_tournaments":
          return <SportsView key="tournaments" initialTab="tournaments" />;
        case "sports_teams":
          return <SportsView key="teams" initialTab="teams" />;
        case "sports_registration":
          return <SportsView key="registration" initialTab="registration" />;
        case "sports_check":
          return <SportsView key="check_registration" initialTab="check_registration" />;
        case "sports_fixtures":
          return <SportsView key="fixtures" initialTab="fixtures" />;
        case "sports_standings":
          return <SportsView key="standings" initialTab="standings" />;
        case "sports_admin":
        case "sports_registrations":
          return <SportsView key="admin_reg" initialTab="admin_registrations" />;
        default:
          return <TeacherViews initialTab="home" />;
      }
    } else if (currentRole === "parent") {
      switch (currentView) {
        case "profile":
          return <ProfileView />;
        case "connect":
          return <ConnectView />;
        case "school_life":
        case "sports":
        case "sports_tournaments":
        case "sports_teams":
        case "sports_registration":
        case "sports_check":
        case "sports_fixtures":
        case "sports_standings":
          return <SportsView key="achievements" initialTab="achievements" />;
        default:
          return <ParentDashboardView />;
      }
    } else if (currentRole === "super_admin") {
      // Platform Owner Super Admin Master Portal
      switch (currentView) {
        case "profile":
          return <ProfileView />;
        case "super_admin_matrix":
        case "feature_matrix":
          return <SuperAdminPortalView initialTab="feature_matrix" />;
        case "super_admin_payments":
        case "payments":
          return <SuperAdminPortalView initialTab="payments" />;
        case "super_admin_pricing":
        case "pricing_plans":
          return <SuperAdminPortalView initialTab="pricing_plans" />;
        case "super_admin_tenants":
        case "super_admin_portal":
        case "dashboard":
        default:
          return <SuperAdminPortalView initialTab="tenants" />;
      }
    } else {
      // Administrator
      switch (currentView) {
        case "dashboard":
          return <AdminViews initialTab="overview" />;
        case "live_schedule":
        case "liveSchedule":
          return <LiveScheduleView />;
        case "profile":
          return <ProfileView />;
        case "connect":
          return <ConnectView />;
        case "schools":
          return <AdminViews initialTab="schools" />;
        case "classes":
          return <AdminViews initialTab="classes" />;
        case "manage_staff":
        case "staff_teachers":
        case "staff_coaches":
          return <AdminViews initialTab="staff" />;
        case "curriculum":
        case "subjects":
          return <AdminViews initialTab="subjects" />;
        case "users":
          return <AdminViews initialTab="users" />;
        case "referrals":
          return <AdminViews initialTab="referrals" />;
        case "library":
          return <LibraryViews initialTab="manage" />;
        case "connect_admin":
          return <AdminViews initialTab="connect" />;
        case "settings":
        case "admin_settings":
          return <AdminViews initialTab="settings" />;
        case "announcements":
          return <AnnouncementsView />;
        case "timetable":
          return <AcademicWorkspace role="admin" />;
        case "sports":
        case "sports_tournaments":
          return <SportsView key="tournaments" initialTab="tournaments" />;
        case "sports_teams":
          return <SportsView key="teams" initialTab="teams" />;
        case "sports_registration":
          return <SportsView key="registration" initialTab="registration" />;
        case "sports_check":
          return <SportsView key="check_registration" initialTab="check_registration" />;
        case "sports_fixtures":
          return <SportsView key="fixtures" initialTab="fixtures" />;
        case "sports_standings":
          return <SportsView key="standings" initialTab="standings" />;
        case "sports_admin":
        case "sports_registrations":
          return <SportsView key="admin_reg" initialTab="admin_registrations" />;
        default:
          return <AdminViews initialTab="overview" />;
      }
    }
  };

  // Dedicated Two-Level Horizontal Navigation for Student Portal (SLIIT CourseWeb Inspired)
  if (currentRole === "student") {
    return (
      <div className="h-screen w-full flex flex-col overflow-hidden bg-background text-foreground">
        {/* Two-Level Student Navbar: Level 1 White Branding + Level 2 Premium Emerald Bar */}
        <StudentNavbar />

        {/* Full-width Learning Workspace without redundant sidebar */}
        <div className="flex-1 flex overflow-hidden bg-background">
          <main className="flex-1 overflow-y-auto p-3 pb-24 sm:p-5 lg:p-6 bg-background">
            <div className="max-w-[1600px] mx-auto">{renderCurrentView()}</div>
          </main>
        </div>

        {/* Floating 1-on-1 Enrolled Tutor Chat */}
        <FloatingChatWidget role="student" />

        {/* Floating Notifications */}
        <ToastContainer />
      </div>
    );
  }

  // Dedicated Two-Level Horizontal Navigation for Teacher Portal (Matching Student Portal Layout)
  if (currentRole === "teacher") {
    return (
      <div className="h-screen w-full flex flex-col overflow-hidden bg-background text-foreground">
        {/* Two-Level Teacher Navbar: Level 1 White Branding + Level 2 Premium Emerald Bar */}
        <TeacherNavbar />

        {/* Full-width Teaching Workspace without redundant sidebar */}
        <div className="flex-1 flex overflow-hidden bg-background">
          <main className="flex-1 overflow-y-auto p-3 pb-24 sm:p-5 lg:p-6 bg-background">
            <div className="max-w-[1600px] mx-auto">{renderCurrentView()}</div>
          </main>
        </div>

        {/* Floating 1-on-1 Enrolled Student Chat */}
        <FloatingChatWidget role="teacher" />

        {/* Floating Notifications */}
        <ToastContainer />
      </div>
    );
  }

  // Dedicated Two-Level Horizontal Navigation for Parent Portal (Matching Student Portal Layout)
  if (currentRole === "parent") {
    return (
      <div className="h-screen w-full flex flex-col overflow-hidden bg-background text-foreground">
        {/* Two-Level Parent Navbar: Level 1 White Branding + Level 2 Premium Emerald Bar */}
        <ParentNavbar />

        {/* Full-width Parent Workspace without redundant sidebar */}
        <div className="flex-1 flex overflow-hidden bg-background">
          <main className="flex-1 overflow-y-auto p-3 sm:p-5 lg:p-6 bg-background">
            <div className="max-w-[1600px] mx-auto">{renderCurrentView()}</div>
          </main>
        </div>

        {/* Floating Notifications */}
        <ToastContainer />
      </div>
    );
  }

  return (
    <div className="h-screen w-full flex flex-col overflow-hidden bg-background text-foreground">
      {/* Navbar - Permanently Anchored & Fixed at top */}
      <Navbar onToggleMobileSidebar={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)} />

      {/* Main Content Layout with Sidebar */}
      <div className="flex-1 flex overflow-hidden bg-background">
        <Sidebar
          isMobileOpen={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
        />

        <main className="flex-1 overflow-y-auto p-3 sm:p-5 lg:p-6 bg-background">
          <div className="max-w-[1600px] mx-auto">{renderCurrentView()}</div>
        </main>
      </div>

      {/* Floating Notifications */}
      <ToastContainer />
    </div>
  );
}
