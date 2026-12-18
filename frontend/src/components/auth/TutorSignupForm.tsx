"use client";

import React, { useEffect, useState } from "react";
import { User as UserIcon, Phone, Mail, Lock, Sparkles, BookOpen, Loader2, ShieldCheck, ArrowLeft, Eye, EyeOff } from "lucide-react";
import { api } from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { CheckEmailVerificationCard } from "./CheckEmailVerificationCard";
import { getTranslation } from "@/lib/i18n";
import { isValidPasswordPolicy } from "@/lib/utils";
import { CustomSelect } from "@/components/ui/custom-select";

interface TutorSignupFormProps {
  onSuccess: () => void;
  onRequiresLogin?: () => void;
}

export function TutorSignupForm({ onSuccess, onRequiresLogin }: TutorSignupFormProps) {
  const { addToast, registerUser, locale } = useApp();
  const authCopy = getTranslation(locale).auth;

  const [signupName, setSignupName] = useState("");
  const [signupPhone, setSignupPhone] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [subjectSpecialization, setSubjectSpecialization] = useState("Combined Mathematics");
  const [teachingMedium, setTeachingMedium] = useState("Tamil & English");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupConfirmPassword, setSignupConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(true);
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

  const sendChallengeCode = async (): Promise<boolean> => {
    if (!signupEmail.trim() || isSendingChallenge) return false;
    setIsSendingChallenge(true);
    try {
      const res = await api.auth.requestTutorOnboardChallenge(signupEmail.trim());
      if (res.success) {
        setSecondsLeft(50);
        setChallengeToken("");
        addToast({
          type: "success",
          title: "Verification Code Sent",
          message: `Check ${signupEmail.trim()} for your 6-digit verification code (expires in 50s).`,
        });
        return true;
      }
      addToast({ type: "error", title: "Could Not Send Code", message: res.message });
      return false;
    } catch (err: unknown) {
      addToast({
        type: "error",
        title: "Connection Error",
        message: err instanceof Error ? err.message : "Could not send verification email.",
      });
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

    if (signupPassword && signupConfirmPassword && signupPassword !== signupConfirmPassword) {
      addToast({
        type: "error",
        title: "Password Mismatch",
        message: "The passwords entered do not match. Please re-enter.",
      });
      return;
    }

    if (!agreeTerms) {
      addToast({
        type: "error",
        title: "Terms Required",
        message: "Please agree to the LimaT Terms & Privacy Policy to continue.",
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
      const nameParts = signupName.trim().split(/\s+/);
      const firstName = nameParts[0] || "Educator";
      const lastName = nameParts.slice(1).join(" ");

      const res = await registerUser({
        role: "teacher",
        firstName,
        lastName,
        email: signupEmail.trim(),
        password: signupPassword,
        phoneNumber: signupPhone.trim(),
        specialization: subjectSpecialization,
        medium: teachingMedium,
        challengeToken: challengeToken.trim(),
      });

      if (res.success && res.requiresEmailVerification) {
        setPendingVerificationEmail(res.email || signupEmail.trim());
        addToast({
          type: "success",
          title: "Verify Your Email",
          message: res.message || `A verification link has been sent to ${signupEmail.trim()}.`,
        });
      } else if (res.success && res.requiresLogin) {
        onRequiresLogin?.();
      } else if (res.success) {
        onSuccess();
      } else {
        if (res.requiresEmailVerification) {
          setPendingVerificationEmail(res.email || signupEmail.trim());
        }
        addToast({
          type: "error",
          title: "Registration Failed",
          message: res.message || "Could not complete tutor registration.",
        });
      }
    } catch (err: unknown) {
      addToast({
        type: "error",
        title: "Connection Error",
        message: err instanceof Error ? err.message : "Could not complete tutor registration.",
      });
    } finally {
      setIsLoading(false);
    }
  };

  if (pendingVerificationEmail) {
    return (
      <CheckEmailVerificationCard
        email={pendingVerificationEmail}
        roleLabel="Tutor"
        mode="registration"
      />
    );
  }

  if (step === "verify") {
    return (
      <form onSubmit={handleCompleteRegistration} className="space-y-4 pt-2">
        <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2 text-center">
          <div className="mx-auto w-10 h-10 rounded-full bg-[#b47a16]/10 flex items-center justify-center text-[#b47a16]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <h4 className="text-sm font-black text-slate-800">Verify Your Email</h4>
          <p className="text-xs text-slate-600 leading-relaxed">
            We sent a 6-digit verification code to <span className="font-bold text-slate-800">{signupEmail.trim()}</span>. Enter it below to complete your tutor registration.
          </p>
          <p className={`text-xs font-bold ${secondsLeft > 0 ? "text-[#b47a16]" : "text-rose-600"}`}>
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
            className="w-full h-11 px-3 rounded-xl bg-white border border-slate-200 text-base text-center tracking-[0.4em] font-mono text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#b47a16] transition-all font-bold"
          />
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className={`w-full text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer bg-[#b47a16] hover:bg-[#96640f] ${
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
              <Sparkles className="h-4 w-4" />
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
            className="text-[#b47a16] hover:underline font-bold disabled:opacity-50 cursor-pointer"
          >
            {isSendingChallenge ? "Sending..." : "Resend Code"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={handleContinueToVerify} className="space-y-4 pt-1">
      <div>
        <label className="text-xs font-bold text-slate-700 block mb-1">Tutor / Educator Full Name *</label>
        <div className="relative">
          <UserIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            required
            value={signupName}
            onChange={(e) => setSignupName(e.target.value)}
            placeholder="e.g. Dr. K. Arulnesan / Eng. Thanushan"
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-accent-hover transition-all font-medium"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">Email Address *</label>
          <div className="relative">
            <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="email"
              required
              value={signupEmail}
              onChange={(e) => setSignupEmail(e.target.value)}
              placeholder="tutor@soloclass.lk"
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-accent-hover transition-all font-medium"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">Contact Phone (Optional)</label>
          <div className="relative">
            <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="tel"
              value={signupPhone}
              onChange={(e) => setSignupPhone(e.target.value)}
              placeholder="077 987 6543"
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-accent-hover transition-all font-medium"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">Primary Subject Specialization</label>
          <div className="relative">
            <BookOpen className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <CustomSelect
              value={subjectSpecialization}
              onChange={(e) => setSubjectSpecialization(e.target.value)}
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-accent-hover transition-all font-medium appearance-none cursor-pointer"
            >
              <option value="Combined Mathematics">Combined Mathematics</option>
              <option value="Advanced Physics">Advanced Level Physics</option>
              <option value="Chemistry">Chemistry</option>
              <option value="Biology">Biology</option>
              <option value="Information Technology">Information &amp; Tech (ICT)</option>
              <option value="Commerce & Accounting">Commerce &amp; Accounting</option>
              <option value="English Literature">English &amp; General Literature</option>
            </CustomSelect>
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">Teaching Medium</label>
          <CustomSelect
            value={teachingMedium}
            onChange={(e) => setTeachingMedium(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-accent-hover transition-all font-medium appearance-none cursor-pointer"
          >
            <option value="Tamil Medium">Tamil Medium (தமிழ்)</option>
            <option value="English Medium">English Medium</option>
            <option value="Tamil & English">Bilingual (Tamil &amp; English)</option>
            <option value="Sinhala Medium">Sinhala Medium</option>
          </CustomSelect>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              className="w-full h-10 pl-9 pr-9 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#b47a16] transition-all font-medium"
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
              type={showConfirmPassword ? "text" : "password"}
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              required
              value={signupConfirmPassword}
              onChange={(e) => setSignupConfirmPassword(e.target.value)}
              placeholder={authCopy.confirmPassword}
              className="w-full h-10 pl-9 pr-9 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#b47a16] transition-all font-medium"
            />
            <button
              type="button"
              aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
              className="p-1 rounded-md text-slate-400 hover:text-slate-600 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      <div className="pt-0.5 text-xs">
        <label className="flex items-center gap-2 cursor-pointer text-slate-600 font-medium select-none">
          <input
            type="checkbox"
            checked={agreeTerms}
            onChange={(e) => setAgreeTerms(e.target.checked)}
            className="rounded text-accent-hover focus:ring-0"
          />
          <span>I agree to the LimaT Educator Terms &amp; Privacy Policy</span>
        </label>
      </div>

      <button
        type="submit"
        disabled={isSendingChallenge}
        className={`w-full text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer mt-1 bg-[#b47a16] hover:bg-[#96640f] ${
          isSendingChallenge ? "opacity-75 cursor-not-allowed" : ""
        }`}
      >
        {isSendingChallenge ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Sending Verification Code...</span>
          </>
        ) : (
          <>
            <Sparkles className="h-4 w-4" />
            <span>Register &amp; Launch Teacher Portal</span>
          </>
        )}
      </button>
    </form>
  );
}
