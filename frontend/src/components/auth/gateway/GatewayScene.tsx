"use client";

import dynamic from "next/dynamic";
import { Component, type ErrorInfo, type ReactNode } from "react";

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
  return (
    <div className="gateway-scene" aria-hidden="true">
      <SceneBoundary>
        <Scene tozyModelUrl={tozyModelUrl} />
      </SceneBoundary>
    </div>
  );
}
