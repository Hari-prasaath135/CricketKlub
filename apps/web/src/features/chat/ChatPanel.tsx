import { useState } from 'react';
import type { ChatMessageDto } from '@crcibuzz/contracts';
import { httpClient } from '../../shared/httpClient';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessageDto[];
  currentUserId: string | null;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  onRefreshChat: () => void;
}

export function ChatPanel({
  matchId,
  messages,
  currentUserId,
  isAuthenticated,
  onRequireAuth,
  onRefreshChat,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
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
        setFeedback('Message rejected by moderation.');
      } else {
        setFeedback('Message held for moderation review.');
        setText('');
      }
    } catch (err) {
      setFeedback((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function handleReport(messageId: string) {
    await httpClient.reportChat(matchId, messageId, 'Inappropriate content');
    setFeedback('Message reported.');
  }

  async function handleBlock(userId: string) {
    await httpClient.blockUser(matchId, userId);
    onRefreshChat();
    setFeedback('User blocked.');
  }

  if (!isAuthenticated) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 text-center">
        <p className="text-sm text-slate-300">
          Fan chat requires authentication to prevent spam and support moderation.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-3 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
        >
          Sign in to Join Chat
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900 p-4">
      <h3 className="text-sm font-semibold text-white">Moderated Fan Chat</h3>

      <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
        {messages.length === 0 ? (
          <p className="text-xs text-slate-400">No approved messages yet.</p>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-emerald-300">
                  {msg.userName}
                </span>
                {msg.userId !== currentUserId && (
                  <div className="flex gap-2 text-[10px] text-slate-500">
                    <button
                      type="button"
                      onClick={() => void handleReport(msg.id)}
                      className="hover:text-amber-400"
                    >
                      Report
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBlock(msg.userId)}
                      className="hover:text-rose-400"
                    >
                      Block
                    </button>
                  </div>
                )}
              </div>
              <p className="mt-1 text-slate-200">{msg.text}</p>
            </div>
          ))
        )}
      </div>

      {feedback && <p className="mt-2 text-xs text-amber-300">{feedback}</p>}

      <form onSubmit={handleSend} className="mt-3 flex gap-2">
        <input
          type="text"
          maxLength={500}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Cheer for your team..."
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending}
          className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </div>
  );
}
