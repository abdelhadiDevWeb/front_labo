"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, X } from "lucide-react";
import DashboardModal, {
  type DashboardModalTone,
} from "@/components/DashboardModal";
import PdfInlineViewer from "@/components/PdfInlineViewer";

type Props = {
  open: boolean;
  onClose: () => void;
  url: string | null | undefined;
  title?: string;
  tone?: DashboardModalTone;
  zIndexClassName?: string;
};

function useIsPhoneLayout() {
  const [isPhone, setIsPhone] = useState<boolean | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const apply = () => setIsPhone(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  return isPhone;
}

/**
 * Shared fiche-technique / PDF preview — opens in-app (no phone auto-download).
 * Phone: almost full-screen sheet with a slim header + fit-width pages.
 * Desktop: large DashboardModal.
 */
export default function PdfViewerModal({
  open,
  onClose,
  url,
  title = "Fiche technique",
  tone = "neutral",
  zIndexClassName = "z-[10050]",
}: Props) {
  const ready = Boolean(open && url);
  const isPhone = useIsPhoneLayout();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!ready) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [ready, onClose]);

  if (!ready || !url || !mounted || isPhone === null) return null;

  if (isPhone) {
    return createPortal(
      <div
        className={`fixed inset-0 ${zIndexClassName} flex flex-col bg-zinc-950`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex shrink-0 items-center gap-3 bg-zinc-900 px-3 pb-2.5 pt-[max(0.65rem,env(safe-area-inset-top))] text-white">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10">
            <FileText className="h-[18px] w-[18px]" />
          </span>
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold leading-tight">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white active:bg-white/20"
            aria-label="Fermer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col bg-zinc-200 pb-[env(safe-area-inset-bottom)]">
          <PdfInlineViewer url={url} title={title} className="min-h-0 flex-1" />
        </div>
      </div>,
      document.body
    );
  }

  return (
    <DashboardModal
      open={ready}
      onClose={onClose}
      title={title}
      icon={<FileText className="h-5 w-5" />}
      tone={tone}
      size="xl"
      zIndexClassName={zIndexClassName}
      bodyClassName="!flex !min-h-0 !flex-col !overflow-hidden !p-0 bg-zinc-200"
      className="!max-h-[min(92vh,900px)]"
    >
      <PdfInlineViewer
        url={url}
        title={title}
        className="h-[min(78vh,820px)] min-h-0"
      />
    </DashboardModal>
  );
}
