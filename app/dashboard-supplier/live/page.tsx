"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  CalendarClock,
  Clock,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Radio,
  Trash2,
  User,
  Users,
  Video,
  X,
} from "lucide-react";
import {
  deleteLivePublication,
  getLiveDashboard,
  type LiveDashboardData,
  type LivePublication,
} from "@/lib/api";
import { getMediaUrl } from "@/lib/media-url";

export default function LiveCreatorDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<LiveDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [recordPromptLive, setRecordPromptLive] =
    useState<LivePublication | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await getLiveDashboard();
    if (result.success && result.data) {
      setData(result.data);
    } else {
      setError(result.message || "Impossible de charger le tableau de bord");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDelete = async (liveId: string, topic: string) => {
    const ok = window.confirm(
      `Supprimer le live « ${topic} » ? Les laboratoires inscrits seront notifiés.`
    );
    if (!ok) return;
    setActionMessage(null);
    setDeletingId(liveId);
    const result = await deleteLivePublication(liveId);
    setDeletingId(null);
    if (!result.success) {
      setActionMessage(result.message || "Suppression impossible");
      return;
    }
    const notified = result.data?.notifiedCount || 0;
    setActionMessage(
      notified > 0
        ? `Live supprimé. ${notified} laboratoire(s) notifié(s).`
        : "Live supprimé."
    );
    setData((prev) =>
      prev
        ? {
            ...prev,
            upcoming: prev.upcoming.filter((l) => l.id !== liveId),
            stats: {
              ...prev.stats,
              publicationsTotal: Math.max(0, prev.stats.publicationsTotal - 1),
              upcomingCount: Math.max(0, prev.stats.upcomingCount - 1),
            },
          }
        : prev
    );
  };

  const liveNow = useMemo(
    () => (data?.upcoming || []).filter((l) => l.status === "live"),
    [data?.upcoming]
  );
  const comingSoon = useMemo(
    () =>
      (data?.upcoming || [])
        .filter((l) => l.status === "scheduled")
        .sort(
          (a, b) =>
            new Date(a.startAt).getTime() - new Date(b.startAt).getTime()
        ),
    [data?.upcoming]
  );

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Bonjour";
    if (hour < 18) return "Bon après-midi";
    return "Bonsoir";
  };

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-green-600" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-6 text-sm text-red-700">
        {error || "Données indisponibles"}
      </div>
    );
  }

  const { account, subscription, stats } = data;
  const livesLeft = subscription?.livesRemaining ?? 0;
  const maxLives = subscription?.max_lives ?? 0;
  const maxDuration = subscription?.liveDurationMinutes ?? null;

  return (
    <div className="space-y-6">
      {/* Welcome — same green language as normal supplier dashboard */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-green-700 to-emerald-800 p-6 text-white shadow-xl sm:p-8">
        <div className="pointer-events-none absolute -right-32 -top-32 h-64 w-64 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-48 w-48 rounded-full bg-white/5" />
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="mb-2 text-2xl font-bold sm:text-3xl">
              {getGreeting()}, {account.firstName} {account.lastName}
            </h2>
            <p className="mb-4 text-green-100">
              Gérez vos lives, suivez les inscriptions et démarrez vos sessions
            </p>
            <div className="flex flex-wrap gap-3">
              <div className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-1.5 text-sm backdrop-blur-sm">
                <span className="text-green-200">Email:</span>
                <span className="font-medium">{account.email}</span>
              </div>
              {account.phone ? (
                <div className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-1.5 text-sm backdrop-blur-sm">
                  <span className="text-green-200">Téléphone:</span>
                  <span className="font-medium">{account.phone}</span>
                </div>
              ) : null}
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:items-stretch">
            <Link
              href="/dashboard-supplier/live/create"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-green-800 shadow-md transition hover:bg-green-50"
            >
              <Plus className="h-4 w-4" />
              Publier un live
            </Link>
            <Link
              href="/dashboard-supplier/live/history"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/40 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
            >
              <Video className="h-4 w-4" />
              Tous les lives
            </Link>
          </div>
        </div>
      </div>

      {actionMessage ? (
        <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          {actionMessage}
        </div>
      ) : null}

      {/* Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-4">
        <StatCard
          icon={<Radio className="h-6 w-6 text-white" />}
          iconClass="bg-green-500"
          label="Lives restants"
          value={`${livesLeft}${maxLives ? ` / ${maxLives}` : ""}`}
        />
        <StatCard
          icon={<Clock className="h-6 w-6 text-white" />}
          iconClass="bg-emerald-500"
          label="Durée max / live"
          value={maxDuration != null ? `${maxDuration} min` : "—"}
        />
        <StatCard
          icon={<Video className="h-6 w-6 text-white" />}
          iconClass="bg-teal-500"
          label="Publications"
          value={String(stats.publicationsTotal)}
        />
        <StatCard
          icon={<CalendarClock className="h-6 w-6 text-white" />}
          iconClass="bg-lime-600"
          label="À venir"
          value={String(comingSoon.length)}
        />
      </div>

      {/* Account + subscription */}
      <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
        <div className="rounded-xl border border-gray-100 bg-white p-5 shadow-lg sm:p-6">
          <h3 className="mb-4 flex items-center gap-2 text-lg font-bold text-gray-900">
            <User className="h-5 w-5 text-green-700" />
            Compte
          </h3>
          <dl className="space-y-3 text-sm">
            <Detail
              icon={<User className="h-4 w-4 text-green-600" />}
              label="Nom"
              value={`${account.firstName} ${account.lastName}`}
            />
            <Detail
              icon={<Mail className="h-4 w-4 text-green-600" />}
              label="Email"
              value={account.email}
            />
            <Detail
              icon={<Phone className="h-4 w-4 text-green-600" />}
              label="Téléphone"
              value={account.phone}
            />
            <Detail
              icon={<MapPin className="h-4 w-4 text-green-600" />}
              label="Adresse"
              value={[account.address, account.wilaya].filter(Boolean).join(" · ")}
            />
          </dl>
        </div>

        <div className="rounded-xl border border-gray-100 bg-white p-5 shadow-lg sm:p-6">
          <h3 className="mb-4 flex items-center gap-2 text-lg font-bold text-gray-900">
            <CalendarClock className="h-5 w-5 text-green-700" />
            Abonnement
          </h3>
          {!subscription ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Aucun abonnement live actif.{" "}
              <Link
                href="/supplier/choose-subscription"
                className="font-semibold underline"
              >
                Choisir un plan
              </Link>
            </div>
          ) : (
            <dl className="space-y-3 text-sm">
              <Detail label="Plan" value={subscription.type} />
              <Detail
                label="Période"
                value={`${new Date(subscription.start).toLocaleDateString("fr-FR")} → ${new Date(subscription.end).toLocaleDateString("fr-FR")}`}
              />
              <Detail
                label="Prix"
                value={`${Number(subscription.price).toLocaleString("fr-FR")} DA`}
              />
              <Detail
                label="Lives restants"
                value={`${livesLeft}${maxLives != null ? ` / ${maxLives}` : ""}`}
              />
              <Detail
                label="Durée autorisée"
                value={maxDuration != null ? `${maxDuration} minutes` : "—"}
              />
            </dl>
          )}
        </div>
      </div>

      {/* Live now */}
      {liveNow.length > 0 ? (
        <section className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-gray-200 p-5 sm:p-6">
            <h3 className="flex items-center gap-2 text-xl font-bold text-gray-900">
              <span className="relative flex h-2.5 w-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-600" />
              </span>
              En direct maintenant
            </h3>
          </div>
          <ul className="divide-y divide-gray-100 p-4 sm:p-5">
            {liveNow.map((live) => (
              <LiveRow
                key={live.id}
                live={live}
                deleting={deletingId === live.id}
                onDelete={() => void handleDelete(live.id, live.topic)}
                onStart={() =>
                  router.push(`/dashboard-supplier/live/${live.id}/room`)
                }
              />
            ))}
          </ul>
        </section>
      ) : null}

      {/* Coming soon */}
      <section className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-gray-200 p-5 sm:p-6">
          <div>
            <h3 className="text-xl font-bold text-gray-900">Coming soon</h3>
            <p className="mt-1 text-sm text-gray-500">
              Lives planifiés à venir ({comingSoon.length})
            </p>
          </div>
          <Link
            href="/dashboard-supplier/live/create"
            className="inline-flex items-center gap-1 text-sm font-semibold text-green-700 hover:text-green-800"
          >
            Ajouter
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>

        {comingSoon.length === 0 ? (
          <div className="px-4 py-12 text-center sm:px-6">
            <Video className="mx-auto mb-3 h-10 w-10 text-gray-300" />
            <p className="font-medium text-gray-700">Aucun live à venir</p>
            <p className="mt-1 text-sm text-gray-500">
              Publiez une session pour qu&apos;elle apparaisse ici.
            </p>
            <Link
              href="/dashboard-supplier/live/create"
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-green-700 to-emerald-800 px-4 py-2.5 text-sm font-semibold text-white shadow-md transition hover:from-green-800 hover:to-emerald-900"
            >
              <Plus className="h-4 w-4" />
              Publier un live
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-gray-100 p-4 sm:p-5">
            {comingSoon.map((live) => (
              <LiveRow
                key={live.id}
                live={live}
                deleting={deletingId === live.id}
                onDelete={() => void handleDelete(live.id, live.topic)}
                onStart={() => setRecordPromptLive(live)}
              />
            ))}
          </ul>
        )}
      </section>

      {recordPromptLive ? (
        <div
          className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="record-live-title"
        >
          <button
            type="button"
            className="absolute inset-0"
            aria-label="Fermer"
            onClick={() => setRecordPromptLive(null)}
          />
          <div className="relative w-full max-w-md rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <button
              type="button"
              onClick={() => setRecordPromptLive(null)}
              className="absolute right-3 top-3 rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              aria-label="Fermer"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <Video className="h-6 w-6" />
            </div>
            <h3
              id="record-live-title"
              className="text-lg font-bold text-gray-900"
            >
              Enregistrer ce live ?
            </h3>
            <p className="mt-2 text-sm text-gray-600">
              Voulez-vous enregistrer « {recordPromptLive.topic} » ? Si vous
              choisissez Oui, l&apos;enregistrement sera sauvegardé et visible
              dans{" "}
              <span className="font-semibold text-gray-800">Tous les lives</span>
              .
            </p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  const id = recordPromptLive.id;
                  setRecordPromptLive(null);
                  router.push(`/dashboard-supplier/live/${id}/room?record=0`);
                }}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Non, sans enregistrement
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = recordPromptLive.id;
                  setRecordPromptLive(null);
                  router.push(`/dashboard-supplier/live/${id}/room?record=1`);
                }}
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-gradient-to-r from-green-700 to-emerald-800 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:from-green-800 hover:to-emerald-900"
              >
                Oui, enregistrer
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StatCard({
  icon,
  iconClass,
  label,
  value,
}: {
  icon: ReactNode;
  iconClass: string;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-gray-100 bg-white p-6 shadow-lg transition-all duration-300 hover:-translate-y-1 hover:shadow-xl">
      <div className="mb-4 flex items-center justify-between">
        <div className={`rounded-xl p-3 ${iconClass}`}>{icon}</div>
      </div>
      <h3 className="mb-1 text-sm font-medium text-gray-500">{label}</h3>
      <p className="text-2xl font-bold text-gray-900 sm:text-3xl">{value}</p>
    </div>
  );
}

