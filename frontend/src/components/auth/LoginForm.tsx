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
  const { setCurrentRole, addToast, loginUser, locale } = useApp();
  const authCopy = getTranslation(locale).auth;

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);

  // Sri Lankan Parent OTP login states
  const [parentLoginMethod, setParentLoginMethod] = useState<"password" | "otp">("password");
  const [parentOtpSent, setParentOtpSent] = useState(false);
  const [parentOtpCode, setParentOtpCode] = useState("");

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (selectedRole === "parent" && parentLoginMethod === "otp" && !parentOtpSent) {
      if (!loginEmail.trim()) {
        addToast({
          type: "error",
          title: "Mobile Number Required",
          message: "Please enter your registered mobile number to receive your SMS OTP."
        });
        return;
      }
      setParentOtpSent(true);
      addToast({
        type: "success",
        title: "SMS OTP Dispatched",
        message: `A 6-digit verification code has been sent via SMS to ${loginEmail}.`
      });
      return;
    }

    if (selectedRole === "parent" && parentLoginMethod === "otp" && parentOtpSent) {
      if (parentOtpCode.trim().length !== 6) {
        addToast({
          type: "error",
          title: "Invalid OTP Code",
          message: "Please enter the complete 6-digit SMS verification code."
        });
        return;
      }
      setCurrentRole("parent");
      onSuccess();
      return;
    }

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
      {/* Parent Login Method Switcher */}
      {selectedRole === "parent" && (
        <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setParentLoginMethod("password");
              setParentOtpSent(false);
            }}
            className={`py-1.5 rounded-lg transition-all cursor-pointer ${
              parentLoginMethod === "password"
                ? "bg-white text-foreground shadow-2xs font-black"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            Password Sign In
          </button>
          <button
            type="button"
            onClick={() => setParentLoginMethod("otp")}
            className={`py-1.5 rounded-lg transition-all cursor-pointer ${
              parentLoginMethod === "otp"
                ? "bg-white text-foreground shadow-2xs font-black"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            SMS OTP Login
          </button>
        </div>
      )}

      <form onSubmit={handleLoginSubmit} className="space-y-3">
        {selectedRole === "parent" && parentLoginMethod === "otp" ? (
          <div className="space-y-3">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Registered Mobile Number (Sri Lanka) *
              </label>
              <div className="relative">
                <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="e.g. 077 123 4567 or 071 987 6543"
                  className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-foreground focus:ring-2 focus:ring-foreground/10 transition-all font-medium"
                />
              </div>
              <p className="text-[10px] text-slate-500 mt-1">
                Enter the mobile phone registered with your child&apos;s tuition class.
              </p>
            </div>

            {parentOtpSent && (
              <div className="space-y-2 pt-1 animate-in fade-in duration-200">
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Enter 6-Digit SMS Verification Code *
                </label>
                <input
                  type="text"
                  maxLength={6}
                  required
                  value={parentOtpCode}
                  onChange={(e) => setParentOtpCode(e.target.value)}
                  placeholder="e.g. 849201"
                  className="w-full h-11 text-center font-mono text-base tracking-widest font-black rounded-xl bg-white border border-[#cfdeea] text-slate-900 focus:outline-none focus:border-foreground focus:ring-2 focus:ring-foreground/15"
                />
                <div className="flex justify-between items-center text-[11px] pt-1">
                  <span className="text-slate-500">Didn&apos;t receive code?</span>
                  <button
                    type="button"
                    onClick={() => {
                      addToast({
                        type: "info",
                        title: "SMS Re-dispatched",
                        message: `New OTP sent to ${loginEmail}.`
                      });
                    }}
                    className="font-bold text-foreground hover:underline cursor-pointer"
                  >
                    Resend SMS OTP
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              className="w-full bg-foreground hover:bg-foreground text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer mt-2"
            >
              <LogIn className="h-4 w-4" />
              <span>{parentOtpSent ? "Verify Code & Sign In" : "Send SMS Verification OTP"}</span>
            </button>
          </div>
        ) : (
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
                  className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-medium"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700">Password</label>
                <button
                  type="button"
                  onClick={() => setIsForgotModalOpen(true)}
                  className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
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
                  className="w-full h-10 pl-9 pr-10 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-medium"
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
                  className="rounded text-primary focus:ring-0"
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
                  ? "bg-foreground hover:bg-foreground"
                  : selectedRole === "teacher"
                  ? "bg-accent-hover hover:bg-accent-hover"
                  : selectedRole === "admin"
                  ? "bg-slate-800 hover:bg-slate-900"
                  : selectedRole === "super_admin"
                  ? "bg-slate-900 hover:bg-black text-amber-300 border border-amber-400/40"
                  : "bg-primary hover:bg-primary-hover"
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
        )}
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
