import type { DismissalType } from '@crcibuzz/contracts';
import type { DeliveryInput } from './engine.js';

export interface RandomSource {
  next(): number; // [0, 1)
}

export const defaultRandomSource: RandomSource = {
  next: () => Math.random(),
};

const DISMISSALS: DismissalType[] = ['CAUGHT', 'BOWLED', 'LBW', 'RUN_OUT'];

/**
 * Generates synthetic cricket delivery outcomes independently of authoritative scoring.
 * The match engine still validates every generated outcome.
 */
export function generateSimulatedDelivery(
  rng: RandomSource = defaultRandomSource,
): DeliveryInput {
  const roll = rng.next();

  // ~6% wide
  if (roll < 0.06) {
    return {
      batterRuns: 0,
      extraRuns: 1,
      extraType: 'WIDE',
      wicket: false,
      dismissalType: 'NONE',
    };
  }

  // ~3% no-ball with occasional batter runs
  if (roll < 0.09) {
    const batterRoll = rng.next();
    const batterRuns = batterRoll < 0.5 ? 0 : batterRoll < 0.85 ? 1 : 4;
    return {
      batterRuns,
      extraRuns: 1,
      extraType: 'NO_BALL',
      wicket: false,
      dismissalType: 'NONE',
    };
  }

  // ~6% wicket
  if (roll < 0.15) {
    const idx = Math.floor(rng.next() * DISMISSALS.length);
    const dismissalType = DISMISSALS[idx] ?? 'CAUGHT';
    return {
      batterRuns: 0,
      extraRuns: 0,
      extraType: 'NONE',
      wicket: true,
      dismissalType,
    };
  }

  // ~3% leg-bye
  if (roll < 0.18) {
    return {
      batterRuns: 0,
      extraRuns: 1,
      extraType: 'LEG_BYE',
      wicket: false,
      dismissalType: 'NONE',
    };
  }

  // Remaining ~82%: legal batting runs (0, 1, 2, 3, 4, 6)
  const runRoll = rng.next();
  let batterRuns: number;
  if (runRoll < 0.34) batterRuns = 0;
  else if (runRoll < 0.68) batterRuns = 1;
  else if (runRoll < 0.78) batterRuns = 2;
  else if (runRoll < 0.81) batterRuns = 3;
  else if (runRoll < 0.93) batterRuns = 4;
  else batterRuns = 6;

  return {
    batterRuns,
    extraRuns: 0,
    extraType: 'NONE',
    wicket: false,
    dismissalType: 'NONE',
  };
}
