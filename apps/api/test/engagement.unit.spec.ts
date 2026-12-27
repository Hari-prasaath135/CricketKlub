import { jest } from '@jest/globals';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { EngagementService } from '../src/modules/engagement/engagement.service.js';
import type { PrismaService } from '../src/modules/persistence/persistence.service.js';

describe('EngagementService unit tests', () => {
  function createMockPrisma() {
    type AsyncFn = (...args: unknown[]) => Promise<unknown>;
    const prisma = {
      match: { findUnique: jest.fn<AsyncFn>() },
      quizPrediction: {
        findUnique: jest.fn<AsyncFn>(),
        findMany: jest.fn<AsyncFn>(),
        create: jest.fn<AsyncFn>(),
      },
      $queryRaw: jest.fn<AsyncFn>(),
    };
    return { prisma: prisma as unknown as PrismaService, mock: prisma };
  }

  it('creates a valid prediction for an upcoming over', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new EngagementService(prisma);

    mock.match.findUnique.mockResolvedValueOnce({
      id: 'm1',
      currentCycleId: 'c1',
      status: 'LIVE',
      currentInnings: 1,
      legalBalls: 2,
      oversPerInnings: 4,
    });
    mock.quizPrediction.findUnique.mockResolvedValueOnce(null);
    mock.quizPrediction.create.mockResolvedValueOnce({
      id: 'p1',
      cycleId: 'c1',
      innings: 1,
      over: 2,
      bucket: 'BUCKET_6_10',
      actualRuns: null,
      isCorrect: null,
      points: null,
      createdAt: new Date('2026-12-27T12:00:00.000Z'),
    });

    const res = await service.createPrediction({
      userId: 'u1',
      matchId: 'm1',
      innings: 1,
      over: 2,
      bucket: '6-10',
    });

    expect(res.id).toBe('p1');
    expect(res.bucket).toBe('6-10');
    expect(res.isCorrect).toBeNull();
  });

  it('rejects duplicate prediction with ConflictException and locked over with BadRequestException', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new EngagementService(prisma);

    mock.match.findUnique.mockResolvedValueOnce({
      id: 'm1',
      currentCycleId: 'c1',
      status: 'LIVE',
      currentInnings: 1,
      legalBalls: 2,
      oversPerInnings: 4,
    });
    mock.quizPrediction.findUnique.mockResolvedValueOnce({ id: 'existing' });

    await expect(
      service.createPrediction({
        userId: 'u1',
        matchId: 'm1',
        innings: 1,
        over: 2,
        bucket: '0-5',
      }),
    ).rejects.toThrow(ConflictException);

    mock.match.findUnique.mockResolvedValueOnce({
      id: 'm1',
      currentCycleId: 'c1',
      status: 'LIVE',
      currentInnings: 1,
      legalBalls: 6,
      oversPerInnings: 4,
    });

    await expect(
      service.createPrediction({
        userId: 'u1',
        matchId: 'm1',
        innings: 1,
        over: 1,
        bucket: '11+',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns settled user picks from getMyPredictions', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new EngagementService(prisma);

    mock.match.findUnique.mockResolvedValueOnce({ id: 'm1', currentCycleId: 'c1' });
    mock.quizPrediction.findMany.mockResolvedValueOnce([
      {
        id: 'p2',
        cycleId: 'c1',
        innings: 1,
        over: 2,
        bucket: 'BUCKET_6_10',
        actualRuns: 8,
        isCorrect: true,
        points: 1,
        createdAt: new Date('2026-12-27T12:01:00.000Z'),
      },
    ]);

    const res = await service.getMyPredictions('u1', 'm1');
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({
      bucket: '6-10',
      actualRuns: 8,
      isCorrect: true,
      points: 1,
    });
  });

  it('ranks leaderboard entries correctly for both match and all scopes', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new EngagementService(prisma);

    mock.match.findUnique.mockResolvedValue({ id: 'm1' });
    mock.$queryRaw.mockResolvedValue([
      {
        user_id: 'u1',
        name: 'Asha',
        correct_predictions: 3n,
        total_predictions: 4n,
        points: 3n,
      },
      {
        user_id: 'u2',
        name: 'Vikram',
        correct_predictions: 1n,
        total_predictions: 3n,
        points: 1n,
      },
    ]);

    const allBoard = await service.getLeaderboard('m1', 'all');
    expect(allBoard[0]).toMatchObject({ rank: 1, userId: 'u1', points: 3, correctPredictions: 3 });
    expect(allBoard[1]).toMatchObject({ rank: 2, userId: 'u2', points: 1, totalPredictions: 3 });

    const matchBoard = await service.getLeaderboard('m1', 'match');
    expect(matchBoard).toHaveLength(2);
    expect(mock.$queryRaw).toHaveBeenCalledTimes(2);
  });
});
