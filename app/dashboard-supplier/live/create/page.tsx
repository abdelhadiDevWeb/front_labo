"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarClock,
  Clock,
  ImagePlus,
  Loader2,
  Radio,
  Video,
  X,
} from "lucide-react";
import {
  createLivePublication,
  getLiveDashboard,
  type LiveDashboardData,
} from "@/lib/api";

export default function CreateLivePublicationPage() {
  const router = useRouter();
  const [dash, setDash] = useState<LiveDashboardData | null>(null);
  const [loadingDash, setLoadingDash] = useState(true);

  const [topic, setTopic] = useState("");
  const [duration, setDuration] = useState("");
  const [description, setDescription] = useState("");
  const [aboutTalk, setAboutTalk] = useState("");
  const [startAt, setStartAt] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  useEffect(() => {
    let cancelled = false;
    void getLiveDashboard().then((result) => {
      if (cancelled) return;
      if (result.success && result.data) setDash(result.data);
      setLoadingDash(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const maxDuration = dash?.subscription?.liveDurationMinutes ?? null;
  const livesLeft = dash?.subscription?.livesRemaining ?? 0;

  const minSchedule = useMemo(() => {
    const d = new Date(Date.now() + 5 * 60_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  }, []);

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
    if (livesLeft <= 0) {
      setError("Plus de lives disponibles dans votre abonnement.");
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
    const result = await createLivePublication({
      topic: cleanTopic,
      duration: Math.floor(durationNum),
      description: description.trim(),
      aboutTalk: aboutTalk.trim(),
      startAt: when.toISOString(),
      image: imageFile,
    });
    setSaving(false);

    if (!result.success || !result.data) {
      setError(result.message || "Échec de la création");
      return;
    }

    setSuccess(
      `Live publié. Lives restants : ${result.data.subscription.livesRemaining}`
    );
    setTopic("");
    setDuration("");
    setDescription("");
    setAboutTalk("");
    setStartAt("");
    setImageFile(null);
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImagePreview(null);
    setDash((prev) =>
      prev
        ? {
            ...prev,
            subscription: prev.subscription
              ? {
                  ...prev.subscription,
                  livesRemaining: result.data!.subscription.livesRemaining,
                  max_lives: result.data!.subscription.max_lives,
                  liveDurationMinutes:
                    result.data!.subscription.liveDurationMinutes,
                }
              : prev.subscription,
            stats: {
              ...prev.stats,
              publicationsTotal: prev.stats.publicationsTotal + 1,
            },
          }
        : prev
    );

    window.setTimeout(() => {
      router.push("/dashboard-supplier/live");
    }, 900);
  };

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
              Publier un live
            </h1>
            <p className="mt-1 text-sm text-gray-600">
              Sujet, image, durée, description et date de début. La durée et le
              quota sont contrôlés par votre abonnement.
            </p>
          </div>
        </div>
      </div>

      {loadingDash ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-green-600" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm">
            <p className="text-xs font-semibold uppercase text-gray-500">
              Lives restants
            </p>
            <p className="mt-1 text-lg font-bold text-gray-900">{livesLeft}</p>
          </div>
          <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm">
            <p className="text-xs font-semibold uppercase text-gray-500">
              Durée max autorisée
            </p>
            <p className="mt-1 text-lg font-bold text-gray-900">
              {maxDuration != null ? `${maxDuration} min` : "—"}
            </p>
          </div>
        </div>
      )}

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
          <label htmlFor="live-topic" className="mb-1.5 block text-sm font-semibold text-gray-800">
            Sujet (topic) <span className="text-red-500">*</span>
          </label>
          <input
            id="live-topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            maxLength={200}
            required
            placeholder="Ex: Nouveautés réactifs Q2"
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
              placeholder={maxDuration != null ? `Max ${maxDuration}` : "Ex: 45"}
              className="w-full rounded-xl border border-gray-200 py-3 pl-10 pr-4 text-sm outline-none focus:border-green-500 focus:ring-2 focus:ring-green-100"
            />
          </div>
          {maxDuration != null ? (
            <p className="mt-1.5 text-xs text-gray-500">
              Doit être inférieure ou égale à {maxDuration} minutes.
            </p>
          ) : null}
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-semibold text-gray-800">
            Image du live
          </label>
          <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4">
            {imagePreview ? (
              <div className="relative overflow-hidden rounded-lg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imagePreview}
                  alt="Aperçu du live"
                  className="h-48 w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => {
                    setImageFile(null);
                    if (imagePreview) URL.revokeObjectURL(imagePreview);
                    setImagePreview(null);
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
                  JPEG, PNG, WebP ou GIF — max 8 Mo. Visible par les laboratoires.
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
                if (imagePreview) URL.revokeObjectURL(imagePreview);
                setImageFile(file);
                setImagePreview(URL.createObjectURL(file));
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
            placeholder="Présentez brièvement le live…"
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
            placeholder="Détaillez le contenu / les points abordés…"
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

        <p className="rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-500">
          <code className="rounded bg-white px-1 py-0.5 text-[11px]">current_number</code>{" "}
          est initialisé à <code className="rounded bg-white px-1 py-0.5 text-[11px]">[]</code>{" "}
          (tableau d&apos;objets vide) à la création.
        </p>

        <button
          type="submit"
          disabled={saving || livesLeft <= 0}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Radio className="h-4 w-4" />
          )}
          Publier le live
        </button>
      </form>
    </div>
  );
}
