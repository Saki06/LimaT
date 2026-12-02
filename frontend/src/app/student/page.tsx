"use client";

import React from "react";
import { LandingView } from "@/components/auth/LandingView";
import { ToastContainer } from "@/components/ui/toast";
import { useAppAuth, useAppUI } from "@/context/AppContext";

export default function StudentPortalPage() {
  const { setIsLanding } = useAppAuth();
  const { theme, setCurrentView } = useAppUI();

  return (
    <div className={theme === "dark" ? "dark bg-slate-950" : "bg-[#fbfcfb]"}>
      <LandingView initialPortal="student" onEnterApp={(role) => {
        setCurrentView("dashboard");
        setIsLanding(false);
        // A full navigation avoids the provider's URL synchronization racing the router.
        window.location.assign(`/?portal=${role}&view=dashboard`);
      }} />
      <ToastContainer />
    </div>
  );
}
