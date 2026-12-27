import { jest } from '@jest/globals';
import { ServiceUnavailableException } from '@nestjs/common';
import { AiService } from '../src/modules/ai/ai.service.js';
import { VoiceService } from '../src/modules/ai/voice.service.js';
import { resetEnvCache } from '../src/modules/config/env.js';
import type { PrismaService } from '../src/modules/persistence/persistence.service.js';

describe('AiService & VoiceService unit tests', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
      JWT_SECRET: 'test-only-super-secret-jwt-key-32-chars!!',
      AI_PROVIDER: 'mock',
      AI_API_KEY: '',
      SARVAM_API_KEY: '',
      AI_TIMEOUT_MS: '5000',
    };
    resetEnvCache();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetEnvCache();
  });

  function createMockPrisma() {
    type AsyncFn = (...args: unknown[]) => Promise<unknown>;
    const prisma = {
      match: {
        findUnique: jest.fn<AsyncFn>(),
        findMany: jest.fn<AsyncFn>(),
      },
      matchCycle: {
        findFirst: jest.fn<AsyncFn>(),
      },
      ballEvent: {
        findMany: jest.fn<AsyncFn>(),
      },
      askQuestion: {
        create: jest.fn<AsyncFn>(),
        findMany: jest.fn<AsyncFn>(),
      },
    };
    return { prisma: prisma as unknown as PrismaService, mock: prisma };
  }

  it('flags off-topic questions and allows live/upcoming/completed match questions', () => {
    const { prisma } = createMockPrisma();
    const service = new AiService(prisma);

    expect(service.isOutOfScopeQuestion('What is the weather in Tokyo?')).toBe(true);
    expect(service.isOutOfScopeQuestion('Write a Python sorting script')).toBe(true);
    expect(service.isOutOfScopeQuestion('Give me betting odds for this game')).toBe(true);
    expect(service.isOutOfScopeQuestion('What is the current score and run rate?')).toBe(false);
    expect(service.isOutOfScopeQuestion('What are the upcoming matches?')).toBe(false);
    expect(service.isOutOfScopeQuestion('Who won the last completed match?')).toBe(false);
    expect(service.isOutOfScopeQuestion('Who is the current striker right now?')).toBe(false);
    expect(service.isOutOfScopeQuestion('Who is bowling this over?')).toBe(false);
    expect(service.isOutOfScopeQuestion('How many extras so far?')).toBe(false);
  });

  it('refuses out-of-scope questions deterministically and persists to ask_questions with IDs', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new AiService(prisma);

    mock.match.findUnique.mockResolvedValueOnce({
      id: 'match-uuid-1',
      currentCycleId: 'cycle-uuid-1',
      teamA: 'Mumbai Meteors',
      teamB: 'Bengaluru Bolts',
      battingTeam: 'Mumbai Meteors',
      bowlingTeam: 'Bengaluru Bolts',
      runs: 24,
      wickets: 1,
      legalBalls: 10,
      extras: 2,
      targetRuns: null,
      currentInnings: 1,
      oversPerInnings: 4,
      status: 'LIVE',
      resultSummary: null,
    });
    mock.askQuestion.create.mockImplementationOnce(async (args) => {
      const { data } = args as { data: Record<string, unknown> };
      return {
        id: 'ask-uuid-1',
        matchId: data.matchId,
        cycleId: data.cycleId,
        userId: data.userId,
        question: data.question,
        answer: data.answer,
        grounded: data.grounded,
        source: data.source,
        createdAt: new Date('2026-12-27T12:00:00.000Z'),
      };
    });

    const res = await service.askMatch(
      'match-uuid-1',
      'What is the capital of France?',
      'user-uuid-1',
    );

    expect(res.id).toBe('ask-uuid-1');
    expect(res.matchId).toBe('match-uuid-1');
    expect(res.cycleId).toBe('cycle-uuid-1');
    expect(res.source).toBe('deterministic');
    expect(res.answer).toContain('only answer questions about Crcibuzz live, upcoming, and completed match statistics');
  });

  it('returns live deterministic upcoming matches and persists the record', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new AiService(prisma);

    mock.match.findUnique.mockResolvedValueOnce({
      id: 'match-uuid-2',
      currentCycleId: 'cycle-uuid-2',
      teamA: 'Mumbai Meteors',
      teamB: 'Bengaluru Bolts',
      battingTeam: 'Mumbai Meteors',
      bowlingTeam: 'Bengaluru Bolts',
      runs: 10,
      wickets: 0,
      legalBalls: 6,
      extras: 0,
      targetRuns: null,
      currentInnings: 1,
      oversPerInnings: 4,
      status: 'LIVE',
      resultSummary: null,
    });
    mock.matchCycle.findFirst.mockResolvedValueOnce({ cycleNumber: 1 });
    mock.match.findMany.mockResolvedValueOnce([]);
    mock.ballEvent.findMany.mockResolvedValueOnce([]);
    mock.askQuestion.create.mockImplementationOnce(async (args) => {
      const { data } = args as { data: Record<string, unknown> };
      return {
        id: 'ask-uuid-2',
        matchId: data.matchId,
        cycleId: data.cycleId,
        userId: data.userId,
        question: data.question,
        answer: data.answer,
        grounded: data.grounded,
        source: data.source,
        createdAt: new Date('2026-12-27T12:00:00.000Z'),
      };
    });

    const res = await service.askMatch(
      'match-uuid-2',
      'What are the upcoming matches?',
      'user-uuid-1',
    );
    expect(res.source).toBe('deterministic');
    expect(res.answer).toContain('Next up:');
    expect(res.answer).toContain('Chennai Comets vs Delhi Dynamos');
  });

  it('gives simplified direct answers for target, run rate, extras, wickets, batting team, and score', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new AiService(prisma);

    const baseMatch = {
      id: 'match-uuid-3',
      currentCycleId: 'cycle-uuid-3',
      teamA: 'Gujarat Giants',
      teamB: 'Lucknow Lions',
      battingTeam: 'Lucknow Lions',
      bowlingTeam: 'Gujarat Giants',
      runs: 12,
      wickets: 0,
      legalBalls: 5,
      extras: 2,
      targetRuns: 31,
      currentInnings: 2,
      oversPerInnings: 4,
      status: 'LIVE',
      resultSummary: null,
    };

    mock.match.findUnique.mockResolvedValue(baseMatch);
    mock.matchCycle.findFirst.mockResolvedValue({ cycleNumber: 2 });
    mock.match.findMany.mockResolvedValue([]);
    mock.ballEvent.findMany.mockResolvedValue([]);
    mock.askQuestion.create.mockImplementation(async (args) => {
      const { data } = args as { data: Record<string, unknown> };
      return {
        id: 'ask-uuid-3',
        matchId: data.matchId,
        cycleId: data.cycleId,
        userId: data.userId,
        question: data.question,
        answer: data.answer,
        grounded: data.grounded,
        source: data.source,
        createdAt: new Date('2026-12-27T12:00:00.000Z'),
      };
    });

    const target = await service.askMatch('match-uuid-3', 'What is the target?', 'u1');
    expect(target.answer).toBe('Lucknow Lions need 19 runs to win (target 31, currently 12/0).');

    const rr = await service.askMatch('match-uuid-3', 'What is the run rate?', 'u1');
    expect(rr.answer).toBe("Lucknow Lions's run rate is 14.40 (12/0 in 0.5 ov).");

    const extras = await service.askMatch('match-uuid-3', 'How many extras?', 'u1');
    expect(extras.answer).toBe('Lucknow Lions have 2 extras in this innings.');

    const wickets = await service.askMatch('match-uuid-3', 'How many wickets fell?', 'u1');
    expect(wickets.answer).toBe('Lucknow Lions have lost 0 wickets (12/0 in 0.5 ov).');

    const batting = await service.askMatch('match-uuid-3', 'Who is batting?', 'u1');
    expect(batting.answer).toBe('Lucknow Lions are batting and Gujarat Giants are bowling (12/0 in 0.5 ov).');

    const score = await service.askMatch('match-uuid-3', 'What is the score?', 'u1');
    expect(score.answer).toBe('Lucknow Lions: 12/0 in 0.5 ov (RR 14.40). Target 31 (19 needed).');
    expect(score.answer).not.toContain('temporarily unavailable');

    const liveStriker = await service.askMatch('match-uuid-3', 'Who is the current striker?', 'u1');
    expect(liveStriker.answer).toContain('is on strike');
    expect(liveStriker.answer).toContain('Lucknow Lions');
  });

  it('does not confuse another team question with the live match', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new AiService(prisma);

    mock.match.findUnique.mockResolvedValue({
      id: 'match-uuid-5',
      currentCycleId: 'cycle-uuid-5',
      teamA: 'Pune Pioneers',
      teamB: 'Kochi Knights',
      battingTeam: 'Pune Pioneers',
      bowlingTeam: 'Kochi Knights',
      runs: 24,
      wickets: 0,
      legalBalls: 10,
      extras: 1,
      targetRuns: null,
      currentInnings: 1,
      oversPerInnings: 3,
      status: 'LIVE',
      resultSummary: null,
    });
    mock.matchCycle.findFirst.mockResolvedValue({ cycleNumber: 1 });
    mock.match.findMany.mockResolvedValue([]);
    mock.askQuestion.create.mockImplementation(async (args) => {
      const { data } = args as { data: Record<string, unknown> };
      return {
        id: 'ask-uuid-5',
        matchId: data.matchId,
        cycleId: data.cycleId,
        userId: data.userId,
        question: data.question,
        answer: data.answer,
        grounded: data.grounded,
        source: data.source,
        createdAt: new Date('2026-12-27T12:00:00.000Z'),
      };
    });

    const res = await service.askMatch(
      'match-uuid-5',
      'Who is the striker in the Punjab match?',
      'u1',
    );
    expect(res.source).toBe('deterministic');
    expect(res.answer).toContain('Punjab Panthers');
    expect(res.answer).not.toContain('Pune Pioneers');
  });

  it('keeps LLM fallback concise and clean without noisy parenthetical dump', async () => {
    const { prisma, mock } = createMockPrisma();
    const service = new AiService(prisma);
    service.setProvider({
      name: 'groq',
      model: 'test',
      generateCommentary: async () => 'x',
      moderateChat: async () => ({ status: 'APPROVED' }),
      answerMatchQuestion: async () => {
        throw new Error('429 rate limited');
      },
    });

    mock.match.findUnique.mockResolvedValue({
      id: 'match-uuid-4',
      currentCycleId: 'cycle-uuid-4',
      teamA: 'Gujarat Giants',
      teamB: 'Lucknow Lions',
      battingTeam: 'Lucknow Lions',
      bowlingTeam: 'Gujarat Giants',
      runs: 12,
      wickets: 0,
      legalBalls: 5,
      extras: 2,
      targetRuns: 31,
      currentInnings: 2,
      oversPerInnings: 4,
      status: 'LIVE',
      resultSummary: null,
    });
    mock.matchCycle.findFirst.mockResolvedValue({ cycleNumber: 2 });
    mock.match.findMany.mockResolvedValue([]);
    mock.ballEvent.findMany.mockResolvedValue([]);
    mock.askQuestion.create.mockImplementation(async (args) => {
      const { data } = args as { data: Record<string, unknown> };
      return {
        id: 'ask-uuid-4',
        matchId: data.matchId,
        cycleId: data.cycleId,
        userId: data.userId,
        question: data.question,
        answer: data.answer,
        grounded: data.grounded,
        source: data.source,
        createdAt: new Date('2026-12-27T12:00:00.000Z'),
      };
    });

    const res = await service.askMatch(
      'match-uuid-4',
      'Summarize what happened in the last over please',
      'u1',
    );
    expect(res.source).toBe('fallback');
    expect(res.answer).toBe(
      'Lucknow Lions: 12/0 in 0.5 ov vs Gujarat Giants (RR 14.40). Need 19 to reach 31.',
    );
    expect(res.answer).not.toContain('temporarily unavailable');
  });

  it('fails gracefully when Groq STT or Sarvam TTS keys are not configured', async () => {
    const voice = new VoiceService();

    await expect(
      voice.transcribeAudio({
        audioBase64: Buffer.from('fake-audio').toString('base64'),
        mimeType: 'audio/webm',
      }),
    ).rejects.toThrow(ServiceUnavailableException);

    await expect(
      voice.synthesizeSpeech({ text: 'Mumbai Meteors are 24 for 1.' }),
    ).rejects.toThrow(ServiceUnavailableException);
  });
});
