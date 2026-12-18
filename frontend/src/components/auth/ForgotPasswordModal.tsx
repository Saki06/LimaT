"use client";

import React, { useEffect, useRef, useState } from "react";
import { X, Mail, KeyRound, CheckCircle2, ArrowRight, Loader2, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { getTranslation } from "@/lib/i18n";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_COOLDOWN_SECONDS = 50;

interface ForgotPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultEmail?: string;
  onPasswordResetSuccess?: (email: string) => void;
}

export function ForgotPasswordModal({
  isOpen,
  onClose,
  defaultEmail = "",
}: ForgotPasswordModalProps) {
  const { locale } = useApp();
  const copy = getTranslation(locale).auth;
  const [step, setStep] = useState<"email" | "sent">("email");
  const [email, setEmail] = useState(defaultEmail);
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [prevDefaultEmail, setPrevDefaultEmail] = useState(defaultEmail);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const inFlightRef = useRef(false);

  // Sync defaultEmail when prop changes
  if (defaultEmail !== prevDefaultEmail) {
    setPrevDefaultEmail(defaultEmail);
    if (defaultEmail) {
      setEmail(defaultEmail);
    }
  }

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  if (!isOpen) return null;

  const handleClose = () => {
    setStep("email");
    setErrorMsg(null);
    setSubmittedEmail("");
    setCooldown(0);
    onClose();
  };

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

  const handleSendResetLink = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitResetRequest(email);
  };

  const handleResend = async () => {
    if (cooldown > 0 || isLoading) return;
    await submitResetRequest(submittedEmail || email);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="forgot-password-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden">
        {/* Header decoration */}
        <div className="h-2 w-full bg-gradient-to-r from-primary via-primary to-accent" />

        {/* Close Button */}
        <button
          onClick={handleClose}
          type="button"
          aria-label={copy.closeDialog}
          className="absolute top-5 right-5 h-8 w-8 rounded-full bg-slate-100 text-slate-400 hover:text-slate-700 hover:bg-slate-200 flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="p-6 sm:p-7">
          {/* STEP 1: Enter Email */}
          {step === "email" && (
            <div>
              <div className="h-12 w-12 rounded-2xl bg-primary-soft text-primary flex items-center justify-center mb-4">
                <KeyRound className="h-6 w-6" />
              </div>
              <h2 id="forgot-password-modal-title" className="text-xl font-extrabold text-foreground">
                {copy.forgotPasswordTitle}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Enter your registered email address and we will email you a secure one-time password reset link.
              </p>

              {errorMsg && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700"
                >
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleSendResetLink} className="mt-5 space-y-4" noValidate>
                <div>
                  <label htmlFor="modal-forgot-email" className="block text-xs font-bold text-slate-700 mb-1">
                    {copy.emailLabel}
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="modal-forgot-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      placeholder="you@example.com"
                      disabled={isLoading}
                      className="w-full h-11 pl-9 pr-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10 transition-all font-medium disabled:opacity-60"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-11 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-md shadow-primary/20 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{copy.sending}</span>
                    </>
                  ) : (
                    <>
                      <span>Send reset link</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}

          {/* STEP 2: Confirmation Screen */}
          {step === "sent" && (
            <div className="text-center py-2">
              <div className="h-14 w-14 rounded-full bg-primary-soft text-primary flex items-center justify-center mx-auto mb-4 border border-primary-soft-border">
                <CheckCircle2 className="h-7 w-7 text-primary" />
              </div>
              <h2 id="forgot-password-modal-title" className="text-xl font-extrabold text-foreground">
                Check your email
              </h2>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                If an account exists for{" "}
                <span className="font-bold text-slate-900 break-all">{submittedEmail}</span>, we have sent a
                secure password reset link.
              </p>

              <div className="mt-4 p-3 rounded-xl bg-primary-soft/50 border border-primary-soft-border text-left text-[11px] text-slate-600 space-y-1">
                <p className="font-bold text-foreground flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" />
                  <span>One-time reset link</span>
                </p>
                <p>
                  Open the link in your email to set a new password. The link expires in 50 seconds. Check your spam
                  folder if you do not see it.
                </p>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 text-left"
                >
                  {errorMsg}
                </div>
              )}

              <div className="mt-5 space-y-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="w-full h-11 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-md shadow-primary/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <span>{copy.continueToLogin}</span>
                  <ArrowRight className="h-4 w-4" />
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
                  className="text-[11px] font-bold text-slate-500 hover:text-primary hover:underline cursor-pointer pt-1"
                >
                  Use a different email address
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
