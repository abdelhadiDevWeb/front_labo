"use client";

import { useState } from "react";
import Link from "next/link";
import { FileText, Lock } from "lucide-react";
import {
  getGuestUniqueDataEntries,
  getUniqueDataEntries,
} from "@/lib/unique-data-display";
import { isPriceFieldKey } from "@/lib/catalog-price";
import { isFicheTechniqueField } from "@/lib/catalog-form-fields";
import {
  isFicheTechniquePdfValue,
} from "@/lib/fiche-technique-url";
import { getMediaUrl } from "@/lib/media-url";
import AntiCapturePrice from "@/components/AntiCapturePrice";
import PdfViewerModal from "@/components/PdfViewerModal";

type Props = {
  data: Record<string, unknown> | null | undefined;
  max?: number;
  className?: string;
  excludeKeys?: string[];
  /** Hide prix / price fields (e.g. for guests). */
  hidePrices?: boolean;
  /** Render visible prix / price values with the anti-capture canvas. */
  protectPrices?: boolean;
  /**
   * Guests: only Nom, Conditionnement, DDP (if present) + login note.
   * Logged-in users: full unique_data (minus excludes / prices rules).
   */
  guestOnly?: boolean;
  loginHref?: string;
  /** Modal header tone when opening a fiche PDF */
  pdfTone?: "admin" | "supplier" | "neutral";
};

export default function UniqueDataFields({
  data,
  max = 8,
  className = "",
  excludeKeys,
  hidePrices = false,
  protectPrices = false,
  guestOnly = false,
  loginHref = "/login",
  pdfTone = "neutral",
}: Props) {
  const [pdfViewer, setPdfViewer] = useState<{ url: string; title: string } | null>(
    null
  );

  const entries = guestOnly
    ? getGuestUniqueDataEntries(data)
    : getUniqueDataEntries(data, { max, excludeKeys }).filter(
        ([key]) => !(hidePrices && isPriceFieldKey(key))
      );

  if (entries.length === 0 && !guestOnly) {
    return (
      <p className={`text-xs text-gray-400 ${className}`}>Aucune donnée disponible</p>
    );
  }

  return (
    <div className={`space-y-2 ${className}`}>
      {entries.length > 0 ? (
        <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 space-y-1.5 max-h-40 overflow-y-auto">
          {entries.map(([key, value]) => {
            const isFiche =
              isFicheTechniqueField(key) && isFicheTechniquePdfValue(value);
            const pdfUrl = isFiche ? getMediaUrl(String(value)) : "";

            return (
              <div
                key={key}
                className="flex justify-between gap-3 text-xs sm:text-sm border-b border-gray-100 last:border-0 pb-1 last:pb-0 items-center"
              >
                <span className="text-gray-500 font-medium shrink-0">{key}</span>
                {protectPrices && isPriceFieldKey(key) ? (
                  <AntiCapturePrice
                    text={String(value)}
                    fontSize={22}
                    color="#111827"
                    background="#f9fafb"
                    className="ml-auto"
                  />
                ) : isFiche && pdfUrl ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPdfViewer({ url: pdfUrl, title: key });
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] sm:text-xs font-semibold hover:bg-emerald-700 transition-colors shrink-0"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Voir le PDF
                  </button>
                ) : isFicheTechniqueField(key) ? (
                  <span className="text-gray-400 text-xs italic">Non disponible</span>
                ) : (
                  <span className="text-gray-900 text-right break-all font-semibold">
                    {value}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      ) : null}

      {guestOnly ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-700" />
          <p>
            Les détails complets sont visibles après connexion.{" "}
            <Link
              href={loginHref}
              className="font-semibold text-amber-950 underline underline-offset-2 hover:text-blue-700"
            >
              Se connecter
            </Link>
          </p>
        </div>
      ) : null}

      <PdfViewerModal
        open={Boolean(pdfViewer)}
        onClose={() => setPdfViewer(null)}
        url={pdfViewer?.url}
        title={pdfViewer?.title || "Fiche technique"}
        tone={pdfTone}
      />
    </div>
  );
}
