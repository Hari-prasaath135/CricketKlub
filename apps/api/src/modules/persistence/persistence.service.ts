import { Global, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import { getEnv } from '../config/env.js';

@Global()
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('PostgreSQL connected');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

@Global()
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  public readonly publisher: Redis;
  public readonly subscriber: Redis;
  private pubConnected = false;
  private subConnected = false;

  constructor() {
    const env = getEnv();
    const commonOpts = {
      maxRetriesPerRequest: 2,
      retryStrategy: (times: number) => Math.min(times * 250, 5000),
      lazyConnect: true,
    };
    this.publisher = new Redis(env.REDIS_URL, commonOpts);
    this.subscriber = new Redis(env.REDIS_URL, commonOpts);

    this.publisher.on('ready', () => {
      this.pubConnected = true;
    });
    this.publisher.on('close', () => {
      this.pubConnected = false;
    });
    this.publisher.on('end', () => {
      this.pubConnected = false;
    });
    this.publisher.on('error', (err) => {
      this.pubConnected = false;
      this.logger.warn(`Redis publisher error: ${err.message}`);
    });
    this.subscriber.on('ready', () => {
      this.subConnected = true;
    });
    this.subscriber.on('close', () => {
      this.subConnected = false;
    });
    this.subscriber.on('end', () => {
      this.subConnected = false;
    });
    this.subscriber.on('error', (err) => {
      this.subConnected = false;
      this.logger.warn(`Redis subscriber error: ${err.message}`);
    });
  }

  isHealthy(): boolean {
    return this.pubConnected && this.subConnected;
  }

  async onModuleInit(): Promise<void> {
    try {
      await Promise.all([this.publisher.connect(), this.subscriber.connect()]);
      this.logger.log('Redis publisher & subscriber connected');
    } catch (err) {
      this.logger.warn(
        `Initial Redis connect failed (will retry): ${(err as Error).message}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([this.publisher.quit(), this.subscriber.quit()]);
  }
}
