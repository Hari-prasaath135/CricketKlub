export interface CommentaryFactContext {
  teamA: string;
  teamB: string;
  battingTeam: string;
  bowlingTeam: string;
  innings: number;
  over: string;
  batterRuns: number;
  extraRuns: number;
  extraType: string;
  wicket: boolean;
  dismissalType: string;
  scoreRuns: number;
  scoreWickets: number;
  runRate: number;
}

export interface AskContext {
  question: string;
  matchSummaryText: string;
  recentBallsText: string;
}

export interface ModerationDecision {
  status: 'APPROVED' | 'REJECTED';
  reason?: string;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  generateCommentary(ctx: CommentaryFactContext): Promise<string>;
  answerMatchQuestion(ctx: AskContext): Promise<string>;
  moderateChat(text: string): Promise<ModerationDecision>;
}
