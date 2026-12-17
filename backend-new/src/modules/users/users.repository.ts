import { PrismaTransactionClient } from "../../database/prisma";
import { UpdateUserProfileInput } from "./users.schemas";

const PUBLIC_USER_SELECT = {
  id: true,
  tenantId: true,
  email: true,
  firstName: true,
  lastName: true,
  avatarUrl: true,
  role: true,
  isActive: true,
  emailVerified: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class UsersRepository {
  async findById(tx: PrismaTransactionClient, userId: string) {
    return tx.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: PUBLIC_USER_SELECT,
    });
  }

  async updateOwnProfile(tx: PrismaTransactionClient, userId: string, input: UpdateUserProfileInput) {
    return tx.user.update({
      where: { id: userId },
      data: {
        ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
        ...(input.lastName !== undefined ? { lastName: input.lastName } : {}),
        ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
      },
      select: PUBLIC_USER_SELECT,
    });
  }
}
