"use client";

import { io, Socket } from "socket.io-client";
import { API_BASE_URL } from "./api";

let sharedSocket: Socket | null = null;
let sharedToken: string | null = null;

function resolveSocketBaseUrl(): string {
  // Strip trailing /api from API_BASE_URL (e.g. http://localhost:5000/api -> http://localhost:5000)
  return API_BASE_URL.replace(/\/api\/?$/, "");
}

/**
 * Returns a shared authenticated Socket.IO client instance for real-time chat.
 * Automatically reconnects if the JWT token changes (e.g., user re-logs in).
 */
export function getChatSocket(token?: string | null): Socket | null {
  if (typeof window === "undefined") return null;

  const activeToken = token || localStorage.getItem("lms_token");
  if (!activeToken) return null;

  if (sharedSocket && sharedToken === activeToken) {
    if (!sharedSocket.connected) {
      sharedSocket.connect();
    }
    return sharedSocket;
  }

  if (sharedSocket) {
    sharedSocket.disconnect();
    sharedSocket = null;
  }

  sharedToken = activeToken;
  sharedSocket = io(resolveSocketBaseUrl(), {
    auth: { token: activeToken },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1500,
    timeout: 6000,
    autoConnect: true,
  });

  return sharedSocket;
}

export function disconnectChatSocket(): void {
  if (sharedSocket) {
    sharedSocket.disconnect();
    sharedSocket = null;
  }
  sharedToken = null;
}
