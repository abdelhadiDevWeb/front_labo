"use client";

import { useEffect, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export type DashboardModalSize = "sm" | "md" | "lg" | "xl" | "full";
export type DashboardModalTone = "admin" | "supplier" | "neutral";

type Props = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Leading icon / badge in the header */
  icon?: ReactNode;
  size?: DashboardModalSize;
  tone?: DashboardModalTone;
  /** Prevent closing via backdrop / Escape (e.g. while submitting) */
  disableClose?: boolean;
  /** Hide the X button */
  hideClose?: boolean;
  /** Extra class on the panel */
  className?: string;
  /** Extra class on the scrollable body */
  bodyClassName?: string;
  zIndexClassName?: string;
};

const SIZE_CLASS: Record<DashboardModalSize, string> = {
  sm: "sm:max-w-md",
  md: "sm:max-w-xl",
  lg: "sm:max-w-3xl",
  xl: "sm:max-w-5xl",
  full: "sm:max-w-6xl",
};

const TONE_HEADER: Record<DashboardModalTone, string> = {
  admin: "bg-gradient-to-r from-blue-600 to-cyan-600",
  supplier: "bg-gradient-to-r from-green-700 to-emerald-800",
  neutral: "bg-gradient-to-r from-slate-700 to-slate-900",
};

const TONE_ICON_WRAP: Record<DashboardModalTone, string> = {
  admin: "bg-white/20",
  supplier: "bg-white/20",
  neutral: "bg-white/15",
};

/**
 * Shared dashboard modal — same look for admin & supplier.
 * Bigger on desktop, phone-friendly bottom sheet on mobile.
 */
export default function DashboardModal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  icon,
  size = "md",
  tone = "neutral",
  disableClose = false,
  hideClose = false,
  className = "",
  bodyClassName = "",
  zIndexClassName = "z-[10000]",
}: Props) {
  const titleId = useId();
  const canClose = !disableClose;

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && canClose) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, canClose, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={`fixed inset-0 ${zIndexClassName} flex items-end justify-center p-0 sm:items-center sm:p-5 md:p-6`}
      role="presentation"
    >
      <button
        type="button"
        aria-label="Fermer"
        className="absolute inset-0 bg-black/70 backdrop-blur-sm transition-opacity"
        onClick={() => {
          if (canClose) onClose();
        }}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={[
          "relative flex w-full flex-col overflow-hidden bg-white shadow-2xl",
          "rounded-t-[1.35rem] sm:rounded-2xl",
          "max-h-[min(94dvh,940px)] sm:max-h-[min(92vh,900px)]",
          "animate-sheet-up sm:animate-fade-in-up",
          SIZE_CLASS[size],
          className,
        ].join(" ")}
      >
        {/* Mobile grab handle */}
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden>
          <span className="h-1.5 w-11 rounded-full bg-gray-300" />
        </div>

        <div
          className={[
            "flex shrink-0 items-start justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4",
            TONE_HEADER[tone],
          ].join(" ")}
        >
          <div className="flex min-w-0 items-start gap-3">
            {icon ? (
              <div
                className={[
                  "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white sm:h-11 sm:w-11",
                  TONE_ICON_WRAP[tone],
                ].join(" ")}
              >
                {icon}
              </div>
            ) : null}
            <div className="min-w-0 pt-0.5">
              <h2
                id={titleId}
                className="text-lg font-bold leading-tight text-white sm:text-xl md:text-2xl"
              >
                {title}
              </h2>
              {subtitle ? (
                <div className="mt-0.5 text-xs text-white/85 sm:text-sm">{subtitle}</div>
              ) : null}
            </div>
          </div>
          {!hideClose ? (
            <button
              type="button"
              onClick={() => {
                if (canClose) onClose();
              }}
              disabled={!canClose}
              className="shrink-0 rounded-xl p-2 text-white/85 transition hover:bg-white/15 hover:text-white disabled:opacity-40"
              aria-label="Fermer"
            >
              <X className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
          ) : null}
        </div>

        <div
          className={[
            "dashboard-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5",
            bodyClassName,
          ].join(" ")}
        >
          {children}
        </div>

        {footer ? (
          <div className="shrink-0 border-t border-gray-100 bg-gray-50/95 px-4 py-3 sm:px-6 sm:py-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  );
}
