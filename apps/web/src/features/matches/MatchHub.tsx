import { useRef, useState } from 'react';
import type {
  ChatMessageDto,
  MatchSummary,
  UpcomingMatchFixture,
} from '@crcibuzz/contracts';
import type { ProjectedMatchData } from '../../shared/playerProjection';
import { BattingQaTicker } from './BattingQaTicker';

export interface CompletedMatchRecord {
  id: string;
  matchNumber: number;
  teamA: string;
  teamB: string;
  oversPerInnings: number;
  resultSummary: string;
  finalScore: string;
  completedAt: string;
}

type HubFilter = 'all' | 'live' | 'upcoming' | 'completed';

interface MatchHubProps {
  liveMatch: MatchSummary | null;
  projectedLive: ProjectedMatchData;
  chatMessages: ChatMessageDto[];
  upcomingFixtures: UpcomingMatchFixture[];
  completedMatches: CompletedMatchRecord[];
  liveError: string | null;
  onRetryConnection: () => void;
  onOpenLiveMatch: (matchId: string) => void;
}

export function MatchHub({
  liveMatch,
  projectedLive,
  chatMessages,
  upcomingFixtures,
  completedMatches,
  liveError,
  onRetryConnection,
  onOpenLiveMatch,
}: MatchHubProps) {
  const [filter, setFilter] = useState<HubFilter>('all');
  const [previewFixture, setPreviewFixture] = useState<UpcomingMatchFixture | null>(
    null,
  );
  const [previewCompleted, setPreviewCompleted] =
    useState<CompletedMatchRecord | null>(null);
  const [remindedIds, setRemindedIds] = useState<Set<string>>(() => new Set());
  const upcomingScrollRef = useRef<HTMLDivElement | null>(null);
  const completedScrollRef = useRef<HTMLDivElement | null>(null);

  function scrollShelf(
    ref: React.RefObject<HTMLDivElement | null>,
    direction: 'left' | 'right',
  ) {
    ref.current?.scrollBy({
      left: direction === 'left' ? -320 : 320,
      behavior: 'smooth',
    });
  }

  function toggleReminder(id: string) {
    setRemindedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const showLive = filter === 'all' || filter === 'live';
  const showUpcoming = filter === 'all' || filter === 'upcoming';
  const showCompleted = filter === 'all' || filter === 'completed';

  const filterPillClass = (id: HubFilter) => {
    const active = filter === id;
    if (id === 'all') {
      return active
        ? 'bg-ink text-white border-ink shadow-sm'
        : 'bg-surface text-ink-secondary border-soft hover:bg-subtle hover:text-ink';
    }
    if (id === 'live') {
      return active
        ? 'bg-primary text-white border-primary shadow-sm'
        : 'bg-primary-soft/60 text-primary border-primary/30 hover:bg-primary-soft';
    }
    if (id === 'upcoming') {
      return active
        ? 'bg-secondary text-white border-secondary shadow-sm'
        : 'bg-secondary-soft/60 text-secondary border-secondary/30 hover:bg-secondary-soft';
    }
    return active
      ? 'bg-completed text-white border-completed shadow-sm'
      : 'bg-completed-soft/80 text-completed border-completed/30 hover:bg-completed-soft';
  };

  const totalCount =
    (liveMatch ? 1 : 0) + upcomingFixtures.length + completedMatches.length;

  return (
    <section aria-label="Match Hub" className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            Live &amp; Upcoming Matches
          </h1>
          <p className="mt-1 text-xs text-ink-secondary sm:text-sm">
            Open any match card for real-time scores, player stats, next-over poll,
            leaderboard, fan chat, and match insights.
          </p>
        </div>

        {/* Distinct color-coded status filter pills */}
        <div
          role="tablist"
          aria-label="Filter matches by status"
          className="inline-flex w-fit flex-wrap gap-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            onClick={() => setFilter('all')}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${filterPillClass('all')}`}
          >
            All ({totalCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'live'}
            onClick={() => setFilter('live')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${filterPillClass('live')}`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                filter === 'live' ? 'bg-white' : 'bg-primary'
              } animate-pulse`}
            />
            Live ({liveMatch ? 1 : 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'upcoming'}
            onClick={() => setFilter('upcoming')}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${filterPillClass('upcoming')}`}
          >
            Upcoming ({upcomingFixtures.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'completed'}
            onClick={() => setFilter('completed')}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${filterPillClass('completed')}`}
          >
            Completed ({completedMatches.length})
          </button>
        </div>
      </div>

      {liveError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger"
        >
          <span className="font-medium">{liveError}</span>
          <button
            type="button"
            onClick={onRetryConnection}
            className="rounded-lg border border-danger/30 bg-surface px-3 py-1 font-semibold text-danger transition hover:bg-danger-soft"
          >
            Retry Now
          </button>
        </div>
      )}

      {filter === 'all' ? (
        <div className="space-y-6">
          {/* Featured Live card */}
          <button
            type="button"
            onClick={() => liveMatch && onOpenLiveMatch(liveMatch.id)}
            disabled={!liveMatch}
            className="group relative flex w-full flex-col justify-between overflow-hidden rounded-2xl border border-primary/30 border-t-4 border-t-primary bg-gradient-to-br from-primary-soft/75 via-surface to-secondary-soft/30 p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-primary/40"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                {liveMatch?.status === 'COMPLETED' ? 'Completed' : 'Live'}
              </span>
              {liveMatch && (
                <span className="rounded-full border border-warm/30 bg-warm-soft px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warm">
                  Match #{liveMatch.cycleNumber}
                </span>
              )}
            </div>

            {liveMatch ? (
              <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                    {liveMatch.oversPerInnings}-Over Match • Innings{' '}
                    {liveMatch.score.innings}
                  </p>
                  <h2 className="mt-1 text-lg font-bold text-ink sm:text-xl">
                    {liveMatch.teamA}{' '}
                    <span className="font-normal text-ink-muted">vs</span>{' '}
                    {liveMatch.teamB}
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Batting:{' '}
                    <span className="font-medium text-ink">{liveMatch.battingTeam}</span>{' '}
                    • Run Rate{' '}
                    <span className="font-semibold text-ink">
                      {liveMatch.score.runRate.toFixed(2)}
                    </span>{' '}
                    • Extras {liveMatch.score.extras}
                  </p>
                </div>

                <div className="sm:text-right">
                  <div className="flex items-baseline gap-2 sm:justify-end">
                    <span className="text-4xl font-extrabold tracking-tight text-ink">
                      {liveMatch.score.runs}/{liveMatch.score.wickets}
                    </span>
                    <span className="text-sm font-semibold text-primary">
                      ({liveMatch.score.over}/{liveMatch.score.oversPerInnings}.0)
                    </span>
                  </div>
                  {liveMatch.score.targetRuns !== null &&
                    liveMatch.status === 'LIVE' && (
                      <p className="mt-1 text-xs text-ink-secondary">
                        Target {liveMatch.score.targetRuns} • Need{' '}
                        <span className="font-bold text-primary">
                          {Math.max(0, liveMatch.score.targetRuns - liveMatch.score.runs)}
                        </span>
                      </p>
                    )}
                  {liveMatch.status === 'COMPLETED' && liveMatch.resultSummary && (
                    <p className="mt-1 text-xs font-semibold text-primary">
                      {liveMatch.resultSummary}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="mt-6 text-sm text-ink-muted">
                {liveError
                  ? 'Live match unavailable right now. Start the backend server to resume live scores.'
                  : 'Loading live match data...'}
              </div>
            )}

            <div className="mt-5 flex flex-col gap-3 border-t border-primary/15 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <BattingQaTicker
                  match={liveMatch}
                  projected={projectedLive}
                  chatMessages={chatMessages}
                />
              </div>

              <span className="shrink-0 text-xs font-semibold text-primary transition group-hover:translate-x-0.5">
                Open Match Center →
              </span>
            </div>
          </button>

          {/* Horizontal side-scroll shelf: Upcoming Matches */}
          {upcomingFixtures.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-secondary" />
                  <h2 className="text-sm font-bold text-ink">Upcoming Matches</h2>
                  <span className="rounded-full bg-secondary-soft px-2 py-0.5 text-[10px] font-semibold text-secondary">
                    {upcomingFixtures.length}
                  </span>
                </div>
                <div className="hidden items-center gap-1.5 sm:flex">
                  <button
                    type="button"
                    onClick={() => scrollShelf(upcomingScrollRef, 'left')}
                    aria-label="Scroll upcoming matches left"
                    className="rounded-lg border border-soft bg-surface px-2 py-1 text-xs text-ink-secondary hover:bg-subtle hover:text-ink"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollShelf(upcomingScrollRef, 'right')}
                    aria-label="Scroll upcoming matches right"
                    className="rounded-lg border border-soft bg-surface px-2 py-1 text-xs text-ink-secondary hover:bg-subtle hover:text-ink"
                  >
                    →
                  </button>
                </div>
              </div>

              <div
                ref={upcomingScrollRef}
                className="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory scroll-smooth"
              >
                {upcomingFixtures.map((fixture) => {
                  const reminded = remindedIds.has(fixture.id);
                  return (
                    <article
                      key={fixture.id}
                      className="flex w-[280px] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-2xl border border-secondary/25 border-t-4 border-t-secondary bg-gradient-to-br from-secondary-soft/55 via-surface to-surface p-5 shadow-sm transition hover:border-secondary/60 hover:shadow-md sm:w-[310px]"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                            Upcoming
                          </span>
                          <span className="rounded-full bg-surface/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-secondary">
                            {fixture.oversPerInnings} Overs
                          </span>
                        </div>

                        <p className="mt-3 text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                          {fixture.title}
                        </p>
                        <h3 className="mt-1 text-base font-bold text-ink">
                          {fixture.teamA}{' '}
                          <span className="font-normal text-ink-muted">vs</span>{' '}
                          {fixture.teamB}
                        </h3>
                        <p className="mt-2 text-xs text-ink-secondary">
                          {fixture.scheduledStartAt} • {fixture.venue}
                        </p>
                      </div>

                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-secondary/15 pt-3">
                        <button
                          type="button"
                          onClick={() => toggleReminder(fixture.id)}
                          className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                            reminded
                              ? 'border-primary/30 bg-primary-soft text-primary'
                              : 'border-soft bg-surface text-ink-secondary hover:bg-subtle hover:text-ink'
                          }`}
                        >
                          {reminded ? 'Reminder Set' : 'Notify Me'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewFixture(fixture)}
                          className="text-xs font-semibold text-secondary hover:underline"
                        >
                          Preview →
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* Horizontal side-scroll shelf: Completed Matches */}
          {completedMatches.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-completed" />
                  <h2 className="text-sm font-bold text-ink">Completed Matches</h2>
                  <span className="rounded-full bg-completed-soft px-2 py-0.5 text-[10px] font-semibold text-completed">
                    {completedMatches.length}
                  </span>
                </div>
                <div className="hidden items-center gap-1.5 sm:flex">
                  <button
                    type="button"
                    onClick={() => scrollShelf(completedScrollRef, 'left')}
                    aria-label="Scroll completed matches left"
                    className="rounded-lg border border-soft bg-surface px-2 py-1 text-xs text-ink-secondary hover:bg-subtle hover:text-ink"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollShelf(completedScrollRef, 'right')}
                    aria-label="Scroll completed matches right"
                    className="rounded-lg border border-soft bg-surface px-2 py-1 text-xs text-ink-secondary hover:bg-subtle hover:text-ink"
                  >
                    →
                  </button>
                </div>
              </div>

              <div
                ref={completedScrollRef}
                className="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory scroll-smooth"
              >
                {completedMatches.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPreviewCompleted(item)}
                    className="flex w-[280px] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-2xl border border-completed/25 border-t-4 border-t-completed bg-gradient-to-br from-completed-soft/75 via-surface to-surface p-5 text-left shadow-sm transition hover:border-completed/60 hover:shadow-md sm:w-[310px]"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-completed px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                          Completed
                        </span>
                        <span className="rounded-full bg-surface/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-completed">
                          Match #{item.matchNumber}
                        </span>
                      </div>

                      <p className="mt-3 text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                        {item.oversPerInnings}-Over Match • Final
                      </p>
                      <h3 className="mt-1 text-base font-bold text-ink">
                        {item.teamA}{' '}
                        <span className="font-normal text-ink-muted">vs</span>{' '}
                        {item.teamB}
                      </h3>
                      <p className="mt-1.5 text-sm font-bold text-completed">
                        {item.finalScore}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-completed/15 pt-3 text-xs">
                      <span className="truncate font-semibold text-ink-secondary">
                        {item.resultSummary}
                      </span>
                      <span className="shrink-0 font-semibold text-completed">
                        Summary →
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {showLive && (
          <button
            type="button"
            onClick={() => liveMatch && onOpenLiveMatch(liveMatch.id)}
            disabled={!liveMatch}
            className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-primary/30 border-t-4 border-t-primary bg-gradient-to-br from-primary-soft/75 via-surface to-secondary-soft/30 p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-primary/40 md:col-span-2 lg:col-span-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                {liveMatch?.status === 'COMPLETED' ? 'Completed' : 'Live'}
              </span>
              {liveMatch && (
                <span className="rounded-full border border-warm/30 bg-warm-soft px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warm">
                  Match #{liveMatch.cycleNumber}
                </span>
              )}
            </div>

            {liveMatch ? (
              <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                    {liveMatch.oversPerInnings}-Over Match • Innings{' '}
                    {liveMatch.score.innings}
                  </p>
                  <h2 className="mt-1 text-lg font-bold text-ink sm:text-xl">
                    {liveMatch.teamA}{' '}
                    <span className="font-normal text-ink-muted">vs</span>{' '}
                    {liveMatch.teamB}
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Batting:{' '}
                    <span className="font-medium text-ink">{liveMatch.battingTeam}</span>{' '}
                    • Run Rate{' '}
                    <span className="font-semibold text-ink">
                      {liveMatch.score.runRate.toFixed(2)}
                    </span>{' '}
                    • Extras {liveMatch.score.extras}
                  </p>
                </div>

                <div className="sm:text-right">
                  <div className="flex items-baseline gap-2 sm:justify-end">
                    <span className="text-4xl font-extrabold tracking-tight text-ink">
                      {liveMatch.score.runs}/{liveMatch.score.wickets}
                    </span>
                    <span className="text-sm font-semibold text-primary">
                      ({liveMatch.score.over}/{liveMatch.score.oversPerInnings}.0)
                    </span>
                  </div>
                  {liveMatch.score.targetRuns !== null &&
                    liveMatch.status === 'LIVE' && (
                      <p className="mt-1 text-xs text-ink-secondary">
                        Target {liveMatch.score.targetRuns} • Need{' '}
                        <span className="font-bold text-primary">
                          {Math.max(0, liveMatch.score.targetRuns - liveMatch.score.runs)}
                        </span>
                      </p>
                    )}
                  {liveMatch.status === 'COMPLETED' && liveMatch.resultSummary && (
                    <p className="mt-1 text-xs font-semibold text-primary">
                      {liveMatch.resultSummary}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="mt-6 text-sm text-ink-muted">
                {liveError
                  ? 'Live match unavailable right now. Start the backend server to resume live scores.'
                  : 'Loading live match data...'}
              </div>
            )}

            {/* Batting animation with rising/fading live fan chat & audience Q&A */}
            <div className="mt-5 flex flex-col gap-3 border-t border-primary/15 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <BattingQaTicker
                  match={liveMatch}
                  projected={projectedLive}
                  chatMessages={chatMessages}
                />
              </div>

              <span className="shrink-0 text-xs font-semibold text-primary transition group-hover:translate-x-0.5">
                Open Match Center →
              </span>
            </div>
          </button>
        )}

        {showUpcoming &&
          upcomingFixtures.map((fixture) => {
            const reminded = remindedIds.has(fixture.id);
            return (
              <article
                key={fixture.id}
                className="flex flex-col justify-between overflow-hidden rounded-2xl border border-secondary/25 border-t-4 border-t-secondary bg-gradient-to-br from-secondary-soft/55 via-surface to-surface p-5 shadow-sm transition hover:border-secondary/60 hover:shadow-md"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                      Upcoming
                    </span>
                    <span className="rounded-full bg-surface/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-secondary">
                      {fixture.oversPerInnings} Overs
                    </span>
                  </div>

                  <p className="mt-3 text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                    {fixture.title}
                  </p>
                  <h3 className="mt-1 text-base font-bold text-ink">
                    {fixture.teamA}{' '}
                    <span className="font-normal text-ink-muted">vs</span>{' '}
                    {fixture.teamB}
                  </h3>
                  <p className="mt-2 text-xs text-ink-secondary">
                    {fixture.scheduledStartAt} • {fixture.venue}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-secondary/15 pt-3">
                  <button
                    type="button"
                    onClick={() => toggleReminder(fixture.id)}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      reminded
                        ? 'border-primary/30 bg-primary-soft text-primary'
                        : 'border-soft bg-surface text-ink-secondary hover:bg-subtle hover:text-ink'
                    }`}
                  >
                    {reminded ? 'Reminder Set' : 'Notify Me'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFixture(fixture)}
                    className="text-xs font-semibold text-secondary hover:underline"
                  >
                    Preview →
                  </button>
                </div>
              </article>
            );
          })}

        {showCompleted &&
          completedMatches.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPreviewCompleted(item)}
              className="flex flex-col justify-between overflow-hidden rounded-2xl border border-completed/25 border-t-4 border-t-completed bg-gradient-to-br from-completed-soft/75 via-surface to-surface p-5 text-left shadow-sm transition hover:border-completed/60 hover:shadow-md"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-completed px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                    Completed
                  </span>
                  <span className="rounded-full bg-surface/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-completed">
                    Match #{item.matchNumber}
                  </span>
                </div>

                <p className="mt-3 text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  {item.oversPerInnings}-Over Match • Final
                </p>
                <h3 className="mt-1 text-base font-bold text-ink">
                  {item.teamA}{' '}
                  <span className="font-normal text-ink-muted">vs</span> {item.teamB}
                </h3>
                <p className="mt-1.5 text-sm font-bold text-completed">
                  {item.finalScore}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-completed/15 pt-3 text-xs">
                <span className="truncate font-semibold text-ink-secondary">
                  {item.resultSummary}
                </span>
                <span className="shrink-0 font-semibold text-completed">
                  Summary →
                </span>
              </div>
            </button>
          ))}

        {filter === 'completed' && completedMatches.length === 0 && (
          <div className="rounded-2xl border border-soft bg-surface p-6 text-center text-xs text-ink-secondary md:col-span-2 lg:col-span-3">
            No completed matches archived yet. Finished matches will automatically move
            here.
          </div>
        )}
        </div>
      )}

      {/* Upcoming match preview modal */}
      {previewFixture && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Upcoming match preview"
          onClick={() => setPreviewFixture(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-secondary/30 border-t-4 border-t-secondary bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                  Upcoming Match
                </span>
                <h2 className="mt-2 text-lg font-bold text-ink">
                  {previewFixture.teamA} vs {previewFixture.teamB}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPreviewFixture(null)}
                aria-label="Close preview"
                className="rounded-lg px-2 py-1 text-ink-muted hover:bg-subtle hover:text-ink"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-soft bg-secondary-soft/40 p-3.5 text-xs text-ink-secondary">
              <p>
                <span className="font-medium text-ink">Format:</span>{' '}
                {previewFixture.oversPerInnings}-Over Match
              </p>
              <p>
                <span className="font-medium text-ink">Schedule:</span>{' '}
                {previewFixture.scheduledStartAt}
              </p>
              <p>
                <span className="font-medium text-ink">Venue:</span>{' '}
                {previewFixture.venue}
              </p>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-ink-secondary">
              Live ball-by-ball coverage, the next-over score bucket poll, leaderboard,
              fan chat, and match insights will open automatically once this match begins.
            </p>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => toggleReminder(previewFixture.id)}
                className="rounded-lg border border-soft bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-subtle"
              >
                {remindedIds.has(previewFixture.id) ? 'Reminder Set' : 'Notify Me'}
              </button>
              <button
                type="button"
                onClick={() => setPreviewFixture(null)}
                className="rounded-lg bg-secondary px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Completed match summary modal */}
      {previewCompleted && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Completed match summary"
          onClick={() => setPreviewCompleted(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-completed/30 border-t-4 border-t-completed bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="rounded-full bg-completed px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                  Completed • Match #{previewCompleted.matchNumber}
                </span>
                <h2 className="mt-2 text-lg font-bold text-ink">
                  {previewCompleted.teamA} vs {previewCompleted.teamB}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPreviewCompleted(null)}
                aria-label="Close summary"
                className="rounded-lg px-2 py-1 text-ink-muted hover:bg-subtle hover:text-ink"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-soft bg-completed-soft/60 p-4 text-center">
              <p className="text-2xl font-extrabold text-ink">
                {previewCompleted.finalScore}
              </p>
              <p className="text-xs font-semibold text-completed">
                {previewCompleted.resultSummary}
              </p>
              <p className="text-[11px] text-ink-muted">
                {previewCompleted.oversPerInnings}-Over Match • Finished{' '}
                {new Date(previewCompleted.completedAt).toLocaleTimeString()}
              </p>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setPreviewCompleted(null)}
                className="rounded-lg bg-completed px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
