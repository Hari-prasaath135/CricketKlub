import type { Role } from '@crcibuzz/contracts';

export interface AuthenticatedPrincipal {
  userId: string;
  email: string;
  name: string;
  role: Role;
}

export interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: Role;
  iat?: number;
  exp?: number;
}
