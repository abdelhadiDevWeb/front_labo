"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getProfile, getSessionRole } from "@/lib/api";
import {
  emitRealtime,
  subscribeRealtime,
  waitForRealtime,
} from "@/lib/realtime";
import {
  acceptCallHttp,
  fetchIceConfig,
  fetchPendingIncomingCall,
  hangupCallHttp,
  inviteCallHttp,
  rejectCallHttp,
} from "@/lib/call-api";
import {
  attachLocalTracks,
  createPeerConnection,
  getMediaStream,
  hasLiveTrack,
  setTrackEnabled,
  stopMediaStream,
  type CallMedia,
} from "@/lib/webrtc";
import {
  getReactNativeWebView,
  isAllowedPostMessageOrigin,
  postMessageToNative,
} from "@/lib/security";
import CallOverlay from "@/components/call/CallOverlay";
import CallPermissionsPrompt from "@/components/call/CallPermissionsPrompt";

export type CallPeer = {
  id: string;
  name: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  role: "client" | "supplier";
  /** Relative uploads path (e.g. profile/x.jpg) — shown when camera is off */
  profileImage?: string | null;
};

export type CallPhase =
  | "idle"
  | "outgoing"
  | "incoming"
  | "connecting"
  | "connected";

type InvitePayload = {
  callId: string;
  media: CallMedia;
  caller: CallPeer;
  callee: CallPeer;
};

type CallContextValue = {
  ready: boolean;
  phase: CallPhase;
  media: CallMedia;
  peer: CallPeer | null;
  /** Logged-in user's avatar (for local PiP when camera is off) */
  selfProfileImage: string | null;
  muted: boolean;
  cameraOff: boolean;
  error: string | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  clearError: () => void;
  startCall: (calleeId: string, media?: CallMedia) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => void;
  hangup: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
};

const CallContext = createContext<CallContextValue | null>(null);

