import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  FIXTURE_ROTATION,
  getFixtureForCycle,
  projectMatchPlayers,
  TEAM_SQUADS,
  type AskResponse,
  type BallEventDto,
} from '@crcibuzz/contracts';
import { calculateRunRate, formatOvers } from '@crcibuzz/cricket-domain';
import { getEnv } from '../config/env.js';
import { PrismaService } from '../persistence/persistence.service.js';
import { HttpLlmProvider, type SupportedHttpProvider } from './http-llm.provider.js';
import type {
  AskContext,
  CommentaryFactContext,
  LlmProvider,
  ModerationDecision,
} from './llm.provider.js';
import { MockLlmProvider } from './mock-llm.provider.js';

const OUT_OF_SCOPE_REPLY =
  'I can only answer questions about Crcibuzz live, upcoming, and completed match statistics.';

const MATCH_INTENT_PATTERN =
  /\b(score|runs?|wickets?|overs?|run\s*rate|rr|rrr|required|needed|target|batting|bowling|match|team|extras?|wides?|no[\s-]?balls?|fours?|sixes?|boundar|upcoming|next\s+match|schedule|fixtures?|completed|finished|past|previous|last\s+match|result|winner|won|lost|tied|tie|chase|chasing|defend|innings|summary|stats?|statistics|ball|deliver|out|dismiss|striker|non[\s-]?striker|batter|batsman|batsmen|bowler|player|crease|toss|venue|captain|partnership|projected|economy|highest|lowest|top\s+scorer|best\s+bowler|powerplay|squad|lineup|playing|leading|ahead|behind|last\s+over)\b/i;

