import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  LeaderboardEntry,
  PredictionBucket,
  PredictionDto,
} from '@crcibuzz/contracts';
import { canAcceptPrediction } from '@crcibuzz/cricket-domain';
import type { PredictionBucket as PrismaBucket } from '@prisma/client';
import { PrismaService } from '../persistence/persistence.service.js';

function toPrismaBucket(bucket: PredictionBucket): PrismaBucket {
  switch (bucket) {
    case '0-5':
      return 'BUCKET_0_5';
    case '6-10':
      return 'BUCKET_6_10';
    case '11+':
      return 'BUCKET_11_PLUS';
  }
}

function fromPrismaBucket(bucket: PrismaBucket): PredictionBucket {
  switch (bucket) {
    case 'BUCKET_0_5':
      return '0-5';
    case 'BUCKET_6_10':
      return '6-10';
    case 'BUCKET_11_PLUS':
      return '11+';
  }
}

@Injectable()
export class EngagementService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async createPrediction(params: {
    userId: string;
    matchId: string;
    innings: 1 | 2;
    over: number;
    bucket: PredictionBucket;
  }): Promise<PredictionDto> {
    const match = await this.prisma.match.findUnique({
      where: { id: params.matchId },
    });
    if (!match || !match.currentCycleId) {
      throw new NotFoundException(`Match '${params.matchId}' not found`);
    }

    const check = canAcceptPrediction({
      matchStatus: match.status,
      currentInnings: match.currentInnings as 1 | 2,
      currentLegalBalls: match.legalBalls,
      oversPerInnings: match.oversPerInnings,
      targetInnings: params.innings,
      targetOver: params.over,
    });

    if (!check.allowed) {
      throw new BadRequestException(check.reason ?? 'Prediction window closed');
    }

    const existing = await this.prisma.quizPrediction.findUnique({
      where: {
        userId_cycleId_innings_over: {
          userId: params.userId,
          cycleId: match.currentCycleId,
          innings: params.innings,
          over: params.over,
        },
      },
    });
    if (existing) {
      throw new ConflictException(
        `Prediction already submitted for innings ${params.innings}, over ${params.over}`,
      );
    }

    const created = await this.prisma.quizPrediction.create({
      data: {
        userId: params.userId,
        cycleId: match.currentCycleId,
        innings: params.innings,
        over: params.over,
        bucket: toPrismaBucket(params.bucket),
      },
    });

    return {
      id: created.id,
      cycleId: created.cycleId,
      innings: created.innings,
      over: created.over,
      bucket: fromPrismaBucket(created.bucket),
      actualRuns: created.actualRuns,
      isCorrect: created.isCorrect,
      points: created.points,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async getMyPredictions(userId: string, matchId: string): Promise<PredictionDto[]> {
    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true, currentCycleId: true },
    });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const rows = await this.prisma.quizPrediction.findMany({
      where: match.currentCycleId
        ? { userId, cycleId: match.currentCycleId }
        : { userId, cycle: { matchId } },
      orderBy: [{ innings: 'desc' }, { over: 'desc' }, { createdAt: 'desc' }],
      take: 25,
    });

    return rows.map((row) => ({
      id: row.id,
      cycleId: row.cycleId,
      innings: row.innings,
      over: row.over,
      bucket: fromPrismaBucket(row.bucket),
      actualRuns: row.actualRuns,
      isCorrect: row.isCorrect,
      points: row.points,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async getLeaderboard(
    matchId: string,
    scope: 'match' | 'all' = 'all',
  ): Promise<LeaderboardEntry[]> {
    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true },
    });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const rows =
      scope === 'match'
        ? await this.prisma.$queryRaw<
            Array<{
              user_id: string;
              name: string;
              correct_predictions: bigint;
              total_predictions: bigint;
              points: bigint;
            }>
          >`
            SELECT
              u.id AS user_id,
              u.name AS name,
              COUNT(*) FILTER (WHERE qp.is_correct = TRUE) AS correct_predictions,
              COUNT(*) AS total_predictions,
              COALESCE(SUM(qp.points), 0) AS points
            FROM quiz_predictions qp
            JOIN match_cycles mc ON mc.id = qp.cycle_id
            JOIN users u ON u.id = qp.user_id
            WHERE mc.match_id = ${matchId}
            GROUP BY u.id, u.name
            ORDER BY points DESC, correct_predictions DESC, total_predictions ASC, u.name ASC
            LIMIT 50
          `
        : await this.prisma.$queryRaw<
            Array<{
              user_id: string;
              name: string;
              correct_predictions: bigint;
              total_predictions: bigint;
              points: bigint;
            }>
          >`
            SELECT
              u.id AS user_id,
              u.name AS name,
              COUNT(*) FILTER (WHERE qp.is_correct = TRUE) AS correct_predictions,
              COUNT(*) AS total_predictions,
              COALESCE(SUM(qp.points), 0) AS points
            FROM quiz_predictions qp
            JOIN users u ON u.id = qp.user_id
            GROUP BY u.id, u.name
            ORDER BY points DESC, correct_predictions DESC, total_predictions ASC, u.name ASC
            LIMIT 50
          `;

    return rows.map((row, index) => ({
      rank: index + 1,
      userId: row.user_id,
      name: row.name,
      correctPredictions: Number(row.correct_predictions),
      totalPredictions: Number(row.total_predictions),
      points: Number(row.points),
    }));
  }
}
