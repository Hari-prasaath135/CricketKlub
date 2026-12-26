import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AuthResponse,
  BallEventDto,
  ChatMessageDto,
  MatchSummary,
  WsServerFrame,
} from '@crcibuzz/contracts';
import { AskPanel } from './features/ask/AskPanel';
import { AuthPage, type AuthMode } from './features/auth/AuthPage';
import { BallFeed } from './features/ball-feed/BallFeed';
import { ChatPanel } from './features/chat/ChatPanel';
import { EngagementPanel } from './features/engagement/EngagementPanel';
import { Scoreboard } from './features/scoreboard/Scoreboard';
import {
  httpClient,
  loadStoredSession,
  saveStoredSession,
  setOnSessionCleared,
  type StoredSession,
} from './shared/httpClient';
import { MatchWsClient, type ConnectionState } from './shared/wsClient';

type MobileTab = 'feed' | 'quiz' | 'chat' | 'ask';
type AppRoute = { page: 'match' } | { page: 'auth'; mode: AuthMode };

function readRouteFromLocation(): AppRoute {
  const { pathname, search } = window.location;
  if (pathname === '/auth') {
    const params = new URLSearchParams(search);
    const mode = params.get('mode') === 'signup' ? 'signup' : 'login';
    return { page: 'auth', mode };
  }
  return { page: 'match' };
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(() => readRouteFromLocation());
  const [session, setSession] = useState<StoredSession | null>(() =>
    loadStoredSession(),
  );
  const [activeTab, setActiveTab] = useState<MobileTab>('feed');

  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [balls, setBalls] = useState<BallEventDto[]>([]);
  const [commentaryBySeq, setCommentaryBySeq] = useState<Record<number, string>>(
    {},
  );
  const [chatMessages, setChatMessages] = useState<ChatMessageDto[]>([]);
  const [connState, setConnState] = useState<ConnectionState>('CONNECTING');
  const [lastAppliedSeq, setLastAppliedSeq] = useState(0);
  const [adminOvers, setAdminOvers] = useState(3);
  const [adminNotice, setAdminNotice] = useState<string | null>(null);

  const lastSeqRef = useRef(0);
  const futureBufferRef = useRef<Map<number, BallEventDto>>(new Map());
  const wsClientRef = useRef<MatchWsClient | null>(null);
  const repairingRef = useRef(false);

  const applyBallEvent = useCallback((ball: BallEventDto) => {
    if (ball.seq <= lastSeqRef.current) return;

    if (ball.seq > lastSeqRef.current + 1) {
      futureBufferRef.current.set(ball.seq, ball);
      if (!repairingRef.current) {
        repairingRef.current = true;
        void httpClient
          .getBalls(ball.matchId, lastSeqRef.current, 100)
          .then((page) => {
            for (const b of page.balls) {
              if (b.seq > lastSeqRef.current) {
                lastSeqRef.current = b.seq;
                setBalls((prev) =>
                  prev.some((x) => x.seq === b.seq) ? prev : [...prev, b],
                );
              }
            }
            // Drain buffered future balls if contiguous
            while (futureBufferRef.current.has(lastSeqRef.current + 1)) {
              const next = futureBufferRef.current.get(lastSeqRef.current + 1)!;
              futureBufferRef.current.delete(next.seq);
              lastSeqRef.current = next.seq;
              setBalls((prev) =>
                prev.some((x) => x.seq === next.seq) ? prev : [...prev, next],
              );
            }
            setLastAppliedSeq(lastSeqRef.current);
          })
          .finally(() => {
            repairingRef.current = false;
          });
      }
      return;
    }

    lastSeqRef.current = ball.seq;
    setLastAppliedSeq(ball.seq);
    setBalls((prev) =>
      prev.some((x) => x.seq === ball.seq) ? prev : [...prev.slice(-149), ball],
    );

    setMatch((prev) => {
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
    });
  }, []);

  const refreshSnapshot = useCallback(async () => {
    const matches = await httpClient.getMatches();
    const demo = matches.find((m) => m.id === 'demo') ?? matches[0] ?? null;
    if (!demo) return null;
    setMatch(demo);
    setAdminOvers(demo.nextOversPerInnings);

    const startSince = Math.max(0, demo.latestSeq - 30);
    const page = await httpClient.getBalls(demo.id, startSince, 50);
    setBalls(page.balls);
    const highest =
      page.balls.length > 0
        ? page.balls[page.balls.length - 1].seq
        : demo.latestSeq;
    lastSeqRef.current = highest;
    setLastAppliedSeq(highest);
    return demo;
  }, []);

  const refreshChat = useCallback(async () => {
    if (!session) {
      setChatMessages([]);
      return;
    }
    try {
      const msgs = await httpClient.getChat('demo');
      setChatMessages(msgs);
    } catch {
      // ignore
    }
  }, [session]);

  useEffect(() => {
    let active = true;
    void refreshSnapshot().then((demo) => {
      if (!active || !demo) return;
      const client = new MatchWsClient(demo.id, {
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
          } else if (
            frame.type === 'cycle_started' ||
            frame.type === 'cycle_completed' ||
            frame.type === 'resync_required'
          ) {
            void refreshSnapshot();
          }
        },
      });
      wsClientRef.current = client;
      client.connect();
    });

    return () => {
      active = false;
      wsClientRef.current?.disconnect();
    };
  }, [applyBallEvent, refreshSnapshot]);

  useEffect(() => {
    void refreshChat();
  }, [refreshChat]);

  const navigateToAuth = useCallback((mode: AuthMode = 'login') => {
    const nextUrl = `/auth?mode=${mode}`;
    if (window.location.pathname + window.location.search !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    setRoute({ page: 'auth', mode });
  }, []);

  const navigateToMatch = useCallback(() => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    setRoute({ page: 'match' });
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
    navigateToMatch();
    wsClientRef.current?.authenticate(auth.token);
  }

  async function handleLogout() {
    await httpClient.logout();
    setSession(null);
    setChatMessages([]);
    wsClientRef.current?.reconnect();
  }

  async function handleAdminSimulate(configureOnly: boolean) {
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
          ? `Next cycle overs set to ${res.configuredNextOvers}`
          : 'Simulated 1 delivery',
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
        onBack={navigateToMatch}
        onSuccess={handleAuthSuccess}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-lg font-extrabold tracking-tight text-emerald-400">
              Crcibuzz
            </span>
            <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-300">
              Demo
            </span>
          </div>

          <div className="flex items-center gap-2">
            {session ? (
              <>
                <span className="hidden text-xs text-slate-300 sm:inline">
                  {session.user.name} ({session.user.role})
                </span>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigateToAuth('login')}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => navigateToAuth('signup')}
                  className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-4">
        <Scoreboard
          match={match}
          connectionState={connState}
          lastAppliedSeq={lastAppliedSeq}
        />

        {session?.user.role === 'ADMIN' && match && (
          <section
            aria-label="Admin Simulator Controls"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-950/20 p-3.5"
          >
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-amber-300">Admin Controls</span>
              <label className="text-slate-300">Next cycle overs:</label>
              <input
                type="number"
                min={1}
                max={20}
                value={adminOvers}
                onChange={(e) => setAdminOvers(Number(e.target.value))}
                className="w-16 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => void handleAdminSimulate(true)}
                className="rounded border border-amber-500/40 px-2.5 py-1 text-xs text-amber-200 hover:bg-amber-900/40"
              >
                Set Overs
              </button>
            </div>
            <div className="flex items-center gap-3">
              {adminNotice && (
                <span className="text-xs text-amber-200">{adminNotice}</span>
              )}
              <button
                type="button"
                onClick={() => void handleAdminSimulate(false)}
                className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                Simulate Next Ball
              </button>
            </div>
          </section>
        )}

        {/* Mobile tab navigation */}
        <nav
          aria-label="Match sections"
          className="grid grid-cols-4 gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1 lg:hidden"
        >
          {(
            [
              ['feed', 'Feed'],
              ['quiz', 'Quiz'],
              ['chat', 'Chat'],
              ['ask', 'Ask'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                activeTab === id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Responsive layout: single active tab on mobile, 3-column grid on desktop */}
        <div className="grid gap-4 lg:grid-cols-12">
          <div
            className={`lg:col-span-5 ${
              activeTab === 'feed' ? 'block' : 'hidden lg:block'
            }`}
          >
            <BallFeed
              balls={balls}
              commentaryBySeq={commentaryBySeq}
              hasMoreHistory={false}
              loadingHistory={false}
              onLoadMoreHistory={() => undefined}
            />
          </div>

          <div
            className={`lg:col-span-3 ${
              activeTab === 'quiz' ? 'block' : 'hidden lg:block'
            }`}
          >
            <EngagementPanel
              match={match}
              isAuthenticated={session !== null}
              onRequireAuth={() => navigateToAuth('login')}
            />
          </div>

          <div className="space-y-4 lg:col-span-4">
            <div className={activeTab === 'chat' ? 'block' : 'hidden lg:block'}>
              <ChatPanel
                matchId={match?.id ?? 'demo'}
                messages={chatMessages}
                currentUserId={session?.user.id ?? null}
                isAuthenticated={session !== null}
                onRequireAuth={() => navigateToAuth('login')}
                onRefreshChat={() => void refreshChat()}
              />
            </div>

            <div className={activeTab === 'ask' ? 'block' : 'hidden lg:block'}>
              <AskPanel
                matchId={match?.id ?? 'demo'}
                isAuthenticated={session !== null}
                onRequireAuth={() => navigateToAuth('login')}
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
