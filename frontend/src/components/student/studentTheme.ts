/**
 * Student workspace styling utilities backed by the Newtoz design tokens.
 * Scoped to the Newtoz LMS Student Portal & Dashboard
 *
 */

export const EMERALD_TOKENS = {
  colors: {
    primary: "var(--color-primary)",
    accent: "var(--color-primary)",
    hover: "var(--color-primary-hover)",
    softEmerald: "var(--color-primary-soft)",
    softBorder: "var(--color-primary-soft-border)",
    pageBg: "var(--color-background)",
    cardBg: "var(--color-surface)",
    mainText: "var(--color-foreground)",
    secondaryText: "var(--color-muted)",
    border: "var(--color-border)",
    borderHover: "color-mix(in srgb, var(--color-secondary) 40%, transparent)",
    shadowSubtle: "0 1px 2px 0 rgba(0, 0, 0, 0.04)",
    shadowHover: "0 4px 12px -2px rgb(23 55 101 / 8%)",
  },
  radius: {
    badge: "9999px",
    button: "0.75rem", // 12px (rounded-xl)
    card: "1rem",     // 16px (rounded-2xl)
    cockpit: "1.5rem" // 24px (rounded-3xl)
  }
} as const;

/**
 * Standard Tailwind utility string mappings for the Student Portal.
 * These guarantee consistency across the entire Student Workspace.
 */
export const EMERALD_STYLES = {
  // Page Shell Layout
  pageShell: "min-h-screen bg-background text-foreground space-y-6 animate-in fade-in duration-300 pb-12",

  // Top Welcome Cockpit Banner
  cockpit: {
    wrapper: "relative overflow-hidden rounded-3xl bg-gradient-to-r from-primary via-primary to-primary-hover p-5 sm:p-6 lg:p-7 text-white shadow-sm border border-emerald-900/30 flex flex-col md:flex-row md:items-center justify-between gap-5",
    pillTag: "px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-white/20 text-white backdrop-blur-xs border border-white/25",
    greeting: "text-xs text-white/90 font-medium",
    heading: "text-xl sm:text-2xl lg:text-3xl font-black text-white tracking-tight",
    subheading: "text-xs sm:text-sm text-white/85 max-w-xl leading-relaxed",
    actionRow: "flex flex-wrap items-center gap-2.5 shrink-0"
  },

  // Cards
  card: {
    base: "bg-white border border-border rounded-2xl shadow-2xs transition-all duration-200 text-foreground",
    hoverable: "bg-white border border-border rounded-2xl shadow-2xs hover:shadow-md hover:border-primary/40 transition-all duration-200 cursor-pointer group text-foreground",
    header: "p-4 sm:p-5 pb-2 flex items-center justify-between",
    body: "p-4 sm:p-5 pt-1",
    title: "text-sm sm:text-base font-extrabold text-foreground tracking-tight flex items-center gap-2",
    description: "text-xs text-muted leading-relaxed"
  },

  // KPI Metric Cards
  kpi: {
    grid: "grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4.5",
    card: "border border-border bg-white rounded-2xl hover:border-primary/50 hover:bg-background transition-all duration-200 shadow-2xs hover:shadow-xs group cursor-pointer p-4 sm:p-5 flex items-center justify-between",
    label: "text-[11px] font-bold uppercase tracking-wider text-muted",
    value: "text-2xl sm:text-3xl font-black text-foreground tracking-tight",
    iconBox: "h-11 w-11 rounded-2xl bg-primary-soft text-primary flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-2xs",
    actionLink: "text-[11px] text-primary font-bold flex items-center gap-1 group-hover:text-primary-hover"
  },

  // Buttons
  buttons: {
    primary: "bg-primary hover:bg-primary-hover text-white font-extrabold text-xs shadow-xs cursor-pointer h-9 px-4 rounded-xl transition-all active:scale-[0.98]",
    accent: "bg-primary hover:bg-primary-hover text-white font-extrabold text-xs shadow-xs cursor-pointer h-9 px-4 rounded-xl transition-all active:scale-[0.98]",
    outline: "bg-white hover:bg-background text-foreground border border-border hover:border-primary/60 font-bold text-xs cursor-pointer h-9 px-4 rounded-xl transition-all shadow-2xs",
    ghost: "bg-transparent hover:bg-primary-soft/50 text-primary font-bold text-xs cursor-pointer h-9 px-3 rounded-xl transition-colors",
    glass: "bg-white/15 hover:bg-white/25 text-white border border-white/25 font-bold text-xs cursor-pointer backdrop-blur-xs h-9 px-4 rounded-xl transition-all"
  },

  // Badges
  badges: {
    emerald: "bg-primary text-white border-transparent text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full shadow-2xs",
    accent: "bg-primary text-white border-transparent text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full",
    soft: "bg-primary-soft text-primary border border-primary-soft-border text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full",
    outline: "bg-white text-primary border border-border text-[10px] font-bold px-2 py-0.5 rounded-full"
  },

  // Layout Grids & Columns (Responsive Rules)
  layout: {
    mainGrid: "grid grid-cols-1 lg:grid-cols-3 gap-5 lg:gap-6",
    leftCol: "lg:col-span-2 space-y-5",
    rightCol: "space-y-5"
  },

  // Typography Tokens
  typography: {
    h1: "text-2xl sm:text-3xl font-black text-foreground tracking-tight",
    h2: "text-lg sm:text-xl font-black text-foreground tracking-tight",
    h3: "text-base font-extrabold text-foreground",
    body: "text-xs sm:text-sm text-foreground leading-relaxed",
    muted: "text-xs text-muted",
    label: "text-[11px] font-bold uppercase tracking-wider text-muted"
  }
} as const;
