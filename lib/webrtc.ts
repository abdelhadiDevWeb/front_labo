import type { IceConfig } from "@/lib/call-api";

export type CallMedia = "audio" | "video";

const audioConstraints: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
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
    return await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: {
        facingMode: "user",
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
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

  let remoteStream: MediaStream | null = null;
  pc.ontrack = (event) => {
    const incoming = event.streams[0];
    if (incoming) {
      remoteStream = incoming;
      handlers.onTrack(incoming);
      return;
    }
    if (!remoteStream) remoteStream = new MediaStream();
    if (!remoteStream.getTracks().some((t) => t.id === event.track.id)) {
      remoteStream.addTrack(event.track);
    }
    handlers.onTrack(remoteStream);
  };

  pc.onconnectionstatechange = () => {
    handlers.onConnectionStateChange?.(pc.connectionState);
  };

  return pc;
};

export const attachLocalTracks = (pc: RTCPeerConnection, stream: MediaStream) => {
  for (const track of stream.getTracks()) {
    pc.addTrack(track, stream);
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
