"use client";

import React, { useState, useEffect } from "react";
import { Mail, RefreshCw, ArrowLeft, CheckCircle2, Clock, ShieldCheck, AlertCircle } from "lucide-react";
import { api } from "@/lib/api";
import { useAppUI } from "@/context/AppContext";

interface CheckEmailVerificationCardProps {
  email: string;
  roleLabel?: string;
  mode?: "registration" | "unverified_login";
  initialCooldownSeconds?: number;
  onBackToLogin?: () => void;
}

export function CheckEmailVerificationCard({
  email,
  roleLabel = "Student",
  mode = "registration",
  initialCooldownSeconds = 60,
  onBackToLogin,
}: CheckEmailVerificationCardProps) {
  const { addToast } = useAppUI();
  const [cooldown, setCooldown] = useState<number>(initialCooldownSeconds);
  const [isResending, setIsResending] = useState(false);
  const [resendSuccessMsg, setResendSuccessMsg] = useState<string | null>(null);
  const [resendErrorMsg, setResendErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleResend = async () => {
    if (isResending || cooldown > 0 || !email) return;
    setIsResending(true);
    setResendSuccessMsg(null);
    setResendErrorMsg(null);

    try {
      const res = await api.auth.resendVerification(email);
      if (res.success) {
        setCooldown(60);
        setResendSuccessMsg("A fresh 15-minute verification link has been sent to your inbox.");
        addToast({
          type: "success",
          title: "Verification Email Sent",
          message: `A new verification link has been dispatched to ${email}.`,
        });
      } else {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setCooldown(res.retryAfterSeconds);
        }
        setResendErrorMsg(res.message || "Please wait before requesting another verification link.");
        addToast({
          type: "error",
          title: "Cooldown Active",
          message: res.message || "Please wait before requesting another verification link.",
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unable to resend verification email.";
      setResendErrorMsg(msg);
      addToast({
        type: "error",
        title: "Network Error",
        message: msg,
      });
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#ccebe3] bg-gradient-to-b from-[#f4fbf8] to-white p-5 sm:p-6 shadow-xs space-y-4 text-center">
      {/* Emerald Icon Header */}
      <div className="mx-auto h-14 w-14 rounded-2xl bg-[#0d5c4d] text-white flex items-center justify-center shadow-md ring-4 ring-[#ecf8f5]">
        <Mail className="h-7 w-7 text-[#f3b738]" />
      </div>

      <div className="space-y-1.5">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ecf8f5] border border-[#ccebe3] text-[11px] font-extrabold text-[#0d5c4d] uppercase tracking-wider">
          <ShieldCheck className="h-3.5 w-3.5" />
          {mode === "registration" ? `${roleLabel} Account Created` : "Email Verification Required"}
        </span>
        <h3 className="text-lg font-black text-[#0d2b26]">
          Check Your Email Inbox
        </h3>
        <p className="text-xs text-slate-600 leading-relaxed">
          {mode === "registration"
            ? "We've sent a secure single-use verification link to:"
            : "Your account requires email verification before signing in. Send or open the verification link for:"}
        </p>
        <div className="inline-block max-w-full truncate px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-black text-[#0d2b26] shadow-2xs">
          {email}
        </div>
      </div>

      {/* Instructions Box */}
      <div className="rounded-xl bg-[#ecf8f5]/80 border border-[#ccebe3] p-3.5 text-left space-y-2 text-xs text-slate-700">
        <div className="flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 text-[#0d5c4d] shrink-0 mt-0.5" />
          <span>
            Open the email from <strong>Newtoz LMS</strong> and click the <strong>Verify Email Address</strong> button.
          </span>
        </div>
        <div className="flex items-start gap-2">
          <Clock className="h-4 w-4 text-[#b47a16] shrink-0 mt-0.5" />
          <span>
            For your security, the verification link expires in <strong>15 minutes</strong> and can only be used <strong>once</strong>.
          </span>
        </div>
      </div>

      {resendSuccessMsg && (
        <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-center gap-1.5">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{resendSuccessMsg}</span>
        </div>
      )}

      {resendErrorMsg && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center justify-center gap-1.5">
          <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
          <span>{resendErrorMsg}</span>
        </div>
      )}

      {/* Actions */}
      <div className="space-y-2.5 pt-1">
        <button
          type="button"
          onClick={handleResend}
          disabled={isResending || cooldown > 0}
          className="w-full h-10 rounded-xl bg-[#0d5c4d] hover:bg-[#094237] disabled:bg-slate-200 disabled:text-slate-500 text-white font-black text-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed shadow-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isResending ? "animate-spin" : ""}`} />
          {isResending ? (
            <span>Sending Verification Link...</span>
          ) : cooldown > 0 ? (
            <span>Resend Verification Email ({cooldown}s)</span>
          ) : (
            <span>Resend Verification Email</span>
          )}
        </button>

        {onBackToLogin && (
          <button
            type="button"
            onClick={onBackToLogin}
            className="w-full h-9 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Sign In</span>
          </button>
        )}
      </div>
    </div>
  );
}
