import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { BallEventDto } from '@crcibuzz/contracts';
import type { Prisma } from '@prisma/client';
import { OutboxPublisher } from '../events/outbox.publisher.js';
import { PrismaService } from '../persistence/persistence.service.js';
import { AiService } from './ai.service.js';

@Injectable()
export class CommentaryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CommentaryWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private processing = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(OutboxPublisher) private readonly outbox: OutboxPublisher,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.processPending();
    }, 1500);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async processPending(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      const pending = await this.prisma.commentary.findMany({
        where: { generationStatus: 'PENDING' },
        orderBy: { createdAt: 'asc' },
        take: 10,
        include: {
          ballEvent: {
            include: { cycle: true },
          },
        },
      });

      if (pending.length === 0) return;
      const meta = this.ai.getProviderMeta();

      for (const item of pending) {
        const dto = item.ballEvent.postBallState as unknown as BallEventDto;
        const cycle = item.ballEvent.cycle;
        const battingTeam = dto.innings === 1 ? cycle.teamA : cycle.teamB;
        const bowlingTeam = dto.innings === 1 ? cycle.teamB : cycle.teamA;

        try {
          const text = await this.ai.generateCommentary({
            teamA: cycle.teamA,
            teamB: cycle.teamB,
            battingTeam,
            bowlingTeam,
            innings: dto.innings,
            over: dto.over,
            batterRuns: dto.delivery.batterRuns,
            extraRuns: dto.delivery.extraRuns,
            extraType: dto.delivery.extraType,
            wicket: dto.delivery.wicket,
            dismissalType: dto.delivery.dismissalType,
            scoreRuns: dto.score.runs,
            scoreWickets: dto.score.wickets,
            runRate: dto.score.runRate,
          });

          const now = new Date();
          await this.prisma.$transaction(async (tx) => {
            await tx.commentary.update({
              where: { id: item.id },
              data: {
                text,
                generationStatus: 'COMPLETED',
                provider: meta.name,
                model: meta.model,
                attempts: { increment: 1 },
              },
            });

            await tx.outboxEvent.upsert({
              where: { dedupeKey: `commentary:${item.ballEventId}` },
              update: {},
              create: {
                eventType: 'commentary',
                matchId: item.matchId,
                seq: null,
                dedupeKey: `commentary:${item.ballEventId}`,
                payload: {
                  type: 'commentary',
                  matchId: item.matchId,
                  cycleId: item.cycleId,
                  seq: item.seq,
                  text,
                  createdAt: now.toISOString(),
                } as unknown as Prisma.InputJsonValue,
              },
            });
          });

          this.outbox.triggerDrain();
        } catch (err) {
          await this.prisma.commentary.update({
            where: { id: item.id },
            data: {
              generationStatus: 'FAILED',
              attempts: { increment: 1 },
            },
          });
          this.logger.warn(
            `Commentary generation failed for seq ${item.seq}: ${(err as Error).message}`,
          );
        }
      }
    } catch (err) {
      this.logger.warn(`Commentary worker error: ${(err as Error).message}`);
    } finally {
      this.processing = false;
    }
  }
}
