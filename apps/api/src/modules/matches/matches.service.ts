import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  BallEventDto,
  MatchSummary,
  PaginatedBallsResponse,
} from '@crcibuzz/contracts';
import { calculateRunRate, formatOvers } from '@crcibuzz/cricket-domain';
import { getEnv } from '../config/env.js';
import { PrismaService } from '../persistence/persistence.service.js';

@Injectable()
export class MatchesService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getMatches(): Promise<MatchSummary[]> {
    const env = getEnv();
    const liveMatches = await this.prisma.match.findMany({
      where: { status: 'LIVE' },
      orderBy: { updatedAt: 'desc' },
      take: 5,
    });
    const completedMatches = await this.prisma.match.findMany({
      where: { status: 'COMPLETED' },
      orderBy: { updatedAt: 'desc' },
      take: 10,
    });
    const matches = [...liveMatches, ...completedMatches];

    const results: MatchSummary[] = [];
    for (const m of matches) {
      let cycleNumber = 1;
      if (m.currentCycleId) {
        const cycle = await this.prisma.matchCycle.findUnique({
          where: { id: m.currentCycleId },
          select: { cycleNumber: true },
        });
        if (cycle) cycleNumber = cycle.cycleNumber;
      }

      const lastDeliveryMs = m.lastDeliveryAt ? m.lastDeliveryAt.getTime() : 0;
      const simulatorHealthy =
        env.SIMULATOR_ENABLED &&
        m.lastDeliveryAt !== null &&
        Date.now() - lastDeliveryMs <= env.SIMULATOR_INTERVAL_MS * 3 + env.SIMULATOR_COOLDOWN_MS;

      results.push({
        id: m.id,
        isDemo: true,
        currentCycleId: m.currentCycleId ?? 'cycle-001',
        cycleNumber,
        status: m.status,
        resultSummary: m.resultSummary,
        teamA: m.teamA,
        teamB: m.teamB,
        battingTeam: m.battingTeam,
        bowlingTeam: m.bowlingTeam,
        oversPerInnings: m.oversPerInnings,
        nextOversPerInnings: m.nextOversPerInnings,
        latestSeq: m.latestSeq,
        score: {
          innings: m.currentInnings,
          runs: m.runs,
          wickets: m.wickets,
          legalBalls: m.legalBalls,
          extras: m.extras,
          over: formatOvers(m.legalBalls),
          runRate: calculateRunRate(m.runs, m.legalBalls),
          targetRuns: m.targetRuns,
          oversPerInnings: m.oversPerInnings,
        },
        simulatorHealthy,
        lastDeliveryAt: m.lastDeliveryAt ? m.lastDeliveryAt.toISOString() : null,
        updatedAt: m.updatedAt.toISOString(),
      });
    }

    return results;
  }

  async getMatchOrThrow(matchId: string) {
    const match = await this.prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }
    return match;
  }

  async getBallsSince(
    matchId: string,
    sinceRaw: string | undefined,
    limitRaw: string | undefined,
  ): Promise<PaginatedBallsResponse> {
    await this.getMatchOrThrow(matchId);

    const since = sinceRaw === undefined ? 0 : Number(sinceRaw);
    if (!Number.isInteger(since) || since < 0) {
      throw new BadRequestException('Query parameter "since" must be a non-negative integer');
    }

    const limit = limitRaw === undefined ? 50 : Number(limitRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new BadRequestException('Query parameter "limit" must be an integer between 1 and 200');
    }

    const rows = await this.prisma.ballEvent.findMany({
      where: {
        matchId,
        seq: { gt: since },
      },
      orderBy: { seq: 'asc' },
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const balls = pageRows.map((r) => r.postBallState as unknown as BallEventDto);
    const nextCursor =
      pageRows.length > 0 ? pageRows[pageRows.length - 1].seq : null;

    return {
      balls,
      nextCursor,
      hasMore,
    };
  }
}
