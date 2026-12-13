"use client";

import React, { useState } from "react";
import { User as UserIcon, Phone, Mail, Lock, Sparkles, BookOpen, Loader2 } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { CheckEmailVerificationCard } from "./CheckEmailVerificationCard";
import { getTranslation } from "@/lib/i18n";
import { isValidPasswordPolicy } from "@/lib/utils";
import { CustomSelect } from "@/components/ui/custom-select";

interface TutorSignupFormProps {
  onSuccess: () => void;
}

export function TutorSignupForm({ onSuccess }: TutorSignupFormProps) {
  const { addToast, registerUser, locale } = useApp();
  const authCopy = getTranslation(locale).auth;

  const [signupName, setSignupName] = useState("");
  const [signupPhone, setSignupPhone] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [subjectSpecialization, setSubjectSpecialization] = useState("Combined Mathematics");
  const [teachingMedium, setTeachingMedium] = useState("Tamil & English");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupConfirmPassword, setSignupConfirmPassword] = useState("");
  const [agreeTerms, setAgreeTerms] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isValidPasswordPolicy(signupPassword)) {
      addToast({ type: "error", title: "Weak Password", message: authCopy.passwordPolicy });
      return;
    }

    if (signupPassword && signupConfirmPassword && signupPassword !== signupConfirmPassword) {
      addToast({
        type: "error",
        title: "Password Mismatch",
        message: "The passwords entered do not match. Please re-enter."
      });
      return;
    }

    if (!agreeTerms) {
      addToast({
        type: "error",
        title: "Terms Required",
        message: "Please agree to the LimaT Terms & Privacy Policy to continue."
      });
      return;
    }

    setIsLoading(true);
    try {
      const nameParts = signupName.trim().split(" ");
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
      });

      if (res.success && res.requiresEmailVerification) {
        setPendingVerificationEmail(res.email || signupEmail.trim());
        addToast({
          type: "success",
          title: "Verify Your Email",
          message: res.message || `A verification link has been sent to ${signupEmail.trim()}.`,
        });
      } else if (res.success) {
        onSuccess();
      } else {
        if (res.requiresEmailVerification) {
          setPendingVerificationEmail(res.email || signupEmail.trim());
        }
        addToast({
          type: "error",
          title: "Registration Failed",
          message: res.message || "Could not complete tutor registration."
        });
      }
    } catch (err: unknown) {
      addToast({
        type: "error",
        title: "Connection Error",
        message: err instanceof Error ? err.message : "Could not complete tutor registration."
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

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pt-1">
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
              type="password"
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
              required
              value={signupPassword}
              onChange={(e) => setSignupPassword(e.target.value)}
                  placeholder="Min. 8 chars (A-z, 0-9)"
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-accent-hover transition-all font-medium"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">Confirm Password *</label>
          <div className="relative">
            <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="password"
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
              required
              value={signupConfirmPassword}
              onChange={(e) => setSignupConfirmPassword(e.target.value)}
                  placeholder={authCopy.confirmPassword}
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-accent-hover transition-all font-medium"
            />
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
        disabled={isLoading}
        className={`w-full text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer mt-1 bg-accent-hover hover:bg-accent-hover ${
          isLoading ? "opacity-75 cursor-not-allowed" : ""
        }`}
      >
        {isLoading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Launching Teacher Portal...</span>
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
