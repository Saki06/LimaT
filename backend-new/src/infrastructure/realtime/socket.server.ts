import { Server as HttpServer } from "node:http";
import jwt, { JwtPayload } from "jsonwebtoken";
import { Server as SocketIOServer, Socket } from "socket.io";
import { PrismaClient, Role } from "../../../generated/prisma-client";
import { withVerifiedActorTx } from "../../database/verified-tx";
import { ClassesRepository } from "../../modules/classes/classes.repository";
import { verifyChatRelationshipInTx } from "../../modules/communications/chat-eligibility.helper";
import { CommunicationsRepository } from "../../modules/communications/communications.repository";
import { NonceBrokerClient } from "../../services/nonce-broker/ipc.client";
import { logger } from "../../utils/logger";

export interface SocketChatMessagePayload {
  id: string;
  tenantId: string;
  senderId: string;
  receiverId: string;
  content: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

export interface SocketUserContext {
  userId: string;
  role: Role;
  tenantId: string | null;
  tokenVersion: number;
}

export interface SocketServerOptions {
  httpServer: HttpServer;
  allowedOrigins: Set<string>;
  jwtSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
  userPrisma: PrismaClient;
  brokerClient: NonceBrokerClient;
  reauthIntervalMs?: number;
}

interface VerifiedJwtClaims extends JwtPayload {
  sub: string;
  role: Role;
  tenantId?: string | null;
  tokenVersion?: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class RealtimeSocketHub {
  public readonly io: SocketIOServer;
  private readonly onlineSocketsByUser = new Map<string, Set<string>>();
  private readonly reauthTimers = new Set<NodeJS.Timeout>();
  private readonly commRepo = new CommunicationsRepository();
  private readonly classesRepo = new ClassesRepository();

  constructor(private readonly options: SocketServerOptions) {
    this.io = new SocketIOServer(options.httpServer, {
      cors: {
        origin: (origin, callback) => {
          if (!origin || options.allowedOrigins.has(origin)) {
            callback(null, true);
          } else {
            callback(new Error("Origin not allowed by Socket.IO CORS policy"));
          }
        },
        credentials: true,
      },
      transports: ["websocket", "polling"],
      pingInterval: 25_000,
      pingTimeout: 20_000,
    });

    this.registerAuthMiddleware();
    this.registerConnectionHandlers();
  }

  isUserOnline(userId: string): boolean {
    const sockets = this.onlineSocketsByUser.get(userId);
    return Boolean(sockets && sockets.size > 0);
  }

  emitChatMessage(senderId: string, receiverId: string, payload: Omit<SocketChatMessagePayload, "message"> & { message?: string }): void {
    const normalized: SocketChatMessagePayload = {
      ...payload,
      message: payload.message ?? payload.content,
    };
    this.io.to(`user:${receiverId}`).emit("chat:message", normalized);
    this.io.to(`user:${senderId}`).emit("chat:message", normalized);
  }

  emitMessagesRead(readerId: string, originalSenderId: string): void {
    this.io.to(`user:${originalSenderId}`).emit("chat:read", {
      readerId,
      readAt: new Date().toISOString(),
    });
  }

  emitUserNotification(
    recipientId: string,
    payload: { id: string; type: string; title: string; message: string; createdAt: string }
  ): void {
    this.io.to(`user:${recipientId}`).emit("notification:new", payload);
  }

  emitLiveClassAttendance(
    classId: string,
    payload: { classId: string; userId: string; event: "JOINED" | "LEFT"; timestamp: string }
  ): void {
    this.io.to(`live_class:${classId}`).emit("live_class:attendance", payload);
  }

  async close(): Promise<void> {
    for (const timer of this.reauthTimers) {
      clearInterval(timer);
    }
    this.reauthTimers.clear();
    this.onlineSocketsByUser.clear();
    await new Promise<void>((resolve) => {
      this.io.close(() => resolve());
    });
  }

  private async verifyActorLive(rawJwt: string): Promise<SocketUserContext> {
    const decoded = jwt.verify(rawJwt, this.options.jwtSecret, {
      algorithms: ["HS256"],
      issuer: this.options.jwtIssuer,
      audience: this.options.jwtAudience,
    }) as VerifiedJwtClaims;

    if (!decoded?.sub || !decoded.role) {
      throw new Error("Invalid JWT claims");
    }

    // Enforce live Nonce Broker revocation + PostgreSQL 17 verified actor context (no RLS bypass)
    const verified = await withVerifiedActorTx(
      {
        prisma: this.options.userPrisma,
        brokerClient: this.options.brokerClient,
        rawJwt,
      },
      async (tx) => {
        const rows = await tx.$queryRaw<Array<{ uid: string; role: string; tid: string | null }>>`
          SELECT pg_catalog.current_setting('app.verified_user_id', TRUE) AS uid,
                 pg_catalog.current_setting('app.verified_role', TRUE) AS role,
                 NULLIF(pg_catalog.current_setting('app.verified_tenant_id', TRUE), '') AS tid
        `;
        return rows[0];
      }
    );

    if (!verified || verified.uid !== decoded.sub) {
      throw new Error("Verified actor mismatch");
    }

    return {
      userId: verified.uid,
      role: verified.role as Role,
      tenantId: verified.tid,
      tokenVersion: decoded.tokenVersion ?? 0,
    };
  }

  private registerAuthMiddleware(): void {
    this.io.use(async (socket: Socket, next) => {
      try {
        const authHeader = socket.handshake.headers?.authorization;
        const rawToken =
          (typeof socket.handshake.auth?.token === "string" && socket.handshake.auth.token) ||
          (typeof authHeader === "string" && authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "");

        if (!rawToken) {
          return next(new Error("Authentication token required"));
        }

        const actor = await this.verifyActorLive(rawToken);
        socket.data.user = actor;
        socket.data.authToken = rawToken;
        return next();
      } catch {
        return next(new Error("Invalid, revoked, or unauthorized authentication token"));
      }
    });
  }

  private registerConnectionHandlers(): void {
    this.io.on("connection", (socket: Socket) => {
      const user = socket.data.user as SocketUserContext | undefined;
      const rawToken = socket.data.authToken as string | undefined;
      if (!user?.userId || !rawToken) {
        socket.disconnect(true);
        return;
      }

      const { userId, tenantId, role } = user;
      void socket.join(`user:${userId}`);
      if (tenantId) {
        void socket.join(`tenant:${tenantId}`);
      }

      // Track multi-tab presence scoped strictly to user's tenant
      let userSockets = this.onlineSocketsByUser.get(userId);
      const wasOffline = !userSockets || userSockets.size === 0;
      if (!userSockets) {
        userSockets = new Set<string>();
        this.onlineSocketsByUser.set(userId, userSockets);
      }
      userSockets.add(socket.id);

      if (wasOffline && tenantId && role === Role.TEACHER) {
        this.io.to(`tenant:${tenantId}`).emit("chat:presence", { userId, isOnline: true });
      }

      // Periodic 30s live re-authentication against Nonce Broker & PG17
      const reauthTimer = setInterval(() => {
        void this.verifyActorLive(rawToken).catch(() => {
          logger.info({ userId, socketId: socket.id }, "Disconnecting Socket.IO session after failed periodic re-auth");
          socket.disconnect(true);
        });
      }, this.options.reauthIntervalMs ?? 30_000);
      this.reauthTimers.add(reauthTimer);

      // 1. chat:presence:check (verified eligibility across PLATFORM_COMMON student <-> SOLO_TUTOR teacher)
      socket.on(
        "chat:presence:check",
        async (
          payload: { partnerId?: string },
          ack?: (res: { partnerUserId: string; isOnline: boolean }) => void
        ) => {
          if (typeof ack !== "function") return;
          try {
            if (!payload?.partnerId || !UUID_RE.test(payload.partnerId)) {
              ack({ partnerUserId: "", isOnline: false });
              return;
            }
            const rel = await withVerifiedActorTx(
              { prisma: this.options.userPrisma, brokerClient: this.options.brokerClient, rawJwt: rawToken },
              async (tx) => verifyChatRelationshipInTx(tx, { userId, role, tenantId }, payload.partnerId!)
            );
            ack({
              partnerUserId: rel.isEnrolled ? rel.partnerUserId : "",
              isOnline: rel.isEnrolled && this.isUserOnline(rel.partnerUserId),
            });
          } catch {
            ack({ partnerUserId: "", isOnline: false });
          }
        }
      );

      // 2. chat:typing (requires verified eligibility & tenant isolation; never emits to arbitrary UUIDs)
      socket.on("chat:typing", async (payload: { receiverId?: string; isTyping?: boolean }) => {
        try {
          if (!payload?.receiverId || !UUID_RE.test(payload.receiverId) || payload.receiverId === userId) return;
          const rel = await withVerifiedActorTx(
            { prisma: this.options.userPrisma, brokerClient: this.options.brokerClient, rawJwt: rawToken },
            async (tx) => verifyChatRelationshipInTx(tx, { userId, role, tenantId }, payload.receiverId!)
          );
          if (!rel.isEnrolled) {
            return;
          }
          this.io.to(`user:${rel.partnerUserId}`).emit("chat:typing", {
            senderId: userId,
            isTyping: Boolean(payload.isTyping),
          });
        } catch {
          socket.disconnect(true);
        }
      });

      // 3. chat:read (resolves TeacherProfile.id/StudentProfile.id/User.id & enforces relationship under PG17 FORCE RLS)
      socket.on(
        "chat:read",
        async (
          payload: { partnerId?: string; tenantId?: string },
          ack?: (res: { success: boolean; count?: number; partnerUserId?: string }) => void
        ) => {
          try {
            if (!payload?.partnerId || !UUID_RE.test(payload.partnerId) || payload.partnerId === userId) {
              ack?.({ success: false });
              return;
            }
            const result = await withVerifiedActorTx(
              { prisma: this.options.userPrisma, brokerClient: this.options.brokerClient, rawJwt: rawToken },
              async (tx) => {
                // Step A.3.3 Fix 2: Never trust client-supplied tenantId; resolve profile IDs and verify relationship under FORCE RLS
                const rel = await verifyChatRelationshipInTx(tx, { userId, role, tenantId }, payload.partnerId!);
                if (!rel.isEnrolled || !rel.sharedTenantId) {
                  return null;
                }
                const updated = await tx.chatMessage.updateMany({
                  where: {
                    tenantId: rel.sharedTenantId,
                    senderId: rel.partnerUserId,
                    receiverId: userId,
                    deletedAt: null,
                    readAt: null,
                  },
                  data: { readAt: new Date() },
                });
                return { count: updated.count, partnerUserId: rel.partnerUserId };
              }
            );
            if (!result) {
              ack?.({ success: false });
              return;
            }
            if (result.count > 0) {
              this.emitMessagesRead(userId, result.partnerUserId);
            }
            ack?.({ success: true, count: result.count, partnerUserId: result.partnerUserId });
          } catch {
            // Non-critical read sync failure
            ack?.({ success: false });
          }
        }
      );

      // 4. chat:send (persisted under PG17 FORCE RLS via verified actor tx)
      socket.on(
        "chat:send",
        async (
          payload: { receiverId?: string; content?: string; message?: string; tenantId?: string },
          ack?: (res: { success: boolean; message?: string; data?: SocketChatMessagePayload }) => void
        ) => {
          try {
            const receiverId = payload?.receiverId;
            const rawText = typeof payload?.content === "string" ? payload.content : payload?.message;
            const trimmed = typeof rawText === "string" ? rawText.trim() : "";

            if (!receiverId || !UUID_RE.test(receiverId) || receiverId === userId || !trimmed) {
              ack?.({ success: false, message: "Valid receiverId and message content are required" });
              return;
            }
            if (trimmed.length > 4000) {
              ack?.({ success: false, message: "Message cannot exceed 4000 characters" });
              return;
            }

            // CRITICAL SECURITY FIX (Step A.2): Never trust client-supplied tenantId; enforce eligibility under FORCE RLS
            const saved = await withVerifiedActorTx(
              { prisma: this.options.userPrisma, brokerClient: this.options.brokerClient, rawJwt: rawToken },
              async (tx) => {
                const rel = await verifyChatRelationshipInTx(tx, { userId, role, tenantId }, receiverId);
                if (!rel.isEnrolled || !rel.sharedTenantId) {
                  throw new Error("CHAT_NOT_ELIGIBLE");
                }
                return this.commRepo.createChatMessage(tx, rel.sharedTenantId, userId, rel.partnerUserId, trimmed);
              }
            );

            const out: SocketChatMessagePayload = {
              id: saved.id,
              tenantId: saved.tenantId,
              senderId: saved.senderId,
              receiverId: saved.receiverId,
              content: saved.content,
              message: saved.content,
              readAt: saved.readAt ? saved.readAt.toISOString() : null,
              createdAt: saved.createdAt.toISOString(),
            };

            this.emitChatMessage(saved.senderId, saved.receiverId, out);
            ack?.({ success: true, data: out });
          } catch (err) {
            logger.warn(
              { userId, errMessage: err instanceof Error ? err.message : "chat:send failed" },
              "Socket chat:send rejected"
            );
            ack?.({ success: false, message: "Not authorized to send this message" });
          }
        }
      );

      // 5. live_class:join (verifies session visibility + course/package entitlement under PG17 FORCE RLS)
      socket.on(
        "live_class:join",
        async (
          payload: { classId?: string },
          ack?: (res: { success: boolean; message?: string; classId?: string }) => void
        ) => {
          try {
            if (!payload?.classId || !UUID_RE.test(payload.classId)) {
              ack?.({ success: false, message: "Valid classId is required" });
              return;
            }
            const classId = payload.classId;
            await withVerifiedActorTx(
              { prisma: this.options.userPrisma, brokerClient: this.options.brokerClient, rawJwt: rawToken },
              async (tx) => {
                const session = await this.classesRepo.findById(tx, classId);
                if (!session) {
                  throw new Error("Live class not found");
                }
                if (role === Role.STUDENT) {
                  const studentId = await this.classesRepo.findStudentProfileId(tx, userId);
                  if (!studentId) throw new Error("Student profile required");
                  if (session.courseId) {
                    const entitled = await this.classesRepo.hasCourseEntitlement(tx, session.courseId);
                    if (!entitled) throw new Error("Course entitlement required");
                  } else if (session.packageId) {
                    const subOk = await this.classesRepo.hasActivePackageSubscription(tx, session.packageId, studentId);
                    if (!subOk) throw new Error("Package subscription required");
                  }
                } else if (role === Role.TEACHER && session.tenantId !== tenantId) {
                  throw new Error("Cross-tenant live class access forbidden");
                }
              }
            );

            await socket.join(`live_class:${classId}`);
            this.emitLiveClassAttendance(classId, {
              classId,
              userId,
              event: "JOINED",
              timestamp: new Date().toISOString(),
            });
            ack?.({ success: true, classId });
          } catch {
            ack?.({ success: false, message: "Not authorized to join this live class room" });
          }
        }
      );

      // 6. live_class:leave
      socket.on("live_class:leave", async (payload: { classId?: string }) => {
        if (!payload?.classId || !UUID_RE.test(payload.classId)) return;
        const room = `live_class:${payload.classId}`;
        if (socket.rooms.has(room)) {
          await socket.leave(room);
          this.emitLiveClassAttendance(payload.classId, {
            classId: payload.classId,
            userId,
            event: "LEFT",
            timestamp: new Date().toISOString(),
          });
        }
      });

      socket.on("disconnect", () => {
        clearInterval(reauthTimer);
        this.reauthTimers.delete(reauthTimer);
        const sockets = this.onlineSocketsByUser.get(userId);
        if (sockets) {
          sockets.delete(socket.id);
          if (sockets.size === 0) {
            this.onlineSocketsByUser.delete(userId);
            if (tenantId && role === Role.TEACHER) {
              this.io.to(`tenant:${tenantId}`).emit("chat:presence", { userId, isOnline: false });
            }
          }
        }
      });
    });
  }
}
