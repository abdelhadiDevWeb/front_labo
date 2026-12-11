"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Room,
  RoomEvent,
  Track,
  type RemoteTrack,
  type RemoteTrackPublication,
  type RemoteParticipant,
  type LocalTrackPublication,
  type TrackPublication,
  type Participant,
} from "livekit-client";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Loader2,
  Maximize,
  Mic,
  MicOff,
  Minimize,
  PhoneOff,
  Send,
  Trash2,
  Video,
  VideoOff,
} from "lucide-react";
import {
  checkLiveDuration,
  deleteLiveComment,
  endLiveSession,
  getLiveComments,
  postLiveComment,
  uploadLiveRecording,
  type LiveComment,
  type LiveDurationTiming,
  type LiveKitSession,
} from "@/lib/api";
import { getMediaUrl } from "@/lib/media-url";
import {
  emitRealtime,
  emitRealtimeAck,
  subscribeRealtime,
} from "@/lib/realtime";

const DURATION_CHECK_INTERVAL_MS = 15 * 60 * 1000;

type LiveRoomProps = {
  liveId: string;
  topic: string;
  role: "host" | "viewer";
  session: LiveKitSession;
  /** Live cover / supplier image shown when the host camera is off */
  coverImage?: string | null;
  /** Host opted to record this session (MediaRecorder → upload on end). */
  enableRecording?: boolean;
  initialTiming?: LiveDurationTiming | null;
  onEnded?: () => void;
};

const pickRecorderMime = () => {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t)) || "";
};

