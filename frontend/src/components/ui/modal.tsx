"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string | React.ReactNode;
  description?: string;
  children: React.ReactNode;
  maxWidth?: string;
  size?: "sm" | "md" | "lg" | "xl" | "full";
}

const sizeMap: Record<string, string> = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  full: "max-w-5xl"
};

const openDialogs: HTMLElement[] = [];
let previousBodyOverflow = "";

function getFocusableElements(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>(
    'a[href], area[href], button, input, select, textarea, iframe, [tabindex], [contenteditable="true"]'
  )).filter((element) =>
    element.tabIndex >= 0 &&
    !element.matches(":disabled") &&
    !element.closest('[inert], [hidden], [aria-hidden="true"]') &&
    element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== "hidden"
  );
}

export function Modal({
  isOpen,
  onClose,
  title,
  description,
  children,
  maxWidth = "max-w-2xl",
  size
}: ModalProps) {
  const effectiveMaxWidth = size ? (sizeMap[size] || maxWidth) : maxWidth;
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const onCloseRef = React.useRef(onClose);
  const [initiallyFocused] = React.useState<HTMLElement | null>(() =>
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null
  );
  const lastFocusedRef = React.useRef(initiallyFocused);
  const initialFocusRef = React.useRef<HTMLElement | null>(null);
  const titleId = React.useId();
  const descriptionId = React.useId();

  React.useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  React.useLayoutEffect(() => {
    if (isOpen) return;
    const rememberFocus = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement &&
          event.target.closest('[role="dialog"]')?.getAttribute("aria-labelledby") !== titleId) {
        lastFocusedRef.current = event.target;
      }
    };
    if (document.activeElement instanceof HTMLElement) {
      lastFocusedRef.current = document.activeElement;
    }
    document.addEventListener("focusin", rememberFocus);
    return () => document.removeEventListener("focusin", rememberFocus);
  }, [isOpen, titleId]);

  React.useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;

    const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const trigger = activeElement && dialog.contains(activeElement) ? lastFocusedRef.current : activeElement;
    if (openDialogs.length === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    openDialogs.push(dialog);
    if (activeElement && dialog.contains(activeElement)) {
      initialFocusRef.current = activeElement;
    } else if (initialFocusRef.current && dialog.contains(initialFocusRef.current)) {
      initialFocusRef.current.focus();
    } else {
      dialog.focus();
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== dialog) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      } else if (e.key === "Tab") {
        const focusable = getFocusableElements(dialog);
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        const activeIsFocusable = active instanceof HTMLElement && focusable.includes(active);
        if (!first || !last) {
          e.preventDefault();
          dialog.focus();
        } else if (e.shiftKey && (active === first || !activeIsFocusable)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (active === last || !activeIsFocusable)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      const wasTop = openDialogs[openDialogs.length - 1] === dialog;
      const index = openDialogs.indexOf(dialog);
      if (index !== -1) openDialogs.splice(index, 1);
      if (openDialogs.length === 0) document.body.style.overflow = previousBodyOverflow;
      if (wasTop) {
        const topDialog = openDialogs[openDialogs.length - 1];
        if (trigger?.isConnected && (!topDialog || topDialog.contains(trigger))) {
          trigger.focus();
        } else {
          topDialog?.focus();
        }
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm transition-opacity animate-in fade-in"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn(
          "relative z-50 w-full max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-primary-soft-border bg-white p-4 sm:p-7 shadow-2xl animate-in zoom-in-95 duration-200 my-auto",
          effectiveMaxWidth
        )}
      >
        <div className="flex items-start justify-between gap-2 pb-3 sm:pb-4 border-b border-border shrink-0">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-lg sm:text-xl font-black text-foreground leading-snug">{title}</h2>
            {description && (
              <p id={descriptionId} className="text-[11px] sm:text-xs text-slate-500 mt-0.5 sm:mt-1 leading-snug">{description}</p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="-mt-1 -mr-1 rounded-xl p-1.5 sm:p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors shrink-0 cursor-pointer"
          >
            <X className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>
        </div>

        <div className="mt-3 sm:mt-4 overflow-y-auto pr-1 flex-1 min-h-0">
          {children}
        </div>
      </div>
    </div>
  );
}
