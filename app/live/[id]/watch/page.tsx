"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Loader2, Radio } from "lucide-react";
import LiveRoom from "@/components/live/LiveRoom";
import {
  getLivePublicById,
  joinLiveSession,
  type LiveDurationTiming,
  type LiveKitSession,
  type LivePublication,
} from "@/lib/api";

export default function WatchLivePage() {
  const params = useParams();
  const liveId = String(params?.id || "");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<LivePublication | null>(null);
  const [session, setSession] = useState<LiveKitSession | null>(null);
  const [timing, setTiming] = useState<LiveDurationTiming | null>(null);
  const [ended, setEnded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);

      const detail = await getLivePublicById(liveId);
      if (cancelled) return;
      if (!detail.success || !detail.data?.live) {
        setError(detail.message || "Live introuvable");
        setLoading(false);
        return;
      }

      const pub = detail.data.live;
      setLive(pub);

      if (pub.status !== "live") {
        setError(
          pub.status === "scheduled"
            ? "Ce live n'a pas encore démarré. Vous serez notifié quand il commencera."
            : "Ce live est terminé."
        );
        setLoading(false);
        return;
      }

      if (!pub.isRegistered && !pub.canJoin) {
        setError(
          "Vous devez être inscrit à ce live pour le regarder. Inscrivez-vous depuis la page Live."
        );
        setLoading(false);
        return;
      }

      const join = await joinLiveSession(liveId);
      if (cancelled) return;
      if (!join.success || !join.data?.livekit) {
        setError(join.message || "Impossible de rejoindre le live");
        setLoading(false);
        return;
      }

      setLive(join.data.live);
      setSession(join.data.livekit);
      setTiming(join.data.timing ?? null);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [liveId]);

  if (loading) {
    return (
      <main className="flex min-h-[60vh] items-center justify-center bg-[#f3f6fb]">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
      </main>
    );
  }

  if (ended) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16 text-center">
        <p className="text-lg font-semibold text-slate-900">Live terminé</p>
        <Link href="/live" className="mt-4 inline-block text-sm font-semibold text-blue-700">
          Retour aux lives
        </Link>
      </main>
    );
  }

  if (error || !session || !live) {
    return (
      <main className="mx-auto max-w-lg space-y-4 px-4 py-12">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-6 text-sm text-amber-900">
          {error || "Salle indisponible"}
        </div>
        <Link
          href="/live"
          className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Retour aux lives
        </Link>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f3f6fb] px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/live"
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Lives
          </Link>
          <span className="inline-flex items-center gap-2 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
            <Radio className="h-3.5 w-3.5" />
            En direct
          </span>
        </div>

        <LiveRoom
          liveId={liveId}
          topic={live.topic}
          role="viewer"
          session={session}
          coverImage={live.image || null}
          initialTiming={timing}
          onEnded={() => setEnded(true)}
        />
      </div>
    </main>
  );
}
