"use client";

import {
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";

type ProviderProps = { children: ReactNode };

/**
 * Keeps Socket.IO / WebRTC / call UI out of the critical `app/layout` chunk
 * so Webpack doesn't timeout loading the root layout in dev.
 */
export default function CallProviderGate({ children }: ProviderProps) {
  const [Provider, setProvider] = useState<ComponentType<ProviderProps> | null>(
    null
  );

  useEffect(() => {
    let cancelled = false;
    void import("@/contexts/CallContext")
      .then((mod) => {
        if (!cancelled) setProvider(() => mod.CallProvider);
      })
      .catch(() => {
        /* layout still works without calls */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!Provider) return <>{children}</>;
  return <Provider>{children}</Provider>;
}
