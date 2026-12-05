import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { config } from './index';
import { prisma } from './prisma';
import { isTokenRevoked } from '../controllers/auth/auth.utils';
import { AuthUserPayload } from '../middlewares/auth.middleware';
import { verifyEnrollmentBetween } from '../services/chat.service';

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

      const currentUser = await prisma.user.findUnique({
        where: { id: decoded.userId },
        select: {
          id: true,
          email: true,
          role: true,
          tenantId: true,
          isActive: true,
          emailVerified: true,
          mustChangePassword: true,
          tokenVersion: true,
          tenant: { select: { status: true, deletedAt: true } },
        },
      });
      if (
        !currentUser ||
        !currentUser.isActive ||
        !currentUser.emailVerified ||
        currentUser.mustChangePassword ||
        (decoded.tokenVersion ?? 0) !== currentUser.tokenVersion ||
        !currentUser.tenantId ||
        !currentUser.tenant ||
        currentUser.tenant.deletedAt !== null ||
        currentUser.tenant.status === 'SUSPENDED' ||
        currentUser.tenant.status === 'INACTIVE'
      ) {
        return next(new Error('Account or organization is not available'));
      }

      socket.data.user = {
        userId: currentUser.id,
        email: currentUser.email,
        role: currentUser.role,
        tenantId: currentUser.tenantId,
        tokenVersion: currentUser.tokenVersion,
      };
      socket.data.authToken = rawToken;
      return next();
    } catch {
      return next(new Error('Invalid or expired authentication token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = socket.data.user as AuthUserPayload | undefined;
    if (!user?.userId || !user.tenantId || !['STUDENT', 'TEACHER'].includes(user.role)) {
      socket.disconnect(true);
      return;
    }

    const userId = user.userId;
    const tenantId = user.tenantId;
    const roomName = `user:${userId}`;
    socket.join(roomName);
    socket.join(`tenant:${tenantId}`);

    const currentActor = async () => {
      const tokenRevoked = await isTokenRevoked(socket.data.authToken);
      if (tokenRevoked) {
        socket.disconnect(true);
        return null;
      }
      const current = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          role: true,
          tenantId: true,
          isActive: true,
          emailVerified: true,
          mustChangePassword: true,
          tokenVersion: true,
          tenant: { select: { status: true, deletedAt: true } },
        },
      });
      if (
        !current ||
        !current.isActive ||
        !current.emailVerified ||
        current.mustChangePassword ||
        current.tokenVersion !== user.tokenVersion ||
        current.role !== user.role ||
        current.tenantId !== tenantId ||
        !current.tenant ||
        current.tenant.deletedAt !== null ||
        current.tenant.status === 'SUSPENDED' ||
        current.tenant.status === 'INACTIVE'
      ) {
        socket.disconnect(true);
        return null;
      }
      return current;
    };

    const resolveSameTenantPartner = async (targetId: string) => {
      if (!targetId || typeof targetId !== 'string' || targetId.length > 128) return null;
      return prisma.user.findFirst({
        where: {
          tenantId,
          OR: [
            { id: targetId },
            { teacherProfile: { id: targetId } },
            { studentProfile: { id: targetId } },
          ],
        },
        select: { id: true, role: true, tenantId: true },
      });
    };

    const canChatWith = async (actor: { id: string; role: string }, partner: { id: string; role: string }) => {
      if (!['STUDENT', 'TEACHER'].includes(actor.role) || !['STUDENT', 'TEACHER'].includes(partner.role)) return false;
      if (actor.role === partner.role) return false;
      const studentId = actor.role === 'STUDENT' ? actor.id : partner.id;
      const teacherId = actor.role === 'TEACHER' ? actor.id : partner.id;
      const enrollment = await verifyEnrollmentBetween(studentId, teacherId, true, tenantId);
      return enrollment.isEnrolled;
    };

    const authRefresh = setInterval(() => {
      void currentActor().catch(() => socket.disconnect(true));
    }, 30_000);

    // Track multi-tab presence
    let userSockets = onlineSocketsByUser.get(userId);
    const wasOffline = !userSockets || userSockets.size === 0;
    if (!userSockets) {
      userSockets = new Set<string>();
      onlineSocketsByUser.set(userId, userSockets);
    }
    userSockets.add(socket.id);

    if (wasOffline) {
      io.to(`tenant:${tenantId}`).emit('chat:presence', { userId, isOnline: true });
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
          const actor = await currentActor();
          if (!actor) return;
          const partner = await resolveSameTenantPartner(payload.partnerId);
          const permitted = Boolean(partner && partner.tenantId === tenantId && await canChatWith(actor, partner));
          ack({ partnerUserId: permitted ? partner!.id : '', isOnline: Boolean(permitted && isUserOnline(partner!.id)) });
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
          const actor = await currentActor();
          if (!actor) return;
          const partner = await resolveSameTenantPartner(payload.receiverId);
          if (!partner || partner.tenantId !== tenantId || !await canChatWith(actor, partner)) return;
          io.to(`user:${partner.id}`).emit('chat:typing', {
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
        const actor = await currentActor();
        if (!actor) return;
        const partner = await resolveSameTenantPartner(payload.partnerId);
        if (!partner || partner.tenantId !== tenantId || !await canChatWith(actor, partner)) return;
        const result = await prisma.chatMessage.updateMany({
          where: {
            senderId: partner.id,
            receiverId: userId,
            sender: { tenantId },
            receiver: { tenantId },
            readAt: null,
          },
          data: { readAt: new Date() },
        });
        if (result.count > 0) {
          emitMessagesRead(userId, partner.id);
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

          const actor = await currentActor();
          if (!actor) return;
          const partner = await resolveSameTenantPartner(receiverId);
          if (!partner || partner.tenantId !== tenantId || !await canChatWith(actor, partner)) {
            ack?.({ success: false, isEnrolled: false, message: 'Chat is available only to authorized same-organization teacher and student pairs.' });
            return;
          }

          const saved = await prisma.chatMessage.create({
            data: {
              senderId: userId,
              receiverId: partner.id,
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

          emitChatMessage(userId, partner.id, messagePayload);
          ack?.({ success: true, data: messagePayload });
        } catch (err) {
          console.error('Socket chat:send error:', err);
          ack?.({ success: false, message: 'Failed to send message.' });
        }
      }
    );

    socket.on('disconnect', () => {
      clearInterval(authRefresh);
      const currentSockets = onlineSocketsByUser.get(userId);
      if (currentSockets) {
        currentSockets.delete(socket.id);
        if (currentSockets.size === 0) {
          onlineSocketsByUser.delete(userId);
          io.to(`tenant:${tenantId}`).emit('chat:presence', { userId, isOnline: false });
        }
      }
    });
  });

  ioInstance = io;
  return io;
}
