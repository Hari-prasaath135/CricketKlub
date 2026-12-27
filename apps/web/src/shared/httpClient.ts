import type {
  AskResponse,
  AuthResponse,
  ChatMessageDto,
  LeaderboardEntry,
  MatchSummary,
  MeResponse,
  PaginatedBallsResponse,
  PredictionBucket,
  PredictionDto,
  SignupResponse,
  SpeakResponse,
  TranscribeResponse,
} from '@crcibuzz/contracts';
import { buildApiUrl } from './backend';

const TOKEN_KEY = 'crcibuzz_token';
const REFRESH_KEY = 'crcibuzz_refresh';
const USER_KEY = 'crcibuzz_user';

export interface StoredSession {
  token: string;
  refreshToken: string;
  user: AuthResponse['user'];
}

export function loadStoredSession(): StoredSession | null {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    const userRaw = localStorage.getItem(USER_KEY);
    if (!token || !refreshToken || !userRaw) return null;
    return { token, refreshToken, user: JSON.parse(userRaw) as AuthResponse['user'] };
  } catch {
    return null;
  }
}

export function saveStoredSession(session: AuthResponse | null): void {
  if (!session) {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(USER_KEY);
    return;
  }
  localStorage.setItem(TOKEN_KEY, session.token);
  localStorage.setItem(REFRESH_KEY, session.refreshToken);
  localStorage.setItem(USER_KEY, JSON.stringify(session.user));
}

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string | string[] };
    if (Array.isArray(body.message)) return body.message.join(', ');
    if (typeof body.message === 'string') return body.message;
  } catch {
    // ignore
  }
  return `Request failed (${res.status})`;
}

let refreshInFlight: Promise<AuthResponse | null> | null = null;
let onSessionClearedCallback: (() => void) | null = null;

export function setOnSessionCleared(cb: (() => void) | null): void {
  onSessionClearedCallback = cb;
}

async function refreshSessionOnce(refreshToken: string): Promise<AuthResponse | null> {
  if (!refreshInFlight) {
    refreshInFlight = fetch(buildApiUrl('/api/auth/refresh'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    })
      .then(async (res) => {
        if (!res.ok) {
          saveStoredSession(null);
          onSessionClearedCallback?.();
          return null;
        }
        const nextSession = (await res.json()) as AuthResponse;
        saveStoredSession(nextSession);
        return nextSession;
      })
      .catch(() => null)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  retryOnAuth = true,
): Promise<T> {
  const session = loadStoredSession();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (session?.token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${session.token}`);
  }

  const res = await fetch(buildApiUrl(path), { ...options, headers });

  if (res.status === 401 && retryOnAuth && session?.refreshToken) {
    const nextSession = await refreshSessionOnce(session.refreshToken);
    if (nextSession) {
      return request<T>(path, options, false);
    }
  } else if (res.status === 401 && retryOnAuth && session) {
    saveStoredSession(null);
    onSessionClearedCallback?.();
  }

  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  return (await res.json()) as T;
}

export const httpClient = {
  signup: async (email: string, password: string, name: string) =>
    request<SignupResponse>(
      '/api/auth/signup',
      { method: 'POST', body: JSON.stringify({ email, password, name }) },
      false,
    ),

  login: async (email: string, password: string) => {
    const res = await request<AuthResponse>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify({ email, password }) },
      false,
    );
    saveStoredSession(res);
    return res;
  },

  me: () => request<MeResponse>('/api/auth/me'),

  logout: async () => {
    const session = loadStoredSession();
    if (session?.refreshToken) {
      await fetch(buildApiUrl('/api/auth/logout'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      }).catch(() => undefined);
    }
    saveStoredSession(null);
  },

  getMatches: () => request<MatchSummary[]>('/api/matches'),

  getBalls: (matchId: string, since = 0, limit = 50) =>
    request<PaginatedBallsResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}&limit=${limit}`,
    ),

  createPrediction: (
    matchId: string,
    innings: 1 | 2,
    over: number,
    bucket: PredictionBucket,
  ) =>
    request<PredictionDto>(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
      method: 'POST',
      body: JSON.stringify({ innings, over, bucket }),
    }),

  getMyPredictions: (matchId: string) =>
    request<PredictionDto[]>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
    ),

  getLeaderboard: (matchId: string, scope: 'all' | 'match' = 'all') =>
    request<LeaderboardEntry[]>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard?scope=${scope}`,
    ),

  getChat: (matchId: string) =>
    request<ChatMessageDto[]>(`/api/matches/${encodeURIComponent(matchId)}/chat`),

  postChat: (matchId: string, text: string) =>
    request<ChatMessageDto>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  getAskHistory: (matchId: string) =>
    request<AskResponse[]>(`/api/matches/${encodeURIComponent(matchId)}/ask`),

  askMatch: (matchId: string, question: string) =>
    request<AskResponse>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  transcribeAskAudio: (matchId: string, audioBase64: string, mimeType: string) =>
    request<TranscribeResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/ask/transcribe`,
      {
        method: 'POST',
        body: JSON.stringify({ audioBase64, mimeType }),
      },
    ),

  speakAskAnswer: (matchId: string, text: string, language?: string) =>
    request<SpeakResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/ask/speak`,
      {
        method: 'POST',
        body: JSON.stringify({ text, language }),
      },
    ),

  adminSimulate: (
    matchId: string,
    payload?: { oversPerInnings?: number; advance?: boolean },
  ) =>
    request<{ configuredNextOvers?: number; cycleStarted?: boolean }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: 'POST',
        body: payload ? JSON.stringify(payload) : undefined,
      },
    ),
};
