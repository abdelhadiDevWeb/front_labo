"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Minus, Plus, RotateCcw } from "lucide-react";
import {
  loadPdfJs,
  type PdfJsDocument,
  type PdfJsRenderTask,
} from "@/lib/load-pdfjs";

type Props = {
  /** Same-origin `/api/files/...` or absolute media URL */
  url: string;
  title?: string;
  className?: string;
  /** Show zoom controls (useful on phone) */
  showControls?: boolean;
};

const MIN_ZOOM = 0.7;
const MAX_ZOOM = 2.5;
/** Above this canvas size we lower the device-pixel-ratio (never below 1). */
const SOFT_MAX_CANVAS_PIXELS = 6_000_000;
/** Hard cap — some phones refuse or crash on bigger canvases. */
const HARD_MAX_CANVAS_PIXELS = 16_000_000;

/** One page of the document: a fixed-size frame that is filled with a canvas on demand. */
type PageSlot = {
  index: number;
  /** Page size in PDF points (scale 1). */
  width: number;
  height: number;
  el: HTMLDivElement;
  /** CSS scale the frame is currently sized for. */
  cssScale: number;
  /** CSS scale the canvas inside the frame was drawn for (0 = no canvas). */
  renderedScale: number;
  task: PdfJsRenderTask | null;
  failed: boolean;
};

/**
 * Renders a PDF as canvases via PDF.js.
 * Phones (and Android WebViews) download PDFs opened in <iframe>/<a> —
 * this keeps the file on-screen with no auto-download.
 *
 * Layout model (important for smoothness):
 * - Every page gets a fixed-size frame up front, so the scroll height is stable
 *   from the first frame and never "grows" while the user reads.
 * - Frames are NEVER wiped. Only pages near the viewport are drawn (one at a
 *   time); pages far away release their canvas to save phone memory.
 * - Only a change of container WIDTH or the zoom re-sizes the frames (height-only
 *   changes such as the mobile address bar are ignored) and the reading position
 *   is kept.
 */
