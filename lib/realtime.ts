"use client";

import { io, type Socket } from "socket.io-client";
import { getBaseUrl } from "@/lib/api-config";
import { refreshAuthToken } from "@/lib/api";

/** Bivariant so callers can annotate the payload type of each event. */
export type RealtimeHandler = { bivarianceHack(payload: unknown): void }["bivarianceHack"];

const MAX_AUTH_RETRIES = 3;
/** Keeps the connection alive while one page unmounts and the next one subscribes. */
const RELEASE_DELAY_MS = 1500;

let socket: Socket | null = null;
let subscribers = 0;
let releaseTimer: ReturnType<typeof setTimeout> | null = null;
let authRetries = 0;
let authRetryTimer: ReturnType<typeof setTimeout> | null = null;
let hasConnected = false;
const resyncListeners = new Set<() => void>();

const isAuthError = (err: Error) => /auth/i.test(err.message);

/**
 * The server rejects the handshake when the access cookie expired; socket.io never retries
 * after a middleware rejection, so refresh the session and reconnect ourselves.
 */
const retryAfterRefresh = () => {
  if (!socket || authRetryTimer || authRetries >= MAX_AUTH_RETRIES) return;
  const delay = 1000 * 2 ** authRetries;
  authRetries += 1;
  authRetryTimer = setTimeout(async () => {
    authRetryTimer = null;
    if (!socket || socket.connected) return;
    const refreshed = await refreshAuthToken();
    if (refreshed.success && socket && !socket.connected) socket.connect();
  }, delay);
};

const reviveIfStale = () => {
  if (!socket || socket.connected || socket.active) return;
  authRetries = 0;
  retryAfterRefresh();
};

const onVisibilityChange = () => {
  if (document.visibilityState === "visible") reviveIfStale();
};

const createSocket = (): Socket => {
  const s = io(getBaseUrl(), {
    withCredentials: true,
    transports: ["websocket", "polling"],
    // Fall back to long-polling when a proxy blocks the websocket upgrade.
    tryAllTransports: true,
  });

  s.on("connect", () => {
    authRetries = 0;
    if (hasConnected) resyncListeners.forEach((listener) => listener());
    hasConnected = true;
  });

  s.on("connect_error", (err) => {
    if (!s.active && isAuthError(err)) retryAfterRefresh();
  });

  window.addEventListener("focus", reviveIfStale);
  window.addEventListener("online", reviveIfStale);
  document.addEventListener("visibilitychange", onVisibilityChange);
  return s;
};

const destroySocket = () => {
  if (!socket) return;
  window.removeEventListener("focus", reviveIfStale);
  window.removeEventListener("online", reviveIfStale);
  document.removeEventListener("visibilitychange", onVisibilityChange);
  if (authRetryTimer) clearTimeout(authRetryTimer);
  authRetryTimer = null;
  authRetries = 0;
  hasConnected = false;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
};

const acquire = (): Socket => {
  if (releaseTimer) {
    clearTimeout(releaseTimer);
    releaseTimer = null;
  }
  subscribers += 1;
  if (!socket) socket = createSocket();
  return socket;
};

const release = () => {
  subscribers = Math.max(0, subscribers - 1);
  if (subscribers > 0 || releaseTimer) return;
  releaseTimer = setTimeout(() => {
    releaseTimer = null;
    if (subscribers === 0) destroySocket();
  }, RELEASE_DELAY_MS);
};

/**
 * Listen to server events on the tab's shared, authenticated socket.
 * `onResync` runs after a reconnection so the caller can refetch what it may have missed.
 */
export const subscribeRealtime = (
  handlers: Record<string, RealtimeHandler>,
  onResync?: () => void
): (() => void) => {
  const s = acquire();
  const entries = Object.entries(handlers);
  entries.forEach(([event, handler]) => s.on(event, handler));
  if (onResync) resyncListeners.add(onResync);

  return () => {
    entries.forEach(([event, handler]) => s.off(event, handler));
    if (onResync) resyncListeners.delete(onResync);
    release();
  };
};

/** True when the shared socket is currently connected. */
export const isRealtimeConnected = (): boolean => Boolean(socket?.connected);

/**
 * Wait until the shared socket is connected (or timeout).
 * Safe to call before invite / accept / hangup.
 */
export const waitForRealtime = (timeoutMs = 10000): Promise<boolean> => {
  const s = acquire();
  if (s.connected) {
    release();
    return Promise.resolve(true);
  }
  if (!s.active) s.connect();

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      s.off("connect", onConnect);
      release();
      resolve(ok);
    };
    const onConnect = () => finish(true);
    const timer = setTimeout(() => finish(false), timeoutMs);
    s.once("connect", onConnect);
  });
};

/**
 * Emit on the shared authenticated socket (messages, typing, …).
 * Acquires briefly so a one-shot emit works even before a page subscribed.
 */
export const emitRealtime = <T = unknown>(
  event: string,
  payload: unknown,
  ack?: (result: T) => void
): boolean => {
  const s = acquire();
  try {
    if (!s.connected) {
      release();
      return false;
    }
    if (ack) s.emit(event, payload, ack);
    else s.emit(event, payload);
    return true;
  } finally {
    release();
  }
};

/**
 * Wait for connection, then emit with optional ack + timeout.
 * Returns null on disconnect / timeout / missing ack.
 */
export const emitRealtimeAck = async <T = unknown>(
  event: string,
  payload: unknown,
  timeoutMs = 12000
): Promise<T | null> => {
  const ready = await waitForRealtime(Math.min(timeoutMs, 10000));
  if (!ready) return null;

  const s = acquire();
  try {
    if (!s.connected) return null;
    return await new Promise<T | null>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve(null);
      }, timeoutMs);
      s.emit(event, payload, (result: T) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      });
    });
  } finally {
    release();
  }
};
