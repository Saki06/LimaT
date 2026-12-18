"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function SuperAdminPortalEntryPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/?landing=super_admin");
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background text-foreground text-xs font-semibold">
      Opening Super Admin Portal...
    </div>
  );
}
