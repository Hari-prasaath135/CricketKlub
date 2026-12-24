import {
  applyDelivery,
  calculateRunRate,
  canAcceptPrediction,
  createInitialMatchState,
  CricketRuleError,
  evaluatePredictionBucket,
  formatOvers,
} from './engine.js';
import { generateSimulatedDelivery } from './generator.js';

describe('cricket-domain engine', () => {
  it('formats overs from integer legalBalls (94 -> 15.4)', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(94)).toBe('15.4');
  });

  it('calculates run rate safely at 0 balls and matches 142 runs / 94 balls = 9.06', () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(5, 0)).toBe(0);
    expect(calculateRunRate(142, 94)).toBe(9.06);
  });

  it('does not increment legalBalls on WIDE or NO_BALL', () => {
    const initial = createInitialMatchState({ oversPerInnings: 3 });
    const wide = applyDelivery(initial, {
      batterRuns: 0,
      extraRuns: 1,
      extraType: 'WIDE',
      wicket: false,
      dismissalType: 'NONE',
    });
    expect(wide.nextState.runs).toBe(1);
    expect(wide.nextState.extras).toBe(1);
    expect(wide.nextState.legalBalls).toBe(0);
    expect(wide.delivery.isLegal).toBe(false);

    const noBall = applyDelivery(wide.nextState, {
      batterRuns: 4,
      extraRuns: 1,
      extraType: 'NO_BALL',
      wicket: false,
      dismissalType: 'NONE',
    });
    expect(noBall.nextState.runs).toBe(6);
    expect(noBall.nextState.legalBalls).toBe(0);
  });

  it('rejects invalid dismissal on WIDE (e.g. BOWLED) but allows RUN_OUT', () => {
    const initial = createInitialMatchState({ oversPerInnings: 3 });
    expect(() =>
      applyDelivery(initial, {
        batterRuns: 0,
        extraRuns: 1,
        extraType: 'WIDE',
        wicket: true,
        dismissalType: 'BOWLED',
      }),
    ).toThrow(CricketRuleError);

    const runOut = applyDelivery(initial, {
      batterRuns: 0,
      extraRuns: 1,
      extraType: 'WIDE',
      wicket: true,
      dismissalType: 'RUN_OUT',
    });
    expect(runOut.nextState.wickets).toBe(1);
  });

  it('transitions innings after oversPerInnings * 6 legal balls and completes chase', () => {
    let state = createInitialMatchState({ oversPerInnings: 1 });
    for (let i = 0; i < 6; i += 1) {
      const res = applyDelivery(state, {
        batterRuns: 1,
        extraRuns: 0,
        extraType: 'NONE',
        wicket: false,
        dismissalType: 'NONE',
      });
      state = res.nextState;
    }
    expect(state.innings).toBe(2);
    expect(state.targetRuns).toBe(7);
    expect(state.legalBalls).toBe(0);

    // Chase with 6 + 1
    const six = applyDelivery(state, {
      batterRuns: 6,
      extraRuns: 0,
      extraType: 'NONE',
      wicket: false,
      dismissalType: 'NONE',
    });
    expect(six.matchCompleted).toBe(false);
    const single = applyDelivery(six.nextState, {
      batterRuns: 1,
      extraRuns: 0,
      extraType: 'NONE',
      wicket: false,
      dismissalType: 'NONE',
    });
    expect(single.matchCompleted).toBe(true);
    expect(single.nextState.matchStatus).toBe('COMPLETED');
    expect(single.nextState.resultSummary).toContain('won by 10 wickets');
  });

  it('enforces prediction cutoff strictly before target over starts', () => {
    expect(
      canAcceptPrediction({
        matchStatus: 'LIVE',
        currentInnings: 1,
        currentLegalBalls: 0,
        oversPerInnings: 3,
        targetInnings: 1,
        targetOver: 1,
      }).allowed,
    ).toBe(false);

    expect(
      canAcceptPrediction({
        matchStatus: 'LIVE',
        currentInnings: 1,
        currentLegalBalls: 5,
        oversPerInnings: 3,
        targetInnings: 1,
        targetOver: 2,
      }).allowed,
    ).toBe(true);

    expect(
      canAcceptPrediction({
        matchStatus: 'LIVE',
        currentInnings: 1,
        currentLegalBalls: 6,
        oversPerInnings: 3,
        targetInnings: 1,
        targetOver: 2,
      }).allowed,
    ).toBe(false);

    expect(evaluatePredictionBucket(0, '0-5')).toBe(true);
    expect(evaluatePredictionBucket(5, '0-5')).toBe(true);
    expect(evaluatePredictionBucket(6, '6-10')).toBe(true);
    expect(evaluatePredictionBucket(11, '11+')).toBe(true);
  });

  it('generates valid outcomes deterministically with custom RNG', () => {
    const sample = generateSimulatedDelivery({ next: () => 0.5 });
    expect(sample.batterRuns).toBeGreaterThanOrEqual(0);
  });
});