export default function PdfInlineViewer({
  url,
  title = "PDF",
  className = "",
  showControls = true,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(1);
  const relayoutRef = useRef<(() => void) | null>(null);
  const titleRef = useRef(title);
  titleRef.current = title;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);
  /** User zoom relative to fit-width (1 = exact width). */
  const [zoom, setZoom] = useState(1);

  // Zoom change → re-size the frames (no reload, no wipe).
  useEffect(() => {
    zoomRef.current = zoom;
    relayoutRef.current?.();
  }, [zoom]);

  // Load the document once per URL and run the page engine.
  useEffect(() => {
    const scroll = scrollRef.current;
    const host = hostRef.current;
    if (!scroll || !host) return;

    let disposed = false;
    let doc: PdfJsDocument | null = null;
    const pages: PageSlot[] = [];
    /** Bumped on every re-layout so stale renders are dropped. */
    let generation = 0;
    let pumping = false;
    let repump = false;
    let rafId = 0;
    let resizeTimer: number | null = null;
    let appliedZoom = 0;
    let appliedWidth = 0;
    const abort = new AbortController();

    zoomRef.current = 1;
    setZoom(1);
    setLoading(true);
    setError(null);
    setPageCount(0);
    host.textContent = "";

    const cancelTasks = () => {
      for (const p of pages) {
        if (p.task) {
          try {
            p.task.cancel();
          } catch {
            /* already finished */
          }
          p.task = null;
        }
      }
    };

    const clearCanvas = (p: PageSlot) => {
      const canvas = p.el.querySelector("canvas");
      if (canvas) {
        // Release the bitmap right away (iOS keeps detached canvases alive otherwise).
        canvas.width = 0;
        canvas.height = 0;
      }
      while (p.el.firstChild) p.el.removeChild(p.el.firstChild);
      p.renderedScale = 0;
    };

    /** Next page near the viewport that needs drawing; also frees far-away canvases. */
    const pickNext = (): PageSlot | null => {
      const sr = scroll.getBoundingClientRect();
      if (sr.height <= 0) return null;
      const renderMargin = sr.height; // draw one extra screen above / below
      const keepMargin = sr.height * 3; // free canvases further than 3 screens away
      const centerY = sr.top + sr.height / 2;

      let best: PageSlot | null = null;
      let bestDist = Infinity;
      for (const p of pages) {
        const r = p.el.getBoundingClientRect();
        const gap =
          r.bottom < sr.top ? sr.top - r.bottom : r.top > sr.bottom ? r.top - sr.bottom : 0;
        if (gap > keepMargin) {
          if (!p.task && p.renderedScale !== 0) clearCanvas(p);
          continue;
        }
        if (gap > renderMargin) continue;
        if (p.failed || p.renderedScale === p.cssScale) continue;
        const dist = Math.abs((r.top + r.bottom) / 2 - centerY);
        if (dist < bestDist) {
          best = p;
          bestDist = dist;
        }
      }
      return best;
    };

    const renderPage = async (p: PageSlot, gen: number) => {
      const scale = p.cssScale;
      try {
        const page = await doc!.getPage(p.index + 1);
        if (disposed || gen !== generation) return;

        const cssW = p.width * scale;
        const cssH = p.height * scale;
        let dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (cssW * cssH * dpr * dpr > SOFT_MAX_CANVAS_PIXELS) {
          dpr = Math.max(1, Math.sqrt(SOFT_MAX_CANVAS_PIXELS / (cssW * cssH)));
        }
        if (cssW * cssH * dpr * dpr > HARD_MAX_CANVAS_PIXELS) {
          dpr = Math.sqrt(HARD_MAX_CANVAS_PIXELS / (cssW * cssH));
        }

        const viewport = page.getViewport({ scale: scale * dpr });
        // Draw off-screen, then swap in: the previous bitmap stays visible meanwhile.
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        canvas.style.cssText = "display:block;width:100%;height:100%";
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", `${titleRef.current} — page ${p.index + 1}`);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          p.failed = true;
          return;
        }

        const task = page.render({ canvasContext: ctx, viewport });
        p.task = task;
        try {
          await task.promise;
        } finally {
          if (p.task === task) p.task = null;
        }
        if (disposed || gen !== generation) return;

        const previous = p.el.querySelector("canvas");
        if (previous) {
          previous.width = 0;
          previous.height = 0;
        }
        while (p.el.firstChild) p.el.removeChild(p.el.firstChild);
        p.el.appendChild(canvas);
        p.renderedScale = scale;
      } catch (err) {
        if ((err as { name?: string } | null)?.name === "RenderingCancelledException") return;
        if (disposed) return;
        console.error("[PdfInlineViewer] page render failed", p.index + 1, err);
        p.failed = true;
      }
    };

    /** Draws pages one at a time (nearest to the viewport first). */
    const schedulePump = () => {
      if (disposed) return;
      if (pumping) {
        repump = true;
        return;
      }
      pumping = true;
      void (async () => {
        try {
          for (;;) {
            if (disposed) return;
            repump = false;
            const next = pickNext();
            if (!next) {
              if (repump) continue;
              return;
            }
            await renderPage(next, generation);
          }
        } finally {
          pumping = false;
          if (repump && !disposed) schedulePump();
        }
      })();
    };

    /** Size every page frame for the current width + zoom, keeping the reading position. */
    const relayout = () => {
      if (disposed || pages.length === 0) return;
      const zoomNow = zoomRef.current;
      const width = scroll.clientWidth;
      if (width <= 0) return; // not laid out yet — the ResizeObserver will call us again
      if (zoomNow === appliedZoom && Math.abs(width - appliedWidth) < 2) return;

      const cs = getComputedStyle(host);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const avail = Math.max(200, width - padX);

      // Anchor on the centre of the viewport so zoom / rotate doesn't jump.
      const prevH = scroll.scrollHeight;
      const prevW = scroll.scrollWidth;
      const anchorY = prevH > 0 ? (scroll.scrollTop + scroll.clientHeight / 2) / prevH : 0;
      const anchorX = prevW > 0 ? (scroll.scrollLeft + scroll.clientWidth / 2) / prevW : 0;

      generation += 1;
      cancelTasks();
      for (const p of pages) {
        const cssScale = (avail / p.width) * zoomNow;
        p.cssScale = cssScale;
        p.failed = false;
        p.el.style.width = `${Math.floor(p.width * cssScale)}px`;
        p.el.style.height = `${Math.floor(p.height * cssScale)}px`;
      }
      appliedZoom = zoomNow;
      appliedWidth = width;

      if (prevH > 0) {
        scroll.scrollTop = anchorY * scroll.scrollHeight - scroll.clientHeight / 2;
        scroll.scrollLeft = anchorX * scroll.scrollWidth - scroll.clientWidth / 2;
      }
      schedulePump();
    };
    relayoutRef.current = relayout;

    const onScroll = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        schedulePump();
      });
    };
    scroll.addEventListener("scroll", onScroll, { passive: true });

    const ro = new ResizeObserver(() => {
      if (Math.abs(scroll.clientWidth - appliedWidth) < 2) {
        // Height-only change (mobile address bar, keyboard…): nothing to re-size,
        // just make sure the newly visible area gets drawn.
        schedulePump();
        return;
      }
      if (resizeTimer != null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        relayout();
      }, 100);
    });
    ro.observe(scroll);

    const load = async () => {
      try {
        const response = await fetch(url, {
          credentials: "include",
          cache: "no-store",
          signal: abort.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const buffer = await response.arrayBuffer();
        if (disposed) return;

        const pdfjs = await loadPdfJs();
        if (disposed) return;

        const loaded = await pdfjs.getDocument({ data: buffer }).promise;
        if (disposed) {
          void loaded.destroy().catch(() => {});
          return;
        }
        doc = loaded;

        // Page sizes only (no drawing) so every frame has its final height immediately.
        const sizes = await Promise.all(
          Array.from({ length: loaded.numPages }, async (_, i) => {
            const page = await loaded.getPage(i + 1);
            const vp = page.getViewport({ scale: 1 });
            return { width: Math.max(1, vp.width), height: Math.max(1, vp.height) };
          })
        );
        if (disposed) return;

        sizes.forEach((size, i) => {
          const el = document.createElement("div");
          el.className =
            "relative mb-3 shrink-0 overflow-hidden rounded-lg bg-white shadow-sm ring-1 ring-black/5 sm:mb-4";
          const hint = document.createElement("div");
          hint.className =
            "absolute inset-0 flex items-center justify-center text-xs font-medium text-zinc-300";
          hint.textContent = `Page ${i + 1}`;
          el.appendChild(hint);
          host.appendChild(el);
          pages.push({
            index: i,
            width: size.width,
            height: size.height,
            el,
            cssScale: 1,
            renderedScale: 0,
            task: null,
            failed: false,
          });
        });

        setPageCount(loaded.numPages);
        relayout();
        setLoading(false);
      } catch (err) {
        if (disposed || (err as { name?: string } | null)?.name === "AbortError") return;
        console.error("[PdfInlineViewer]", err);
        setError(
          "Impossible d'afficher le PDF ici. Réessayez ou vérifiez que le fichier existe."
        );
        setLoading(false);
      }
    };
    void load();

    return () => {
      disposed = true;
      generation += 1;
      abort.abort();
      if (resizeTimer != null) window.clearTimeout(resizeTimer);
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      scroll.removeEventListener("scroll", onScroll);
      cancelTasks();
      relayoutRef.current = null;
      host.textContent = "";
      if (doc) void doc.destroy().catch(() => {});
    };
  }, [url]);

  const bumpZoom = (delta: number) => {
    setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((z + delta) * 10) / 10)));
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
              disabled={loading || zoom <= MIN_ZOOM}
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
              disabled={loading || zoom >= MAX_ZOOM}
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
        className="relative min-h-0 flex-1 overflow-auto overscroll-contain"
        // Reserve the scrollbar space so the scrollbar appearing never changes the width.
        style={{ scrollbarGutter: "stable both-edges" }}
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
          className="flex w-max min-w-full flex-col items-center px-2 py-3 sm:px-4 sm:py-4"
          role="document"
          aria-label={title}
          aria-busy={loading}
        />
      </div>
    </div>
  );
}
