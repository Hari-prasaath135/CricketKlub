import { useState } from 'react';
import type { ChatMessageDto } from '@crcibuzz/contracts';
import { httpClient } from '../../shared/httpClient';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessageDto[];
  isAuthenticated: boolean;
  onRequireAuth: () => void;
}

export function ChatPanel({
  matchId,
  messages,
  isAuthenticated,
  onRequireAuth,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(
    null,
  );
  const [sending, setSending] = useState(false);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    if (!text.trim()) return;
    setSending(true);
    setFeedback(null);
    try {
      const res = await httpClient.postChat(matchId, text);
      if (res.moderationStatus === 'APPROVED') {
        setText('');
      } else if (res.moderationStatus === 'REJECTED') {
        setFeedback({
          text: 'Message rejected by moderation.',
          isError: true,
        });
      } else {
        setFeedback({
          text: 'Message held for moderation review.',
          isError: false,
        });
        setText('');
      }
    } catch (err) {
      setFeedback({ text: (err as Error).message, isError: true });
    } finally {
      setSending(false);
    }
  }

  if (!isAuthenticated) {
    return (
      <div className="rounded-2xl border border-primary/25 border-t-4 border-t-primary bg-gradient-to-b from-primary-soft/45 to-surface p-5 text-center shadow-sm">
        <h3 className="text-sm font-semibold text-ink">Fan Chat</h3>
        <p className="mt-2 text-xs text-ink-secondary">
          Sign in to join the conversation with other fans.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-3 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
        >
          Sign in to Join Chat
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col rounded-2xl border border-primary/25 border-t-4 border-t-primary bg-gradient-to-b from-primary-soft/40 to-surface p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-ink">Fan Chat</h3>
        <span className="text-[10px] text-ink-muted">{messages.length} msgs</span>
      </div>

      <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
        {messages.length === 0 ? (
          <p className="text-xs text-ink-secondary">No messages yet. Say hello!</p>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className="rounded-xl border border-soft bg-subtle/70 p-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-primary">{msg.userName}</span>
                <span className="text-[10px] text-ink-muted">
                  {new Date(msg.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <p className="mt-1 text-ink">{msg.text}</p>
            </div>
          ))
        )}
      </div>

      {feedback && (
        <p
          role={feedback.isError ? 'alert' : 'status'}
          className={`mt-2 text-xs font-medium ${
            feedback.isError ? 'text-danger' : 'text-warm'
          }`}
        >
          {feedback.text}
        </p>
      )}

      <form onSubmit={handleSend} className="mt-3 flex gap-2">
        <input
          type="text"
          maxLength={500}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Cheer for your team..."
          className="flex-1 rounded-lg border border-soft bg-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-muted focus:border-primary focus:bg-surface focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending}
          className="rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-primary-hover disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </div>
  );
}
