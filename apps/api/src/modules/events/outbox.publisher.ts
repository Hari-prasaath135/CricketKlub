import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { PrismaService, RedisService } from '../persistence/persistence.service.js';

export function matchChannelName(matchId: string): string {
  return `match:${matchId}:events`;
}

@Injectable()
export class OutboxPublisher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxPublisher.name);
  public readonly localBus = new EventEmitter();
  private timer: NodeJS.Timeout | null = null;
  private draining = false;
  private pendingDrainRequested = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {
    this.localBus.setMaxListeners(1000);
  }

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.drain();
    }, 500);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  triggerDrain(): void {
    if (this.draining) {
      this.pendingDrainRequested = true;
      return;
    }
    void this.drain();
  }

  async drain(): Promise<void> {
    if (this.draining) {
      this.pendingDrainRequested = true;
      return;
    }
    this.draining = true;
    try {
      let processed: number;
      do {
        processed = await this.drainBatch();
      } while (processed === 25);
    } catch (err) {
      this.logger.warn(`Outbox drain error: ${(err as Error).message}`);
    } finally {
      this.draining = false;
      if (this.pendingDrainRequested) {
        this.pendingDrainRequested = false;
        void this.drain();
      }
    }
  }

  private async drainBatch(): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          event_type: string;
          match_id: string;
          payload: unknown;
          attempts: number;
        }>
      >`
        SELECT id, event_type, match_id, payload, attempts
        FROM outbox_events
        WHERE published_at IS NULL
          AND next_attempt_at <= NOW()
        ORDER BY created_at ASC
        LIMIT 25
        FOR UPDATE SKIP LOCKED
      `;

      if (rows.length === 0) return 0;

      for (const row of rows) {
        const channel = matchChannelName(row.match_id);
        const serialized = JSON.stringify(row.payload);
        try {
          if (this.redis.isHealthy()) {
            await this.redis.publisher.publish(channel, serialized);
          } else {
            // Local single-instance fallback when Redis is unavailable
            this.localBus.emit(channel, serialized);
          }
          await tx.outboxEvent.update({
            where: { id: row.id },
            data: { publishedAt: new Date() },
          });
        } catch (err) {
          const nextAttempts = row.attempts + 1;
          const backoffMs = Math.min(1000 * 2 ** Math.min(nextAttempts, 5), 30000);
          await tx.outboxEvent.update({
            where: { id: row.id },
            data: {
              attempts: nextAttempts,
              nextAttemptAt: new Date(Date.now() + backoffMs),
            },
          });
          this.logger.warn(
            `Failed publishing outbox ${row.id} (attempt ${nextAttempts}): ${(err as Error).message}`,
          );
        }
      }

      return rows.length;
    });
  }
}
