"use client";

import React from "react";
import { useAppUI } from "@/context/AppContext";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";

export function ToastContainer() {
  const { toasts, removeToast } = useAppUI();

  if (!toasts.length) return null;

  return (
    <div className="fixed bottom-4 inset-x-3 sm:inset-x-auto sm:bottom-5 sm:right-5 z-50 flex flex-col gap-2.5 sm:max-w-sm sm:w-full pointer-events-none">
      {toasts.map((toast) => {
        let borderClass = "border-indigo-500/40 bg-slate-900/95 text-slate-100";
        let icon = <Info className="h-5 w-5 text-indigo-400 shrink-0 mt-0.5" />;

        if (toast.type === "success") {
          borderClass = "border-emerald-500/50 bg-emerald-950/90 text-emerald-50";
          icon = <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />;
        } else if (toast.type === "error" || toast.type === "warning") {
          borderClass = "border-rose-500/50 bg-rose-950/90 text-rose-50";
          icon = <AlertCircle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />;
        } else {
          borderClass = "border-slate-700 bg-slate-900/95 text-slate-100";
        }

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 sm:p-4 shadow-xl backdrop-blur-md transition-all animate-in slide-in-from-bottom-5 duration-200 ${borderClass}`}
          >
            {icon}
            <div className="flex-1 min-w-0 text-sm">
              <p className="font-semibold leading-snug">{toast.title}</p>
              {toast.message && (
                <p className="text-xs text-slate-200/90 mt-0.5 leading-relaxed">
                  {toast.message}
                </p>
              )}
            </div>
            <button
              type="button"
              aria-label={`Dismiss notification: ${toast.title}`}
              onClick={() => removeToast(toast.id)}
              className="inline-flex items-center justify-center -mt-1 -mr-1 p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 shrink-0 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
