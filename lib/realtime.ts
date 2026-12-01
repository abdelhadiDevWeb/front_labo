"use client";

import { io, type Socket } from "socket.io-client";
import { getApiUrl, getBaseUrl } from "@/lib/api-config";
import { refreshAuthToken } from "@/lib/api";
import {
  ensureAbsoluteHttpUrl,
  isLocalApiUrl,
  resolveEnvApiUrl,
} from "@/lib/api-url";

/** Bivariant so callers can annotate the payload type of each event. */
export type RealtimeHandler = { bivarianceHack(payload: unknown): void }["bivarianceHack"];

const MAX_AUTH_RETRIES = 5;
/** Keeps the connection alive while one page unmounts and the next one subscribes. */
const RELEASE_DELAY_MS = 12000;
const SOCKET_PATH = "/socket.io";

let socket: Socket | null = null;
let subscribers = 0;
let releaseTimer: ReturnType<typeof setTimeout> | null = null;
let authRetries = 0;
let authRetryTimer: ReturnType<typeof setTimeout> | null = null;
let hasConnected = false;
let forcingPolling = false;
let targetIndex = 0;
const resyncListeners = new Set<() => void>();

/** Survives socket recreate so chat/call listeners are never dropped. */
type BoundHandler = { event: string; handler: RealtimeHandler };
const boundHandlers = new Set<BoundHandler>();

const isAuthError = (err: Error) =>
  /auth|unauthorized|jwt|token/i.test(err?.message || "");

const pageIsLocal = (): boolean => {
  if (typeof window === "undefined") return false;
  return /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
};

/**
 * Prefer a browser-reachable API origin (token auth) so we skip broken Next
 * Engine.IO rewrites. Fall back to same-origin rewrite when API is internal-only.
 */
const resolveSocketTargets = (): string[] => {
  const targets: string[] = [];
  const sameOrigin =
    typeof window !== "undefined" ? window.location.origin : getBaseUrl();

  const fromEnv = resolveEnvApiUrl();
  if (fromEnv) {
    try {
      const origin = new URL(
        ensureAbsoluteHttpUrl(fromEnv.replace(/\/api\/?$/, ""))
      ).origin;
      const loopback = isLocalApiUrl(origin);
      if ((!loopback || pageIsLocal()) && origin !== sameOrigin) {
        targets.push(origin);
      }
    } catch {
      /* ignore bad env */
    }
  }

  if (!targets.includes(sameOrigin)) targets.push(sameOrigin);
  return targets.length ? targets : [sameOrigin];
};

const currentSocketUrl = (): string => {
  const targets = resolveSocketTargets();
  return targets[Math.min(targetIndex, targets.length - 1)] || targets[0];
};

const advanceSocketTarget = (): boolean => {
  const targets = resolveSocketTargets();
  if (targetIndex + 1 >= targets.length) return false;
  targetIndex += 1;
  return true;
};

/** Mint a JWT via cookie session — required when connecting cross-origin to :8000. */
const fetchSocketToken = async (): Promise<string | null> => {
  try {
    const response = await fetch(`${getApiUrl()}/calls/socket-token`, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      success?: boolean;
      data?: { token?: string };
    };
    return body?.success && body.data?.token ? body.data.token : null;
  } catch {
    return null;
  }
};

/**
 * Polling-first: Next / reverse proxies often break WebSocket upgrades.
 */
const buildSocketOptions = (pollingOnly = false) => ({
  path: SOCKET_PATH,
  withCredentials: true,
  transports: pollingOnly
    ? (["polling"] as string[])
    : (["polling", "websocket"] as string[]),
  upgrade: !pollingOnly,
  rememberUpgrade: false,
  tryAllTransports: !pollingOnly,
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 800,
  reconnectionDelayMax: 8000,
  timeout: 20000,
  forceNew: false,
  auth: (cb: (data: { token?: string }) => void) => {
    void fetchSocketToken().then((token) => {
      cb(token ? { token } : {});
    });
  },
});

const rebindHandlers = (s: Socket) => {
  boundHandlers.forEach(({ event, handler }) => {
    s.on(event, handler);
  });
};

/**
 * Handshake rejection never auto-retries with a fresh cookie — refresh then reconnect.
 */
