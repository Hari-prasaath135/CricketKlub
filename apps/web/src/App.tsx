import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FIXTURE_ROTATION,
  getFixtureForCycle,
  type AuthResponse,
  type BallEventDto,
  type ChatMessageDto,
  type MatchSummary,
  type UpcomingMatchFixture,
  type WsServerFrame,
} from '@crcibuzz/contracts';
import { AskPanel } from './features/ask/AskPanel';
import { FloatingMatchBot } from './features/ask/FloatingMatchBot';
import { AuthPage, type AuthMode } from './features/auth/AuthPage';
import { BallFeed } from './features/ball-feed/BallFeed';
import { ChatPanel } from './features/chat/ChatPanel';
import { EngagementPanel } from './features/engagement/EngagementPanel';
import {
  MatchHub,
  type CompletedMatchRecord,
} from './features/matches/MatchHub';
import { MatchModal } from './features/matches/MatchModal';
import { WicketToast } from './features/notifications/WicketToast';
import {
  canUseBrowserNotifications,
  sendBrowserWicketNotification,
  type WicketAlert,
} from './shared/wicketNotifier';
import { Scoreboard } from './features/scoreboard/Scoreboard';
import {
  httpClient,
  loadStoredSession,
  saveStoredSession,
  setOnSessionCleared,
  type StoredSession,
} from './shared/httpClient';
import { projectMatchPlayers } from './shared/playerProjection';
import { MatchWsClient, type ConnectionState } from './shared/wsClient';

function toCompletedRecord(m: MatchSummary): CompletedMatchRecord {
  return {
    id: m.id,
    matchNumber: m.cycleNumber,
    teamA: m.teamA,
    teamB: m.teamB,
    oversPerInnings: m.oversPerInnings,
    resultSummary: m.resultSummary ?? 'Final',
    finalScore: `${m.score.runs}/${m.score.wickets} (${m.score.over} ov)`,
    completedAt: m.updatedAt,
  };
}

type AppRoute =
  | { page: 'hub'; openMatchId: string | null }
  | { page: 'auth'; mode: AuthMode };

function buildUpcomingFixtures(currentCycleNumber: number): UpcomingMatchFixture[] {
  const count = Math.min(5, FIXTURE_ROTATION.length - 1);
  return Array.from({ length: count }, (_, idx) => {
    const nextCycle = currentCycleNumber + idx + 1;
    const f = getFixtureForCycle(nextCycle);
    return {
      id: `upcoming-match-${nextCycle}`,
      isDemo: true,
      status: 'UPCOMING',
      title: `Match #${nextCycle}`,
      teamA: f.teamA,
      teamB: f.teamB,
      oversPerInnings: f.oversPerInnings,
      scheduledStartAt: idx === 0 ? 'Up next' : `Queue #${idx + 1}`,
      venue: f.venue,
    };
  });
}

