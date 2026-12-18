 "use client";

import React from "react";
import { useRouter } from "next/navigation";
import { LandingView } from "@/components/auth/LandingView";
import { ToastContainer } from "@/components/ui/toast";
import { useAppUI } from "@/context/AppContext";
import { workspaceHref } from "@/lib/navigation";

export default function StudentPortalPage() {
  const router = useRouter();
  const { theme } = useAppUI();

  return (
    <div className={theme === "dark" ? "dark bg-slate-950" : "bg-background"}>
      <LandingView onEnterApp={(role) => {
        router.push(workspaceHref(role));
      }} />
      <ToastContainer />
    </div>
  );
}
