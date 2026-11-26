import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-xl text-sm font-bold ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d5c4d] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 cursor-pointer active:scale-[0.98]",
  {
    variants: {
      variant: {
        default:
          "bg-[#0d5c4d] text-white shadow-sm hover:bg-[#083e34] hover:shadow-md",
        destructive:
          "bg-rose-600 text-white shadow-sm hover:bg-rose-700",
        outline:
          "border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 shadow-sm",
        secondary:
          "bg-[#ecf8f5] text-[#0d5c4d] border border-[#c4e9e0] hover:bg-[#def3ee]",
        gold:
          "bg-[#f3b738] text-slate-950 font-extrabold shadow-sm hover:bg-[#e0a424]",
        ghost:
          "hover:bg-[#f2f6f4] text-slate-700 hover:text-[#0d5c4d]",
        link:
          "text-[#0d5c4d] underline-offset-4 hover:underline",
        success:
          "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700",
        emerald:
          "bg-[#064E3B] text-white shadow-xs hover:bg-[#047857] hover:shadow-sm active:scale-[0.98]",
        emeraldAccent:
          "bg-[#059669] text-white shadow-xs hover:bg-[#047857] active:scale-[0.98]",
        emeraldOutline:
          "border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] hover:border-[#059669] text-[#0F172A] shadow-2xs",
        emeraldSoft:
          "bg-[#D1FAE5] text-[#064E3B] border border-[#A7F3D0] hover:bg-[#A7F3D0]/80",
        emeraldGlass:
          "bg-white/15 hover:bg-white/25 text-white border border-white/20 backdrop-blur-xs"
      },
      size: {
        default: "h-11 px-5 py-2.5",
        sm: "h-8 rounded-lg px-3 text-xs",
        lg: "h-12 rounded-xl px-7 text-base",
        icon: "h-9 w-9 p-0"
      }
    },
    defaultVariants: {
      variant: "default",
      size: "default"
    }
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
