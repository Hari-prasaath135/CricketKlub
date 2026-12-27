import type { WicketAlert } from '../../shared/wicketNotifier';

interface WicketToastProps {
  alert: WicketAlert | null;
  onDismiss: () => void;
}

export function WicketToast({ alert, onDismiss }: WicketToastProps) {
  if (!alert) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="animate-toast-in fixed right-4 top-16 z-[60] w-[calc(100vw-2rem)] max-w-sm overflow-hidden rounded-2xl border border-danger/40 border-l-4 border-l-danger bg-surface p-3.5 shadow-xl"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="rounded bg-danger px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
              Wicket
            </span>
            <p className="truncate text-xs font-bold text-ink">
              {alert.matchTitle}
            </p>
          </div>
          <p className="mt-1.5 text-xs font-semibold text-danger">
            {alert.playerName}{' '}
            <span className="font-normal text-ink-secondary">
              OUT ({alert.dismissalType}) • {alert.scoreLine}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss wicket alert"
          className="rounded-lg px-1.5 py-0.5 text-xs text-ink-muted hover:bg-subtle hover:text-ink"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
