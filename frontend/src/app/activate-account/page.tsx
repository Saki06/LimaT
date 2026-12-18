"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, KeyRound, Loader2, Mail, ShieldCheck } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";
import { getTranslation } from "@/lib/i18n";
import { isValidPasswordPolicy } from "@/lib/utils";

function ActivateAccountForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { locale } = useApp();
  const copy = getTranslation(locale).auth;
  const token = (searchParams.get("token") || "").trim();
  const validToken = /^[a-fA-F0-9]{64}$/.test(token);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [notice, setNotice] = useState<string>(validToken ? "" : copy.invalidActivation);

  const activate = async (event: React.FormEvent) => {
    event.preventDefault();
    setNotice("");
    if (!isValidPasswordPolicy(password)) {
      setNotice(copy.passwordPolicy);
      return;
    }
    if (password !== confirmPassword) {
      setNotice(copy.passwordMismatch);
      return;
    }
    setBusy(true);
    try {
      const result = await api.auth.activateAccount({ token, password });
      if (result.success) {
        setComplete(true);
      } else if (result.code === "INVALID_PASSWORD") {
        setNotice(copy.passwordPolicy);
      } else if (result.code === "INVALID_ACTIVATION") {
        setNotice(copy.invalidActivation);
      } else {
        setNotice(copy.activationFailure);
      }
    } catch {
      setNotice(copy.activationFailure);
    } finally {
      setBusy(false);
    }
  };

  const resend = async (event: React.FormEvent) => {
    event.preventDefault();
    setNotice("");
    setBusy(true);
    try {
      const result = await api.auth.resendVerification(email.trim().toLowerCase());
      setNotice(result.success ? copy.activationResent : copy.activationResendFailure);
    } catch {
      setNotice(copy.activationResendFailure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-background px-4 py-10 text-foreground flex items-center justify-center">
      <section className="w-full max-w-md rounded-3xl border border-border bg-surface p-7 text-foreground shadow-2xl sm:p-9">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            {complete ? <CheckCircle2 aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}
          </div>
        </div>
        <h1 className="text-2xl font-bold">{complete ? copy.activationSuccess : copy.activationTitle}</h1>
        {!complete && <p className="mt-2 text-sm text-slate-600">{copy.activationDescription}</p>}

        {notice && (
          <p role="alert" aria-live="polite" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-danger">
            {notice}
          </p>
        )}

        {complete ? (
          <button
            type="button"
            onClick={() => router.push("/")}
            className="mt-6 w-full rounded-xl bg-primary px-4 py-3 font-semibold text-white hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
          >
            {copy.goToSignIn}
          </button>
        ) : validToken ? (
          <form onSubmit={activate} className="mt-6 space-y-4">
            <label className="block text-sm font-medium" htmlFor="activation-password">
              {copy.newPassword}
              <span className="relative mt-1 block">
                <KeyRound aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  id="activation-password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-describedby="activation-password-help"
                  className="w-full rounded-xl border border-border-strong bg-surface text-foreground py-3 pl-10 pr-3 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </span>
            </label>
            <p id="activation-password-help" className="-mt-3 text-xs text-slate-500">{copy.passwordPolicy}</p>
            <label className="block text-sm font-medium" htmlFor="activation-confirm-password">
              {copy.confirmPassword}
              <input
                id="activation-confirm-password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className="mt-1 w-full rounded-xl border border-border-strong bg-surface text-foreground px-3 py-3 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 font-semibold text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
            >
              {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
              {busy ? copy.activating : copy.activateAccount}
            </button>
          </form>
        ) : null}

        {!complete && (
          <form onSubmit={resend} className="mt-7 border-t border-slate-200 pt-5">
            <p className="mb-3 text-sm text-slate-600">{copy.resendActivationPrompt}</p>
            <label className="block text-sm font-medium" htmlFor="activation-email">
              {copy.emailAddress}
              <span className="relative mt-1 block">
                <Mail aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  id="activation-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-3 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20"
                />
              </span>
            </label>
            <button
              type="submit"
              disabled={busy}
              className="mt-3 w-full rounded-xl border border-primary px-4 py-3 font-semibold text-primary hover:bg-primary-soft disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
            >
              {copy.resendActivation}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}

export default function ActivateAccountPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-background" />}>
      <ActivateAccountForm />
    </Suspense>
  );
}
