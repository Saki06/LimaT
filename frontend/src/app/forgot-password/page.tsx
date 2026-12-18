"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Loader2, Mail, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { getTranslation } from "@/lib/i18n";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_COOLDOWN_SECONDS = 50;

export default function ForgotPasswordPage() {
  const router = useRouter();
  const { locale } = useApp();
  const copy = getTranslation(locale).auth;

  const [email, setEmail] = useState("");
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [step, setStep] = useState<"email" | "sent">("email");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const submitResetRequest = async (targetEmail: string) => {
    if (inFlightRef.current) return;
    const normalized = targetEmail.trim().toLowerCase();

    if (!normalized) {
      setErrorMsg(copy.emailRequired);
      return;
    }
    if (!EMAIL_PATTERN.test(normalized)) {
      setErrorMsg("Enter a valid email address.");
      return;
    }

    inFlightRef.current = true;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.auth.forgotPassword(normalized);
      if (res.success) {
        setSubmittedEmail(normalized);
        setStep("sent");
        setCooldown(RESEND_COOLDOWN_SECONDS);
      } else if (res.code === "EMAIL_AUTH_RATE_LIMITED" || res.code === "AUTH_RATE_LIMITED") {
        setErrorMsg(res.message || "Too many password reset requests. Please wait 15 minutes before trying again.");
      } else {
        setErrorMsg(copy.resetRequestFailed);
      }
    } catch {
      setErrorMsg(copy.networkError);
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitResetRequest(email);
  };

  const handleResend = async () => {
    if (cooldown > 0 || isLoading) return;
    await submitResetRequest(submittedEmail || email);
  };

  return (
    <main className="min-h-screen bg-background px-4 py-10 text-foreground flex items-center justify-center">
      <section className="w-full max-w-md overflow-hidden rounded-3xl border border-border bg-surface text-foreground shadow-2xl">
        <div className="h-2 w-full bg-gradient-to-r from-primary via-primary to-accent" />
        <div className="p-7 sm:p-9">
          {step === "email" ? (
            <div>
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
                <KeyRound aria-hidden="true" className="h-6 w-6" />
              </div>

              <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
                {copy.forgotPasswordTitle}
              </h1>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Enter your registered email address and we will send you a secure password reset link.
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
                  <label htmlFor="forgot-password-email" className="block text-xs font-bold text-slate-700 mb-1.5">
                    {copy.emailLabel}
                  </label>
                  <div className="relative">
                    <Mail aria-hidden="true" className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="forgot-password-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      disabled={isLoading}
                      className="w-full h-11 pl-10 pr-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15 transition-all font-medium disabled:opacity-60"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-11 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-sm shadow-md shadow-primary/20 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
                >
                  {isLoading ? (
                    <>
                      <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                      <span>{copy.sending}</span>
                    </>
                  ) : (
                    <>
                      <span>Send reset link</span>
                      <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </>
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
          ) : (
            <div className="text-center">
              <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-primary-soft text-primary border border-primary-soft-border">
                <CheckCircle2 aria-hidden="true" className="h-7 w-7 text-primary" />
              </div>

              <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
                Check your email
              </h1>
              <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                If an account exists for{" "}
                <span className="font-bold text-slate-900 break-all">{submittedEmail}</span>, we have sent a
                secure password reset link.
              </p>

              <div className="mt-4 rounded-xl border border-primary-soft-border bg-primary-soft/50 p-3.5 text-left text-xs text-slate-600 space-y-1">
                <p className="font-semibold text-foreground flex items-center gap-1.5">
                  <ShieldCheck aria-hidden="true" className="h-4 w-4 text-primary shrink-0" />
                  <span>Security notice</span>
                </p>
                <p>
                  This one-time reset link expires in 50 seconds. Please check your spam or junk folder if you do not
                  see it immediately.
                </p>
              </div>

              {errorMsg && (
                <p
                  role="alert"
                  aria-live="polite"
                  className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700 text-left"
                >
                  {errorMsg}
                </p>
              )}

              <div className="mt-6 space-y-2.5">
                <button
                  type="button"
                  onClick={() => router.push("/")}
                  className="w-full h-11 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-sm shadow-md shadow-primary/20 flex items-center justify-center gap-2 transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
                >
                  <span>{copy.continueToLogin}</span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={handleResend}
                  disabled={cooldown > 0 || isLoading}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isLoading
                    ? copy.sending
                    : cooldown > 0
                      ? `Resend reset link in ${cooldown}s`
                      : "Resend reset link"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setStep("email");
                    setErrorMsg(null);
                  }}
                  className="w-full py-1.5 text-xs font-bold text-slate-500 hover:text-primary transition-colors cursor-pointer"
                >
                  Use a different email address
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
