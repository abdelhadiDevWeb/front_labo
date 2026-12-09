"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarClock,
  Clock,
  ImagePlus,
  Loader2,
  Save,
  Video,
  X,
} from "lucide-react";
import {
  getLiveDashboard,
  getMyLiveById,
  updateLivePublication,
  type LiveDashboardData,
} from "@/lib/api";
import { getMediaUrl } from "@/lib/media-url";

const toLocalInputValue = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
};

export default function EditLivePublicationPage() {
  const router = useRouter();
  const params = useParams();
  const liveId = String(params?.id || "");

  const [dash, setDash] = useState<LiveDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const [topic, setTopic] = useState("");
  const [duration, setDuration] = useState("");
  const [description, setDescription] = useState("");
  const [aboutTalk, setAboutTalk] = useState("");
  const [startAt, setStartAt] = useState("");
  const [existingImage, setExistingImage] = useState<string>("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [registrantCount, setRegistrantCount] = useState(0);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (imagePreview?.startsWith("blob:")) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      const [dashResult, liveResult] = await Promise.all([
        getLiveDashboard(),
        getMyLiveById(liveId),
      ]);
      if (cancelled) return;

      if (dashResult.success && dashResult.data) setDash(dashResult.data);

      if (!liveResult.success || !liveResult.data?.live) {
        setError(liveResult.message || "Live introuvable");
        setLoading(false);
        return;
      }

      const live = liveResult.data.live;
      setTopic(live.topic || "");
      setDuration(String(live.duration || ""));
      setDescription(live.description || "");
      setAboutTalk(live.aboutTalk || "");
      setStartAt(toLocalInputValue(live.startAt));
      setExistingImage(live.image || "");
      setRegistrantCount(
        live.registeredCount ?? live.current_number?.length ?? 0
      );
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [liveId]);

  const maxDuration = dash?.subscription?.liveDurationMinutes ?? null;

  const minSchedule = useMemo(() => {
    const d = new Date(Date.now() + 5 * 60_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  }, []);

  const previewSrc =
    imagePreview ||
    (!removeImage && existingImage ? getMediaUrl(existingImage) : "");

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const cleanTopic = topic.trim();
    const durationNum = Number(duration);

    if (cleanTopic.length < 3) {
      setError("Le sujet doit contenir au moins 3 caractères.");
      return;
    }
    if (!Number.isFinite(durationNum) || durationNum < 1) {
      setError("Indiquez une durée valide en minutes.");
      return;
    }
    if (maxDuration != null && durationNum > maxDuration) {
      setError(
        `La durée ne peut pas dépasser ${maxDuration} minutes (limite de votre abonnement).`
      );
      return;
    }
    if (!startAt) {
      setError("Choisissez la date de début du live.");
      return;
    }
    const when = new Date(startAt);
    if (Number.isNaN(when.getTime())) {
      setError("Date de début invalide.");
      return;
    }
    if (imageFile && imageFile.size > 8 * 1024 * 1024) {
      setError("L'image ne doit pas dépasser 8 Mo.");
      return;
    }

    setSaving(true);
    const result = await updateLivePublication(liveId, {
      topic: cleanTopic,
      duration: Math.floor(durationNum),
      description: description.trim(),
      aboutTalk: aboutTalk.trim(),
      startAt: when.toISOString(),
      image: imageFile,
      removeImage: removeImage && !imageFile,
    });
    setSaving(false);

    if (!result.success || !result.data) {
      setError(result.message || "Échec de la mise à jour");
      return;
    }

    const notified = result.data.notifiedCount || 0;
    setSuccess(
      notified > 0
        ? `Live mis à jour. ${notified} laboratoire(s) inscrit(s) notifié(s).`
        : "Live mis à jour."
    );

    window.setTimeout(() => {
      router.push("/dashboard-supplier/live");
    }, 1000);
  };

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-green-600" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/dashboard-supplier/live"
          className="inline-flex items-center gap-2 text-sm font-semibold text-gray-600 hover:text-gray-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Tableau de bord
        </Link>
      </div>

      <div className="rounded-2xl border border-green-100 bg-gradient-to-br from-green-50 via-white to-emerald-50 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-green-600 text-white shadow-sm">
            <Video className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-bold text-gray-900 sm:text-2xl">
              Modifier le live
            </h1>
            <p className="mt-1 text-sm text-gray-600">
              Les {registrantCount} laboratoire(s) inscrit(s) seront notifiés
              automatiquement après l&apos;enregistrement.
            </p>
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6"
      >
        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}
        {success ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {success}
          </div>
        ) : null}

        <div>
          <label
            htmlFor="live-topic"
            className="mb-1.5 block text-sm font-semibold text-gray-800"
          >
            Sujet (topic) <span className="text-red-500">*</span>
          </label>
          <input
            id="live-topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            maxLength={200}
            required
            className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-green-500 focus:ring-2 focus:ring-green-100"
          />
        </div>

        <div>
          <label
            htmlFor="live-duration"
            className="mb-1.5 block text-sm font-semibold text-gray-800"
          >
            Durée (minutes) <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <Clock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              id="live-duration"
              type="number"
              min={1}
              max={maxDuration ?? undefined}
              step={1}
              required
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="w-full rounded-xl border border-gray-200 py-3 pl-10 pr-4 text-sm outline-none focus:border-green-500 focus:ring-2 focus:ring-green-100"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-semibold text-gray-800">
            Image du live
          </label>
          <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4">
            {previewSrc ? (
              <div className="relative overflow-hidden rounded-lg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewSrc}
                  alt="Aperçu du live"
                  className="h-48 w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (imagePreview?.startsWith("blob:")) {
                      URL.revokeObjectURL(imagePreview);
                    }
                    setImageFile(null);
                    setImagePreview(null);
                    setRemoveImage(true);
                  }}
                  className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/75"
                  aria-label="Retirer l'image"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <label
                htmlFor="live-image"
                className="flex cursor-pointer flex-col items-center justify-center gap-2 py-6 text-center"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-green-100 text-green-700">
                  <ImagePlus className="h-5 w-5" />
                </span>
                <span className="text-sm font-semibold text-gray-800">
                  Ajouter une image
                </span>
                <span className="text-xs text-gray-500">
                  JPEG, PNG, WebP ou GIF — max 8 Mo
                </span>
              </label>
            )}
            <input
              id="live-image"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,image/bmp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                e.target.value = "";
                if (!file) return;
                if (imagePreview?.startsWith("blob:")) {
                  URL.revokeObjectURL(imagePreview);
                }
                setImageFile(file);
                setImagePreview(URL.createObjectURL(file));
                setRemoveImage(false);
              }}
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="live-description"
            className="mb-1.5 block text-sm font-semibold text-gray-800"
          >
            Description
          </label>
          <textarea
            id="live-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            maxLength={2000}
            className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-green-500 focus:ring-2 focus:ring-green-100"
          />
        </div>

        <div>
          <label
            htmlFor="live-about"
            className="mb-1.5 block text-sm font-semibold text-gray-800"
          >
            De quoi allez-vous parler ?
          </label>
          <textarea
            id="live-about"
            value={aboutTalk}
            onChange={(e) => setAboutTalk(e.target.value)}
            rows={4}
            maxLength={2000}
            className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-green-500 focus:ring-2 focus:ring-green-100"
          />
        </div>

        <div>
          <label
            htmlFor="live-start"
            className="mb-1.5 block text-sm font-semibold text-gray-800"
          >
            Date de début <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <CalendarClock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              id="live-start"
              type="datetime-local"
              min={minSchedule}
              value={startAt}
              onChange={(e) => setStartAt(e.target.value)}
              required
              className="w-full rounded-xl border border-gray-200 py-3 pl-10 pr-4 text-sm outline-none focus:border-green-500 focus:ring-2 focus:ring-green-100"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Enregistrer les modifications
        </button>
      </form>
    </div>
  );
}