const retryAfterRefresh = () => {
  if (!socket || authRetryTimer || authRetries >= MAX_AUTH_RETRIES) return;
  const delay = Math.min(1000 * 2 ** authRetries, 8000);
  authRetries += 1;
  authRetryTimer = setTimeout(async () => {
    authRetryTimer = null;
    if (!socket || socket.connected) return;
    const refreshed = await refreshAuthToken();
    if (refreshed.success && socket && !socket.connected) {
      socket.connect();
    }
  }, delay);
};

const reviveIfStale = () => {
  if (!socket) return;
  if (socket.connected) return;
  if (!socket.active) {
    authRetries = 0;
    socket.connect();
  }
};

const onVisibilityChange = () => {
  if (document.visibilityState === "visible") reviveIfStale();
};

const recreateSocket = (pollingOnly: boolean) => {
  const url = currentSocketUrl();
  if (socket) {
    try {
      socket.removeAllListeners();
      socket.io.removeAllListeners();
      socket.disconnect();
    } catch {
      /* ignore */
    }
  }
  socket = io(url, buildSocketOptions(pollingOnly));
  bindSocketLifecycle(socket);
  rebindHandlers(socket);
};

const recreateWithPollingOnly = () => {
  if (forcingPolling) {
    // Already polling — try next host (e.g. same-origin rewrite).
    if (advanceSocketTarget()) {
      forcingPolling = false;
      recreateSocket(false);
    }
    return;
  }
  forcingPolling = true;
  recreateSocket(true);
};

const bindSocketLifecycle = (s: Socket) => {
  s.on("connect", () => {
    authRetries = 0;
    if (hasConnected) resyncListeners.forEach((listener) => listener());
    hasConnected = true;
  });

  s.on("connect_error", (err) => {
    if (isAuthError(err)) {
      // Manager may still be "active" while retrying bad creds — always refresh.
      retryAfterRefresh();
      return;
    }
    if (!forcingPolling) {
      recreateWithPollingOnly();
      return;
    }
    // Polling failed on this target → try next URL once.
    if (advanceSocketTarget()) {
      forcingPolling = false;
      recreateSocket(false);
      return;
    }
    if (!s.active) {
      window.setTimeout(() => {
        if (socket && !socket.connected && !socket.active) socket.connect();
      }, 1500);
    }
  });

  s.io.on("reconnect_error", () => {
    if (!forcingPolling) recreateWithPollingOnly();
  });
};

const createSocket = (): Socket => {
  forcingPolling = false;
  targetIndex = 0;
  const s = io(currentSocketUrl(), buildSocketOptions(false));
  bindSocketLifecycle(s);
  rebindHandlers(s);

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
  forcingPolling = false;
  targetIndex = 0;
  socket.removeAllListeners();
  socket.io.removeAllListeners();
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
  else if (!socket.connected && !socket.active) socket.connect();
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
  const entries = Object.entries(handlers).map(([event, handler]) => {
    const bound: BoundHandler = { event, handler };
    boundHandlers.add(bound);
    s.on(event, handler);
    return bound;
  });
  if (onResync) resyncListeners.add(onResync);

  if (!s.connected && !s.active) s.connect();

  return () => {
    entries.forEach((bound) => {
      boundHandlers.delete(bound);
      socket?.off(bound.event, bound.handler);
    });
    if (onResync) resyncListeners.delete(onResync);
    release();
  };
};

/** True when the shared socket is currently connected. */
export const isRealtimeConnected = (): boolean => Boolean(socket?.connected);

/**
 * Wait until the shared socket is connected (or timeout).
 * Safe to call before invite / accept / hangup / chat send.
 */
export const waitForRealtime = (timeoutMs = 15000): Promise<boolean> => {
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
      clearInterval(nudge);
      s.off("connect", onConnect);
      release();
      resolve(ok);
    };
    const onConnect = () => finish(true);
    const timer = setTimeout(() => finish(false), timeoutMs);
    // Nudge a stale manager mid-wait (auth refresh / target switch).
    const nudge = setInterval(() => {
      if (socket?.connected) {
        finish(true);
        return;
      }
      if (socket && !socket.active) socket.connect();
    }, 2000);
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
      if (!s.active) s.connect();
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
  const ready = await waitForRealtime(Math.min(timeoutMs, 15000));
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
