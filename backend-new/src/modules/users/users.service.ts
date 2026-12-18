import { AppError } from "../../common/errors/app-error";
import { PrismaTransactionClient } from "../../database/prisma";
import { UsersRepository } from "./users.repository";
import { UpdateUserProfileInput } from "./users.schemas";

export class UsersService {
  constructor(private readonly repo: UsersRepository) {}

  async getMyProfile(tx: PrismaTransactionClient, userId: string) {
    const user = await this.repo.findById(tx, userId);
    if (!user) {
      throw AppError.notFound("User profile not found", "USER_NOT_FOUND");
    }
    return user;
  }

  async updateMyProfile(tx: PrismaTransactionClient, userId: string, input: UpdateUserProfileInput) {
    const existing = await this.repo.findById(tx, userId);
    if (!existing) {
      throw AppError.notFound("User profile not found", "USER_NOT_FOUND");
    }
    return this.repo.updateOwnProfile(tx, userId, input);
  }
}
