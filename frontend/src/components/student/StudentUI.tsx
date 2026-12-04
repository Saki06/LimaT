"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";

/**
 * Premium Emerald Progress Bar Component
 * Reusable progress indicator with soft emerald track and vibrant accent fill.
 */
export interface EmeraldProgressBarProps {
  value: number;
  max?: number;
  heightClass?: string;
  showLabel?: boolean;
  label?: string;
  className?: string;
}

export function EmeraldProgressBar({
  value,
  max = 100,
  heightClass = "h-2",
  showLabel = false,
  label,
  className
}: EmeraldProgressBarProps) {
  const percentage = Math.min(Math.max(Math.round((value / max) * 100), 0), 100);

  return (
    <div className={cn("w-full space-y-1.5", className)}>
      {showLabel && (
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-[#64748B]">{label || "Progress"}</span>
          <span className="font-extrabold text-[#064E3B]">{percentage}%</span>
        </div>
      )}
      <div
        className={cn(
          "w-full rounded-full bg-[#D1FAE5] overflow-hidden",
          heightClass
        )}
        role="progressbar"
        aria-valuenow={percentage}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#059669] to-[#10B981] transition-all duration-500 ease-out"
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}

/**
 * Premium Emerald KPI Metric Card Component
 */
export interface EmeraldKpiCardProps {
  title: string;
  value: number | string;
  badgeLabel?: string;
  badgeVariant?: "emerald" | "emeraldSoft" | "emeraldOutline" | "warning" | "info";
  icon: React.ReactNode;
  actionText?: string;
  onClick?: () => void;
  className?: string;
  isLoading?: boolean;
}

export function EmeraldKpiCard({
  title,
  value,
  badgeLabel,
  badgeVariant = "emeraldSoft",
  icon,
  actionText,
  onClick,
  className,
  isLoading = false,
}: EmeraldKpiCardProps) {
  return (
    <div
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
      className={cn(
        "rounded-2xl border border-[#E2E8F0] bg-white p-4 sm:p-5 flex items-center justify-between",
        "shadow-2xs transition-all duration-200 text-[#0F172A]",
        onClick && "hover:border-[#059669]/50 hover:bg-[#F8FAFC] hover:shadow-xs group cursor-pointer active:scale-[0.99]",
        className
      )}
    >
      <div className="space-y-1.5 min-w-0 flex-1 pr-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block truncate">
          {title}
        </span>
        <div className="flex items-center gap-2">
          {isLoading ? (
            <div className="h-8 w-12 rounded-lg bg-slate-200/80 animate-pulse my-0.5" />
          ) : (
            <span className="text-2xl sm:text-3xl font-black text-[#0F172A] tracking-tight leading-none">
              {value}
            </span>
          )}
          {badgeLabel && !isLoading && (
            <Badge variant={badgeVariant} className="text-[10px] font-black uppercase px-2 py-0.5 leading-tight whitespace-nowrap shrink-0">
              {badgeLabel}
            </Badge>
          )}
        </div>
        {actionText && (
          <p className="text-[11px] text-[#059669] font-bold flex items-center gap-1 group-hover:text-[#047857] transition-colors truncate">
            {actionText} <ChevronRight className="h-3 w-3 shrink-0 transition-transform group-hover:translate-x-0.5" />
          </p>
        )}
      </div>

      <div className="h-11 w-11 rounded-2xl bg-[#D1FAE5] text-[#064E3B] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-2xs">
        {icon}
      </div>
    </div>
  );
}

/**
 * Premium Emerald Section Header
 */
export interface EmeraldSectionHeaderProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
}

export function EmeraldSectionHeader({
  title,
  subtitle,
  icon,
  action,
  badge,
  className
}: EmeraldSectionHeaderProps) {
  return (
    <div className={cn("flex items-center justify-between gap-3", className)}>
      <div className="space-y-0.5">
        <div className="flex items-center gap-2">
          {icon && <span className="text-[#059669]">{icon}</span>}
          <h2 className="text-base sm:text-lg font-black text-[#0F172A] tracking-tight">
            {title}
          </h2>
          {badge}
        </div>
        {subtitle && (
          <p className="text-xs text-[#64748B] font-medium">
            {subtitle}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/**
 * Premium Emerald Empty State
 */
export interface EmeraldEmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmeraldEmptyState({
  icon,
  title,
  description,
  action,
  className
}: EmeraldEmptyStateProps) {
  return (
    <div
      className={cn(
        "p-6 sm:p-8 text-center rounded-2xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] space-y-2.5",
        className
      )}
    >
      <div className="h-10 w-10 rounded-2xl bg-[#D1FAE5] text-[#064E3B] flex items-center justify-center mx-auto mb-1">
        {icon}
      </div>
      <p className="text-xs font-bold text-[#0F172A]">{title}</p>
      <p className="text-[11px] text-[#64748B] max-w-sm mx-auto leading-relaxed">
        {description}
      </p>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}
