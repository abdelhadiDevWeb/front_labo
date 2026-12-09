"use client";

import { useCallback, useEffect, useState } from "react";
import { ClipboardList, Loader2 } from "lucide-react";
import {
  getSupplierPreReservations,
  type PreReservation,
} from "@/lib/api";
import { useRealtimeEvents } from "@/hooks/useRealtimeEvents";

export default function SupplierPreReservationsPage() {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<PreReservation[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await getSupplierPreReservations();
    if (!result.success) {
      setError(result.message || "Chargement impossible");
      setRows([]);
      return;
    }
    setError(null);
    setRows(result.data?.preReservations || []);
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
      setLoading(false);
    })();
  }, [load]);

  useRealtimeEvents(true, {
    preReservationCreated: () => void load(),
    preReservationUpdated: () => void load(),
    preReservationCancelled: () => void load(),
  });

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-green-700" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
      <div className="flex items-center gap-2">
        <ClipboardList className="h-5 w-5 text-amber-600" />
        <h1 className="text-xl font-bold text-slate-900">Pré-réservations</h1>
      </div>
      <p className="text-sm text-slate-600">
        Demandes des laboratoires sur vos produits en rupture. Lorsqu&apos;vous
        remettez du stock, ils sont notifiés pour continuer (commande) ou
        annuler.
      </p>

      {error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          Aucune pré-réservation active.
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <article
              key={row.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">
                    {row.lab?.name || "Laboratoire"}
                  </p>
                  <p className="text-xs text-slate-500">
                    {new Date(row.createdAt).toLocaleString("fr-FR")}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    row.status === "available"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {row.status === "available"
                    ? "Stock dispo — en attente labo"
                    : "En attente de stock"}
                </span>
              </div>
              <ul className="space-y-1 text-sm text-slate-700">
                {row.products.map((p) => (
                  <li key={p.productId}>
                    {p.name} — x{p.quantity} (
                    {(p.price * p.quantity).toLocaleString("fr-DZ")} DA)
                  </li>
                ))}
              </ul>
              {row.note ? (
                <p className="mt-2 text-xs text-slate-500">Note : {row.note}</p>
              ) : null}
              <p className="mt-2 text-sm font-semibold text-slate-900">
                Total : {row.total.toLocaleString("fr-DZ")} DA
              </p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
