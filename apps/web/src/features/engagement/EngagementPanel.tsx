import { useEffect, useState } from 'react';
import type {
  LeaderboardEntry,
  MatchSummary,
  PredictionBucket,
  PredictionDto,
} from '@crcibuzz/contracts';
import { httpClient } from '../../shared/httpClient';

interface EngagementPanelProps {
  match: MatchSummary | null;
  currentUserId: string | null;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
}

const BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

function rankBadge(rank: number): string {
  if (rank === 1) return 'text-warm font-bold';
  if (rank === 2) return 'text-secondary font-bold';
  if (rank === 3) return 'text-primary font-bold';
  return 'text-ink-muted font-mono';
}

function getNextOpenTarget(match: MatchSummary): { innings: 1 | 2; over: number } {
  const curInn = match.score.innings === 2 ? 2 : 1;
  const nextOverSameInn = Math.floor(match.score.legalBalls / 6) + 2;
  if (nextOverSameInn <= match.oversPerInnings) {
    return { innings: curInn, over: nextOverSameInn };
  }
  if (curInn === 1) {
    return { innings: 2, over: 1 };
  }
  return { innings: 2, over: match.oversPerInnings };
}

function isTargetLocked(
  match: MatchSummary,
  innings: 1 | 2,
  over: number,
): boolean {
  if (match.status !== 'LIVE') return true;
  if (innings < match.score.innings) return true;
  if (innings === match.score.innings && match.score.legalBalls >= (over - 1) * 6) {
    return true;
  }
  return false;
}

