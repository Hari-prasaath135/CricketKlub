import { useEffect, useState, type ReactNode } from 'react';
import type { MatchSummary } from '@crcibuzz/contracts';
import type { ConnectionState } from '../../shared/wsClient';

export type MatchModalTab = 'feed' | 'poll' | 'chat' | 'agent';

interface MatchModalProps {
  match: MatchSummary | null;
  connectionState: ConnectionState;
  onClose: () => void;
  adminControls?: ReactNode;
  scoreboard: ReactNode;
  feedPanel: ReactNode;
  engagementPanel: ReactNode;
  chatPanel: ReactNode;
  askPanel: ReactNode;
}

export function MatchModal({
  match,
  connectionState,
  onClose,
  adminControls,
  scoreboard,
  feedPanel,
  engagementPanel,
  chatPanel,
  askPanel,
}: MatchModalProps) {
  const [activeTab, setActiveTab] = useState<MatchModalTab>('feed');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const connBadge =
    connectionState === 'LIVE'
      ? 'bg-primary-soft text-primary border-primary/25'
      : connectionState === 'RECONNECTING' || connectionState === 'CONNECTING'
        ? 'bg-warm-soft text-warm border-warm/30'
        : 'bg-danger-soft text-danger border-danger/30';

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-ink/45 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Live Match Center"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-7xl flex-col overflow-hidden bg-canvas shadow-2xl sm:h-[92vh] sm:rounded-2xl sm:border sm:border-soft"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-soft bg-surface px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
              {match?.status === 'COMPLETED' ? 'Completed' : 'Live'}
            </span>
            <h2 className="truncate text-sm font-bold text-ink sm:text-base">
              {match ? `${match.teamA} vs ${match.teamB}` : 'Match Center'}
            </h2>
            {match && (
              <span className="hidden rounded-full bg-subtle px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-secondary sm:inline">
                Match #{match.cycleNumber}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${connBadge}`}
            >
              {connectionState}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close match center"
              className="rounded-lg border border-soft bg-surface px-2.5 py-1 text-xs font-semibold text-ink transition hover:bg-subtle"
            >
              ✕ Close
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          <div className="space-y-4">
            {scoreboard}
            {adminControls}

            <nav
              aria-label="Match center sections"
              className="grid grid-cols-4 gap-1 rounded-xl border border-soft bg-surface p-1 shadow-sm lg:hidden"
            >
              {(
                [
                  ['feed', 'Feed'],
                  ['poll', 'Poll'],
                  ['chat', 'Chat'],
                  ['agent', 'Agent'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`rounded-lg py-2 text-xs font-semibold transition ${
                    activeTab === id
                      ? 'bg-primary text-white shadow-sm'
                      : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>

            <div className="grid gap-4 lg:grid-cols-12">
              <div
                className={`lg:col-span-5 ${
                  activeTab === 'feed' ? 'block' : 'hidden lg:block'
                }`}
              >
                {feedPanel}
              </div>

              <div
                className={`lg:col-span-3 ${
                  activeTab === 'poll' ? 'block' : 'hidden lg:block'
                }`}
              >
                {engagementPanel}
              </div>

              <div className="space-y-4 lg:col-span-4">
                <div className={activeTab === 'chat' ? 'block' : 'hidden lg:block'}>
                  {chatPanel}
                </div>
                <div className={activeTab === 'agent' ? 'block' : 'hidden lg:block'}>
                  {askPanel}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
