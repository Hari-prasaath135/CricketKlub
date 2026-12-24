import type {
  BallDelivery,
  DismissalType,
  ExtraType,
  MatchStatus,
  PredictionBucket,
} from '@crcibuzz/contracts';

export interface EngineMatchState {
  matchStatus: MatchStatus;
  oversPerInnings: number;
  innings: 1 | 2;
  teamA: string;
  teamB: string;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  targetRuns: number | null;
  strikerOnStrike: boolean;
  resultSummary: string | null;
}

export interface DeliveryInput {
  batterRuns: number;
  extraRuns: number;
  extraType: ExtraType;
  wicket: boolean;
  dismissalType: DismissalType;
}

export interface DeliveryTransition {
  nextState: EngineMatchState;
  delivery: BallDelivery;
  overNumber: number;
  ballInOver: number;
  overDisplay: string;
  runRate: number;
  inningsCompleted: boolean;
  completedOverNumber: number | null;
  matchCompleted: boolean;
}

export class CricketRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CricketRuleError';
  }
}

export function formatOvers(legalBalls: number): string {
  if (!Number.isInteger(legalBalls) || legalBalls < 0) {
    throw new CricketRuleError(`Invalid legalBalls: ${legalBalls}`);
  }
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInCurrentOver = legalBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) {
    return 0;
  }
  return Math.round(((runs * 6) / legalBalls) * 100) / 100;
}

export function isLegalDelivery(extraType: ExtraType): boolean {
  return extraType !== 'WIDE' && extraType !== 'NO_BALL';
}

export function validateDeliveryInput(input: DeliveryInput): void {
  if (!Number.isInteger(input.batterRuns) || input.batterRuns < 0 || input.batterRuns > 6) {
    throw new CricketRuleError(`Invalid batterRuns: ${input.batterRuns}`);
  }
  if (!Number.isInteger(input.extraRuns) || input.extraRuns < 0 || input.extraRuns > 6) {
    throw new CricketRuleError(`Invalid extraRuns: ${input.extraRuns}`);
  }

  if (input.extraType === 'WIDE') {
    if (input.batterRuns !== 0) {
      throw new CricketRuleError('Batter runs must be 0 on a wide delivery');
    }
    if (input.extraRuns < 1) {
      throw new CricketRuleError('Wide delivery must have at least 1 extra run');
    }
  } else if (input.extraType === 'NO_BALL') {
    if (input.extraRuns < 1) {
      throw new CricketRuleError('No-ball delivery must have at least 1 extra run');
    }
  } else if (input.extraType === 'BYE' || input.extraType === 'LEG_BYE') {
    if (input.batterRuns !== 0) {
      throw new CricketRuleError('Batter runs must be 0 on bye/leg-bye');
    }
    if (input.extraRuns < 1) {
      throw new CricketRuleError('Bye/leg-bye must have at least 1 extra run');
    }
  } else if (input.extraRuns !== 0) {
    throw new CricketRuleError('Extra runs must be 0 when extraType is NONE');
  }

  if (input.wicket) {
    if (input.dismissalType === 'NONE') {
      throw new CricketRuleError('Dismissal type is required when wicket is true');
    }
    if (
      (input.extraType === 'WIDE' ||
        input.extraType === 'NO_BALL' ||
        input.extraType === 'BYE' ||
        input.extraType === 'LEG_BYE') &&
      input.dismissalType !== 'RUN_OUT'
    ) {
      throw new CricketRuleError(
        `Dismissal ${input.dismissalType} is not allowed on ${input.extraType}`,
      );
    }
    if (
      (input.dismissalType === 'BOWLED' ||
        input.dismissalType === 'CAUGHT' ||
        input.dismissalType === 'LBW') &&
      input.batterRuns > 0
    ) {
      throw new CricketRuleError(
        `Batter runs must be 0 on ${input.dismissalType} dismissal`,
      );
    }
  } else if (input.dismissalType !== 'NONE') {
    throw new CricketRuleError('Dismissal type must be NONE when wicket is false');
  }
}

export function createInitialMatchState(params: {
  oversPerInnings: number;
  teamA?: string;
  teamB?: string;
}): EngineMatchState {
  const teamA = params.teamA ?? 'Mumbai Meteors';
  const teamB = params.teamB ?? 'Bengaluru Bolts';
  return {
    matchStatus: 'LIVE',
    oversPerInnings: params.oversPerInnings,
    innings: 1,
    teamA,
    teamB,
    battingTeam: teamA,
    bowlingTeam: teamB,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    targetRuns: null,
    strikerOnStrike: true,
    resultSummary: null,
  };
}

