"use client";

import { FileText } from "lucide-react";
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

/**
 * Shared fiche-technique / PDF preview — opens in-app (no phone auto-download).
 */
export default function PdfViewerModal({
  open,
  onClose,
  url,
  title = "Fiche technique",
  tone = "neutral",
  zIndexClassName,
}: Props) {
  const ready = Boolean(open && url);

  return (
    <DashboardModal
      open={ready}
      onClose={onClose}
      title={title}
      icon={<FileText className="h-5 w-5" />}
      tone={tone}
      size="xl"
      zIndexClassName={zIndexClassName}
      bodyClassName="!p-0 bg-gray-100"
    >
      {url ? (
        <PdfInlineViewer
          url={url}
          title={title}
          className="h-[min(72dvh,780px)] sm:h-[min(75vh,820px)]"
        />
      ) : null}
    </DashboardModal>
  );
}