function Detail({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      {icon}
      <div>
        <dt className="text-xs text-gray-500">{label}</dt>
        <dd className="font-medium text-gray-900">{value || "—"}</dd>
      </div>
    </div>
  );
}

function LiveRow({
  live,
  deleting,
  onDelete,
  onStart,
}: {
  live: LivePublication;
  deleting?: boolean;
  onDelete?: () => void;
  onStart?: () => void;
}) {
  const registrants = live.current_number || [];
  const imageUrl = live.image ? getMediaUrl(live.image) : "";
  const isLive = live.status === "live";

  return (
    <li className="rounded-xl p-3 transition hover:bg-green-50/40 sm:p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-col gap-3 sm:flex-row">
            {imageUrl ? (
              <div className="h-28 w-full shrink-0 overflow-hidden rounded-xl bg-gray-100 sm:h-24 sm:w-36">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageUrl}
                  alt={live.topic}
                  className="h-full w-full object-cover"
                />
              </div>
            ) : (
              <div className="flex h-28 w-full shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-green-50 to-emerald-100 sm:h-24 sm:w-36">
                <Video className="h-8 w-8 text-green-600/70" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-gray-900">{live.topic}</p>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    isLive
                      ? "bg-green-100 text-green-800"
                      : "bg-amber-50 text-amber-800"
                  }`}
                >
                  {isLive ? "En direct" : "Coming soon"}
                </span>
              </div>
              {live.description ? (
                <p className="mt-1 line-clamp-2 text-sm text-gray-600">
                  {live.description}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-3 text-xs font-medium text-green-700">
                <span className="inline-flex items-center gap-1">
                  <CalendarClock className="h-3.5 w-3.5" />
                  {new Date(live.startAt).toLocaleString("fr-FR", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {live.duration} min
                </span>
                <span className="inline-flex items-center gap-1 text-gray-600">
                  <Users className="h-3.5 w-3.5" />
                  {live.registeredCount ?? registrants.length} labo(s)
                </span>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onStart}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-green-700 to-emerald-800 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:from-green-800 hover:to-emerald-900"
                >
                  <Radio className="h-3.5 w-3.5" />
                  {isLive ? "Rejoindre le live" : "Démarrer le live"}
                </button>
                <Link
                  href={`/dashboard-supplier/live/${live.id}/edit`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 transition hover:bg-gray-50"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Modifier
                </Link>
                <button
                  type="button"
                  onClick={onDelete}
                  disabled={deleting}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {deleting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Supprimer
                </button>
              </div>
            </div>
          </div>

          {registrants.length > 0 ? (
            <div className="mt-3 rounded-xl border border-green-100 bg-green-50/70 p-3">
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-green-800">
                Inscriptions
              </p>
              <ul className="space-y-2">
                {registrants.map((lab) => (
                  <li
                    key={`${live.id}-${lab.labId}-${lab.registeredAt}`}
                    className="rounded-lg bg-white px-3 py-2 text-xs text-gray-700 shadow-sm"
                  >
                    <p className="font-semibold text-gray-900">
                      {lab.firstName} {lab.lastName}
                    </p>
                    <p className="text-gray-600">
                      {lab.email}
                      {lab.phone ? ` · ${lab.phone}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="mt-3 text-xs text-gray-500">
              Aucune inscription laboratoire pour le moment.
            </p>
          )}
        </div>
      </div>
    </li>
  );
}
