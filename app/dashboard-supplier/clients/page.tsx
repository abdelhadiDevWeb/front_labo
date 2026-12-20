"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  Users,
  Loader2,
  Mail,
  Phone,
  MessageCircle,
  MapPin,
  Building2,
} from "lucide-react";
import {
  checkAuthSession,
  getMyListingQuota,
  getLoyalClientIds,
  getOrCreateConversation,
  getPlatformLabs,
  type PlatformLab,
} from "@/lib/api";
import AppLoadingScreen from "@/components/AppLoadingScreen";
import LoyalClientBadge from "@/components/LoyalClientBadge";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";

export default function SupplierClientsPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 300);
  const [labs, setLabs] = useState<PlatformLab[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [messagingId, setMessagingId] = useState<string | null>(null);
  const [loyalIds, setLoyalIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    void getLoyalClientIds().then((result) => {
      if (!cancelled && result.success && result.data) {
        setLoyalIds(new Set(result.data.clientIds));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [allowed]);

  useEffect(() => {
    let cancelled = false;
    const gate = async () => {
      const ok = await checkAuthSession();
      if (!ok) {
        router.push("/login");
        return;
      }
      const quota = await getMyListingQuota();
      if (cancelled) return;
      if (!quota.success || !quota.data?.canSeeAllLabs) {
        setAllowed(false);
        setIsLoading(false);
        router.replace("/dashboard-supplier");
        return;
      }
      setAllowed(true);
    };
    void gate();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const loadLabs = useCallback(async () => {
    if (!allowed) return;
    try {
      setIsLoading(true);
      setError(null);
      const result = await getPlatformLabs(debouncedSearch || undefined);
      if (!result.success || !result.data) {
        setError(result.message || "Impossible de charger les laboratoires");
        setLabs([]);
        return;
      }
      setLabs(result.data.labs || []);
    } catch {
      setError("Une erreur est survenue");
      setLabs([]);
    } finally {
      setIsLoading(false);
    }
  }, [allowed, debouncedSearch]);

  useEffect(() => {
    void loadLabs();
  }, [loadLabs]);

  const openMessage = async (lab: PlatformLab) => {
    if (messagingId) return;
    setMessagingId(lab.id);
    setError(null);
    try {
      const result = await getOrCreateConversation({ clientId: lab.id });
      if (!result.success || !result.data?.conversation?.id) {
        setError(result.message || "Impossible d'ouvrir la conversation");
        return;
      }
      router.push(`/dashboard-supplier/messages?c=${result.data.conversation.id}`);
    } catch {
      setError("Impossible d'ouvrir la conversation");
    } finally {
      setMessagingId(null);
    }
  };

  if (allowed === null || (isLoading && labs.length === 0 && allowed !== false)) {
    return <AppLoadingScreen message="Chargement des clients..." />;
  }

  if (allowed === false) {
    return null;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Users className="h-7 w-7 text-green-700" />
            Clients
          </h1>
          <p className="mt-1 text-sm text-gray-600">
            Tous les laboratoires de la plateforme — filtrez par nom et envoyez un message.
          </p>
        </div>
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer par nom, email, téléphone…"
            className="w-full rounded-xl border-2 border-gray-200 bg-white py-2.5 pl-10 pr-3 text-sm outline-none focus:border-green-600"
          />
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-gray-500">
          <Loader2 className="h-5 w-5 animate-spin" />
          Chargement…
        </div>
      ) : labs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-16 text-center">
          <Users className="mx-auto h-12 w-12 text-gray-300" />
          <p className="mt-3 font-semibold text-gray-800">
            {search.trim()
              ? "Aucun laboratoire ne correspond à votre recherche"
              : "Aucun laboratoire actif pour le moment"}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="border-b border-gray-100 px-4 py-3 text-sm text-gray-600">
            {labs.length} laboratoire{labs.length > 1 ? "s" : ""}
            {search.trim() ? " trouvé(s)" : ""}
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">#</th>
                  <th className="px-4 py-3 font-semibold">Laboratoire</th>
                  <th className="px-4 py-3 font-semibold">Contact</th>
                  <th className="px-4 py-3 font-semibold">Localisation</th>
                  <th className="px-4 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {labs.map((lab, index) => {
                  const name = `${lab.firstName} ${lab.lastName}`.trim() || "Laboratoire";
                  return (
                    <tr key={lab.id} className="hover:bg-gray-50/80">
                      <td className="px-4 py-3 text-gray-400 font-medium">{index + 1}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-gray-900">{name}</span>
                          {loyalIds.has(lab.id) ? <LoyalClientBadge compact /> : null}
                        </div>
                        {lab.laboType ? (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-cyan-50 px-2 py-0.5 text-[10px] font-bold text-cyan-800">
                            <Building2 className="h-3 w-3" />
                            {lab.laboType}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1 text-xs text-gray-600">
                          {lab.email ? (
                            <a
                              href={`mailto:${lab.email}`}
                              className="inline-flex items-center gap-1 hover:text-green-700"
                            >
                              <Mail className="h-3.5 w-3.5" />
                              <span className="truncate max-w-[200px]">{lab.email}</span>
                            </a>
                          ) : null}
                          {lab.phone ? (
                            <a
                              href={`tel:${lab.phone}`}
                              className="inline-flex items-center gap-1 hover:text-green-700"
                            >
                              <Phone className="h-3.5 w-3.5" />
                              {lab.phone}
                            </a>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600">
                        {(lab.wilaya || lab.commune) && (
                          <span className="inline-flex items-start gap-1">
                            <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0 text-gray-400" />
                            <span>
                              {[lab.commune, lab.wilaya].filter(Boolean).join(", ")}
                            </span>
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          disabled={messagingId === lab.id}
                          onClick={() => void openMessage(lab)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-green-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-green-800 disabled:opacity-50"
                        >
                          {messagingId === lab.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <MessageCircle className="h-3.5 w-3.5" />
                          )}
                          Message
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
