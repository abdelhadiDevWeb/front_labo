type Props = {
  available: boolean;
  /** compact = small pill for cards; button = larger CTA-style chip */
  variant?: "badge" | "button" | "block";
  className?: string;
};

/**
 * Lab-facing stock indicator — never shows the numeric quantity.
 * Disponible when stock &gt; 0, Rupture otherwise.
 */
export default function StockAvailabilityBadge({
  available,
  variant = "badge",
  className = "",
}: Props) {
  const label = available ? "Disponible" : "Rupture";

  if (variant === "block") {
    return (
      <div
        className={`inline-flex items-center justify-center rounded-xl border px-4 py-2 text-sm font-bold ${
          available
            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
            : "border-red-200 bg-red-50 text-red-800"
        } ${className}`}
      >
        {label}
      </div>
    );
  }

  if (variant === "button") {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-bold ${
          available
            ? "bg-emerald-600 text-white"
            : "bg-red-600 text-white"
        } ${className}`}
      >
        {label}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold sm:px-3 sm:text-xs ${
        available
          ? "bg-emerald-100 text-emerald-800"
          : "bg-red-100 text-red-800"
      } ${className}`}
    >
      {label}
    </span>
  );
}

export const isCatalogAvailable = (quantity?: number | null): boolean =>
  typeof quantity === "number" ? quantity > 0 : false;
