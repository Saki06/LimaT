import { Prisma, PrismaClient, Role, TenantStatus, TenantType, TokenPurpose } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { PrismaTransactionClient } from "../../database/prisma";
import { UpdateTeacherProfileInput } from "./teachers.schemas";

const PUBLIC_TEACHER_SELECT = {
  id: true,
  tenantId: true,
  publicSlug: true,
  specialization: true,
  bio: true,
  district: true,
  mediums: true,
  rating: true,
  experienceYears: true,
  isVerified: true,
  createdAt: true,
  tenant: {
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      brandingJson: true,
    },
  },
} as const;

const SAFE_PUBLIC_AVATAR_RE = /^(?:https?:\/\/|data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$)/i;

function extractPublicBranding(brandingJson: unknown): {
  avatarUrl: string | null;
  displayName: string | null;
  bankName: string | null;
  bankAccountName: string | null;
  bankAccountNumber: string | null;
  bankBranch: string | null;
} {
  const obj =
    brandingJson && typeof brandingJson === "object" && !Array.isArray(brandingJson)
      ? (brandingJson as Record<string, unknown>)
      : {};
  const rawAvatar = typeof obj.avatarUrl === "string" ? obj.avatarUrl.trim() : "";
  const avatarUrl = rawAvatar && rawAvatar.length <= 350_000 && SAFE_PUBLIC_AVATAR_RE.test(rawAvatar) ? rawAvatar : null;
  const displayName = typeof obj.displayName === "string" && obj.displayName.trim() ? obj.displayName.trim() : null;
  const bankObj =
    obj.bankDetails && typeof obj.bankDetails === "object" && !Array.isArray(obj.bankDetails)
      ? (obj.bankDetails as Record<string, unknown>)
      : {};
  return {
    avatarUrl,
    displayName,
    bankName: typeof bankObj.bankName === "string" && bankObj.bankName.trim() ? bankObj.bankName.trim() : null,
    bankAccountName:
      typeof bankObj.bankAccountName === "string" && bankObj.bankAccountName.trim() ? bankObj.bankAccountName.trim() : null,
    bankAccountNumber:
      typeof bankObj.bankAccountNumber === "string" && bankObj.bankAccountNumber.trim()
        ? bankObj.bankAccountNumber.trim()
        : null,
    bankBranch: typeof bankObj.bankBranch === "string" && bankObj.bankBranch.trim() ? bankObj.bankBranch.trim() : null,
  };
}

function formatPublicTeacher<
  T extends {
    tenant: { id: string; name: string; slug: string; status: TenantStatus; brandingJson?: unknown };
  }
>(row: T) {
  const { avatarUrl, displayName, bankName, bankAccountName, bankAccountNumber, bankBranch } = extractPublicBranding(
    row.tenant.brandingJson
  );
  const { brandingJson: _omit, ...safeTenant } = row.tenant;
  void _omit;
  return {
    ...row,
    name: displayName || safeTenant.name.replace(/\s+Studio$/i, "").trim() || safeTenant.name,
    avatarUrl,
    bankName,
    bankAccountName,
    bankAccountNumber,
    bankBranch,
    tenant: safeTenant,
  };
}

export class TeachersRepository {
  constructor(
    private readonly userPrisma: PrismaClient,
    private readonly authPrisma?: PrismaClient
  ) {}

