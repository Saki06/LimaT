"use client";

import { motion, useReducedMotion } from "motion/react";
import { useRef, type PointerEvent, type ReactNode } from "react";

export function PortalPanel({
  children,
  className,
  index,
}: {
  children: ReactNode;
  className: string;
  index: number;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();

  function tilt(event: PointerEvent<HTMLDivElement>) {
    if (reducedMotion || event.pointerType !== "mouse" || !panel.current) return;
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
    <motion.div
      className="portal-panel-wrap"
      initial={reducedMotion ? false : { opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.55, delay: reducedMotion ? 0 : index * 0.09 }}
    >
      <div
        ref={panel}
        className={`portal-panel ${className}`}
        onPointerMove={tilt}
        onPointerLeave={resetTilt}
      >
        {children}
      </div>
    </motion.div>
  );
}
