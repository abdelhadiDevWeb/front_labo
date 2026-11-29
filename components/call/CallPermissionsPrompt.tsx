"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Mic, Phone, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { getMediaStream, stopMediaStream } from "@/lib/webrtc";

const STORAGE_KEY = "ml:call-access-asked";

type Stored = "yes" | "no";

const readStored = (): Stored | null => {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === "yes" || v === "no") return v;
  } catch {
    /* ignore */
  }
  return null;
};

const writeStored = (value: Stored) => {
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
    /* ignore */
  }
};

const isAppSpace = (pathname: string, role: "client" | "supplier") => {
  if (role === "supplier") return pathname.startsWith("/dashboard-supplier");
  return (
    pathname.startsWith("/home") ||
    pathname.startsWith("/messages") ||
    pathname.startsWith("/orders") ||
    pathname.startsWith("/profile") ||
    pathname.startsWith("/products") ||
    pathname.startsWith("/machines") ||
    pathname.startsWith("/services") ||
    pathname.startsWith("/suppliers") ||
    pathname.startsWith("/supplier/") ||
    pathname.startsWith("/favorable") ||
    pathname.startsWith("/categories") ||
    pathname.startsWith("/allthings") ||
    pathname.startsWith("/live") ||
    pathname.startsWith("/contact")
  );
};

type Props = {
  role: "client" | "supplier" | null;
  enabled: boolean;
};

/**
 * Simple Yes/No question. If Yes → browser grants mic/camera via getUserMedia.
 */
export default function CallPermissionsPrompt({ role, enabled }: Props) {
  const pathname = usePathname() || "";
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!mounted || !enabled || !role) return;
    if (!isAppSpace(pathname, role)) return;
    // Clear legacy keys from older permission UIs.
    try {
      localStorage.removeItem("ml:call-media-permissions");
    } catch {
      /* ignore */
    }
    if (readStored() === "yes") return;

    const t = window.setTimeout(() => setOpen(true), 500);
    return () => window.clearTimeout(t);
  }, [mounted, enabled, role, pathname]);

  const onNo = useCallback(() => {
    writeStored("no");
    setOpen(false);
    setError(null);
  }, []);

  const onYes = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      // This click is the user gesture → browser shows its own Allow popup.
      let stream;
      try {
        stream = await getMediaStream("video");
      } catch (err) {
        if (err instanceof DOMException && err.name === "NotAllowedError") {
          throw err;
        }
        stream = await getMediaStream("audio");
      }
      stopMediaStream(stream);
      writeStored("yes");
      setDone(true);
      window.setTimeout(() => setOpen(false), 1600);
    } catch (err) {
      const denied =
        err instanceof DOMException && err.name === "NotAllowedError";
      setError(
        denied
          ? "Vous avez refusé dans le navigateur. Cliquez encore sur Oui, puis Autoriser."
          : "Impossible d'activer le micro/caméra. Réessayez."
      );
    } finally {
      setBusy(false);
    }
  }, [busy]);

  if (!mounted || !open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[10040] flex items-end justify-center bg-slate-900/35 p-3 backdrop-blur-[1px] sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="call-ask-title"
        className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
              <Phone className="h-5 w-5" />
            </span>
            <div>
              <h2 id="call-ask-title" className="text-base font-semibold text-slate-900">
                Activer les appels ?
              </h2>
              <p className="text-xs text-slate-500">Dz Labmarket</p>
            </div>
          </div>
          {!busy && !done && (
            <button
              type="button"
              onClick={onNo}
              className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100"
              aria-label="Fermer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="space-y-4 px-5 py-5">
          {done ? (
            <p className="rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-3 text-sm text-emerald-800">
              Accès activé. Vous pouvez appeler depuis la plateforme.
            </p>
          ) : (
            <>
              <p className="text-sm leading-relaxed text-slate-600">
                Souhaitez-vous autoriser le <strong>micro</strong> et la{" "}
                <strong>caméra</strong> pour passer et recevoir des appels ici ?
              </p>
              <ul className="space-y-2">
                <li className="flex items-center gap-2.5 text-sm text-slate-700">
                  <Mic className="h-4 w-4 text-emerald-700" />
                  Micro pour parler
                </li>
                <li className="flex items-center gap-2.5 text-sm text-slate-700">
                  <Camera className="h-4 w-4 text-emerald-700" />
                  Caméra pour la vidéo (optionnelle)
                </li>
              </ul>
              <p className="text-xs text-slate-500">
                Si vous cliquez sur <strong>Oui</strong>, le navigateur demandera
                l&apos;accès — acceptez pour l&apos;activer automatiquement.
              </p>
            </>
          )}

          {error && (
            <p className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
        </div>

        {!done && (
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/80 px-5 py-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onNo}
              disabled={busy}
              className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-white disabled:opacity-50"
            >
              Non
            </button>
            <button
              type="button"
              onClick={() => void onYes()}
              disabled={busy}
              className="rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {busy ? "Activation…" : "Oui, donner l'accès"}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
