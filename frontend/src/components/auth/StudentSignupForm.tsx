"use client";

import React, { useEffect, useState } from "react";
import { User as UserIcon, Phone, Mail, Lock, UserPlus, GraduationCap, Loader2, Globe, MapPin, BookOpen, ShieldCheck, ArrowLeft, Eye, EyeOff } from "lucide-react";
import { api } from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { CheckEmailVerificationCard } from "./CheckEmailVerificationCard";
import { getTranslation } from "@/lib/i18n";
import { isValidPasswordPolicy } from "@/lib/utils";
import { CustomSelect } from "@/components/ui/custom-select";

const GRADE_OPTIONS = [
  "Grade 6",
  "Grade 7",
  "Grade 8",
  "Grade 9",
  "Grade 10",
  "Grade 11 (O/L)",
  "Grade 12 (A/L)",
  "Grade 13 (A/L)",
];

const GENDER_OPTIONS = [
  "Male",
  "Female",
];

const MEDIUM_OPTIONS = [
  "Tamil Medium",
  "English Medium",
  "Sinhala Medium",
];

const STREAM_OPTIONS = [
  "Physical Science (Maths)",
  "Biological Science",
  "Commerce",
  "Arts",
  "Engineering Technology",
  "Bio Systems Technology",
];

const DISTRICT_OPTIONS = [
  "Jaffna",
  "Colombo",
  "Kandy",
  "Batticaloa",
  "Vavuniya",
  "Kilinochchi",
  "Trincomalee",
  "Mannar",
  "Mullaitivu",
  "Gampaha",
  "Nuwara Eliya",
  "Ampara",
  "Puttalam",
  "Kurunegala",
  "Galle",
  "Matara",
  "Badulla",
  "Ratnapura",
  "Anuradhapura",
  "Polonnaruwa",
  "Kegalle",
  "Kalutara",
  "Matale",
  "Hambantota",
  "Monaragala",
];

interface StudentSignupFormProps {
  onSuccess: () => void;
  onRequiresLogin?: () => void;
}