export function CallProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(false);
  const [sessionRole, setSessionRole] = useState<"client" | "supplier" | null>(
    null
  );
  const [selfId, setSelfId] = useState<string | null>(null);
  const [phase, setPhase] = useState<CallPhase>("idle");
  const [media, setMedia] = useState<CallMedia>("video");
  const [peer, setPeer] = useState<CallPeer | null>(null);
  const [selfProfileImage, setSelfProfileImage] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const callIdRef = useRef<string | null>(null);
  const isCallerRef = useRef(false);
  const phaseRef = useRef<CallPhase>("idle");
  const mediaRef = useRef<CallMedia>("video");
  const selfIdRef = useRef<string | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const makingOfferRef = useRef(false);
  const handlingOfferRef = useRef(false);
  const pcCreatingRef = useRef<Promise<RTCPeerConnection> | null>(null);
  const mediaPreparingRef = useRef<Promise<MediaStream> | null>(null);
  const acceptInFlightRef = useRef(false);

  phaseRef.current = phase;
  mediaRef.current = media;
  selfIdRef.current = selfId;

  const cleanupMedia = useCallback(() => {
    stopMediaStream(localRef.current);
    localRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        /* ignore */
      }
      pcRef.current = null;
    }
    pendingCandidatesRef.current = [];
    makingOfferRef.current = false;
    handlingOfferRef.current = false;
    pcCreatingRef.current = null;
    mediaPreparingRef.current = null;
  }, []);

  const notifyNativeCallEnded = useCallback(() => {
    postMessageToNative({
      type: "CALL_ENDED",
      callId: callIdRef.current || undefined,
    });
  }, []);

  const notifyNativeIncoming = useCallback(
    (payload: { callId: string; media: CallMedia; callerName: string }) => {
      postMessageToNative({
        type: "INCOMING_CALL",
        callId: payload.callId,
        media: payload.media,
        callerName: payload.callerName,
        appName: "Dz Labmarket",
      });
    },
    []
  );

  /** Show an incoming call from a socket invite or the pending-call endpoint. */
  const applyIncomingInvite = useCallback(
    (payload: InvitePayload) => {
      if (!payload?.callId) return;
      const nextMedia: CallMedia = payload.media === "audio" ? "audio" : "video";

      // Already hydrated (e.g. from native push) → only refresh the real peer info.
      if (
        phaseRef.current === "incoming" &&
        callIdRef.current === payload.callId
      ) {
        mediaRef.current = nextMedia;
        setMedia(nextMedia);
        if (payload.caller) setPeer(payload.caller);
        return;
      }

      if (phaseRef.current !== "idle") return;
      isCallerRef.current = false;
      callIdRef.current = payload.callId;
      mediaRef.current = nextMedia;
      phaseRef.current = "incoming";
      setMedia(nextMedia);
      setPeer(payload.caller);
      setPhase("incoming");
      setError(null);
      notifyNativeIncoming({
        callId: payload.callId,
        media: nextMedia,
        callerName: payload.caller?.name || "Correspondant",
      });
    },
    [notifyNativeIncoming]
  );

  /**
   * Native app woke from a push / notification tap: the socket `call:incoming`
   * may never have arrived, so build the incoming state from the native payload.
   */
  const hydrateIncomingFromNative = useCallback(
    (info: { callId?: string; media?: string; callerName?: string }) => {
      const callId = typeof info.callId === "string" ? info.callId.trim() : "";
      if (!callId) return;
      if (phaseRef.current === "incoming" && callIdRef.current === callId) return;
      if (phaseRef.current !== "idle" && phaseRef.current !== "incoming") return;

      const nextMedia: CallMedia = info.media === "audio" ? "audio" : "video";
      const callerName =
        typeof info.callerName === "string" && info.callerName.trim()
          ? info.callerName.trim()
          : "Correspondant";

      isCallerRef.current = false;
      callIdRef.current = callId;
      mediaRef.current = nextMedia;
      phaseRef.current = "incoming";
      setMedia(nextMedia);
      setPeer({
        id: "",
        name: callerName,
        role: sessionRole === "client" ? "supplier" : "client",
      });
      setPhase("incoming");
      setError(null);
    },
    [sessionRole]
  );

  /** Ask the server whether a call is still ringing for us (missed socket event). */
  const syncPendingIncoming = useCallback(async () => {
    if (phaseRef.current !== "idle" && phaseRef.current !== "incoming") return;
    const invite = await fetchPendingIncomingCall();
    if (!invite) return;
    applyIncomingInvite(invite);
  }, [applyIncomingInvite]);

  const resetCallState = useCallback(
    (message?: string) => {
      cleanupMedia();
      callIdRef.current = null;
      isCallerRef.current = false;
      phaseRef.current = "idle";
      setPeer(null);
      setPhase("idle");
      setMuted(false);
      setCameraOff(false);
      setError(message || null);
      notifyNativeCallEnded();
    },
    [cleanupMedia, notifyNativeCallEnded]
  );

  const clearError = useCallback(() => setError(null), []);

  const flushCandidates = useCallback(async (pc: RTCPeerConnection) => {
    const queued = pendingCandidatesRef.current.splice(0);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        /* ignore stale */
      }
    }
  }, []);

  const ensurePeerConnection = useCallback(
    async (activeCallId: string) => {
      if (pcRef.current) return pcRef.current;
      // Mutex: concurrent callers share one in-flight creation (no double PC).
      if (pcCreatingRef.current) return pcCreatingRef.current;

      const creating = (async () => {
        const ice = await fetchIceConfig();
        const pc = createPeerConnection(ice, {
          onIceCandidate: (candidate) => {
            void waitForRealtime(5000).then((ok) => {
              if (!ok) return;
              emitRealtime("call:ice", {
                callId: activeCallId,
                candidate: candidate.toJSON(),
              });
            });
          },
          onTrack: (stream) => {
            setRemoteStream(stream);
          },
          onConnectionStateChange: (state) => {
            if (state === "connected") {
              phaseRef.current = "connected";
              setPhase("connected");
            }
            if (state === "failed" && callIdRef.current === activeCallId) {
              emitRealtime("call:hangup", { callId: activeCallId });
              void hangupCallHttp(activeCallId);
              resetCallState("Connexion média interrompue");
            }
          },
        });
        pcRef.current = pc;
        return pc;
      })();
      pcCreatingRef.current = creating;
      try {
        return await creating;
      } finally {
        if (pcCreatingRef.current === creating) pcCreatingRef.current = null;
      }
    },
    [resetCallState]
  );

  /**
   * Returns the call's local stream. A stream that still has a live audio
   * track is always reused (never stopped/restarted mid-call): audio-only is
   * fine for video calls. Concurrent callers share one in-flight acquisition.
   */
  const prepareLocalMedia = useCallback(async (callMedia: CallMedia) => {
    const current = localRef.current;
    if (current && hasLiveTrack(current, "audio")) {
      setLocalStream(current);
      if (callMedia !== "video" || !hasLiveTrack(current, "video")) {
        setCameraOff(true);
      }
      return current;
    }

    if (mediaPreparingRef.current) return mediaPreparingRef.current;

    const preparing = (async () => {
      // Only a dead stream (no live audio) reaches this point.
      if (current) stopMediaStream(current);
      const stream = await getMediaStream(callMedia);
      for (const track of stream.getAudioTracks()) track.enabled = true;
      localRef.current = stream;
      setLocalStream(stream);
      setCameraOff(callMedia !== "video" || !hasLiveTrack(stream, "video"));
      return stream;
    })();
    mediaPreparingRef.current = preparing;
    try {
      return await preparing;
    } finally {
      if (mediaPreparingRef.current === preparing) {
        mediaPreparingRef.current = null;
      }
    }
  }, []);

  const startAsCaller = useCallback(
    async (activeCallId: string, callMedia: CallMedia) => {
      if (makingOfferRef.current) return;
      makingOfferRef.current = true;
      try {
        phaseRef.current = "connecting";
        setPhase("connecting");
        const stream = await prepareLocalMedia(callMedia);
        const pc = await ensurePeerConnection(activeCallId);
        attachLocalTracks(pc, stream);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const ready = await waitForRealtime(8000);
        if (!ready) {
          resetCallState("Connexion temps réel perdue");
          return;
        }
        emitRealtime("call:offer", {
          callId: activeCallId,
          sdp: pc.localDescription,
        });
      } finally {
        makingOfferRef.current = false;
      }
    },
    [ensurePeerConnection, prepareLocalMedia, resetCallState]
  );

  const startCall = useCallback(
    async (calleeId: string, callMedia: CallMedia = "video") => {
      if (phaseRef.current !== "idle") return;
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Votre navigateur ne prend pas en charge les appels");
        return;
      }
      if (!calleeId) {
        setError("Destinataire invalide");
        return;
      }

      // Socket must be up so the callee receives call:incoming + later SDP/ICE.
      const socketReady = await waitForRealtime(15000);
      if (!socketReady) {
        setError("Connexion temps réel indisponible. Rechargez la page.");
        return;
      }

      // Keep stream alive while ringing (don't stop/restart — that breaks devices).
      let mediaToUse = callMedia;
      try {
        await prepareLocalMedia(callMedia);
      } catch (err) {
        if (callMedia === "video") {
          try {
            mediaToUse = "audio";
            await prepareLocalMedia("audio");
          } catch {
            const denied =
              err instanceof DOMException && err.name === "NotAllowedError";
            setError(
              denied
                ? "Autorisez le micro/caméra dans la fenêtre du navigateur."
                : "Impossible d'accéder au micro ou à la caméra."
            );
            return;
          }
        } else {
          const denied =
            err instanceof DOMException && err.name === "NotAllowedError";
          setError(
            denied
              ? "Autorisez le micro dans la fenêtre du navigateur."
              : "Impossible d'accéder au micro."
          );
          return;
        }
      }

      // HTTP invite is reliable through /api; server still emits socket events.
      const result = await inviteCallHttp(calleeId, mediaToUse);

      if (!result.success || !result.data) {
        cleanupMedia();
        setError(
          result.code === "busy"
            ? "L'utilisateur est occupé"
            : result.message || "Impossible de démarrer l'appel"
        );
        return;
      }

      isCallerRef.current = true;
      callIdRef.current = result.data.callId;
      mediaRef.current = result.data.media;
      phaseRef.current = "outgoing";
      setMedia(result.data.media);
      setPeer(result.data.callee);
      setPhase("outgoing");
    },
    [cleanupMedia, prepareLocalMedia]
  );

  const acceptCall = useCallback(async () => {
    if (phaseRef.current !== "incoming" || !callIdRef.current) return;
    if (acceptInFlightRef.current) return;
    acceptInFlightRef.current = true;
    setError(null);

    try {
      const socketReady = await waitForRealtime(15000);
      if (!socketReady) {
        setError("Connexion temps réel indisponible. Réessayez.");
        return;
      }

      const activeCallId = callIdRef.current;
      if (!activeCallId) return;

      let stream: MediaStream;
      try {
        stream = await prepareLocalMedia(mediaRef.current);
      } catch (err) {
        if (mediaRef.current === "video") {
          mediaRef.current = "audio";
          setMedia("audio");
          stream = await prepareLocalMedia("audio");
        } else {
          throw err;
        }
      }

      // Attach live tracks before accepting so the PC never negotiates
      // without the callee's microphone.
      const pcBefore = await ensurePeerConnection(activeCallId);
      attachLocalTracks(pcBefore, stream);

      const result = await acceptCallHttp(activeCallId);

      if (!result.success) {
        stopMediaStream(stream);
        localRef.current = null;
        setLocalStream(null);
        resetCallState(result.message || "Impossible d'accepter l'appel");
        return;
      }

      phaseRef.current = "connecting";
      setPhase("connecting");
      // Dismiss native full-screen incoming UI if it was showing.
      notifyNativeCallEnded();
      const pc = await ensurePeerConnection(activeCallId);
      const latest = localRef.current ?? stream;
      attachLocalTracks(pc, latest);
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "Autorisez le micro/caméra dans la fenêtre du navigateur."
          : "Impossible d'accéder au micro/caméra";
      const callId = callIdRef.current;
      if (callId) {
        emitRealtime("call:hangup", { callId });
        void hangupCallHttp(callId);
      }
      resetCallState(message);
    } finally {
      acceptInFlightRef.current = false;
    }
  }, [
    ensurePeerConnection,
    notifyNativeCallEnded,
    prepareLocalMedia,
    resetCallState,
  ]);

  const rejectCall = useCallback(() => {
    const callId = callIdRef.current;
    resetCallState();
    if (!callId) return;
    void rejectCallHttp(callId);
  }, [resetCallState]);

  const hangup = useCallback(() => {
    const callId = callIdRef.current;
    resetCallState();
    if (!callId) return;
    void hangupCallHttp(callId);
  }, [resetCallState]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      setTrackEnabled(localRef.current, "audio", !next);
      return next;
    });
  }, []);

  const toggleCamera = useCallback(() => {
    if (mediaRef.current !== "video") return;
    setCameraOff((prev) => {
      const next = !prev;
      const stream = localRef.current;
      const hasVideo = Boolean(stream?.getVideoTracks().length);
      if (!hasVideo && !next) {
        // Re-acquire camera if we fell back to audio-only earlier.
        void (async () => {
          try {
            const cam = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: "user",
                width: { ideal: 640, max: 960 },
                height: { ideal: 480, max: 720 },
                frameRate: { ideal: 24, max: 30 },
              },
              audio: false,
            });
            const track = cam.getVideoTracks()[0];
            if (!track) return;
            if (localRef.current) {
              localRef.current.addTrack(track);
              setLocalStream(new MediaStream(localRef.current.getTracks()));
            } else {
              localRef.current = cam;
              setLocalStream(cam);
            }
            const pc = pcRef.current;
            if (pc) {
              const sender = pc.getSenders().find((s) => s.track?.kind === "video");
              if (sender) void sender.replaceTrack(track);
              else if (localRef.current) pc.addTrack(track, localRef.current);
            }
            setCameraOff(false);
          } catch {
            setCameraOff(true);
          }
        })();
        return prev;
      }
      setTrackEnabled(stream, "video", !next);
      return next;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const session = await getSessionRole();
      if (cancelled) return;
      if (session?.role === "client" || session?.role === "supplier") {
        setEnabled(true);
        setSessionRole(session.role);
        setSelfId(session.id ? String(session.id) : null);
        const profile = await getProfile();
        if (cancelled) return;
        const img =
          profile.success && profile.data
            ? (profile.data as { profileImage?: string | null }).profileImage ||
              null
            : null;
        setSelfProfileImage(img);
      } else {
        setEnabled(false);
        setSessionRole(null);
        setSelfId(null);
        setSelfProfileImage(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => setError(null), 6000);
    return () => window.clearTimeout(t);
  }, [error]);

  useEffect(() => {
    if (!enabled) return;

    return subscribeRealtime({
      "call:incoming": (raw) => {
        applyIncomingInvite(raw as InvitePayload);
      },
      "call:ringing": (raw) => {
        const payload = raw as InvitePayload;
        if (!payload?.callId || !isCallerRef.current) return;
        callIdRef.current = payload.callId;
        mediaRef.current = payload.media === "audio" ? "audio" : "video";
        phaseRef.current = "outgoing";
        setMedia(mediaRef.current);
        setPeer(payload.callee);
        setPhase("outgoing");
      },
      "call:accepted": (raw) => {
        const payload = raw as { callId?: string };
        if (!payload?.callId || payload.callId !== callIdRef.current) return;
        if (isCallerRef.current) {
          void startAsCaller(payload.callId, mediaRef.current).catch((err) => {
            const message =
              err instanceof DOMException && err.name === "NotAllowedError"
                ? "Autorisez le micro/caméra dans la fenêtre du navigateur."
                : "Impossible d'accéder au micro/caméra";
            emitRealtime("call:hangup", { callId: payload.callId });
            resetCallState(message);
          });
        } else {
          phaseRef.current = "connecting";
          setPhase("connecting");
        }
      },
      "call:offer": (raw) => {
        void (async () => {
          const payload = raw as {
            callId?: string;
            sdp?: RTCSessionDescriptionInit;
          };
          if (
            !payload?.callId ||
            payload.callId !== callIdRef.current ||
            !payload.sdp ||
            isCallerRef.current ||
            handlingOfferRef.current
          ) {
            return;
          }
          handlingOfferRef.current = true;
          try {
            const stream = await prepareLocalMedia(mediaRef.current);
            const pc = await ensurePeerConnection(payload.callId);
            attachLocalTracks(pc, stream);
            await pc.setRemoteDescription(payload.sdp);
            await flushCandidates(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            // Re-bind after answer so any concurrent accept path cannot leave a dead sender.
            if (localRef.current) attachLocalTracks(pc, localRef.current);
            await waitForRealtime(5000);
            emitRealtime("call:answer", {
              callId: payload.callId,
              sdp: pc.localDescription,
            });
            if (phaseRef.current !== "connected") {
              phaseRef.current = "connecting";
              setPhase("connecting");
            }
          } catch {
            emitRealtime("call:hangup", { callId: payload.callId });
            resetCallState("Échec de la négociation WebRTC");
          } finally {
            handlingOfferRef.current = false;
          }
        })();
      },
      "call:answer": (raw) => {
        void (async () => {
          const payload = raw as {
            callId?: string;
            sdp?: RTCSessionDescriptionInit;
          };
          if (
            !payload?.callId ||
            payload.callId !== callIdRef.current ||
            !payload.sdp ||
            !isCallerRef.current
          ) {
            return;
          }
          const pc = pcRef.current;
          if (!pc) return;
          try {
            if (pc.signalingState === "have-local-offer") {
              await pc.setRemoteDescription(payload.sdp);
              await flushCandidates(pc);
            }
          } catch {
            emitRealtime("call:hangup", { callId: payload.callId });
            resetCallState("Échec de la négociation WebRTC");
          }
        })();
      },
      "call:ice": (raw) => {
        void (async () => {
          const payload = raw as {
            callId?: string;
            candidate?: RTCIceCandidateInit | null;
            from?: string;
          };
          if (
            !payload?.callId ||
            payload.callId !== callIdRef.current ||
            !payload.candidate
          ) {
            return;
          }
          if (selfIdRef.current && payload.from === selfIdRef.current) return;
          const pc = pcRef.current;
          if (!pc || !pc.remoteDescription) {
            pendingCandidatesRef.current.push(payload.candidate);
            return;
          }
          try {
            await pc.addIceCandidate(payload.candidate);
          } catch {
            /* ignore */
          }
        })();
      },
      "call:busy": () => {
        if (phaseRef.current === "outgoing") {
          resetCallState("L'utilisateur est occupé");
        }
      },
      "call:ended": (raw) => {
        const payload = raw as { callId?: string; reason?: string };
        if (!payload?.callId || payload.callId !== callIdRef.current) return;
        const reason = payload.reason;
        const message =
          reason === "reject"
            ? "Appel refusé"
            : reason === "timeout"
              ? "Pas de réponse"
              : reason === "busy"
                ? "L'utilisateur est occupé"
                : reason === "failed"
                  ? "Appel interrompu"
                  : reason === "disconnect"
                    ? "Correspondant déconnecté"
                    : undefined;
        resetCallState(message);
      },
    },
    // After a socket reconnect, pick up a call we may have missed while offline.
    () => {
      void syncPendingIncoming();
    });
  }, [
    applyIncomingInvite,
    enabled,
    ensurePeerConnection,
    flushCandidates,
    prepareLocalMedia,
    resetCallState,
    startAsCaller,
    syncPendingIncoming,
  ]);

  // Native app Accept / Reject from the system-style incoming call screen.
  useEffect(() => {
    if (!enabled || !getReactNativeWebView()) return;

    const onMessage = (event: Event) => {
      const messageEvent = event as MessageEvent;
      const origin =
        typeof messageEvent.origin === "string" ? messageEvent.origin : "";
      if (!isAllowedPostMessageOrigin(origin)) return;
      try {
        const raw = messageEvent.data;
        const message = typeof raw === "string" ? JSON.parse(raw) : raw;
        if (!message || typeof message !== "object") return;
        if (
          message.type === "NATIVE_CALL_ACCEPT" ||
          message.type === "NATIVE_CALL_REJECT" ||
          message.type === "NATIVE_CALL_RINGING"
        ) {
          // Socket `call:incoming` may never have arrived (app was asleep / killed).
          hydrateIncomingFromNative({
            callId: message.callId,
            media: message.media,
            callerName: message.callerName,
          });
          if (message.type === "NATIVE_CALL_ACCEPT") {
            if (phaseRef.current === "incoming") void acceptCall();
          } else if (message.type === "NATIVE_CALL_REJECT") {
            if (phaseRef.current === "incoming") rejectCall();
          }
          return;
        }
      } catch {
        /* ignore */
      }
    };

    window.addEventListener("message", onMessage);
    document.addEventListener("message", onMessage as EventListener);
    // Cold start from a push: ask the server whether a call is still ringing.
    void syncPendingIncoming();
    return () => {
      window.removeEventListener("message", onMessage);
      document.removeEventListener("message", onMessage as EventListener);
    };
  }, [
    acceptCall,
    enabled,
    hydrateIncomingFromNative,
    rejectCall,
    syncPendingIncoming,
  ]);

  useEffect(() => () => cleanupMedia(), [cleanupMedia]);

  const value = useMemo<CallContextValue>(
    () => ({
      ready: enabled,
      phase,
      media,
      peer,
      selfProfileImage,
      muted,
      cameraOff,
      error,
      localStream,
      remoteStream,
      clearError,
      startCall,
      acceptCall,
      rejectCall,
      hangup,
      toggleMute,
      toggleCamera,
    }),
    [
      enabled,
      phase,
      media,
      peer,
      selfProfileImage,
      muted,
      cameraOff,
      error,
      localStream,
      remoteStream,
      clearError,
      startCall,
      acceptCall,
      rejectCall,
      hangup,
      toggleMute,
      toggleCamera,
    ]
  );

  return (
    <CallContext.Provider value={value}>
      {children}
      <CallPermissionsPrompt role={sessionRole} enabled={enabled} />
      <CallOverlay />
    </CallContext.Provider>
  );
}

export const useCall = (): CallContextValue => {
  const ctx = useContext(CallContext);
  if (!ctx) {
    throw new Error("useCall must be used within CallProvider");
  }
  return ctx;
};

export const useCallOptional = (): CallContextValue | null =>
  useContext(CallContext);
