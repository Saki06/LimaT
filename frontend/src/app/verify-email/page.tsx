"use client";

import React, { Suspense, useState, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Image from "next/image";
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  Mail,
  ArrowRight,
  RefreshCw,
  Loader2,
  Lock,
} from "lucide-react";
import { api } from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { ToastContainer } from "@/components/ui/toast";

type VerificationUiState =
  | "ready"
  | "loading"
  | "success"
  | "expired"
  | "used"
  | "invalid";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { completeVerifiedSession, addToast } = useApp();

  const rawToken = (searchParams.get("token") || "").trim();
  const isTokenSyntacticallyValid = /^[a-fA-F0-9]{64}$/.test(rawToken);

  const [uiState, setUiState] = useState<VerificationUiState>(
    isTokenSyntacticallyValid ? "ready" : "invalid"
  );
  const [statusMessage, setStatusMessage] = useState<string>(
    isTokenSyntacticallyValid
      ? "Click the button below to confirm your email address and activate your Newtoz LMS account."
      : "The verification link is missing or malformed. Please use the exact link from your email or request a new one below."
  );
  const [autoLoginCompleted, setAutoLoginCompleted] = useState(false);
  const [verifiedRolePortal, setVerifiedRolePortal] = useState<string>("student");

  // Resend form state
  const [resendEmail, setResendEmail] = useState<string>("");
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState<number>(0);
  const [resendNotice, setResendNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      setUiState(isTokenSyntacticallyValid ? "ready" : "invalid");
      setStatusMessage(
        isTokenSyntacticallyValid
          ? "Click the button below to confirm your email address and activate your Newtoz LMS account."
          : "The verification link is missing or malformed. Please use the exact link from your email or request a new one below."
      );
    });
    return () => {
      cancelled = true;
    };
  }, [rawToken, isTokenSyntacticallyValid]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  /**
   * Explicit user action required: only consumes the single-use token when the user
   * clicks "Confirm & Verify Email" (never on automatic page load or GET prefetch).
   */
  const handleConfirmVerify = async () => {
    if (!isTokenSyntacticallyValid || uiState === "loading") return;

    setUiState("loading");
    setStatusMessage("Verifying your secure single-use token...");

    try {
      const res = await api.auth.verifyEmail(rawToken);

      if (res.success && res.verified) {
        setUiState("success");
        setStatusMessage(
          res.message || "Your email address has been verified successfully!"
        );

        if (res.autoLogin && res.token && res.user) {
          const mappedRole = completeVerifiedSession(res.token, res.user);
          setAutoLoginCompleted(true);
          setVerifiedRolePortal(mappedRole);
          addToast({
            type: "success",
            title: "Email Verified",
            message: `Welcome to Newtoz LMS, ${res.user.firstName || "Learner"}!`,
          });

          setTimeout(() => {
            router.push(`/?portal=${mappedRole}&view=dashboard`);
          }, 1500);
        } else {
          setAutoLoginCompleted(false);
          addToast({
            type: "info",
            title: "Email Verified",
            message:
              res.message ||
              "Your email is verified. Please sign in once your account is active.",
          });
        }
        return;
      }

      if (res.email) {
        setResendEmail(res.email);
      }

      if (res.code === "TOKEN_EXPIRED") {
        setUiState("expired");
        setStatusMessage(
          res.message ||
            "This verification link has expired (links are valid for 15 minutes). Request a new verification link below."
        );
      } else if (res.code === "TOKEN_ALREADY_USED") {
        setUiState("used");
        setStatusMessage(
          res.message ||
            "This verification link has already been used. Your email is verified and you can sign in."
        );
      } else {
        setUiState("invalid");
        setStatusMessage(
          res.message ||
            "This verification link is invalid or has been replaced by a newer link."
        );
      }
    } catch (err: unknown) {
      setUiState("invalid");
      setStatusMessage(
        err instanceof Error
          ? err.message
          : "Unable to connect to the verification server. Please try again."
      );
    }
  };

  const handleResendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isResending || cooldown > 0 || !resendEmail.trim()) return;

    setIsResending(true);
    setResendNotice(null);

    try {
      const res = await api.auth.resendVerification(resendEmail.trim());
      if (res.success) {
        setCooldown(60);
        setResendNotice({
          type: "success",
          text:
            res.message ||
            "If an unverified account exists for this email address, a new verification link has been sent.",
        });
      } else {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setCooldown(res.retryAfterSeconds);
        }
        setResendNotice({
          type: "error",
          text:
            res.message ||
            "Please wait before requesting another verification email.",
        });
      }
    } catch (err: unknown) {
      setResendNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to request a new verification email.",
      });
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-gradient-to-b from-primary-soft via-background to-white flex flex-col justify-between p-4 sm:p-6">
      {/* Top Brand Header */}
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between py-2">
        <button
          type="button"
          onClick={() => router.push("/")}
          className="flex items-center gap-2.5 cursor-pointer group"
        >
          <div className="relative h-10 w-10 rounded-xl bg-gradient-to-tr from-cyan-400 via-emerald-300 to-amber-300 p-0.5 shadow-xs ring-1 ring-emerald-500/20">
            <Image
              src="/images/tozy_icon.jpg"
              alt="Newtoz LMS"
              width={40}
              height={40}
              unoptimized
              className="w-full h-full object-cover rounded-[10px] bg-white"
            />
          </div>
          <div className="text-left">
            <span className="font-black text-lg text-foreground tracking-tight block leading-none">
              Newtoz
            </span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
              Cloud Learning Platform
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => router.push("/")}
          className="text-xs font-bold text-primary hover:text-foreground px-3.5 py-2 rounded-xl bg-white border border-primary-soft-border shadow-2xs transition-all cursor-pointer"
        >
          Return to Portal Gateway
        </button>
      </header>

      {/* Main Verification Card */}
      <main className="flex-1 flex items-center justify-center py-8">
        <div className="w-full max-w-md rounded-3xl bg-white border border-primary-soft shadow-xl overflow-hidden">
          {/* Top Emerald/Gold Accent Bar */}
          <div className="h-2 w-full bg-gradient-to-r from-primary via-primary to-accent" />

          <div className="p-6 sm:p-8 space-y-6 text-center">
            {/* READY STATE (Explicit Confirmation Button) */}
            {uiState === "ready" && (
              <>
                <div className="mx-auto h-16 w-16 rounded-2xl bg-primary text-white flex items-center justify-center shadow-md ring-4 ring-primary-soft">
                  <ShieldCheck className="h-8 w-8 text-accent" />
                </div>

                <div className="space-y-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-soft border border-primary-soft-border text-[11px] font-extrabold text-primary uppercase tracking-wider">
                    Single-Use Security Link
                  </span>
                  <h1 className="text-xl sm:text-2xl font-black text-foreground">
                    Verify Your Email Address
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {statusMessage}
                  </p>
                </div>

                <div className="rounded-2xl bg-background border border-slate-200/80 p-3.5 text-left space-y-1.5 text-xs text-slate-600">
                  <p className="font-bold text-foreground flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 text-primary" />
                    <span>Why confirm manually?</span>
                  </p>
                  <p className="leading-relaxed">
                    Requiring your explicit confirmation prevents automated email scanners from consuming your single-use verification link before you open it.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleConfirmVerify}
                  className="w-full h-12 rounded-2xl bg-primary hover:bg-primary-hover text-white font-black text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="h-4.5 w-4.5 text-accent" />
                  <span>Confirm &amp; Verify Email</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </>
            )}

            {/* LOADING STATE */}
            {uiState === "loading" && (
              <div className="py-6 space-y-4">
                <div className="mx-auto h-16 w-16 rounded-2xl bg-primary-soft text-primary flex items-center justify-center">
                  <Loader2 className="h-8 w-8 animate-spin" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-xl font-black text-foreground">
                    Verifying Your Email...
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500">
                    {statusMessage}
                  </p>
                </div>
              </div>
            )}

            {/* SUCCESS STATE */}
            {uiState === "success" && (
              <>
                <div className="mx-auto h-16 w-16 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md ring-4 ring-emerald-50">
                  <CheckCircle2 className="h-8 w-8" />
                </div>

                <div className="space-y-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-extrabold text-emerald-700 uppercase tracking-wider">
                    Verification Complete
                  </span>
                  <h2 className="text-xl sm:text-2xl font-black text-foreground">
                    Email Verified Successfully!
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {statusMessage}
                  </p>
                </div>

                {autoLoginCompleted ? (
                  <div className="space-y-3">
                    <div className="p-3 rounded-xl bg-primary-soft border border-primary-soft-border text-xs font-bold text-primary flex items-center justify-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Redirecting you to your learning portal...</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        router.push(`/?portal=${verifiedRolePortal}&view=dashboard`)
                      }
                      className="w-full h-11 rounded-2xl bg-primary hover:bg-primary-hover text-white font-black text-xs sm:text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>Enter Portal Now</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => router.push("/")}
                    className="w-full h-11 rounded-2xl bg-primary hover:bg-primary-hover text-white font-black text-xs sm:text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Proceed to Sign In</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </>
            )}

            {/* ALREADY USED STATE */}
            {uiState === "used" && (
              <>
                <div className="mx-auto h-16 w-16 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-md ring-4 ring-amber-50">
                  <AlertTriangle className="h-8 w-8" />
                </div>

                <div className="space-y-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-[11px] font-extrabold text-amber-800 uppercase tracking-wider">
                    Link Already Used
                  </span>
                  <h2 className="text-xl sm:text-2xl font-black text-foreground">
                    Verification Link Already Used
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {statusMessage}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => router.push("/")}
                  className="w-full h-11 rounded-2xl bg-primary hover:bg-primary-hover text-white font-black text-xs sm:text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Go to Sign In</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </>
            )}

            {/* EXPIRED OR INVALID STATE + RESEND FORM */}
            {(uiState === "expired" || uiState === "invalid") && (
              <>
                <div
                  className={`mx-auto h-16 w-16 rounded-2xl flex items-center justify-center shadow-md ring-4 ${
                    uiState === "expired"
                      ? "bg-amber-500 text-white ring-amber-50"
                      : "bg-rose-600 text-white ring-rose-50"
                  }`}
                >
                  {uiState === "expired" ? (
                    <Clock className="h-8 w-8" />
                  ) : (
                    <XCircle className="h-8 w-8" />
                  )}
                </div>

                <div className="space-y-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider border ${
                      uiState === "expired"
                        ? "bg-amber-50 border-amber-200 text-amber-800"
                        : "bg-rose-50 border-rose-200 text-rose-700"
                    }`}
                  >
                    {uiState === "expired" ? "Link Expired (15m Limit)" : "Invalid Verification Link"}
                  </span>
                  <h2 className="text-xl sm:text-2xl font-black text-foreground">
                    {uiState === "expired"
                      ? "Verification Link Expired"
                      : "Unable to Verify Link"}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {statusMessage}
                  </p>
                </div>

                {/* Resend Verification Form */}
                <form
                  onSubmit={handleResendSubmit}
                  className="pt-2 border-t border-slate-100 space-y-3 text-left"
                >
                  <label className="block text-xs font-bold text-slate-700">
                    Request a New Verification Link
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={resendEmail}
                      onChange={(e) => setResendEmail(e.target.value)}
                      placeholder="Enter your registered email address"
                      className="w-full h-10 pl-10 pr-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-primary font-medium"
                    />
                  </div>

                  {resendNotice && (
                    <div
                      className={`p-2.5 rounded-xl text-xs font-semibold border ${
                        resendNotice.type === "success"
                          ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                          : "bg-amber-50 border-amber-200 text-amber-800"
                      }`}
                    >
                      {resendNotice.text}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isResending || cooldown > 0 || !resendEmail.trim()}
                    className="w-full h-10 rounded-xl bg-primary hover:bg-primary-hover disabled:bg-slate-200 disabled:text-slate-500 text-white font-black text-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isResending ? "animate-spin" : ""}`}
                    />
                    {isResending ? (
                      <span>Sending New Link...</span>
                    ) : cooldown > 0 ? (
                      <span>Resend Available in {cooldown}s</span>
                    ) : (
                      <span>Send New Verification Link</span>
                    )}
                  </button>
                </form>

                <button
                  type="button"
                  onClick={() => router.push("/")}
                  className="w-full h-9 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-bold text-xs transition-all cursor-pointer"
                >
                  Back to Sign In
                </button>
              </>
            )}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="text-center py-3 text-[11px] text-slate-400">
        © {new Date().getFullYear()} Newtoz LMS • Secure Email Verification
      </footer>

      <ToastContainer />
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen w-full flex items-center justify-center bg-background">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <p className="text-xs font-bold text-slate-500">
              Loading verification portal...
            </p>
          </div>
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
