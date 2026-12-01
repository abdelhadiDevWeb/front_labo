"use client";

import { useEffect } from "react";

const RELOAD_KEY = "ml_chunk_reload";

const isChunkLoadFailure = (message: string): boolean =>
  /ChunkLoadError|Loading chunk .+ failed|timeout:.*\/_next\/static|Failed to fetch dynamically imported module/i.test(
    message
  );

/**
 * After a new deploy / HMR, cached HTML may reference missing chunks.
 * One automatic reload usually clears it (inline script in layout covers
 * the case where this component never mounts because layout.js itself failed).
 */
export default function ChunkLoadRecovery() {
  useEffect(() => {
    try {
      sessionStorage.removeItem(RELOAD_KEY);
    } catch {
      /* ignore */
    }

    const tryReload = (message: string) => {
      if (!isChunkLoadFailure(message)) return;
      try {
        if (sessionStorage.getItem(RELOAD_KEY)) return;
        sessionStorage.setItem(RELOAD_KEY, "1");
      } catch {
        /* private mode */
      }
      const url = new URL(window.location.href);
      url.searchParams.set("_chunk", String(Date.now()));
      window.location.replace(url.toString());
    };

    const onError = (event: ErrorEvent) => {
      tryReload(event.message || String(event.error || ""));
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const message =
        reason instanceof Error
          ? `${reason.name} ${reason.message}`
          : typeof reason === "string"
            ? reason
            : String(reason || "");
      tryReload(message);
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
