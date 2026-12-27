import { useState } from 'react';
import type { AskResponse } from '@crcibuzz/contracts';
import { httpClient } from '../../shared/httpClient';

interface AskPanelProps {
  matchId: string;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
}

interface QaItem {
  id: string;
  question: string;
  answer: string;
  source: AskResponse['source'];
}

const QUICK_PROMPTS = [
  'Current score & run rate?',
  'Who is batting right now?',
  'How many wickets & extras?',
  'What happened last over?',
];

const SOURCE_LABELS: Record<AskResponse['source'], string> = {
  deterministic: 'Live Stats',
  llm: 'Match Insights',
  fallback: 'Match Facts',
};

export function AskPanel({
  matchId,
  isAuthenticated,
  onRequireAuth,
}: AskPanelProps) {
  const [question, setQuestion] = useState('');
  const [thread, setThread] = useState<QaItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submitQuestion(rawQuestion: string) {
    const trimmed = rawQuestion.trim();
    if (!trimmed) return;
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await httpClient.askMatch(matchId, trimmed);
      setThread((prev) => [
        ...prev.slice(-9),
        {
          id: res.id ?? `${Date.now()}`,
          question: trimmed,
          answer: res.answer,
          source: res.source,
        },
      ]);
      setQuestion('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitQuestion(question);
  }

  return (
    <div className="rounded-2xl border border-secondary/25 border-t-4 border-t-secondary bg-gradient-to-b from-secondary-soft/50 to-surface p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">Match Agent</h3>
        <span className="rounded-full bg-secondary-soft px-2 py-0.5 text-[10px] font-semibold text-secondary">
          Stats Only
        </span>
      </div>
      <p className="mt-1 text-xs text-ink-secondary">
        Answers strictly from live &amp; past match statistics.
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={loading}
            onClick={() => void submitQuestion(prompt)}
            className="rounded-full border border-soft bg-subtle px-2.5 py-1 text-[10px] font-medium text-ink-secondary transition hover:border-secondary/50 hover:bg-secondary-soft hover:text-secondary disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      {thread.length > 0 && (
        <div className="mt-3 max-h-56 space-y-2.5 overflow-y-auto pr-1">
          {thread.map((item) => (
            <div key={item.id} className="space-y-1.5 text-xs">
              <div className="ml-6 rounded-xl bg-subtle px-3 py-2 font-medium text-ink">
                {item.question}
              </div>
              <div className="mr-4 rounded-xl border border-secondary/20 bg-secondary-soft/60 p-3 text-ink">
                <p>{item.answer}</p>
                <p className="mt-1.5 text-[10px] font-medium uppercase tracking-wider text-secondary">
                  Source: {SOURCE_LABELS[item.source]}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
        <input
          type="text"
          maxLength={400}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about live or past match stats..."
          className="flex-1 rounded-lg border border-soft bg-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-muted focus:border-secondary focus:bg-surface focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-secondary px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
        >
          {loading ? '...' : 'Ask'}
        </button>
      </form>
    </div>
  );
}
