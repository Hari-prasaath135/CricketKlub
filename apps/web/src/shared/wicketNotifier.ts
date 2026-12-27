export interface WicketAlert {
  seq: number;
  matchTitle: string;
  playerName: string;
  dismissalType: string;
  scoreLine: string;
}

export function canUseBrowserNotifications(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function sendBrowserWicketNotification(alert: WicketAlert): void {
  if (!canUseBrowserNotifications() || Notification.permission !== 'granted') {
    return;
  }
  try {
    new Notification(`WICKET! ${alert.matchTitle}`, {
      body: `${alert.playerName} — OUT (${alert.dismissalType}) • ${alert.scoreLine}`,
      tag: `wicket-${alert.seq}`,
    });
  } catch {
    // ignore browser notification failures
  }
}
