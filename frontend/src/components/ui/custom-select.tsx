"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

type ParsedItem =
  | { kind: "group"; label: string; key: string }
  | { kind: "option"; value: string; label: string; disabled?: boolean; key: string };

function extractText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (React.isValidElement(node)) {
    return extractText((node.props as { children?: React.ReactNode }).children);
  }
  return "";
}

function parseSelectChildren(children: React.ReactNode, prefix = "0"): ParsedItem[] {
  const items: ParsedItem[] = [];
  React.Children.forEach(children, (child, idx) => {
    if (child === null || child === undefined || typeof child === "boolean") return;
    if (Array.isArray(child)) {
      items.push(...parseSelectChildren(child, `${prefix}-${idx}`));
      return;
    }
    if (!React.isValidElement(child)) return;

    const props = child.props as {
      value?: string | number;
      label?: string;
      disabled?: boolean;
      children?: React.ReactNode;
    };

    if (child.type === React.Fragment) {
      items.push(...parseSelectChildren(props.children, `${prefix}-${idx}`));
      return;
    }

    if (child.type === "optgroup") {
      if (props.label) {
        items.push({ kind: "group", label: props.label, key: `grp-${prefix}-${idx}` });
      }
      items.push(...parseSelectChildren(props.children, `${prefix}-${idx}`));
      return;
    }

    if (child.type === "option") {
      const label = extractText(props.children).trim();
      const val = props.value !== undefined ? String(props.value) : label;
      items.push({
        kind: "option",
        value: val,
        label: label || val,
        disabled: Boolean(props.disabled),
        key: `opt-${prefix}-${idx}-${val}`,
      });
    }
  });
  return items;
}

export interface CustomSelectProps {
  value?: string | number | readonly string[];
  defaultValue?: string | number;
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  children?: React.ReactNode;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  name?: string;
  title?: string;
  "aria-label"?: string;
  dropdownClassName?: string;
  containerClassName?: string;
}

export function CustomSelect({
  value,
  defaultValue,
  onChange,
  children,
  className,
  disabled = false,
  id,
  name,
  title,
  "aria-label": ariaLabel,
  dropdownClassName,
  containerClassName = "w-full",
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [internalValue, setInternalValue] = useState<string>(
    defaultValue !== undefined ? String(defaultValue) : ""
  );
  const containerRef = useRef<HTMLDivElement>(null);

  const items = useMemo(() => parseSelectChildren(children), [children]);
  const options = useMemo(
    () => items.filter((i): i is Extract<ParsedItem, { kind: "option" }> => i.kind === "option"),
    [items]
  );

  const currentValue =
    value !== undefined
      ? Array.isArray(value)
        ? String(value[0] ?? "")
        : String(value)
      : internalValue;

  const selectedOption =
    options.find((o) => o.value === currentValue) || options[0];

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const handleSelect = (nextVal: string) => {
    if (value === undefined) {
      setInternalValue(nextVal);
    }
    setOpen(false);
    if (onChange) {
      const syntheticEvent = {
        target: { value: nextVal, name: name || "" },
        currentTarget: { value: nextVal, name: name || "" },
      } as React.ChangeEvent<HTMLSelectElement>;
      onChange(syntheticEvent);
    }
  };

  return (
    <div ref={containerRef} className={cn("relative", containerClassName)}>
      <button
        type="button"
        id={id}
        title={title}
        aria-label={ariaLabel}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={cn(
          "flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed",
          className
        )}
      >
        <span className="truncate flex-1 min-w-0">
          {selectedOption ? selectedOption.label : "Select..."}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 text-slate-500 shrink-0 transition-transform",
            open && "rotate-180"
          )}
        />
      </button>

      {open && (
        <div
          className={cn(
            "absolute left-0 mt-1 z-50 max-h-56 overflow-y-auto overflow-x-hidden rounded-xl bg-white border border-slate-200 shadow-lg py-1",
            containerClassName === "w-full"
              ? "right-0 min-w-full"
              : "min-w-full w-max max-w-[min(90vw,18rem)]",
            dropdownClassName
          )}
        >
          {items.map((item) => {
            if (item.kind === "group") {
              return (
                <div
                  key={item.key}
                  className="px-3 py-1 text-[10px] font-black uppercase tracking-wider text-slate-400 bg-slate-50/80 border-t first:border-t-0 border-slate-100"
                >
                  {item.label}
                </div>
              );
            }
            const isSelected = item.value === currentValue;
            return (
              <button
                key={item.key}
                type="button"
                disabled={item.disabled}
                onClick={() => handleSelect(item.value)}
                className={cn(
                  "w-full px-3 py-2 text-left text-xs leading-snug whitespace-normal break-words transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
                  isSelected
                    ? "bg-primary text-white font-semibold"
                    : "text-slate-800 hover:bg-primary-soft"
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
