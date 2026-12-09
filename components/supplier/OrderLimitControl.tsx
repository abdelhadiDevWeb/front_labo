"use client";

import { useEffect, useState } from "react";
import { Gauge, Loader2 } from "lucide-react";
import { setCatalogOrderLimit } from "@/lib/api";

type Props = {
  kind: "product" | "machine";
  itemId: string;
  initialMaxOrderQty?: number | null;
  className?: string;
  onSaved?: (maxOrderQty: number | null) => void;
};

export default function OrderLimitControl({
  kind,
  itemId,
  initialMaxOrderQty = null,
  className,
  onSaved,
}: Props) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(
    initialMaxOrderQty != null && initialMaxOrderQty > 0
      ? String(initialMaxOrderQty)
      : ""
  );
  const [current, setCurrent] = useState<number | null>(
    initialMaxOrderQty != null && initialMaxOrderQty > 0
      ? initialMaxOrderQty
      : null
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const next =
      initialMaxOrderQty != null && initialMaxOrderQty > 0
        ? initialMaxOrderQty
        : null;
    setCurrent(next);
    if (!open) setValue(next != null ? String(next) : "");
  }, [initialMaxOrderQty, open]);

  const handleSave = async (clear = false) => {
    setSaving(true);
    setError(null);
    setSuccess(null);

    let next: number | null = null;
    if (!clear) {
      const n = parseInt(value, 10);
      if (!Number.isFinite(n) || n < 1) {
        setSaving(false);
        setError("Entrez une limite ≥ 1, ou retirez la limite.");
        return;
      }
      next = n;
    }

    const result = await setCatalogOrderLimit(kind, itemId, next);
    setSaving(false);
    if (!result.success) {
      setError(result.message || "Enregistrement impossible");
      return;
    }

    const saved = result.data?.maxOrderQty ?? next;
    setCurrent(saved);
    setValue(saved != null ? String(saved) : "");
    setSuccess(
      saved != null
        ? `Limite enregistrée : ${saved} / commande`
        : "Limite retirée"
    );
    onSaved?.(saved);
    setOpen(false);
  };

  return (
    <div className={className}>
      {!open ? (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setError(null);
            setSuccess(null);
          }}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl border-2 border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-green-600 hover:text-green-800"
        >
          <Gauge className="h-4 w-4" />
          {current != null
            ? `Limite commande : ${current}`
            : "Limiter la quantité"}
        </button>
      ) : (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-medium text-slate-600">
            Quantité max par commande labo (laisse vide pour retirer)
          </p>
          <input
            type="number"
            min={1}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Ex: 10"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-green-600"
          />
          {error ? (
            <p className="text-xs text-red-600">{error}</p>
          ) : null}
          {success ? (
            <p className="text-xs text-emerald-700">{success}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(false)}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-green-700 px-3 py-2 text-xs font-bold text-white hover:bg-green-800 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Enregistrer
            </button>
            {current != null ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave(true)}
                className="rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 disabled:opacity-50"
              >
                Retirer
              </button>
            ) : null}
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
              className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100"
            >
              Annuler
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
