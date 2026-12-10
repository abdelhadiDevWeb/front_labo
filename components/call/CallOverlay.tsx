"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  X,
} from "lucide-react";
import { useCall } from "@/contexts/CallContext";
import { playMediaElement } from "@/lib/webrtc";

const phaseLabel = (phase: string, peerName: string) => {
  switch (phase) {
    case "outgoing":
      return `Appel vers ${peerName}…`;
    case "incoming":
      return `${peerName} vous appelle`;
    case "connecting":
      return "Connexion…";
    case "connected":
      return peerName;
    default:
      return "";
  }
};

/** Soft ringtone while waiting (no asset files). */
const useCallRingtone = (active: boolean) => {
  useEffect(() => {
    if (!active || typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const beep = () => {
      if (stopped) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.4);
      timer = setTimeout(beep, 1800);
    };

    void ctx.resume().then(beep).catch(() => undefined);

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      void ctx.close().catch(() => undefined);
    };
  }, [active]);
};

export default function CallOverlay() {
  const {
    phase,
    media,
    peer,
    muted,
    cameraOff,
    error,
    localStream,
    remoteStream,
    clearError,
    acceptCall,
    rejectCall,
    hangup,
    toggleMute,
    toggleCamera,
  } = useCall();

  const [mounted, setMounted] = useState(false);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);

  const visible = phase !== "idle";
  const peerName = peer?.name || "Correspondant";
  const showVideo = media === "video";
  const ringing = phase === "outgoing" || phase === "incoming";
  const inCall =
    phase === "outgoing" ||
    phase === "connecting" ||
    phase === "connected";
  const accent =
    peer?.role === "supplier"
      ? "from-green-700 to-emerald-800"
      : "from-blue-600 to-cyan-600";

  useCallRingtone(ringing);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    el.srcObject = localStream;
    el.muted = true;
    void playMediaElement(el);
  }, [localStream, cameraOff, visible]);

  // Always route remote AUDIO through <audio>. Mute remote <video> so browsers
  // don't drop sound under autoplay rules (common "I can't hear them" bug).
  useEffect(() => {
    const video = remoteVideoRef.current;
    const audio = remoteAudioRef.current;

    if (audio) {
      audio.srcObject = remoteStream;
      audio.muted = false;
      audio.volume = 1;
      void playMediaElement(audio);
    }

    if (video) {
      if (showVideo && remoteStream) {
        video.srcObject = remoteStream;
        video.muted = true; // audio comes from <audio>
        void playMediaElement(video);
      } else {
        video.srcObject = null;
      }
    }
  }, [remoteStream, showVideo, phase]);

  // After Accept / any user gesture, force remote playback again.
  useEffect(() => {
    if (phase !== "connecting" && phase !== "connected") return;
    void playMediaElement(remoteAudioRef.current);
    void playMediaElement(remoteVideoRef.current);
  }, [phase]);

  if (!mounted) return null;

  if (!visible && !error) return null;

  if (!visible && error) {
    return createPortal(
      <button
        type="button"
        onClick={clearError}
        className="fixed bottom-24 left-1/2 z-[2147483000] w-[min(92vw,24rem)] -translate-x-1/2 rounded-2xl border border-red-200 bg-white px-4 py-3 text-left text-sm text-red-700 shadow-2xl"
      >
        {error}
      </button>,
      document.body
    );
  }

  return createPortal(
    <div className="fixed inset-0 z-[2147483000] flex items-end justify-center bg-slate-950/55 p-3 sm:items-center sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Appel"
        className="relative flex max-h-[min(92dvh,880px)] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl pointer-events-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative z-20 flex items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold sm:text-base">
              {phaseLabel(phase, peerName)}
            </p>
            <p className="text-xs text-slate-500">
              {media === "video" ? "Appel vidéo" : "Appel audio"} · Dz Labmarket
            </p>
          </div>
          {phase !== "incoming" && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                hangup();
              }}
              className="rounded-full p-2.5 text-slate-500 hover:bg-slate-100"
              aria-label="Fermer"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <div className="relative z-10 min-h-[240px] flex-1 bg-slate-100 sm:min-h-[340px]">
          {showVideo ? (
            <>
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                muted
                className={`h-full w-full object-cover ${
                  remoteStream ? "opacity-100" : "opacity-0"
                }`}
              />
              {!remoteStream && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-gradient-to-b from-slate-50 to-slate-200">
                  <div
                    className={`relative flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br ${accent} text-3xl font-bold text-white shadow-lg`}
                  >
                    {peerName.slice(0, 1).toUpperCase()}
                    {(phase === "outgoing" || phase === "incoming") && (
                      <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/25" />
                    )}
                  </div>
                  <p className="text-sm text-slate-600">
                    {phase === "incoming"
                      ? "Appel entrant…"
                      : phase === "outgoing"
                        ? "Sonnerie…"
                        : "Établissement de la connexion…"}
                  </p>
                </div>
              )}
              {localStream && !cameraOff && (
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="pointer-events-none absolute bottom-4 right-4 h-28 w-20 rounded-2xl border-2 border-white object-cover shadow-xl sm:h-36 sm:w-28"
                />
              )}
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-5 bg-gradient-to-b from-slate-50 to-slate-200">
              <div
                className={`relative flex h-28 w-28 items-center justify-center rounded-full bg-gradient-to-br ${accent} text-4xl font-bold text-white shadow-lg`}
              >
                {peerName.slice(0, 1).toUpperCase()}
                {(phase === "outgoing" || phase === "incoming") && (
                  <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/25" />
                )}
              </div>
              <p className="text-lg font-semibold text-slate-900">{peerName}</p>
              <p className="text-sm text-slate-500">{phaseLabel(phase, peerName)}</p>
            </div>
          )}
          {/* Critical: remote sound always plays here (video element stays muted). */}
          <audio
            ref={remoteAudioRef}
            autoPlay
            playsInline
            className="hidden"
          />
        </div>

        <div className="relative z-30 flex flex-col items-center gap-4 border-t border-slate-100 bg-white px-4 py-5 sm:px-6">
          {error && (
            <p className="w-full rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-center text-sm text-red-700">
              {error}
            </p>
          )}

          {phase === "incoming" ? (
            <div className="flex items-center gap-6">
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  rejectCall();
                }}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition hover:bg-red-500"
                aria-label="Refuser"
              >
                <PhoneOff className="h-6 w-6" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  void acceptCall();
                }}
                className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg transition hover:bg-emerald-400"
                aria-label="Accepter"
              >
                <Phone className="h-7 w-7" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3 sm:gap-5">
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  toggleMute();
                }}
                disabled={!inCall}
                className={`flex h-12 w-12 items-center justify-center rounded-full border transition disabled:opacity-40 ${
                  muted
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
                aria-label={muted ? "Activer le micro" : "Couper le micro"}
              >
                {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>

              {media === "video" && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleCamera();
                  }}
                  disabled={!inCall}
                  className={`flex h-12 w-12 items-center justify-center rounded-full border transition disabled:opacity-40 ${
                    cameraOff
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                  aria-label={cameraOff ? "Activer la caméra" : "Couper la caméra"}
                >
                  {cameraOff ? (
                    <VideoOff className="h-5 w-5" />
                  ) : (
                    <Video className="h-5 w-5" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  hangup();
                }}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition hover:bg-red-500"
                aria-label="Raccrocher"
              >
                <PhoneOff className="h-6 w-6" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
