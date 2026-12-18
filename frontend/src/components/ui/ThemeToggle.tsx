"use client";

import { Moon, Sun } from "lucide-react";
import { useAppUI } from "@/context/AppContext";

export function ThemeToggle() {
  const { theme, setTheme } = useAppUI();
  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <button
      type="button"
      aria-label={`Switch to ${nextTheme} mode`}
      aria-pressed={theme === "dark"}
      onClick={() => setTheme(nextTheme)}
      className="min-h-10 min-w-10 shrink-0 inline-flex items-center justify-center rounded-xl border border-border bg-surface text-foreground shadow-xs transition-colors hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary"
      title={`Switch to ${nextTheme} mode`}
    >
      {theme === "dark" ? <Sun className="h-4 w-4 text-accent" aria-hidden="true" /> : <Moon className="h-4 w-4 text-primary" aria-hidden="true" />}
    </button>
  );
}
