import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AskResponse, BallEventDto } from '@crcibuzz/contracts';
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

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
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
    return this.withTimeout(
      this.provider.generateCommentary(ctx),
      'Commentary generation',
    );
  }

  async moderateChat(text: string): Promise<ModerationDecision> {
    return this.withTimeout(this.provider.moderateChat(text), 'Chat moderation');
  }

  async askMatch(matchId: string, question: string): Promise<AskResponse> {
    const match = await this.prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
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

    const matchSummaryText =
      `[Demo Match] ${match.battingTeam} are ${match.runs}/${match.wickets} in ${over} overs ` +
      `(Innings ${match.currentInnings}/${match.oversPerInnings} overs, RR ${runRate.toFixed(2)}, extras ${match.extras}) ` +
      `against ${match.bowlingTeam}.${targetClause}${statusClause}`;

    // Deterministic fast path for direct score/over/run-rate/wicket/target questions
    const q = question.toLowerCase();
    if (
      /\b(score|runs|wickets|overs?|run\s*rate|rr|target|who\s*is\s*batting|status|result)\b/.test(
        q,
      ) &&
      q.length < 80
    ) {
      return {
        answer: matchSummaryText,
        grounded: true,
        source: 'deterministic',
      };
    }

    const recentBalls = await this.prisma.ballEvent.findMany({
      where: { matchId, cycleId: match.currentCycleId ?? undefined },
      orderBy: { seq: 'desc' },
      take: 18,
    });

    const recentBallsText = recentBalls
      .reverse()
      .map((b) => {
        const dto = b.postBallState as unknown as BallEventDto;
        const w = dto.delivery.wicket ? ` WICKET(${dto.delivery.dismissalType})` : '';
        const ex =
          dto.delivery.extraType !== 'NONE'
            ? ` ${dto.delivery.extraType}(+${dto.delivery.extraRuns})`
            : '';
        return `seq ${dto.seq} (${dto.over}): ${dto.delivery.batterRuns}r${ex}${w} -> ${dto.score.runs}/${dto.score.wickets}`;
      })
      .join('\n');

    const askCtx: AskContext = {
      question,
      matchSummaryText,
      recentBallsText: recentBallsText || 'No deliveries recorded in current cycle yet.',
    };

    try {
      const answer = await this.withTimeout(
        this.provider.answerMatchQuestion(askCtx),
        'Ask the Match',
      );
      return {
        answer,
        grounded: true,
        source: this.provider.name === 'mock' ? 'fallback' : 'llm',
      };
    } catch (err) {
      this.logger.warn(`Ask LLM fallback triggered: ${(err as Error).message}`);
      return {
        answer: `${matchSummaryText} (AI assistant temporarily unavailable; showing authoritative match facts.)`,
        grounded: true,
        source: 'fallback',
      };
    }
  }
}
