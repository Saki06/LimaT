import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-xl text-sm font-bold ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 cursor-pointer active:scale-[0.98]",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-white shadow-sm hover:bg-primary-hover hover:shadow-md",
        destructive:
          "bg-rose-600 text-white shadow-sm hover:bg-rose-700",
        outline:
          "border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 shadow-sm",
        secondary:
          "bg-primary-soft text-primary border border-primary-soft-border hover:bg-primary-soft-border",
        gold:
          "bg-accent text-primary font-extrabold shadow-sm hover:bg-accent-pressed",
        ghost:
          "hover:bg-primary-soft text-slate-700 hover:text-primary",
        link:
          "text-primary underline-offset-4 hover:underline",
        success:
          "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700",
        emerald:
          "bg-primary text-white shadow-xs hover:bg-primary-hover hover:shadow-sm active:scale-[0.98]",
        emeraldAccent:
          "bg-primary text-white shadow-xs hover:bg-primary-hover active:scale-[0.98]",
        emeraldOutline:
          "border border-border bg-white hover:bg-background hover:border-primary text-foreground shadow-2xs",
        emeraldSoft:
          "bg-primary-soft text-primary border border-primary-soft-border hover:bg-primary-soft-border/80",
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
