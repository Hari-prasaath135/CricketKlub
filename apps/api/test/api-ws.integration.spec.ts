import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import type { Server as HttpServer } from 'node:http';
import request from 'supertest';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module.js';
import { WsGateway } from '../src/modules/realtime/ws.gateway.js';

describe('Crcibuzz API & Native WS Integration', () => {
  let app: INestApplication;
  let baseUrl: string;
  let wsBaseUrl: string;
  let liveMatchId: string;

  beforeAll(async () => {
    process.env.SIMULATOR_ENABLED = 'false';
    app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
    app.setGlobalPrefix('api');
    await app.listen(0);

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
    await app.close();
  });

  it('GET /api/health returns { status: "ok" } and live match uses a real ID', async () => {
    const res = await request(baseUrl).get('/api/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(liveMatchId).toBeTruthy();
    expect(liveMatchId).not.toBe('demo');
  });

  it('enforces fan vs admin roles and supports refresh token rotation', async () => {
    const email = `fan-${Date.now()}@example.com`;
    const signup = await request(baseUrl)
      .post('/api/auth/signup')
      .send({ email, password: 'Password123!', name: 'Test Fan' })
      .expect(201);

    expect(signup.body.user.role).toBe('FAN');
    expect(signup.body.token).toBeUndefined();
    expect(signup.body.refreshToken).toBeUndefined();

    const login = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email, password: 'Password123!' })
      .expect(200);
    expect(login.body.message).toBe('User Logged in Successfully');
    expect(login.body.token).toBeTruthy();
    expect(login.body.refreshToken).toBeTruthy();

    // Fan cannot trigger simulation
    await request(baseUrl)
      .post(`/api/matches/${liveMatchId}/simulate`)
      .set('Authorization', `Bearer ${login.body.token}`)
      .expect(403);

    // Removed report & block endpoints return 404
    await request(baseUrl)
      .post(`/api/matches/${liveMatchId}/chat/fake-msg/report`)
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ reason: 'spam' })
      .expect(404);

    await request(baseUrl)
      .post(`/api/matches/${liveMatchId}/chat/block/fake-user`)
      .set('Authorization', `Bearer ${login.body.token}`)
      .expect(404);

    // Refresh token rotation works and invalidates old token
    const refreshed = await request(baseUrl)
      .post('/api/auth/refresh')
      .send({ refreshToken: login.body.refreshToken })
      .expect(200);
    expect(refreshed.body.token).toBeTruthy();

    await request(baseUrl)
      .post('/api/auth/refresh')
      .send({ refreshToken: login.body.refreshToken })
      .expect(401);

    // Seeded admin account can simulate
    const adminLogin = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email: 'admin@crcibuzz.demo', password: 'AdminDemo123!' })
      .expect(200);

    const sim = await request(baseUrl)
      .post(`/api/matches/${liveMatchId}/simulate`)
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .send({ oversPerInnings: 4, advance: true })
      .expect(200);

    expect(sim.body.configuredNextOvers).toBe(4);
    expect(sim.body.ball.seq).toBeGreaterThan(0);
  });

  it('replays missed balls in order over native WS and supports post-connect auth', async () => {
    const email = `ws-replay-${Date.now()}@example.com`;
    await request(baseUrl)
      .post('/api/auth/signup')
      .send({ email, password: 'Password123!', name: 'WS Replay Fan' })
      .expect(201);

    const login = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email, password: 'Password123!' })
      .expect(200);

    const frames: Array<{ type: string; seq?: number; highWaterMark?: number }> = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=${liveMatchId}&since=0`);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'auth', token: login.body.token }));
      });
      ws.on('message', (data) => {
        const parsed = JSON.parse(data.toString()) as {
          type: string;
          seq?: number;
          highWaterMark?: number;
        };
        frames.push(parsed);
        if (parsed.type === 'subscription_ack') {
          setTimeout(() => {
            ws.close();
            resolve();
          }, 300);
        }
      });
      ws.on('error', reject);
    });

    const ack = frames.find((f) => f.type === 'subscription_ack');
    expect(ack).toBeDefined();

    const authSuccess = frames.find((f) => f.type === 'auth_success');
    expect(authSuccess).toBeDefined();

    const ballSeqs = frames
      .filter((f) => f.type === 'ball')
      .map((f) => f.seq as number);
    if ((ack?.highWaterMark ?? 0) > 0) {
      expect(ballSeqs.length).toBeGreaterThan(0);
    }
    for (let i = 1; i < ballSeqs.length; i += 1) {
      expect(ballSeqs[i]).toBeGreaterThan(ballSeqs[i - 1]);
    }
  });
});
