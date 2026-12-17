import { AppError } from "../../common/errors/app-error";
import { PrismaTransactionClient } from "../../database/prisma";
import { TenantRepository } from "./tenant.repository";
import { UpdateTenantProfileInput } from "./tenant.schemas";

export class TenantService {
  constructor(private readonly repo: TenantRepository) {}

  async getVerifiedTenant(tx: PrismaTransactionClient, verifiedTenantId: string) {
    const tenant = await this.repo.findById(tx, verifiedTenantId);
    if (!tenant) {
      throw AppError.notFound("Tenant not found", "TENANT_NOT_FOUND");
    }
    return tenant;
  }

  async updateVerifiedTenantProfile(
    tx: PrismaTransactionClient,
    verifiedTenantId: string,
    input: UpdateTenantProfileInput
  ) {
    const existing = await this.repo.findById(tx, verifiedTenantId);
    if (!existing) {
      throw AppError.notFound("Tenant not found", "TENANT_NOT_FOUND");
    }
    return this.repo.updateNonBillingProfile(tx, verifiedTenantId, input);
  }
}
