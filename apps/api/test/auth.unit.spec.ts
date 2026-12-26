import { jest } from '@jest/globals';
import {
  ConflictException,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { resetEnvCache } from '../src/modules/config/env.js';
import type { PrismaService } from '../src/modules/persistence/persistence.service.js';

describe('AuthService unit tests', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
      JWT_SECRET: 'test-only-super-secret-jwt-key-32-chars!!',
      JWT_ACCESS_TTL: '15m',
      JWT_REFRESH_TTL_DAYS: '7',
    };
    resetEnvCache();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetEnvCache();
  });

  function createMockPrisma() {
    const tx = {
      refreshToken: {
        findUnique: jest.fn<(...args: any[]) => any>(),
        updateMany: jest.fn<(...args: any[]) => any>(),
        create: jest.fn<(...args: any[]) => any>(),
      },
    };
    const prisma = {
      user: {
        findUnique: jest.fn<(...args: any[]) => any>(),
        create: jest.fn<(...args: any[]) => any>(),
      },
      refreshToken: {
        create: jest.fn<(...args: any[]) => any>(),
        updateMany: jest.fn<(...args: any[]) => any>(),
      },
      $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) =>
        fn(tx),
      ),
    };
    return { prisma: prisma as unknown as PrismaService, mock: prisma, tx };
  }

  it('normalizes email by trimming and lowercasing', () => {
    const { prisma } = createMockPrisma();
    const service = new AuthService(prisma);
    expect(service.normalizeEmail('  Fan.One@Example.COM ')).toBe(
      'fan.one@example.com',
    );
  });

  it('signs and verifies HS256 JWT access tokens and rejects tampered/expired tokens', () => {
    const { prisma } = createMockPrisma();
    const service = new AuthService(prisma);

    const token = service.signAccessToken({
      id: 'user-1',
      normalizedEmail: 'fan@example.com',
      name: 'Fan One',
      role: 'FAN',
    });

    const verified = service.verifyAccessToken(token);
    expect(verified).toEqual({
      userId: 'user-1',
      email: 'fan@example.com',
      name: 'Fan One',
      role: 'FAN',
    });

    // Tampered token
    expect(() => service.verifyAccessToken(`${token}tampered`)).toThrow(
      UnauthorizedException,
    );

    // Token signed with wrong secret
    const wrongSecret = jwt.sign(
      { sub: 'user-1', email: 'fan@example.com', name: 'Fan One', role: 'ADMIN' },
      'wrong-secret-key-at-least-32-characters!!',
      { algorithm: 'HS256' },
    );
    expect(() => service.verifyAccessToken(wrongSecret)).toThrow(
      UnauthorizedException,
    );

    // Expired token
    const expired = jwt.sign(
      { sub: 'user-1', email: 'fan@example.com', name: 'Fan One', role: 'FAN' },
      process.env.JWT_SECRET!,
      { algorithm: 'HS256', expiresIn: -10 },
    );
    expect(() => service.verifyAccessToken(expired)).toThrow(
      UnauthorizedException,
    );
  });

  it('signup always creates a FAN, hashes password, and strips passwordHash', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new AuthService(prisma);

    mock.user.findUnique.mockResolvedValue(null);
    mock.user.create.mockImplementation(async ({ data }) => ({
      id: 'fan-123',
      normalizedEmail: data.normalizedEmail,
      passwordHash: data.passwordHash,
      name: data.name,
      role: data.role,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    }));
    mock.refreshToken.create.mockResolvedValue({});

    const res = await service.signup({
      email: '  NewFan@Example.COM ',
      password: 'Password123!',
      name: '  Virat Fan ',
    });

    expect(mock.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          normalizedEmail: 'newfan@example.com',
          name: 'Virat Fan',
          role: 'FAN',
        }),
      }),
    );
    const createdHash = mock.user.create.mock.calls[0][0].data.passwordHash;
    expect(createdHash).not.toBe('Password123!');
    expect(await bcrypt.compare('Password123!', createdHash)).toBe(true);

    expect(res.user.role).toBe('FAN');
    expect('passwordHash' in res.user).toBe(false);
    expect(res.message).toBe('User registered successfully');
    expect('token' in res).toBe(false);
    expect('refreshToken' in res).toBe(false);
    expect(mock.refreshToken.create).not.toHaveBeenCalled();
  });

  it('signup rejects duplicate emails and maps Prisma P2002 race to 409', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new AuthService(prisma);

    mock.user.findUnique.mockResolvedValueOnce({ id: 'existing-1' });
    await expect(
      service.signup({
        email: 'dup@example.com',
        password: 'Password123!',
        name: 'Dup',
      }),
    ).rejects.toThrow(ConflictException);

    mock.user.findUnique.mockResolvedValueOnce(null);
    mock.user.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '6.1.0',
      }),
    );
    await expect(
      service.signup({
        email: 'race@example.com',
        password: 'Password123!',
        name: 'Race',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('login supports both FAN and seeded ADMIN, rejects invalid creds with generic 401', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new AuthService(prisma);

    const passwordHash = await bcrypt.hash('AdminSecret123!', 10);
    mock.user.findUnique.mockResolvedValueOnce({
      id: 'admin-1',
      normalizedEmail: 'admin@crcibuzz.demo',
      passwordHash,
      name: 'Seeded Admin',
      role: 'ADMIN',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    mock.refreshToken.create.mockResolvedValue({});

    const ok = await service.login({
      email: 'ADMIN@crcibuzz.demo',
      password: 'AdminSecret123!',
    });
    expect(ok.message).toBe('User Logged in Successfully');
    expect(ok.user.role).toBe('ADMIN');
    expect(service.verifyAccessToken(ok.token).role).toBe('ADMIN');

    // Wrong password
    mock.user.findUnique.mockResolvedValueOnce({
      id: 'admin-1',
      normalizedEmail: 'admin@crcibuzz.demo',
      passwordHash,
      name: 'Seeded Admin',
      role: 'ADMIN',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    await expect(
      service.login({ email: 'admin@crcibuzz.demo', password: 'WrongPassword!' }),
    ).rejects.toThrow('Unauthorized');

    // Unknown user
    mock.user.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.login({ email: 'nobody@example.com', password: 'WrongPassword!' }),
    ).rejects.toThrow('Unauthorized');
  });

  it('getMe returns sanitized user and rejects missing account', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new AuthService(prisma);

    mock.user.findUnique.mockResolvedValueOnce({
      id: 'u-1',
      normalizedEmail: 'fan@example.com',
      name: 'Fan One',
      role: 'FAN',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    const res = await service.getMe('u-1');
    expect(res).toEqual({
      user: {
        id: 'u-1',
        email: 'fan@example.com',
        name: 'Fan One',
        role: 'FAN',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    });

    mock.user.findUnique.mockResolvedValueOnce(null);
    await expect(service.getMe('deleted-id')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('refresh rotates token atomically and rejects concurrent double-refresh', async () => {
    const { prisma, tx } = createMockPrisma();
    const service = new AuthService(prisma);

    const record = {
      id: 'rt-1',
      userId: 'u-1',
      tokenHash: 'hash',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user: {
        id: 'u-1',
        normalizedEmail: 'fan@example.com',
        name: 'Fan One',
        role: 'FAN',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };

    tx.refreshToken.findUnique.mockResolvedValueOnce(record);
    tx.refreshToken.updateMany.mockResolvedValueOnce({ count: 1 });
    tx.refreshToken.create.mockResolvedValueOnce({});

    const rotated = await service.refresh('raw-refresh-token-value-123456');
    expect(rotated.token).toBeTruthy();
    expect(rotated.refreshToken).not.toBe('raw-refresh-token-value-123456');

    // Simulate losing a concurrent race where updateMany revokes 0 rows
    tx.refreshToken.findUnique.mockResolvedValueOnce(record);
    tx.refreshToken.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.refresh('raw-refresh-token-value-123456'),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('enforces per-action rate limit with HTTP 429', () => {
    const { prisma } = createMockPrisma();
    const service = new AuthService(prisma);

    for (let i = 0; i < 30; i += 1) {
      service.enforceRateLimit('login', '10.0.0.1');
    }

    let caught: unknown;
    try {
      service.enforceRateLimit('login', '10.0.0.1');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(HttpException);
    expect((caught as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);

    // Separate action bucket should still be allowed
    expect(() => service.enforceRateLimit('signup', '10.0.0.1')).not.toThrow();
  });
});
