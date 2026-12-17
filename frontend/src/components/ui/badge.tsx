import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-white shadow hover:bg-primary-hover",
        secondary:
          "border-slate-200 bg-slate-100 text-slate-800",
        destructive:
          "border-rose-200 bg-rose-50 text-rose-700",
        outline: "text-slate-700 border-slate-300 bg-white",
        success:
          "border-primary-soft-border bg-primary-soft text-primary",
        warning:
          "border-[#fde4af] bg-accent-soft text-accent-hover",
        info:
          "border-sky-200 bg-sky-50 text-sky-800",
        purple:
          "border-purple-200 bg-purple-50 text-purple-800",
        emerald:
          "border-transparent bg-primary text-white shadow-2xs",
        emeraldAccent:
          "border-transparent bg-primary text-white",
        emeraldSoft:
          "border-primary-soft-border bg-primary-soft text-primary font-bold",
        emeraldOutline:
          "border-border bg-white text-primary hover:border-primary"
      }
    },
    defaultVariants: {
      variant: "default"
    }
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
