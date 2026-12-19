"use client";

import dynamic from "next/dynamic";
import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from "react";

const Scene = dynamic(() => import("./LearningScene"), {
  ssr: false,
  loading: () => null,
});

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Unable to render the Newtoz 3D scene:", error, info);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function GatewayScene({ tozyModelUrl }: { tozyModelUrl?: string }) {
  // Avoid downloading Three.js / WebGL (~1 MB) on mobile viewports or when reduced motion is preferred,
  // and defer mounting on desktop until idle so the decorative 3D canvas never competes with LCP/TBT.
  const [shouldLoadScene, setShouldLoadScene] = useState(false);

  useEffect(() => {
    const isDesktop = window.matchMedia("(min-width: 768px)").matches;
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!isDesktop || prefersReducedMotion) return;

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === "function") {
      const id = win.requestIdleCallback(() => setShouldLoadScene(true), { timeout: 1500 });
      return () => win.cancelIdleCallback?.(id);
    }

    const timer = window.setTimeout(() => setShouldLoadScene(true), 1200);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="gateway-scene" aria-hidden="true">
      {shouldLoadScene ? (
        <SceneBoundary>
          <Scene tozyModelUrl={tozyModelUrl} />
        </SceneBoundary>
      ) : (
        <div className="gateway-scene-fallback" />
      )}
    </div>
  );
}