export function applyDelivery(
  state: EngineMatchState,
  input: DeliveryInput,
): DeliveryTransition {
  if (state.matchStatus !== 'LIVE') {
    throw new CricketRuleError('Cannot apply delivery to a completed match');
  }
  validateDeliveryInput(input);

  const isLegal = isLegalDelivery(input.extraType);
  const totalRunsOnBall = input.batterRuns + input.extraRuns;
  const nextRuns = state.runs + totalRunsOnBall;
  const nextExtras = state.extras + input.extraRuns;
  const nextWickets = state.wickets + (input.wicket ? 1 : 0);
  const nextLegalBalls = state.legalBalls + (isLegal ? 1 : 0);

  if (nextWickets > 10) {
    throw new CricketRuleError('Wickets cannot exceed 10');
  }
  const maxLegalBalls = state.oversPerInnings * 6;
  if (nextLegalBalls > maxLegalBalls) {
    throw new CricketRuleError('Legal balls cannot exceed innings limit');
  }

  // Strike rotation: odd runs rotate strike; end of over also rotates strike.
  const runsForStrike =
    input.extraType === 'WIDE' || input.extraType === 'NO_BALL'
      ? input.batterRuns + Math.max(0, input.extraRuns - 1)
      : totalRunsOnBall;

  let nextStriker = runsForStrike % 2 === 1 ? !state.strikerOnStrike : state.strikerOnStrike;
  const completedOver = isLegal && nextLegalBalls > 0 && nextLegalBalls % 6 === 0;
  if (completedOver) {
    nextStriker = !nextStriker;
  }

  const overNumber = Math.floor(state.legalBalls / 6) + 1;
  const ballInOver = isLegal ? ((nextLegalBalls - 1) % 6) + 1 : state.legalBalls % 6;

  const chasedTarget =
    state.innings === 2 && state.targetRuns !== null && nextRuns >= state.targetRuns;
  const allOut = nextWickets >= 10;
  const oversExhausted = nextLegalBalls >= maxLegalBalls;
  const inningsCompleted = chasedTarget || allOut || oversExhausted;

  let nextState: EngineMatchState = {
    ...state,
    runs: nextRuns,
    wickets: nextWickets,
    legalBalls: nextLegalBalls,
    extras: nextExtras,
    strikerOnStrike: nextStriker,
  };

  let matchCompleted = false;

  if (inningsCompleted) {
    if (state.innings === 1) {
      nextState = {
        ...nextState,
        innings: 2,
        battingTeam: state.teamB,
        bowlingTeam: state.teamA,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        extras: 0,
        targetRuns: nextRuns + 1,
        strikerOnStrike: true,
      };
    } else {
      matchCompleted = true;
      const target = state.targetRuns ?? nextRuns + 1;
      let resultSummary: string;
      if (nextRuns >= target) {
        const wicketsRemaining = 10 - nextWickets;
        resultSummary = `${state.battingTeam} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`;
      } else if (nextRuns === target - 1) {
        resultSummary = 'Match tied';
      } else {
        const runMargin = target - 1 - nextRuns;
        resultSummary = `${state.bowlingTeam} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
      }
      nextState = {
        ...nextState,
        matchStatus: 'COMPLETED',
        resultSummary,
      };
    }
  }

  return {
    nextState,
    delivery: {
      batterRuns: input.batterRuns,
      extraRuns: input.extraRuns,
      extraType: input.extraType,
      isLegal,
      wicket: input.wicket,
      dismissalType: input.dismissalType,
    },
    overNumber,
    ballInOver,
    overDisplay: formatOvers(nextLegalBalls),
    runRate: calculateRunRate(nextRuns, nextLegalBalls),
    inningsCompleted,
    completedOverNumber: completedOver || inningsCompleted ? overNumber : null,
    matchCompleted,
  };
}

export function canAcceptPrediction(params: {
  matchStatus: MatchStatus;
  currentInnings: 1 | 2;
  currentLegalBalls: number;
  oversPerInnings: number;
  targetInnings: 1 | 2;
  targetOver: number;
}): { allowed: boolean; reason?: string } {
  if (params.matchStatus !== 'LIVE') {
    return { allowed: false, reason: 'Match is not live' };
  }
  if (params.targetOver < 1 || params.targetOver > params.oversPerInnings) {
    return {
      allowed: false,
      reason: `Over must be between 1 and ${params.oversPerInnings}`,
    };
  }
  if (params.targetInnings < params.currentInnings) {
    return { allowed: false, reason: 'Target innings has already completed' };
  }
  if (params.targetInnings === params.currentInnings) {
    const overStartBall = (params.targetOver - 1) * 6;
    if (params.currentLegalBalls >= overStartBall) {
      return {
        allowed: false,
        reason: `Over ${params.targetOver} has already started`,
      };
    }
  }
  return { allowed: true };
}

export function evaluatePredictionBucket(
  actualRuns: number,
  bucket: PredictionBucket,
): boolean {
  switch (bucket) {
    case '0-5':
      return actualRuns >= 0 && actualRuns <= 5;
    case '6-10':
      return actualRuns >= 6 && actualRuns <= 10;
    case '11+':
      return actualRuns >= 11;
  }
}
