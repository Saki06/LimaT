"use client";

import React, { useState, useEffect } from "react";
import { API_BASE_URL } from "@/lib/api";

interface UserAvatarProps {
  src?: string | null;
  name?: string;
  initials?: string;
  fallbackClassName?: string;
  className?: string;
  textClassName?: string;
}

function resolveAvatarSrc(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (
    trimmed.startsWith("data:") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("blob:")
  ) {
    return trimmed;
  }

  // Relative backend API path like /api/super-admin/avatars/... or /uploads/...
  if (trimmed.startsWith("/api/") || trimmed.startsWith("/uploads/")) {
    const backendOrigin = API_BASE_URL.replace(/\/api\/?$/, "");
    return `${backendOrigin}${trimmed}`;
  }

  // Local public image path (e.g. /images/...)
  if (trimmed.startsWith("/")) {
    return trimmed;
  }

  return trimmed;
}

function deriveInitials(name?: string, explicitInitials?: string): string {
  if (explicitInitials && explicitInitials.trim()) {
    return explicitInitials.trim().substring(0, 2).toUpperCase();
  }
  const parts = (name || "U").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Reusable profile photo renderer used across Chat, Find Tutors, Courses, Subscribers, and Profiles.
 * Displays the user's uploaded profile image whenever available, falling back cleanly to initials.
 */
export function UserAvatar({
  src,
  name = "User",
  initials,
  fallbackClassName = "bg-[#0d5c4d]",
  className = "h-10 w-10 rounded-xl",
  textClassName = "text-sm font-bold text-white",
}: UserAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const resolvedSrc = resolveAvatarSrc(src);

  useEffect(() => {
    setImgError(false);
  }, [resolvedSrc]);

  if (resolvedSrc && !imgError) {
    return (
      <div className={`${className} overflow-hidden shrink-0 bg-slate-100 ring-1 ring-slate-200/70`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={resolvedSrc}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`${className} ${fallbackClassName} ${textClassName} flex items-center justify-center shrink-0 select-none`}
      aria-label={name}
    >
      {deriveInitials(name, initials)}
    </div>
  );
}
