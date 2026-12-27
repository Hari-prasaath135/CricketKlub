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

export function EngagementPanel({
  match,
  currentUserId,
  isAuthenticated,
  onRequireAuth,
}: EngagementPanelProps) {
  const defaultNextOver = match
    ? Math.min(match.oversPerInnings, Math.floor(match.score.legalBalls / 6) + 2)
    : 2;

  const [targetInnings, setTargetInnings] = useState<1 | 2>(1);
  const [targetOver, setTargetOver] = useState<number>(defaultNextOver);
  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [myPicks, setMyPicks] = useState<PredictionDto[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

  const matchId = match?.id;
  const matchLatestSeq = match?.latestSeq;

  useEffect(() => {
    if (!matchId || !isAuthenticated) return;
    httpClient
      .getLeaderboard(matchId)
      .then(setLeaderboard)
      .catch(() => undefined);
  }, [matchId, matchLatestSeq, isAuthenticated]);

  if (!match) return null;

  const currentOverIndex = Math.floor(match.score.legalBalls / 6) + 1;
  const isOverLocked =
    match.status !== 'LIVE' ||
    targetInnings < match.score.innings ||
    (targetInnings === match.score.innings &&
      match.score.legalBalls >= (targetOver - 1) * 6);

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
        targetInnings,
        targetOver,
        bucket,
      );
      setMyPicks((prev) => [created, ...prev.slice(0, 9)]);
      setStatusMsg(
        `Locked in: Innings ${targetInnings}, Over ${targetOver} → ${bucket} runs`,
      );
      const updated = await httpClient.getLeaderboard(match.id);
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
            Free Poll
          </span>
        </div>
        <p className="mt-1 text-xs text-ink-secondary">
          Guess runs in an upcoming over before it starts (now Inn {match.score.innings},
          Over {currentOverIndex}).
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
                value={targetInnings}
                onChange={(e) => setTargetInnings(Number(e.target.value) as 1 | 2)}
                className="mt-1 w-full rounded-lg border border-soft bg-subtle px-2.5 py-2 text-xs text-ink focus:border-primary focus:bg-surface focus:outline-none"
              >
                <option value={1}>Innings 1</option>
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
                value={targetOver}
                onChange={(e) => setTargetOver(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-soft bg-subtle px-2.5 py-2 text-xs text-ink focus:border-primary focus:bg-surface focus:outline-none"
              >
                {Array.from({ length: match.oversPerInnings }, (_, i) => i + 1).map(
                  (ov) => (
                    <option key={ov} value={ov}>
                      Over {ov}
                    </option>
                  ),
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
              Over {targetOver} has already started or finished. Pick a future over.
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
              {myPicks.map((pick) => (
                <li
                  key={pick.id}
                  className="flex items-center justify-between rounded-lg bg-subtle px-2.5 py-1.5"
                >
                  <span className="text-ink-secondary">
                    Inn {pick.innings} Ov {pick.over}:{' '}
                    <span className="font-semibold text-ink">{pick.bucket}</span>
                  </span>
                  <span className="text-[10px] font-semibold text-warm">
                    {pick.isCorrect === null
                      ? 'Pending'
                      : pick.isCorrect
                        ? 'Won +1'
                        : 'Missed'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-secondary/25 border-t-4 border-t-secondary bg-gradient-to-b from-secondary-soft/40 to-surface p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">Poll Leaderboard</h3>
          <span className="text-[10px] text-ink-muted">Top Guessers</span>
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
            No poll guesses recorded yet.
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
