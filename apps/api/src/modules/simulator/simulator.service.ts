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

@Injectable()
export class SimulatorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SimulatorService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private ticking = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MatchWriteService) private readonly matchWrite: MatchWriteService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.matchWrite.ensureLiveMatchInitialized();
    const env = getEnv();
    if (env.SIMULATOR_ENABLED) {
      this.running = true;
      this.scheduleNextTick(0);
      this.logger.log(
        `Automatic simulator started (interval=${env.SIMULATOR_INTERVAL_MS}ms, defaultOvers=${env.SIMULATOR_DEFAULT_OVERS})`,
      );
    }
  }

  onModuleDestroy(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleNextTick(delayMs: number): void {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.runLoopTick();
    }, Math.max(50, delayMs));
  }

  private async runLoopTick(): Promise<void> {
    const env = getEnv();
    const startedAt = Date.now();
    await this.tick();
    const elapsedMs = Date.now() - startedAt;
    if (elapsedMs > 1000) {
      this.logger.warn(`Simulator tick took ${elapsedMs}ms`);
    }
    this.scheduleNextTick(env.SIMULATOR_INTERVAL_MS - elapsedMs);
  }

  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const env = getEnv();
      const liveMatch = await this.prisma.match.findFirst({
        where: { status: 'LIVE' },
        orderBy: { updatedAt: 'desc' },
        select: { id: true, status: true, lastDeliveryAt: true },
      });

      if (!liveMatch) {
        const lastCompleted = await this.prisma.match.findFirst({
          where: { status: 'COMPLETED' },
          orderBy: { updatedAt: 'desc' },
          select: { id: true, lastDeliveryAt: true },
        });
        if (!lastCompleted) {
          await this.matchWrite.ensureLiveMatchInitialized();
          return;
        }
        const lastMs = lastCompleted.lastDeliveryAt?.getTime() ?? 0;
        if (Date.now() - lastMs >= env.SIMULATOR_COOLDOWN_MS) {
          const newId = await this.matchWrite.startNextCycle(lastCompleted.id);
          this.logger.log(`Started next match ${newId}`);
        }
        return;
      }

      // Skip if another instance already committed a delivery inside this window
      const lastMs = liveMatch.lastDeliveryAt?.getTime() ?? 0;
      if (lastMs > 0 && Date.now() - lastMs < env.SIMULATOR_INTERVAL_MS * 0.75) {
        return;
      }

      // Row-level SELECT ... FOR UPDATE inside recordDelivery serializes writes
      // cleanly across instances without leaking session advisory locks.
      const delivery = generateSimulatedDelivery();
      await this.matchWrite.recordDelivery(liveMatch.id, delivery);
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
