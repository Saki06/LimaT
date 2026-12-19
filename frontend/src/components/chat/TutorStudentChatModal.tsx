"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Send,
  Lock,
  CheckCircle2,
  X,
  Sparkles,
  Clock,
  Video,
  RefreshCw,
} from "lucide-react";
import { api } from "@/lib/api";
import { getSafeHttpUrl } from "@/lib/utils";
import { getChatSocket } from "@/lib/socket";
import { UserAvatar } from "@/components/shared/UserAvatar";

export interface ChatParticipant {
  id: string;
  name: string;
  title?: string;
  subject?: string;
  grade?: string;
  avatarColor?: string;
  initials?: string;
  avatarUrl?: string | null;
  meetUrl?: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderRole: "student" | "teacher";
  senderName: string;
  text: string;
  timestamp: string;
  status: "sent" | "delivered" | "read";
  isAutoReply?: boolean;
}

interface TutorStudentChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  teacher: ChatParticipant;
  student: ChatParticipant;
  isEnrolled: boolean;
  currentUserRole: "student" | "teacher";
  packageName?: string;
  onEnrollClick?: () => void;
}

interface BackendMsgResponse {
  id: string;
  senderId: string;
  receiverId: string;
  content?: string;
  message?: string;
  readAt?: string | null;
  createdAt: string;
}

