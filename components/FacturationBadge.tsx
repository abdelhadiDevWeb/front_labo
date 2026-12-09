import { FileText } from "lucide-react";

type Props = {
  compact?: boolean;
  className?: string;
};

/** Visible badge when a supplier activates official invoicing (facturation). */
export default function FacturationBadge({ compact = false, className = "" }: Props) {
  if (compact) {
    return (
      <span
        title="Ce fournisseur propose la facturation"
        className={`inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-800 ${className}`}
      >
        <FileText className="h-3 w-3" />
        Facturation
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full bg-violet-100 px-3 py-1 text-xs font-semibold text-violet-800 ${className}`}
    >
      <FileText className="h-3.5 w-3.5" />
      Propose la facturation
    </span>
  );
}
