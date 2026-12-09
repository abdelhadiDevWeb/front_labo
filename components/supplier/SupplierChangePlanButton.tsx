"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUpCircle, Clock, Loader2 } from "lucide-react";
import {
  getMyListingQuota,
  getMySubscriptionRequest,
  type ListingQuota,
  type SubscriptionRequest,
} from "@/lib/api";
import UpgradePlanModal from "@/components/supplier/UpgradePlanModal";
import {
  LISTING_QUOTA_CHANGED_EVENT,
  SUBSCRIPTION_REQUEST_UPDATED_EVENT,
} from "@/components/supplier/ListingQuotaHeaderAlert";

const SUPERSEDED_REASON = "Remplacée par une nouvelle demande";

/**
 * Always-visible header control so suppliers can change / upgrade their
 * abonnement at any time (not only when listings are almost exhausted).
 */
export default function SupplierChangePlanButton() {
  const [quota, setQuota] = useState<ListingQuota | null>(null);
  const [request, setRequest] = useState<SubscriptionRequest | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    const [quotaResult, requestResult] = await Promise.all([
      getMyListingQuota(),
      getMySubscriptionRequest(),
    ]);
    if (quotaResult.success && quotaResult.data) setQuota(quotaResult.data.quota);
    if (requestResult.success && requestResult.data) setRequest(requestResult.data.request);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    window.addEventListener(LISTING_QUOTA_CHANGED_EVENT, refresh);
    window.addEventListener(SUBSCRIPTION_REQUEST_UPDATED_EVENT, refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener(LISTING_QUOTA_CHANGED_EVENT, refresh);
      window.removeEventListener(SUBSCRIPTION_REQUEST_UPDATED_EVENT, refresh);
    };
  }, [load]);

  const upgradeRequest = request?.is_upgrade ? request : null;
  const pendingUpgrade =
    upgradeRequest?.status === "pending" ? upgradeRequest : null;
  const rejectedUpgrade =
    upgradeRequest?.status === "rejected" &&
    upgradeRequest.reject_reason !== SUPERSEDED_REASON
      ? upgradeRequest
      : null;

  const openModal = () => {
    if (!quota) {
      void load().then(() => setShowModal(true));
      return;
    }
    setShowModal(true);
  };

  return (
    <>
      {pendingUpgrade ? (
        <div className="hidden sm:flex items-center gap-1.5">
          <span
            className="inline-flex max-w-[11rem] items-center gap-1.5 truncate rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800"
            title={`Demande « ${pendingUpgrade.typeName} » en attente`}
          >
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">En attente</span>
          </span>
          <button
            type="button"
            onClick={openModal}
            className="rounded-xl px-2 py-1.5 text-xs font-semibold text-green-700 hover:bg-green-50"
          >
            Modifier
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={openModal}
          disabled={isLoading && !quota}
          title={
            rejectedUpgrade
              ? `Demande précédente refusée${
                  rejectedUpgrade.reject_reason ? ` : ${rejectedUpgrade.reject_reason}` : ""
                }`
              : "Changer d'abonnement"
          }
          className="inline-flex items-center gap-1.5 rounded-xl border border-green-200 bg-gradient-to-r from-green-50 to-emerald-50 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold text-green-800 shadow-sm hover:from-green-100 hover:to-emerald-100 hover:border-green-300 transition-colors disabled:opacity-60"
        >
          {isLoading && !quota ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ArrowUpCircle className="h-4 w-4 shrink-0" />
          )}
          <span className="hidden sm:inline">Changer d&apos;abonnement</span>
          <span className="sm:hidden">Abonnement</span>
        </button>
      )}

      {quota ? (
        <UpgradePlanModal
          open={showModal}
          onClose={() => setShowModal(false)}
          quota={quota}
          onSubmitted={(submitted) => {
            setRequest(submitted);
            window.dispatchEvent(new Event(SUBSCRIPTION_REQUEST_UPDATED_EVENT));
            window.dispatchEvent(new Event(LISTING_QUOTA_CHANGED_EVENT));
          }}
        />
      ) : null}
    </>
  );
}