function readRouteFromLocation(): AppRoute {
  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);
  if (pathname === '/auth') {
    const mode = params.get('mode') === 'signup' ? 'signup' : 'login';
    return { page: 'auth', mode };
  }
  return { page: 'hub', openMatchId: params.get('match') };
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(() => readRouteFromLocation());
  const [session, setSession] = useState<StoredSession | null>(() =>
    loadStoredSession(),
  );

  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [balls, setBalls] = useState<BallEventDto[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [commentaryBySeq, setCommentaryBySeq] = useState<Record<number, string>>(
    {},
  );
  const [chatMessages, setChatMessages] = useState<ChatMessageDto[]>([]);
  const [connState, setConnState] = useState<ConnectionState>('CONNECTING');
  const [liveError, setLiveError] = useState<string | null>(null);
  const [completedMatches, setCompletedMatches] = useState<CompletedMatchRecord[]>(
    [],
  );
  const [wicketAlert, setWicketAlert] = useState<WicketAlert | null>(null);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(
    () =>
      canUseBrowserNotifications() && Notification.permission === 'granted',
  );
  const [adminOvers, setAdminOvers] = useState(3);
  const [adminNotice, setAdminNotice] = useState<string | null>(null);

  const lastSeqRef = useRef(0);
  const activeMatchIdRef = useRef<string | null>(null);
  const lastAlertedWicketSeqRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const matchRef = useRef<MatchSummary | null>(null);
  const ballsRef = useRef<BallEventDto[]>([]);
  const currentInningsRef = useRef<number>(1);
  const futureBufferRef = useRef<Map<number, BallEventDto>>(new Map());
  const wsClientRef = useRef<MatchWsClient | null>(null);
  const repairingRef = useRef(false);

  useEffect(() => {
    matchRef.current = match;
  }, [match]);

  useEffect(() => {
    ballsRef.current = balls;
  }, [balls]);

  const projected = useMemo(
    () => projectMatchPlayers(match, balls),
    [match, balls],
  );

  const upcomingFixtures = useMemo(
    () => buildUpcomingFixtures(match?.cycleNumber ?? 1),
    [match?.cycleNumber],
  );

  const archiveCompletedMatch = useCallback((record: CompletedMatchRecord) => {
    setCompletedMatches((prev) => {
      if (prev.some((m) => m.id === record.id)) return prev;
      return [record, ...prev].slice(0, 10);
    });
  }, []);

  const triggerWicketNotification = useCallback((ball: BallEventDto) => {
    if (!ball.delivery.wicket) return;
    if (
      lastAlertedWicketSeqRef.current !== null &&
      ball.seq <= lastAlertedWicketSeqRef.current
    ) {
      return;
    }
    lastAlertedWicketSeqRef.current = ball.seq;

    const active = matchRef.current;
    const matchTitle = active
      ? `${active.teamA} vs ${active.teamB}`
      : 'Live Match';
    const projectedNow = projectMatchPlayers(active, [...ballsRef.current, ball]);
    const enriched = projectedNow.enrichedBalls.find((b) => b.seq === ball.seq);
    const playerName = enriched?.dismissedPlayerName ?? 'Batter';

    const alert: WicketAlert = {
      seq: ball.seq,
      matchTitle,
      playerName,
      dismissalType: ball.delivery.dismissalType.replace('_', ' '),
      scoreLine: `${ball.score.runs}/${ball.score.wickets} (${ball.over} ov)`,
    };

    setWicketAlert(alert);
    sendBrowserWicketNotification(alert);

    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setWicketAlert((curr) => (curr?.seq === alert.seq ? null : curr));
    }, 5500);
  }, []);

  async function handleEnableAlerts() {
    if (!canUseBrowserNotifications()) return;
    const permission = await Notification.requestPermission();
    setAlertsEnabled(permission === 'granted');
  }

  const oldestLoadedSeq =
    balls.length > 0 ? Math.min(...balls.map((b) => b.seq)) : 0;
  const hasMoreHistory = oldestLoadedSeq > 1;

  const projectMatchFromBall = useCallback(
    (prev: MatchSummary | null, ball: BallEventDto) => {
      if (!prev) return prev;
      return {
        ...prev,
        latestSeq: ball.seq,
        currentCycleId: ball.cycleId,
        score: {
          ...prev.score,
          innings: ball.innings,
          runs: ball.score.runs,
          wickets: ball.score.wickets,
          extras: ball.score.extras,
          legalBalls: ball.legalBalls,
          over: ball.over,
          runRate: ball.score.runRate,
        },
        simulatorHealthy: true,
        lastDeliveryAt: ball.occurredAt,
      };
    },
    [],
  );

  const refreshSnapshot = useCallback(async () => {
    const matches = await httpClient.getMatches();
    const activeMatch =
      matches.find((m) => m.status === 'LIVE') ?? matches[0] ?? null;
    const completedFromDb = matches
      .filter((m) => m.status === 'COMPLETED')
      .map(toCompletedRecord);
    setCompletedMatches(completedFromDb);

    if (!activeMatch) return null;
    setLiveError(null);
    const matchChanged =
      activeMatchIdRef.current !== null &&
      activeMatchIdRef.current !== activeMatch.id;
    activeMatchIdRef.current = activeMatch.id;
    setMatch(activeMatch);
    setAdminOvers(activeMatch.nextOversPerInnings);
    currentInningsRef.current = activeMatch.score.innings;

    const startSince = Math.max(0, activeMatch.latestSeq - 30);
    const page = await httpClient.getBalls(activeMatch.id, startSince, 50);
    setBalls(page.balls);
    const highest =
      page.balls.length > 0
        ? page.balls[page.balls.length - 1].seq
        : activeMatch.latestSeq;
    lastSeqRef.current = highest;
    if (matchChanged || lastAlertedWicketSeqRef.current === null) {
      lastAlertedWicketSeqRef.current = highest;
    }

    return activeMatch;
  }, []);

  const applyBallEvent = useCallback(
    (ball: BallEventDto) => {
      if (ball.seq <= lastSeqRef.current) return;

      if (ball.seq > lastSeqRef.current + 1) {
        futureBufferRef.current.set(ball.seq, ball);
        if (!repairingRef.current) {
          repairingRef.current = true;
          void httpClient
            .getBalls(ball.matchId, lastSeqRef.current, 100)
            .then((page) => {
              let newest: BallEventDto | null = null;
              for (const b of page.balls) {
                if (b.seq > lastSeqRef.current) {
                  lastSeqRef.current = b.seq;
                  newest = b;
                  setBalls((prev) =>
                    prev.some((x) => x.seq === b.seq) ? prev : [...prev, b],
                  );
                }
              }
              while (futureBufferRef.current.has(lastSeqRef.current + 1)) {
                const next = futureBufferRef.current.get(lastSeqRef.current + 1)!;
                futureBufferRef.current.delete(next.seq);
                lastSeqRef.current = next.seq;
                newest = next;
                setBalls((prev) =>
                  prev.some((x) => x.seq === next.seq) ? prev : [...prev, next],
                );
              }
              if (newest) {
                setMatch((prev) => projectMatchFromBall(prev, newest!));
              }
            })
            .finally(() => {
              repairingRef.current = false;
            });
        }
        return;
      }

      lastSeqRef.current = ball.seq;
      setBalls((prev) =>
        prev.some((x) => x.seq === ball.seq) ? prev : [...prev, ball],
      );
      setMatch((prev) => projectMatchFromBall(prev, ball));
      triggerWicketNotification(ball);

      if (ball.innings !== currentInningsRef.current) {
        currentInningsRef.current = ball.innings;
        void refreshSnapshot();
      }
    },
    [projectMatchFromBall, refreshSnapshot, triggerWicketNotification],
  );

  const handleLoadMoreHistory = useCallback(async () => {
    if (!match || !hasMoreHistory || loadingHistory) return;
    setLoadingHistory(true);
    try {
      const targetEnd = oldestLoadedSeq - 1;
      const since = Math.max(0, targetEnd - 30);
      const page = await httpClient.getBalls(match.id, since, 30);
      const older = page.balls.filter((b) => b.seq < oldestLoadedSeq);
      if (older.length > 0) {
        setBalls((prev) => {
          const existing = new Set(prev.map((b) => b.seq));
          const merged = [...older.filter((b) => !existing.has(b.seq)), ...prev];
          return merged.sort((a, b) => a.seq - b.seq);
        });
      }
    } finally {
      setLoadingHistory(false);
    }
  }, [hasMoreHistory, loadingHistory, match, oldestLoadedSeq]);

  useEffect(() => {
    let active = true;
    let retryTimer: number | null = null;

    const attachWsForMatch = (matchId: string) => {
      wsClientRef.current?.disconnect();
      const client = new MatchWsClient(matchId, {
        onStateChange: setConnState,
        getLastAppliedSeq: () => lastSeqRef.current,
        getAuthToken: () => loadStoredSession()?.token ?? null,
        onFrame: (frame: WsServerFrame) => {
          if (frame.type === 'ball') {
            applyBallEvent(frame);
          } else if (frame.type === 'commentary') {
            setCommentaryBySeq((prev) => ({ ...prev, [frame.seq]: frame.text }));
          } else if (frame.type === 'chat') {
            setChatMessages((prev) =>
              prev.some((m) => m.id === frame.message.id)
                ? prev
                : [...prev.slice(-99), frame.message],
            );
          } else if (frame.type === 'cycle_completed') {
            const current = matchRef.current;
            archiveCompletedMatch({
              id: frame.matchId,
              matchNumber: frame.cycleNumber,
              teamA: current?.teamA ?? 'Team A',
              teamB: current?.teamB ?? 'Team B',
              oversPerInnings: current?.oversPerInnings ?? 3,
              resultSummary: frame.resultSummary,
              finalScore: current
                ? `${current.score.runs}/${current.score.wickets} (${current.score.over} ov)`
                : 'Final',
              completedAt: frame.occurredAt,
            });
            void refreshSnapshot();
          } else if (frame.type === 'cycle_started') {
            void refreshSnapshot().then((nextMatch) => {
              if (active && nextMatch) {
                attachWsForMatch(nextMatch.id);
              }
            });
          } else if (frame.type === 'resync_required') {
            void refreshSnapshot();
          }
        },
      });
      wsClientRef.current = client;
      client.connect();
    };

    const connectLive = async () => {
      try {
        const current = await refreshSnapshot();
        if (!active) return;
        if (!current) {
          setConnState('DISCONNECTED');
          setLiveError('No active live match found yet. Retrying...');
          retryTimer = window.setTimeout(() => void connectLive(), 3000);
          return;
        }
        attachWsForMatch(current.id);
      } catch {
        if (!active) return;
        setConnState('DISCONNECTED');
        setLiveError('Unable to reach the live score server on port 3001. Retrying...');
        retryTimer = window.setTimeout(() => void connectLive(), 3000);
      }
    };
    void connectLive();

    return () => {
      active = false;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      wsClientRef.current?.disconnect();
    };
  }, [applyBallEvent, archiveCompletedMatch, refreshSnapshot]);

  const activeMatchId = match?.id ?? null;

  useEffect(() => {
    if (!session || !activeMatchId) return;
    let active = true;
    httpClient
      .getChat(activeMatchId)
      .then((msgs) => {
        if (active) setChatMessages(msgs);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [session, activeMatchId]);

  const navigateToAuth = useCallback((mode: AuthMode = 'login') => {
    const nextUrl = `/auth?mode=${mode}`;
    if (window.location.pathname + window.location.search !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    setRoute({ page: 'auth', mode });
  }, []);

  const navigateToHub = useCallback((openMatchId: string | null = null) => {
    const nextUrl = openMatchId ? `/?match=${encodeURIComponent(openMatchId)}` : '/';
    if (window.location.pathname + window.location.search !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    setRoute({ page: 'hub', openMatchId });
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(readRouteFromLocation());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    setOnSessionCleared(() => {
      setSession(null);
      setChatMessages([]);
    });
    return () => setOnSessionCleared(null);
  }, []);

  useEffect(() => {
    const stored = loadStoredSession();
    if (!stored) return;
    let active = true;
    httpClient
      .me()
      .then((res) => {
        if (!active) return;
        const latest = loadStoredSession();
        if (!latest) return;
        const synced = { ...latest, user: res.user };
        saveStoredSession(synced);
        setSession(synced);
      })
      .catch(() => {
        if (!active) return;
        if (!loadStoredSession()) {
          setSession(null);
          setChatMessages([]);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  function handleAuthSuccess(auth: AuthResponse) {
    setSession({
      token: auth.token,
      refreshToken: auth.refreshToken,
      user: auth.user,
    });
    navigateToHub(match?.id ?? null);
    wsClientRef.current?.authenticate(auth.token);
  }

  async function handleLogout() {
    await httpClient.logout();
    setSession(null);
    setChatMessages([]);
    wsClientRef.current?.reconnect();
  }

  async function handleAdminAction(configureOnly: boolean) {
    if (!match) return;
    setAdminNotice(null);
    try {
      const res = await httpClient.adminSimulate(
        match.id,
        configureOnly
          ? { oversPerInnings: adminOvers, advance: false }
          : undefined,
      );
      setAdminNotice(
        configureOnly
          ? `Next match overs updated to ${res.configuredNextOvers}`
          : 'Next delivery recorded',
      );
    } catch (err) {
      setAdminNotice((err as Error).message);
    }
  }

  if (route.page === 'auth') {
    return (
      <AuthPage
        initialMode={route.mode}
        onModeChange={(nextMode) => navigateToAuth(nextMode)}
        onBack={() => navigateToHub(null)}
        onSuccess={handleAuthSuccess}
      />
    );
  }

  const adminControls =
    session?.user.role === 'ADMIN' && match ? (
      <section
        aria-label="Match Controls"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warm/30 bg-warm-soft p-3.5"
      >
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-warm">Admin Controls</span>
          <label htmlFor="admin-overs" className="text-ink-secondary">
            Next match overs:
          </label>
          <input
            id="admin-overs"
            type="number"
            min={1}
            max={20}
            value={adminOvers}
            onChange={(e) => setAdminOvers(Number(e.target.value))}
            className="w-16 rounded-lg border border-soft bg-surface px-2 py-1 text-xs text-ink focus:border-primary focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleAdminAction(true)}
            className="rounded-lg border border-warm/40 bg-surface px-2.5 py-1 text-xs font-medium text-warm transition hover:bg-warm-soft"
          >
            Set Overs
          </button>
        </div>
        <div className="flex items-center gap-3">
          {adminNotice && <span className="text-xs text-warm">{adminNotice}</span>}
          <button
            type="button"
            onClick={() => void handleAdminAction(false)}
            className="rounded-lg bg-warm px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
          >
            Advance Next Ball
          </button>
        </div>
      </section>
    ) : undefined;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-soft bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <button
            type="button"
            onClick={() => navigateToHub(null)}
            className="flex items-center gap-2 text-left"
          >
            <span className="text-lg font-extrabold tracking-tight text-primary">
              Crcibuzz
            </span>
            <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">
              Live Cricket
            </span>
          </button>

          <div className="flex items-center gap-2">
            {canUseBrowserNotifications() && (
              <button
                type="button"
                onClick={() => void handleEnableAlerts()}
                title="Browser push notifications for wickets only"
                className={`hidden rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition sm:inline-flex ${
                  alertsEnabled
                    ? 'border-danger/30 bg-danger-soft text-danger'
                    : 'border-soft bg-surface text-ink-secondary hover:bg-subtle hover:text-ink'
                }`}
              >
                {alertsEnabled ? 'Wicket Alerts On' : 'Wicket Alerts'}
              </button>
            )}
            {session ? (
              <>
                <span className="hidden text-xs font-medium text-ink-secondary sm:inline">
                  {session.user.name}
                  {session.user.role === 'ADMIN' ? ' • Admin' : ''}
                </span>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="rounded-lg border border-soft bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-subtle"
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigateToAuth('login')}
                  className="rounded-lg border border-soft bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-subtle"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => navigateToAuth('signup')}
                  className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-primary-hover"
                >
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 pb-24 sm:py-8 sm:pb-24">
        <MatchHub
          liveMatch={match}
          projectedLive={projected}
          chatMessages={chatMessages}
          upcomingFixtures={upcomingFixtures}
          completedMatches={completedMatches}
          liveError={liveError}
          onRetryConnection={() => void refreshSnapshot()}
          onOpenLiveMatch={(matchId) => navigateToHub(matchId)}
        />
      </main>

      {!route.openMatchId && match && (
        <FloatingMatchBot
          matchId={match.id}
          isAuthenticated={session !== null}
          onRequireAuth={() => navigateToAuth('login')}
        />
      )}

      <WicketToast alert={wicketAlert} onDismiss={() => setWicketAlert(null)} />

      {route.openMatchId && (
        <MatchModal
          match={match}
          connectionState={connState}
          onClose={() => navigateToHub(null)}
          adminControls={adminControls}
          scoreboard={
            <Scoreboard
              match={match}
              lineup={projected.lineup}
              recentBalls={projected.enrichedBalls}
              connectionState={connState}
            />
          }
          feedPanel={
            <BallFeed
              balls={projected.enrichedBalls}
              commentaryBySeq={commentaryBySeq}
              hasMoreHistory={hasMoreHistory}
              loadingHistory={loadingHistory}
              onLoadMoreHistory={() => void handleLoadMoreHistory()}
            />
          }
          engagementPanel={
            <EngagementPanel
              match={match}
              currentUserId={session?.user.id ?? null}
              isAuthenticated={session !== null}
              onRequireAuth={() => navigateToAuth('login')}
            />
          }
          chatPanel={
            <ChatPanel
              matchId={match?.id ?? ''}
              messages={chatMessages}
              isAuthenticated={session !== null}
              onRequireAuth={() => navigateToAuth('login')}
            />
          }
          askPanel={
            <AskPanel
              matchId={match?.id ?? ''}
              isAuthenticated={session !== null}
              onRequireAuth={() => navigateToAuth('login')}
            />
          }
        />
      )}
    </div>
  );
}
