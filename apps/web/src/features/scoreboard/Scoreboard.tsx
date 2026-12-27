import { useState } from 'react';
import type { BallEventDto, LineupSummary, MatchSummary } from '@crcibuzz/contracts';
import type { ConnectionState } from '../../shared/wsClient';

interface ScoreboardProps {
  match: MatchSummary | null;
  lineup?: LineupSummary;
  recentBalls: BallEventDto[];
  connectionState: ConnectionState;
}

function pillForBall(ball: BallEventDto): { label: string; style: string } {
  if (ball.delivery.wicket) {
    return { label: 'W', style: 'bg-danger text-white' };
  }
  if (ball.delivery.extraType === 'WIDE') {
    return {
      label: 'WD',
      style: 'bg-warm-soft text-warm border border-warm/30',
    };
  }
  if (ball.delivery.extraType === 'NO_BALL') {
    return {
      label: 'NB',
      style: 'bg-warm-soft text-warm border border-warm/30',
    };
  }
  if (ball.delivery.batterRuns === 6) {
    return { label: '6', style: 'bg-primary text-white font-bold' };
  }
  if (ball.delivery.batterRuns === 4) {
    return {
      label: '4',
      style: 'bg-secondary-soft text-secondary border border-secondary/30 font-bold',
    };
  }
  const total = ball.delivery.batterRuns + ball.delivery.extraRuns;
  return {
    label: String(total),
    style: 'bg-subtle text-ink-secondary border border-soft',
  };
}

