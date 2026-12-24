import { useEffect, useState } from 'react';
import type {
  LeaderboardEntry,
  MatchSummary,
  PredictionBucket,
} from '@crcibuzz/contracts';
import { httpClient } from '../../shared/httpClient';

interface EngagementPanelProps {
  match: MatchSummary | null;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
}

const BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

export function EngagementPanel({
  match,
  isAuthenticated,
  onRequireAuth,
}: EngagementPanelProps) {
  const [targetInnings, setTargetInnings] = useState<1 | 2>(1);
  const [targetOver, setTargetOver] = useState<number>(2);
  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

  useEffect(() => {
    if (!match || !isAuthenticated) return;
    httpClient
      .getLeaderboard(match.id)
      .then(setLeaderboard)
      .catch(() => undefined);
  }, [match?.id, match?.latestSeq, isAuthenticated]);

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
      await httpClient.createPrediction(match.id, targetInnings, targetOver, bucket);
      setStatusMsg(
        `Locked in free prediction: Innings ${targetInnings}, Over ${targetOver} -> ${bucket} runs`,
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
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">
            Free Fan Quiz (Over Runs)
          </h3>
          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            Free • No Stakes
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Predict runs in an upcoming over before it starts (currently Innings{' '}
          {match.score.innings}, Over {currentOverIndex}).
        </p>

        <form onSubmit={submitPrediction} className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400">Innings</label>
              <select
                value={targetInnings}
                onChange={(e) => setTargetInnings(Number(e.target.value) as 1 | 2)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
              >
                <option value={1}>Innings 1</option>
                <option value={2}>Innings 2</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400">Over #</label>
              <select
                value={targetOver}
                onChange={(e) => setTargetOver(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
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
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600'
                }`}
              >
                {b} runs
              </button>
            ))}
          </div>

          {isOverLocked && (
            <p className="text-[11px] text-amber-400">
              This over has already started or completed. Pick a future over.
            </p>
          )}
          {errorMsg && <p className="text-xs text-rose-400">{errorMsg}</p>}
          {statusMsg && <p className="text-xs text-emerald-400">{statusMsg}</p>}

          <button
            type="submit"
            disabled={submitting || (isAuthenticated && isOverLocked)}
            className="w-full rounded-lg bg-emerald-500 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {!isAuthenticated
              ? 'Sign in to Submit Prediction'
              : submitting
                ? 'Submitting...'
                : 'Submit Free Prediction'}
          </button>
        </form>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <h3 className="text-sm font-semibold text-white">Quiz Leaderboard</h3>
        {!isAuthenticated ? (
          <p className="mt-2 text-xs text-slate-400">
            <button
              type="button"
              onClick={onRequireAuth}
              className="text-emerald-400 hover:underline"
            >
              Sign in
            </button>{' '}
            to view privacy-safe fan standings.
          </p>
        ) : leaderboard.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">
            No predictions recorded yet.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-800 text-xs">
            {leaderboard.map((entry) => (
              <li
                key={entry.userId}
                className="flex items-center justify-between py-2"
              >
                <span className="text-slate-200">
                  <span className="mr-2 font-mono text-slate-500">
                    #{entry.rank}
                  </span>
                  {entry.name}
                </span>
                <span className="font-semibold text-emerald-400">
                  {entry.points} pts ({entry.correctPredictions}/
                  {entry.totalPredictions})
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
