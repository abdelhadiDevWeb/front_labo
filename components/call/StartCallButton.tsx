"use client";

import { useState } from "react";
import { Loader2, Phone, Video } from "lucide-react";
import { useCallOptional } from "@/contexts/CallContext";
import type { CallMedia } from "@/lib/webrtc";

type Props = {
  peerId: string;
  media?: CallMedia;
  className?: string;
  label?: string;
  disabled?: boolean;
};

export default function StartCallButton({
  peerId,
  media = "video",
  className,
  label,
  disabled,
}: Props) {
  const call = useCallOptional();
  const [loading, setLoading] = useState(false);

  const busy = call ? call.phase !== "idle" : false;
  const notReady = !call?.ready;
  const defaultLabel = media === "audio" ? "Appeler" : "Appel vidéo";

  const handleClick = async () => {
    if (!call || !call.ready || !peerId || loading || busy || disabled) return;
    call.clearError();
    setLoading(true);
    try {
      await call.startCall(peerId, media);
    } finally {
      setLoading(false);
    }
  };

  if (!call) return null;

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={loading || busy || disabled || !peerId || notReady}
      className={
        className ||
        "inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
      }
      title={
        notReady
          ? "Connexion en cours…"
          : busy
            ? "Un appel est déjà en cours"
            : defaultLabel
      }
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : media === "audio" ? (
        <Phone className="h-4 w-4" />
      ) : (
        <Video className="h-4 w-4" />
      )}
      {label || defaultLabel}
    </button>
  );
}
