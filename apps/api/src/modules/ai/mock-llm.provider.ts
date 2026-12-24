import type {
  AskContext,
  CommentaryFactContext,
  LlmProvider,
  ModerationDecision,
} from './llm.provider.js';

const BLOCKED_PATTERNS = [
  /\b(kill|murder|suicide|slur)\b/i,
  /https?:\/\/\S+/i,
];

export class MockLlmProvider implements LlmProvider {
  readonly name = 'mock';
  readonly model = 'deterministic-fallback';

  async generateCommentary(ctx: CommentaryFactContext): Promise<string> {
    const scoreStr = `${ctx.battingTeam} ${ctx.scoreRuns}/${ctx.scoreWickets} (${ctx.over})`;
    if (ctx.wicket) {
      return `WICKET! ${ctx.dismissalType.toLowerCase().replace('_', ' ')}! ${scoreStr}.`;
    }
    if (ctx.extraType === 'WIDE') {
      return `Wide called, ${ctx.extraRuns} extra run. ${scoreStr}.`;
    }
    if (ctx.extraType === 'NO_BALL') {
      return `No-ball! ${ctx.batterRuns + ctx.extraRuns} added. ${scoreStr}.`;
    }
    if (ctx.batterRuns === 6) {
      return `SIX! Launched over the ropes! ${scoreStr}.`;
    }
    if (ctx.batterRuns === 4) {
      return `FOUR! Cracked to the boundary! ${scoreStr}.`;
    }
    if (ctx.batterRuns === 0) {
      return `Dot ball, tight line from ${ctx.bowlingTeam}. ${scoreStr}.`;
    }
    return `${ctx.batterRuns} run${ctx.batterRuns === 1 ? '' : 's'} taken. ${scoreStr}.`;
  }

  async answerMatchQuestion(ctx: AskContext): Promise<string> {
    return `${ctx.matchSummaryText} (Fallback summary — no external LLM configured.)`;
  }

  async moderateChat(text: string): Promise<ModerationDecision> {
    for (const pattern of BLOCKED_PATTERNS) {
      if (pattern.test(text)) {
        return {
          status: 'REJECTED',
          reason: 'Message violated community safety rules',
        };
      }
    }
    return { status: 'APPROVED' };
  }
}
