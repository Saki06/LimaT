"use client";

import { useRef, type PointerEvent, type ReactNode } from "react";

export function PortalPanel({
  children,
  className,
}: {
  children: ReactNode;
  className: string;
  index: number;
}) {
  const panel = useRef<HTMLDivElement>(null);

  function tilt(event: PointerEvent<HTMLDivElement>) {
    if (
      event.pointerType !== "mouse" ||
      !panel.current ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    panel.current.style.setProperty("--tilt-x", `${-y * 7}deg`);
    panel.current.style.setProperty("--tilt-y", `${x * 7}deg`);
    panel.current.style.setProperty("--light-x", `${(x + 0.5) * 100}%`);
    panel.current.style.setProperty("--light-y", `${(y + 0.5) * 100}%`);
  }

  function resetTilt() {
    panel.current?.style.setProperty("--tilt-x", "0deg");
    panel.current?.style.setProperty("--tilt-y", "0deg");
  }

  return (
    <div className="portal-panel-wrap">
      <div
        ref={panel}
        className={`portal-panel ${className}`}
        onPointerMove={tilt}
        onPointerLeave={resetTilt}
      >
        {children}
      </div>
    </div>
  );
}
