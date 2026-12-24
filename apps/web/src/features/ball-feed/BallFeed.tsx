import type { BallEventDto } from '@crcibuzz/contracts';

interface BallFeedProps {
  balls: BallEventDto[];
  commentaryBySeq: Record<number, string>;
  hasMoreHistory: boolean;
  loadingHistory: boolean;
  onLoadMoreHistory: () => void;
}

function ballBadge(ball: BallEventDto): { label: string; style: string } {
  if (ball.delivery.wicket) {
    return { label: 'W', style: 'bg-rose-500 text-white' };
  }
  if (ball.delivery.extraType === 'WIDE') {
    return { label: 'WD', style: 'bg-amber-500/20 text-amber-300 border border-amber-500/40' };
  }
  if (ball.delivery.extraType === 'NO_BALL') {
    return { label: 'NB', style: 'bg-amber-500/20 text-amber-300 border border-amber-500/40' };
  }
  if (ball.delivery.batterRuns === 6) {
    return { label: '6', style: 'bg-emerald-500 text-slate-950 font-bold' };
  }
  if (ball.delivery.batterRuns === 4) {
    return { label: '4', style: 'bg-sky-500 text-slate-950 font-bold' };
  }
  const total = ball.delivery.batterRuns + ball.delivery.extraRuns;
  return {
    label: String(total),
    style: 'bg-slate-800 text-slate-200',
  };
}

export function BallFeed({
  balls,
  commentaryBySeq,
  hasMoreHistory,
  loadingHistory,
  onLoadMoreHistory,
}: BallFeedProps) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <div className="space-y-3">
      {ordered.length === 0 ? (
        <p className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-sm text-slate-400">
          Waiting for deliveries...
        </p>
      ) : (
        <ul className="space-y-2" aria-label="Ball by ball feed">
          {ordered.map((ball) => {
            const badge = ballBadge(ball);
            const commentary = commentaryBySeq[ball.seq];
            return (
              <li
                key={ball.seq}
                className="rounded-xl border border-slate-800 bg-slate-900/90 p-3 transition hover:border-slate-700"
              >
                <div className="flex items-start gap-3">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${badge.style}`}
                  >
                    {badge.label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                      <span className="font-semibold text-slate-200">
                        Innings {ball.innings} • Over {ball.over}
                      </span>
                      <span>
                        {ball.score.runs}/{ball.score.wickets} • seq #{ball.seq}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-200">
                      {ball.delivery.wicket
                        ? `OUT (${ball.delivery.dismissalType})`
                        : ball.delivery.extraType !== 'NONE'
                          ? `${ball.delivery.extraType} (+${ball.delivery.extraRuns + ball.delivery.batterRuns})`
                          : `${ball.delivery.batterRuns} run${ball.delivery.batterRuns === 1 ? '' : 's'}`}
                    </p>
                    {commentary && (
                      <p className="mt-1.5 rounded-lg bg-slate-950/70 px-2.5 py-1.5 text-xs text-emerald-300/90">
                        <span className="mr-1.5 text-[10px] uppercase tracking-wider text-slate-500">
                          AI Commentary
                        </span>
                        {commentary}
                      </p>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {hasMoreHistory && (
        <button
          type="button"
          onClick={onLoadMoreHistory}
          disabled={loadingHistory}
          className="w-full rounded-xl border border-slate-700 bg-slate-900 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
        >
          {loadingHistory ? 'Loading older deliveries...' : 'Load more deliveries'}
        </button>
      )}
    </div>
  );
}
