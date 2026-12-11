"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, Radio } from "lucide-react";
import LiveRoom from "@/components/live/LiveRoom";
import {
  startLiveSession,
  type LiveDurationTiming,
  type LiveKitSession,
  type LivePublication,
} from "@/lib/api";

export default function SupplierLiveRoomPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const liveId = String(params?.id || "");
  const recordParam = searchParams.get("record");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<LivePublication | null>(null);
  const [session, setSession] = useState<LiveKitSession | null>(null);
  const [timing, setTiming] = useState<LiveDurationTiming | null>(null);
  const [enableRecording, setEnableRecording] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);

      // First start: honor ?record=1|0. Rejoin: server keeps prior choice.
      const recordOption =
        recordParam === "1"
          ? true
          : recordParam === "0"
            ? false
            : undefined;

      const result = await startLiveSession(
        liveId,
        recordOption !== undefined ? { record: recordOption } : undefined
      );
      if (cancelled) return;
      if (!result.success || !result.data?.livekit) {
        setError(result.message || "Impossible d'ouvrir la salle live");
        setLoading(false);
        return;
      }
      setLive(result.data.live);
      setSession(result.data.livekit);
      setTiming(result.data.timing ?? null);
      setEnableRecording(
        Boolean(
          recordOption === true ||
            (recordOption === undefined && result.data.live.recordRequested)
        )
      );
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [liveId, recordParam]);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-green-600" />
      </div>
    );
  }

  if (error || !session || !live) {
    return (
      <div className="mx-auto max-w-lg space-y-4 px-4 py-10">
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-6 text-sm text-red-700">
          {error || "Salle indisponible"}
        </div>
        <Link
          href="/dashboard-supplier/live"
          className="inline-flex items-center gap-2 text-sm font-semibold text-gray-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Retour
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/dashboard-supplier/live"
          className="inline-flex items-center gap-2 text-sm font-semibold text-gray-600 hover:text-gray-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Tableau de bord
        </Link>
        <span className="inline-flex items-center gap-2 rounded-full bg-green-50 px-3 py-1 text-xs font-semibold text-green-700">
          <Radio className="h-3.5 w-3.5" />
          En direct
          {enableRecording ? " · Enregistrement" : ""}
        </span>
      </div>

      <LiveRoom
        liveId={liveId}
        topic={live.topic}
        role="host"
        session={session}
        coverImage={live.image || null}
        enableRecording={enableRecording}
        initialTiming={timing}
        onEnded={() => router.push("/dashboard-supplier/live/history")}
      />
    </div>
  );
}
