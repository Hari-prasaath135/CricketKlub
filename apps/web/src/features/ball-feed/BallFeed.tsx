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

export function BallFeed({
  balls,
  commentaryBySeq,
  hasMoreHistory,
  loadingHistory,
  onLoadMoreHistory,
}: BallFeedProps) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <div className="space-y-3 rounded-2xl border border-soft border-t-4 border-t-ink/40 bg-surface p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-ink">Ball-by-Ball Feed</h3>
        <span className="text-[11px] text-ink-muted">{ordered.length} loaded</span>
      </div>

      {ordered.length === 0 ? (
        <p className="rounded-xl border border-soft bg-subtle p-4 text-sm text-ink-secondary">
          Waiting for next delivery...
        </p>
      ) : (
        <ul
          className="max-h-[520px] space-y-2 overflow-y-auto pr-1"
          aria-label="Ball by ball feed"
        >
          {ordered.map((ball) => {
            const badge = ballBadge(ball);
            const commentary = commentaryBySeq[ball.seq] ?? ball.commentary ?? null;
            const matchup =
              ball.bowlerName && ball.strikerName
                ? `${ball.bowlerName} to ${ball.strikerName}`
                : null;
            return (
              <li
                key={ball.seq}
                className="rounded-xl border border-soft bg-subtle/70 p-3 transition hover:bg-subtle"
              >
                <div className="flex items-start gap-3">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${badge.style}`}
                  >
                    {badge.label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                      <span className="font-semibold text-ink">
                        Inn {ball.innings} • Over {ball.over}
                      </span>
                      <span>
                        {ball.score.runs}/{ball.score.wickets} • seq #{ball.seq}
                      </span>
                    </div>
                    {matchup && (
                      <p className="mt-0.5 text-[11px] text-ink-secondary">{matchup}</p>
                    )}
                    <p className="mt-1 text-sm font-medium text-ink">
                      {ball.delivery.wicket
                        ? `OUT (${ball.delivery.dismissalType})${
                            ball.dismissedPlayerName
                              ? ` — ${ball.dismissedPlayerName}`
                              : ''
                          }`
                        : ball.delivery.extraType !== 'NONE'
                          ? `${ball.delivery.extraType} (+${
                              ball.delivery.extraRuns + ball.delivery.batterRuns
                            })`
                          : `${ball.delivery.batterRuns} run${
                              ball.delivery.batterRuns === 1 ? '' : 's'
                            }`}
                    </p>
                    {commentary && (
                      <p className="mt-1.5 rounded-lg border border-primary/15 bg-primary-soft/70 px-2.5 py-1.5 text-xs text-ink">
                        <span className="mr-1.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
                          Commentary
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
          className="w-full rounded-xl border border-soft bg-subtle py-2 text-xs font-semibold text-ink transition hover:bg-soft/60 disabled:opacity-50"
        >
          {loadingHistory ? 'Loading older deliveries...' : 'Load more deliveries'}
        </button>
      )}
    </div>
  );
}