export default function LiveRoom({
  liveId,
  topic,
  role,
  session,
  coverImage = null,
  enableRecording = false,
  initialTiming = null,
  onEnded,
}: LiveRoomProps) {
  const roomRef = useRef<Room | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const commentsEndRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const endingRef = useRef(false);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingMimeRef = useRef("");
  const stopAndUploadRecordingRef = useRef<() => Promise<void>>(async () => {});

  const coverUrl = coverImage ? getMediaUrl(coverImage) : "";

  const [connecting, setConnecting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  /** For viewers: whether the host currently has a live video track. */
  const [hostVideoOn, setHostVideoOn] = useState(role === "host");
  const [ending, setEnding] = useState(false);
  const [comments, setComments] = useState<LiveComment[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [viewerCount, setViewerCount] = useState(0);
  const [commentsHidden, setCommentsHidden] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [uploadingRecording, setUploadingRecording] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);

  const showCameraOffPlaceholder =
    (role === "host" && !camOn) || (role === "viewer" && !hostVideoOn);
  const [timing, setTiming] = useState<LiveDurationTiming | null>(
    initialTiming
  );
  const [graceSecondsLeft, setGraceSecondsLeft] = useState<number | null>(null);

  const appendComment = useCallback((payload: LiveComment) => {
    if (!payload?.id || payload.liveId !== liveId) return;
    setComments((prev) =>
      prev.some((c) => c.id === payload.id) ? prev : [...prev, payload]
    );
  }, [liveId]);

  const removeComment = useCallback(
    (commentId: string) => {
      if (!commentId) return;
      setComments((prev) => prev.filter((c) => c.id !== commentId));
    },
    []
  );

  const attachRemoteVideo = useCallback((track: RemoteTrack) => {
    if (track.kind !== Track.Kind.Video) return;
    const el = remoteVideoRef.current;
    if (!el) return;
    track.attach(el);
    setHostVideoOn(true);
  }, []);

  const syncHostVideoState = useCallback((room: Room) => {
    let hasLiveVideo = false;
    room.remoteParticipants.forEach((p) => {
      p.trackPublications.forEach((pub) => {
        if (
          pub.kind === Track.Kind.Video &&
          pub.track &&
          !pub.isMuted &&
          pub.isSubscribed
        ) {
          hasLiveVideo = true;
        }
      });
    });
    setHostVideoOn(hasLiveVideo);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
    });
    roomRef.current = room;

    const onTrackSubscribed = (
      track: RemoteTrack,
      _pub: RemoteTrackPublication,
      _participant: RemoteParticipant
    ) => {
      if (track.kind === Track.Kind.Video) attachRemoteVideo(track);
      if (track.kind === Track.Kind.Audio) {
        const audioEl = track.attach();
        audioEl.dataset.livekitAudio = "1";
        document.body.appendChild(audioEl);
      }
    };

    const onTrackUnsubscribed = (track: RemoteTrack) => {
      track.detach().forEach((el) => el.remove());
      if (track.kind === Track.Kind.Video) syncHostVideoState(room);
    };

    const onTrackMuted = (pub: TrackPublication, _participant: Participant) => {
      if (pub.kind === Track.Kind.Video && role === "viewer") {
        syncHostVideoState(room);
      }
    };

    const onTrackUnmuted = (pub: TrackPublication, _participant: Participant) => {
      if (pub.kind === Track.Kind.Video && role === "viewer") {
        if (pub.track) attachRemoteVideo(pub.track as RemoteTrack);
        syncHostVideoState(room);
      }
    };

    const refreshParticipants = () => {
      setViewerCount(Math.max(0, room.numParticipants - 1));
    };

    room.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
    room.on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
    room.on(RoomEvent.TrackMuted, onTrackMuted);
    room.on(RoomEvent.TrackUnmuted, onTrackUnmuted);
    room.on(RoomEvent.ParticipantConnected, refreshParticipants);
    room.on(RoomEvent.ParticipantDisconnected, refreshParticipants);
    room.on(RoomEvent.Disconnected, () => {
      if (!cancelled) setError("Déconnecté de la salle live");
    });

    void (async () => {
      try {
        await room.connect(session.url, session.token);
        if (cancelled) {
          await room.disconnect();
          return;
        }
        refreshParticipants();

        if (role === "host") {
          await room.localParticipant.setCameraEnabled(true);
          await room.localParticipant.setMicrophoneEnabled(true);
          setCamOn(true);
          const camPub = [
            ...room.localParticipant.trackPublications.values(),
          ].find(
            (p) => p.track && p.track.kind === Track.Kind.Video
          ) as LocalTrackPublication | undefined;
          if (camPub?.track && localVideoRef.current) {
            camPub.track.attach(localVideoRef.current);
          }

          if (enableRecording && typeof MediaRecorder !== "undefined") {
            const mime = pickRecorderMime();
            const mixed = new MediaStream();
            room.localParticipant.trackPublications.forEach((pub) => {
              const mst = pub.track?.mediaStreamTrack;
              if (mst && (mst.kind === "video" || mst.kind === "audio")) {
                mixed.addTrack(mst);
              }
            });
            if (mixed.getTracks().length > 0 && mime) {
              try {
                recordedChunksRef.current = [];
                recordingMimeRef.current = mime;
                const recorder = new MediaRecorder(mixed, { mimeType: mime });
                recorder.ondataavailable = (ev) => {
                  if (ev.data && ev.data.size > 0) {
                    recordedChunksRef.current.push(ev.data);
                  }
                };
                mediaRecorderRef.current = recorder;
                recorder.start(2000);
                setIsRecording(true);
              } catch (recErr) {
                console.error("[LiveRoom] MediaRecorder start failed", recErr);
              }
            }
          }
        } else {
          room.remoteParticipants.forEach((p) => {
            p.trackPublications.forEach((pub) => {
              if (pub.track) onTrackSubscribed(pub.track, pub, p);
            });
          });
          syncHostVideoState(room);
        }
        setConnecting(false);
      } catch (err) {
        console.error(err);
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Connexion LiveKit impossible"
          );
          setConnecting(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      try {
        if (mediaRecorderRef.current?.state === "recording") {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      mediaRecorderRef.current = null;
      room.off(RoomEvent.TrackSubscribed, onTrackSubscribed);
      room.off(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
      room.off(RoomEvent.TrackMuted, onTrackMuted);
      room.off(RoomEvent.TrackUnmuted, onTrackUnmuted);
      document
        .querySelectorAll("[data-livekit-audio]")
        .forEach((el) => el.remove());
      void room.disconnect();
      roomRef.current = null;
    };
  }, [
    attachRemoteVideo,
    enableRecording,
    role,
    session.token,
    session.url,
    syncHostVideoState,
  ]);

  useEffect(() => {
    void getLiveComments(liveId).then((result) => {
      if (result.success && result.data?.comments) {
        setComments(result.data.comments);
      }
    });
  }, [liveId]);

  const applyTiming = useCallback(
    (next: LiveDurationTiming | null | undefined) => {
      if (!next) return;
      setTiming(next);
      if (next.status === "ended") {
        void (async () => {
          if (role === "host" && enableRecording && !endingRef.current) {
            endingRef.current = true;
            await stopAndUploadRecordingRef.current();
          }
          await roomRef.current?.disconnect();
          onEndedRef.current?.();
        })();
      }
    },
    [enableRecording, role]
  );

  const runDurationCheck = useCallback(async () => {
    const result = await checkLiveDuration(liveId);
    if (result.success && result.data?.timing) {
      applyTiming(result.data.timing);
    }
  }, [applyTiming, liveId]);

  // Shared authenticated socket — broadcast comments to host + every lab in the live
  useEffect(() => {
    let cancelled = false;

    const finishRoom = () => {
      void (async () => {
        if (role === "host" && enableRecording && !endingRef.current) {
          endingRef.current = true;
          await stopAndUploadRecordingRef.current();
        }
        await roomRef.current?.disconnect();
        onEndedRef.current?.();
      })();
    };

    const joinLiveRoom = () => {
      void emitRealtimeAck<{ ok?: boolean }>("live:watch", { liveId }).then(
        (result) => {
          if (cancelled) return;
          if (!result?.ok) {
            // Retry once shortly after connect race
            window.setTimeout(() => {
              if (!cancelled) {
                void emitRealtime("live:watch", { liveId });
              }
            }, 800);
          }
        }
      );
    };

    const reloadComments = () => {
      void getLiveComments(liveId).then((result) => {
        if (cancelled) return;
        if (result.success && result.data?.comments) {
          setComments(result.data.comments);
        }
      });
    };

    const unsubscribe = subscribeRealtime(
      {
        liveComment: (raw) => {
          appendComment(raw as LiveComment);
        },
        liveCommentDeleted: (raw) => {
          const payload = raw as { liveId?: string; commentId?: string };
          if (payload?.liveId && payload.liveId !== liveId) return;
          if (payload?.commentId) removeComment(payload.commentId);
        },
        liveUpdated: (raw) => {
          const payload = raw as { liveId?: string; event?: string };
          if (payload?.liveId !== liveId) return;
          if (payload.event === "ended" || payload.event === "cancelled") {
            finishRoom();
          }
        },
        liveSessionEnded: (raw) => {
          const payload = raw as { liveId?: string };
          if (payload?.liveId && payload.liveId !== liveId) return;
          finishRoom();
        },
        liveDurationWarning: (raw) => {
          const payload = raw as LiveDurationTiming & { liveId?: string };
          if (payload?.liveId && payload.liveId !== liveId) return;
          applyTiming(payload);
        },
      },
      () => {
        // After reconnect: re-join broadcast room + refetch missed comments
        joinLiveRoom();
        reloadComments();
      }
    );

    joinLiveRoom();

    return () => {
      cancelled = true;
      emitRealtime("live:unwatch", { liveId });
      unsubscribe();
    };
  }, [appendComment, applyTiming, enableRecording, liveId, removeComment, role]);

  // Every 15 min + at the exact abonnement limit moment
  useEffect(() => {
    void runDurationCheck();

    const intervalId = window.setInterval(() => {
      void runDurationCheck();
    }, DURATION_CHECK_INTERVAL_MS);

    const timers: number[] = [];
    if (timing?.startedAt && timing.allowedMinutes > 0 && timing.status === "ok") {
      const limitAt =
        new Date(timing.startedAt).getTime() +
        timing.allowedMinutes * 60_000;
      const delay = limitAt - Date.now();
      if (delay > 0) {
        timers.push(
          window.setTimeout(() => {
            void runDurationCheck();
          }, delay)
        );
      } else {
        void runDurationCheck();
      }
    }

    return () => {
      window.clearInterval(intervalId);
      timers.forEach((id) => window.clearTimeout(id));
    };
    // Re-arm the exact-limit timer when timing baseline changes
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-schedule when limit inputs change
  }, [
    liveId,
    runDurationCheck,
    timing?.startedAt,
    timing?.allowedMinutes,
    timing?.status,
  ]);

  // Countdown during the 1-minute grace window
  useEffect(() => {
    if (!timing?.graceEndsAt || timing.status !== "warning") {
      setGraceSecondsLeft(null);
      return;
    }

    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil((new Date(timing.graceEndsAt!).getTime() - Date.now()) / 1000)
      );
      setGraceSecondsLeft(left);
      if (left <= 0) {
        void runDurationCheck();
      }
    };

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [runDurationCheck, timing?.graceEndsAt, timing?.status]);

  useEffect(() => {
    commentsEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [comments.length, commentsHidden]);

  useEffect(() => {
    const onFsChange = () => {
      const stage = stageRef.current;
      setIsFullscreen(Boolean(stage && document.fullscreenElement === stage));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    const stage = stageRef.current;
    if (!stage) return;
    try {
      if (document.fullscreenElement === stage) {
        await document.exitFullscreen();
      } else {
        await stage.requestFullscreen();
      }
    } catch (err) {
      console.error(err);
      setError("Plein écran indisponible sur cet appareil");
    }
  };

  const toggleMic = async () => {
    const room = roomRef.current;
    if (!room || role !== "host") return;
    const next = !micOn;
    await room.localParticipant.setMicrophoneEnabled(next);
    setMicOn(next);
  };

  const toggleCam = async () => {
    const room = roomRef.current;
    if (!room || role !== "host") return;
    const next = !camOn;
    await room.localParticipant.setCameraEnabled(next);
    setCamOn(next);
    if (next) {
      const camPub = [...room.localParticipant.trackPublications.values()].find(
        (p) => p.track && p.track.kind === Track.Kind.Video
      );
      if (camPub?.track && localVideoRef.current) {
        camPub.track.attach(localVideoRef.current);
      }
    }
  };

  const stopAndUploadRecording = useCallback(async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      setIsRecording(false);
      return;
    }

    const blob = await new Promise<Blob | null>((resolve) => {
      recorder.onstop = () => {
        const chunks = recordedChunksRef.current;
        if (!chunks.length) {
          resolve(null);
          return;
        }
        resolve(
          new Blob(chunks, {
            type: recordingMimeRef.current || "video/webm",
          })
        );
      };
      try {
        recorder.stop();
      } catch {
        resolve(null);
      }
    });

    mediaRecorderRef.current = null;
    setIsRecording(false);
    recordedChunksRef.current = [];

    if (!blob || blob.size < 1024) return;

    setUploadingRecording(true);
    setUploadPercent(0);
    const result = await uploadLiveRecording(
      liveId,
      blob,
      `live-${liveId}.webm`,
      setUploadPercent
    );
    setUploadingRecording(false);
    if (!result.success) {
      setError(
        result.message ||
          "Live terminé, mais l'enregistrement n'a pas pu être envoyé."
      );
    }
  }, [liveId]);

  stopAndUploadRecordingRef.current = stopAndUploadRecording;

  const handleEnd = async () => {
    if (role !== "host" || endingRef.current) return;
    endingRef.current = true;
    setEnding(true);
    if (enableRecording) {
      await stopAndUploadRecording();
    }
    const result = await endLiveSession(liveId);
    setEnding(false);
    endingRef.current = false;
    await roomRef.current?.disconnect();
    if (!result.success) {
      setError(result.message || "Impossible de terminer le live");
      return;
    }
    onEndedRef.current?.();
  };

  const handleSend = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = draft.trim().slice(0, 500);
    if (!text || sending) return;
    setSending(true);
    const result = await postLiveComment(liveId, text);
    setSending(false);
    if (!result.success || !result.data?.comment) {
      setError(result.message || "Envoi du commentaire impossible");
      return;
    }
    setDraft("");
    appendComment(result.data.comment);
  };

  const handleDeleteComment = async (commentId: string) => {
    if (role !== "host" || deletingId) return;
    setDeletingId(commentId);
    const result = await deleteLiveComment(liveId, commentId);
    setDeletingId(null);
    if (!result.success) {
      setError(result.message || "Suppression impossible");
      return;
    }
    removeComment(commentId);
  };

  const commentsPanel = !commentsHidden ? (
    <div
      className={`flex flex-col ${
        isFullscreen
          ? "absolute inset-y-0 right-0 z-20 w-full max-w-sm border-l border-white/10 bg-black/70 backdrop-blur-md"
          : "min-h-[320px] rounded-2xl border border-slate-200 bg-white shadow-sm"
      }`}
    >
      <div
        className={`flex items-center justify-between gap-2 border-b px-4 py-3 ${
          isFullscreen ? "border-white/10 text-white" : "border-slate-100"
        }`}
      >
        <div>
          <h3
            className={`text-sm font-bold ${
              isFullscreen ? "text-white" : "text-slate-900"
            }`}
          >
            Commentaires
          </h3>
          <p
            className={`text-xs ${
              isFullscreen ? "text-white/60" : "text-slate-500"
            }`}
          >
            Temps réel · max 500 caractères
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCommentsHidden(true)}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
            isFullscreen
              ? "bg-white/10 text-white hover:bg-white/20"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
          }`}
        >
          <EyeOff className="h-3.5 w-3.5" />
          Masquer
        </button>
      </div>

      <div
        className={`flex-1 space-y-2 overflow-y-auto px-4 py-3 ${
          isFullscreen ? "max-h-none" : "max-h-[420px]"
        }`}
      >
        {comments.length === 0 ? (
          <p
            className={`text-sm ${
              isFullscreen ? "text-white/50" : "text-slate-400"
            }`}
          >
            Aucun commentaire pour le moment.
          </p>
        ) : (
          comments.map((c) => (
            <div
              key={c.id}
              className={`rounded-xl px-3 py-2 ${
                isFullscreen ? "bg-white/10 text-white" : "bg-slate-50"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p
                  className={`text-xs font-semibold ${
                    isFullscreen ? "text-green-200" : "text-slate-800"
                  }`}
                >
                  {c.firstName} {c.lastName}
                </p>
                {role === "host" ? (
                  <button
                    type="button"
                    onClick={() => void handleDeleteComment(c.id)}
                    disabled={deletingId === c.id}
                    className={`inline-flex shrink-0 items-center justify-center rounded-md p-1 ${
                      isFullscreen
                        ? "text-white/70 hover:bg-white/10 hover:text-red-300"
                        : "text-slate-400 hover:bg-red-50 hover:text-red-600"
                    } disabled:opacity-50`}
                    aria-label="Supprimer le commentaire"
                    title="Supprimer"
                  >
                    {deletingId === c.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                ) : null}
              </div>
              <p
                className={`mt-0.5 break-words text-sm ${
                  isFullscreen ? "text-white/90" : "text-slate-700"
                }`}
              >
                {c.text}
              </p>
            </div>
          ))
        )}
        <div ref={commentsEndRef} />
      </div>

      <form
        onSubmit={(e) => void handleSend(e)}
        className={`flex gap-2 border-t p-3 ${
          isFullscreen ? "border-white/10" : "border-slate-100"
        }`}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value.slice(0, 500))}
          maxLength={500}
          placeholder="Écrire un commentaire…"
          className={`min-w-0 flex-1 rounded-xl px-3 py-2 text-sm outline-none ${
            isFullscreen
              ? "border border-white/20 bg-white/10 text-white placeholder:text-white/40 focus:border-green-400"
              : "border border-slate-200 focus:border-green-500 focus:ring-2 focus:ring-green-100"
          }`}
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-green-700 to-emerald-800 px-3 py-2 text-white hover:from-green-800 hover:to-emerald-900 disabled:opacity-50"
          aria-label="Envoyer"
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </button>
      </form>
    </div>
  ) : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section
        ref={stageRef}
        className={`relative overflow-hidden bg-black shadow-lg ${
          isFullscreen
            ? "h-screen w-screen rounded-none"
            : "rounded-2xl border border-slate-800"
        }`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 text-white">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-green-300">
              {role === "host" ? "Diffusion" : "Spectateur"}
            </p>
            <h2 className="text-sm font-bold sm:text-base">{topic}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {role === "host" && isRecording ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600/90 px-2.5 py-1 text-xs font-semibold">
                <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                REC
              </span>
            ) : null}
            {role === "host" && uploadingRecording ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/90 px-2.5 py-1 text-xs font-semibold">
                <Loader2 className="h-3 w-3 animate-spin" />
                Envoi {uploadPercent}%
              </span>
            ) : null}
            <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium">
              {viewerCount} spectateur{viewerCount === 1 ? "" : "s"}
            </span>
            {commentsHidden ? (
              <button
                type="button"
                onClick={() => setCommentsHidden(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
              >
                <Eye className="h-3.5 w-3.5" />
                Commentaires
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
            >
              {isFullscreen ? (
                <Minimize className="h-3.5 w-3.5" />
              ) : (
                <Maximize className="h-3.5 w-3.5" />
              )}
              {isFullscreen ? "Quitter" : "Plein écran"}
            </button>
          </div>
        </div>

        <div
          className={`relative bg-slate-950 ${
            isFullscreen ? "h-[calc(100%-7.5rem)]" : "aspect-video"
          }`}
        >
          {connecting ? (
            <div className="absolute inset-0 z-10 flex items-center justify-center text-white">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
          ) : null}
          {role === "host" ? (
            <video
              ref={localVideoRef}
              className={`h-full w-full object-contain transition-opacity ${
                showCameraOffPlaceholder ? "opacity-0" : "opacity-100"
              }`}
              autoPlay
              playsInline
              muted
            />
          ) : (
            <video
              ref={remoteVideoRef}
              className={`h-full w-full object-contain transition-opacity ${
                showCameraOffPlaceholder ? "opacity-0" : "opacity-100"
              }`}
              autoPlay
              playsInline
            />
          )}

          {showCameraOffPlaceholder && !connecting ? (
            <div className="absolute inset-0 z-[5] flex flex-col items-center justify-center gap-3 bg-gradient-to-b from-slate-900 via-slate-950 to-black px-6">
              {coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverUrl}
                  alt={topic}
                  className="h-40 w-40 rounded-full object-cover shadow-2xl ring-4 ring-white/15 sm:h-52 sm:w-52"
                />
              ) : (
                <div className="flex h-40 w-40 items-center justify-center rounded-full bg-white/10 ring-4 ring-white/15 sm:h-52 sm:w-52">
                  <VideoOff className="h-12 w-12 text-white/70 sm:h-16 sm:w-16" />
                </div>
              )}
              <p className="text-center text-sm font-medium text-white/80">
                Caméra désactivée
              </p>
            </div>
          ) : null}

          {isFullscreen ? commentsPanel : null}
        </div>

        {timing?.status === "warning" ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-amber-400/40 bg-amber-500/90 px-4 py-3 text-sm font-semibold text-amber-950">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <p className="min-w-0 flex-1">
              {timing.message ||
                "Durée d'abonnement atteinte. 1 minute pour terminer."}
              {graceSecondsLeft != null ? (
                <span className="ml-2 tabular-nums">
                  ({graceSecondsLeft}s)
                </span>
              ) : null}
            </p>
            {role === "host" ? (
              <button
                type="button"
                onClick={() => void handleEnd()}
                disabled={ending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-950 px-3 py-1.5 text-xs font-bold text-amber-50 hover:bg-black disabled:opacity-60"
              >
                {ending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PhoneOff className="h-3.5 w-3.5" />
                )}
                Terminer maintenant
              </button>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <div className="border-t border-red-500/30 bg-red-950/60 px-4 py-2 text-sm text-red-100">
            {error}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 px-4 py-3">
          {role === "host" ? (
            <>
              <button
                type="button"
                onClick={() => void toggleMic()}
                className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/20"
              >
                {micOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                Micro
              </button>
              <button
                type="button"
                onClick={() => void toggleCam()}
                className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/20"
              >
                {camOn ? (
                  <Video className="h-4 w-4" />
                ) : (
                  <VideoOff className="h-4 w-4" />
                )}
                Caméra
              </button>
              <button
                type="button"
                onClick={() => void handleEnd()}
                disabled={ending}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {ending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PhoneOff className="h-4 w-4" />
                )}
                Terminer
              </button>
            </>
          ) : null}
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="ml-auto inline-flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/20"
          >
            {isFullscreen ? (
              <Minimize className="h-4 w-4" />
            ) : (
              <Maximize className="h-4 w-4" />
            )}
            {isFullscreen ? "Quitter le plein écran" : "Plein écran"}
          </button>
        </div>
      </section>

      {!isFullscreen ? commentsPanel : null}
    </div>
  );
}
