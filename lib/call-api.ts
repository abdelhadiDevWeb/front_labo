import { apiFetch } from "@/lib/api";
import { getApiUrl } from "@/lib/api-config";

export type IceConfig = {
  iceServers: RTCIceServer[];
  iceTransportPolicy: RTCIceTransportPolicy;
};

let cachedIce: { at: number; value: IceConfig } | null = null;
const ICE_CACHE_MS = 5 * 60_000;

const FALLBACK_ICE: IceConfig = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ],
  iceTransportPolicy: "all",
};

export const fetchIceConfig = async (): Promise<IceConfig> => {
  if (cachedIce && Date.now() - cachedIce.at < ICE_CACHE_MS) {
    return cachedIce.value;
  }
  try {
    const response = await apiFetch(`${getApiUrl()}/calls/ice`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return FALLBACK_ICE;
    const result = await response.json();
    if (!result.success || !result.data?.iceServers?.length) return FALLBACK_ICE;
    const value: IceConfig = {
      iceServers: result.data.iceServers as RTCIceServer[],
      iceTransportPolicy:
        result.data.iceTransportPolicy === "relay" ? "relay" : "all",
    };
    cachedIce = { at: Date.now(), value };
    return value;
  } catch {
    return FALLBACK_ICE;
  }
};
