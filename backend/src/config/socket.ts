import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { config } from './index';
import { prisma } from './prisma';
import { isTokenRevoked } from '../controllers/auth/auth.utils';
import { AuthUserPayload } from '../middlewares/auth.middleware';
import { resolveCanonicalUserId, verifyEnrollmentBetween } from '../services/chat.service';

export interface SocketChatMessagePayload {
  id: string;
  senderId: string;
  receiverId: string;
  message: string;
  readAt: Date | string | null;
  createdAt: Date | string;
}

let ioInstance: SocketIOServer | null = null;
const onlineSocketsByUser = new Map<string, Set<string>>();

export function getIO(): SocketIOServer | null {
  return ioInstance;
}

export function isUserOnline(userId: string): boolean {
  const sockets = onlineSocketsByUser.get(userId);
  return Boolean(sockets && sockets.size > 0);
}

/**
 * Broadcast a persisted chat message to both sender and receiver rooms in real time.
 */
export function emitChatMessage(
  senderId: string,
  receiverId: string,
  payload: SocketChatMessagePayload
): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${receiverId}`).emit('chat:message', payload);
  ioInstance.to(`user:${senderId}`).emit('chat:message', payload);
}

/**
 * Notify the original sender in real time that the partner has read their messages.
 */
export function emitMessagesRead(readerId: string, originalSenderId: string): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${originalSenderId}`).emit('chat:read', {
    readerId,
    readAt: new Date().toISOString(),
  });
}

/**
 * Initialize Socket.IO real-time messaging server attached to the Express HTTP server.
 */
export function initSocketServer(
  httpServer: HttpServer,
  allowedOrigins: Set<string>
): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Origin not allowed by Socket.IO CORS policy'));
        }
      },
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    pingInterval: 25_000,
    pingTimeout: 20_000,
  });

  // Authenticate every WebSocket handshake with JWT + revocation verification
  io.use(async (socket: Socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const rawToken =
        (typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token) ||
        (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7)
          : '');

      if (!rawToken) {
        return next(new Error('Authentication token required'));
      }

      const decoded = jwt.verify(rawToken, config.jwtSecret) as AuthUserPayload;
      if (!decoded?.userId) {
        return next(new Error('Invalid token payload'));
      }

      const revoked = await isTokenRevoked(rawToken);
      if (revoked) {
        return next(new Error('Token has been revoked'));
      }

      socket.data.user = decoded;
      return next();
    } catch {
      return next(new Error('Invalid or expired authentication token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = socket.data.user as AuthUserPayload | undefined;
    if (!user?.userId) {
      socket.disconnect(true);
      return;
    }

    const userId = user.userId;
    const roomName = `user:${userId}`;
    socket.join(roomName);

    // Track multi-tab presence
    let userSockets = onlineSocketsByUser.get(userId);
    const wasOffline = !userSockets || userSockets.size === 0;
    if (!userSockets) {
      userSockets = new Set<string>();
      onlineSocketsByUser.set(userId, userSockets);
    }
    userSockets.add(socket.id);

    if (wasOffline) {
      io.emit('chat:presence', { userId, isOnline: true });
    }

    // Check if a specific partner is currently online
    socket.on(
      'chat:presence:check',
      async (
        payload: { partnerId?: string },
        ack?: (res: { partnerUserId: string; isOnline: boolean }) => void
      ) => {
        try {
          if (!payload?.partnerId || typeof ack !== 'function') return;
          const partnerUserId = await resolveCanonicalUserId(payload.partnerId);
          ack({ partnerUserId, isOnline: isUserOnline(partnerUserId) });
        } catch {
          if (typeof ack === 'function') {
            ack({ partnerUserId: payload?.partnerId || '', isOnline: false });
          }
        }
      }
    );

    // Real-time typing indicator relay
    socket.on(
      'chat:typing',
      async (payload: { receiverId?: string; isTyping?: boolean }) => {
        try {
          if (!payload?.receiverId) return;
          const canonicalReceiverId = await resolveCanonicalUserId(payload.receiverId);
          io.to(`user:${canonicalReceiverId}`).emit('chat:typing', {
            senderId: userId,
            isTyping: Boolean(payload.isTyping),
          });
        } catch {
          // Non-critical indicator
        }
      }
    );

    // Real-time read receipt update
    socket.on('chat:read', async (payload: { partnerId?: string }) => {
      try {
        if (!payload?.partnerId) return;
        const canonicalPartnerId = await resolveCanonicalUserId(payload.partnerId);
        const result = await prisma.chatMessage.updateMany({
          where: {
            senderId: canonicalPartnerId,
            receiverId: userId,
            readAt: null,
          },
          data: { readAt: new Date() },
        });
        if (result.count > 0) {
          emitMessagesRead(userId, canonicalPartnerId);
        }
      } catch {
        // Non-critical read sync
      }
    });

    // Real-time message send directly over WebSocket (with enrollment guard & DB persistence)
    socket.on(
      'chat:send',
      async (
        payload: { receiverId?: string; message?: string },
        ack?: (res: {
          success: boolean;
          isEnrolled?: boolean;
          message?: string;
          data?: SocketChatMessagePayload;
        }) => void
      ) => {
        try {
          const receiverId = payload?.receiverId;
          const trimmedMsg = typeof payload?.message === 'string' ? payload.message.trim() : '';

          if (!receiverId || !trimmedMsg) {
            ack?.({ success: false, message: 'Receiver and message are required.' });
            return;
          }

          if (trimmedMsg.length > 2000) {
            ack?.({ success: false, message: 'Message cannot exceed 2000 characters.' });
            return;
          }

          const canonicalReceiverId = await resolveCanonicalUserId(receiverId);

          if (user.role === 'STUDENT') {
            let enrollment = await verifyEnrollmentBetween(userId, canonicalReceiverId);
            if (!enrollment.isEnrolled) {
              enrollment = await verifyEnrollmentBetween(userId, canonicalReceiverId, true);
            }
            if (!enrollment.isEnrolled) {
              ack?.({
                success: false,
                isEnrolled: false,
                message:
                  'Direct tutor messaging is only available for students enrolled in an active tuition plan.',
              });
              return;
            }
          }

          const saved = await prisma.chatMessage.create({
            data: {
              senderId: userId,
              receiverId: canonicalReceiverId,
              message: trimmedMsg,
            },
            select: {
              id: true,
              senderId: true,
              receiverId: true,
              message: true,
              readAt: true,
              createdAt: true,
            },
          });

          const messagePayload: SocketChatMessagePayload = {
            ...saved,
            readAt: saved.readAt ? saved.readAt.toISOString() : null,
            createdAt: saved.createdAt.toISOString(),
          };

          emitChatMessage(userId, canonicalReceiverId, messagePayload);
          ack?.({ success: true, data: messagePayload });
        } catch (err) {
          console.error('Socket chat:send error:', err);
          ack?.({ success: false, message: 'Failed to send message.' });
        }
      }
    );

    socket.on('disconnect', () => {
      const currentSockets = onlineSocketsByUser.get(userId);
      if (currentSockets) {
        currentSockets.delete(socket.id);
        if (currentSockets.size === 0) {
          onlineSocketsByUser.delete(userId);
          io.emit('chat:presence', { userId, isOnline: false });
        }
      }
    });
  });

  ioInstance = io;
  return io;
}
