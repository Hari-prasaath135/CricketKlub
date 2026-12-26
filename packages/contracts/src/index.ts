import { z } from 'zod';

export const RoleSchema = z.enum(['FAN', 'ADMIN']);
export type Role = z.infer<typeof RoleSchema>;

export const PredictionBucketSchema = z.enum(['0-5', '6-10', '11+']);
export type PredictionBucket = z.infer<typeof PredictionBucketSchema>;

export const ExtraTypeSchema = z.enum(['NONE', 'WIDE', 'NO_BALL', 'BYE', 'LEG_BYE']);
export type ExtraType = z.infer<typeof ExtraTypeSchema>;

export const DismissalTypeSchema = z.enum(['NONE', 'BOWLED', 'CAUGHT', 'LBW', 'RUN_OUT']);
export type DismissalType = z.infer<typeof DismissalTypeSchema>;

export const MatchStatusSchema = z.enum(['LIVE', 'COMPLETED']);
export type MatchStatus = z.infer<typeof MatchStatusSchema>;

export const ModerationStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'HELD']);
export type ModerationStatus = z.infer<typeof ModerationStatusSchema>;

// --- Auth ---

export const SignupRequestSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(80),
});
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const RefreshTokenRequestSchema = z.object({
  refreshToken: z.string().min(10).max(512),
});
export type RefreshTokenRequest = z.infer<typeof RefreshTokenRequestSchema>;

