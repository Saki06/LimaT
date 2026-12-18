import { Prisma } from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import { UpdateTenantProfileInput } from "./tenant.schemas";

export class TenantRepository {
  async findById(tx: PrismaTransactionClient, tenantId: string) {
    return tx.tenant.findFirst({
      where: { id: tenantId, deletedAt: null },
      select: {
        id: true,
        name: true,
        slug: true,
        type: true,
        status: true,
        plan: true,
        contactPhone: true,
        address: true,
        brandingJson: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async updateNonBillingProfile(tx: PrismaTransactionClient, tenantId: string, input: UpdateTenantProfileInput) {
    return tx.tenant.update({
      where: { id: tenantId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.brandingJson !== undefined
          ? {
              brandingJson:
                input.brandingJson === null ? Prisma.JsonNull : (input.brandingJson as Prisma.InputJsonValue),
            }
          : {}),
      },
      select: {
        id: true,
        name: true,
        slug: true,
        type: true,
        status: true,
        plan: true,
        contactPhone: true,
        address: true,
        brandingJson: true,
        updatedAt: true,
      },
    });
  }
}
