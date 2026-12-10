"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowUpCircle,
  Calendar,
  CheckCircle,
  Loader2,
  Sparkles,
} from "lucide-react";
import {
  changeUserSubscriptionPlan,
  type Subscription,
  type SubscriptionType,
} from "@/lib/api";
import { isLiveSupplierRole, isServicesSupplierRole } from "@/lib/user-roles";
import {
  PlanMaxProductsInfo,
  PlanSponsorInfo,
  formatPlanDuration,
} from "@/components/subscription/PlanFeatures";
import DashboardModal from "@/components/DashboardModal";

interface AdminChangePlanModalProps {
  open: boolean;
  subscription: Subscription;
  plans: SubscriptionType[];
  onClose: () => void;
  onChanged: () => void | Promise<void>;
}

export default function AdminChangePlanModal({
  open,
  subscription,
  plans,
  onClose,
  onChanged,
}: AdminChangePlanModalProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmPlan, setConfirmPlan] = useState<SubscriptionType | null>(null);
  const [doneName, setDoneName] = useState<string | null>(null);

  const user = subscription.id_user;
  const userId = user?._id;
  const currentType = subscription.type;

  const availablePlans = useMemo(() => {
    const role = user?.role;
    return plans.filter((t) => {
      const audience = t.type ?? "supplier";
      if (role === "client") return audience === "labo";
      if (isLiveSupplierRole(role)) return audience === "live_creator";
      if (isServicesSupplierRole(role)) return audience === "supplier_services";
      return audience === "supplier";
    });
  }, [plans, user?.role]);

  if (!open || !userId) return null;

  const apply = async (plan: SubscriptionType) => {
    setBusyId(plan.id);
    setError(null);
    const result = await changeUserSubscriptionPlan(userId, plan.id);
    setBusyId(null);
    if (result.success) {
      setConfirmPlan(null);
      setDoneName(plan.name);
      await onChanged();
    } else {
      setError(result.message || "Changement impossible");
    }
  };

  const userLabel = user
    ? `${user.firstName} ${user.lastName}`.trim() || user.email
    : "Utilisateur";

  return (
    <>
      <DashboardModal
        open={open}
        onClose={onClose}
        disableClose={Boolean(busyId)}
        tone="admin"
        size="xl"
        icon={<ArrowUpCircle className="h-5 w-5" />}
        title="Changer d'abonnement"
        subtitle={`${userLabel} — plan actuel « ${currentType} »`}
      >
        {error && (
          <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <p className="text-red-700 text-sm">{error}</p>
          </div>
        )}

        {doneName ? (
          <div className="max-w-md mx-auto text-center py-8 sm:py-10">
            <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
            <h3 className="text-xl sm:text-2xl font-bold text-gray-900 mb-2">
              Abonnement mis à jour
            </h3>
            <p className="text-gray-600 mb-6">
              Le plan « {doneName} » est maintenant actif pour {userLabel}.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-6 py-3 bg-gradient-to-r from-blue-600 to-cyan-600 text-white rounded-xl font-semibold hover:from-blue-700 hover:to-cyan-700"
            >
              Fermer
            </button>
          </div>
        ) : availablePlans.length === 0 ? (
          <div className="text-center py-12 sm:py-16 bg-white rounded-2xl border border-gray-200">
            <p className="text-gray-600">Aucun plan disponible pour ce rôle.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-6">
            {availablePlans.map((plan) => {
              const isCurrent =
                plan.name.trim().toLowerCase() === currentType.trim().toLowerCase();
              const featureRole:
                | "supplier"
                | "client"
                | "supplier_Onlylive"
                | "supplier_services" =
                user?.role === "client"
                  ? "client"
                  : isLiveSupplierRole(user?.role)
                    ? "supplier_Onlylive"
                    : isServicesSupplierRole(user?.role)
                      ? "supplier_services"
                      : "supplier";
              return (
                <div
                  key={plan.id}
                  aria-disabled={isCurrent}
                  className={`bg-white rounded-2xl border shadow-sm transition-all p-4 sm:p-6 flex flex-col ${
                    isCurrent
                      ? "border-gray-200 opacity-40 grayscale-[35%] pointer-events-none select-none"
                      : "border-gray-200 hover:border-blue-300 hover:shadow-lg"
                  }`}
                >
                  <div className="flex items-center gap-2 mb-3 flex-wrap">
                    <Sparkles className="w-5 h-5 text-blue-600" />
                    <h3 className="text-lg sm:text-xl font-bold text-gray-900">{plan.name}</h3>
                    {plan.isPublic === false && (
                      <span className="text-[11px] font-bold uppercase tracking-wide bg-slate-800 text-white px-2 py-0.5 rounded-md">
                        Privé
                      </span>
                    )}
                    {isCurrent && (
                      <span className="ml-auto text-[11px] font-bold uppercase tracking-wide bg-gray-200 text-gray-600 px-2 py-0.5 rounded-md">
                        Plan actuel
                      </span>
                    )}
                  </div>
                  {plan.description && (
                    <p className="text-gray-600 text-sm mb-4 flex-1">{plan.description}</p>
                  )}
                  <div className="space-y-3 mb-4">
                    <div className="flex items-center gap-2 text-gray-700 text-sm">
                      <Calendar className="w-4 h-4 text-blue-500" />
                      <span>Durée : {formatPlanDuration(plan.time)}</span>
                    </div>
                    <PlanMaxProductsInfo plan={plan} role={featureRole} />
                    <PlanSponsorInfo plan={plan} />
                  </div>
                  <div className="mt-auto">
                    <p className="text-2xl sm:text-3xl font-bold text-blue-600 mb-4">
                      {plan.price.toLocaleString("fr-DZ")}{" "}
                      <span className="text-base sm:text-lg font-medium">DZD</span>
                    </p>
                    {isCurrent ? (
                      <button
                        type="button"
                        disabled
                        className="w-full py-3 px-4 rounded-xl font-semibold bg-gray-200 text-gray-500 cursor-not-allowed"
                      >
                        Plan actuel
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmPlan(plan);
                          setError(null);
                        }}
                        className="w-full py-3 px-4 bg-gradient-to-r from-blue-600 to-cyan-600 text-white rounded-xl font-semibold hover:from-blue-700 hover:to-cyan-700 transition-all"
                      >
                        Attribuer ce plan
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DashboardModal>

      <DashboardModal
        open={Boolean(confirmPlan)}
        onClose={() => {
          if (!busyId) setConfirmPlan(null);
        }}
        disableClose={Boolean(busyId)}
        tone="admin"
        size="sm"
        icon={<ArrowUpCircle className="h-5 w-5" />}
        title="Confirmer le changement"
        footer={
          confirmPlan ? (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setConfirmPlan(null)}
                disabled={Boolean(busyId)}
                className="w-full sm:w-auto px-4 py-2.5 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-50 disabled:opacity-50 font-semibold"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void apply(confirmPlan)}
                disabled={Boolean(busyId)}
                className="w-full sm:w-auto px-4 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2 font-semibold"
              >
                {busyId === confirmPlan.id ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowUpCircle className="w-4 h-4" />
                )}
                Confirmer
              </button>
            </div>
          ) : null
        }
      >
        {confirmPlan ? (
          <p className="text-sm text-gray-600 sm:text-base">
            Remplacer l&apos;abonnement « <strong>{currentType}</strong> » de{" "}
            <strong>{userLabel}</strong> par « <strong>{confirmPlan.name}</strong> » ?
            L&apos;ancien plan sera arrêté immédiatement.
          </p>
        ) : null}
      </DashboardModal>
    </>
  );
}