export function StudentSignupForm({ onSuccess, onRequiresLogin }: StudentSignupFormProps) {
  const { addToast, registerUser, locale } = useApp();
  const authCopy = getTranslation(locale).auth;

  const [signupName, setSignupName] = useState("");
  const [selectedGrade, setSelectedGrade] = useState("");
  const [selectedGender, setSelectedGender] = useState("");
  const [selectedMedium, setSelectedMedium] = useState("Tamil Medium");
  const [selectedStream, setSelectedStream] = useState("");
  const [selectedDistrict, setSelectedDistrict] = useState("Jaffna");
  const [signupPhone, setSignupPhone] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupConfirmPassword, setSignupConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [step, setStep] = useState<"details" | "verify">("details");
  const [challengeToken, setChallengeToken] = useState(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    return (params.get("challengeToken") || params.get("token") || "").trim();
  });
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
  const [referralCode] = useState<string | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    const urlCode = new URLSearchParams(window.location.search).get("ref")?.trim();
    if (urlCode) {
      try { sessionStorage.setItem("lms_referral_code", urlCode); } catch { /* ignore */ }
      return urlCode;
    }
    try {
      return sessionStorage.getItem("lms_referral_code")?.trim() || undefined;
    } catch {
      return undefined;
    }
  });

  const isValidSriLankanPhone = (phone: string) => {
    const cleaned = phone.trim().replace(/[\s-]/g, "");
    return /^(?:0[1-9]\d{8}|\+94[1-9]\d{8})$/.test(cleaned);
  };

  const isValidEmailAddress = (email: string) => {
    return /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(email.trim());
  };

  const sendChallengeCode = async (): Promise<boolean> => {
    if (!isValidEmailAddress(signupEmail) || isSendingChallenge) {
      addToast({ type: "error", title: "Valid Email Required", message: "Enter your email address first to receive a verification code." });
      return false;
    }
    setIsSendingChallenge(true);
    try {
      const res = await api.auth.requestRegisterChallenge({ email: signupEmail.trim(), role: "STUDENT" });
      if (res.success) {
        setSecondsLeft(50);
        setChallengeToken("");
        addToast({ type: "success", title: "Verification Code Sent", message: `Check ${signupEmail.trim()} for your 6-digit verification code (expires in 50s).` });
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

  const isAdvancedLevel = selectedGrade === "Grade 12 (A/L)" || selectedGrade === "Grade 13 (A/L)";

  const phoneError =
    signupPhone.trim().length > 0 && !isValidSriLankanPhone(signupPhone)
      ? "Enter valid 10-digit SL number (e.g. 0771234567)"
      : "";

  const emailError =
    signupEmail.trim().length > 0 && !isValidEmailAddress(signupEmail)
      ? "Enter a valid email (e.g. name@gmail.com)"
      : "";

  const completeStudentRegistration = async (tokenToUse: string) => {
    setIsLoading(true);
    try {
      const nameParts = signupName.trim().split(/\s+/);
      const firstName = nameParts[0] || "Student";
      const lastName = nameParts.slice(1).join(" ");

      const res = await registerUser({
        role: "student",
        firstName,
        lastName,
        email: signupEmail.trim(),
        password: signupPassword,
        phoneNumber: signupPhone.trim(),
        gradeLevel: selectedGrade,
        section: isAdvancedLevel ? selectedStream : selectedMedium,
        gender: selectedGender,
        medium: selectedMedium,
        district: selectedDistrict,
        referralCode: referralCode,
        challengeToken: tokenToUse,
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
          message: res.message || "Could not complete student registration."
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

  const handleContinueToVerify = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isValidEmailAddress(signupEmail)) {
      addToast({
        type: "error",
        title: "Invalid Email Address",
        message: "Please enter a valid email address (e.g. student@gmail.com)."
      });
      return;
    }

    if (!isValidSriLankanPhone(signupPhone)) {
      addToast({
        type: "error",
        title: "Invalid Mobile Number",
        message: "Please enter a valid 10-digit Sri Lankan mobile number (e.g. 077 123 4567)."
      });
      return;
    }

    if (!isValidPasswordPolicy(signupPassword)) {
      addToast({
        type: "error",
        title: "Weak Password",
        message: authCopy.passwordPolicy
      });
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

    if (challengeToken.trim()) {
      await completeStudentRegistration(challengeToken.trim());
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
    await completeStudentRegistration(challengeToken.trim());
  };

  if (pendingVerificationEmail) {
    return (
      <CheckEmailVerificationCard
        email={pendingVerificationEmail}
        roleLabel="Student"
        mode="registration"
      />
    );
  }

  if (step === "verify") {
    return (
      <form onSubmit={handleCompleteRegistration} className="space-y-4 pt-2">
        <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2 text-center">
          <div className="mx-auto w-10 h-10 rounded-full bg-[#0d5c4d]/10 flex items-center justify-center text-[#0d5c4d]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <h4 className="text-sm font-black text-slate-800">Verify Your Email</h4>
          <p className="text-xs text-slate-600 leading-relaxed">
            We sent a 6-digit verification code to <span className="font-bold text-slate-800">{signupEmail.trim()}</span>. Enter it below to complete your student registration.
          </p>
          <p className={`text-xs font-bold ${secondsLeft > 0 ? "text-[#0d5c4d]" : "text-rose-600"}`}>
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
            className="w-full h-11 px-3 rounded-xl bg-white border border-slate-200 text-base text-center tracking-[0.4em] font-mono text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#0d5c4d] transition-all font-bold"
          />
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className={`w-full text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer bg-[#0d5c4d] hover:bg-[#083e34] ${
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
            className="text-[#0d5c4d] hover:underline font-bold disabled:opacity-50 cursor-pointer"
          >
            {isSendingChallenge ? "Sending..." : "Resend Code"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={handleContinueToVerify} className="space-y-3.5 pt-1">
      <div>
        <label className="text-xs font-bold text-slate-700 block mb-1">Student Full Name *</label>
        <div className="relative">
          <UserIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            required
            value={signupName}
            onChange={(e) => setSignupName(e.target.value)}
            placeholder="e.g. Alex Morgan"
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-primary transition-all font-medium"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">Enrolled Grade *</label>
          <div className="relative">
            <GraduationCap className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <CustomSelect
              required
              value={selectedGrade}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedGrade(val);
                if (val !== "Grade 12 (A/L)" && val !== "Grade 13 (A/L)") {
                  setSelectedStream("");
                } else if (!selectedStream) {
                  setSelectedStream("Physical Science (Maths)");
                }
              }}
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-primary transition-all font-medium appearance-none cursor-pointer"
            >
              <option value="" disabled>Select Grade</option>
              {GRADE_OPTIONS.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </CustomSelect>
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">Gender *</label>
          <div className="relative">
            <UserIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <CustomSelect
              required
              value={selectedGender}
              onChange={(e) => setSelectedGender(e.target.value)}
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-primary transition-all font-medium appearance-none cursor-pointer"
            >
              <option value="" disabled>Select Gender</option>
              {GENDER_OPTIONS.map((gender) => (
                <option key={gender} value={gender}>{gender}</option>
              ))}
            </CustomSelect>
          </div>
        </div>
      </div>

      {isAdvancedLevel && (
        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">A/L Subject Stream *</label>
          <div className="relative">
            <BookOpen className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <CustomSelect
              required
              value={selectedStream}
              onChange={(e) => setSelectedStream(e.target.value)}
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-primary transition-all font-medium appearance-none cursor-pointer"
            >
              {STREAM_OPTIONS.map((stream) => (
                <option key={stream} value={stream}>{stream}</option>
              ))}
            </CustomSelect>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">Medium of Study *</label>
          <div className="relative">
            <Globe className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <CustomSelect
              required
              value={selectedMedium}
              onChange={(e) => setSelectedMedium(e.target.value)}
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-primary transition-all font-medium appearance-none cursor-pointer"
            >
              {MEDIUM_OPTIONS.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </CustomSelect>
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">District / City *</label>
          <div className="relative">
            <MapPin className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <CustomSelect
              required
              value={selectedDistrict}
              onChange={(e) => setSelectedDistrict(e.target.value)}
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-primary transition-all font-medium appearance-none cursor-pointer"
            >
              {DISTRICT_OPTIONS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </CustomSelect>
          </div>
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
              placeholder="student@apex.edu"
              className={`w-full h-10 pl-9 pr-3 rounded-xl bg-white border text-xs text-slate-800 placeholder-slate-400 focus:outline-none transition-all font-medium ${emailError
                  ? "border-rose-400 focus:border-rose-500"
                  : "border-slate-200 focus:border-primary"
                }`}
            />
          </div>
          {emailError && (
            <p className="text-[10px] font-bold text-rose-600 mt-1">{emailError}</p>
          )}
        </div>
        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">Mobile No (WhatsApp) *</label>
          <div className="relative">
            <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="tel"
              required
              maxLength={15}
              value={signupPhone}
              onChange={(e) => setSignupPhone(e.target.value.replace(/[^0-9+\s-]/g, ""))}
              placeholder="077 123 4567"
              className={`w-full h-10 pl-9 pr-3 rounded-xl bg-white border text-xs text-slate-800 placeholder-slate-400 focus:outline-none transition-all font-medium ${phoneError
                  ? "border-rose-400 focus:border-rose-500"
                  : "border-slate-200 focus:border-primary"
                }`}
            />
          </div>
          {phoneError && (
            <p className="text-[10px] font-bold text-rose-600 mt-1">{phoneError}</p>
          )}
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
              className="w-full h-10 pl-9 pr-9 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-primary transition-all font-medium"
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
              className="w-full h-10 pl-9 pr-9 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-primary transition-all font-medium"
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
            className="rounded text-primary focus:ring-0"
          />
          <span>I agree to the LimaT Terms &amp; Privacy Policy</span>
        </label>
      </div>

      <button
        type="submit"
        disabled={isSendingChallenge || isLoading}
        className={`w-full text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer mt-1 bg-primary hover:bg-[#083e34] ${isSendingChallenge || isLoading ? "opacity-75 cursor-not-allowed" : ""
          }`}
      >
        {isSendingChallenge || isLoading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{isSendingChallenge ? "Sending Verification Code..." : "Registering Student Account..."}</span>
          </>
        ) : (
          <>
            <UserPlus className="h-4 w-4" />
            <span>Create Account &amp; Join as Student</span>
          </>
        )}
      </button>
    </form>
  );
}
