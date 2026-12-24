import { useState } from 'react';
import type { AskResponse } from '@crcibuzz/contracts';
import { httpClient } from '../../shared/httpClient';

interface AskPanelProps {
  matchId: string;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
}

export function AskPanel({
  matchId,
  isAuthenticated,
  onRequireAuth,
}: AskPanelProps) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<AskResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    if (!question.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await httpClient.askMatch(matchId, question);
      setAnswer(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
      <h3 className="text-sm font-semibold text-white">Ask the Match</h3>
      <p className="mt-1 text-xs text-slate-400">
        Answers are grounded strictly in persisted match facts.
      </p>

      <form onSubmit={handleAsk} className="mt-3 flex gap-2">
        <input
          type="text"
          maxLength={400}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="e.g. What is the current score and run rate?"
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          {loading ? '...' : 'Ask'}
        </button>
      </form>

      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}

      {answer && (
        <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-200">
          <p>{answer.answer}</p>
          <p className="mt-1.5 text-[10px] uppercase tracking-wider text-slate-500">
            Source: {answer.source}
          </p>
        </div>
      )}
    </div>
  );
}
