// Last seen data, kept on this device so screens show at once while fresh data loads behind them.
// Keys include the user id, and everything is removed on sign out.
const PREFIX = "ts-cache:";

export function readCache<T>(userId: string, key: string): T | undefined {
  try {
    const raw = localStorage.getItem(PREFIX + userId + ":" + key);
    return raw === null ? undefined : JSON.parse(raw) as T;
  } catch { return undefined; }
}

export function writeCache(userId: string, key: string, value: unknown) {
  try { localStorage.setItem(PREFIX + userId + ":" + key, JSON.stringify(value)); } catch { /* full or blocked: just skip */ }
}

export function clearCache() {
  try { Object.keys(localStorage).filter(k => k.startsWith(PREFIX)).forEach(k => localStorage.removeItem(k)); } catch { /* blocked storage */ }
}

// Use as a state update: keeps the old value when nothing changed, so the screen is not redrawn.
export const keep = <T,>(next: T) => (old: T): T => JSON.stringify(old) === JSON.stringify(next) ? old : next;
