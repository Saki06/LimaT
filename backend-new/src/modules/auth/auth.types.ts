import { Role } from "../../../generated/prisma-client";

export interface PublicUserDto {
  id: string;
  tenantId: string | null;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  isActive: boolean;
  emailVerified: boolean;
}

export interface AuthTokenPair {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

export interface RegisterResult {
  user: PublicUserDto;
  verificationRequired: boolean;
}
