"use client";

import React, { useState } from "react";
import { Phone, Mail, Lock, Eye, EyeOff, LogIn, Loader2 } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { SupportedRole } from "./types";
import { ForgotPasswordModal } from "./ForgotPasswordModal";
import { CheckEmailVerificationCard } from "./CheckEmailVerificationCard";
import { getTranslation } from "@/lib/i18n";

interface LoginFormProps {
  selectedRole: SupportedRole;
  onSuccess: () => void;
}

export function LoginForm({ selectedRole, onSuccess }: LoginFormProps) {
  const { addToast, loginUser, locale } = useApp();
  const authCopy = getTranslation(locale).auth;

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    setIsLoading(true);
    try {
      const backendRoleMap: Record<SupportedRole, string> = {
        student: "STUDENT",
        teacher: "TEACHER",
        parent: "PARENT",
        admin: "ADMIN",
        super_admin: "SUPER_ADMIN",
      };
      const res = await loginUser(loginEmail.trim(), loginPassword, backendRoleMap[selectedRole]);
      if (res.success) {
        onSuccess();
      } else {
        if (res.requiresEmailVerification || res.requiresActivation) {
          setUnverifiedEmail(res.email || loginEmail.trim());
        }
        addToast({
          type: "error",
          title: res.requiresActivation ? authCopy.activationRequired : res.requiresEmailVerification ? "Email Verification Required" : "Authentication Failed",
          message: res.message || "Invalid email or password. Please verify your credentials."
        });
      }
    } catch (err: unknown) {
      addToast({
        type: "error",
        title: "Connection Error",
        message: err instanceof Error ? err.message : "Could not reach the authentication server."
      });
    } finally {
      setIsLoading(false);
    }
  };

  if (unverifiedEmail) {
    return (
      <CheckEmailVerificationCard
        email={unverifiedEmail}
        roleLabel={
          selectedRole === "teacher"
            ? "Tutor"
            : selectedRole === "parent"
            ? "Guardian"
            : "Student"
        }
        mode="unverified_login"
        initialCooldownSeconds={0}
        onBackToLogin={() => setUnverifiedEmail(null)}
      />
    );
  }

  return (
    <div className="space-y-4 pt-1">
      <form onSubmit={handleLoginSubmit} className="space-y-3">
          <>
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                {selectedRole === "student"
                  ? "Student Mobile No or Email"
                  : selectedRole === "parent"
                  ? "Parent Mobile No or Email Address"
                  : selectedRole === "super_admin"
                  ? "Super Admin Master Email"
                  : selectedRole === "admin"
                  ? "Admin Email Address"
                  : "Tutor Email or Mobile Number"}
              </label>
              <div className="relative">
                {selectedRole === "parent" ? (
                  <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                ) : (
                  <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                )}
                <input
                  type="text"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder={
                    selectedRole === "student"
                      ? "e.g. 077 123 4567 or student@apex.edu"
                      : selectedRole === "parent"
                      ? "e.g. 077 123 4567 or parent@apex.edu"
                      : selectedRole === "super_admin"
                      ? "e.g. superadmin@apex.edu"
                      : selectedRole === "admin"
                      ? "e.g. admin@apex.edu"
                      : "e.g. teacher@apex.edu or 077 987 6543"
                  }
                  className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#0d5c4d] focus:ring-2 focus:ring-[#0d5c4d]/10 transition-all font-medium"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700">Password</label>
                <button
                  type="button"
                  onClick={() => setIsForgotModalOpen(true)}
                  className="text-[11px] font-bold text-[#0d5c4d] hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full h-10 pl-9 pr-10 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#0d5c4d] focus:ring-2 focus:ring-[#0d5c4d]/10 transition-all font-medium"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword(!showPassword)}
                  className="p-1 rounded-md text-slate-400 hover:text-slate-600 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-0.5 text-xs">
              <label className="flex items-center gap-2 cursor-pointer text-slate-600 font-medium select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded text-[#0d5c4d] focus:ring-0"
                />
                <span>Remember me on this device</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className={`w-full text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer mt-1 ${
                isLoading ? "opacity-75 cursor-not-allowed" : ""
              } ${
                selectedRole === "parent"
                  ? "bg-[#1e3a5f] hover:bg-[#152a45]"
                  : selectedRole === "teacher"
                  ? "bg-[#b47a16] hover:bg-[#96640f]"
                  : selectedRole === "admin"
                  ? "bg-slate-800 hover:bg-slate-900"
                  : selectedRole === "super_admin"
                  ? "bg-slate-900 hover:bg-black text-amber-300 border border-amber-400/40"
                  : "bg-[#0d5c4d] hover:bg-[#083e34]"
              }`}
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Verifying Credentials...</span>
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" />
                  <span>
                    Sign In to{" "}
                    {selectedRole === "student"
                      ? "Student Portal"
                      : selectedRole === "parent"
                      ? "Parent Portal"
                      : selectedRole === "admin"
                      ? "Admin Desk"
                      : selectedRole === "super_admin"
                      ? "Super Admin Console"
                      : "Teacher Portal"}
                  </span>
                </>
              )}
            </button>
          </>
      </form>

      <ForgotPasswordModal
        isOpen={isForgotModalOpen}
        onClose={() => setIsForgotModalOpen(false)}
        defaultEmail={loginEmail}
        onPasswordResetSuccess={(email) => {
          setLoginEmail(email);
          addToast({
            type: "success",
            title: "Password Updated",
            message: "You can now log in with your new password.",
          });
        }}
      />
    </div>
  );
}
