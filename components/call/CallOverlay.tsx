"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  User,
  Video,
  VideoOff,
} from "lucide-react";
import { useCall } from "@/contexts/CallContext";
import { getMediaUrl } from "@/lib/media-url";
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
      return "En appel";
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

type AvatarProps = {
  name: string;
  imagePath?: string | null;
  size?: "sm" | "md" | "lg";
  className?: string;
};

/** Profile photo when available, otherwise a user icon (not just an initial). */
function CallAvatar({ name, imagePath, size = "lg", className = "" }: AvatarProps) {
  const [broken, setBroken] = useState(false);
  const src = useMemo(() => {
    if (!imagePath || broken) return null;
    return getMediaUrl(imagePath) || null;
  }, [imagePath, broken]);

  useEffect(() => {
    setBroken(false);
  }, [imagePath]);

  const box =
    size === "sm"
      ? "h-14 w-14"
      : size === "md"
        ? "h-24 w-24"
        : "h-28 w-28";
  const icon =
    size === "sm" ? "h-6 w-6" : size === "md" ? "h-10 w-10" : "h-12 w-12";

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-800 ring-1 ring-white/15 ${box} ${className}`}
      aria-hidden
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        <User className={`${icon} text-zinc-300`} strokeWidth={1.5} />
      )}
      <span className="sr-only">{name}</span>
    </div>
  );
}

/** True when the remote peer is not sending usable camera frames. */
function useRemoteCameraOff(stream: MediaStream | null, videoCall: boolean) {
  const [off, setOff] = useState(true);

  useEffect(() => {
    if (!videoCall) {
      setOff(true);
      return;
    }
    if (!stream) {
      setOff(true);
      return;
    }

    const read = () => {
      const tracks = stream.getVideoTracks();
      if (tracks.length === 0) {
        setOff(true);
        return;
      }
      const live = tracks.some(
        (t) => t.readyState === "live" && t.enabled && !t.muted
      );
      setOff(!live);
    };

    read();
    const tracks = stream.getVideoTracks();
    const onChange = () => read();
    for (const t of tracks) {
      t.addEventListener("mute", onChange);
      t.addEventListener("unmute", onChange);
      t.addEventListener("ended", onChange);
    }
    stream.addEventListener("addtrack", onChange);
    stream.addEventListener("removetrack", onChange);
    const poll = window.setInterval(read, 800);

    return () => {
      window.clearInterval(poll);
      for (const t of tracks) {
        t.removeEventListener("mute", onChange);
        t.removeEventListener("unmute", onChange);
        t.removeEventListener("ended", onChange);
      }
      stream.removeEventListener("addtrack", onChange);
      stream.removeEventListener("removetrack", onChange);
    };
  }, [stream, videoCall]);

  return off;
}

export default function CallOverlay() {
  const {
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
  const remoteCameraOff = useRemoteCameraOff(remoteStream, showVideo);
  const showRemoteAvatar =
    showVideo &&
    (phase === "incoming" ||
      phase === "outgoing" ||
      phase === "connecting" ||
      remoteCameraOff ||
      !remoteStream);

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
      if (showVideo && remoteStream && !remoteCameraOff) {
        video.srcObject = remoteStream;
        video.muted = true; // audio comes from <audio>
        void playMediaElement(video);
      } else {
        video.srcObject = null;
      }
    }
  }, [remoteStream, showVideo, phase, remoteCameraOff]);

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
        className="fixed bottom-24 left-1/2 z-[2147483000] w-[min(92vw,22rem)] -translate-x-1/2 rounded-2xl border border-red-200/80 bg-white px-4 py-3 text-left text-sm text-red-700 shadow-xl"
      >
        {error}
      </button>,
      document.body
    );
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[2147483000] flex flex-col bg-zinc-950 text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Appel"
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        {showVideo ? (
          <div className="absolute inset-0 bg-zinc-900">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              muted
              className={`h-full w-full object-cover transition-opacity ${
                remoteStream && !remoteCameraOff ? "opacity-100" : "opacity-0"
              }`}
            />
            {showRemoteAvatar && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-zinc-950">
                <CallAvatar
                  name={peerName}
                  imagePath={peer?.profileImage}
                  size="lg"
                />
                <div className="space-y-1 px-6 text-center">
                  <p className="text-lg font-medium text-white">{peerName}</p>
                  <p className="text-sm text-zinc-400">
                    {phase === "incoming"
                      ? "Appel entrant…"
                      : phase === "outgoing"
                        ? "Sonnerie…"
                        : phase === "connecting"
                          ? "Connexion…"
                          : "Caméra désactivée"}
                  </p>
                </div>
              </div>
            )}
            {/* Local PiP: live video, or avatar / user icon when camera is off */}
            {inCall && (
              <div className="pointer-events-none absolute bottom-28 right-4 overflow-hidden rounded-xl ring-1 ring-white/20 sm:bottom-32">
                {localStream && !cameraOff ? (
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className="h-28 w-20 object-cover sm:h-36 sm:w-28"
                  />
                ) : (
                  <div className="flex h-28 w-20 flex-col items-center justify-center gap-1 bg-zinc-800 sm:h-36 sm:w-28">
                    <CallAvatar
                      name="Vous"
                      imagePath={selfProfileImage}
                      size="sm"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-zinc-950">
            <CallAvatar
              name={peerName}
              imagePath={peer?.profileImage}
              size="lg"
            />
            <div className="space-y-1 text-center px-6">
              <p className="text-xl font-medium tracking-tight text-white">
                {peerName}
              </p>
              <p className="text-sm text-zinc-400">
                {phaseLabel(phase, peerName)}
              </p>
            </div>
          </div>
        )}

        {/* Critical: remote sound always plays here (video element stays muted). */}
        <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

        <div className="relative z-10 flex items-start justify-between px-5 pt-[max(1.25rem,env(safe-area-inset-top))]">
          <div className="min-w-0">
            {showVideo && (
              <>
                <p className="truncate text-base font-medium text-white drop-shadow">
                  {peerName}
                </p>
                <p className="text-xs text-white/70">
                  {phaseLabel(phase, peerName)} ·{" "}
                  {media === "video" ? "Vidéo" : "Audio"}
                </p>
              </>
            )}
            {!showVideo && (
              <p className="text-xs text-zinc-500">Appel audio</p>
            )}
          </div>
        </div>
      </div>

      <div className="relative z-20 flex flex-col items-center gap-4 bg-gradient-to-t from-black/80 via-black/50 to-transparent px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-8">
        {error && (
          <p className="w-full max-w-md rounded-xl border border-red-400/30 bg-red-950/70 px-3 py-2 text-center text-sm text-red-100">
            {error}
          </p>
        )}

        {phase === "incoming" ? (
          <div className="flex items-center gap-10">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                rejectCall();
              }}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-red-500 text-white transition hover:bg-red-400"
              aria-label="Refuser"
            >
              <PhoneOff className="h-7 w-7" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void acceptCall();
              }}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white transition hover:bg-emerald-400"
              aria-label="Accepter"
            >
              <Phone className="h-7 w-7" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-4 sm:gap-6">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                toggleMute();
              }}
              disabled={!inCall}
              className={`flex h-12 w-12 items-center justify-center rounded-full transition disabled:opacity-40 ${
                muted
                  ? "bg-white text-zinc-900"
                  : "bg-white/15 text-white hover:bg-white/25"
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
                className={`flex h-12 w-12 items-center justify-center rounded-full transition disabled:opacity-40 ${
                  cameraOff
                    ? "bg-white text-zinc-900"
                    : "bg-white/15 text-white hover:bg-white/25"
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
              className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500 text-white transition hover:bg-red-400"
              aria-label="Raccrocher"
            >
              <PhoneOff className="h-6 w-6" />
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