export const AuthUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string(),
  role: RoleSchema,
  createdAt: z.string(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const SignupResponseSchema = z.object({
  message: z.string(),
  user: AuthUserSchema,
});
export type SignupResponse = z.infer<typeof SignupResponseSchema>;

export const AuthResponseSchema = z.object({
  message: z.string().optional(),
  token: z.string(),
  refreshToken: z.string(),
  user: AuthUserSchema,
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const MeResponseSchema = z.object({
  user: AuthUserSchema,
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

// --- Match & Balls ---

export const ScoreProjectionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  runs: z.number().int().min(0),
  wickets: z.number().int().min(0).max(10),
  legalBalls: z.number().int().min(0),
  extras: z.number().int().min(0),
  over: z.string(),
  runRate: z.number().min(0),
  targetRuns: z.number().int().positive().nullable(),
  oversPerInnings: z.number().int().min(1).max(20),
});
export type ScoreProjection = z.infer<typeof ScoreProjectionSchema>;

export const MatchSummarySchema = z.object({
  id: z.string(),
  isDemo: z.literal(true),
  currentCycleId: z.string(),
  cycleNumber: z.number().int().positive(),
  status: MatchStatusSchema,
  resultSummary: z.string().nullable(),
  teamA: z.string(),
  teamB: z.string(),
  battingTeam: z.string(),
  bowlingTeam: z.string(),
  oversPerInnings: z.number().int().min(1).max(20),
  nextOversPerInnings: z.number().int().min(1).max(20),
  latestSeq: z.number().int().min(0),
  score: ScoreProjectionSchema,
  simulatorHealthy: z.boolean(),
  lastDeliveryAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type MatchSummary = z.infer<typeof MatchSummarySchema>;

export const BallDeliverySchema = z.object({
  batterRuns: z.number().int().min(0).max(6),
  extraRuns: z.number().int().min(0).max(6),
  extraType: ExtraTypeSchema,
  isLegal: z.boolean(),
  wicket: z.boolean(),
  dismissalType: DismissalTypeSchema,
});
export type BallDelivery = z.infer<typeof BallDeliverySchema>;

export const BallEventDtoSchema = z.object({
  type: z.literal('ball'),
  matchId: z.string(),
  cycleId: z.string(),
  seq: z.number().int().positive(),
  innings: z.number().int().min(1).max(2),
  overNumber: z.number().int().min(1),
  ballInOver: z.number().int().min(0).max(6),
  legalBalls: z.number().int().min(0),
  over: z.string(),
  delivery: BallDeliverySchema,
  score: z.object({
    runs: z.number().int().min(0),
    wickets: z.number().int().min(0).max(10),
    extras: z.number().int().min(0),
    runRate: z.number().min(0),
  }),
  occurredAt: z.string(),
});
export type BallEventDto = z.infer<typeof BallEventDtoSchema>;

export const PaginatedBallsResponseSchema = z.object({
  balls: z.array(BallEventDtoSchema),
  nextCursor: z.number().int().positive().nullable(),
  hasMore: z.boolean(),
});
export type PaginatedBallsResponse = z.infer<typeof PaginatedBallsResponseSchema>;

export const SimulateRequestSchema = z
  .object({
    oversPerInnings: z.number().int().min(1).max(20).optional(),
    advance: z.boolean().optional(),
  })
  .optional();
export type SimulateRequest = z.infer<typeof SimulateRequestSchema>;

// --- Engagement ---

export const CreatePredictionRequestSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(1).max(20),
  bucket: PredictionBucketSchema,
});
export type CreatePredictionRequest = z.infer<typeof CreatePredictionRequestSchema>;

export const PredictionDtoSchema = z.object({
  id: z.string(),
  cycleId: z.string(),
  innings: z.number().int(),
  over: z.number().int(),
  bucket: PredictionBucketSchema,
  actualRuns: z.number().int().nullable(),
  isCorrect: z.boolean().nullable(),
  points: z.number().int().nullable(),
  createdAt: z.string(),
});
export type PredictionDto = z.infer<typeof PredictionDtoSchema>;

export const LeaderboardEntrySchema = z.object({
  rank: z.number().int().positive(),
  userId: z.string(),
  name: z.string(),
  correctPredictions: z.number().int().min(0),
  totalPredictions: z.number().int().min(0),
  points: z.number().int().min(0),
});
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;

// --- Chat & Ask ---

export const CreateChatRequestSchema = z.object({
  text: z.string().trim().min(1).max(500),
});
export type CreateChatRequest = z.infer<typeof CreateChatRequestSchema>;

export const ChatMessageDtoSchema = z.object({
  id: z.string(),
  matchId: z.string(),
  userId: z.string(),
  userName: z.string(),
  text: z.string(),
  moderationStatus: ModerationStatusSchema,
  createdAt: z.string(),
});
export type ChatMessageDto = z.infer<typeof ChatMessageDtoSchema>;

export const ReportChatRequestSchema = z.object({
  reason: z.string().trim().min(1).max(250),
});
export type ReportChatRequest = z.infer<typeof ReportChatRequestSchema>;

export const AskRequestSchema = z.object({
  question: z.string().trim().min(1).max(400),
});
export type AskRequest = z.infer<typeof AskRequestSchema>;

export const AskResponseSchema = z.object({
  answer: z.string(),
  grounded: z.boolean(),
  source: z.enum(['deterministic', 'llm', 'fallback']),
});
export type AskResponse = z.infer<typeof AskResponseSchema>;

// --- WebSocket Frames ---

export const WsCycleStartedFrameSchema = z.object({
  type: z.literal('cycle_started'),
  matchId: z.string(),
  cycleId: z.string(),
  cycleNumber: z.number().int().positive(),
  oversPerInnings: z.number().int().min(1).max(20),
  teamA: z.string(),
  teamB: z.string(),
  occurredAt: z.string(),
});
export type WsCycleStartedFrame = z.infer<typeof WsCycleStartedFrameSchema>;

export const WsCycleCompletedFrameSchema = z.object({
  type: z.literal('cycle_completed'),
  matchId: z.string(),
  cycleId: z.string(),
  cycleNumber: z.number().int().positive(),
  resultSummary: z.string(),
  occurredAt: z.string(),
});
export type WsCycleCompletedFrame = z.infer<typeof WsCycleCompletedFrameSchema>;

export const WsCommentaryFrameSchema = z.object({
  type: z.literal('commentary'),
  matchId: z.string(),
  cycleId: z.string(),
  seq: z.number().int().positive(),
  text: z.string(),
  createdAt: z.string(),
});
export type WsCommentaryFrame = z.infer<typeof WsCommentaryFrameSchema>;

export const WsChatFrameSchema = z.object({
  type: z.literal('chat'),
  message: ChatMessageDtoSchema,
});
export type WsChatFrame = z.infer<typeof WsChatFrameSchema>;

export const WsStatusFrameSchema = z.object({
  type: z.literal('status'),
  matchId: z.string(),
  simulatorHealthy: z.boolean(),
  lastDeliveryAt: z.string().nullable(),
  message: z.string().optional(),
});
export type WsStatusFrame = z.infer<typeof WsStatusFrameSchema>;

export const WsResyncRequiredFrameSchema = z.object({
  type: z.literal('resync_required'),
  matchId: z.string(),
  reason: z.string(),
  lastSentSeq: z.number().int().min(0),
});
export type WsResyncRequiredFrame = z.infer<typeof WsResyncRequiredFrameSchema>;

export const WsAuthSuccessFrameSchema = z.object({
  type: z.literal('auth_success'),
  userId: z.string(),
  name: z.string(),
  role: RoleSchema,
});
export type WsAuthSuccessFrame = z.infer<typeof WsAuthSuccessFrameSchema>;

export const WsAuthErrorFrameSchema = z.object({
  type: z.literal('auth_error'),
  message: z.string(),
});
export type WsAuthErrorFrame = z.infer<typeof WsAuthErrorFrameSchema>;

export const WsSubscriptionAckFrameSchema = z.object({
  type: z.literal('subscription_ack'),
  matchId: z.string(),
  since: z.number().int().min(0),
  highWaterMark: z.number().int().min(0),
  cycleId: z.string(),
});
export type WsSubscriptionAckFrame = z.infer<typeof WsSubscriptionAckFrameSchema>;

export const WsErrorFrameSchema = z.object({
  type: z.literal('error'),
  code: z.string(),
  message: z.string(),
});
export type WsErrorFrame = z.infer<typeof WsErrorFrameSchema>;

export const WsServerFrameSchema = z.discriminatedUnion('type', [
  BallEventDtoSchema,
  WsCycleStartedFrameSchema,
  WsCycleCompletedFrameSchema,
  WsCommentaryFrameSchema,
  WsChatFrameSchema,
  WsStatusFrameSchema,
  WsResyncRequiredFrameSchema,
  WsAuthSuccessFrameSchema,
  WsAuthErrorFrameSchema,
  WsSubscriptionAckFrameSchema,
  WsErrorFrameSchema,
]);
export type WsServerFrame = z.infer<typeof WsServerFrameSchema>;

export const WsClientFrameSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('auth'), token: z.string().min(1) }),
  z.object({ type: z.literal('ping') }),
]);
export type WsClientFrame = z.infer<typeof WsClientFrameSchema>;
