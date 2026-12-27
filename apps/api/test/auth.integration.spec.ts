import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import type { Server as HttpServer } from 'node:http';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module.js';
import { getEnv } from '../src/modules/config/env.js';
import { PrismaService } from '../src/modules/persistence/persistence.service.js';
import { WsGateway } from '../src/modules/realtime/ws.gateway.js';

describe('Authentication Integration (JWT + Bearer + Refresh + WS)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let baseUrl: string;
  let wsBaseUrl: string;
  let liveMatchId: string;
  const createdEmails: string[] = [];

  beforeAll(async () => {
    process.env.SIMULATOR_ENABLED = 'false';
    app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
    app.setGlobalPrefix('api');
    await app.listen(0);

    prisma = app.get(PrismaService);
    const server = app.getHttpServer() as HttpServer;
    app.get(WsGateway).attachToServer(server);
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;
    baseUrl = `http://127.0.0.1:${port}`;
    wsBaseUrl = `ws://127.0.0.1:${port}`;

    const matchesRes = await request(baseUrl).get('/api/matches').expect(200);
    const live = (matchesRes.body as Array<{ id: string; status: string }>).find(
      (m) => m.status === 'LIVE',
    );
    liveMatchId = live!.id;
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({
        where: { normalizedEmail: { in: createdEmails } },
      });
    }
    await app.close();
  }, 15000);

  it('registers a new fan, forces FAN role, rejects duplicates and invalid payloads', async () => {
    const email = `auth-fan-${Date.now()}@example.com`;
    createdEmails.push(email.toLowerCase());

    // Invalid payloads rejected with 400
    await request(baseUrl)
      .post('/api/auth/signup')
      .send({ name: '', email: 'not-an-email', password: 'short' })
      .expect(400);

    // Valid signup ignores client-supplied role='ADMIN'
    const signup = await request(baseUrl)
      .post('/api/auth/signup')
      .send({
        name: 'Priya Fan',
        email: `  ${email.toUpperCase()}  `,
        password: 'Password123!',
        role: 'ADMIN',
      })
      .expect(201);

    expect(signup.body.token).toBeUndefined();
    expect(signup.body.refreshToken).toBeUndefined();
    expect(signup.body.message).toBe('User registered successfully');
    expect(signup.body.user.role).toBe('FAN');
    expect(signup.body.user.email).toBe(email.toLowerCase());
    expect(signup.body.user.passwordHash).toBeUndefined();

    // Duplicate email (case-insensitive) returns 409
    await request(baseUrl)
      .post('/api/auth/signup')
      .send({
        name: 'Duplicate Fan',
        email: email.toUpperCase(),
        password: 'Password123!',
      })
      .expect(409);
  });

  it('logs in fans and seeded admins with email+password and rejects wrong credentials', async () => {
    const email = `login-fan-${Date.now()}@example.com`;
    createdEmails.push(email.toLowerCase());

    await request(baseUrl)
      .post('/api/auth/signup')
      .send({ name: 'Rohan Fan', email, password: 'Password123!' })
      .expect(201);

    const ok = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email: email.toUpperCase(), password: 'Password123!' })
      .expect(200);
    expect(ok.body.message).toBe('User Logged in Successfully');
    expect(ok.body.token).toBeTruthy();
    expect(ok.body.refreshToken).toBeTruthy();
    expect(ok.body.user.role).toBe('FAN');

    const badPass = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email, password: 'WrongPassword!' })
      .expect(401);
    expect(badPass.body.message).toBe('Unauthorized');

    const missingUser = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email: `missing-${Date.now()}@example.com`, password: 'Password123!' })
      .expect(401);
    expect(missingUser.body.message).toBe('Unauthorized');

    // Seeded admin logs in directly without signup
    const adminLogin = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email: 'admin@crcibuzz.demo', password: 'AdminDemo123!' })
      .expect(200);
    expect(adminLogin.body.message).toBe('User Logged in Successfully');
    expect(adminLogin.body.user.role).toBe('ADMIN');
    expect(adminLogin.body.token).toBeTruthy();
  });

  it('enforces Bearer JWT validation on /api/auth/me and protected routes', async () => {
    const email = `me-fan-${Date.now()}@example.com`;
    createdEmails.push(email.toLowerCase());

    await request(baseUrl)
      .post('/api/auth/signup')
      .send({ name: 'Me Fan', email, password: 'Password123!' })
      .expect(201);

    const login = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email, password: 'Password123!' })
      .expect(200);

    // Missing / malformed / tampered / expired tokens -> 401
    await request(baseUrl).get('/api/auth/me').expect(401);
    await request(baseUrl)
      .get('/api/auth/me')
      .set('Authorization', 'Basic abc123')
      .expect(401);
    await request(baseUrl)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}x`)
      .expect(401);

    const expiredToken = jwt.sign(
      {
        sub: login.body.user.id,
        email: login.body.user.email,
        name: login.body.user.name,
        role: 'FAN',
      },
      getEnv().JWT_SECRET,
      { algorithm: 'HS256', expiresIn: -60 },
    );
    await request(baseUrl)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401);

    // Valid Bearer JWT -> 200 sanitized user
    const me = await request(baseUrl)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`)
      .expect(200);
    expect(me.body.user.id).toBe(login.body.user.id);
    expect(me.body.user.passwordHash).toBeUndefined();

    // Protected match routes reject unauthenticated access
    await request(baseUrl).get(`/api/matches/${liveMatchId}/leaderboard`).expect(401);
    await request(baseUrl).get(`/api/matches/${liveMatchId}/chat`).expect(401);
    await request(baseUrl)
      .post(`/api/matches/${liveMatchId}/ask`)
      .send({ question: 'What is the score?' })
      .expect(401);
    await request(baseUrl)
      .post(`/api/matches/${liveMatchId}/predictions`)
      .send({ innings: 1, over: 2, bucket: '6-10' })
      .expect(401);
  });

  it('prevents FAN from simulating (no state mutation) and allows ADMIN', async () => {
    const email = `rbac-fan-${Date.now()}@example.com`;
    createdEmails.push(email.toLowerCase());

    await request(baseUrl)
      .post('/api/auth/signup')
      .send({ name: 'RBAC Fan', email, password: 'Password123!' })
      .expect(201);

    const fan = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email, password: 'Password123!' })
      .expect(200);

    const before = await prisma.match.findUnique({ where: { id: liveMatchId } });

    await request(baseUrl)
      .post(`/api/matches/${liveMatchId}/simulate`)
      .set('Authorization', `Bearer ${fan.body.token}`)
      .expect(403);

    const after = await prisma.match.findUnique({ where: { id: liveMatchId } });
    expect(after?.latestSeq).toBe(before?.latestSeq);

    const admin = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email: 'admin@crcibuzz.demo', password: 'AdminDemo123!' })
      .expect(200);

    const sim = await request(baseUrl)
      .post(`/api/matches/${liveMatchId}/simulate`)
      .set('Authorization', `Bearer ${admin.body.token}`)
      .send({ advance: true })
      .expect(200);
    expect(sim.body.ball.seq).toBeGreaterThan(before?.latestSeq ?? 0);
  });

  it('rotates refresh tokens atomically and revokes on logout', async () => {
    const email = `rt-fan-${Date.now()}@example.com`;
    createdEmails.push(email.toLowerCase());

    await request(baseUrl)
      .post('/api/auth/signup')
      .send({ name: 'Refresh Fan', email, password: 'Password123!' })
      .expect(201);

    const login = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email, password: 'Password123!' })
      .expect(200);

    const initialRefresh = login.body.refreshToken as string;

    // Concurrent double-refresh: exactly one succeeds, one fails with 401
    const [r1, r2] = await Promise.all([
      request(baseUrl)
        .post('/api/auth/refresh')
        .send({ refreshToken: initialRefresh }),
      request(baseUrl)
        .post('/api/auth/refresh')
        .send({ refreshToken: initialRefresh }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 401]);

    const winnerBody = r1.status === 200 ? r1.body : r2.body;
    const rotatedRefresh = winnerBody.refreshToken as string;

    // Old token remains rejected
    await request(baseUrl)
      .post('/api/auth/refresh')
      .send({ refreshToken: initialRefresh })
      .expect(401);

    // Logout revokes the active refresh token
    await request(baseUrl)
      .post('/api/auth/logout')
      .send({ refreshToken: rotatedRefresh })
      .expect(200);

    await request(baseUrl)
      .post('/api/auth/refresh')
      .send({ refreshToken: rotatedRefresh })
      .expect(401);
  });

  it('supports post-connect WS auth with valid and invalid Bearer JWTs', async () => {
    const email = `ws-fan-${Date.now()}@example.com`;
    createdEmails.push(email.toLowerCase());

    await request(baseUrl)
      .post('/api/auth/signup')
      .send({ name: 'WS Fan', email, password: 'Password123!' })
      .expect(201);

    const login = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email, password: 'Password123!' })
      .expect(200);

    const authSuccess = await new Promise<{
      type: string;
      userId?: string;
      role?: string;
    }>((resolve, reject) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=${liveMatchId}&since=0`);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'auth', token: login.body.token }));
      });
      ws.on('message', (data) => {
        const frame = JSON.parse(data.toString()) as {
          type: string;
          userId?: string;
          role?: string;
        };
        if (frame.type === 'auth_success' || frame.type === 'auth_error') {
          ws.close();
          resolve(frame);
        }
      });
      ws.on('error', reject);
    });

    expect(authSuccess.type).toBe('auth_success');
    expect(authSuccess.userId).toBe(login.body.user.id);
    expect(authSuccess.role).toBe('FAN');

    const authError = await new Promise<{ type: string }>((resolve, reject) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=${liveMatchId}&since=0`);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'auth', token: 'invalid.jwt.token' }));
      });
      ws.on('message', (data) => {
        const frame = JSON.parse(data.toString()) as { type: string };
        if (frame.type === 'auth_success' || frame.type === 'auth_error') {
          ws.close();
          resolve(frame);
        }
      });
      ws.on('error', reject);
    });

    expect(authError.type).toBe('auth_error');
  });
});
