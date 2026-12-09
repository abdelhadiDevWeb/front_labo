"use client";

import { Suspense, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import ChooseSubscriptionContent from "@/components/ChooseSubscriptionContent";
import { getSessionRole, getSupplierOnboardingProfile } from "@/lib/api";
import { isLiveSupplierRole } from "@/lib/user-roles";

function SupplierChooseSubscriptionInner() {
  const [role, setRole] = useState<"supplier" | "supplier_Onlylive" | null>(
    null
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Prefer /client/role when available; during onboarding it is blocked,
      // so fall back to /supplier/profile which is allowlisted.
      const session = await getSessionRole();
      if (cancelled) return;

      if (session?.role) {
        setRole(
          isLiveSupplierRole(session.role) ? "supplier_Onlylive" : "supplier"
        );
        return;
      }

      const profile = await getSupplierOnboardingProfile();
      if (cancelled) return;

      if (profile.success && profile.data?.role) {
        setRole(
          isLiveSupplierRole(profile.data.role)
            ? "supplier_Onlylive"
            : "supplier"
        );
        return;
      }

      setRole("supplier");
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  if (!role) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
      </div>
    );
  }

  const isLive = role === "supplier_Onlylive";

  return (
    <ChooseSubscriptionContent
      role={role}
      backHref="/login"
      dashboardHref={isLive ? "/dashboard-supplier/live" : "/dashboard-supplier"}
      pageTitle="Choisissez votre abonnement"
      pageSubtitle={
        isLive
          ? "Sélectionnez l'offre live qui correspond à votre activité de créateur"
          : "Sélectionnez l'offre qui correspond à votre activité de fournisseur"
      }
      documentLabel="documents"
    />
  );
}

export default function SupplierChooseSubscriptionPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
        </div>
      }
    >
      <SupplierChooseSubscriptionInner />
    </Suspense>
  );
}