  /**
   * Atomic Solo Tutor Tenant + FeatureConfig + User + TeacherProfile + EmailVerificationToken onboarding.
   * Standalone api-user NEVER falls back to userPrisma; fails closed until auth-service challenge flow is wired.
   */
  async onboardSoloTutor(params: {
    email: string;
    passwordHash: string;
    firstName: string;
    lastName: string;
    studioName: string;
    slug: string;
    specialization?: string;
    district?: string;
    bio?: string;
    mediums: string[];
    contactPhone?: string;
    tokenHash: string;
    tokenExpiresAt: Date;
  }) {
    if (!this.authPrisma) {
      throw AppError.serviceUnavailable(
        "Solo Tutor onboarding requires dedicated auth-service challenge flow; direct userPrisma fallback is disabled",
        "AUTH_SERVICE_FLOW_NOT_IMPLEMENTED"
      );
    }
    return this.authPrisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: params.studioName,
          slug: params.slug,
          type: TenantType.SOLO_TUTOR,
          status: TenantStatus.ACTIVE,
          plan: "FREE",
          contactPhone: params.contactPhone ?? null,
        },
      });

      await tx.tenantFeatureConfig.create({
        data: { tenantId: tenant.id },
      });

      const user = await tx.user.create({
        data: {
          tenantId: tenant.id,
          email: params.email,
          passwordHash: params.passwordHash,
          firstName: params.firstName,
          lastName: params.lastName,
          role: Role.TEACHER,
          isActive: true,
          emailVerified: false,
        },
        select: {
          id: true,
          tenantId: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          emailVerified: true,
        },
      });

      const teacherProfile = await tx.teacherProfile.create({
        data: {
          tenantId: tenant.id,
          userId: user.id,
          publicSlug: params.slug,
          specialization: params.specialization ?? null,
          district: params.district ?? null,
          bio: params.bio ?? null,
          mediums: params.mediums,
          isVerified: false,
        },
      });

      await tx.emailVerificationToken.create({
        data: {
          tenantId: tenant.id,
          userId: user.id,
          purpose: TokenPurpose.EMAIL_VERIFY,
          tokenHash: params.tokenHash,
          expiresAt: params.tokenExpiresAt,
        },
      });

      return { tenant, user, teacherProfile };
    });
  }

  async listPublicVerified(params: { skip: number; take: number; district?: string; specialization?: string; search?: string }) {
    const searchTerm = params.search?.trim();
    const where = {
      deletedAt: null,
      tenant: { status: TenantStatus.ACTIVE, type: TenantType.SOLO_TUTOR, deletedAt: null },
      ...(params.district ? { district: { equals: params.district, mode: "insensitive" as const } } : {}),
      ...(params.specialization
        ? { specialization: { contains: params.specialization, mode: "insensitive" as const } }
        : {}),
      ...(searchTerm
        ? {
            OR: [
              { publicSlug: { contains: searchTerm, mode: "insensitive" as const } },
              { specialization: { contains: searchTerm, mode: "insensitive" as const } },
              { bio: { contains: searchTerm, mode: "insensitive" as const } },
              { district: { contains: searchTerm, mode: "insensitive" as const } },
              { tenant: { name: { contains: searchTerm, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.userPrisma.teacherProfile.findMany({
        where,
        select: PUBLIC_TEACHER_SELECT,
        orderBy: [{ isVerified: "desc" }, { rating: "desc" }, { createdAt: "desc" }],
        skip: params.skip,
        take: params.take,
      }),
      this.userPrisma.teacherProfile.count({ where }),
    ]);

    return { items: items.map((row) => formatPublicTeacher(row)), total };
  }

  async findPublicById(id: string) {
    const row = await this.userPrisma.teacherProfile.findFirst({
      where: {
        id,
        deletedAt: null,
        tenant: { status: TenantStatus.ACTIVE, type: TenantType.SOLO_TUTOR, deletedAt: null },
      },
      select: PUBLIC_TEACHER_SELECT,
    });
    return row ? formatPublicTeacher(row) : null;
  }

  async findPublicBySlug(slug: string) {
    const normalizedSlug = slug.trim().toLowerCase();
    const row = await this.userPrisma.teacherProfile.findFirst({
      where: {
        deletedAt: null,
        tenant: { status: TenantStatus.ACTIVE, type: TenantType.SOLO_TUTOR, deletedAt: null },
        OR: [{ publicSlug: normalizedSlug }, { tenant: { slug: normalizedSlug } }],
      },
      select: {
        ...PUBLIC_TEACHER_SELECT,
        qualifications: true,
        accreditations: true,
        socialLinks: true,
        packages: {
          where: { isPublished: true, deletedAt: null },
          select: {
            id: true,
            title: true,
            description: true,
            subject: true,
            gradeLevel: true,
            priceLkr: true,
            billingCycle: true,
            durationDays: true,
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });
    if (!row) return null;
    const formatted = formatPublicTeacher(row);
    return {
      ...formatted,
      packages: row.packages.map((pkg) => ({
        ...pkg,
        price: Number(pkg.priceLkr ?? 0),
      })),
    };
  }

  private extractBankDetails(brandingJson: unknown) {
    const brandingObj =
      brandingJson && typeof brandingJson === "object" && !Array.isArray(brandingJson)
        ? (brandingJson as Record<string, unknown>)
        : {};
    const bankDetails =
      brandingObj.bankDetails && typeof brandingObj.bankDetails === "object" && !Array.isArray(brandingObj.bankDetails)
        ? (brandingObj.bankDetails as Record<string, unknown>)
        : {};
    const bankAccounts = Array.isArray(bankDetails.bankAccounts) ? bankDetails.bankAccounts : [];
    return {
      bankName: typeof bankDetails.bankName === "string" ? bankDetails.bankName : null,
      bankAccountName: typeof bankDetails.bankAccountName === "string" ? bankDetails.bankAccountName : null,
      bankAccountNumber: typeof bankDetails.bankAccountNumber === "string" ? bankDetails.bankAccountNumber : null,
      bankBranch: typeof bankDetails.bankBranch === "string" ? bankDetails.bankBranch : null,
      bankBranchCode: typeof bankDetails.bankBranchCode === "string" ? bankDetails.bankBranchCode : null,
      bankAccounts,
    };
  }

  async findOwnProfile(tx: PrismaTransactionClient, userId: string, tenantId: string) {
    const profile = await tx.teacherProfile.findFirst({
      where: { userId, tenantId, deletedAt: null, tenant: { deletedAt: null } },
      select: {
        ...PUBLIC_TEACHER_SELECT,
        employeeNo: true,
        qualifications: true,
        accreditations: true,
        socialLinks: true,
        updatedAt: true,
        tenant: {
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
          },
        },
      },
    });
    if (!profile) return null;
    const bank = this.extractBankDetails(profile.tenant.brandingJson);
    const { brandingJson: _omitBranding, ...safeTenant } = profile.tenant;
    void _omitBranding;
    return {
      ...profile,
      ...bank,
      tenant: safeTenant,
    };
  }

  async updateOwnProfileAndStudio(
    tx: PrismaTransactionClient,
    profileId: string,
    tenantId: string,
    input: UpdateTeacherProfileInput
  ) {
    const hasBankUpdate =
      input.bankName !== undefined ||
      input.bankAccountName !== undefined ||
      input.bankAccountNumber !== undefined ||
      input.bankBranch !== undefined ||
      input.bankBranchCode !== undefined ||
      input.bankAccounts !== undefined;

    const hasBrandingUpdate =
      hasBankUpdate || input.avatarUrl !== undefined || input.displayName !== undefined;

    let nextBrandingJson: Prisma.InputJsonValue | undefined;
    if (hasBrandingUpdate) {
      const currentTenant = await tx.tenant.findFirst({
        where: { id: tenantId },
        select: { brandingJson: true },
      });
      const existingBranding =
        currentTenant?.brandingJson &&
        typeof currentTenant.brandingJson === "object" &&
        !Array.isArray(currentTenant.brandingJson)
          ? (currentTenant.brandingJson as Record<string, unknown>)
          : {};
      const existingBank = this.extractBankDetails(existingBranding);
      const nextBank = hasBankUpdate
        ? {
            bankName: input.bankName !== undefined ? input.bankName : existingBank.bankName,
            bankAccountName: input.bankAccountName !== undefined ? input.bankAccountName : existingBank.bankAccountName,
            bankAccountNumber:
              input.bankAccountNumber !== undefined ? input.bankAccountNumber : existingBank.bankAccountNumber,
            bankBranch: input.bankBranch !== undefined ? input.bankBranch : existingBank.bankBranch,
            bankBranchCode: input.bankBranchCode !== undefined ? input.bankBranchCode : existingBank.bankBranchCode,
            bankAccounts: input.bankAccounts !== undefined ? input.bankAccounts : existingBank.bankAccounts,
          }
        : existingBranding.bankDetails;
      nextBrandingJson = {
        ...existingBranding,
        ...(nextBank !== undefined ? { bankDetails: nextBank } : {}),
        ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
      } as Prisma.InputJsonValue;
    }

    if (
      input.studioName !== undefined ||
      input.contactPhone !== undefined ||
      input.address !== undefined ||
      nextBrandingJson !== undefined
    ) {
      await tx.tenant.update({
        where: { id: tenantId },
        data: {
          ...(input.studioName !== undefined ? { name: input.studioName } : {}),
          ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone } : {}),
          ...(input.address !== undefined ? { address: input.address } : {}),
          ...(nextBrandingJson !== undefined ? { brandingJson: nextBrandingJson } : {}),
        },
      });
    }

    const updated = await tx.teacherProfile.update({
      where: { id: profileId },
      data: {
        ...(input.specialization !== undefined ? { specialization: input.specialization } : {}),
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
        ...(input.district !== undefined ? { district: input.district } : {}),
        ...(input.mediums !== undefined ? { mediums: input.mediums } : {}),
        ...(input.experienceYears !== undefined ? { experienceYears: input.experienceYears } : {}),
      },
      select: {
        ...PUBLIC_TEACHER_SELECT,
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            status: true,
            brandingJson: true,
          },
        },
      },
    });
    const bank = this.extractBankDetails(updated.tenant.brandingJson);
    const { brandingJson: _omitBranding, ...safeTenant } = updated.tenant;
    void _omitBranding;
    return {
      ...updated,
      ...bank,
      tenant: safeTenant,
    };
  }
}
