import { apiFetch } from "@/lib/api";
import { getApiUrl } from "@/lib/api-config";

export type IceConfig = {
  iceServers: RTCIceServer[];
  iceTransportPolicy: RTCIceTransportPolicy;
};

export type CallPeerDto = {
  id: string;
  name: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  role: "client" | "supplier";
  /** Relative uploads path or null */
  profileImage?: string | null;
};

export type CallInviteDto = {
  callId: string;
  media: "audio" | "video";
  caller: CallPeerDto;
  callee: CallPeerDto;
};

type CallApiResult<T> = {
  success: boolean;
  message?: string;
  code?: string;
  data?: T;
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

const postCall = async <T>(
  path: string,
  body: Record<string, unknown>
): Promise<CallApiResult<T>> => {
  try {
    const response = await apiFetch(`${getApiUrl()}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await response.json().catch(() => ({}))) as CallApiResult<T>;
    if (!response.ok) {
      return {
        success: false,
        message: json.message || "Action d'appel échouée",
        code: json.code,
      };
    }
    return json;
  } catch {
    return { success: false, message: "Erreur réseau" };
  }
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

/** Ringing call for the current user as callee (e.g. after waking from a push). */
export const fetchPendingIncomingCall = async (): Promise<CallInviteDto | null> => {
  try {
    const response = await apiFetch(`${getApiUrl()}/calls/pending`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const result = (await response
      .json()
      .catch(() => ({}))) as CallApiResult<CallInviteDto | null>;
    if (!result.success || !result.data?.callId) return null;
    return result.data;
  } catch {
    return null;
  }
};

export const inviteCallHttp = (calleeId: string, media: "audio" | "video") =>
  postCall<CallInviteDto>("/calls/invite", { calleeId, media });

export const acceptCallHttp = (callId: string) =>
  postCall<{ callId: string; media: string }>("/calls/accept", { callId });

export const rejectCallHttp = (callId: string) =>
  postCall<unknown>("/calls/reject", { callId });

export const hangupCallHttp = (callId: string) =>
  postCall<unknown>("/calls/hangup", { callId });
