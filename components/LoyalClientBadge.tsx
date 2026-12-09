import { Heart } from "lucide-react";

type Props = {
  compact?: boolean;
  className?: string;
};

/** Badge shown to suppliers when the lab is a loyal client. */
export default function LoyalClientBadge({
  compact = false,
  className = "",
}: Props) {
  if (compact) {
    return (
      <span
        title="Client fidèle"
        className={`inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 ${className}`}
      >
        <Heart className="h-3 w-3 fill-current" />
        Fidèle
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 ${className}`}
    >
      <Heart className="h-3.5 w-3.5 fill-current" />
      Client fidèle
    </span>
  );
}
