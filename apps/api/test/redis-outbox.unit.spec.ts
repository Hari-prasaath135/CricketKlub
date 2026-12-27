import { jest } from '@jest/globals';
import { OutboxPublisher } from '../src/modules/events/outbox.publisher.js';
import { resetEnvCache } from '../src/modules/config/env.js';
import {
  RedisService,
  type PrismaService,
} from '../src/modules/persistence/persistence.service.js';

describe('RedisService & OutboxPublisher multi-instance unit tests', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
      JWT_SECRET: 'test-only-super-secret-jwt-key-32-chars!!',
      REDIS_URL: 'redis://localhost:6379',
    };
    resetEnvCache();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetEnvCache();
  });

  it('resets RedisService health flags on close and end events', () => {
    const redis = new RedisService();
    expect(redis.isHealthy()).toBe(false);

    redis.publisher.emit('ready');
    redis.subscriber.emit('ready');
    expect(redis.isHealthy()).toBe(true);

    redis.publisher.emit('close');
    expect(redis.isHealthy()).toBe(false);

    redis.publisher.emit('ready');
    expect(redis.isHealthy()).toBe(true);

    redis.subscriber.emit('end');
    expect(redis.isHealthy()).toBe(false);

    redis.publisher.disconnect(false);
    redis.subscriber.disconnect(false);
  });

  it('claims outbox rows inside a transaction using FOR UPDATE SKIP LOCKED and publishes via Redis', async () => {
    let capturedSql = '';
    const txUpdate = jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({}));
    const txQueryRaw = jest.fn<(...args: unknown[]) => Promise<unknown>>(
      async (strings: TemplateStringsArray) => {
        capturedSql = strings.join('?');
        return [
          {
            id: 'outbox-1',
            event_type: 'ball',
            match_id: 'match-uuid-1',
            payload: { type: 'ball', seq: 1 },
            attempts: 0,
          },
        ];
      },
    );

    const prisma = {
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          $queryRaw: txQueryRaw,
          outboxEvent: { update: txUpdate },
        }),
      ),
    } as unknown as PrismaService;

    const publishMock = jest.fn<(...args: unknown[]) => Promise<number>>(async () => 1);
    const redis = {
      isHealthy: () => true,
      publisher: { publish: publishMock },
    } as unknown as RedisService;

    const publisher = new OutboxPublisher(prisma, redis);
    await publisher.drain();

    expect(capturedSql).toContain('FOR UPDATE SKIP LOCKED');
    expect(publishMock).toHaveBeenCalledWith(
      'match:match-uuid-1:events',
      JSON.stringify({ type: 'ball', seq: 1 }),
    );
    expect(txUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'outbox-1' },
        data: expect.objectContaining({ publishedAt: expect.any(Date) }),
      }),
    );
  });

  it('falls back to localBus when Redis is unhealthy', async () => {
    const txUpdate = jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({}));
    const prisma = {
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          $queryRaw: jest.fn(async () => [
            {
              id: 'outbox-2',
              event_type: 'ball',
              match_id: 'match-uuid-2',
              payload: { type: 'ball', seq: 2 },
              attempts: 0,
            },
          ]),
          outboxEvent: { update: txUpdate },
        }),
      ),
    } as unknown as PrismaService;

    const redis = {
      isHealthy: () => false,
      publisher: { publish: jest.fn() },
    } as unknown as RedisService;

    const publisher = new OutboxPublisher(prisma, redis);
    const received: string[] = [];
    publisher.localBus.on('match:match-uuid-2:events', (raw: string) =>
      received.push(raw),
    );

    await publisher.drain();

    expect(received).toEqual([JSON.stringify({ type: 'ball', seq: 2 })]);
    expect(txUpdate).toHaveBeenCalledTimes(1);
  });
});
