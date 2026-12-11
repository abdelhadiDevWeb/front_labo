"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { loadPdfJs } from "@/lib/load-pdfjs";

type Props = {
  /** Same-origin `/api/files/...` or absolute media URL */
  url: string;
  title?: string;
  className?: string;
};

/**
 * Renders a PDF as canvases via PDF.js.
 * Phones (and Android WebViews) download PDFs opened in <iframe>/<a> —
 * this keeps the file on-screen with no auto-download.
 */
export default function PdfInlineViewer({
  url,
  title = "PDF",
  className = "",
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;

    const render = async () => {
      if (!host) return;
      host.innerHTML = "";
      setLoading(true);
      setError(null);
      setPageCount(0);

      try {
        const response = await fetch(url, {
          credentials: "include",
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const buffer = await response.arrayBuffer();
        if (cancelled) return;

        const pdfjs = await loadPdfJs();
        if (cancelled) return;

        const doc = await pdfjs.getDocument({ data: buffer }).promise;
        if (cancelled) return;
        setPageCount(doc.numPages);

        // Fit width on phones; sharper on desktop.
        const baseWidth = host.clientWidth || window.innerWidth || 360;

        for (let n = 1; n <= doc.numPages; n++) {
          if (cancelled) return;
          const page = await doc.getPage(n);
          const unscaled = page.getViewport({ scale: 1 });
          const scale = Math.min(2, Math.max(0.9, (baseWidth - 24) / unscaled.width));
          const viewport = page.getViewport({ scale });

          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;

          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.className =
            "mx-auto mb-3 block max-w-full h-auto rounded-md bg-white shadow-sm";
          canvas.setAttribute("aria-label", `${title} — page ${n}`);
          host.appendChild(canvas);

          await page.render({ canvasContext: ctx, viewport }).promise;
        }

        if (!cancelled) setLoading(false);
      } catch (err) {
        console.error("[PdfInlineViewer]", err);
        if (!cancelled) {
          setError(
            "Impossible d'afficher le PDF ici. Réessayez ou vérifiez que le fichier existe."
          );
          setLoading(false);
        }
      }
    };

    void render();

    return () => {
      cancelled = true;
      if (host) host.innerHTML = "";
    };
  }, [url, title]);

  return (
    <div className={`relative overflow-auto overscroll-contain bg-gray-100 ${className}`}>
      {loading && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-gray-100/90 text-sm text-gray-600">
          <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
          Chargement du PDF…
        </div>
      )}
      {error && (
        <div className="flex min-h-[12rem] items-center justify-center p-4 text-center text-sm text-red-600">
          {error}
        </div>
      )}
      <div
        ref={hostRef}
        className="p-2 sm:p-4"
        role="document"
        aria-label={title}
        aria-busy={loading}
      />
      {!loading && !error && pageCount > 0 && (
        <p className="pb-3 text-center text-xs text-gray-500">
          {pageCount} page{pageCount > 1 ? "s" : ""}
        </p>
      )}
    </div>
  );
}
