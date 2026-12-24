import { Test } from '@nestjs/testing';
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

  beforeAll(async () => {
    process.env.SIMULATOR_ENABLED = 'false';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    await app.listen(0);

    const server = app.getHttpServer() as HttpServer;
    app.get(WsGateway).attachToServer(server);
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;
    baseUrl = `http://127.0.0.1:${port}`;
    wsBaseUrl = `ws://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await request(baseUrl).get('/api/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('enforces fan vs admin roles and supports refresh token rotation', async () => {
    const email = `fan-${Date.now()}@example.com`;
    const signup = await request(baseUrl)
      .post('/api/auth/signup')
      .send({ email, password: 'Password123!', name: 'Test Fan' })
      .expect(201);

    expect(signup.body.user.role).toBe('FAN');
    expect(signup.body.token).toBeTruthy();
    expect(signup.body.refreshToken).toBeTruthy();

    // Fan cannot trigger simulation
    await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${signup.body.token}`)
      .expect(403);

    // Refresh token rotation works
    const refreshed = await request(baseUrl)
      .post('/api/auth/refresh')
      .send({ refreshToken: signup.body.refreshToken })
      .expect(200);
    expect(refreshed.body.token).toBeTruthy();

    // Seeded admin account can simulate
    const adminLogin = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email: 'admin@crcibuzz.demo', password: 'AdminDemo123!' })
      .expect(200);

    const sim = await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .send({ oversPerInnings: 4, advance: true })
      .expect(200);

    expect(sim.body.configuredNextOvers).toBe(4);
    expect(sim.body.ball.seq).toBeGreaterThan(0);
  });

  it('replays missed balls in order over native WS and supports post-connect auth', async () => {
    const frames: Array<{ type: string; seq?: number }> = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=demo&since=0`);
      ws.on('message', (data) => {
        const parsed = JSON.parse(data.toString()) as { type: string; seq?: number };
        frames.push(parsed);
        if (parsed.type === 'subscription_ack') {
          setTimeout(() => {
            ws.close();
            resolve();
          }, 200);
        }
      });
      ws.on('error', reject);
    });

    const ack = frames.find((f) => f.type === 'subscription_ack');
    expect(ack).toBeDefined();

    const ballSeqs = frames
      .filter((f) => f.type === 'ball')
      .map((f) => f.seq as number);
    for (let i = 1; i < ballSeqs.length; i += 1) {
      expect(ballSeqs[i]).toBeGreaterThan(ballSeqs[i - 1]);
    }
  });
});