export function Scoreboard({
  match,
  lineup: projectedLineup,
  recentBalls,
  connectionState,
}: ScoreboardProps) {
  const [showCard, setShowCard] = useState(false);

  if (!match) {
    return (
      <div className="rounded-2xl border border-soft bg-surface p-5 text-sm text-ink-muted shadow-sm">
        Loading live scoreboard...
      </div>
    );
  }

  const { score } = match;
  const lineup = match.lineup ?? projectedLineup;
  const maxLegalBalls = score.oversPerInnings * 6;
  const progressPct = Math.min(100, Math.round((score.legalBalls / maxLegalBalls) * 100));
  const ticker = [...recentBalls].sort((a, b) => a.seq - b.seq).slice(-12);

  const connBadge =
    connectionState === 'LIVE'
      ? 'bg-primary-soft text-primary border-primary/25'
      : connectionState === 'RECONNECTING' || connectionState === 'CONNECTING'
        ? 'bg-warm-soft text-warm border-warm/30'
        : 'bg-danger-soft text-danger border-danger/30';

  return (
    <section
      aria-label="Live Scoreboard"
      className="rounded-2xl border border-primary/25 border-t-4 border-t-primary bg-gradient-to-br from-primary-soft/65 via-surface to-secondary-soft/35 p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
            Match #{match.cycleNumber}
          </span>
          <span className="text-xs text-ink-secondary">
            {match.oversPerInnings}-Over Match
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${connBadge}`}
          >
            {connectionState}
          </span>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
            Innings {score.innings} • Batting: {match.battingTeam}
          </p>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="text-4xl font-extrabold tracking-tight text-ink sm:text-5xl">
              {score.runs}/{score.wickets}
            </span>
            <span className="text-lg font-semibold text-primary">
              ({score.over} / {score.oversPerInnings}.0 ov)
            </span>
          </div>
          <p className="mt-1 text-xs text-ink-secondary">
            vs {match.bowlingTeam} • Run Rate{' '}
            <span className="font-semibold text-ink">
              {score.runRate.toFixed(2)}
            </span>{' '}
            • Extras {score.extras}
          </p>
        </div>

        <div className="flex flex-col items-start gap-1.5 sm:items-end">
          {score.targetRuns !== null && match.status === 'LIVE' && (
            <div className="rounded-xl border border-soft bg-subtle px-3 py-1.5 text-xs text-ink-secondary">
              Target <span className="font-bold text-ink">{score.targetRuns}</span> •
              Need{' '}
              <span className="font-bold text-primary">
                {Math.max(0, score.targetRuns - score.runs)}
              </span>
            </div>
          )}
          {match.status === 'COMPLETED' && match.resultSummary && (
            <div className="rounded-xl border border-primary/30 bg-primary-soft px-3 py-1.5 text-xs font-semibold text-primary">
              {match.resultSummary} — Next match starting shortly
            </div>
          )}
          {!match.simulatorHealthy && (
            <span className="text-[11px] font-medium text-warm">
              Live updates momentarily delayed
            </span>
          )}
        </div>
      </div>

      <div className="mt-4">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {lineup && (lineup.striker || lineup.nonStriker || lineup.bowler) && (
        <div className="mt-4 space-y-2">
          <div className="grid gap-2 rounded-xl border border-soft bg-surface/80 p-3 text-xs sm:grid-cols-4 sm:items-center">
            {lineup.striker && (
              <div>
                <p className="text-[10px] uppercase tracking-wider text-ink-muted">
                  Striker
                </p>
                <p className="font-semibold text-ink">
                  {lineup.striker.name}*{' '}
                  <span className="font-medium text-primary">
                    {lineup.striker.runs} ({lineup.striker.balls})
                  </span>
                </p>
              </div>
            )}
            {lineup.nonStriker && (
              <div>
                <p className="text-[10px] uppercase tracking-wider text-ink-muted">
                  Non-Striker
                </p>
                <p className="font-medium text-ink">
                  {lineup.nonStriker.name}{' '}
                  <span className="font-normal text-ink-secondary">
                    {lineup.nonStriker.runs} ({lineup.nonStriker.balls})
                  </span>
                </p>
              </div>
            )}
            {lineup.bowler && (
              <div>
                <p className="text-[10px] uppercase tracking-wider text-ink-muted">
                  Bowler
                </p>
                <p className="font-medium text-ink">
                  {lineup.bowler.name}{' '}
                  <span className="font-medium text-secondary">
                    {lineup.bowler.wickets}/{lineup.bowler.runsConceded} ({lineup.bowler.overs})
                  </span>
                </p>
              </div>
            )}
            <div className="sm:text-right">
              <button
                type="button"
                onClick={() => setShowCard((prev) => !prev)}
                className="rounded-lg border border-soft bg-subtle px-2.5 py-1 text-[11px] font-semibold text-ink-secondary transition hover:bg-soft/60 hover:text-ink"
              >
                {showCard ? 'Hide Scorecard' : 'Mini Scorecard'}
              </button>
            </div>
          </div>

          {showCard && (
            <div className="grid gap-3 rounded-xl border border-soft bg-surface/90 p-3 text-[11px] sm:grid-cols-2">
              <div>
                <p className="mb-1.5 font-semibold uppercase tracking-wider text-primary">
                  Batting — {match.battingTeam}
                </p>
                <div className="space-y-1">
                  {lineup.batters.map((b) => (
                    <div
                      key={b.name}
                      className="flex items-center justify-between border-b border-soft/60 pb-1 last:border-0"
                    >
                      <span className="truncate text-ink">
                        {b.name}
                        {b.out && b.dismissalText ? (
                          <span className="ml-1 text-[10px] text-danger">
                            ({b.dismissalText})
                          </span>
                        ) : (
                          ''
                        )}
                      </span>
                      <span className="shrink-0 font-semibold text-ink">
                        {b.runs}{' '}
                        <span className="font-normal text-ink-muted">
                          ({b.balls}) • {b.fours}×4 {b.sixes}×6
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 font-semibold uppercase tracking-wider text-secondary">
                  Bowling — {match.bowlingTeam}
                </p>
                <div className="space-y-1">
                  {lineup.bowlers.map((bw) => (
                    <div
                      key={bw.name}
                      className="flex items-center justify-between border-b border-soft/60 pb-1 last:border-0"
                    >
                      <span className="truncate text-ink">{bw.name}</span>
                      <span className="shrink-0 font-semibold text-secondary">
                        {bw.wickets}/{bw.runsConceded}{' '}
                        <span className="font-normal text-ink-muted">
                          ({bw.overs} ov)
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {ticker.length > 0 && (
        <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-1">
          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Recent:
          </span>
          {ticker.map((b) => {
            const p = pillForBall(b);
            return (
              <span
                key={b.seq}
                title={`seq #${b.seq} • Over ${b.over}`}
                className={`flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold ${p.style}`}
              >
                {p.label}
              </span>
            );
          })}
        </div>
      )}
    </section>
  );
}
