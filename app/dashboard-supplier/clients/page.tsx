"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Search,
  Users,
  Heart,
  Loader2,
  Mail,
  Phone,
  ShoppingBag,
  Package,
  Star,
  StarOff,
  BarChart3,
} from "lucide-react";
import {
  addLoyalClient,
  checkAuthSession,
  getSupplierBuyers,
  removeLoyalClient,
  type SupplierBuyerSummary,
} from "@/lib/api";
import AppLoadingScreen from "@/components/AppLoadingScreen";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";

type Section = "all" | "loyal";

export default function SupplierClientsPage() {
  const router = useRouter();
  const [section, setSection] = useState<Section>("all");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 300);
  const [buyers, setBuyers] = useState<SupplierBuyerSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadBuyers = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const ok = await checkAuthSession();
      if (!ok) {
        router.push("/login");
        return;
      }
      const result = await getSupplierBuyers(debouncedSearch || undefined);
      if (!result.success || !result.data) {
        setError(result.message || "Impossible de charger les clients");
        setBuyers([]);
        return;
      }
      setBuyers(result.data.buyers || []);
    } catch {
      setError("Une erreur est survenue");
      setBuyers([]);
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, router]);

  useEffect(() => {
    void loadBuyers();
  }, [loadBuyers]);

  const allClients = buyers;
  const loyalClients = useMemo(
    () => buyers.filter((b) => b.isLoyal),
    [buyers]
  );
  const visible = section === "loyal" ? loyalClients : allClients;

  const toggleLoyal = async (buyer: SupplierBuyerSummary) => {
    if (busyId) return;
    setBusyId(buyer.id);
    try {
      if (buyer.isLoyal) {
        const res = await removeLoyalClient(buyer.id);
        if (!res.success) {
          alert(res.message || "Action impossible");
          return;
        }
      } else {
        const res = await addLoyalClient(buyer.id);
        if (!res.success) {
          alert(res.message || "Action impossible");
          return;
        }
      }
      setBuyers((prev) =>
        prev.map((b) =>
          b.id === buyer.id ? { ...b, isLoyal: !buyer.isLoyal } : b
        )
      );
    } finally {
      setBusyId(null);
    }
  };

  if (isLoading && buyers.length === 0) {
    return <AppLoadingScreen message="Chargement des clients..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Users className="h-7 w-7 text-green-700" />
            Mes clients
          </h1>
          <p className="mt-1 text-sm text-gray-600">
            Laboratoires ayant commandé chez vous — classés du plus fort acheteur
            au plus faible. Marquez vos clients fidèles.
          </p>
        </div>
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom, email, téléphone…"
            className="w-full rounded-xl border-2 border-gray-200 bg-white py-2.5 pl-10 pr-3 text-sm outline-none focus:border-green-600"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSection("all")}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${
            section === "all"
              ? "bg-green-700 text-white"
              : "bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-50"
          }`}
        >
          <Users className="h-4 w-4" />
          Tous les clients ({allClients.length})
        </button>
        <button
          type="button"
          onClick={() => setSection("loyal")}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${
            section === "loyal"
              ? "bg-amber-600 text-white"
              : "bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-50"
          }`}
        >
          <Heart className="h-4 w-4" />
          Clients fidèles ({loyalClients.length})
        </button>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-gray-500">
          <Loader2 className="h-5 w-5 animate-spin" />
          Actualisation…
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-16 text-center">
          <Users className="mx-auto h-12 w-12 text-gray-300" />
          <p className="mt-3 font-semibold text-gray-800">
            {section === "loyal"
              ? "Aucun client fidèle pour le moment"
              : search.trim()
                ? "Aucun client ne correspond à votre recherche"
                : "Aucun client n'a encore commandé chez vous"}
          </p>
          {section === "loyal" ? (
            <p className="mt-1 text-sm text-gray-500">
              Passez à « Tous les clients » et cliquez sur « Client fidèle ».
            </p>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">#</th>
                  <th className="px-4 py-3 font-semibold">Client</th>
                  <th className="px-4 py-3 font-semibold">Contact</th>
                  <th className="px-4 py-3 font-semibold">Commandes</th>
                  <th className="px-4 py-3 font-semibold">Articles</th>
                  <th className="px-4 py-3 font-semibold">Total</th>
                  <th className="px-4 py-3 font-semibold">Dernière</th>
                  <th className="px-4 py-3 font-semibold">Fidélité</th>
                  <th className="px-4 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {visible.map((buyer, index) => (
                  <tr key={buyer.id} className="hover:bg-gray-50/80">
                    <td className="px-4 py-3 text-gray-400 font-medium">
                      {index + 1}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-900">
                        {buyer.firstName} {buyer.lastName}
                      </div>
                      {buyer.isLoyal ? (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          <Heart className="h-3 w-3 fill-current" />
                          Fidèle
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1 text-xs text-gray-600">
                        {buyer.email ? (
                          <a
                            href={`mailto:${buyer.email}`}
                            className="inline-flex items-center gap-1 hover:text-green-700"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            <span className="truncate max-w-[180px]">
                              {buyer.email}
                            </span>
                          </a>
                        ) : null}
                        {buyer.phone ? (
                          <a
                            href={`tel:${buyer.phone}`}
                            className="inline-flex items-center gap-1 hover:text-green-700"
                          >
                            <Phone className="h-3.5 w-3.5" />
                            {buyer.phone}
                          </a>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 font-semibold text-gray-900">
                        <ShoppingBag className="h-3.5 w-3.5 text-gray-400" />
                        {buyer.ordersCount}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 text-gray-700">
                        <Package className="h-3.5 w-3.5 text-gray-400" />
                        {buyer.productsCount}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-bold text-green-700 whitespace-nowrap">
                      {buyer.totalSpent.toFixed(2)} DA
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                      {buyer.lastOrderAt
                        ? new Date(buyer.lastOrderAt).toLocaleDateString("fr-FR")
                        : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        disabled={busyId === buyer.id}
                        onClick={() => void toggleLoyal(buyer)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
                          buyer.isLoyal
                            ? "bg-amber-100 text-amber-900 hover:bg-amber-200"
                            : "bg-gray-100 text-gray-700 hover:bg-green-50 hover:text-green-800"
                        }`}
                      >
                        {busyId === buyer.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : buyer.isLoyal ? (
                          <StarOff className="h-3.5 w-3.5" />
                        ) : (
                          <Star className="h-3.5 w-3.5" />
                        )}
                        {buyer.isLoyal ? "Retirer" : "Client fidèle"}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/dashboard-supplier/statistics?view=by-client&buyer=${buyer.id}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:border-green-600 hover:text-green-800"
                      >
                        <BarChart3 className="h-3.5 w-3.5" />
                        Stats
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
