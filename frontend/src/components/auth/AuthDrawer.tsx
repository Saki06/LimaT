"use client";

import React, { useState } from "react";
import { X, Shield } from "lucide-react";
import { SupportedRole, AuthDisplayMode, AuthTab } from "./types";
import { LoginForm } from "./LoginForm";
import { StudentSignupForm } from "./StudentSignupForm";
import { TutorSignupForm } from "./TutorSignupForm";
import { ParentSignupForm } from "./ParentSignupForm";

export { type SupportedRole, type AuthDisplayMode } from "./types";

export interface AuthDrawerProps {
  authMode: AuthDisplayMode;
  initialTab?: AuthTab;
  initialRole?: SupportedRole;
  portalType?: "gateway" | "student" | "parent" | "staff";
  onClose: () => void;
  onEnterApp: () => void;
  onModeChange?: (mode: AuthDisplayMode) => void;
}

export function AuthDrawer({
  authMode: controlledMode,
  initialTab = "login",
  initialRole = "student",
  onClose,
  onEnterApp,
  onModeChange
}: AuthDrawerProps) {
  const [internalMode, setInternalMode] = useState<AuthDisplayMode>(controlledMode);
  const [authTab, setAuthTab] = useState<AuthTab>(initialTab);
  const [selectedRole, setSelectedRole] = useState<SupportedRole>(initialRole);
  const [prevControlledMode, setPrevControlledMode] = useState<AuthDisplayMode>(controlledMode);
  const [prevInitialTab, setPrevInitialTab] = useState<AuthTab>(initialTab);
  const [prevInitialRole, setPrevInitialRole] = useState<SupportedRole>(initialRole);

  if (controlledMode !== prevControlledMode) {
    setPrevControlledMode(controlledMode);
    setInternalMode(controlledMode);
  }

  if (initialTab !== prevInitialTab) {
    setPrevInitialTab(initialTab);
    setAuthTab(initialTab);
  }

  if (initialRole !== prevInitialRole) {
    setPrevInitialRole(initialRole);
    setSelectedRole(initialRole);
  }

  const handleModeChange = (newMode: AuthDisplayMode) => {
    setInternalMode(newMode);
    onModeChange?.(newMode);
    if (newMode === "closed") {
      onClose();
    }
  };

  const handleAuthSuccess = () => {
    handleModeChange("closed");
    onEnterApp();
  };

  const handleRegistrationRequiresLogin = () => {
    setAuthTab("login");
  };

  if (internalMode === "closed") {
    return null;
  }

  // Active form selector based on role & tab
  const renderActiveForm = () => {
    if (authTab === "login") {
      return <LoginForm selectedRole={selectedRole} onSuccess={handleAuthSuccess} />;
    }
    if (selectedRole === "parent") {
      return (
        <ParentSignupForm
          onSuccess={handleAuthSuccess}
          onRequiresLogin={handleRegistrationRequiresLogin}
        />
      );
    }
    if (selectedRole === "teacher") {
      return (
        <TutorSignupForm
          onSuccess={handleAuthSuccess}
          onRequiresLogin={handleRegistrationRequiresLogin}
        />
      );
    }
    return (
      <StudentSignupForm
        onSuccess={handleAuthSuccess}
        onRequiresLogin={handleRegistrationRequiresLogin}
      />
    );
  };

  const authContent = (
    <div className="space-y-4">
      {/* Tab Switcher: Sign In vs Create Account */}
      {selectedRole !== "super_admin" && selectedRole !== "admin" ? (
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 text-xs font-bold">
          <button
            type="button"
            onClick={() => setAuthTab("login")}
            className={`py-2 rounded-xl transition-all cursor-pointer ${authTab === "login"
                ? "bg-white text-foreground shadow-xs font-black"
                : "text-slate-500 hover:text-slate-800"
              }`}
          >
            Sign In (Login)
          </button>
          <button
            type="button"
            onClick={() => setAuthTab("signup")}
            className={`py-2 rounded-xl transition-all cursor-pointer ${authTab === "signup"
                ? "bg-white text-foreground shadow-xs font-black"
                : "text-slate-500 hover:text-slate-800"
              }`}
          >
            {selectedRole === "parent"
              ? "Register Guardian"
              : selectedRole === "teacher"
                ? "Register as Tutor"
                : "Create Account (Sign Up)"}
          </button>
        </div>
      ) : (
        <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-200 text-center text-xs font-bold text-slate-700">
          <span>Official Administrative Sign In</span>
        </div>
      )}

      {renderActiveForm()}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Dimmed Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/30 backdrop-blur-[2px] transition-opacity animate-in fade-in duration-200"
        onClick={() => handleModeChange("closed")}
      />

      {/* Right Slide Panel */}
      <div className="relative w-full sm:w-[460px] md:w-[490px] h-full bg-white shadow-2xl z-50 flex flex-col border-l border-primary-soft animate-in slide-in-from-right duration-300 ease-out">
        {/* Drawer Header */}
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-b from-background to-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-accent flex items-center justify-center text-slate-950 font-black text-lg shadow-2xs font-sans">
              L
            </div>
            <div>
              <h3 className="font-black text-base text-foreground">LimaT Smart Book</h3>
              <p className="text-[10px] uppercase font-bold text-primary">
                {selectedRole === "parent"
                  ? "Parent & Guardian Desk"
                  : selectedRole === "student"
                    ? "Student Portal"
                    : "Teacher Portal"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleModeChange("closed")}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            title="Close"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Drawer Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">{authContent}</div>

        {/* Drawer Footer */}
        <div className="px-4 sm:px-6 py-3 bg-background border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
          <span className="flex items-center gap-1">
            <Shield className="h-3.5 w-3.5 text-primary" />
            <span>Secure Tuition Platform</span>
          </span>
          <span className="text-[11px] text-slate-400">LimaT Education System</span>
        </div>
      </div>
    </div>
  );
}
