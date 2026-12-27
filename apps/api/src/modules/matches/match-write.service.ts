import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  getFixtureForCycle,
  type BallEventDto,
  type PredictionBucket,
} from '@crcibuzz/contracts';
import {
  applyDelivery,
  calculateRunRate,
  createInitialMatchState,
  evaluatePredictionBucket,
  formatOvers,
  type DeliveryInput,
  type EngineMatchState,
} from '@crcibuzz/cricket-domain';
import type { Prisma, PredictionBucket as PrismaBucket } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { OutboxPublisher } from '../events/outbox.publisher.js';
import { PrismaService } from '../persistence/persistence.service.js';

function mapPrismaBucket(bucket: PrismaBucket): PredictionBucket {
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
export class MatchWriteService {
  private readonly logger = new Logger(MatchWriteService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OutboxPublisher) private readonly outbox: OutboxPublisher,
  ) {}

  async ensureLiveMatchInitialized(): Promise<string> {
    const existingLive = await this.prisma.match.findFirst({
      where: { status: 'LIVE' },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, currentCycleId: true },
    });
    if (existingLive && existingLive.currentCycleId) {
      return existingLive.id;
    }

    const createdId = await this.prisma.$transaction(async (tx) => {
      const liveRows = await tx.$queryRaw<Array<{ id: string; current_cycle_id: string | null }>>`
        SELECT id, current_cycle_id FROM matches WHERE status = 'LIVE' ORDER BY updated_at DESC LIMIT 1 FOR UPDATE
      `;
      if (liveRows.length > 0 && liveRows[0].current_cycle_id) {
        return liveRows[0].id;
      }

      const lastCycle = await tx.matchCycle.findFirst({
        orderBy: { startedAt: 'desc' },
        select: { cycleNumber: true, teamA: true, teamB: true },
      });
      const nextCycleNumber = (lastCycle?.cycleNumber ?? 0) + 1;
      let fixture = getFixtureForCycle(nextCycleNumber);
      if (
        lastCycle &&
        fixture.teamA === lastCycle.teamA &&
        fixture.teamB === lastCycle.teamB
      ) {
        fixture = getFixtureForCycle(nextCycleNumber + 1);
      }

      const matchId = randomUUID();
      const cycleId = randomUUID();
      const overs = fixture.oversPerInnings;
      const initial = createInitialMatchState({
        oversPerInnings: overs,
        teamA: fixture.teamA,
        teamB: fixture.teamB,
      });

      await tx.match.create({
        data: {
          id: matchId,
          currentCycleId: cycleId,
          latestSeq: 0,
          status: 'LIVE',
          oversPerInnings: overs,
          nextOversPerInnings: overs,
          currentInnings: 1,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          extras: 0,
          targetRuns: null,
          teamA: initial.teamA,
          teamB: initial.teamB,
          battingTeam: initial.battingTeam,
          bowlingTeam: initial.bowlingTeam,
          strikerOnStrike: true,
        },
      });

      await tx.matchCycle.create({
        data: {
          id: cycleId,
          matchId,
          cycleNumber: nextCycleNumber,
          oversPerInnings: overs,
          teamA: initial.teamA,
          teamB: initial.teamB,
          status: 'LIVE',
        },
      });

      await tx.innings.create({
        data: {
          cycleId,
          number: 1,
          battingTeam: initial.teamA,
          bowlingTeam: initial.teamB,
          status: 'LIVE',
        },
      });

      return matchId;
    });

    this.logger.log(`Initialized live match ${createdId}`);
    return createdId;
  }

  async configureNextOvers(matchId: string, oversPerInnings: number): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM matches WHERE id = ${matchId} FOR UPDATE
      `;
      if (rows.length === 0) {
        throw new NotFoundException(`Match ${matchId} not found`);
      }
      await tx.match.update({
        where: { id: matchId },
        data: { nextOversPerInnings: oversPerInnings },
      });
    });
  }

  async startNextCycle(previousMatchId: string): Promise<string> {
    const nextMatchId = await this.prisma.$transaction(async (tx) => {
      const existingLive = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM matches WHERE status = 'LIVE' ORDER BY updated_at DESC LIMIT 1 FOR UPDATE
      `;
      if (existingLive.length > 0) {
        return existingLive[0].id;
      }

      const prevMatch = await tx.match.findUnique({
        where: { id: previousMatchId },
        select: { id: true, teamA: true, teamB: true },
      });

      const lastCycle = await tx.matchCycle.findFirst({
        orderBy: { startedAt: 'desc' },
        select: { cycleNumber: true },
      });
      const nextCycleNumber = (lastCycle?.cycleNumber ?? 0) + 1;
      let nextFixture = getFixtureForCycle(nextCycleNumber);
      if (
        prevMatch &&
        nextFixture.teamA === prevMatch.teamA &&
        nextFixture.teamB === prevMatch.teamB
      ) {
        nextFixture = getFixtureForCycle(nextCycleNumber + 1);
      }

      const newMatchId = randomUUID();
      const newCycleId = randomUUID();
      const overs = nextFixture.oversPerInnings;
      const initial = createInitialMatchState({
        oversPerInnings: overs,
        teamA: nextFixture.teamA,
        teamB: nextFixture.teamB,
      });

      await tx.match.create({
        data: {
          id: newMatchId,
          currentCycleId: newCycleId,
          latestSeq: 0,
          status: 'LIVE',
          oversPerInnings: overs,
          nextOversPerInnings: overs,
          currentInnings: 1,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          extras: 0,
          targetRuns: null,
          teamA: initial.teamA,
          teamB: initial.teamB,
          battingTeam: initial.battingTeam,
          bowlingTeam: initial.bowlingTeam,
          strikerOnStrike: true,
          resultSummary: null,
        },
      });

      await tx.matchCycle.create({
        data: {
          id: newCycleId,
          matchId: newMatchId,
          cycleNumber: nextCycleNumber,
          oversPerInnings: overs,
          teamA: initial.teamA,
          teamB: initial.teamB,
          status: 'LIVE',
        },
      });

      await tx.innings.create({
        data: {
          cycleId: newCycleId,
          number: 1,
          battingTeam: initial.teamA,
          bowlingTeam: initial.teamB,
          status: 'LIVE',
        },
      });

      const nowIso = new Date().toISOString();
      await tx.outboxEvent.create({
        data: {
          eventType: 'cycle_started',
          matchId: previousMatchId,
          seq: null,
          dedupeKey: `cycle_started:${newCycleId}`,
          payload: {
            type: 'cycle_started',
            matchId: newMatchId,
            cycleId: newCycleId,
            cycleNumber: nextCycleNumber,
            oversPerInnings: overs,
            teamA: initial.teamA,
            teamB: initial.teamB,
            occurredAt: nowIso,
          },
        },
      });

      return newMatchId;
    });

    this.outbox.triggerDrain();
    return nextMatchId;
  }

  async recordDelivery(
    matchId: string,
    input: DeliveryInput,
  ): Promise<BallEventDto> {
    const ballDto = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          current_cycle_id: string | null;
          latest_seq: number;
          status: 'LIVE' | 'COMPLETED';
          overs_per_innings: number;
          current_innings: number;
          runs: number;
          wickets: number;
          legal_balls: number;
          extras: number;
          target_runs: number | null;
          team_a: string;
          team_b: string;
          batting_team: string;
          bowling_team: string;
          striker_on_strike: boolean;
          result_summary: string | null;
        }>
      >`
        SELECT id, current_cycle_id, latest_seq, status, overs_per_innings,
               current_innings, runs, wickets, legal_balls, extras, target_runs,
               team_a, team_b, batting_team, bowling_team, striker_on_strike, result_summary
        FROM matches
        WHERE id = ${matchId}
        FOR UPDATE
      `;

      if (locked.length === 0) {
        throw new NotFoundException(`Match ${matchId} not found`);
      }

      const row = locked[0];
      if (!row.current_cycle_id) {
        throw new NotFoundException(`Match ${matchId} has no active cycle`);
      }
      if (row.status !== 'LIVE') {
        throw new Error(`Match ${matchId} cycle is completed; waiting for next cycle`);
      }

      const engineState: EngineMatchState = {
        matchStatus: row.status,
        oversPerInnings: row.overs_per_innings,
        innings: row.current_innings as 1 | 2,
        teamA: row.team_a,
        teamB: row.team_b,
        battingTeam: row.batting_team,
        bowlingTeam: row.bowling_team,
        runs: row.runs,
        wickets: row.wickets,
        legalBalls: row.legal_balls,
        extras: row.extras,
        targetRuns: row.target_runs,
        strikerOnStrike: row.striker_on_strike,
        resultSummary: row.result_summary,
      };

      const transition = applyDelivery(engineState, input);
      const nextSeq = row.latest_seq + 1;
      const occurredAt = new Date();
      const postBallScore = {
        runs: transition.inningsCompleted
          ? row.runs + input.batterRuns + input.extraRuns
          : transition.nextState.runs,
        wickets: transition.inningsCompleted
          ? row.wickets + (input.wicket ? 1 : 0)
          : transition.nextState.wickets,
        extras: transition.inningsCompleted
          ? row.extras + input.extraRuns
          : transition.nextState.extras,
        runRate: calculateRunRate(
          row.runs + input.batterRuns + input.extraRuns,
          row.legal_balls + (transition.delivery.isLegal ? 1 : 0),
        ),
      };

      const overDisplay = formatOvers(
        row.legal_balls + (transition.delivery.isLegal ? 1 : 0),
      );
      const legalBallsAfterBall =
        row.legal_balls + (transition.delivery.isLegal ? 1 : 0);

      const dto: BallEventDto = {
        type: 'ball',
        matchId,
        cycleId: row.current_cycle_id,
        seq: nextSeq,
        innings: row.current_innings,
        overNumber: transition.overNumber,
        ballInOver: transition.ballInOver,
        legalBalls: legalBallsAfterBall,
        over: overDisplay,
        delivery: transition.delivery,
        score: postBallScore,
        occurredAt: occurredAt.toISOString(),
      };

      const ballRecord = await tx.ballEvent.create({
        data: {
          matchId,
          cycleId: row.current_cycle_id,
          innings: row.current_innings,
          seq: nextSeq,
          overNumber: transition.overNumber,
          ballInOver: transition.ballInOver,
          batterRuns: transition.delivery.batterRuns,
          extraRuns: transition.delivery.extraRuns,
          extraType: transition.delivery.extraType,
          isLegal: transition.delivery.isLegal,
          wicket: transition.delivery.wicket,
          dismissalType: transition.delivery.dismissalType,
          postBallState: dto as unknown as Prisma.InputJsonValue,
          occurredAt,
        },
      });

      // Update current innings row
      await tx.innings.update({
        where: {
          cycleId_number: {
            cycleId: row.current_cycle_id,
            number: row.current_innings,
          },
        },
        data: {
          runs: postBallScore.runs,
          wickets: postBallScore.wickets,
          legalBalls: legalBallsAfterBall,
          extras: postBallScore.extras,
          status: transition.inningsCompleted ? 'COMPLETED' : 'LIVE',
        },
      });

      if (transition.inningsCompleted && row.current_innings === 1) {
        await tx.innings.create({
          data: {
            cycleId: row.current_cycle_id,
            number: 2,
            battingTeam: transition.nextState.battingTeam,
            bowlingTeam: transition.nextState.bowlingTeam,
            status: 'LIVE',
          },
        });
      }

      await tx.match.update({
        where: { id: matchId },
        data: {
          latestSeq: nextSeq,
          status: transition.nextState.matchStatus,
          currentInnings: transition.nextState.innings,
          runs: transition.nextState.runs,
          wickets: transition.nextState.wickets,
          legalBalls: transition.nextState.legalBalls,
          extras: transition.nextState.extras,
          targetRuns: transition.nextState.targetRuns,
          battingTeam: transition.nextState.battingTeam,
          bowlingTeam: transition.nextState.bowlingTeam,
          strikerOnStrike: transition.nextState.strikerOnStrike,
          resultSummary: transition.nextState.resultSummary,
          lastDeliveryAt: occurredAt,
        },
      });

      // Settle any fan quiz predictions if an over just completed
      if (transition.completedOverNumber !== null) {
        const overBalls = await tx.ballEvent.findMany({
          where: {
            cycleId: row.current_cycle_id,
            innings: row.current_innings,
            overNumber: transition.completedOverNumber,
          },
          select: { batterRuns: true, extraRuns: true },
        });
        const actualRuns = overBalls.reduce(
          (sum, b) => sum + b.batterRuns + b.extraRuns,
          0,
        );
        const pendingPredictions = await tx.quizPrediction.findMany({
          where: {
            cycleId: row.current_cycle_id,
            innings: row.current_innings,
            over: transition.completedOverNumber,
            isCorrect: null,
          },
        });
        for (const pred of pendingPredictions) {
          const isCorrect = evaluatePredictionBucket(
            actualRuns,
            mapPrismaBucket(pred.bucket),
          );
          await tx.quizPrediction.update({
            where: { id: pred.id },
            data: {
              actualRuns,
              isCorrect,
              points: isCorrect ? 1 : 0,
            },
          });
        }
      }

      await tx.outboxEvent.create({
        data: {
          eventType: 'ball',
          matchId,
          seq: nextSeq,
          dedupeKey: `ball:${matchId}:${nextSeq}`,
          payload: dto as unknown as Prisma.InputJsonValue,
        },
      });

      await tx.commentary.create({
        data: {
          ballEventId: ballRecord.id,
          matchId,
          cycleId: row.current_cycle_id,
          seq: nextSeq,
          generationStatus: 'PENDING',
        },
      });

      if (transition.matchCompleted) {
        const cycle = await tx.matchCycle.update({
          where: { id: row.current_cycle_id },
          data: {
            status: 'COMPLETED',
            resultSummary: transition.nextState.resultSummary,
            endedAt: occurredAt,
          },
        });
        await tx.outboxEvent.create({
          data: {
            eventType: 'cycle_completed',
            matchId,
            seq: null,
            dedupeKey: `cycle_completed:${row.current_cycle_id}`,
            payload: {
              type: 'cycle_completed',
              matchId,
              cycleId: row.current_cycle_id,
              cycleNumber: cycle.cycleNumber,
              resultSummary:
                transition.nextState.resultSummary ?? 'Match completed',
              occurredAt: occurredAt.toISOString(),
            },
          },
        });
      }

      return dto;
    });

    this.outbox.triggerDrain();
    return ballDto;
  }
}
