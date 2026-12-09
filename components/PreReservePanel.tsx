"use client";

import { useState } from "react";
import Link from "next/link";
import { ClipboardList, Loader2, Trash2, X } from "lucide-react";
import { usePreReserve } from "@/contexts/PreReserveContext";
import { createPreReservation } from "@/lib/api";
import { getMediaUrl } from "@/lib/media-url";

export default function PreReservePanel() {
  const {
    items,
    isOpen,
    closeDrawer,
    setQuantity,
    removeItem,
    clear,
    count,
  } = usePreReserve();
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async () => {
    if (items.length === 0 || submitting) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    const result = await createPreReservation({
      products: items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
      })),
      note: note.trim() || undefined,
    });
    setSubmitting(false);
    if (!result.success) {
      setError(result.message || "Échec de la pré-réservation");
      return;
    }
    setSuccess("Pré-réservation envoyée au fournisseur.");
    clear();
    setNote("");
  };

  return (
    <div className="fixed inset-0 z-[120] flex justify-end">
      <button
        type="button"
        className="absolute inset-0 bg-black/40"
        aria-label="Fermer"
        onClick={closeDrawer}
      />
      <aside className="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-amber-600" />
            <h2 className="text-base font-bold text-slate-900">
              Pré-réservation ({count})
            </h2>
          </div>
          <button
            type="button"
            onClick={closeDrawer}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {items.length === 0 ? (
            <p className="text-sm text-slate-500">
              Aucun produit. Ajoutez des articles en rupture depuis le catalogue.
            </p>
          ) : (
            items.map((item) => (
              <div
                key={item.productId}
                className="flex gap-3 rounded-xl border border-slate-200 p-3"
              >
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                  {item.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={getMediaUrl(item.image) || ""}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {item.name}
                  </p>
                  <p className="text-xs text-slate-500">
                    {item.price.toLocaleString("fr-DZ")} DA
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <label className="text-xs text-slate-600">Qté</label>
                    <input
                      type="number"
                      min={1}
                      value={item.quantity}
                      onChange={(e) =>
                        setQuantity(item.productId, Number(e.target.value))
                      }
                      className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => removeItem(item.productId)}
                      className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      aria-label="Retirer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}

          {items.length > 0 ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Note (optionnel)
              </label>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, 1000))}
                rows={3}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-amber-500"
                placeholder="Précisions pour le fournisseur…"
              />
            </div>
          ) : null}

          {error ? (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          ) : null}
          {success ? (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              {success}{" "}
              <Link
                href="/pre-reservations"
                className="font-semibold underline"
                onClick={closeDrawer}
              >
                Voir mes pré-réservations
              </Link>
            </p>
          ) : null}
        </div>

        <div className="border-t border-slate-200 p-4">
          <button
            type="button"
            disabled={items.length === 0 || submitting}
            onClick={() => void handleSubmit()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-3 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : null}
            Envoyer la pré-réservation
          </button>
        </div>
      </aside>
    </div>
  );
}
