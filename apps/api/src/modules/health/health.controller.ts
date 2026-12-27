import { Controller, Get, HttpCode, HttpStatus, Inject, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService, RedisService } from '../persistence/persistence.service.js';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  getHealth(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('ready')
  async getReadiness(): Promise<{ status: string; postgres: boolean; redis: boolean }> {
    let postgres: boolean;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      postgres = true;
    } catch {
      postgres = false;
    }
    const redis = this.redis.isHealthy();
    if (!postgres) {
      throw new ServiceUnavailableException({ status: 'degraded', postgres, redis });
    }
    return { status: redis ? 'ready' : 'degraded', postgres, redis };
  }
}
