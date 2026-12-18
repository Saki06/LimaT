"use client";

import React, { useEffect, useState } from "react";
import { User as UserIcon, Phone, Mail, Lock, UserPlus, Loader2, Eye, EyeOff, ShieldCheck, ArrowLeft } from "lucide-react";
import { api } from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { CheckEmailVerificationCard } from "./CheckEmailVerificationCard";
import { getTranslation } from "@/lib/i18n";
import { CustomSelect } from "@/components/ui/custom-select";
import { isValidPasswordPolicy } from "@/lib/utils";

interface ParentSignupFormProps {
  onSuccess: () => void;
  onRequiresLogin?: () => void;
}

export function ParentSignupForm({ onSuccess, onRequiresLogin }: ParentSignupFormProps) {
  const { addToast, registerUser, locale } = useApp();
  const authCopy = getTranslation(locale).auth;

  const [parentTitle, setParentTitle] = useState("Mrs.");
  const [signupName, setSignupName] = useState("");
  const [parentRelation, setParentRelation] = useState("Mother");
  const [parentEmail, setParentEmail] = useState("");
  const [parentPhone, setParentPhone] = useState("");
  const [childPhoneOrId, setChildPhoneOrId] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupConfirmPassword, setSignupConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [parentConsent, setParentConsent] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [step, setStep] = useState<"details" | "verify">("details");
  const [challengeToken, setChallengeToken] = useState("");
  const [isSendingChallenge, setIsSendingChallenge] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(50);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);

  useEffect(() => {
    if (step !== "verify" || secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step, secondsLeft]);

  const isValidEmailAddress = (email: string) => {
    return /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(email.trim());
  };

  const isValidMobileNumber = (phone: string) => {
    const compact = phone.replace(/[\s()-]/g, "");
    // Accept Sri Lankan local (07XXXXXXXX / 0XXXXXXXXX, 10 digits) or international (+947XXXXXXXX / +[country][number], 9-15 digits)
    return /^(?:0\d{9}|\+[1-9]\d{8,14})$/.test(compact);
  };

  const sendChallengeCode = async (): Promise<boolean> => {
    if (!isValidEmailAddress(parentEmail) || isSendingChallenge) {
      addToast({ type: "error", title: "Valid Email Required", message: "Enter your email first to receive a verification code." });
      return false;
    }
    setIsSendingChallenge(true);
    try {
      const res = await api.auth.requestRegisterChallenge({
        email: parentEmail.trim(),
        role: "PARENT",
        studentIdNo: childPhoneOrId.trim().toUpperCase(),
      });
      if (res.success) {
        setSecondsLeft(50);
        setChallengeToken("");
        addToast({ type: "success", title: "Verification Code Sent", message: `Check ${parentEmail.trim()} for your 6-digit verification code (expires in 50s).` });
        return true;
      }
      addToast({ type: "error", title: "Could Not Send Code", message: res.message });
      return false;
    } catch (err: unknown) {
      addToast({ type: "error", title: "Connection Error", message: err instanceof Error ? err.message : "Could not send verification email." });
      return false;
    } finally {
      setIsSendingChallenge(false);
    }
  };

  const handleContinueToVerify = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isValidPasswordPolicy(signupPassword)) {
      addToast({ type: "error", title: "Weak Password", message: authCopy.passwordPolicy });
      return;
    }

    if (signupPassword !== signupConfirmPassword) {
      addToast({
        type: "error",
        title: "Password Mismatch",
        message: "The passwords entered do not match. Please re-enter."
      });
      return;
    }

    if (!signupName.trim() || !parentEmail.trim() || !parentPhone.trim() || !childPhoneOrId.trim()) {
      addToast({
        type: "error",
        title: "Missing Required Details",
        message: "Please fill in Guardian Name, Email Address, Mobile Number, and Student ID."
      });
      return;
    }

    if (!isValidMobileNumber(parentPhone)) {
      addToast({
        type: "error",
        title: "Invalid Mobile Number",
        message: "Please enter a valid mobile number (e.g. 077 123 4567 or +94 77 123 4567)."
      });
      return;
    }

    if (!isValidEmailAddress(parentEmail)) {
      addToast({
        type: "error",
        title: "Invalid Email Address",
        message: "Please enter a valid email address (e.g. parent@gmail.com)."
      });
      return;
    }

    if (!parentConsent) {
      addToast({
        type: "error",
        title: "Guardian Verification Required",
        message: "Please confirm that you are the legal parent or guardian to monitor tuition records."
      });
      return;
    }

    const sent = await sendChallengeCode();
    if (sent) {
      setStep("verify");
    }
  };

  const handleCompleteRegistration = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!challengeToken.trim()) {
      addToast({
        type: "error",
        title: "Verification Token Required",
        message: "Please paste the verification token sent to your email.",
      });
      return;
    }

    setIsLoading(true);
    try {
      const cleanEmail = parentEmail.trim().toLowerCase();
      const nameTokens = signupName.trim().split(/\s+/).filter(Boolean);
      const resolvedFirstName =
        nameTokens.length >= 2
          ? `${parentTitle} ${nameTokens[0]}`.trim()
          : parentTitle.trim();
      const resolvedLastName =
        nameTokens.length >= 2
          ? nameTokens.slice(1).join(" ")
          : (nameTokens[0] || "Guardian");
      const res = await registerUser({
        role: "parent",
        firstName: resolvedFirstName,
        lastName: resolvedLastName,
        email: cleanEmail,
        password: signupPassword,
        phoneNumber: parentPhone,
        childStudentId: childPhoneOrId,
        challengeToken: challengeToken.trim(),
      });

      if (res.success && res.requiresEmailVerification) {
        setPendingVerificationEmail(res.email || cleanEmail);
        addToast({
          type: "success",
          title: "Verify Your Email",
          message: res.message || `A verification link has been sent to ${cleanEmail}.`,
        });
      } else if (res.success && res.requiresLogin) {
        onRequiresLogin?.();
      } else if (res.success) {
        onSuccess();
      } else {
        if (res.requiresEmailVerification) {
          setPendingVerificationEmail(res.email || cleanEmail);
        }
        addToast({
          type: "error",
          title: "Registration Failed",
          message: res.message || "Could not complete guardian registration."
        });
      }
    } catch (err: unknown) {
      addToast({
        type: "error",
        title: "Connection Error",
        message: err instanceof Error ? err.message : "Could not reach registration server."
      });
    } finally {
      setIsLoading(false);
    }
  };

  if (pendingVerificationEmail) {
    return (
      <CheckEmailVerificationCard
        email={pendingVerificationEmail}
        roleLabel="Guardian"
        mode="registration"
      />
    );
  }

  if (step === "verify") {
    return (
      <form onSubmit={handleCompleteRegistration} className="space-y-4 pt-2">
        <div className="p-4 rounded-xl bg-sky-50/70 border border-sky-200 space-y-2 text-center">
          <div className="mx-auto w-10 h-10 rounded-full bg-[#1e3a5f]/10 flex items-center justify-center text-[#1e3a5f]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <h4 className="text-sm font-black text-slate-800">Verify Your Email</h4>
          <p className="text-xs text-slate-600 leading-relaxed">
            We sent a 6-digit verification code to <span className="font-bold text-slate-800">{parentEmail.trim()}</span>. Enter it below to complete your guardian registration.
          </p>
          <p className={`text-xs font-bold ${secondsLeft > 0 ? "text-[#1e3a5f]" : "text-rose-600"}`}>
            {secondsLeft > 0 ? `Code expires in ${secondsLeft}s` : "Code expired — click Resend Code to get a new one."}
          </p>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">6-Digit Verification Code *</label>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            autoFocus
            value={challengeToken}
            onChange={(e) => setChallengeToken(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="Enter 6-digit code"
            className="w-full h-11 px-3 rounded-xl bg-white border border-slate-200 text-base text-center tracking-[0.4em] font-mono text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#1e3a5f] transition-all font-bold"
          />
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className={`w-full bg-[#1e3a5f] hover:bg-[#152a45] text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer ${
            isLoading ? "opacity-75 cursor-not-allowed" : ""
          }`}
        >
          {isLoading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Completing Registration...</span>
            </>
          ) : (
            <>
              <UserPlus className="h-4 w-4" />
              <span>Verify &amp; Complete Registration</span>
            </>
          )}
        </button>

        <div className="flex items-center justify-between pt-1 text-xs">
          <button
            type="button"
            onClick={() => setStep("details")}
            className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 font-semibold cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Edit Details</span>
          </button>
          <button
            type="button"
            onClick={sendChallengeCode}
            disabled={isSendingChallenge}
            className="text-[#1e3a5f] hover:underline font-bold disabled:opacity-50 cursor-pointer"
          >
            {isSendingChallenge ? "Sending..." : "Resend Code"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={handleContinueToVerify} className="space-y-4 pt-1">
      <div className="space-y-4">
        <div className="space-y-3 pt-1">
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Guardian Full Name *</label>
            <div className="flex gap-2">
              <CustomSelect
                value={parentTitle}
                onChange={(e) => setParentTitle(e.target.value)}
                containerClassName="w-24 shrink-0"
                className="w-24 h-10 px-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 font-bold focus:outline-none focus:border-foreground cursor-pointer shrink-0"
              >
                <option value="Mrs.">Mrs.</option>
                <option value="Mr.">Mr.</option>
                <option value="Dr.">Dr.</option>
                <option value="Rev.">Rev.</option>
              </CustomSelect>
              <div className="relative flex-1 min-w-0">
                <UserIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                  placeholder="e.g. Priyadarshani Kulatunga"
                  className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-foreground focus:ring-2 focus:ring-foreground/10 transition-all font-medium"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Relationship *</label>
              <CustomSelect
                value={parentRelation}
                onChange={(e) => setParentRelation(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 font-medium focus:outline-none focus:border-foreground cursor-pointer"
              >
                <option value="Mother">Mother</option>
                <option value="Father">Father</option>
                <option value="Legal Guardian">Legal Guardian</option>
                <option value="Grandparent">Grandparent</option>
              </CustomSelect>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Mobile No (WhatsApp) *</label>
              <div className="relative">
                <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  inputMode="tel"
                  required
                  maxLength={16}
                  value={parentPhone}
                  onChange={(e) => setParentPhone(e.target.value.replace(/[^0-9+\s()-]/g, ""))}
                  placeholder="e.g. 077 123 4567"
                  className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-foreground focus:ring-2 focus:ring-foreground/10 transition-all font-medium"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Guardian Email Address *</label>
            <div className="relative">
              <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={parentEmail}
                onChange={(e) => setParentEmail(e.target.value)}
                placeholder="e.g. parent@gmail.com"
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-foreground focus:ring-2 focus:ring-foreground/10 transition-all font-medium"
              />
            </div>
          </div>
        </div>

        <div className="space-y-3 pt-3 border-t border-slate-100">
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Student ID *</label>
            <div className="relative">
              <UserIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={childPhoneOrId}
                onChange={(e) => setChildPhoneOrId(e.target.value)}
                placeholder="e.g. STU-2026-042"
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 font-mono placeholder-slate-400 focus:outline-none focus:border-foreground font-medium"
              />
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Enter the exact Student ID shown in your child&apos;s Student Portal profile.
            </p>
          </div>
        </div>

        <div className="space-y-3 pt-3 border-t border-slate-100">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Create Password *</label>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? "text" : "password"}
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  required
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  placeholder="Min. 8 chars (A-z, 0-9)"
                  className="w-full h-10 pl-9 pr-9 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-foreground font-medium"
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

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Confirm Password *</label>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? "text" : "password"}
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  required
                  value={signupConfirmPassword}
                  onChange={(e) => setSignupConfirmPassword(e.target.value)}
                  placeholder={authCopy.confirmPassword}
                  className="w-full h-10 pl-9 pr-9 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-foreground font-medium"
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
          </div>

          <div className="pt-1 text-xs">
            <label className="flex items-start gap-2 cursor-pointer text-slate-600 font-medium select-none">
              <input
                type="checkbox"
                checked={parentConsent}
                onChange={(e) => setParentConsent(e.target.checked)}
                className="rounded text-foreground focus:ring-0 mt-0.5"
              />
              <span className="text-[11px] leading-relaxed">
                I verify that I am the legal parent or guardian to monitor tuition fee receipts and attendance.
              </span>
            </label>
          </div>
        </div>

        <button
          type="submit"
          disabled={isSendingChallenge}
          className={`w-full bg-[#1e3a5f] hover:bg-[#152a45] text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer mt-2 ${isSendingChallenge ? "opacity-75 cursor-not-allowed" : ""
            }`}
        >
          {isSendingChallenge ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Sending Verification Code...</span>
            </>
          ) : (
            <>
              <UserPlus className="h-4 w-4" />
              <span>Complete Parent Registration &amp; Link Student</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}
