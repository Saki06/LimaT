import { PrismaClient, Prisma } from "../../generated/prisma-client";

export type PrismaTransactionClient = Prisma.TransactionClient;
export type DbClient = PrismaClient | PrismaTransactionClient;

export function createPrismaClient(databaseUrl?: string): PrismaClient {
  return new PrismaClient(
    databaseUrl
      ? {
          datasources: {
            db: { url: databaseUrl },
          },
        }
      : undefined
  );
}

let defaultUserClient: PrismaClient | null = null;

export function getUserPrismaClient(databaseUrl?: string): PrismaClient {
  if (!defaultUserClient) {
    defaultUserClient = createPrismaClient(databaseUrl ?? process.env.DATABASE_URL);
  }
  return defaultUserClient;
}

export async function disconnectPrismaClients(clients: Array<PrismaClient | null | undefined>): Promise<void> {
  await Promise.all(
    clients.filter((c): c is PrismaClient => Boolean(c)).map((c) => c.$disconnect().catch(() => {}))
  );
  if (defaultUserClient && clients.includes(defaultUserClient)) {
    defaultUserClient = null;
  }
}
