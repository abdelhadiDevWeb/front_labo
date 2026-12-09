"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle,
  Crown,
  HandCoins,
  Inbox,
  Loader2,
  Phone,
  X,
  XCircle,
} from "lucide-react";
import {
  approveSponsorPaymentRequest,
  getSponsorPaymentRequests,
  rejectSponsorPaymentRequest,
  type AdminSponsorPaymentRequest,
} from "@/lib/api";
import { getMediaUrl } from "@/lib/media-url";

interface SponsorPaymentRequestsPanelProps {
  onChanged?: () => void | Promise<void>;
}

type Tab = "pending" | "processed";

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

export default function SponsorPaymentRequestsPanel({
  onChanged,
}: SponsorPaymentRequestsPanelProps) {
  const [tab, setTab] = useState<Tab>("pending");
  const [requests, setRequests] = useState<AdminSponsorPaymentRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmApprove, setConfirmApprove] = useState<AdminSponsorPaymentRequest | null>(null);
  const [rejecting, setRejecting] = useState<AdminSponsorPaymentRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setIsLoading(true);
      const result = await getSponsorPaymentRequests(tab);
      if (result.success && result.data) {
        setRequests(result.data.requests);
        if (!silent) setError(null);
      } else if (!silent) {
        setError(result.message || "Impossible de charger les demandes VIP");
      }
      if (!silent) setIsLoading(false);
    },
    [tab]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const approve = async (request: AdminSponsorPaymentRequest) => {
    setBusyId(request.id);
    setError(null);
    const result = await approveSponsorPaymentRequest(request.id);
    setBusyId(null);
    setConfirmApprove(null);
    if (result.success) {
      setNotice(result.message || "Publicité VIP activée");
      setTimeout(() => setNotice(null), 4000);
      await load(true);
      await onChanged?.();
    } else {
      setError(result.message || "Validation impossible");
    }
  };

  const reject = async () => {
    if (!rejecting) return;
    setBusyId(rejecting.id);
    setError(null);
    const result = await rejectSponsorPaymentRequest(rejecting.id, rejectReason.trim());
    setBusyId(null);
    setRejecting(null);
    setRejectReason("");
    if (result.success) {
      setNotice("Demande VIP refusée — le fournisseur a été notifié");
      setTimeout(() => setNotice(null), 4000);
      await load(true);
      await onChanged?.();
    } else {
      setError(result.message || "Refus impossible");
    }
  };

  const modalRoot = typeof document !== "undefined" ? document.body : null;

  return (
    <div className="bg-white rounded-xl shadow-lg border border-gray-100 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h3 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <Crown className="w-5 h-5 text-amber-600" />
            Demandes publicité VIP
          </h3>
          <p className="text-sm text-gray-500 mt-1">
            Paiements main à main — confirmez pour activer la publicité du fournisseur
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-gray-200 p-1 bg-gray-50">
          {(["pending", "processed"] as Tab[]).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={`px-4 py-1.5 text-sm font-semibold rounded-md transition-colors ${
                tab === value ? "bg-white shadow text-gray-900" : "text-gray-500 hover:text-gray-800"
              }`}
            >
              {value === "pending" ? "En attente" : "Traitées"}
            </button>
          ))}
        </div>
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
      ) : requests.length === 0 ? (
        <div className="text-center py-10 text-gray-500">
          <Inbox className="w-10 h-10 mx-auto mb-2 text-gray-300" />
          <p className="text-sm">
            {tab === "pending" ? "Aucune demande en attente" : "Aucune demande traitée"}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {requests.map((request) => {
            const supplierName = request.supplier
              ? `${request.supplier.firstName} ${request.supplier.lastName}`.trim() ||
                request.supplier.email
              : "Fournisseur";
            const productName = request.product?.name || itemTypeLabel(request.itemType);
            const isBusy = busyId === request.id;
            const imageUrl = request.image
              ? getMediaUrl(request.image)
              : request.product?.images?.[0]
                ? getMediaUrl(request.product.images[0])
                : null;

            return (
              <div
                key={request.id}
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
                      <div className="h-12 w-12 rounded-lg bg-amber-50 flex items-center justify-center shrink-0">
                        <Crown className="w-5 h-5 text-amber-600" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <h4 className="font-semibold text-gray-900 truncate">{productName}</h4>
                      <p className="text-sm text-gray-500 truncate">{supplierName}</p>
                      {request.supplier?.email && (
                        <p className="text-xs text-gray-500 truncate">{request.supplier.email}</p>
                      )}
                      {request.supplier?.phone && (
                        <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                          <Phone className="w-3 h-3" />
                          {request.supplier.phone}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-md bg-amber-100 text-amber-800">
                    <HandCoins className="w-3 h-3" />
                    Main à main
                  </span>
                </div>

                <div className="text-sm text-gray-700 space-y-1">
                  <p>
                    {itemTypeLabel(request.itemType)} ·{" "}
                    <strong>{request.price.toLocaleString("fr-FR")} DA</strong> · {request.time}{" "}
                    {request.timeUnit === "hours"
                      ? request.time === 1
                        ? "heure"
                        : "heures"
                      : request.time === 1
                        ? "jour"
                        : "jours"}
                  </p>
                  <p className="text-xs text-gray-500">
                    Demandée le {formatDate(request.createdAt)}
                  </p>
                </div>

                {request.request_status !== "pending" && (
                  <div
                    className={`mt-3 rounded-lg px-3 py-2 text-xs ${
                      request.request_status === "approved"
                        ? "bg-green-50 text-green-800 border border-green-100"
                        : "bg-red-50 text-red-800 border border-red-100"
                    }`}
                  >
                    {request.request_status === "approved" ? "Confirmée — publicité active" : "Refusée"}
                  </div>
                )}

                {request.request_status === "pending" && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmApprove(request)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded-lg bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle className="w-4 h-4" />
                      )}
                      Confirmer le paiement
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setRejecting(request);
                        setRejectReason("");
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded-lg border border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" />
                      Refuser
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {modalRoot &&
        confirmApprove &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <h4 className="text-lg font-bold text-gray-900">Confirmer le paiement</h4>
                  <p className="text-sm text-gray-500 mt-1">
                    Le paiement main à main a été reçu ? La publicité VIP sera activée
                    immédiatement.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmApprove(null)}
                  className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-sm text-gray-700 mb-5">
                <strong>{confirmApprove.product?.name || itemTypeLabel(confirmApprove.itemType)}</strong>{" "}
                — {confirmApprove.price.toLocaleString("fr-FR")} DA
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setConfirmApprove(null)}
                  className="flex-1 rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={busyId === confirmApprove.id}
                  onClick={() => void approve(confirmApprove)}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                >
                  {busyId === confirmApprove.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle className="w-4 h-4" />
                  )}
                  Activer la publicité
                </button>
              </div>
            </div>
          </div>,
          modalRoot
        )}

      {modalRoot &&
        rejecting &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <h4 className="text-lg font-bold text-gray-900">Refuser la demande</h4>
                  <p className="text-sm text-gray-500 mt-1">
                    Le fournisseur sera notifié. Motif optionnel.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRejecting(null);
                    setRejectReason("");
                  }}
                  className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                rows={3}
                placeholder="Motif du refus (optionnel)"
                className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-red-500"
              />
              <div className="mt-4 flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setRejecting(null);
                    setRejectReason("");
                  }}
                  className="flex-1 rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={busyId === rejecting.id}
                  onClick={() => void reject()}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {busyId === rejecting.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <XCircle className="w-4 h-4" />
                  )}
                  Refuser
                </button>
              </div>
            </div>
          </div>,
          modalRoot
        )}
    </div>
  );
}
