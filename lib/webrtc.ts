import type { IceConfig } from "@/lib/call-api";

export type CallMedia = "audio" | "video";

const audioConstraints: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

/** Keep encode cost low so laptop/WebView calls stay responsive. */
const videoConstraints: MediaTrackConstraints = {
  facingMode: "user",
  width: { ideal: 640, max: 960 },
  height: { ideal: 480, max: 720 },
  frameRate: { ideal: 24, max: 30 },
};

/**
 * Asks the browser for mic/camera (native permission popup).
 * Falls back to audio-only if video is unavailable.
 */
export const getMediaStream = async (media: CallMedia): Promise<MediaStream> => {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new DOMException("getUserMedia unsupported", "NotSupportedError");
  }

  if (media === "audio") {
    return navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: false,
    });
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: videoConstraints,
    });
    for (const track of stream.getVideoTracks()) {
      try {
        track.contentHint = "motion";
      } catch {
        /* ignore */
      }
    }
    for (const track of stream.getAudioTracks()) {
      try {
        track.contentHint = "speech";
        track.enabled = true;
      } catch {
        /* ignore */
      }
    }
    return stream;
  } catch (err) {
    // Camera missing/busy — still allow a voice call.
    if (err instanceof DOMException && err.name === "NotAllowedError") {
      throw err;
    }
    return navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: false,
    });
  }
};

export const createPeerConnection = (
  ice: IceConfig,
  handlers: {
    onIceCandidate: (candidate: RTCIceCandidate) => void;
    onTrack: (stream: MediaStream) => void;
    onConnectionStateChange?: (state: RTCPeerConnectionState) => void;
  }
): RTCPeerConnection => {
  const pc = new RTCPeerConnection({
    iceServers: ice.iceServers,
    iceTransportPolicy: ice.iceTransportPolicy,
    bundlePolicy: "max-bundle",
    rtcpMuxPolicy: "require",
  });

  pc.onicecandidate = (event) => {
    if (event.candidate) handlers.onIceCandidate(event.candidate);
  };

  // Always merge into one stream so audio+video stay together across browsers.
  const remoteStream = new MediaStream();
  pc.ontrack = (event) => {
    const track = event.track;
    if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
      remoteStream.addTrack(track);
    }
    track.onunmute = () => handlers.onTrack(remoteStream);
    handlers.onTrack(remoteStream);
  };

  pc.onconnectionstatechange = () => {
    handlers.onConnectionStateChange?.(pc.connectionState);
  };

  return pc;
};

export const hasLiveTrack = (
  stream: MediaStream | null | undefined,
  kind: "audio" | "video"
): boolean =>
  Boolean(stream?.getTracks().some((t) => t.kind === kind && t.readyState === "live"));

/**
 * Attach live local tracks to the connection. Ended tracks are skipped, and
 * existing senders always get their track replaced so a stale (ended) track
 * from an earlier stream can never stay on the connection.
 */
export const attachLocalTracks = (pc: RTCPeerConnection, stream: MediaStream) => {
  for (const track of stream.getTracks()) {
    if (track.readyState !== "live") continue;
    track.enabled = true;
    const existing = pc.getSenders().find((s) => s.track?.kind === track.kind);
    if (existing) {
      existing.replaceTrack(track).catch(() => {
        /* ignore */
      });
    } else {
      pc.addTrack(track, stream);
    }
  }
};

export const stopMediaStream = (stream: MediaStream | null | undefined) => {
  stream?.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      /* ignore */
    }
  });
};

export const setTrackEnabled = (
  stream: MediaStream | null | undefined,
  kind: "audio" | "video",
  enabled: boolean
) => {
  stream?.getTracks().forEach((track) => {
    if (track.kind === kind) track.enabled = enabled;
  });
};

/** Ensure a media element actually starts (autoplay policies / late tracks). */
export const playMediaElement = async (
  el: HTMLMediaElement | null | undefined
): Promise<void> => {
  if (!el) return;
  try {
    await el.play();
  } catch {
    /* autoplay may still be blocked until a user gesture */
  }
};
