import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  WsClientFrameSchema,
  type BallEventDto,
  type WsServerFrame,
} from '@crcibuzz/contracts';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedPrincipal } from '../auth/auth.types.js';
import { getEnv } from '../config/env.js';
import { matchChannelName, OutboxPublisher } from '../events/outbox.publisher.js';
import { PrismaService, RedisService } from '../persistence/persistence.service.js';

const MAX_REPLAY_BUFFER = 500;
const MAX_CONNECTIONS = 2000;

interface ClientSession {
  ws: WebSocket;
  matchId: string;
  mode: 'REPLAYING' | 'LIVE';
  lastSentSeq: number;
  buffer: WsServerFrame[];
  authenticatedUser: AuthenticatedPrincipal | null;
  isAlive: boolean;
  reconciling: boolean;
}

@Injectable()
export class WsGateway implements OnModuleDestroy {
  private readonly logger = new Logger(WsGateway.name);
  private wss: WebSocketServer | null = null;
  private readonly sessionsByMatch = new Map<string, Set<ClientSession>>();
  private readonly subscribedRedisChannels = new Set<string>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(OutboxPublisher) private readonly outbox: OutboxPublisher,
    @Inject(AuthService) private readonly authService: AuthService,
  ) {
    this.redis.subscriber.on('message', (channel, message) => {
      this.handleIncomingBroadcast(channel, message);
    });
    this.redis.subscriber.on('ready', () => {
      void this.resubscribeActiveChannels().then(() =>
        this.reconcileAllClients(),
      );
    });
  }

  attachToServer(server: HttpServer): void {
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

    server.on('upgrade', (req: IncomingMessage, socket, head) => {
      const reqUrl = new URL(req.url ?? '/', 'http://localhost');
      if (reqUrl.pathname !== '/ws') {
        socket.destroy();
        return;
      }

      if (!this.isOriginAllowed(req.headers.origin)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      const totalClients = this.getTotalClientCount();
      if (totalClients >= MAX_CONNECTIONS) {
        socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss?.handleUpgrade(req, socket, head, (ws) => {
        void this.handleConnection(ws, reqUrl);
      });
    });

    this.heartbeatTimer = setInterval(() => {
      for (const clients of this.sessionsByMatch.values()) {
        for (const session of clients) {
          if (!session.isAlive) {
            session.ws.terminate();
            continue;
          }
          session.isAlive = false;
          session.ws.ping();
        }
      }
    }, 25000);

    this.reconcileTimer = setInterval(() => {
      void this.reconcileAllClients();
    }, 5000);

    this.logger.log('Native WebSocket gateway attached at /ws');
  }

  onModuleDestroy(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
    this.wss?.close();
  }

  private getTotalClientCount(): number {
    let count = 0;
    for (const set of this.sessionsByMatch.values()) {
      count += set.size;
    }
    return count;
  }

  private isOriginAllowed(origin: string | undefined): boolean {
    if (!origin) return true; // Non-browser clients / tests
    const env = getEnv();
    const allowed = env.WS_ALLOWED_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return allowed.includes('*') || allowed.includes(origin);
  }

  private sendFrame(ws: WebSocket, frame: WsServerFrame): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(frame));
    }
  }

  private async resubscribeActiveChannels(): Promise<void> {
    if (this.subscribedRedisChannels.size === 0) return;
    const channels = [...this.subscribedRedisChannels];
    try {
      await this.redis.subscriber.subscribe(...channels);
      this.logger.log(
        `Re-subscribed to ${channels.length} active Redis match channel(s)`,
      );
    } catch (err) {
      this.logger.warn(
        `Redis channel re-subscribe failed: ${(err as Error).message}`,
      );
    }
  }

  private async ensureChannelSubscription(matchId: string): Promise<void> {
    const channel = matchChannelName(matchId);
    if (this.subscribedRedisChannels.has(channel)) return;
    this.subscribedRedisChannels.add(channel);

    this.outbox.localBus.on(channel, (raw: string) => {
      this.handleIncomingBroadcast(channel, raw);
    });

    if (!this.redis.isHealthy()) {
      return;
    }

    try {
      await this.redis.subscriber.subscribe(channel);
    } catch (err) {
      this.logger.warn(
        `Redis subscribe failed for ${channel}: ${(err as Error).message}`,
      );
    }
  }

  private async handleConnection(ws: WebSocket, reqUrl: URL): Promise<void> {
    // Buffer frames sent immediately on 'open' (e.g. post-connect auth)
    // before async match lookup attaches the session message handler.
    const earlyMessages: string[] = [];
    const onEarlyMessage = (raw: unknown) => {
      if (earlyMessages.length < 10) {
        earlyMessages.push(String(raw));
      }
    };
    ws.on('message', onEarlyMessage);

    const matchId = reqUrl.searchParams.get('matchId')?.trim() ?? '';
    const sinceParam = reqUrl.searchParams.get('since');
    const since = sinceParam === null ? 0 : Number(sinceParam);

    if (!matchId) {
      this.sendFrame(ws, {
        type: 'error',
        code: 'INVALID_MATCH_ID',
        message: 'Query parameter "matchId" is required',
      });
      ws.close(1008, 'INVALID_MATCH_ID');
      return;
    }

    if (!Number.isInteger(since) || since < 0) {
      this.sendFrame(ws, {
        type: 'error',
        code: 'INVALID_CURSOR',
        message: 'Query parameter "since" must be a non-negative integer',
      });
      ws.close(1008, 'INVALID_CURSOR');
      return;
    }

    const match = await this.prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      this.sendFrame(ws, {
        type: 'error',
        code: 'MATCH_NOT_FOUND',
        message: `Match '${matchId}' not found`,
      });
      ws.close(1008, 'MATCH_NOT_FOUND');
      return;
    }

    // 1. Register buffering subscriber BEFORE reading replay watermark
    const session: ClientSession = {
      ws,
      matchId,
      mode: 'REPLAYING',
      lastSentSeq: since,
      buffer: [],
      authenticatedUser: null,
      isAlive: true,
      reconciling: false,
    };

    let matchSet = this.sessionsByMatch.get(matchId);
    if (!matchSet) {
      matchSet = new Set();
      this.sessionsByMatch.set(matchId, matchSet);
    }
    matchSet.add(session);

    ws.on('pong', () => {
      session.isAlive = true;
    });
    ws.off('message', onEarlyMessage);
    ws.on('message', (raw) => {
      this.handleClientMessage(session, raw.toString());
    });
    ws.on('close', () => {
      matchSet?.delete(session);
    });

    for (const msg of earlyMessages) {
      this.handleClientMessage(session, msg);
    }

    await this.ensureChannelSubscription(matchId);

    // 2. Read committed high-water mark H and replay since < seq <= H
    try {
      const latestMatch = await this.prisma.match.findUnique({
        where: { id: matchId },
        select: { latestSeq: true, currentCycleId: true },
      });
      const highWaterMark = latestMatch?.latestSeq ?? 0;

      this.sendFrame(ws, {
        type: 'subscription_ack',
        matchId,
        since,
        highWaterMark,
        cycleId: latestMatch?.currentCycleId ?? 'cycle-001',
      });

      if (highWaterMark > since) {
        await this.replayRange(session, since, highWaterMark);
      }

      // 3. Drain buffered live frames and transition atomically to LIVE
      await this.drainBufferAndGoLive(session);
    } catch (err) {
      this.logger.warn(`WS replay error: ${(err as Error).message}`);
      this.sendFrame(ws, {
        type: 'resync_required',
        matchId,
        reason: 'Replay failed; please reconnect',
        lastSentSeq: session.lastSentSeq,
      });
      ws.close(1011, 'REPLAY_FAILED');
    }
  }

  private async replayRange(
    session: ClientSession,
    afterSeq: number,
    upToSeq: number,
  ): Promise<void> {
    let cursor = afterSeq;
    while (cursor < upToSeq && session.ws.readyState === WebSocket.OPEN) {
      const rows = await this.prisma.ballEvent.findMany({
        where: {
          matchId: session.matchId,
          seq: { gt: cursor, lte: upToSeq },
        },
        orderBy: { seq: 'asc' },
        take: 100,
      });
      if (rows.length === 0) break;

      for (const row of rows) {
        const dto = row.postBallState as unknown as BallEventDto;
        if (dto.seq > session.lastSentSeq) {
          this.sendFrame(session.ws, dto);
          session.lastSentSeq = dto.seq;
        }
        cursor = row.seq;
      }
    }
  }

  private async drainBufferAndGoLive(session: ClientSession): Promise<void> {
    while (session.buffer.length > 0 && session.ws.readyState === WebSocket.OPEN) {
      const nextBatch = session.buffer.splice(0, session.buffer.length);
      for (const frame of nextBatch) {
        await this.deliverOrRepairFrame(session, frame);
      }
    }
    session.mode = 'LIVE';
  }

  private async deliverOrRepairFrame(
    session: ClientSession,
    frame: WsServerFrame,
  ): Promise<void> {
    if (frame.type === 'ball') {
      if (frame.seq <= session.lastSentSeq) {
        return; // Deduplicate
      }
      if (frame.seq > session.lastSentSeq + 1) {
        await this.replayRange(session, session.lastSentSeq, frame.seq - 1);
      }
      if (frame.seq > session.lastSentSeq) {
        this.sendFrame(session.ws, frame);
        session.lastSentSeq = frame.seq;
      }
      return;
    }

    if (frame.type === 'chat' && !session.authenticatedUser) {
      return; // Chat frames require authenticated WS session
    }

    this.sendFrame(session.ws, frame);
  }

  private handleIncomingBroadcast(channel: string, rawPayload: string): void {
    const matchId = channel.replace(/^match:/, '').replace(/:events$/, '');
    const clients = this.sessionsByMatch.get(matchId);
    if (!clients || clients.size === 0) return;

    let frame: WsServerFrame;
    try {
      frame = JSON.parse(rawPayload) as WsServerFrame;
    } catch {
      return;
    }

    for (const session of clients) {
      if (session.ws.readyState !== WebSocket.OPEN) continue;
      if (session.mode === 'REPLAYING') {
        if (session.buffer.length >= MAX_REPLAY_BUFFER) {
          this.sendFrame(session.ws, {
            type: 'resync_required',
            matchId,
            reason: 'Replay buffer exceeded',
            lastSentSeq: session.lastSentSeq,
          });
          session.ws.close(1013, 'RESYNC_REQUIRED');
          continue;
        }
        session.buffer.push(frame);
      } else {
        void this.deliverOrRepairFrame(session, frame);
      }
    }
  }

  private handleClientMessage(session: ClientSession, raw: string): void {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      this.sendFrame(session.ws, {
        type: 'error',
        code: 'INVALID_JSON',
        message: 'Invalid JSON frame',
      });
      return;
    }

    const parsed = WsClientFrameSchema.safeParse(parsedJson);
    if (!parsed.success) {
      this.sendFrame(session.ws, {
        type: 'error',
        code: 'INVALID_FRAME',
        message: 'Unsupported client frame',
      });
      return;
    }

    if (parsed.data.type === 'ping') {
      session.isAlive = true;
      return;
    }

    if (parsed.data.type === 'auth') {
      try {
        const principal = this.authService.verifyAccessToken(parsed.data.token);
        session.authenticatedUser = principal;
        this.sendFrame(session.ws, {
          type: 'auth_success',
          userId: principal.userId,
          name: principal.name,
          role: principal.role,
        });
      } catch {
        this.sendFrame(session.ws, {
          type: 'auth_error',
          message: 'Invalid or expired token',
        });
      }
    }
  }

  private async reconcileAllClients(): Promise<void> {
    for (const [matchId, clients] of this.sessionsByMatch.entries()) {
      if (clients.size === 0) continue;
      const match = await this.prisma.match.findUnique({
        where: { id: matchId },
        select: { latestSeq: true },
      });
      if (!match) continue;

      for (const session of clients) {
        if (
          session.mode === 'LIVE' &&
          !session.reconciling &&
          session.ws.readyState === WebSocket.OPEN &&
          match.latestSeq > session.lastSentSeq
        ) {
          session.reconciling = true;
          try {
            await this.replayRange(session, session.lastSentSeq, match.latestSeq);
          } finally {
            session.reconciling = false;
          }
        }
      }
    }
  }
}
