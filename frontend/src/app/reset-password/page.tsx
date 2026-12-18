"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { api } from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { getTranslation } from "@/lib/i18n";
import { isValidPasswordPolicy } from "@/lib/utils";

const MIN_TOKEN_LENGTH = 32;
const MAX_TOKEN_LENGTH = 512;

function isValidTokenFormat(token: string): boolean {
  return token.length >= MIN_TOKEN_LENGTH && token.length <= MAX_TOKEN_LENGTH && !/\s/.test(token);
}

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { locale } = useApp();
  const copy = getTranslation(locale).auth;

  // Capture token in memory only (never localStorage or sessionStorage)
  const [resetToken, setResetToken] = useState<string>(() => (searchParams.get("token") || "").trim());
  const [tokenInvalidated, setTokenInvalidated] = useState<boolean>(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  // Immediately strip the sensitive token from the browser URL bar/history
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.search.includes("token=")) {
      const cleanUrl = `${window.location.pathname}${window.location.hash || ""}`;
      window.history.replaceState(null, "", cleanUrl);
    }
  }, []);

  const hasValidToken = !tokenInvalidated && isValidTokenFormat(resetToken);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || isSubmitting) return;
    setErrorMsg(null);

    if (!hasValidToken) {
      setTokenInvalidated(true);
      setErrorMsg("This password reset link is invalid or has expired. Please request a new reset link.");
      return;
    }

    if (!isValidPasswordPolicy(newPassword)) {
      setErrorMsg(copy.passwordPolicy);
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg(copy.passwordMismatch);
      return;
    }

    inFlightRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await api.auth.resetPassword({
        token: resetToken,
        newPassword,
      });

      if (res.success) {
        // Clear sensitive values from memory immediately
        setResetToken("");
        setNewPassword("");
        setConfirmPassword("");
        setIsComplete(true);
      } else if (res.code === "INVALID_RESET_TOKEN") {
        setResetToken("");
        setTokenInvalidated(true);
        setErrorMsg("This password reset link is invalid, expired, or has already been used.");
      } else if (res.code === "INVALID_PASSWORD" || res.code === "VALIDATION_ERROR") {
        setErrorMsg(copy.passwordPolicy);
      } else if (res.code === "AUTH_RATE_LIMITED") {
        setErrorMsg(res.message || "Too many attempts. Please wait a few minutes and try again.");
      } else {
        setErrorMsg(res.message || "We could not reset your password. Please request a new reset link.");
      }
    } catch {
      setErrorMsg(copy.networkError);
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-background px-4 py-10 text-foreground flex items-center justify-center">
      <section className="w-full max-w-md overflow-hidden rounded-3xl border border-border bg-surface text-foreground shadow-2xl">
        <div className="h-2 w-full bg-gradient-to-r from-primary via-primary to-accent" />
        <div className="p-7 sm:p-9">
          {isComplete ? (
            <div className="text-center py-2">
              <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-primary-soft text-primary border border-primary-soft-border">
                <CheckCircle2 aria-hidden="true" className="h-8 w-8 text-primary" />
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
                {copy.passwordResetSuccess}
              </h1>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Your password has been securely updated and all previous sessions have been signed out.
              </p>

              <button
                type="button"
                onClick={() => router.push("/")}
                className="mt-6 w-full h-11 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-sm shadow-md shadow-primary/20 flex items-center justify-center gap-2 transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
              >
                <span>{copy.continueToLogin}</span>
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          ) : !hasValidToken ? (
            <div className="text-center py-2">
              <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 border border-rose-200">
                <AlertTriangle aria-hidden="true" className="h-7 w-7" />
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
                Invalid or expired link
              </h1>
              <p role="alert" aria-live="polite" className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                {errorMsg ||
                  "This password reset link is invalid, expired, or has already been used. Please request a new reset link."}
              </p>

              <div className="mt-6 space-y-2.5">
                <Link
                  href="/forgot-password"
                  className="w-full h-11 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-sm shadow-md shadow-primary/20 flex items-center justify-center gap-2 transition-all focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
                >
                  <span>Request a new reset link</span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Link>
                <Link
                  href="/"
                  className="inline-flex items-center justify-center gap-1.5 w-full h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs transition-colors"
                >
                  <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Back to sign in</span>
                </Link>
              </div>
            </div>
          ) : (
            <div>
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
                <ShieldCheck aria-hidden="true" className="h-6 w-6" />
              </div>

              <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
                Set a new password
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">
                Choose a strong password for your Newtoz LMS account.
              </p>

              {errorMsg && (
                <p
                  role="alert"
                  aria-live="polite"
                  className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700"
                >
                  {errorMsg}
                </p>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
                <div>
                  <label htmlFor="reset-new-password" className="block text-xs font-bold text-slate-700 mb-1.5">
                    {copy.newPassword}
                  </label>
                  <div className="relative">
                    <Lock aria-hidden="true" className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="reset-new-password"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      disabled={isSubmitting}
                      aria-describedby="reset-password-policy"
                      className="w-full h-11 pl-10 pr-10 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15 transition-all font-medium disabled:opacity-60"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? copy.hidePassword : copy.showPassword}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <p id="reset-password-policy" className="mt-1.5 text-[11px] text-slate-500">
                    {copy.passwordPolicy}
                  </p>
                </div>

                <div>
                  <label htmlFor="reset-confirm-password" className="block text-xs font-bold text-slate-700 mb-1.5">
                    {copy.confirmPassword}
                  </label>
                  <div className="relative">
                    <Lock aria-hidden="true" className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="reset-confirm-password"
                      type={showConfirmPassword ? "text" : "password"}
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      disabled={isSubmitting}
                      className="w-full h-11 pl-10 pr-10 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15 transition-all font-medium disabled:opacity-60"
                    />
                    <button
                      type="button"
                      aria-label={showConfirmPassword ? copy.hidePassword : copy.showPassword}
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full h-11 mt-1 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-sm shadow-md shadow-primary/20 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                      <span>{copy.resettingPassword}</span>
                    </>
                  ) : (
                    <span>{copy.confirmReset}</span>
                  )}
                </button>
              </form>

              <div className="mt-6 pt-5 border-t border-slate-100 text-center">
                <Link
                  href="/"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-primary transition-colors"
                >
                  <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Back to sign in</span>
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-background" />}>
      <ResetPasswordForm />
    </Suspense>
  );
}
