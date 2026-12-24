import type { MatchSummary } from '@crcibuzz/contracts';
import type { ConnectionState } from '../../shared/wsClient';

interface ScoreboardProps {
  match: MatchSummary | null;
  connectionState: ConnectionState;
  lastAppliedSeq: number;
}

export function Scoreboard({
  match,
  connectionState,
  lastAppliedSeq,
}: ScoreboardProps) {
  if (!match) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 text-sm text-slate-400">
        Loading simulated match scoreboard...
      </div>
    );
  }

  const { score } = match;
  const connBadge =
    connectionState === 'LIVE'
      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
      : connectionState === 'RECONNECTING' || connectionState === 'CONNECTING'
        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
        : 'bg-rose-500/20 text-rose-300 border-rose-500/40';

  return (
    <section
      aria-label="Live Scoreboard"
      className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/30 p-4 sm:p-6 shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-300 border border-amber-500/30">
            Simulated Demo • Cycle #{match.cycleNumber}
          </span>
          <span className="text-xs text-slate-400">
            {match.oversPerInnings}-Over Match
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${connBadge}`}
          >
            {connectionState}
          </span>
          <span className="text-[11px] text-slate-500">seq #{lastAppliedSeq}</span>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Innings {score.innings} • Batting: {match.battingTeam}
          </p>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
              {score.runs}/{score.wickets}
            </span>
            <span className="text-lg font-medium text-emerald-400">
              ({score.over} / {score.oversPerInnings}.0 ov)
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            vs {match.bowlingTeam} • Run Rate{' '}
            <span className="font-semibold text-slate-200">
              {score.runRate.toFixed(2)}
            </span>{' '}
            • Extras {score.extras}
          </p>
        </div>

        <div className="flex flex-col items-start sm:items-end gap-1">
          {score.targetRuns !== null && match.status === 'LIVE' && (
            <div className="rounded-lg bg-slate-800/80 px-3 py-1.5 text-xs text-slate-200">
              Target <span className="font-bold text-white">{score.targetRuns}</span>{' '}
              • Need{' '}
              <span className="font-bold text-emerald-400">
                {Math.max(0, score.targetRuns - score.runs)}
              </span>
            </div>
          )}
          {match.status === 'COMPLETED' && match.resultSummary && (
            <div className="rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-emerald-300">
              {match.resultSummary} — Next cycle starting shortly
            </div>
          )}
          {!match.simulatorHealthy && (
            <span className="text-[11px] text-amber-400">
              Simulator feed delayed or idle
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
