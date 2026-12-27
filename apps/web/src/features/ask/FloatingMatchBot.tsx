import { useEffect, useState } from 'react';
import { AskPanel } from './AskPanel';

interface FloatingMatchBotProps {
  matchId: string;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
}

export function FloatingMatchBot({
  matchId,
  isAuthenticated,
  onRequireAuth,
}: FloatingMatchBotProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <>
      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Match Agent Chat"
          className="animate-toast-in fixed bottom-[72px] right-4 z-50 flex h-[410px] max-h-[60vh] w-[calc(100vw-2rem)] max-w-[300px] flex-col overflow-hidden rounded-2xl border border-soft bg-surface shadow-2xl ring-1 ring-ink/10"
        >
          <AskPanel
            matchId={matchId}
            isAuthenticated={isAuthenticated}
            variant="popup"
            onClose={() => setOpen(false)}
            onRequireAuth={() => {
              setOpen(false);
              onRequireAuth();
            }}
          />
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? 'Close Match Agent' : 'Open Match Agent'}
        aria-expanded={open}
        title="Ask Match Agent"
        className="fixed bottom-4 right-4 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-white shadow-lg transition hover:scale-105 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-secondary/50"
      >
        {open ? (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            className="h-6 w-6"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        ) : (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-6 w-6"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            <circle cx="9" cy="10" r="1" fill="currentColor" />
            <circle cx="12" cy="10" r="1" fill="currentColor" />
            <circle cx="15" cy="10" r="1" fill="currentColor" />
          </svg>
        )}
      </button>
    </>
  );
}
