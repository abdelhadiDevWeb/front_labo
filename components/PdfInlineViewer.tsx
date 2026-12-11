"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Minus, Plus, RotateCcw } from "lucide-react";
import { loadPdfJs } from "@/lib/load-pdfjs";

type Props = {
  /** Same-origin `/api/files/...` or absolute media URL */
  url: string;
  title?: string;
  className?: string;
  /** Show zoom controls (useful on phone) */
  showControls?: boolean;
};

type PdfDoc = {
  numPages: number;
  getPage: (n: number) => Promise<{
    getViewport: (opts: { scale: number }) => {
      width: number;
      height: number;
    };
    render: (opts: {
      canvasContext: CanvasRenderingContext2D;
      viewport: { width: number; height: number };
    }) => { promise: Promise<void> };
  }>;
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
  showControls = true,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<PdfDoc | null>(null);
  const renderGen = useRef(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);
  /** User zoom relative to fit-width (1 = exact width). */
  const [zoom, setZoom] = useState(1);

  const paintPages = useCallback(async (doc: PdfDoc, zoomFactor: number) => {
    const host = hostRef.current;
    const scroll = scrollRef.current;
    if (!host || !scroll) return;

    const gen = ++renderGen.current;
    host.innerHTML = "";

    const cssWidth = Math.max(
      280,
      Math.floor(scroll.clientWidth || window.innerWidth || 360)
    );
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    for (let n = 1; n <= doc.numPages; n++) {
      if (gen !== renderGen.current) return;

      const page = await doc.getPage(n);
      const unscaled = page.getViewport({ scale: 1 });
      // Fit page width to the scroll area, then apply user zoom.
      const fit = (cssWidth - 16) / unscaled.width;
      const cssScale = fit * zoomFactor;
      const viewport = page.getViewport({ scale: cssScale * dpr });

      const wrap = document.createElement("div");
      wrap.className =
        "mx-auto mb-3 w-full overflow-x-auto overscroll-x-contain rounded-lg bg-white shadow-sm ring-1 ring-black/5 sm:mb-4";
      wrap.style.maxWidth = `${Math.ceil(unscaled.width * cssScale)}px`;

      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;

      canvas.width = viewport.width;
      canvas.height = viewport.height;
      canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
      canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
      canvas.className = "block max-w-none";
      canvas.setAttribute("aria-label", `${title} — page ${n}`);

      wrap.appendChild(canvas);
      host.appendChild(wrap);

      await page.render({ canvasContext: ctx, viewport }).promise;
    }
  }, [title]);

  // Load document once per URL.
  useEffect(() => {
    let cancelled = false;
    docRef.current = null;
    setZoom(1);
    setLoading(true);
    setError(null);
    setPageCount(0);
    if (hostRef.current) hostRef.current.innerHTML = "";

    const load = async () => {
      try {
        const response = await fetch(url, {
          credentials: "include",
          cache: "no-store",
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const buffer = await response.arrayBuffer();
        if (cancelled) return;

        const pdfjs = await loadPdfJs();
        if (cancelled) return;

        const doc = await pdfjs.getDocument({ data: buffer }).promise;
        if (cancelled) return;

        docRef.current = doc as PdfDoc;
        setPageCount(doc.numPages);
        await paintPages(doc as PdfDoc, 1);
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

    void load();

    return () => {
      cancelled = true;
      renderGen.current += 1;
      docRef.current = null;
      if (hostRef.current) hostRef.current.innerHTML = "";
    };
  }, [url, paintPages]);

  // Re-paint on zoom or container resize.
  useEffect(() => {
    const doc = docRef.current;
    const scroll = scrollRef.current;
    if (!doc || !scroll || loading || error) return;

    let timer: number | null = null;
    const schedule = () => {
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void paintPages(doc, zoom);
      }, 120);
    };

    schedule();

    const ro = new ResizeObserver(schedule);
    ro.observe(scroll);

    return () => {
      if (timer != null) window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [zoom, loading, error, paintPages]);

  const bumpZoom = (delta: number) => {
    setZoom((z) => Math.min(2.5, Math.max(0.7, Math.round((z + delta) * 10) / 10)));
  };

  return (
    <div className={`relative flex min-h-0 flex-1 flex-col bg-zinc-200 ${className}`}>
      {showControls && !error ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-300/80 bg-zinc-100 px-3 py-2">
          <p className="truncate text-xs font-medium text-zinc-600 sm:text-sm">
            {loading
              ? "Chargement…"
              : pageCount > 0
                ? `${pageCount} page${pageCount > 1 ? "s" : ""}`
                : ""}
          </p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => bumpZoom(-0.15)}
              disabled={loading || zoom <= 0.7}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white text-zinc-700 shadow-sm ring-1 ring-zinc-300 disabled:opacity-40"
              aria-label="Zoom arrière"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              disabled={loading || zoom === 1}
              className="inline-flex h-9 min-w-[3.25rem] items-center justify-center rounded-lg bg-white px-2 text-xs font-semibold text-zinc-700 shadow-sm ring-1 ring-zinc-300 disabled:opacity-40"
              aria-label="Réinitialiser le zoom"
              title="Ajuster à la largeur"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => bumpZoom(0.15)}
              disabled={loading || zoom >= 2.5}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white text-zinc-700 shadow-sm ring-1 ring-zinc-300 disabled:opacity-40"
              aria-label="Zoom avant"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              disabled={loading}
              className="ml-0.5 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white text-zinc-700 shadow-sm ring-1 ring-zinc-300 disabled:opacity-40 sm:hidden"
              aria-label="Ajuster à l'écran"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}

      <div
        ref={scrollRef}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {loading && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-zinc-200/95 text-sm text-zinc-600">
            <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
            Chargement du PDF…
          </div>
        )}
        {error && (
          <div className="flex min-h-[12rem] items-center justify-center p-6 text-center text-sm text-red-600">
            {error}
          </div>
        )}
        <div
          ref={hostRef}
          className="px-2 py-3 sm:px-4 sm:py-4"
          role="document"
          aria-label={title}
          aria-busy={loading}
        />
      </div>
    </div>
  );
}
