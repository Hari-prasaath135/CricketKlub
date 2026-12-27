import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  AuthResponse,
  AuthUser,
  MeResponse,
  Role,
  SignupResponse,
} from '@crcibuzz/contracts';
import { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { getEnv } from '../config/env.js';
import { PrismaService } from '../persistence/persistence.service.js';
import type { AuthenticatedPrincipal, JwtPayload } from './auth.types.js';

const AUTH_RATE_WINDOW_MS = 60_000;
const AUTH_RATE_MAX_ATTEMPTS = 30;

@Injectable()
export class AuthService {
  private readonly rateBuckets = new Map<string, number[]>();

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  enforceRateLimit(action: 'signup' | 'login', clientKey: string): void {
    const now = Date.now();
    const bucketKey = `${action}:${clientKey}`;
    const recent = (this.rateBuckets.get(bucketKey) ?? []).filter(
      (ts) => now - ts < AUTH_RATE_WINDOW_MS,
    );
    if (recent.length >= AUTH_RATE_MAX_ATTEMPTS) {
      throw new HttpException(
        'Too many authentication attempts; please wait and try again',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    recent.push(now);
    this.rateBuckets.set(bucketKey, recent);

    // Opportunistic pruning to keep memory bounded
    if (this.rateBuckets.size > 2000) {
      for (const [key, timestamps] of this.rateBuckets.entries()) {
        const active = timestamps.filter((ts) => now - ts < AUTH_RATE_WINDOW_MS);
        if (active.length === 0) {
          this.rateBuckets.delete(key);
        } else {
          this.rateBuckets.set(key, active);
        }
      }
    }
  }

  normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  private hashRefreshToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  private toAuthUser(user: {
    id: string;
    normalizedEmail: string;
    name: string;
    role: Role;
    createdAt: Date;
  }): AuthUser {
    return {
      id: user.id,
      email: user.normalizedEmail,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
    };
  }

  signAccessToken(user: {
    id: string;
    normalizedEmail: string;
    name: string;
    role: Role;
  }): string {
    const env = getEnv();
    const payload: JwtPayload = {
      sub: user.id,
      email: user.normalizedEmail,
      name: user.name,
      role: user.role,
    };
    return jwt.sign(payload, env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: env.JWT_ACCESS_TTL as SignOptions['expiresIn'],
    });
  }

  verifyAccessToken(token: string): AuthenticatedPrincipal {
    const env = getEnv();
    try {
      const decoded = jwt.verify(token, env.JWT_SECRET, {
        algorithms: ['HS256'],
      }) as JwtPayload;
      if (!decoded.sub || !decoded.role) {
        throw new UnauthorizedException('Invalid access token');
      }
      return {
        userId: decoded.sub,
        email: decoded.email,
        name: decoded.name,
        role: decoded.role,
      };
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }

  private async issueTokenPair(
    user: {
      id: string;
      normalizedEmail: string;
      name: string;
      role: Role;
      createdAt: Date;
    },
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<AuthResponse> {
    const env = getEnv();
    const token = this.signAccessToken(user);
    const rawRefreshToken = randomBytes(48).toString('base64url');
    const tokenHash = this.hashRefreshToken(rawRefreshToken);
    const expiresAt = new Date(
      Date.now() + env.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
    );

    await db.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    return {
      token,
      refreshToken: rawRefreshToken,
      user: this.toAuthUser(user),
    };
  }

  async signup(input: {
    email: string;
    password: string;
    name: string;
  }): Promise<SignupResponse> {
    const normalizedEmail = this.normalizeEmail(input.email);
    const existing = await this.prisma.user.findUnique({
      where: { normalizedEmail },
    });
    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    let user: {
      id: string;
      normalizedEmail: string;
      name: string;
      role: Role;
      createdAt: Date;
    };
    try {
      user = await this.prisma.user.create({
        data: {
          normalizedEmail,
          passwordHash,
          name: input.name.trim(),
          role: 'FAN', // Server-enforced: self-registration always creates a FAN
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException('Email is already registered');
      }
      throw err;
    }

    return {
      message: 'User registered successfully',
      user: this.toAuthUser(user),
    };
  }

  async login(input: { email: string; password: string }): Promise<AuthResponse> {
    const normalizedEmail = this.normalizeEmail(input.email);
    const user = await this.prisma.user.findUnique({
      where: { normalizedEmail },
    });
    if (!user) {
      throw new UnauthorizedException('Unauthorized');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Unauthorized');
    }

    const tokens = await this.issueTokenPair(user);
    return {
      message: 'User Logged in Successfully',
      ...tokens,
    };
  }

  async getMe(userId: string): Promise<MeResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        normalizedEmail: true,
        name: true,
        role: true,
        createdAt: true,
      },
    });
    if (!user) {
      throw new UnauthorizedException('Account no longer exists');
    }
    return { user: this.toAuthUser(user) };
  }

  async refresh(rawRefreshToken: string): Promise<AuthResponse> {
    const tokenHash = this.hashRefreshToken(rawRefreshToken);

    return this.prisma.$transaction(async (tx) => {
      const record = await tx.refreshToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });

      if (!record || record.revokedAt !== null || record.expiresAt <= new Date()) {
        throw new UnauthorizedException('Invalid or expired refresh token');
      }

      // Atomic conditional revoke prevents concurrent double-refresh races
      const revoked = await tx.refreshToken.updateMany({
        where: { id: record.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (revoked.count !== 1) {
        throw new UnauthorizedException('Invalid or expired refresh token');
      }

      return this.issueTokenPair(record.user, tx);
    });
  }

  async logout(rawRefreshToken: string): Promise<{ ok: true }> {
    const tokenHash = this.hashRefreshToken(rawRefreshToken);
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }
}
