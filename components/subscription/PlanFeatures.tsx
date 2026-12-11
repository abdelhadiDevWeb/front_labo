import { Calendar, Megaphone, Package, Radio, Video } from "lucide-react";
import type { SubscriptionType } from "@/lib/api";
import {
  isFullSupplierRole,
  isLiveSupplierRole,
  isServicesSupplierRole,
} from "@/lib/user-roles";

export const formatPlanDuration = (days: number) => {
  if (!Number.isFinite(days) || days < 1) return "—";
  // Prefer months when duration is roughly a whole number of months (admin saves months × 30).
  if (days >= 28) {
    const months = Math.round(days / 30);
    if (months >= 1 && Math.abs(days - months * 30) <= 2) {
      return months === 1 ? "1 mois" : `${months} mois`;
    }
  }
  return `${days} jour${days > 1 ? "s" : ""}`;
};

const formatSponsorHours = (hours: number) => {
  if (hours >= 24 && hours % 24 === 0) {
    const days = hours / 24;
    return `${hours} h (${days} jour${days > 1 ? "s" : ""})`;
  }
  return `${hours} heure${hours > 1 ? "s" : ""}`;
};

type PlanLike = Pick<
  SubscriptionType,
  | "max_products"
  | "sponsorsPerMonth"
  | "sponsorDurationHours"
  | "max_lives"
  | "liveDurationMinutes"
>;

export function PlanMaxProductsInfo({
  plan,
  role,
}: {
  plan: PlanLike;
  role: "supplier" | "client" | "supplier_Onlylive" | "supplier_services";
}) {
  if (isLiveSupplierRole(role)) {
    const lives = plan.max_lives;
    const minutes = plan.liveDurationMinutes;
    if (lives == null && minutes == null) return null;
    return (
      <div className="space-y-2">
        {lives != null ? (
          <div className="flex items-start gap-2 text-gray-700 text-sm">
            <Radio className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>
              {lives === 0
                ? "Aucun live inclus"
                : `Jusqu'à ${lives} live${lives > 1 ? "s" : ""} inclus`}
            </span>
          </div>
        ) : null}
        {minutes != null ? (
          <div className="flex items-start gap-2 text-gray-700 text-sm">
            <Video className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>Durée max par live&nbsp;: {minutes} min</span>
          </div>
        ) : null}
      </div>
    );
  }

  if (
    (!isFullSupplierRole(role) && !isServicesSupplierRole(role)) ||
    plan.max_products == null
  ) {
    return null;
  }
  const max = plan.max_products;
  const servicesOnly = isServicesSupplierRole(role);
  return (
    <div className="flex items-start gap-2 text-gray-700 text-sm">
      <Package className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
      <span>
        {max === 0
          ? "Aucune annonce incluse"
          : servicesOnly
            ? `Jusqu'à ${max} service${max > 1 ? "s" : ""}`
            : `Jusqu'à ${max} annonce${max > 1 ? "s" : ""} (produits, machines et services)`}
      </span>
    </div>
  );
}

export function PlanSponsorInfo({ plan }: { plan: PlanLike }) {
  const sponsorsCount = plan.sponsorsPerMonth ?? 0;
  const durationHours =
    plan.sponsorDurationHours && plan.sponsorDurationHours >= 1
      ? plan.sponsorDurationHours
      : sponsorsCount > 0
        ? 48
        : 0;

  if (sponsorsCount <= 0) {
    return (
      <div className="flex items-start gap-2 text-gray-500 text-sm">
        <Megaphone className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
        <span>Aucune publicité incluse</span>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-amber-100 bg-amber-50/70 px-3 py-2.5 space-y-2">
      <div className="flex items-center gap-2 text-amber-900 text-sm font-medium">
        <Megaphone className="w-4 h-4 text-amber-600 shrink-0" />
        <span>
          {sponsorsCount} publicité{sponsorsCount > 1 ? "s" : ""} incluse{sponsorsCount > 1 ? "s" : ""}
        </span>
      </div>
      <div className="flex items-center gap-2 text-amber-900 text-sm font-medium">
        <Calendar className="w-4 h-4 text-amber-600 shrink-0" />
        <span>Durée de chaque publicité&nbsp;: {formatSponsorHours(durationHours)}</span>
      </div>
    </div>
  );
}
