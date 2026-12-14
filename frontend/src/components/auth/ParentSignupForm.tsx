"use client";

import React, { useState } from "react";
import { Users, User as UserIcon, Phone, Mail, GraduationCap, Lock, UserPlus, Loader2, Eye, EyeOff } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { CheckEmailVerificationCard } from "./CheckEmailVerificationCard";
import { getTranslation } from "@/lib/i18n";
import { CustomSelect } from "@/components/ui/custom-select";
import { isValidPasswordPolicy } from "@/lib/utils";

interface ParentSignupFormProps {
  onSuccess: () => void;
}

export function ParentSignupForm({ onSuccess }: ParentSignupFormProps) {
  const { addToast, registerUser, locale } = useApp();
  const authCopy = getTranslation(locale).auth;

  const [parentTitle, setParentTitle] = useState("Mrs.");
  const [signupName, setSignupName] = useState("");
  const [parentRelation, setParentRelation] = useState("Mother");
  const [parentEmail, setParentEmail] = useState("");
  const [parentPhone, setParentPhone] = useState("");
  const [childName, setChildName] = useState("");
  const [childPhoneOrId, setChildPhoneOrId] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupConfirmPassword, setSignupConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [parentConsent, setParentConsent] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);

  const isValidEmailAddress = (email: string) => {
    return /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(email.trim());
  };

  const handleSubmit = async (e: React.FormEvent) => {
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

    if (!signupName.trim() || !parentEmail.trim() || !parentPhone.trim() || !childName.trim() || !childPhoneOrId.trim()) {
      addToast({
        type: "error",
        title: "Missing Required Details",
        message: "Please fill in Guardian Name, Email Address, Mobile Number, Student Full Name, and Student ID."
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

    setIsLoading(true);
    try {
      const cleanEmail = parentEmail.trim().toLowerCase();
      const res = await registerUser({
        role: "parent",
        firstName: `${parentTitle} ${signupName}`.trim(),
        email: cleanEmail,
        password: signupPassword,
        phoneNumber: parentPhone,
        childStudentId: childPhoneOrId,
      });

      if (res.success && res.requiresEmailVerification) {
        setPendingVerificationEmail(res.email || cleanEmail);
        addToast({
          type: "success",
          title: "Verify Your Email",
          message: res.message || `A verification link has been sent to ${cleanEmail}.`,
        });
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

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pt-1">
      <div className="space-y-4">
        {/* Step 1: Guardian Information */}
        <div className="space-y-3 pt-1">
          <p className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-foreground" />
            <span>1. Guardian Information</span>
          </p>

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
                  required
                  value={parentPhone}
                  onChange={(e) => setParentPhone(e.target.value)}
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

        {/* Step 2: Student Linking & Verification */}
        <div className="space-y-3 pt-3 border-t border-slate-100">
          <p className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <GraduationCap className="h-3.5 w-3.5 text-foreground" />
            <span>2. Student Linking &amp; Verification</span>
          </p>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Child&apos;s Full Name *</label>
            <div className="relative">
              <UserIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={childName}
                onChange={(e) => setChildName(e.target.value)}
                placeholder="e.g. Sathurjan Kaveen"
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-foreground font-medium"
              />
            </div>
          </div>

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

        {/* Step 3: Account Security */}
        <div className="space-y-3 pt-3 border-t border-slate-100">
          <p className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-foreground" />
            <span>3. Account Security</span>
          </p>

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
          disabled={isLoading}
          className={`w-full bg-foreground hover:bg-foreground text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer mt-2 ${isLoading ? "opacity-75 cursor-not-allowed" : ""
            }`}
        >
          {isLoading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Registering Guardian Profile...</span>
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
