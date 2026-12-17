import { Request, Response, NextFunction } from "express";
import { PrismaClient } from "../../generated/prisma-client";
import { AppError } from "../common/errors/app-error";
import { PrismaTransactionClient } from "../database/prisma";
import { withVerifiedActorTx } from "../database/verified-tx";
import { NonceBrokerClient } from "../services/nonce-broker/ipc.client";

export type RunVerifiedTx = <T>(
  fn: (tx: PrismaTransactionClient, meta: { txid: string }) => Promise<T>
) => Promise<T>;

declare global {
  namespace Express {
    interface Request {
      runVerifiedTx?: RunVerifiedTx;
    }
  }
}

export interface VerifiedActorMiddlewareOptions {
  userPrisma: PrismaClient;
  brokerClient: NonceBrokerClient;
}

export function createVerifiedActorMiddleware(options: VerifiedActorMiddlewareOptions) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth?.rawToken) {
      next(AppError.unauthorized("Authentication required before verified actor transaction", "UNAUTHORIZED"));
      return;
    }

    const rawJwt = req.auth.rawToken;
    req.runVerifiedTx = <T>(fn: (tx: PrismaTransactionClient, meta: { txid: string }) => Promise<T>) =>
      withVerifiedActorTx<T>(
        {
          prisma: options.userPrisma,
          brokerClient: options.brokerClient,
          rawJwt,
        },
        fn
      );

    next();
  };
}
