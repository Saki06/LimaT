"use client";

import { io, Socket } from "socket.io-client";
import {
  API_BASE_URL,
  onSessionInvalidated,
  refreshAccessTokenSingleFlight,
  resolveSocketBaseUrl,
  tokenStore,
} from "./httpClient";

let sharedSocket: Socket | null = null;
let sharedToken: string | null = null;
let sessionUnsubscribe: (() => void) | null = null;

function ensureSessionListener(): void {
  if (sessionUnsubscribe) return;
  sessionUnsubscribe = onSessionInvalidated(() => {
    disconnectChatSocket();
  });
}

/**
 * Returns a shared authenticated Socket.IO client instance for real-time chat & live classes.
 * - Uses resolveSocketBaseUrl(API_BASE_URL) (supports NEXT_PUBLIC_SOCKET_URL and strips /api/v1)
 * - Authenticates via JWT handshake (`auth: { token }`)
 * - Automatically reconnects if JWT changes (login or refresh rotation)
 * - Disconnects cleanly on logout or session invalidation
 */
export function getChatSocket(token?: string | null): Socket | null {
  if (typeof window === "undefined") return null;
  ensureSessionListener();

  const activeToken = token || tokenStore.getAccess();
  if (!activeToken) return null;

  if (sharedSocket && sharedToken === activeToken) {
    if (!sharedSocket.connected) {
      sharedSocket.connect();
    }
    return sharedSocket;
  }

  if (sharedSocket) {
    sharedSocket.removeAllListeners();
    sharedSocket.disconnect();
    sharedSocket = null;
  }

  sharedToken = activeToken;
  const socket = io(resolveSocketBaseUrl(API_BASE_URL), {
    auth: { token: activeToken },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1500,
    timeout: 6000,
    autoConnect: true,
  });

  // On auth/revocation connect_error, attempt single-flight refresh once before giving up
  let attemptedRefresh = false;
  socket.on("connect_error", async (err) => {
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    if (!attemptedRefresh && (msg.includes("token") || msg.includes("unauthorized") || msg.includes("revoked"))) {
      attemptedRefresh = true;
      const nextToken = await refreshAccessTokenSingleFlight();
      if (nextToken && sharedSocket === socket) {
        sharedToken = nextToken;
        socket.auth = { token: nextToken };
        socket.connect();
      } else if (sharedSocket === socket) {
        disconnectChatSocket();
      }
    }
  });

  sharedSocket = socket;
  return sharedSocket;
}

export function disconnectChatSocket(): void {
  if (sharedSocket) {
    sharedSocket.removeAllListeners();
    sharedSocket.disconnect();
    sharedSocket = null;
  }
  sharedToken = null;
}
