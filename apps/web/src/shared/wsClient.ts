import { WsServerFrameSchema, type WsServerFrame } from '@crcibuzz/contracts';

export type ConnectionState = 'CONNECTING' | 'LIVE' | 'RECONNECTING' | 'DISCONNECTED';

export interface MatchWsCallbacks {
  onStateChange: (state: ConnectionState) => void;
  onFrame: (frame: WsServerFrame) => void;
  getLastAppliedSeq: () => number;
  getAuthToken: () => string | null;
}

export class MatchWsClient {
  private ws: WebSocket | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private closedByUser = false;

  constructor(
    private readonly matchId: string,
    private readonly callbacks: MatchWsCallbacks,
  ) {}

  connect(): void {
    this.closedByUser = false;
    this.openSocket();
  }

  disconnect(): void {
    this.closedByUser = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
    this.callbacks.onStateChange('DISCONNECTED');
  }

  authenticate(token: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'auth', token }));
    }
  }

  reconnect(): void {
    if (this.closedByUser) return;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const oldWs = this.ws;
    this.ws = null;
    if (oldWs) {
      oldWs.onclose = null;
      oldWs.close();
    }
    this.openSocket();
  }

  private openSocket(): void {
    const since = this.callbacks.getLastAppliedSeq();
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(this.matchId)}&since=${since}`;

    this.callbacks.onStateChange(
      this.reconnectAttempt > 0 ? 'RECONNECTING' : 'CONNECTING',
    );

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this.callbacks.onStateChange('LIVE');
      const token = this.callbacks.getAuthToken();
      if (token) {
        ws.send(JSON.stringify({ type: 'auth', token }));
      }
    };

    ws.onmessage = (event) => {
      try {
        const raw = JSON.parse(String(event.data));
        const parsed = WsServerFrameSchema.safeParse(raw);
        if (!parsed.success) return;
        this.callbacks.onFrame(parsed.data);
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      if (this.closedByUser) return;
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  private scheduleReconnect(): void {
    this.callbacks.onStateChange('RECONNECTING');
    const delayMs = Math.min(1000 * 2 ** Math.min(this.reconnectAttempt, 4), 15000);
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      if (!this.closedByUser) {
        this.openSocket();
      }
    }, delayMs);
  }
}
