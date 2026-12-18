"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  MessageSquare,
  X,
  Search,
  RefreshCw,
  ArrowRight,
  Lock,
  Sparkles,
  CheckCircle2,
} from "lucide-react";
import { useAppAuth, useAppUI } from "@/context/AppContext";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { getChatSocket } from "@/lib/socket";
import { TutorStudentChatModal } from "./TutorStudentChatModal";
import { UserAvatar } from "@/components/shared/UserAvatar";

interface ChatContact {
  id: string;
  profileId?: string;
  name: string;
  role: "teacher" | "student";
  subtitle: string;
  packageName: string;
  avatarUrl?: string | null;
  lastMessage?: string | null;
  lastMessageAt?: string | null;
  unreadCount: number;
  isOnline?: boolean;
}

interface FloatingChatWidgetProps {
  role: "student" | "teacher";
}

function formatShortTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (isToday) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function getInitials(name?: string | null): string {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "NZ";
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function FloatingChatWidget({ role }: FloatingChatWidgetProps) {
  const { currentUser, authUser, authToken } = useAppAuth();
  const { setCurrentView } = useAppUI();
  const queryClient = useQueryClient();
  const [isInboxOpen, setIsInboxOpen] = useState(false);
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [totalUnread, setTotalUnread] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeContact, setActiveContact] = useState<ChatContact | null>(null);

  const activeContactIdRef = useRef<string | null>(null);
  const isInboxOpenRef = useRef(false);
  const selfId = currentUser?.id || authUser?.id || (role === "student" ? "student_user" : "teacher_user");

  useEffect(() => {
    activeContactIdRef.current = activeContact?.id || null;
  }, [activeContact]);

  useEffect(() => {
    isInboxOpenRef.current = isInboxOpen;
  }, [isInboxOpen]);

  // Lazy-load chat contacts ONLY when the chat inbox is opened (deduplicated via React Query)
  const contactsQuery = useQuery({
    queryKey: queryKeys.chatContacts(selfId),
    queryFn: ({ signal }) => api.chat.getContacts(signal),
    enabled: Boolean(authToken) && isInboxOpen,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    let cancelled = false;
    const res = contactsQuery.data;
    if (!res) return;
    Promise.resolve().then(() => {
      if (cancelled) return;
      if (res.success && Array.isArray(res.data)) {
        const normalized: ChatContact[] = (
          res.data as Array<
            Omit<Partial<ChatContact>, "lastMessage"> & {
              peerUserId?: string;
              lastMessage?: string | { content?: string; createdAt?: string } | null;
            }
          >
        ).map((item) => {
          const lastMsgObj =
            item.lastMessage && typeof item.lastMessage === "object" ? item.lastMessage : null;
          return {
            id: String(item.id || item.peerUserId || ""),
            name: String(item.name || (role === "student" ? "Tutor" : "Student")),
            role: item.role || (role === "student" ? "teacher" : "student"),
            subtitle: item.subtitle || (role === "student" ? "Solo Tutor" : "Student"),
            avatarUrl: item.avatarUrl ?? null,
            packageName: item.packageName || "Direct Chat",
            lastMessage:
              typeof item.lastMessage === "string"
                ? item.lastMessage
                : String(lastMsgObj?.content || ""),
            lastMessageAt: item.lastMessageAt || lastMsgObj?.createdAt || null,
            unreadCount: Number(item.unreadCount || 0),
            isOnline: Boolean(item.isOnline),
          };
        });
        setContacts(normalized);
        const computedUnread = normalized.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
        setTotalUnread(typeof res.totalUnread === "number" ? res.totalUnread : computedUnread);
      } else if (!res.success) {
        setContacts([]);
        setTotalUnread(0);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [contactsQuery.data]);

  // Only show loading spinner when actively fetching while open; idle/disabled/error queries must never spin indefinitely
  const isLoading = isInboxOpen && contactsQuery.fetchStatus === "fetching" && contacts.length === 0;

  const fetchContacts = useCallback(
    async () => {
      if (!authToken) return;
      await queryClient.invalidateQueries({ queryKey: queryKeys.chatContacts(selfId) });
    },
    [authToken, queryClient, selfId]
  );

  // Real-time Socket.IO listener for instant unread badge & live online presence (no eager REST call on login)
  useEffect(() => {
    if (!authToken) return;

    const socket = getChatSocket(authToken);
    if (!socket) return;

    const handleNewMessage = (payload: {
      senderId?: string;
      receiverId?: string;
      message?: string;
      createdAt?: string;
    }) => {
      if (!payload?.senderId || !payload?.message) return;
      const myId = currentUser?.id || authUser?.id;
      const isFromPartner = payload.senderId !== myId;
      const partnerUid = isFromPartner ? payload.senderId : payload.receiverId;
      if (!partnerUid) return;

      let matched = false;
      setContacts((prev) => {
        const updated = prev.map((c) => {
          if (c.id !== partnerUid) return c;
          matched = true;
          const shouldIncrementUnread =
            isFromPartner && activeContactIdRef.current !== partnerUid;
          return {
            ...c,
            lastMessage: payload.message,
            lastMessageAt: payload.createdAt || new Date().toISOString(),
            unreadCount: shouldIncrementUnread ? c.unreadCount + 1 : c.unreadCount,
          };
        });

        if (matched) {
          const newTotal = updated.reduce((sum, item) => sum + item.unreadCount, 0);
          setTotalUnread(newTotal);
          return [...updated].sort((a, b) => {
            if (a.lastMessageAt && b.lastMessageAt) {
              return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
            }
            return 0;
          });
        }
        return prev;
      });

      if (!matched && isFromPartner && activeContactIdRef.current !== partnerUid) {
        setTotalUnread((u) => u + 1);
        if (isInboxOpenRef.current) {
          void fetchContacts();
        }
      }
    };

    const handlePresence = (payload: { userId?: string; isOnline?: boolean }) => {
      if (!payload?.userId) return;
      setContacts((prev) =>
        prev.map((c) =>
          c.id === payload.userId ? { ...c, isOnline: Boolean(payload.isOnline) } : c
        )
      );
    };

    socket.on("chat:message", handleNewMessage);
    socket.on("chat:presence", handlePresence);

    return () => {
      socket.off("chat:message", handleNewMessage);
      socket.off("chat:presence", handlePresence);
    };
  }, [authToken, currentUser?.id, authUser?.id, fetchContacts]);

  const filteredContacts = contacts.filter((c) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.subtitle.toLowerCase().includes(q) ||
      c.packageName.toLowerCase().includes(q)
    );
  });

  const selfName = currentUser?.name || authUser?.name || (role === "student" ? "Student" : "Teacher");

  const handleOpenChat = (contact: ChatContact) => {
    setIsInboxOpen(false);
    setActiveContact(contact);
  };

  const handleCloseChat = () => {
    setActiveContact(null);
    void queryClient.invalidateQueries({ queryKey: queryKeys.chatContacts(selfId) });
  };

  return (
    <>
      {/* Bottom-Right Floating Chat Inbox Popover */}
      {isInboxOpen && (
        <div
          className="fixed bottom-22 right-4 sm:right-6 z-40 w-[calc(100vw-2rem)] sm:w-[370px] max-h-[520px] bg-white rounded-3xl shadow-2xl border border-slate-200/90 flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-3 duration-200"
          role="dialog"
          aria-label={role === "student" ? "Enrolled Tutor Messages" : "Enrolled Student Messages"}
        >
          {/* Inbox Header */}
          <div className="px-4 py-3.5 bg-gradient-to-r from-primary to-emerald-700 text-white flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center">
                <MessageSquare className="h-4.5 w-4.5 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-black tracking-tight leading-tight">
                    {role === "student" ? "Tutor Chat" : "Student Chat"}
                  </h3>
                  {totalUnread > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-400 text-foreground text-[10px] font-black">
                      {totalUnread} new
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-emerald-100/90 font-medium">
                  {role === "student"
                    ? "Direct 1-on-1 chat with enrolled tutors"
                    : "Messages from enrolled students"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void fetchContacts()}
                disabled={isLoading}
                className="p-1.5 rounded-xl hover:bg-white/15 text-emerald-100 hover:text-white transition-colors cursor-pointer"
                title="Refresh conversations"
              >
                <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => setIsInboxOpen(false)}
                className="p-1.5 rounded-xl hover:bg-white/15 text-emerald-100 hover:text-white transition-colors cursor-pointer"
                aria-label="Close chat list"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Search bar (shown when there are contacts) */}
          {contacts.length > 0 && (
            <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50/70">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={role === "student" ? "Search enrolled tutors..." : "Search enrolled students..."}
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:border-emerald-500"
                />
              </div>
            </div>
          )}

          {/* Contact List Body */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 bg-white">
            {isLoading && contacts.length === 0 ? (
              <div className="py-12 px-6 flex flex-col items-center justify-center text-center gap-2.5">
                <div className="h-7 w-7 rounded-full border-3 border-emerald-600 border-t-transparent animate-spin" />
                <p className="text-xs font-semibold text-slate-500">Loading your conversations...</p>
              </div>
            ) : contactsQuery.isError && contacts.length === 0 ? (
              <div className="py-10 px-6 flex flex-col items-center justify-center text-center gap-2.5">
                <p className="text-xs font-bold text-rose-600">Could not load conversations.</p>
                <button
                  type="button"
                  onClick={() => void fetchContacts()}
                  className="px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : filteredContacts.length > 0 ? (
              filteredContacts.map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  onClick={() => handleOpenChat(contact)}
                  className="w-full px-4 py-3 flex items-center gap-3 hover:bg-emerald-50/60 transition-colors text-left cursor-pointer group"
                >
                  <div className="relative shrink-0">
                    <UserAvatar
                      src={contact.avatarUrl}
                      name={contact.name}
                      initials={getInitials(contact.name)}
                      fallbackClassName={
                        role === "student"
                          ? "bg-gradient-to-br from-primary to-emerald-600"
                          : "bg-gradient-to-br from-blue-600 to-indigo-600"
                      }
                      className="h-11 w-11 rounded-2xl shadow-xs"
                      textClassName="font-black text-white text-xs"
                    />
                    {contact.isOnline && (
                      <span
                        className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-500 border-2 border-white"
                        title="Online now"
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-black text-slate-900 truncate group-hover:text-primary transition-colors">
                        {contact.name}
                      </p>
                      {contact.lastMessageAt && (
                        <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                          {formatShortTime(contact.lastMessageAt)}
                        </span>
                      )}
                    </div>

                    <p className="text-[11px] font-semibold text-emerald-700 truncate">
                      {contact.packageName}
                    </p>

                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-[11px] text-slate-500 truncate">
                        {contact.lastMessage || `Tap to message ${(contact.name || "User").split(" ")[0]}`}
                      </p>
                      {contact.unreadCount > 0 && (
                        <span className="h-5 min-w-5 px-1.5 rounded-full bg-emerald-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                          {contact.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              ))
            ) : contacts.length > 0 ? (
              <div className="py-10 px-6 text-center">
                <p className="text-xs font-bold text-slate-500">No matching conversations found.</p>
              </div>
            ) : (
              /* Empty State */
              <div className="py-9 px-6 flex flex-col items-center justify-center text-center">
                <div className="h-14 w-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mb-3">
                  {role === "student" ? (
                    <Lock className="h-6 w-6 text-emerald-700" />
                  ) : (
                    <MessageSquare className="h-6 w-6 text-emerald-700" />
                  )}
                </div>
                <h4 className="text-sm font-black text-slate-900 mb-1">
                  {role === "student" ? "No Enrolled Tutors Yet" : "No Enrolled Students Yet"}
                </h4>
                <p className="text-xs text-slate-500 leading-relaxed mb-4 max-w-[260px]">
                  {role === "student"
                    ? "Enroll in a tutor's tuition plan to unlock direct 1-on-1 messaging anytime."
                    : "Students enrolled in your active tuition plans or courses will appear here."}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setIsInboxOpen(false);
                    setCurrentView("connect");
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-emerald-800 text-white text-xs font-black transition-all shadow-xs cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{role === "student" ? "Find Tutors & Plans" : "View Tuition Plans"}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Footer Bar */}
          {contacts.length > 0 && (
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px]">
              <span className="text-slate-500 font-semibold flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                <span>
                  {contacts.length} {role === "student" ? "enrolled tutor" : "enrolled student"}
                  {contacts.length === 1 ? "" : "s"}
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsInboxOpen(false);
                  setCurrentView("connect");
                }}
                className="font-bold text-primary hover:underline cursor-pointer"
              >
                {role === "student" ? "Find More Tutors →" : "All Subscribers →"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Bottom-Right Modern Trendy Floating Chat Launcher */}
      <div className="fixed bottom-5 right-5 z-40 flex items-center gap-2.5 group/launcher">
        {/* Sleek Floating Hover Label Pill (Desktop) */}
        {!isInboxOpen && (
          <div className="hidden sm:flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-foreground/95 backdrop-blur-md text-white text-xs font-bold shadow-lg shadow-emerald-950/20 border border-emerald-400/20 opacity-0 translate-x-2 pointer-events-none group-hover/launcher:opacity-100 group-hover/launcher:translate-x-0 transition-all duration-200">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>{role === "student" ? "Tutor Chat" : "Student Chat"}</span>
          </div>
        )}

        <button
          type="button"
          onClick={() => setIsInboxOpen((prev) => !prev)}
          className="relative h-14 w-14 rounded-[20px] bg-gradient-to-br from-primary via-primary to-secondary text-white shadow-[0_14px_30px_-6px_rgba(23,55,101,0.5)] hover:shadow-[0_18px_36px_-6px_rgba(101,185,242,0.55)] border border-white/25 flex items-center justify-center transition-all duration-300 hover:-translate-y-0.5 hover:scale-105 active:scale-95 cursor-pointer group"
          title={role === "student" ? "Chat with Enrolled Tutors" : "Chat with Enrolled Students"}
          aria-label="Open Chat"
        >
          {/* Ambient Soft Glow Halo */}
          {!isInboxOpen && (
            <span
              aria-hidden="true"
              className="absolute -inset-1 rounded-[24px] bg-gradient-to-tr from-emerald-500/35 via-teal-400/25 to-cyan-300/35 blur-md opacity-70 group-hover:opacity-100 transition-opacity duration-300 -z-10"
            />
          )}

          {/* Top-Right Specular Glass Sheen */}
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-[19px] bg-gradient-to-tr from-transparent via-white/5 to-white/25 pointer-events-none"
          />

          {isInboxOpen ? (
            <X className="relative z-10 h-6 w-6 transition-transform duration-300 rotate-0 group-hover:rotate-90" />
          ) : (
            /* Modern Filled Organic Chat Bubble SVG with Typing Dots */
            <svg
              viewBox="0 0 28 28"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="relative z-10 h-7 w-7 drop-shadow-xs transition-transform duration-300 group-hover:scale-110"
            >
              <path
                d="M14 3C7.925 3 3 7.365 3 12.75C3 15.61 4.39 18.18 6.6 19.95C6.87 20.17 7.01 20.51 6.96 20.85L6.42 24.16C6.33 24.72 6.91 25.13 7.41 24.87L10.89 23.04C11.17 22.89 11.49 22.85 11.8 22.91C12.51 23.04 13.25 23.11 14 23.11C20.075 23.11 25 18.745 25 13.36C25 7.975 20.075 3 14 3Z"
                fill="white"
              />
              <circle cx="10" cy="13.1" r="1.45" fill="var(--color-primary)" className="transition-transform duration-300 group-hover:-translate-y-0.5" />
              <circle cx="14" cy="13.1" r="1.45" fill="var(--color-secondary-hover)" className="transition-transform duration-300 delay-75 group-hover:-translate-y-0.5" />
              <circle cx="18" cy="13.1" r="1.45" fill="var(--color-secondary)" className="transition-transform duration-300 delay-150 group-hover:-translate-y-0.5" />
            </svg>
          )}

          {/* Unread Message Count Badge */}
          {!isInboxOpen && totalUnread > 0 && (
            <span className="absolute -top-1.5 -right-1.5 h-5.5 min-w-5.5 px-1.5 rounded-full bg-gradient-to-r from-rose-500 to-pink-500 text-white text-[10px] font-black flex items-center justify-center ring-2 ring-white shadow-md">
              {totalUnread > 99 ? "99+" : totalUnread}
            </span>
          )}
        </button>
      </div>

      {/* Active 1-on-1 Chat Modal */}
      {activeContact && (
        <TutorStudentChatModal
          isOpen={Boolean(activeContact)}
          onClose={handleCloseChat}
          teacher={
            role === "student"
              ? {
                  id: activeContact.id,
                  name: activeContact.name,
                  subject: activeContact.subtitle,
                  initials: getInitials(activeContact.name),
                  avatarColor: "bg-emerald-600",
                  avatarUrl: activeContact.avatarUrl,
                }
              : {
                  id: selfId,
                  name: selfName,
                  subject: "Tutor",
                  initials: getInitials(selfName),
                  avatarColor: "bg-emerald-600",
                  avatarUrl: authUser?.avatarUrl || currentUser?.avatar || null,
                }
          }
          student={
            role === "student"
              ? {
                  id: selfId,
                  name: selfName,
                  grade: currentUser?.grade || "Student",
                  initials: getInitials(selfName),
                  avatarColor: "bg-emerald-700",
                  avatarUrl: authUser?.avatarUrl || currentUser?.avatar || null,
                }
              : {
                  id: activeContact.id,
                  name: activeContact.name,
                  grade: activeContact.subtitle,
                  initials: getInitials(activeContact.name),
                  avatarColor: "bg-blue-600",
                  avatarUrl: activeContact.avatarUrl,
                }
          }
          isEnrolled={true}
          currentUserRole={role}
          packageName={activeContact.packageName}
          onEnrollClick={() => {
            setActiveContact(null);
            setCurrentView("connect");
          }}
        />
      )}
    </>
  );
}
