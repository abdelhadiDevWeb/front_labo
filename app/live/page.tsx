"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CalendarClock,
  CheckCircle,
  Clock,
  Loader2,
  MessageCircle,
  Radio,
  User,
  Users,
  Video,
} from "lucide-react";
import BackButton from "@/components/BackButton";
import {
  getSessionRole,
  getUpcomingLives,
  registerForLive,
  type LivePublication,
} from "@/lib/api";
import { getMediaUrl } from "@/lib/media-url";

export default function LivePage() {
  const [lives, setLives] = useState<LivePublication[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [registeringId, setRegisteringId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [session, result] = await Promise.all([
      getSessionRole(),
      getUpcomingLives(),
    ]);
    setRole(session?.role || null);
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

  const isLab = role === "client";

  const handleRegister = async (liveId: string) => {
    setActionMessage(null);
    if (!isLab) {
      setActionMessage("Connectez-vous en tant que laboratoire pour vous inscrire.");
      return;
    }
    setRegisteringId(liveId);
    const result = await registerForLive(liveId);
    setRegisteringId(null);
    if (!result.success) {
      setActionMessage(result.message || "Inscription impossible");
      return;
    }
    setActionMessage(
      result.data?.alreadyRegistered
        ? "Vous êtes déjà inscrit à ce live."
        : "Inscription confirmée."
    );
    setLives((prev) =>
      prev.map((live) =>
        live.id === liveId
          ? {
              ...live,
              isRegistered: true,
              registeredCount: (live.registeredCount || 0) + (result.data?.alreadyRegistered ? 0 : 1),
            }
          : live
      )
    );
  };

  return (
    <main className="bg-[#f3f6fb] text-slate-900">
      <section className="relative overflow-hidden bg-gradient-to-br from-blue-700 via-blue-600 to-cyan-500 text-white">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.12]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.8) 1px, transparent 0)",
            backgroundSize: "22px 22px",
          }}
          aria-hidden
        />
        <div className="relative mx-auto flex max-w-3xl flex-col items-center px-4 py-14 text-center sm:px-6 sm:py-16">
          <span className="mb-5 inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.2em] ring-1 ring-white/30 backdrop-blur-sm sm:text-sm">
            Live
          </span>
          <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-3xl bg-white/15 ring-1 ring-white/30 backdrop-blur-sm sm:h-24 sm:w-24">
            <Radio className="h-10 w-10 sm:h-12 sm:w-12" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">
            Lives à venir
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-blue-50 sm:text-lg">
            Retrouvez toutes les sessions planifiées par les créateurs. Les
            laboratoires peuvent s&apos;inscrire avant le début du live.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-12">
        {actionMessage ? (
          <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
            {actionMessage}
            {!isLab && !role ? (
              <>
                {" "}
                <Link href="/login?next=/live" className="font-semibold underline">
                  Se connecter
                </Link>
              </>
            ) : null}
          </div>
        ) : null}

        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-6 text-sm text-red-700">
            {error}
          </div>
        ) : lives.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-12 text-center">
            <Video className="mx-auto mb-3 h-10 w-10 text-slate-300" />
            <p className="font-semibold text-slate-800">Aucun live planifié</p>
            <p className="mt-1 text-sm text-slate-500">
              Les prochaines sessions apparaîtront ici dès qu&apos;un créateur les
              publie.
            </p>
          </div>
        ) : (
          <ul className="space-y-4">
            {lives.map((live) => (
              <li
                key={live.id}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              >
                {live.image ? (
                  <div className="relative h-44 w-full bg-slate-100 sm:h-52">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={getMediaUrl(live.image) || ""}
                      alt={live.topic}
                      className="h-full w-full object-cover"
                    />
                  </div>
                ) : null}
                <div className="flex flex-col gap-4 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          live.status === "live"
                            ? "bg-rose-50 text-rose-700"
                            : "bg-amber-50 text-amber-800"
                        }`}
                      >
                        {live.status === "live"
                          ? "En direct"
                          : "Pas encore commencé"}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                        <Users className="h-3.5 w-3.5" />
                        {live.registeredCount ?? live.current_number?.length ?? 0}{" "}
                        inscrit(s)
                      </span>
                    </div>

                    <h2 className="text-xl font-bold text-slate-900">
                      {live.topic}
                    </h2>

                    {live.supplier ? (
                      <p className="inline-flex items-center gap-1.5 text-sm text-slate-600">
                        <User className="h-4 w-4 text-slate-400" />
                        Animé par{" "}
                        <span className="font-semibold text-slate-800">
                          {live.supplier.name}
                        </span>
                      </p>
                    ) : null}

                    <div className="flex flex-wrap gap-4 text-sm font-medium text-blue-700">
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarClock className="h-4 w-4" />
                        {new Date(live.startAt).toLocaleString("fr-FR", {
                          dateStyle: "full",
                          timeStyle: "short",
                        })}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-4 w-4" />
                        {live.duration} min
                      </span>
                    </div>

                    {live.description ? (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Description
                        </p>
                        <p className="mt-1 text-sm leading-relaxed text-slate-700">
                          {live.description}
                        </p>
                      </div>
                    ) : null}

                    {live.aboutTalk ? (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          De quoi parlera-t-on ?
                        </p>
                        <p className="mt-1 text-sm leading-relaxed text-slate-700">
                          {live.aboutTalk}
                        </p>
                      </div>
                    ) : null}
                  </div>

                  <div className="shrink-0 space-y-2 lg:w-52">
                    {live.status === "live" && live.isRegistered ? (
                      <Link
                        href={`/live/${live.id}/watch`}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-rose-700"
                      >
                        <Radio className="h-4 w-4" />
                        Regarder
                      </Link>
                    ) : null}

                    {live.isRegistered ? (
                      <div className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200">
                        <CheckCircle className="h-4 w-4" />
                        Inscrit
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleRegister(live.id)}
                        disabled={registeringId === live.id}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 px-4 py-3 text-sm font-semibold text-white shadow-md transition hover:from-blue-700 hover:to-cyan-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {registeringId === live.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <MessageCircle className="h-4 w-4" />
                        )}
                        S&apos;inscrire
                      </button>
                    )}
                    {!isLab ? (
                      <p className="mt-2 text-center text-xs text-slate-500">
                        Réservé aux laboratoires connectés
                      </p>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-10 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          <BackButton
            fallbackHref="/home"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 px-6 py-3 font-semibold text-white shadow-lg transition-all hover:from-blue-700 hover:to-cyan-700"
            iconClassName="h-4 w-4"
            label="Retour"
          />
          <Link
            href="/allthings"
            className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-blue-200 bg-white px-6 py-3 font-semibold text-blue-700 transition-colors hover:bg-blue-50"
          >
            Explorer le catalogue
          </Link>
        </div>
      </section>
    </main>
  );
}
