"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function AdminPortalEntryPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/?landing=admin");
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background text-foreground text-xs font-semibold">
      Opening Admin Portal...
    </div>
  );
}
