import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { BallEventDto } from '@crcibuzz/contracts';
import { generateSimulatedDelivery } from '@crcibuzz/cricket-domain';
import { getEnv } from '../config/env.js';
import { MatchWriteService } from '../matches/match-write.service.js';
import { PrismaService } from '../persistence/persistence.service.js';

const SIMULATOR_ADVISORY_LOCK_KEY = 948271;

@Injectable()
export class SimulatorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SimulatorService.name);
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MatchWriteService) private readonly matchWrite: MatchWriteService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.matchWrite.ensureDemoMatchInitialized();
    const env = getEnv();
    if (env.SIMULATOR_ENABLED) {
      this.timer = setInterval(() => {
        void this.tick();
      }, env.SIMULATOR_INTERVAL_MS);
      this.logger.log(
        `Automatic simulator started (interval=${env.SIMULATOR_INTERVAL_MS}ms, defaultOvers=${env.SIMULATOR_DEFAULT_OVERS})`,
      );
    }
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const lockRes = await this.prisma.$queryRaw<Array<{ acquired: boolean }>>`
        SELECT pg_try_advisory_lock(${SIMULATOR_ADVISORY_LOCK_KEY}) AS acquired
      `;
      if (!lockRes[0]?.acquired) {
        return; // Another replica holds the simulator lock
      }

      try {
        const match = await this.prisma.match.findUnique({
          where: { id: 'demo' },
        });
        if (!match) {
          await this.matchWrite.ensureDemoMatchInitialized();
          return;
        }

        const env = getEnv();
        if (match.status === 'COMPLETED') {
          const lastMs = match.lastDeliveryAt?.getTime() ?? 0;
          if (Date.now() - lastMs >= env.SIMULATOR_COOLDOWN_MS) {
            await this.matchWrite.startNextCycle('demo');
            this.logger.log('Started next demo match cycle');
          }
          return;
        }

        const delivery = generateSimulatedDelivery();
        await this.matchWrite.recordDelivery('demo', delivery);
      } finally {
        await this.prisma.$queryRaw`
          SELECT pg_advisory_unlock(${SIMULATOR_ADVISORY_LOCK_KEY})
        `;
      }
    } catch (err) {
      this.logger.warn(`Simulator tick error: ${(err as Error).message}`);
    } finally {
      this.ticking = false;
    }
  }

  async triggerAdminSimulate(
    matchId: string,
    params: { oversPerInnings?: number; advance?: boolean },
  ): Promise<{
    configuredNextOvers?: number;
    ball?: BallEventDto;
    cycleStarted?: boolean;
  }> {
    let configuredNextOvers: number | undefined;
    if (params.oversPerInnings !== undefined) {
      await this.matchWrite.configureNextOvers(matchId, params.oversPerInnings);
      configuredNextOvers = params.oversPerInnings;
    }

    const shouldAdvance =
      params.advance === true || params.oversPerInnings === undefined;
    if (!shouldAdvance) {
      return { configuredNextOvers };
    }

    const match = await this.prisma.match.findUnique({ where: { id: matchId } });
    let cycleStarted = false;
    if (match && match.status === 'COMPLETED') {
      await this.matchWrite.startNextCycle(matchId);
      cycleStarted = true;
    }

    const delivery = generateSimulatedDelivery();
    const ball = await this.matchWrite.recordDelivery(matchId, delivery);

    return {
      configuredNextOvers,
      cycleStarted,
      ball,
    };
  }
}
