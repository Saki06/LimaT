/**
 * Premium Emerald Design System — Design Tokens & Styling Utilities
 * Scoped to the Newtoz LMS Student Portal & Dashboard
 *
 * Design Palette:
 * - Primary:         #064E3B (Deep Forest Emerald)
 * - Accent:          #059669 (Vibrant Emerald)
 * - Hover:           #047857 (Rich Dark Emerald)
 * - Soft Emerald:    #D1FAE5 (Mint Wash / Pill Fill)
 * - Page Background: #F8FAFC (Clean Crisp Slate 50)
 * - Card Background: #FFFFFF (Pure White)
 * - Main Text:       #0F172A (Deep Slate 900)
 * - Secondary Text:  #64748B (Slate 500)
 * - Border:          #E2E8F0 (Subtle Slate 200)
 */

export const EMERALD_TOKENS = {
  colors: {
    primary: "#064E3B",
    accent: "#059669",
    hover: "#047857",
    softEmerald: "#D1FAE5",
    softBorder: "#A7F3D0",
    pageBg: "#F8FAFC",
    cardBg: "#FFFFFF",
    mainText: "#0F172A",
    secondaryText: "#64748B",
    border: "#E2E8F0",
    borderHover: "rgba(5, 150, 105, 0.4)",
    shadowSubtle: "0 1px 2px 0 rgba(0, 0, 0, 0.04)",
    shadowHover: "0 4px 12px -2px rgba(6, 78, 59, 0.08)",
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
  pageShell: "min-h-screen bg-[#F8FAFC] text-[#0F172A] space-y-6 animate-in fade-in duration-300 pb-12",

  // Top Welcome Cockpit Banner
  cockpit: {
    wrapper: "relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#064E3B] via-[#059669] to-[#047857] p-5 sm:p-6 lg:p-7 text-white shadow-sm border border-emerald-900/30 flex flex-col md:flex-row md:items-center justify-between gap-5",
    pillTag: "px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-white/20 text-white backdrop-blur-xs border border-white/25",
    greeting: "text-xs text-white/90 font-medium",
    heading: "text-xl sm:text-2xl lg:text-3xl font-black text-white tracking-tight",
    subheading: "text-xs sm:text-sm text-white/85 max-w-xl leading-relaxed",
    actionRow: "flex flex-wrap items-center gap-2.5 shrink-0"
  },

  // Cards
  card: {
    base: "bg-white border border-[#E2E8F0] rounded-2xl shadow-2xs transition-all duration-200 text-[#0F172A]",
    hoverable: "bg-white border border-[#E2E8F0] rounded-2xl shadow-2xs hover:shadow-md hover:border-[#059669]/40 transition-all duration-200 cursor-pointer group text-[#0F172A]",
    header: "p-4 sm:p-5 pb-2 flex items-center justify-between",
    body: "p-4 sm:p-5 pt-1",
    title: "text-sm sm:text-base font-extrabold text-[#0F172A] tracking-tight flex items-center gap-2",
    description: "text-xs text-[#64748B] leading-relaxed"
  },

  // KPI Metric Cards
  kpi: {
    grid: "grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4.5",
    card: "border border-[#E2E8F0] bg-white rounded-2xl hover:border-[#059669]/50 hover:bg-[#F8FAFC] transition-all duration-200 shadow-2xs hover:shadow-xs group cursor-pointer p-4 sm:p-5 flex items-center justify-between",
    label: "text-[11px] font-bold uppercase tracking-wider text-[#64748B]",
    value: "text-2xl sm:text-3xl font-black text-[#0F172A] tracking-tight",
    iconBox: "h-11 w-11 rounded-2xl bg-[#D1FAE5] text-[#064E3B] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-2xs",
    actionLink: "text-[11px] text-[#059669] font-bold flex items-center gap-1 group-hover:text-[#047857]"
  },

  // Buttons
  buttons: {
    primary: "bg-[#064E3B] hover:bg-[#047857] text-white font-extrabold text-xs shadow-xs cursor-pointer h-9 px-4 rounded-xl transition-all active:scale-[0.98]",
    accent: "bg-[#059669] hover:bg-[#047857] text-white font-extrabold text-xs shadow-xs cursor-pointer h-9 px-4 rounded-xl transition-all active:scale-[0.98]",
    outline: "bg-white hover:bg-[#F8FAFC] text-[#0F172A] border border-[#E2E8F0] hover:border-[#059669]/60 font-bold text-xs cursor-pointer h-9 px-4 rounded-xl transition-all shadow-2xs",
    ghost: "bg-transparent hover:bg-[#D1FAE5]/50 text-[#064E3B] font-bold text-xs cursor-pointer h-9 px-3 rounded-xl transition-colors",
    glass: "bg-white/15 hover:bg-white/25 text-white border border-white/25 font-bold text-xs cursor-pointer backdrop-blur-xs h-9 px-4 rounded-xl transition-all"
  },

  // Badges
  badges: {
    emerald: "bg-[#064E3B] text-white border-transparent text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full shadow-2xs",
    accent: "bg-[#059669] text-white border-transparent text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full",
    soft: "bg-[#D1FAE5] text-[#064E3B] border border-[#A7F3D0] text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full",
    outline: "bg-white text-[#064E3B] border border-[#E2E8F0] text-[10px] font-bold px-2 py-0.5 rounded-full"
  },

  // Layout Grids & Columns (Responsive Rules)
  layout: {
    mainGrid: "grid grid-cols-1 lg:grid-cols-3 gap-5 lg:gap-6",
    leftCol: "lg:col-span-2 space-y-5",
    rightCol: "space-y-5"
  },

  // Typography Tokens
  typography: {
    h1: "text-2xl sm:text-3xl font-black text-[#0F172A] tracking-tight",
    h2: "text-lg sm:text-xl font-black text-[#0F172A] tracking-tight",
    h3: "text-base font-extrabold text-[#0F172A]",
    body: "text-xs sm:text-sm text-[#0F172A] leading-relaxed",
    muted: "text-xs text-[#64748B]",
    label: "text-[11px] font-bold uppercase tracking-wider text-[#64748B]"
  }
} as const;