const OBVIOUS_OFFTOPIC_PATTERN =
  /\b(weather|temperature|rain\s+in|python|javascript|code|program|recipe|cook|movie|song|stock|crypto|bitcoin|president|capital\s+of|homework|bet|betting|odds|wagering|gambl)\b/i;

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly fallbackProvider = new MockLlmProvider();
  private provider: LlmProvider;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {
    const env = getEnv();
    if (
      (env.AI_PROVIDER === 'gemini' ||
        env.AI_PROVIDER === 'groq' ||
        env.AI_PROVIDER === 'openrouter') &&
      env.AI_API_KEY.trim().length > 0
    ) {
      this.provider = new HttpLlmProvider(
        env.AI_PROVIDER as SupportedHttpProvider,
        env.AI_API_KEY,
        env.AI_MODEL,
      );
      this.logger.log(
        `AI provider configured: ${this.provider.name} (${this.provider.model})`,
      );
    } else {
      this.provider = new MockLlmProvider();
      this.logger.log('AI provider using deterministic fallback (mock)');
    }
  }

  setProvider(provider: LlmProvider): void {
    this.provider = provider;
  }

  getProviderMeta(): { name: string; model: string } {
    return { name: this.provider.name, model: this.provider.model };
  }

  isOutOfScopeQuestion(question: string): boolean {
    const trimmed = question.trim();
    if (OBVIOUS_OFFTOPIC_PATTERN.test(trimmed)) return true;
    if (!MATCH_INTENT_PATTERN.test(trimmed)) return true;
    return false;
  }

  private async withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
    const timeoutMs = getEnv().AI_TIMEOUT_MS;
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`${label} timed out after ${timeoutMs}ms`)),
            timeoutMs,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async generateCommentary(ctx: CommentaryFactContext): Promise<string> {
    // Keep background ball-by-ball commentary instant & deterministic so live
    // LLM quota is reserved exclusively for user-facing Q&A and moderation.
    return this.fallbackProvider.generateCommentary(ctx);
  }

  async moderateChat(text: string): Promise<ModerationDecision> {
    return this.withTimeout(this.provider.moderateChat(text), 'Chat moderation');
  }

  async getAskHistory(matchId: string, userId: string): Promise<AskResponse[]> {
    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true },
    });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const rows = await this.prisma.askQuestion.findMany({
      where: { matchId, userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return rows.reverse().map((r) => ({
      id: r.id,
      matchId: r.matchId,
      cycleId: r.cycleId,
      question: r.question,
      answer: r.answer,
      grounded: r.grounded,
      source: (r.source === 'llm' || r.source === 'deterministic'
        ? r.source
        : 'fallback') as AskResponse['source'],
      createdAt: r.createdAt.toISOString(),
    }));
  }

  private async persistAsk(params: {
    matchId: string;
    cycleId: string | null;
    userId: string;
    question: string;
    answer: string;
    grounded: boolean;
    source: AskResponse['source'];
  }): Promise<AskResponse> {
    const saved = await this.prisma.askQuestion.create({
      data: {
        matchId: params.matchId,
        cycleId: params.cycleId,
        userId: params.userId,
        question: params.question.trim(),
        answer: params.answer,
        grounded: params.grounded,
        source: params.source,
      },
    });
    return {
      id: saved.id,
      matchId: saved.matchId,
      cycleId: saved.cycleId,
      question: saved.question,
      answer: saved.answer,
      grounded: saved.grounded,
      source: params.source,
      createdAt: saved.createdAt.toISOString(),
    };
  }

  async askMatch(
    matchId: string,
    question: string,
    userId: string,
  ): Promise<AskResponse> {
    const match = await this.prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    // Hard boundary: refuse unrelated questions without calling the LLM
    if (this.isOutOfScopeQuestion(question)) {
      return this.persistAsk({
        matchId,
        cycleId: match.currentCycleId,
        userId,
        question,
        answer: OUT_OF_SCOPE_REPLY,
        grounded: true,
        source: 'deterministic',
      });
    }

    const over = formatOvers(match.legalBalls);
    const runRate = calculateRunRate(match.runs, match.legalBalls);
    const targetClause =
      match.targetRuns !== null
        ? ` Target is ${match.targetRuns} (${Math.max(0, match.targetRuns - match.runs)} needed).`
        : '';
    const statusClause =
      match.status === 'COMPLETED' && match.resultSummary
        ? ` Result: ${match.resultSummary}.`
        : '';

    const activeSummary =
      `LIVE/SELECTED MATCH: ${match.teamA} vs ${match.teamB}. ` +
      `${match.battingTeam} are ${match.runs}/${match.wickets} in ${over} overs ` +
      `(Innings ${match.currentInnings}/${match.oversPerInnings} overs, RR ${runRate.toFixed(2)}, extras ${match.extras}) ` +
      `against ${match.bowlingTeam}.${targetClause}${statusClause}`;

    const lastCycle = await this.prisma.matchCycle.findFirst({
      where: { matchId: match.id },
      orderBy: { startedAt: 'desc' },
      select: { cycleNumber: true },
    });
    const currentCycleNumber = lastCycle?.cycleNumber ?? 1;

    const upcomingList = Array.from(
      { length: Math.min(5, FIXTURE_ROTATION.length - 1) },
      (_, i) => {
        const num = currentCycleNumber + i + 1;
        const f = getFixtureForCycle(num);
        return `Match #${num}: ${f.teamA} vs ${f.teamB} (${f.oversPerInnings} overs, ${f.venue})`;
      },
    );

    const completedRows = await this.prisma.match.findMany({
      where: { status: 'COMPLETED' },
      orderBy: { updatedAt: 'desc' },
      take: 5,
      select: {
        teamA: true,
        teamB: true,
        runs: true,
        wickets: true,
        legalBalls: true,
        oversPerInnings: true,
        resultSummary: true,
      },
    });
    const completedText =
      completedRows.length > 0
        ? completedRows
            .map(
              (c) =>
                `${c.teamA} vs ${c.teamB} (${c.oversPerInnings} ov): ${c.runs}/${c.wickets} in ${formatOvers(c.legalBalls)} ov — ${c.resultSummary ?? 'Completed'}`,
            )
            .join('\n')
        : 'No completed matches recorded yet.';

    const q = question.toLowerCase();

    // If the user explicitly names a different team than the live match,
    // answer about THAT team (upcoming / completed / not live) instead of
    // wrongly returning the live match's players or score.
    const liveTeamLower = `${match.teamA} ${match.teamB}`.toLowerCase();
    const mentionedOtherTeam = Object.keys(TEAM_SQUADS).find((team) => {
      if (liveTeamLower.includes(team.toLowerCase())) return false;
      const city = team.split(' ')[0]?.toLowerCase() ?? '';
      return city.length >= 4 && new RegExp(`\\b${city}\\b`, 'i').test(q);
    });

    if (mentionedOtherTeam) {
      const completedMatch = completedRows.find(
        (c) =>
          c.teamA.toLowerCase() === mentionedOtherTeam.toLowerCase() ||
          c.teamB.toLowerCase() === mentionedOtherTeam.toLowerCase(),
      );
      const upcomingMatch = upcomingList.find((u) =>
        u.toLowerCase().includes(mentionedOtherTeam.toLowerCase()),
      );

      let answer: string;
      if (upcomingMatch && /\b(striker|bowler|batter|batsman|crease|score|batting|bowling|live)\b/.test(q)) {
        answer = `${mentionedOtherTeam} are not playing live right now. Up next: ${upcomingMatch.replace(/^Match #\d+:\s*/, '')}.`;
      } else if (completedMatch) {
        answer = `${mentionedOtherTeam}'s latest match (${completedMatch.teamA} vs ${completedMatch.teamB}) is completed: ${completedMatch.resultSummary ?? `${completedMatch.runs}/${completedMatch.wickets} in ${formatOvers(completedMatch.legalBalls)} ov`}.`;
      } else if (upcomingMatch) {
        answer = `${mentionedOtherTeam}'s next match is ${upcomingMatch.replace(/^Match #\d+:\s*/, '')}.`;
      } else {
        answer = `${mentionedOtherTeam} are not in the current live match (${match.teamA} vs ${match.teamB}).`;
      }

      return this.persistAsk({
        matchId,
        cycleId: match.currentCycleId,
        userId,
        question,
        answer,
        grounded: true,
        source: 'deterministic',
      });
    }

    // Load current-cycle balls so player projection matches the live scorecard 1:1
    const allCycleBalls = await this.prisma.ballEvent.findMany({
      where: { matchId, cycleId: match.currentCycleId ?? undefined },
      orderBy: { seq: 'asc' },
    });
    const cycleBallDtos = allCycleBalls.map(
      (b) => b.postBallState as unknown as BallEventDto,
    );
    const projected = projectMatchPlayers(
      {
        currentCycleId: match.currentCycleId ?? '',
        cycleNumber: currentCycleNumber,
        teamA: match.teamA,
        teamB: match.teamB,
        battingTeam: match.battingTeam,
        bowlingTeam: match.bowlingTeam,
        score: {
          innings: match.currentInnings,
          runs: match.runs,
          wickets: match.wickets,
          legalBalls: match.legalBalls,
          over,
          extras: match.extras,
          oversPerInnings: match.oversPerInnings,
          targetRuns: match.targetRuns,
          runRate,
        },
      },
      cycleBallDtos,
    );

    const { striker, nonStriker, bowler } = projected.lineup;
    const playerSummaryLines = [
      `Toss winner: ${projected.tossWinner}.`,
      striker
        ? `Striker: ${striker.name} (${striker.runs} off ${striker.balls} balls, ${striker.fours}x4, ${striker.sixes}x6).`
        : null,
      nonStriker
        ? `Non-striker: ${nonStriker.name} (${nonStriker.runs} off ${nonStriker.balls} balls).`
        : null,
      bowler
        ? `Current bowler: ${bowler.name} (${bowler.overs} ov, ${bowler.wickets}/${bowler.runsConceded}).`
        : null,
      projected.topBatter
        ? `Top scorer: ${projected.topBatter.name} (${projected.topBatter.runs} off ${projected.topBatter.balls}).`
        : null,
    ]
      .filter(Boolean)
      .join(' ');

    // Deterministic fast paths — simplified, direct answers to only what was asked
    if (/\b(upcoming|next\s+match|schedule|fixtures?)\b/.test(q) && q.length < 90) {
      const next = upcomingList.slice(0, 3).map((s) => s.replace(/^Match #\d+:\s*/, ''));
      return this.persistAsk({
        matchId,
        cycleId: match.currentCycleId,
        userId,
        question,
        answer: `Next up: ${next.join(' • ')}.`,
        grounded: true,
        source: 'deterministic',
      });
    }

    if (/\b(completed|finished|last\s+match|previous\s+match|past)\b/.test(q) && q.length < 90) {
      const latest = completedRows[0];
      const answer = latest
        ? `Last match: ${latest.teamA} vs ${latest.teamB} — ${latest.resultSummary ?? `${latest.runs}/${latest.wickets} in ${formatOvers(latest.legalBalls)} ov`}.`
        : 'No completed matches recorded yet.';
      return this.persistAsk({
        matchId,
        cycleId: match.currentCycleId,
        userId,
        question,
        answer,
        grounded: true,
        source: 'deterministic',
      });
    }

    const neededRuns =
      match.targetRuns !== null ? Math.max(0, match.targetRuns - match.runs) : null;

    if (q.length < 80) {
      if (/\b(target|need|needed|chase|chasing)\b/.test(q)) {
        const answer =
          neededRuns !== null && match.targetRuns !== null
            ? `${match.battingTeam} need ${neededRuns} runs to win (target ${match.targetRuns}, currently ${match.runs}/${match.wickets}).`
            : `No target yet — ${match.battingTeam} are batting first at ${match.runs}/${match.wickets} (${over}/${match.oversPerInnings} ov).`;
        return this.persistAsk({
          matchId,
          cycleId: match.currentCycleId,
          userId,
          question,
          answer,
          grounded: true,
          source: 'deterministic',
        });
      }

      if (/\b(run\s*rate|rr)\b/.test(q) && !/\bscore\b/.test(q)) {
        return this.persistAsk({
          matchId,
          cycleId: match.currentCycleId,
          userId,
          question,
          answer: `${match.battingTeam}'s run rate is ${runRate.toFixed(2)} (${match.runs}/${match.wickets} in ${over} ov).`,
          grounded: true,
          source: 'deterministic',
        });
      }

      if (/\bextras?\b/.test(q) && !/\bscore\b/.test(q)) {
        return this.persistAsk({
          matchId,
          cycleId: match.currentCycleId,
          userId,
          question,
          answer: `${match.battingTeam} have ${match.extras} extras in this innings.`,
          grounded: true,
          source: 'deterministic',
        });
      }

      if (/\bwickets?\b/.test(q) && !/\bscore\b/.test(q)) {
        return this.persistAsk({
          matchId,
          cycleId: match.currentCycleId,
          userId,
          question,
          answer: `${match.battingTeam} have lost ${match.wickets} wicket${match.wickets === 1 ? '' : 's'} (${match.runs}/${match.wickets} in ${over} ov).`,
          grounded: true,
          source: 'deterministic',
        });
      }

      if (/\bnon[\s-]?striker\b/.test(q)) {
        const answer = nonStriker
          ? `${nonStriker.name} is at the non-striker's end (${nonStriker.runs} off ${nonStriker.balls} balls) for ${match.battingTeam}.`
          : `${match.battingTeam} are batting against ${match.bowlingTeam} (${match.runs}/${match.wickets} in ${over} ov).`;
        return this.persistAsk({
          matchId,
          cycleId: match.currentCycleId,
          userId,
          question,
          answer,
          grounded: true,
          source: 'deterministic',
        });
      }

      if (/\bstriker\b/.test(q)) {
        const answer = striker
          ? `${striker.name} is on strike (${striker.runs} off ${striker.balls} balls) for ${match.battingTeam}.`
          : `${match.battingTeam} are batting against ${match.bowlingTeam} (${match.runs}/${match.wickets} in ${over} ov).`;
        return this.persistAsk({
          matchId,
          cycleId: match.currentCycleId,
          userId,
          question,
          answer,
          grounded: true,
          source: 'deterministic',
        });
      }

      if (/\b(current\s+bowler|who\s*(is|'s)?\s*bowling|bowler)\b/.test(q)) {
        const answer = bowler
          ? `${bowler.name} is bowling for ${match.bowlingTeam} (${bowler.overs} ov, ${bowler.wickets}/${bowler.runsConceded}).`
          : `${match.bowlingTeam} are bowling against ${match.battingTeam}.`;
        return this.persistAsk({
          matchId,
          cycleId: match.currentCycleId,
          userId,
          question,
          answer,
          grounded: true,
          source: 'deterministic',
        });
      }

      if (/\btoss\b/.test(q)) {
        return this.persistAsk({
          matchId,
          cycleId: match.currentCycleId,
          userId,
          question,
          answer: `${projected.tossWinner} won the toss.`,
          grounded: true,
          source: 'deterministic',
        });
      }

      if (/\b(top\s+scorer|highest\s+scorer)\b/.test(q) && projected.topBatter) {
        return this.persistAsk({
          matchId,
          cycleId: match.currentCycleId,
          userId,
          question,
          answer: `${projected.topBatter.name} is the top scorer with ${projected.topBatter.runs} off ${projected.topBatter.balls} balls.`,
          grounded: true,
          source: 'deterministic',
        });
      }

      if (/\bwho\s*(is|'s)?\s*(batting|bowling)\b/.test(q)) {
        return this.persistAsk({
          matchId,
          cycleId: match.currentCycleId,
          userId,
          question,
          answer: `${match.battingTeam} are batting and ${match.bowlingTeam} are bowling (${match.runs}/${match.wickets} in ${over} ov).`,
          grounded: true,
          source: 'deterministic',
        });
      }

      if (
        /\b(score|status|result)\b/.test(q) &&
        !/\b(summary|summarize|happened|last\s+over|previous\s+over|ball|deliver|explain|describe)\b/.test(
          q,
        )
      ) {
        const shortTarget =
          neededRuns !== null && match.targetRuns !== null
            ? ` Target ${match.targetRuns} (${neededRuns} needed).`
            : '';
        const answer =
          match.status === 'COMPLETED' && match.resultSummary
            ? `${match.teamA} vs ${match.teamB}: ${match.resultSummary}.`
            : `${match.battingTeam}: ${match.runs}/${match.wickets} in ${over} ov (RR ${runRate.toFixed(2)}).${shortTarget}`;
        return this.persistAsk({
          matchId,
          cycleId: match.currentCycleId,
          userId,
          question,
          answer,
          grounded: true,
          source: 'deterministic',
        });
      }
    }

    const recentBallsText = cycleBallDtos
      .slice(-24)
      .map((dto) => {
        const w = dto.delivery.wicket ? ` WICKET(${dto.delivery.dismissalType})` : '';
        const ex =
          dto.delivery.extraType !== 'NONE'
            ? ` ${dto.delivery.extraType}(+${dto.delivery.extraRuns})`
            : '';
        return `over ${dto.over}: ${dto.delivery.batterRuns}r${ex}${w} -> ${dto.score.runs}/${dto.score.wickets}`;
      })
      .join('\n');

    const matchSummaryText =
      `${activeSummary}\n` +
      `PLAYERS: ${playerSummaryLines}\n\n` +
      `UPCOMING MATCHES:\n${upcomingList.join('\n')}\n\n` +
      `RECENT COMPLETED MATCHES:\n${completedText}`;

    const askCtx: AskContext = {
      question,
      matchSummaryText,
      recentBallsText: recentBallsText || 'No deliveries recorded yet.',
    };

    try {
      const answer = await this.withTimeout(
        this.provider.answerMatchQuestion(askCtx),
        'Ask the Match',
      );
      return this.persistAsk({
        matchId,
        cycleId: match.currentCycleId,
        userId,
        question,
        answer,
        grounded: true,
        source: this.provider.name === 'mock' ? 'fallback' : 'llm',
      });
    } catch (err) {
      this.logger.warn(`Ask LLM fallback triggered: ${(err as Error).message}`);
      const shortTarget =
        neededRuns !== null && match.targetRuns !== null
          ? ` Need ${neededRuns} to reach ${match.targetRuns}.`
          : '';
      return this.persistAsk({
        matchId,
        cycleId: match.currentCycleId,
        userId,
        question,
        answer: `${match.battingTeam}: ${match.runs}/${match.wickets} in ${over} ov vs ${match.bowlingTeam} (RR ${runRate.toFixed(2)}).${shortTarget}`,
        grounded: true,
        source: 'fallback',
      });
    }
  }
}