export function EngagementPanel({
  match,
  currentUserId,
  isAuthenticated,
  onRequireAuth,
}: EngagementPanelProps) {
  const initialTarget = match
    ? getNextOpenTarget(match)
    : { innings: 1 as 1 | 2, over: 2 };

  const [targetInnings, setTargetInnings] = useState<1 | 2>(initialTarget.innings);
  const [targetOver, setTargetOver] = useState<number>(initialTarget.over);
  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [leaderboardScope, setLeaderboardScope] = useState<'all' | 'match'>('all');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [myPicks, setMyPicks] = useState<PredictionDto[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

  const matchId = match?.id;
  const matchStatus = match?.status;
  const currentInnings = match?.score.innings ?? 1;
  const currentLegalBalls = match?.score.legalBalls ?? 0;
  const oversPerInnings = match?.oversPerInnings ?? 3;
  const currentOverNumber = Math.floor(currentLegalBalls / 6) + 1;

  // Refresh picks and leaderboard on mount, match switch, over completion, or match finish
  useEffect(() => {
    if (!matchId || !isAuthenticated) return;
    let active = true;
    void Promise.all([
      httpClient.getMyPredictions(matchId).catch(() => null),
      httpClient.getLeaderboard(matchId, leaderboardScope).catch(() => null),
    ]).then(([picks, board]) => {
      if (!active) return;
      if (picks) setMyPicks(picks);
      if (board) setLeaderboard(board);
    });
    return () => {
      active = false;
    };
  }, [matchId, isAuthenticated, leaderboardScope, currentInnings, currentOverNumber, matchStatus]);

  if (!match) return null;

  // Automatically derive the next open target when the chosen over becomes locked
  const nextOpen = getNextOpenTarget(match);
  const selectedLocked = isTargetLocked(match, targetInnings, targetOver);
  const effectiveInnings = selectedLocked ? nextOpen.innings : targetInnings;
  const effectiveOver = selectedLocked ? nextOpen.over : targetOver;
  const isOverLocked = isTargetLocked(match, effectiveInnings, effectiveOver);

  async function submitPrediction(e: React.FormEvent) {
    e.preventDefault();
    if (!match) return;
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setSubmitting(true);
    try {
      const created = await httpClient.createPrediction(
        match.id,
        effectiveInnings,
        effectiveOver,
        bucket,
      );
      setMyPicks((prev) => [
        created,
        ...prev.filter((p) => p.id !== created.id).slice(0, 9),
      ]);
      setStatusMsg(
        `Locked in: Innings ${effectiveInnings}, Over ${effectiveOver} → ${bucket} runs`,
      );
      const updated = await httpClient.getLeaderboard(match.id, leaderboardScope);
      setLeaderboard(updated);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-warm/25 border-t-4 border-t-warm bg-gradient-to-b from-warm-soft/45 to-surface p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">Next-Over Bucket Poll</h3>
          <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-semibold text-primary">
            +1 pt
          </span>
        </div>
        <p className="mt-1 text-xs text-ink-secondary">
          Guess runs in an upcoming over before it starts (now Inn {currentInnings},
          Over {currentOverNumber}).
        </p>

        <form onSubmit={submitPrediction} className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="poll-innings"
                className="block text-[11px] font-medium text-ink-secondary"
              >
                Innings
              </label>
              <select
                id="poll-innings"
                value={effectiveInnings}
                onChange={(e) => setTargetInnings(Number(e.target.value) as 1 | 2)}
                className="mt-1 w-full rounded-lg border border-soft bg-subtle px-2.5 py-2 text-xs text-ink focus:border-primary focus:bg-surface focus:outline-none"
              >
                <option value={1} disabled={currentInnings > 1}>
                  Innings 1{currentInnings > 1 ? ' (Done)' : ''}
                </option>
                <option value={2}>Innings 2</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="poll-over"
                className="block text-[11px] font-medium text-ink-secondary"
              >
                Over #
              </label>
              <select
                id="poll-over"
                value={effectiveOver}
                onChange={(e) => setTargetOver(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-soft bg-subtle px-2.5 py-2 text-xs text-ink focus:border-primary focus:bg-surface focus:outline-none"
              >
                {Array.from({ length: oversPerInnings }, (_, i) => i + 1).map(
                  (ov) => {
                    const locked = isTargetLocked(match, effectiveInnings, ov);
                    return (
                      <option key={ov} value={ov} disabled={locked}>
                        Over {ov}
                        {locked ? ' (Locked)' : ''}
                      </option>
                    );
                  },
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {BUCKETS.map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBucket(b)}
                className={`rounded-lg border py-2 text-xs font-semibold transition ${
                  bucket === b
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-soft bg-subtle text-ink-secondary hover:text-ink'
                }`}
              >
                {b}
              </button>
            ))}
          </div>

          {isOverLocked && (
            <p className="text-[11px] text-warm">
              {match.status === 'COMPLETED'
                ? 'This match has completed. Open the live match to vote.'
                : `Over ${effectiveOver} has already started or finished. Pick a future over.`}
            </p>
          )}
          {errorMsg && (
            <p role="alert" className="text-xs text-danger">
              {errorMsg}
            </p>
          )}
          {statusMsg && (
            <p role="status" className="text-xs text-primary">
              {statusMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || (isAuthenticated && isOverLocked)}
            className="w-full rounded-lg bg-primary py-2 text-xs font-semibold text-white transition hover:bg-primary-hover disabled:opacity-50"
          >
            {!isAuthenticated
              ? 'Sign in to Submit Poll'
              : submitting
                ? 'Submitting...'
                : 'Lock In Pick'}
          </button>
        </form>

        {myPicks.length > 0 && (
          <div className="mt-4 border-t border-soft pt-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Your Recent Picks
            </p>
            <ul className="mt-2 space-y-1.5 text-xs">
              {myPicks.map((pick) => {
                const outcomeClass =
                  pick.isCorrect === null
                    ? 'text-warm'
                    : pick.isCorrect
                      ? 'text-primary'
                      : 'text-danger';
                const outcomeText =
                  pick.isCorrect === null
                    ? 'Pending'
                    : pick.isCorrect
                      ? `Won +${pick.points ?? 1} pt${pick.actualRuns !== null ? ` (${pick.actualRuns}r)` : ''}`
                      : `Missed${pick.actualRuns !== null ? ` (${pick.actualRuns}r)` : ''}`;
                return (
                  <li
                    key={pick.id}
                    className="flex items-center justify-between rounded-lg bg-subtle px-2.5 py-1.5"
                  >
                    <span className="text-ink-secondary">
                      Inn {pick.innings} Ov {pick.over}:{' '}
                      <span className="font-semibold text-ink">{pick.bucket}</span>
                    </span>
                    <span className={`text-[10px] font-semibold ${outcomeClass}`}>
                      {outcomeText}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-secondary/25 border-t-4 border-t-secondary bg-gradient-to-b from-secondary-soft/40 to-surface p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">Poll Leaderboard</h3>
          <div className="inline-flex rounded-full border border-soft bg-subtle p-0.5 text-[10px] font-semibold">
            <button
              type="button"
              onClick={() => setLeaderboardScope('all')}
              className={`rounded-full px-2 py-0.5 transition ${
                leaderboardScope === 'all'
                  ? 'bg-secondary text-white'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              All Matches
            </button>
            <button
              type="button"
              onClick={() => setLeaderboardScope('match')}
              className={`rounded-full px-2 py-0.5 transition ${
                leaderboardScope === 'match'
                  ? 'bg-secondary text-white'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              This Match
            </button>
          </div>
        </div>

        {!isAuthenticated ? (
          <p className="mt-2 text-xs text-ink-secondary">
            <button
              type="button"
              onClick={onRequireAuth}
              className="font-medium text-primary hover:underline"
            >
              Sign in
            </button>{' '}
            to view fan standings.
          </p>
        ) : leaderboard.length === 0 ? (
          <p className="mt-2 text-xs text-ink-secondary">
            No picks settled yet — lock in your next-over guess!
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-soft text-xs">
            {leaderboard.map((entry) => {
              const isYou = currentUserId !== null && entry.userId === currentUserId;
              return (
                <li
                  key={entry.userId}
                  className={`flex items-center justify-between rounded px-1.5 py-2 ${
                    isYou ? 'bg-primary-soft/70' : ''
                  }`}
                >
                  <span className="truncate text-ink">
                    <span className={`mr-2 ${rankBadge(entry.rank)}`}>
                      #{entry.rank}
                    </span>
                    {entry.name}
                    {isYou && (
                      <span className="ml-1.5 rounded bg-primary-soft px-1.5 py-0.5 text-[9px] font-semibold uppercase text-primary">
                        You
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-semibold text-primary">
                    {entry.points} pts{' '}
                    <span className="font-normal text-ink-muted">
                      ({entry.correctPredictions}/{entry.totalPredictions})
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
