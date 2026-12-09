"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Loader2,
  Trash2,
} from "lucide-react";
import {
  continuePreReservation,
  deletePreReservation,
  getMyPreReservations,
  getSessionRole,
  updatePreReservation,
  type PreReservation,
} from "@/lib/api";
import { useRealtimeEvents } from "@/hooks/useRealtimeEvents";
import { getMediaUrl } from "@/lib/media-url";

const statusLabel: Record<PreReservation["status"], string> = {
  pending: "En attente de stock",
  available: "Stock disponible",
  converted: "Convertie en commande",
  cancelled: "Annulée",
};

export default function LabPreReservationsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<PreReservation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await getMyPreReservations("all");
    if (!result.success) {
      setError(result.message || "Chargement impossible");
      setRows([]);
      return;
    }
    setError(null);
    setRows(result.data?.preReservations || []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const session = await getSessionRole();
      if (!session || session.role !== "client") {
        router.replace("/login");
        return;
      }
      await load();
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [load, router]);

  useRealtimeEvents(true, {
    preReservationAvailable: () => {
      void load();
      setMessage("Un produit de votre pré-réservation est de nouveau disponible.");
    },
  });

  const handleQtyChange = async (
    row: PreReservation,
    productId: string,
    quantity: number
  ) => {
    setBusyId(row.id);
    setMessage(null);
    const products = row.products.map((p) => ({
      productId: p.productId,
      quantity: p.productId === productId ? Math.max(1, quantity) : p.quantity,
    }));
    const result = await updatePreReservation(row.id, { products });
    setBusyId(null);
    if (!result.success) {
      setError(result.message || "Mise à jour impossible");
      return;
    }
    setMessage("Pré-réservation mise à jour — fournisseur notifié.");
    await load();
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Supprimer cette pré-réservation ?")) return;
    setBusyId(id);
    const result = await deletePreReservation(id);
    setBusyId(null);
    if (!result.success) {
      setError(result.message || "Suppression impossible");
      return;
    }
    setMessage("Pré-réservation supprimée.");
    await load();
  };

  const handleContinue = async (id: string) => {
    setBusyId(id);
    setMessage(null);
    const result = await continuePreReservation(id);
    setBusyId(null);
    if (!result.success) {
      setError(result.message || "Conversion impossible");
      return;
    }
    setMessage("Commande créée et envoyée au fournisseur.");
    await load();
  };

  if (loading) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-amber-600" />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f3f6fb] px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/home"
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Accueil
          </Link>
          <h1 className="inline-flex items-center gap-2 text-xl font-bold text-slate-900">
            <ClipboardList className="h-5 w-5 text-amber-600" />
            Mes pré-réservations
          </h1>
        </div>

        {message ? (
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {message}
          </p>
        ) : null}
        {error ? (
          <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </p>
        ) : null}

        {rows.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
            Aucune pré-réservation. Sur un produit en rupture, cliquez sur
            « Pré-réserver ».
          </div>
        ) : (
          <div className="space-y-4">
            {rows.map((row) => (
              <article
                key={row.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {row.supplier?.name || "Fournisseur"}
                    </p>
                    <p className="text-xs text-slate-500">
                      {new Date(row.createdAt).toLocaleString("fr-FR")}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                      row.status === "available"
                        ? "bg-emerald-100 text-emerald-800"
                        : row.status === "converted"
                          ? "bg-blue-100 text-blue-800"
                          : row.status === "cancelled"
                            ? "bg-slate-100 text-slate-600"
                            : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {statusLabel[row.status]}
                  </span>
                </div>

                <div className="space-y-2">
                  {row.products.map((p) => (
                    <div
                      key={p.productId}
                      className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2"
                    >
                      <div className="h-12 w-12 overflow-hidden rounded-lg bg-slate-200">
                        {p.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={getMediaUrl(p.image) || ""}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {p.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {p.price.toLocaleString("fr-DZ")} DA
                        </p>
                      </div>
                      {row.status === "pending" || row.status === "available" ? (
                        <input
                          type="number"
                          min={1}
                          value={p.quantity}
                          disabled={busyId === row.id}
                          onChange={(e) =>
                            void handleQtyChange(
                              row,
                              p.productId,
                              Number(e.target.value)
                            )
                          }
                          className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-sm"
                        />
                      ) : (
                        <span className="text-sm font-semibold text-slate-700">
                          x{p.quantity}
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                {row.note ? (
                  <p className="mt-2 text-xs text-slate-500">Note : {row.note}</p>
                ) : null}

                <div className="mt-4 flex flex-wrap gap-2">
                  {row.status === "available" ? (
                    <button
                      type="button"
                      disabled={busyId === row.id}
                      onClick={() => void handleContinue(row.id)}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {busyId === row.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      Continuer → commande
                    </button>
                  ) : null}
                  {(row.status === "pending" || row.status === "available") && (
                    <button
                      type="button"
                      disabled={busyId === row.id}
                      onClick={() => void handleDelete(row.id)}
                      className="inline-flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                      Annuler
                    </button>
                  )}
                  {row.status === "converted" && row.orderId ? (
                    <Link
                      href="/orders"
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700"
                    >
                      Voir la commande
                    </Link>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