export function TutorStudentChatModal({
  isOpen,
  onClose,
  teacher,
  student,
  isEnrolled: initialIsEnrolled,
  currentUserRole,
  packageName,
  onEnrollClick,
}: TutorStudentChatModalProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [isPartnerTyping, setIsPartnerTyping] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [partnerOnline, setPartnerOnline] = useState<boolean | null>(null);
  const [fetchedPartnerAvatarUrl, setFetchedPartnerAvatarUrl] = useState<string | null>(null);
  const [backendEnrolled, setBackendEnrolled] = useState<boolean | null>(null);
  const [activePlanTitle, setActivePlanTitle] = useState<string>(packageName || "Tuition Plan");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selfTypingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastServerTimestampRef = useRef<string | null>(null);
  const resolvedPartnerUserIdRef = useRef<string | null>(null);
  const isFetchingRef = useRef<boolean>(false);
  const isSocketLiveRef = useRef<boolean>(false);
  const tempMsgSeqRef = useRef<number>(0);

  // Partner ID depends on who the user is
  const partnerId = currentUserRole === "student" ? teacher.id : student.id;
  const partnerName = currentUserRole === "student" ? teacher.name : student.name;
  const currentSenderId = currentUserRole === "student" ? student.id : teacher.id;
  const currentSenderName = currentUserRole === "student" ? student.name : teacher.name;

  // Local storage key for offline caching
  const chatStorageKey = `newtoz_tutor_chat_${teacher.id}_${student.id}`;

  // Effective enrollment status: backend check takes priority if returned, else props
  const effectiveIsEnrolled = backendEnrolled !== null ? backendEnrolled : initialIsEnrolled;

  // Transform a single backend DB message into UI format
  const formatSingleMessage = useCallback(
    (m: BackendMsgResponse): ChatMessage => {
      const canonicalPartner = resolvedPartnerUserIdRef.current;
      const isFromPartner =
        m.senderId === partnerId || (canonicalPartner !== null && m.senderId === canonicalPartner);

      const senderRole: "student" | "teacher" = isFromPartner
        ? currentUserRole === "student"
          ? "teacher"
          : "student"
        : currentUserRole;

      const senderName = senderRole === "student" ? student.name : teacher.name;
      const timeStr = new Date(m.createdAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });

      return {
        id: m.id,
        senderId: m.senderId,
        senderRole,
        senderName,
        text: m.content ?? m.message ?? "",
        timestamp: timeStr,
        status: m.readAt ? "read" : "delivered",
      };
    },
    [partnerId, currentUserRole, student.name, teacher.name]
  );

  // Fetch messages from backend database (initial load + HTTP fallback when WebSocket is offline)
  const syncMessagesFromDb = useCallback(
    async (isInitial = false) => {
      if (!partnerId || isFetchingRef.current) return;
      isFetchingRef.current = true;
      try {
        if (isInitial) setIsSyncing(true);

        const useIncremental = !isInitial && Boolean(lastServerTimestampRef.current);
        const res = await api.chat.getMessages(
          partnerId,
          useIncremental
            ? { after: lastServerTimestampRef.current || undefined, skipEnrollment: true }
            : undefined
        );

        if (res && res.success) {
          if (typeof res.partnerUserId === "string") {
            resolvedPartnerUserIdRef.current = res.partnerUserId;
          }
          if (typeof res.partnerOnline === "boolean") {
            setPartnerOnline(res.partnerOnline);
          }
          if (typeof res.partnerAvatarUrl === "string" || res.partnerAvatarUrl === null) {
            setFetchedPartnerAvatarUrl(res.partnerAvatarUrl);
          }
          if (typeof res.isEnrolled === "boolean") {
            setBackendEnrolled(res.isEnrolled);
          }
          if (res.packageName) {
            setActivePlanTitle(res.packageName);
          }

          if (Array.isArray(res.data) && res.data.length > 0) {
            const orderedRaw = [...(res.data as BackendMsgResponse[])].sort((a, b) => {
              const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
              const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
              return ta - tb;
            });
            const latestItem = orderedRaw[orderedRaw.length - 1];
            if (latestItem?.createdAt) {
              lastServerTimestampRef.current = latestItem.createdAt;
            }

            const formatted: ChatMessage[] = orderedRaw.map(formatSingleMessage);

            if (useIncremental) {
              setMessages((prev) => {
                const existingIds = new Set(prev.map((m) => m.id));
                const fresh = formatted.filter((m) => !existingIds.has(m.id));
                if (fresh.length === 0) return prev;
                const merged = [...prev, ...fresh];
                try {
                  localStorage.setItem(chatStorageKey, JSON.stringify(merged));
                } catch { }
                return merged;
              });
            } else {
              setMessages(formatted);
              try {
                localStorage.setItem(chatStorageKey, JSON.stringify(formatted));
              } catch { }
            }
            return;
          }
        }
      } catch {
        // Offline or network error: fallback to localStorage
      } finally {
        isFetchingRef.current = false;
        if (isInitial) setIsSyncing(false);
      }

      // If database returned 0 messages on initial load and user is enrolled, show cached or welcome message
      if (isInitial) {
        try {
          const stored = localStorage.getItem(chatStorageKey);
          if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setMessages(parsed);
              return;
            }
          }
        } catch { }

        if (effectiveIsEnrolled) {
          const initialGreeting: ChatMessage = {
            id: `msg_welcome_${Date.now()}`,
            senderId: teacher.id,
            senderRole: "teacher",
            senderName: teacher.name,
            text: `Welcome ${student.name.split(" ")[0]}! 👋 As an enrolled student in my tuition program, you have direct 1-on-1 chat access. Ask your subject questions, homework doubts, or exam queries here anytime.`,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            status: "read",
          };
          setMessages([initialGreeting]);
        } else {
          setMessages([]);
        }
      }
    },
    [
      partnerId,
      formatSingleMessage,
      chatStorageKey,
      effectiveIsEnrolled,
      teacher.id,
      teacher.name,
      student.name,
    ]
  );

  // Real-time Socket.IO subscription (instant messaging, typing indicators, read receipts, presence)
  useEffect(() => {
    if (!isOpen || !partnerId) return;

    const socket = getChatSocket();
    if (!socket) return;

    const handleConnect = () => {
      isSocketLiveRef.current = true;
      socket.emit(
        "chat:presence:check",
        { partnerId },
        (res?: { partnerUserId?: string; isOnline?: boolean }) => {
          if (res?.partnerUserId) {
            resolvedPartnerUserIdRef.current = res.partnerUserId;
          }
          if (typeof res?.isOnline === "boolean") {
            setPartnerOnline(res.isOnline);
          }
        }
      );
    };

    const handleDisconnect = () => {
      isSocketLiveRef.current = false;
    };

    const isMatchingPartner = (uid: string): boolean => {
      if (!uid) return false;
      return uid === partnerId || uid === resolvedPartnerUserIdRef.current;
    };

    const handleIncomingMessage = (payload: BackendMsgResponse) => {
      if (!payload?.id) return;
      const belongsToThread =
        isMatchingPartner(payload.senderId) || isMatchingPartner(payload.receiverId);
      if (!belongsToThread) return;

      if (payload.createdAt) {
        lastServerTimestampRef.current = payload.createdAt;
      }

      const formatted = formatSingleMessage(payload);

      setMessages((prev) => {
        if (prev.some((m) => m.id === formatted.id)) return prev;

        // Replace optimistic message if it was just sent by us with matching text
        const optimisticIdx = prev.findIndex(
          (m) =>
            m.id.startsWith("msg_temp_") &&
            m.senderRole === formatted.senderRole &&
            m.text === formatted.text
        );
        const next =
          optimisticIdx >= 0
            ? prev.map((m, idx) => (idx === optimisticIdx ? formatted : m))
            : [...prev, formatted];

        try {
          localStorage.setItem(chatStorageKey, JSON.stringify(next));
        } catch { }
        return next;
      });

      // If received from partner while modal is open, clear typing indicator and send read receipt immediately
      if (isMatchingPartner(payload.senderId)) {
        setIsPartnerTyping(false);
        socket.emit("chat:read", { partnerId });
      }
    };

    const handlePartnerTyping = (payload: { senderId?: string; isTyping?: boolean }) => {
      if (!payload?.senderId || !isMatchingPartner(payload.senderId)) return;
      setIsPartnerTyping(Boolean(payload.isTyping));
      if (typingClearTimerRef.current) clearTimeout(typingClearTimerRef.current);
      if (payload.isTyping) {
        typingClearTimerRef.current = setTimeout(() => {
          setIsPartnerTyping(false);
        }, 3500);
      }
    };

    const handleMessagesRead = (payload: { readerId?: string }) => {
      if (!payload?.readerId || !isMatchingPartner(payload.readerId)) return;
      setMessages((prev) => {
        const updated = prev.map((m) =>
          m.senderRole === currentUserRole ? { ...m, status: "read" as const } : m
        );
        try {
          localStorage.setItem(chatStorageKey, JSON.stringify(updated));
        } catch { }
        return updated;
      });
    };

    const handlePresence = (payload: { userId?: string; isOnline?: boolean }) => {
      if (!payload?.userId || !isMatchingPartner(payload.userId)) return;
      setPartnerOnline(Boolean(payload.isOnline));
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("chat:message", handleIncomingMessage);
    socket.on("chat:typing", handlePartnerTyping);
    socket.on("chat:read", handleMessagesRead);
    socket.on("chat:presence", handlePresence);

    if (socket.connected) {
      handleConnect();
    }

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("chat:message", handleIncomingMessage);
      socket.off("chat:typing", handlePartnerTyping);
      socket.off("chat:read", handleMessagesRead);
      socket.off("chat:presence", handlePresence);
      if (typingClearTimerRef.current) clearTimeout(typingClearTimerRef.current);
      if (selfTypingStopTimerRef.current) clearTimeout(selfTypingStopTimerRef.current);
      setIsPartnerTyping(false);
    };
  }, [isOpen, partnerId, currentUserRole, chatStorageKey, formatSingleMessage]);

  // Initial cache hydration + DB load + fallback polling ONLY when WebSocket is disconnected
  useEffect(() => {
    if (!isOpen) {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      lastServerTimestampRef.current = null;
      return;
    }

    let cancelled = false;

    // Hydrate from local cache asynchronously inside effect callback for React 19 compliance
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const stored = localStorage.getItem(chatStorageKey);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setMessages(parsed);
          }
        }
      } catch { }
    });

    const scheduleFallbackPoll = () => {
      if (cancelled) return;
      pollTimerRef.current = setTimeout(async () => {
        if (cancelled) return;
        // Skip HTTP polling completely while real-time WebSocket is connected
        if (!isSocketLiveRef.current && (typeof document === "undefined" || !document.hidden)) {
          await syncMessagesFromDb(false);
        }
        scheduleFallbackPoll();
      }, 5000);
    };

    queueMicrotask(() => {
      if (cancelled) return;
      syncMessagesFromDb(true).then(() => {
        if (!cancelled) {
          scheduleFallbackPoll();
        }
      });
    });

    return () => {
      cancelled = true;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, [isOpen, chatStorageKey, syncMessagesFromDb]);

  // Auto scroll to bottom
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      if (effectiveIsEnrolled) {
        setTimeout(() => inputRef.current?.focus(), 150);
      }
    }
  }, [isOpen, messages, isPartnerTyping, effectiveIsEnrolled]);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Emit live typing indicator when user types
  const handleInputChange = (value: string) => {
    setInputText(value);
    const socket = getChatSocket();
    if (!socket?.connected || !effectiveIsEnrolled) return;

    socket.emit("chat:typing", { receiverId: partnerId, isTyping: value.trim().length > 0 });
    if (selfTypingStopTimerRef.current) clearTimeout(selfTypingStopTimerRef.current);
    if (value.trim().length > 0) {
      selfTypingStopTimerRef.current = setTimeout(() => {
        socket.emit("chat:typing", { receiverId: partnerId, isTyping: false });
      }, 1800);
    }
  };

  // Quick prompt chips
  const quickPrompts = [
    "📚 Question about today's live class",
    "📝 Can you explain the last assignment question?",
    "📅 When is our next paper class discussion?",
    "💡 Please share additional revision notes",
  ];

  // Send message over Real-Time WebSocket (with automatic REST API fallback)
  const handleSendMessage = async (textToSend?: string) => {
    const content = (textToSend || inputText).trim();
    if (!content || !effectiveIsEnrolled) return;

    tempMsgSeqRef.current += 1;
    const tempId = `msg_temp_${tempMsgSeqRef.current}`;
    const newMsg: ChatMessage = {
      id: tempId,
      senderId: currentSenderId,
      senderRole: currentUserRole,
      senderName: currentSenderName,
      text: content,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      status: "delivered",
    };

    // Optimistically update UI immediately
    setMessages((prev) => {
      const updated = [...prev, newMsg];
      try {
        localStorage.setItem(chatStorageKey, JSON.stringify(updated));
      } catch { }
      return updated;
    });
    setInputText("");

    const socket = getChatSocket();
    if (socket?.connected) {
      socket.emit("chat:typing", { receiverId: partnerId, isTyping: false });
      socket.emit(
        "chat:send",
        { receiverId: partnerId, message: content },
        (res?: {
          success?: boolean;
          isEnrolled?: boolean;
          data?: BackendMsgResponse;
        }) => {
          if (res?.success && res.data) {
            if (res.data.createdAt) {
              lastServerTimestampRef.current = res.data.createdAt;
            }
            setMessages((prev) => {
              const updated = prev.map((m) =>
                m.id === tempId ? { ...m, id: res.data!.id, status: "delivered" as const } : m
              );
              try {
                localStorage.setItem(chatStorageKey, JSON.stringify(updated));
              } catch { }
              return updated;
            });
          } else if (res?.isEnrolled === false) {
            setBackendEnrolled(false);
          }
        }
      );
      return;
    }

    // Fallback to REST API when WebSocket is unavailable (e.g. serverless)
    try {
      const res = await api.chat.sendMessage({
        receiverId: partnerId,
        message: content,
      });

      if (res && res.success && res.data) {
        if (res.data.createdAt) {
          lastServerTimestampRef.current = res.data.createdAt;
        }
        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, id: res.data.id, status: "delivered" } : m))
        );
      } else if (res && res.isEnrolled === false) {
        setBackendEnrolled(false);
      }
    } catch (err) {
      console.warn("Backend chat send offline, saved locally:", err);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200/80 flex flex-col overflow-hidden transition-all max-h-[90vh] h-[680px]"
        role="dialog"
        aria-modal="true"
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-emerald-50/70 via-slate-50/40 to-white">
          <div className="flex items-center gap-3">
            <div className="relative">
              <UserAvatar
                src={
                  fetchedPartnerAvatarUrl ??
                  (currentUserRole === "student" ? teacher.avatarUrl : student.avatarUrl)
                }
                name={partnerName}
                initials={
                  currentUserRole === "student"
                    ? teacher.initials || teacher.name.substring(0, 2).toUpperCase()
                    : student.initials || student.name.substring(0, 2).toUpperCase()
                }
                fallbackClassName={
                  currentUserRole === "student"
                    ? teacher.avatarColor || "bg-emerald-600"
                    : student.avatarColor || "bg-blue-600"
                }
                className="h-12 w-12 rounded-2xl shadow-sm"
                textClassName="font-black text-white text-base"
              />
              {partnerOnline && (
                <span
                  className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-emerald-500 border-2 border-white ring-1 ring-emerald-200"
                  title="Online now"
                />
              )}
            </div>

            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-black text-slate-900 leading-tight">
                  {partnerName}
                </h3>
                {!effectiveIsEnrolled && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black tracking-wide uppercase bg-amber-100 text-amber-800 border border-amber-300">
                    <Lock className="h-3 w-3" />
                    Plan Enrollment Required
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 font-medium flex items-center gap-2 mt-0.5 flex-wrap">
                <span>
                  {currentUserRole === "student"
                    ? teacher.subject || teacher.title || "Tutor"
                    : student.grade || "Enrolled Student"}
                </span>
                <span className="h-1 w-1 rounded-full bg-slate-300" />
                <span className="text-emerald-700 font-semibold">{activePlanTitle}</span>
                {partnerOnline !== null && (
                  <>
                    <span className="h-1 w-1 rounded-full bg-slate-300" />
                    <span
                      className={`font-semibold ${partnerOnline ? "text-emerald-600" : "text-slate-400"
                        }`}
                    >
                      {isPartnerTyping ? "typing..." : partnerOnline ? "Online" : "Offline"}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {getSafeHttpUrl(teacher.meetUrl) && effectiveIsEnrolled && (
              <a
                href={getSafeHttpUrl(teacher.meetUrl)!}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-primary text-xs font-bold transition-all shadow-2xs"
                title="Join Live Class Room"
              >
                <Video className="h-3.5 w-3.5 text-primary" />
                <span>Live Room</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => syncMessagesFromDb(true)}
              disabled={isSyncing}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              title="Refresh messages"
            >
              <RefreshCw className={`h-4 w-4 ${isSyncing ? "animate-spin text-emerald-600" : ""}`} />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Close dialog"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        {effectiveIsEnrolled ? (
          <>
            {/* Active Chat Conversation Stream */}
            <div className="flex-1 p-4 sm:p-5 overflow-y-auto space-y-4 bg-slate-50/50">
              {/* Message List */}
              {messages.map((msg) => {
                const isMe = msg.senderRole === currentUserRole;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMe ? "items-end" : "items-start"} transition-all`}
                  >
                    <div className="flex items-center gap-1.5 mb-1 px-1 text-[11px] font-bold text-slate-400">
                      <span>{isMe ? "You" : msg.senderName}</span>
                      <span>•</span>
                      <span>{msg.timestamp}</span>
                    </div>

                    <div
                      className={`max-w-[85%] sm:max-w-[78%] px-4 py-3 rounded-2xl text-sm leading-relaxed shadow-xs ${isMe
                        ? "bg-gradient-to-r from-emerald-600 to-teal-700 text-white rounded-tr-xs"
                        : "bg-white border border-slate-200/80 text-slate-800 rounded-tl-xs"
                        }`}
                    >
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    </div>

                    {isMe && (
                      <div className="flex items-center gap-1 mt-1 px-1 text-[10px] text-slate-400">
                        {msg.status === "read" ? (
                          <span className="text-emerald-600 font-semibold flex items-center gap-0.5">
                            <CheckCircle2 className="h-3 w-3" /> Read
                          </span>
                        ) : (
                          <span className="flex items-center gap-0.5 text-slate-400">
                            <Clock className="h-2.5 w-2.5" /> Delivered
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Live Typing Indicator */}
              {isPartnerTyping && (
                <div className="flex items-center gap-2 text-xs text-slate-500 italic bg-white border border-slate-200 px-3 py-2 rounded-xl w-fit">
                  <div className="flex gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce" />
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce [animation-delay:0.2s]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce [animation-delay:0.4s]" />
                  </div>
                  <span>{partnerName} is typing...</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Quick Prompt Chips (Student only) */}
            {currentUserRole === "student" && (
              <div className="px-4 py-2 border-t border-slate-100 bg-white flex items-center gap-2 overflow-x-auto scrollbar-none">
                <span className="text-[11px] font-black uppercase text-slate-400 shrink-0 flex items-center gap-1">
                  <Sparkles className="h-3 w-3 text-emerald-600" /> Quick
                </span>
                {quickPrompts.map((chip, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendMessage(chip)}
                    className="px-3 py-1 rounded-full text-xs font-semibold bg-slate-100 hover:bg-emerald-50 hover:text-primary hover:border-emerald-300 border border-slate-200/70 text-slate-600 shrink-0 transition-all cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

            {/* Input Bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="p-3 sm:p-4 border-t border-slate-100 bg-white flex items-center gap-2"
            >
              <div className="relative flex-1">
                <input
                  ref={inputRef}
                  type="text"
                  value={inputText}
                  onChange={(e) => handleInputChange(e.target.value)}
                  placeholder={`Message ${partnerName}...`}
                  className="w-full px-4 py-3 rounded-2xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-emerald-500 focus:ring-3 focus:ring-emerald-500/15 outline-hidden text-sm text-slate-800 placeholder-slate-400 transition-all"
                />
              </div>

              <button
                type="submit"
                disabled={!inputText.trim()}
                className="px-4 sm:px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-black flex items-center gap-2 transition-all shadow-sm hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
              >
                <span>Send</span>
                <Send className="h-4 w-4" />
              </button>
            </form>
          </>
        ) : (
          /* Gated / Locked State for Non-Enrolled Students */
          <div className="flex-1 p-6 sm:p-10 flex flex-col items-center justify-center text-center bg-gradient-to-b from-slate-50 via-white to-emerald-50/20">
            <div className="relative mb-5">
              <div className="h-20 w-20 rounded-3xl bg-amber-50 border-2 border-amber-200 flex items-center justify-center shadow-inner">
                <Lock className="h-9 w-9 text-amber-600" />
              </div>
              <span className="absolute -bottom-1 -right-1 h-6 w-6 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xs font-black shadow-sm">
                💬
              </span>
            </div>

            <h4 className="text-xl font-black text-slate-900 mb-2">
              Direct 1-on-1 Tutor Chat is an Enrolled Plan Benefit
            </h4>

            <p className="text-sm text-slate-600 max-w-md leading-relaxed mb-6">
              To ask questions directly to <strong className="text-slate-800">{teacher.name}</strong>, submit homework doubts, and get personal guidance, you must have an active enrollment plan with this tutor.
            </p>

            <div className="w-full max-w-md p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs mb-8 text-left space-y-2.5">
              <p className="text-xs font-black text-slate-400 uppercase tracking-wider">
                What you get with enrollment:
              </p>
              <div className="flex items-center gap-2.5 text-xs text-slate-700 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>Unlimited direct 1-on-1 chat for syllabus doubts</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-slate-700 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>Live online theory &amp; revision paper sessions</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-slate-700 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>Exclusive lesson notes, model answers &amp; marking guides</span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
              >
                Close
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onEnrollClick) onEnrollClick();
                }}
                className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-2 transition-all shadow-sm hover:scale-[1.02] cursor-pointer"
              >
                <span>View Plans &amp; Enroll Now</span>
                <Sparkles className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
