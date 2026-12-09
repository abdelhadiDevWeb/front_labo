"use client";

/**
 * Sponsored banner under the header — 200px full-bleed slides.
 * Image and video sponsors share the same framed look; click opens a
 * lightbox with all images (and video when present) + product CTA.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  PlayCircle,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { getSponsoredProducts, SponsoredPublicProduct } from "@/lib/api";
import { getMediaUrl } from "@/lib/media-url";
import { catalogItemHref } from "@/lib/catalog-item";
import CatalogPrice from "@/components/CatalogPrice";

const AUTO_MS = 5500;
/** A video slide advances when the video ends, or after this cap for long videos. */
const VIDEO_MAX_MS = 45_000;

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function collectImageUrls(product: SponsoredPublicProduct): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const push = (raw?: string | null) => {
    if (!raw) return;
    const url = getMediaUrl(raw);
    if (!url || seen.has(url)) return;
    seen.add(url);
    urls.push(url);
  };
  push(product.sponsorImage);
  for (const image of product.images || []) push(image);
  return urls;
}

type LightboxState = {
  href: string | null;
  product: SponsoredPublicProduct;
  videoSrc: string | null;
  images: string[];
};

function SponsorLightbox({
  href,
  product,
  videoSrc,
  images,
  onClose,
}: LightboxState & { onClose: () => void }) {
  const isFiche = Boolean(product.isFiche || product.itemType === "fiche" || !href);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    videoSrc ? "loading" : "ready"
  );
  const [imageIndex, setImageIndex] = useState(0);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const subtitle = [product.supplier?.name, product.brand, product.category]
    .filter(Boolean)
    .join(" · ");

  const hasImages = images.length > 0;
  const currentImage = hasImages ? images[Math.min(imageIndex, images.length - 1)] : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (!hasImages || videoSrc) return;
      if (e.key === "ArrowLeft") {
        setImageIndex((i) => (i - 1 + images.length) % images.length);
      }
      if (e.key === "ArrowRight") {
        setImageIndex((i) => (i + 1) % images.length);
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose, hasImages, videoSrc, images.length]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${videoSrc ? "Vidéo" : "Images"} — ${product.name}`}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-3 sm:p-6 backdrop-blur-md animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl overflow-hidden rounded-2xl bg-neutral-950 shadow-2xl ring-1 ring-white/10 animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <span className="mb-1 inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white">
              <Sparkles className="h-3 w-3 text-amber-300" />
              Publicité
            </span>
            <h3 className="truncate text-base font-bold text-white sm:text-lg">{product.name}</h3>
            {subtitle ? <p className="truncate text-xs text-white/60 sm:text-sm">{subtitle}</p> : null}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-full bg-white/10 p-2 text-white transition-colors hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            aria-label="Fermer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative aspect-video max-h-[70vh] w-full bg-black">
          {videoSrc ? (
            <>
              {status !== "error" ? (
                <video
                  src={videoSrc}
                  className="absolute inset-0 h-full w-full object-contain"
                  controls
                  autoPlay
                  playsInline
                  onCanPlay={() => setStatus("ready")}
                  onError={() => setStatus("error")}
                />
              ) : null}
              {status === "loading" ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <Loader2 className="h-10 w-10 animate-spin text-white/70" />
                </div>
              ) : null}
              {status === "error" ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-white/80">
                  <AlertCircle className="h-10 w-10 text-red-400" />
                  <p className="text-sm font-medium">Impossible de lire cette vidéo.</p>
                </div>
              ) : null}
            </>
          ) : currentImage ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={currentImage}
                alt={`${product.name} — image ${imageIndex + 1}`}
                className="absolute inset-0 h-full w-full object-contain"
              />
              {images.length > 1 ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setImageIndex((i) => (i - 1 + images.length) % images.length)
                    }
                    className="absolute left-2 top-1/2 z-[2] -translate-y-1/2 rounded-full bg-black/55 p-2 text-white backdrop-blur-sm hover:bg-black/75"
                    aria-label="Image précédente"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageIndex((i) => (i + 1) % images.length)}
                    className="absolute right-2 top-1/2 z-[2] -translate-y-1/2 rounded-full bg-black/55 p-2 text-white backdrop-blur-sm hover:bg-black/75"
                    aria-label="Image suivante"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                  <div className="absolute bottom-3 left-1/2 z-[2] flex -translate-x-1/2 gap-1.5">
                    {images.map((url, i) => (
                      <button
                        key={url}
                        type="button"
                        onClick={() => setImageIndex(i)}
                        className={`h-1.5 rounded-full transition-all ${
                          i === imageIndex ? "w-5 bg-white" : "w-1.5 bg-white/40 hover:bg-white/70"
                        }`}
                        aria-label={`Image ${i + 1}`}
                        aria-current={i === imageIndex}
                      />
                    ))}
                  </div>
                </>
              ) : null}
            </>
          ) : (
            <div className="absolute inset-0 flex items-center justify-center">
              <ImageIcon className="h-10 w-10 text-neutral-500" />
            </div>
          )}
        </div>

        {!videoSrc && images.length > 1 ? (
          <div className="flex gap-2 overflow-x-auto border-t border-white/10 px-4 py-3 sm:px-5">
            {images.map((url, i) => (
              <button
                key={url}
                type="button"
                onClick={() => setImageIndex(i)}
                className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-lg ring-2 transition ${
                  i === imageIndex ? "ring-white" : "ring-transparent opacity-70 hover:opacity-100"
                }`}
                aria-label={`Miniature ${i + 1}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        ) : null}

        <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          {isFiche ? (
            <p className="text-sm font-medium text-white/80">Publicité image</p>
          ) : (
            <CatalogPrice
              amount={product.price}
              className="text-lg font-bold text-white"
              lockedClassName="text-sm font-medium text-white/70"
            />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-lg border border-white/20 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10 sm:flex-none"
            >
              Fermer
            </button>
            {href ? (
              <Link
                href={href}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-neutral-900 transition-colors hover:bg-neutral-100 sm:flex-none"
              >
                Voir l&apos;annonce
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

const mediaFrameClass =
  "absolute left-0 top-0 h-full w-full cursor-pointer object-cover sm:left-auto sm:right-12 sm:top-3 sm:h-[176px] sm:w-auto sm:aspect-video sm:rounded-xl sm:bg-black sm:object-contain sm:shadow-2xl sm:ring-1 sm:ring-white/15";

export default function HomeSponsoredHero() {
  const [products, setProducts] = useState<SponsoredPublicProduct[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [failedVideos, setFailedVideos] = useState<Set<string>>(() => new Set());
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const activeVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await getSponsoredProducts();
        if (cancelled) return;
        if (result.success && result.data?.products?.length) {
          setProducts(shuffleArray(result.data.products));
        } else {
          setProducts([]);
        }
      } catch {
        if (!cancelled) setProducts([]);
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const count = products.length;
  const go = useCallback(
    (dir: 1 | -1) => {
      if (count < 2) return;
      setIndex((i) => (i + dir + count) % count);
    },
    [count]
  );

  const videoSrcFor = useCallback(
    (p: SponsoredPublicProduct | undefined) =>
      p?.sponsorVideo && !failedVideos.has(p.id) ? getMediaUrl(p.sponsorVideo) || null : null,
    [failedVideos]
  );

  const currentIsVideo = Boolean(videoSrcFor(products[index]));

  useEffect(() => {
    if (count < 2 || paused || lightbox) return;
    const id = window.setTimeout(() => go(1), currentIsVideo ? VIDEO_MAX_MS : AUTO_MS);
    return () => window.clearTimeout(id);
  }, [count, paused, lightbox, go, index, currentIsVideo]);

  useEffect(() => {
    const video = activeVideoRef.current;
    if (!video) return;
    video.muted = muted;
    if (lightbox) video.pause();
    else void video.play().catch(() => {});
  }, [muted, lightbox, index]);

  const closeLightbox = useCallback(() => setLightbox(null), []);

  const product = products[index];
  const currentVideoSrc = videoSrcFor(product);
  const currentImages = useMemo(
    () => (product ? collectImageUrls(product) : []),
    [product]
  );

  const openLightbox = useCallback(
    (p: SponsoredPublicProduct) => {
      const href = catalogItemHref(p.itemType, p.id);
      const videoSrc =
        (p.sponsorVideo && !failedVideos.has(p.id) ? getMediaUrl(p.sponsorVideo) : null) ||
        (p.video ? getMediaUrl(p.video) : null) ||
        null;
      const images = collectImageUrls(p);
      if (!videoSrc && images.length === 0) return;
      setLightbox({ href, product: p, videoSrc, images });
    },
    [failedVideos]
  );

  // First paint: nothing. After API: show only if there are sponsors.
  if (!loaded || count === 0) return null;
  if (!product) return null;

  const isFiche = Boolean(product.isFiche || product.itemType === "fiche");
  const detail = isFiche
    ? product.supplier?.name || ""
    : [product.brand, product.category].filter(Boolean).join(" · ");
  const canOpenLightbox = Boolean(currentVideoSrc || currentImages.length > 0);

  return (
    <section
      id="sponsored-section"
      className="relative h-[140px] sm:h-[200px] border-b border-neutral-200 scroll-mt-24"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="relative h-full overflow-hidden bg-neutral-900">
        {products.map((p, i) => {
          const src = (p.sponsorImage || p.images?.[0])
            ? getMediaUrl(p.sponsorImage || p.images![0])
            : null;
          const videoSrc = videoSrcFor(p);
          const active = i === index;
          return (
            <div
              key={p.id}
              className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                active ? "opacity-100 z-[1]" : "opacity-0 z-0"
              }`}
              aria-hidden={!active}
            >
              {src ? (
                // Blurred backdrop for both image and video framed slides
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={src}
                  alt=""
                  className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-2xl"
                />
              ) : (
                <div className="absolute inset-0 bg-neutral-800" />
              )}

              {videoSrc ? (
                active ? (
                  <video
                    ref={activeVideoRef}
                    src={videoSrc}
                    poster={src ?? undefined}
                    className={mediaFrameClass}
                    autoPlay
                    muted={muted}
                    loop={count < 2}
                    playsInline
                    preload="metadata"
                    onClick={() => openLightbox(p)}
                    onEnded={() => go(1)}
                    onError={() => setFailedVideos((prev) => new Set(prev).add(p.id))}
                  />
                ) : null
              ) : src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={src}
                  alt={p.name}
                  className={mediaFrameClass}
                  onClick={() => openLightbox(p)}
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  <ImageIcon className="h-8 w-8 text-neutral-500" />
                </div>
              )}
            </div>
          );
        })}

        <div
          className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-r from-black/80 via-black/30 to-transparent sm:via-black/40 sm:to-transparent"
          aria-hidden
        />

        <div className="relative z-[3] flex h-full items-center max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pointer-events-none">
          <div className="min-w-0 flex-1 pr-10 pointer-events-auto sm:pr-[360px]">
            <div className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm border border-white/20 mb-1">
              <Sparkles className="h-3 w-3 text-amber-300" />
              Publicité
            </div>
            <h2 className="text-sm sm:text-base md:text-lg font-bold text-white leading-tight line-clamp-1 drop-shadow">
              {product.name}
            </h2>
            {detail ? (
              <p className="mt-0.5 text-[11px] sm:text-xs text-white/70 line-clamp-1">{detail}</p>
            ) : null}
            <div className="mt-1.5 flex flex-wrap items-center gap-2 sm:gap-3">
              {!isFiche ? (
                <CatalogPrice
                  amount={product.price}
                  className="text-sm sm:text-base font-bold text-white"
                  lockedClassName="text-[11px] font-medium text-white/80"
                  linkToLogin={false}
                />
              ) : null}
              {canOpenLightbox ? (
                <button
                  type="button"
                  onClick={() => openLightbox(product)}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2 py-1 sm:px-3 text-[11px] sm:text-xs font-semibold text-white shadow-lg shadow-rose-900/30 active:bg-rose-700 sm:hover:bg-rose-700 transition-colors"
                >
                  {currentVideoSrc ? (
                    <PlayCircle className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  ) : (
                    <ImageIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  )}
                  {currentVideoSrc ? "Vidéo" : "Images"}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {canOpenLightbox ? (
          <div className="absolute bottom-4 right-10 sm:bottom-5 sm:right-14 z-[4] flex gap-1.5">
            {currentVideoSrc ? (
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="rounded-full bg-black/55 p-1.5 text-white backdrop-blur-sm hover:bg-black/75"
                aria-label={muted ? "Activer le son" : "Couper le son"}
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => openLightbox(product)}
              className="rounded-full bg-black/55 p-1.5 text-white backdrop-blur-sm hover:bg-black/75"
              aria-label={currentVideoSrc ? "Agrandir la vidéo" : "Voir les images"}
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              className="absolute left-1 sm:left-2 top-1/2 z-[4] -translate-y-1/2 rounded-full bg-black/40 p-1 text-white backdrop-blur-sm hover:bg-black/60"
              aria-label="Précédent"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              className="absolute right-1 sm:right-2 top-1/2 z-[4] -translate-y-1/2 rounded-full bg-black/40 p-1 text-white backdrop-blur-sm hover:bg-black/60"
              aria-label="Suivant"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <div className="absolute bottom-1.5 left-1/2 z-[4] flex -translate-x-1/2 gap-1">
              {products.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setIndex(i)}
                  className={`h-1 rounded-full transition-all ${
                    i === index ? "w-4 bg-white" : "w-1 bg-white/40 hover:bg-white/70"
                  }`}
                  aria-label={`Slide ${i + 1}`}
                  aria-current={i === index}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {lightbox ? <SponsorLightbox {...lightbox} onClose={closeLightbox} /> : null}
    </section>
  );
}
