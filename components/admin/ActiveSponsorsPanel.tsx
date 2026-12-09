"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Crown,
  Inbox,
  Loader2,
  Phone,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import {
  getActiveSponsors,
  stopActiveSponsor,
  type AdminActiveSponsor,
} from "@/lib/api";
import { getMediaUrl } from "@/lib/media-url";

interface ActiveSponsorsPanelProps {
  onChanged?: () => void | Promise<void>;
}

const formatDate = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString("fr-FR", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

const itemTypeLabel = (itemType?: string) => {
  if (itemType === "machine") return "Machine";
  if (itemType === "service") return "Service";
  if (itemType === "fiche") return "Fiche sponsor";
  return "Produit";
};

export default function ActiveSponsorsPanel({ onChanged }: ActiveSponsorsPanelProps) {
  const [sponsors, setSponsors] = useState<AdminActiveSponsor[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState<AdminActiveSponsor | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    const result = await getActiveSponsors();
    if (result.success && result.data) {
      setSponsors(result.data.sponsors);
      if (!silent) setError(null);
    } else if (!silent) {
      setError(result.message || "Impossible de charger les publicités actives");
    }
    if (!silent) setIsLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const stop = async (sponsor: AdminActiveSponsor) => {
    setBusyId(sponsor.id);
    setError(null);
    const result = await stopActiveSponsor(sponsor.id);
    setBusyId(null);
    setConfirmStop(null);
    if (result.success) {
      setNotice(result.message || "Publicité arrêtée");
      setTimeout(() => setNotice(null), 4000);
      await load(true);
      await onChanged?.();
    } else {
      setError(result.message || "Arrêt impossible");
    }
  };

  const modalRoot = typeof document !== "undefined" ? document.body : null;

  return (
    <div className="bg-white rounded-xl shadow-lg border border-gray-100 p-6">
      <div className="mb-6">
        <h3 className="text-xl font-bold text-gray-900 flex items-center gap-2">
          <Square className="w-5 h-5 text-red-600" />
          Publicités actives
        </h3>
        <p className="text-sm text-gray-500 mt-1">
          Arrêtez immédiatement une publicité VIP ou abonnement en cours
        </p>
      </div>

      {notice && (
        <div className="mb-4 bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-lg text-sm">
          {notice}
        </div>
      )}
      {error && (
        <div className="mb-4 bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
        </div>
      ) : sponsors.length === 0 ? (
        <div className="text-center py-10 text-gray-500">
          <Inbox className="w-10 h-10 mx-auto mb-2 text-gray-300" />
          <p className="text-sm">Aucune publicité active pour le moment</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {sponsors.map((sponsor) => {
            const supplierName = sponsor.supplier
              ? `${sponsor.supplier.firstName} ${sponsor.supplier.lastName}`.trim() ||
                sponsor.supplier.email
              : "Fournisseur";
            const productName = sponsor.product?.name || itemTypeLabel(sponsor.itemType);
            const isBusy = busyId === sponsor.id;
            const imageUrl = sponsor.image
              ? getMediaUrl(sponsor.image)
              : sponsor.product?.images?.[0]
                ? getMediaUrl(sponsor.product.images[0])
                : null;
            const isVip = (sponsor.source ?? "vip") === "vip";

            return (
              <div
                key={sponsor.id}
                className="border border-gray-200 rounded-xl p-4 hover:shadow-md transition-shadow"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                  <div className="min-w-0 flex items-start gap-3">
                    {imageUrl ? (
                      <img
                        src={imageUrl}
                        alt=""
                        className="h-12 w-12 rounded-lg object-cover border border-gray-200 shrink-0"
                      />
                    ) : (
                      <div className="h-12 w-12 rounded-lg bg-slate-50 flex items-center justify-center shrink-0">
                        {isVip ? (
                          <Crown className="w-5 h-5 text-amber-600" />
                        ) : (
                          <Sparkles className="w-5 h-5 text-emerald-600" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h4 className="font-semibold text-gray-900 truncate">{productName}</h4>
                      <p className="text-sm text-gray-500 truncate">{supplierName}</p>
                      {sponsor.supplier?.email && (
                        <p className="text-xs text-gray-500 truncate">{sponsor.supplier.email}</p>
                      )}
                      {sponsor.supplier?.phone && (
                        <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                          <Phone className="w-3 h-3" />
                          {sponsor.supplier.phone}
                        </p>
                      )}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-md ${
                      isVip
                        ? "bg-amber-100 text-amber-800"
                        : "bg-emerald-100 text-emerald-800"
                    }`}
                  >
                    {isVip ? <Crown className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
                    {isVip ? "VIP" : "Abonnement"}
                  </span>
                </div>

                <div className="text-sm text-gray-700 space-y-1 mb-4">
                  <p>
                    {itemTypeLabel(sponsor.itemType)} ·{" "}
                    <strong>{sponsor.price.toLocaleString("fr-FR")} DA</strong> · {sponsor.time}{" "}
                    {sponsor.timeUnit === "hours"
                      ? sponsor.time === 1
                        ? "heure"
                        : "heures"
                      : sponsor.time === 1
                        ? "jour"
                        : "jours"}
                  </p>
                  <p className="text-xs text-gray-500">
                    Actif jusqu&apos;au {formatDate(sponsor.end_time)}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmStop(sponsor)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {isBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Square className="w-4 h-4" />
                  )}
                  Arrêter
                </button>
              </div>
            );
          })}
        </div>
      )}

      {modalRoot &&
        confirmStop &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-gray-900">Êtes-vous sûr ?</h4>
                    <p className="text-sm text-gray-500 mt-1">
                      Arrêter la publicité de{" "}
                      <strong>
                        {confirmStop.product?.name || itemTypeLabel(confirmStop.itemType)}
                      </strong>
                      ? Elle disparaîtra immédiatement du catalogue.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmStop(null)}
                  className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmStop(null)}
                  disabled={busyId === confirmStop.id}
                  className="flex-1 px-4 py-2.5 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => void stop(confirmStop)}
                  disabled={busyId === confirmStop.id}
                  className="flex-1 px-4 py-2.5 bg-red-600 text-white rounded-xl hover:bg-red-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {busyId === confirmStop.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Square className="w-4 h-4" />
                  )}
                  Oui, arrêter
                </button>
              </div>
            </div>
          </div>,
          modalRoot
        )}
    </div>
  );
}
