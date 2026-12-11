"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarClock,
  Clock,
  Loader2,
  Radio,
  Users,
  Video,
} from "lucide-react";
import {
  apiFetch,
  listMyLivePublications,
  type LivePublication,
} from "@/lib/api";
import { getMediaUrl } from "@/lib/media-url";

function formatWhen(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function statusLabel(status: LivePublication["status"]) {
  switch (status) {
    case "live":
      return { text: "En direct", className: "bg-green-100 text-green-800" };
    case "scheduled":
      return { text: "Planifié", className: "bg-amber-50 text-amber-800" };
    case "ended":
      return { text: "Terminé", className: "bg-slate-100 text-slate-700" };
    case "cancelled":
      return { text: "Annulé", className: "bg-red-50 text-red-700" };
    default:
      return { text: status, className: "bg-gray-100 text-gray-700" };
  }
}

function ProtectedRecording({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    const load = async () => {
      const media = getMediaUrl(path);
      if (!media) {
        setError(true);
        return;
      }
      try {
        const response = await apiFetch(media, { method: "GET", cache: "no-store" });
        if (!response.ok) throw new Error("fail");
        const blob = await response.blob();
        if (cancelled) return;
        const mime =
          blob.type && blob.type !== "application/octet-stream"
            ? blob.type
            : path.toLowerCase().endsWith(".mp4")
              ? "video/mp4"
              : "video/webm";
        objectUrl = URL.createObjectURL(new Blob([blob], { type: mime }));
        setUrl(objectUrl);
      } catch {
        if (!cancelled) setError(true);
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  if (error) {
    return (
      <p className="rounded-xl bg-red-50 px-3 py-4 text-center text-sm text-red-700">
        Impossible de charger l&apos;enregistrement
      </p>
    );
  }
  if (!url) {
    return (
      <div className="flex min-h-[180px] items-center justify-center rounded-xl bg-slate-100">
        <Loader2 className="h-6 w-6 animate-spin text-green-600" />
      </div>
    );
  }
  return (
    <video
      src={url}
      controls
      playsInline
      className="max-h-[360px] w-full rounded-xl bg-black"
    />
  );
}

export default function AllLivesHistoryPage() {
  const [lives, setLives] = useState<LivePublication[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await listMyLivePublications();
    if (result.success && result.data?.lives) {
      setLives(result.data.lives);
    } else {
      setError(result.message || "Impossible de charger les lives");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sorted = useMemo(
    () =>
      [...lives].sort(
        (a, b) =>
          new Date(b.startedAt || b.startAt || b.createdAt).getTime() -
          new Date(a.startedAt || a.startAt || a.createdAt).getTime()
      ),
    [lives]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/dashboard-supplier/live"
            className="mb-2 inline-flex items-center gap-1.5 text-sm font-semibold text-gray-600 hover:text-gray-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Tableau de bord
          </Link>
          <h1 className="text-2xl font-bold text-gray-900">Tous les lives</h1>
          <p className="mt-1 text-sm text-gray-500">
            Historique de vos sessions, détails et enregistrements
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-green-600" />
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-6 text-sm text-red-700">
          {error}
        </div>
      ) : sorted.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white px-4 py-16 text-center">
          <Video className="mx-auto h-10 w-10 text-gray-300" />
          <p className="mt-3 text-sm text-gray-600">Aucun live pour le moment.</p>
          <Link
            href="/dashboard-supplier/live/create"
            className="mt-4 inline-flex text-sm font-semibold text-green-700 hover:text-green-800"
          >
            Publier un live
          </Link>
        </div>
      ) : (
        <ul className="space-y-4">
          {sorted.map((live) => {
            const badge = statusLabel(live.status);
            const open = openId === live.id;
            const imageUrl = live.image ? getMediaUrl(live.image) : "";
            return (
              <li
                key={live.id}
                className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : live.id)}
                  className="flex w-full flex-col gap-3 p-4 text-left sm:flex-row sm:items-center sm:p-5"
                >
                  <div className="h-24 w-full shrink-0 overflow-hidden rounded-xl bg-gray-100 sm:h-20 sm:w-32">
                    {imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={imageUrl}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center bg-gradient-to-br from-green-50 to-emerald-100">
                        <Video className="h-7 w-7 text-green-600/70" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-gray-900">{live.topic}</p>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                      >
                        {badge.text}
                      </span>
                      {live.recording ? (
                        <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                          Enregistré
                        </span>
                      ) : live.recordRequested ? (
                        <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                          Enregistrement demandé
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-3 text-xs text-gray-600">
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3.5 w-3.5" />
                        Planifié&nbsp;: {formatWhen(live.startAt)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {live.duration} min
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5" />
                        {live.registeredCount ?? live.current_number?.length ?? 0}{" "}
                        labo(s)
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-green-700">
                    {open ? "Masquer" : "Détails"}
                  </span>
                </button>

                {open ? (
                  <div className="space-y-4 border-t border-gray-100 bg-slate-50/70 px-4 py-4 sm:px-5">
                    {live.description ? (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Description
                        </p>
                        <p className="mt-1 text-sm text-gray-800">
                          {live.description}
                        </p>
                      </div>
                    ) : null}
                    {live.aboutTalk ? (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Sujet abordé
                        </p>
                        <p className="mt-1 text-sm text-gray-800">
                          {live.aboutTalk}
                        </p>
                      </div>
                    ) : null}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-gray-100 bg-white px-3 py-2.5 text-sm">
                        <p className="text-xs text-gray-500">Démarré</p>
                        <p className="font-medium text-gray-900">
                          {formatWhen(live.startedAt)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-gray-100 bg-white px-3 py-2.5 text-sm">
                        <p className="text-xs text-gray-500">Terminé</p>
                        <p className="font-medium text-gray-900">
                          {formatWhen(live.endedAt)}
                        </p>
                      </div>
                    </div>
                    {live.recording ? (
                      <div>
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Enregistrement
                        </p>
                        <ProtectedRecording path={live.recording} />
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500">
                        Aucun enregistrement pour ce live.
                      </p>
                    )}
                    {live.status === "live" || live.status === "scheduled" ? (
                      <Link
                        href={
                          live.status === "live"
                            ? `/dashboard-supplier/live/${live.id}/room`
                            : `/dashboard-supplier/live`
                        }
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-green-700 hover:text-green-800"
                      >
                        <Radio className="h-4 w-4" />
                        {live.status === "live"
                          ? "Rejoindre le live"
                          : "Retour au tableau de bord"}
                      </Link>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
