"use client";

import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Package,
  Truck,
  CheckCircle,
  Clock,
  Filter,
  Loader2,
  X,
  Eye,
  Printer,
  Phone,
  FileText,
  AlertCircle,
  AlertTriangle,
  CreditCard,
  ExternalLink,
  User,
} from "lucide-react";
import {
  apiFetch,
  checkAuthSession,
  getPaymentsByCommandes,
  getProfile,
  Payment,
  type ClientData,
} from "@/lib/api";
import { printInvoiceSafely } from "@/lib/invoice-print";
import { printDeliveryNoteSafely } from "@/lib/delivery-note-print";
import AppLoadingScreen from "@/components/AppLoadingScreen";
import ExpandableValue from "@/components/ExpandableValue";
import LoyalClientBadge from "@/components/LoyalClientBadge";
import { getApiUrl } from "@/lib/api-config";
import { getMediaUrl } from "@/lib/media-url";
interface OrderProduct {
  _id?: string;
  productId: string;
  name: string;
  price: number;
  quantity: number;
  itemType?: "product" | "machine";
  lineStatus?: "pending" | "accepted" | "rejected";
  promotionId?: string | null;
  normalPrice?: number | null;
  isFreeGift?: boolean;
}

interface Order {
  _id: string;
  total: number;
  products: OrderProduct[];
  idBuyer: {
    _id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone?: string;
    profileImage?: string | null;
  } | null;
  idSupplier: string;
  status: "en attente" | "refusée" | "en cours" | "on route" | "arrived";
  source?: "cart" | "promotion" | "group_sell";
  groupSelleId?: string | null;
  /** Buyer lab is marked loyal by this supplier */
  isLoyalBuyer?: boolean;
  createdAt: string;
  updatedAt: string;
}

interface StockProblemItem {
  productId?: string;
  itemType?: "product" | "machine";
  name: string;
  available?: number;
  requested?: number;
  remaining?: number;
  firstQu?: number;
}

interface StockProblem {
  /** `insufficient`: the reservation was NOT accepted. `low`: accepted, but stock is critical. */
  kind: "insufficient" | "low";
  message?: string;
  items: StockProblemItem[];
}

const stockItemHref = (item: StockProblemItem) => {
  if (!item.productId) return "/dashboard-supplier/products";
  return item.itemType === "machine"
    ? `/dashboard-supplier/machines/${item.productId}`
    : `/dashboard-supplier/products/${item.productId}`;
};

export default function SupplierOrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersCursor, setOrdersCursor] = useState<string | null>(null);
  const [ordersHasMore, setOrdersHasMore] = useState(false);
  const [loadingMoreOrders, setLoadingMoreOrders] = useState(false);
  const [filteredOrders, setFilteredOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [updatingStatus, setUpdatingStatus] = useState<string | null>(null);
  const [payments, setPayments] = useState<{ [commandeId: string]: Payment }>({});
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);
  const [showPaymentAlert, setShowPaymentAlert] = useState(false);
  const [alertPayment, setAlertPayment] = useState<Payment | null>(null);
  const [showConfirmStatusModal, setShowConfirmStatusModal] = useState(false);
  const [pendingStatusChange, setPendingStatusChange] = useState<{ orderId: string; newStatus: "on route" } | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const [recentPaymentOrderIds, setRecentPaymentOrderIds] = useState<Set<string>>(new Set());
  const [stockProblem, setStockProblem] = useState<StockProblem | null>(null);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<
    Array<{ lineId: string; quantity: number; remove: boolean; name: string }>
  >([]);
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);
  const [lineBusyKey, setLineBusyKey] = useState<string | null>(null);
  const [supplierProfile, setSupplierProfile] = useState<ClientData | null>(null);

  // Memoize modal states to ensure consistent dependency array
  const modalStates = useMemo(() => ({
    showPaymentModal,
    showPaymentAlert,
    showConfirmStatusModal,
    showStockProblem: stockProblem !== null,
  }), [showPaymentModal, showPaymentAlert, showConfirmStatusModal, stockProblem]);

  useEffect(() => {
    if (!stockProblem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStockProblem(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stockProblem]);

  useEffect(() => {
    loadOrders();
    void getProfile().then((res) => {
      if (res.success && res.data) setSupplierProfile(res.data);
    });
  }, []);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    const refreshOrders = () => {
      void loadOrders();
    };

    const onPayment = (event: Event) => {
      const data = (event as CustomEvent<{ orderId?: string }>).detail;
      if (data?.orderId) {
        setRecentPaymentOrderIds((prev) => {
          const next = new Set(prev);
          next.add(data.orderId as string);
          return next;
        });
        setTimeout(() => {
          setRecentPaymentOrderIds((prev) => {
            const next = new Set(prev);
            next.delete(data.orderId as string);
            return next;
          });
        }, 5000);
      }
      refreshOrders();
    };

    window.addEventListener("ml:supplier-order", refreshOrders);
    window.addEventListener("ml:supplier-payment", onPayment);
    return () => {
      window.removeEventListener("ml:supplier-order", refreshOrders);
      window.removeEventListener("ml:supplier-payment", onPayment);
    };
  }, []);

  // Prevent body scroll when modals are open
  useEffect(() => {
    const hasOpenModal =
      modalStates.showPaymentModal ||
      modalStates.showPaymentAlert ||
      modalStates.showConfirmStatusModal ||
      modalStates.showStockProblem;
    if (hasOpenModal) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "unset";
    }
    return () => {
      document.body.style.overflow = "unset";
    };
  }, [modalStates]);

  useEffect(() => {
    filterOrders();
  }, [orders, statusFilter]);

  const loadOrders = async (opts?: { append?: boolean; cursor?: string | null }) => {
    try {
      if (!opts?.append) setIsLoading(true);
      setError(null);
      const authed = await checkAuthSession();
      if (!authed) {
        router.push("/login");
        return;
      }

      const API_BASE_URL = getApiUrl();
      const append = Boolean(opts?.append);
      const params = new URLSearchParams({ limit: "50" });
      if (opts?.cursor) params.set("cursor", opts.cursor);

      const response = await apiFetch(
        `${API_BASE_URL}/commandes/supplier?${params.toString()}`
      );
      if (!response.ok) {
        throw new Error("Failed to load orders");
      }

      const result = await response.json();
      if (!result.success) {
        throw new Error(result.message || "Failed to load orders");
      }

      const pageOrders: Order[] = Array.isArray(result.data?.orders)
        ? result.data.orders
        : Array.isArray(result.data)
          ? result.data
          : Array.isArray(result.orders)
            ? result.orders
            : [];
      setOrders((prev) => (append ? [...prev, ...pageOrders] : pageOrders));
      setOrdersHasMore(Boolean(result.data?.hasMore));
      setOrdersCursor(result.data?.nextCursor || null);

      try {
        if (pageOrders.length > 0) {
          const paymentResult = await getPaymentsByCommandes(pageOrders.map((o) => o._id));
          const pagePayments =
            (paymentResult.success && paymentResult.data?.paymentsByCommande
              ? paymentResult.data.paymentsByCommande
              : {}) as { [commandeId: string]: Payment };
          setPayments((prev) => (append ? { ...prev, ...pagePayments } : pagePayments));
        } else if (!append) {
          setPayments({});
        }
      } catch {
        // Payments are optional — do not fail the whole reserves page
      }
    } catch (err) {
      setError("Erreur lors du chargement des réserves");
    } finally {
      setIsLoading(false);
    }
  };

  const loadMoreOrders = async () => {
    if (!ordersHasMore || !ordersCursor || loadingMoreOrders) return;
    setLoadingMoreOrders(true);
    try {
      await loadOrders({ append: true, cursor: ordersCursor });
    } finally {
      setLoadingMoreOrders(false);
    }
  };

  const filterOrders = () => {
    if (statusFilter === "all") {
      setFilteredOrders(orders);
    } else {
      setFilteredOrders(orders.filter((order) => order.status === statusFilter));
    }
  };

  const updateOrderStatus = async (orderId: string, newStatus: "on route") => {
    // Store the pending status change and show confirmation modal
    setPendingStatusChange({ orderId, newStatus });
    setShowConfirmStatusModal(true);
  };

  const confirmStatusChange = async () => {
    if (!pendingStatusChange) return;

    try {
      setUpdatingStatus(pendingStatusChange.orderId);

      const API_BASE_URL = getApiUrl();
      const response = await apiFetch(`${API_BASE_URL}/commandes/${pendingStatusChange.orderId}/status`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status: pendingStatusChange.newStatus }),
      });

      if (!response.ok) {
        const result = await response.json();
        alert(result.message || "Erreur lors de la mise à jour du statut");
        setShowConfirmStatusModal(false);
        setPendingStatusChange(null);
        setUpdatingStatus(null);
        return;
      }

      // Reload orders to get updated data
      await loadOrders();
      
      // Close confirmation modal
      setShowConfirmStatusModal(false);
      setPendingStatusChange(null);

      // If changing to "on route" and payment exists, show success alert
      if (pendingStatusChange.newStatus === "on route") {
        const payment = payments[pendingStatusChange.orderId];
        if (payment) {
          setAlertPayment(payment);
          setShowPaymentAlert(true);
        }
      }
    } catch (err) {
      alert("Une erreur est survenue");
    } finally {
      setUpdatingStatus(null);
    }
  };

  const handlePrintInvoice = (order: Order) => {
    printInvoiceSafely(order);
  };

  const allLinesConfirmed = (order: Order) =>
    order.products.length > 0 &&
    order.products.every((p) => lineStatusOf(p) !== "pending") &&
    order.products.some((p) => lineStatusOf(p) === "accepted");

  const supplierPrintInfo = () => {
    if (!supplierProfile) return undefined;
    const name =
      `${supplierProfile.firstName || ""} ${supplierProfile.lastName || ""}`.trim() ||
      undefined;
    return {
      name,
      email: supplierProfile.email,
      phone: supplierProfile.phone,
      address:
        supplierProfile.address ||
        [supplierProfile.wilaya, supplierProfile.commune]
          .filter(Boolean)
          .join(" · "),
    };
  };

  const handlePrintDeliveryNote = (order: Order) => {
    printDeliveryNoteSafely(order, supplierPrintInfo());
  };

  const confirmGlobalOrder = async (order: Order) => {
    if (!allLinesConfirmed(order)) {
      alert("Acceptez ou refusez tous les articles avant de confirmer.");
      return;
    }
    if (
      !window.confirm(
        "Confirmer la commande globale ? Elle passera « en route » et le bon de livraison s'ouvrira pour impression."
      )
    ) {
      return;
    }
    try {
      setUpdatingStatus(order._id);
      const API_BASE_URL = getApiUrl();
      const response = await apiFetch(
        `${API_BASE_URL}/commandes/${order._id}/status`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "on route" }),
        }
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        alert(result.message || "Confirmation impossible");
        return;
      }
      await loadOrders();
      const payment = payments[order._id];
      if (payment) {
        setAlertPayment(payment);
        setShowPaymentAlert(true);
      }
      const fresh = (result.data as Order) || {
        ...order,
        status: "on route" as const,
      };
      printDeliveryNoteSafely(fresh, supplierPrintInfo());
    } catch {
      alert("Une erreur est survenue");
    } finally {
      setUpdatingStatus(null);
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "en attente":
        return <Clock className="w-5 h-5 text-amber-600" />;
      case "refusée":
        return <X className="w-5 h-5 text-red-600" />;
      case "en cours":
        return <Clock className="w-5 h-5 text-green-600" />;
      case "on route":
        return <Truck className="w-5 h-5 text-orange-600" />;
      case "arrived":
        return <CheckCircle className="w-5 h-5 text-green-600" />;
      default:
        return <Package className="w-5 h-5 text-gray-600" />;
    }
  };

  const getStatusBadge = (status: string) => {
    const styles: Record<string, string> = {
      "en attente": "bg-amber-100 text-amber-800 border-amber-300",
      "refusée": "bg-red-100 text-red-700 border-red-300",
      "en cours": "bg-green-100 text-green-700 border-green-300",
      "on route": "bg-orange-100 text-orange-700 border-orange-300",
      "arrived": "bg-green-100 text-green-700 border-green-300",
    };
    const labels: Record<string, string> = {
      "en attente": "En attente",
      "refusée": "Refusée",
      "en cours": "en cours",
      "on route": "on route",
      "arrived": "arrived",
    };

    return (
      <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${styles[status] || "bg-gray-100 text-gray-700 border-gray-300"}`}>
        {labels[status] || status}
      </span>
    );
  };

  const lineStatusOf = (p: OrderProduct) =>
    p.lineStatus === "accepted" || p.lineStatus === "rejected"
      ? p.lineStatus
      : "pending";

  const respondToPendingOrder = async (orderId: string, action: "accept" | "reject") => {
    const confirmMsg =
      action === "accept"
        ? "Accepter tous les articles encore en attente ? Le stock sera déduit."
        : "Refuser tous les articles encore en attente ? Le client sera notifié.";
    if (!window.confirm(confirmMsg)) return;

    try {
      setUpdatingStatus(orderId);
      const API_BASE_URL = getApiUrl();
      const response = await apiFetch(`${API_BASE_URL}/commandes/${orderId}/${action}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const issues: StockProblemItem[] = Array.isArray(result.stockIssues) ? result.stockIssues : [];
        const isStockError =
          issues.length > 0 ||
          result.code === "INSUFFICIENT_STOCK" ||
          /stock insuffisant/i.test(String(result.message || ""));
        if (action === "accept" && isStockError) {
          setStockProblem({ kind: "insufficient", message: result.message, items: issues });
        } else {
          alert(result.message || "Action impossible");
        }
        return;
      }
      if (
        action === "accept" &&
        Array.isArray(result.lowStockAlerts) &&
        result.lowStockAlerts.length > 0
      ) {
        setStockProblem({ kind: "low", items: result.lowStockAlerts });
      }
      await loadOrders();
    } catch {
      alert("Une erreur est survenue");
    } finally {
      setUpdatingStatus(null);
    }
  };

  const respondToLine = async (
    orderId: string,
    lineId: string,
    action: "accept" | "reject"
  ) => {
    if (!lineId) {
      alert("Identifiant d'article manquant — rechargez la page.");
      return;
    }
    const confirmMsg =
      action === "accept"
        ? "Accepter cet article ? Le stock sera déduit."
        : "Refuser cet article ? Le laboratoire sera notifié.";
    if (!window.confirm(confirmMsg)) return;

    const busy = `${orderId}:${lineId}:${action}`;
    try {
      setLineBusyKey(busy);
      const API_BASE_URL = getApiUrl();
      const response = await apiFetch(
        `${API_BASE_URL}/commandes/${orderId}/lines/${lineId}/${action}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
        }
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const issues: StockProblemItem[] = Array.isArray(result.stockIssues)
          ? result.stockIssues
          : [];
        if (action === "accept" && (issues.length > 0 || result.code === "INSUFFICIENT_STOCK")) {
          setStockProblem({
            kind: "insufficient",
            message: result.message,
            items: issues,
          });
        } else {
          alert(result.message || "Action impossible");
        }
        return;
      }
      if (
        action === "accept" &&
        Array.isArray(result.lowStockAlerts) &&
        result.lowStockAlerts.length > 0
      ) {
        setStockProblem({ kind: "low", items: result.lowStockAlerts });
      }
      await loadOrders();
    } catch {
      alert("Une erreur est survenue");
    } finally {
      setLineBusyKey(null);
    }
  };

  const startEditOrder = (order: Order) => {
    setEditingOrderId(order._id);
    setEditDraft(
      order.products.map((p, idx) => ({
        lineId: p._id || String(idx),
        quantity: p.quantity,
        remove: false,
        name: p.name,
      }))
    );
  };

  const saveEditedOrder = async (orderId: string) => {
    if (editDraft.length === 0) return;
    const kept = editDraft.filter((d) => !d.remove);
    if (kept.length === 0) {
      alert("Gardez au moins un article dans la réserve.");
      return;
    }
    try {
      setSavingOrderId(orderId);
      const API_BASE_URL = getApiUrl();
      const response = await apiFetch(`${API_BASE_URL}/commandes/${orderId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          products: editDraft.map((d) => ({
            lineId: d.lineId,
            quantity: d.quantity,
            remove: d.remove,
          })),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        alert(result.message || "Mise à jour impossible");
        return;
      }
      setEditingOrderId(null);
      setEditDraft([]);
      await loadOrders();
    } catch {
      alert("Une erreur est survenue");
    } finally {
      setSavingOrderId(null);
    }
  };

  if (isLoading) {
    return <AppLoadingScreen />;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white shadow-sm border-b border-gray-200 sticky top-0 z-40">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-gradient-to-br from-green-700 to-emerald-800 rounded-xl flex items-center justify-center shadow-lg">
                  <Package className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h1 className="text-2xl font-bold text-gray-900">Mes Réserves</h1>
                  <p className="text-sm text-gray-600">
                    {orders.length} réserve{orders.length > 1 ? "s" : ""} au total
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Status Filter */}
          <div className="flex items-center gap-4">
            <Filter className="w-5 h-5 text-gray-400" />
            <div className="flex gap-2 flex-wrap">
              <button
                onClick={() => setStatusFilter("all")}
                className={`px-4 py-2 rounded-lg font-medium transition-all ${
                  statusFilter === "all"
                    ? "bg-green-600 text-white shadow-lg"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                Toutes
              </button>
              <button
                onClick={() => setStatusFilter("en attente")}
                className={`px-4 py-2 rounded-lg font-medium transition-all flex items-center gap-2 ${
                  statusFilter === "en attente"
                    ? "bg-amber-600 text-white shadow-lg"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                <Clock className="w-4 h-4" />
                En attente
              </button>
              <button
                onClick={() => setStatusFilter("en cours")}
                className={`px-4 py-2 rounded-lg font-medium transition-all flex items-center gap-2 ${
                  statusFilter === "en cours"
                    ? "bg-green-600 text-white shadow-lg"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                <Clock className="w-4 h-4" />
                En cours
              </button>
              <button
                onClick={() => setStatusFilter("on route")}
                className={`px-4 py-2 rounded-lg font-medium transition-all flex items-center gap-2 ${
                  statusFilter === "on route"
                    ? "bg-orange-600 text-white shadow-lg"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                <Truck className="w-4 h-4" />
                En route
              </button>
              <button
                onClick={() => setStatusFilter("arrived")}
                className={`px-4 py-2 rounded-lg font-medium transition-all flex items-center gap-2 ${
                  statusFilter === "arrived"
                    ? "bg-green-600 text-white shadow-lg"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                <CheckCircle className="w-4 h-4" />
                Arrivées
              </button>
              <button
                onClick={() => setStatusFilter("refusée")}
                className={`px-4 py-2 rounded-lg font-medium transition-all flex items-center gap-2 ${
                  statusFilter === "refusée"
                    ? "bg-red-600 text-white shadow-lg"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                <X className="w-4 h-4" />
                Refusée
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="container mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {error && (
          <div className="mb-6 p-4 bg-red-50 border-l-4 border-red-500 rounded-xl">
            <p className="text-sm text-red-700">{error}</p>
          </div>
        )}

        {filteredOrders.length === 0 ? (
          <div className="bg-white rounded-2xl shadow-lg border border-gray-200 p-12 text-center">
            <Package className="w-16 h-16 text-gray-400 mx-auto mb-4" />
            <h3 className="text-xl font-semibold text-gray-900 mb-2">
              {orders.length === 0 ? "Aucune réserve" : "Aucune réserve trouvée"}
            </h3>
            <p className="text-gray-600">
              {orders.length === 0
                ? "Aucune réserve n'a été passée pour le moment"
                : "Essayez de modifier vos filtres"}
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {filteredOrders.map((order) => (
              <div
                key={order._id}
                className="bg-white rounded-2xl shadow-lg border border-gray-200 overflow-hidden hover:shadow-xl transition-all"
              >
                <div className="p-6">
                  {/* Order Header */}
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2 flex-wrap">
                        {getStatusIcon(order.status)}
                        <h3 className="text-lg font-bold text-gray-900">
                          Réserve #{order._id.slice(-8).toUpperCase()}
                        </h3>
                        {getStatusBadge(order.status)}
                        {order.isLoyalBuyer ? <LoyalClientBadge compact /> : null}
                        {(order.source === "group_sell" || !!order.groupSelleId) && (
                          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800 border border-green-200">
                            Depuis annonce (vente groupée)
                          </span>
                        )}
                        {order.source === "promotion" && (
                          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-orange-100 text-orange-800 border border-orange-200">
                            Depuis la section Promotions
                          </span>
                        )}
                      </div>
                      {order.idBuyer ? (
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 text-sm text-gray-600 min-w-0 flex-wrap">
                            <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full bg-blue-100 ring-1 ring-blue-200">
                              {order.idBuyer.profileImage ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={getMediaUrl(order.idBuyer.profileImage) || ""}
                                  alt=""
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <span className="flex h-full w-full items-center justify-center text-blue-700">
                                  <User className="h-4 w-4" />
                                </span>
                              )}
                            </span>
                            <span className="shrink-0">Client:</span>
                            <ExpandableValue
                              value={`${order.idBuyer.firstName} ${order.idBuyer.lastName}`}
                              title="Client"
                              maxLength={28}
                              className="min-w-0"
                              valueClassName="text-sm text-gray-600"
                            />
                            {order.isLoyalBuyer ? <LoyalClientBadge compact /> : null}
                          </div>
                          <div className="flex items-center gap-1 text-sm text-gray-600 min-w-0">
                            <span className="shrink-0">Email:</span>
                            <ExpandableValue
                              value={order.idBuyer.email}
                              title="Email"
                              maxLength={28}
                              className="min-w-0"
                              valueClassName="text-sm text-gray-600"
                            />
                          </div>
                          {order.idBuyer.phone && (
                            <p className="text-sm text-gray-600 flex items-center gap-1 mt-1 min-w-0">
                              <Phone className="w-3 h-3 shrink-0" />
                              <ExpandableValue
                                value={order.idBuyer.phone}
                                title="Téléphone"
                                maxLength={18}
                                className="min-w-0"
                                valueClassName="text-sm text-gray-600"
                              />
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="text-sm text-gray-500 italic">
                          Informations client non disponibles
                        </p>
                      )}
                      <p className="text-sm text-gray-500 mt-1">
                        Date: {new Date(order.createdAt).toLocaleString("fr-FR")}
                      </p>
                    </div>
                    <div className="text-right min-w-0">
                      <ExpandableValue
                        value={`${order.total.toFixed(2)} DA`}
                        title="Total"
                        maxLength={14}
                        className="justify-end"
                        valueClassName="text-2xl font-bold text-green-600"
                      />
                    </div>
                  </div>

                  <div className="mb-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-semibold text-gray-900">Articles:</h4>
                      {(order.status === "en attente" || order.status === "en cours") && (
                        editingOrderId === order._id ? (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => void saveEditedOrder(order._id)}
                              disabled={savingOrderId === order._id}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-green-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-800 disabled:opacity-50"
                            >
                              {savingOrderId === order._id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : null}
                              Enregistrer &amp; notifier
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingOrderId(null);
                                setEditDraft([]);
                              }}
                              className="rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-200"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEditOrder(order)}
                            className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:border-green-600 hover:text-green-800"
                          >
                            Modifier la réserve
                          </button>
                        )
                      )}
                    </div>
                    <div className="space-y-2">
                      {order.products.map((product, index) => {
                        const lineId = product._id || "";
                        const status = lineStatusOf(product);
                        const draft = editDraft.find((d) => d.lineId === lineId);
                        const isEditing =
                          editingOrderId === order._id && Boolean(draft);
                        const acceptBusy =
                          lineBusyKey === `${order._id}:${lineId}:accept`;
                        const rejectBusy =
                          lineBusyKey === `${order._id}:${lineId}:reject`;

                        return (
                          <div
                            key={lineId || index}
                            className={`rounded-lg p-3 ${
                              status === "rejected"
                                ? "bg-red-50 border border-red-100"
                                : status === "accepted"
                                  ? "bg-green-50 border border-green-100"
                                  : "bg-gray-50"
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                  <ExpandableValue
                                    value={product.name}
                                    title="Article"
                                    maxLength={32}
                                    className="min-w-0"
                                    valueClassName="font-medium text-gray-900"
                                  />
                                  {product.itemType === "machine" && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-green-100 text-green-700">
                                      Machine
                                    </span>
                                  )}
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                      status === "accepted"
                                        ? "bg-emerald-100 text-emerald-800"
                                        : status === "rejected"
                                          ? "bg-red-100 text-red-700"
                                          : "bg-amber-100 text-amber-800"
                                    }`}
                                  >
                                    {status === "accepted"
                                      ? "Accepté"
                                      : status === "rejected"
                                        ? "Refusé"
                                        : "En attente"}
                                  </span>
                                  {product.isFreeGift ? (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-green-100 text-green-700">
                                      Offert (promotion)
                                    </span>
                                  ) : product.promotionId ? (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-orange-100 text-orange-700">
                                      Prix promo
                                    </span>
                                  ) : null}
                                </div>
                                {isEditing && draft && status !== "accepted" ? (
                                  <div className="mt-2 flex flex-wrap items-center gap-2">
                                    <label className="text-xs text-gray-600">Qté</label>
                                    <input
                                      type="number"
                                      min={1}
                                      disabled={draft.remove}
                                      value={draft.quantity}
                                      onChange={(e) => {
                                        const q = Math.max(
                                          1,
                                          Math.floor(Number(e.target.value) || 1)
                                        );
                                        setEditDraft((prev) =>
                                          prev.map((d) =>
                                            d.lineId === lineId
                                              ? { ...d, quantity: q }
                                              : d
                                          )
                                        );
                                      }}
                                      className="w-20 rounded-lg border border-gray-200 px-2 py-1 text-sm"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditDraft((prev) =>
                                          prev.map((d) =>
                                            d.lineId === lineId
                                              ? { ...d, remove: !d.remove }
                                              : d
                                          )
                                        )
                                      }
                                      className={`rounded-lg px-2 py-1 text-xs font-semibold ${
                                        draft.remove
                                          ? "bg-red-600 text-white"
                                          : "bg-white text-red-600 ring-1 ring-red-200"
                                      }`}
                                    >
                                      {draft.remove ? "Annuler retrait" : "Retirer"}
                                    </button>
                                    {draft.remove ? (
                                      <span className="text-xs text-red-600">
                                        Sera retiré à l&apos;enregistrement
                                      </span>
                                    ) : null}
                                  </div>
                                ) : (
                                  <p className="text-sm text-gray-600">
                                    {product.price.toFixed(2)} DA × {product.quantity}
                                    {typeof product.normalPrice === "number" &&
                                      product.normalPrice > product.price && (
                                        <span className="ml-2 text-xs text-gray-400 line-through">
                                          {product.normalPrice.toFixed(2)} DA
                                        </span>
                                      )}
                                  </p>
                                )}
                              </div>
                              <div className="flex flex-col items-end gap-2">
                                <p className="font-semibold text-gray-900">
                                  {(product.price * product.quantity).toFixed(2)} DA
                                </p>
                                {status === "pending" &&
                                  (order.status === "en attente" ||
                                    order.status === "en cours") &&
                                  lineId && (
                                    <div className="flex gap-1.5">
                                      <button
                                        type="button"
                                        disabled={Boolean(lineBusyKey)}
                                        onClick={() =>
                                          void respondToLine(
                                            order._id,
                                            lineId,
                                            "accept"
                                          )
                                        }
                                        className="inline-flex items-center gap-1 rounded-lg bg-green-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-green-700 disabled:opacity-50"
                                      >
                                        {acceptBusy ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          <CheckCircle className="h-3 w-3" />
                                        )}
                                        Accepter
                                      </button>
                                      <button
                                        type="button"
                                        disabled={Boolean(lineBusyKey)}
                                        onClick={() =>
                                          void respondToLine(
                                            order._id,
                                            lineId,
                                            "reject"
                                          )
                                        }
                                        className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-700 disabled:opacity-50"
                                      >
                                        {rejectBusy ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          <X className="h-3 w-3" />
                                        )}
                                        Refuser
                                      </button>
                                    </div>
                                  )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Payment Section */}
                  <div className="mb-4 pt-4 border-t border-gray-200">
                    <div className="flex items-center justify-between mb-3 gap-3">
                      <h4 className="font-semibold text-gray-900">Preuve de paiement:</h4>
                      {recentPaymentOrderIds.has(order._id) && (
                        <span className="px-3 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-700 border border-green-300 animate-pulse">
                          Preuve recue maintenant
                        </span>
                      )}
                    </div>
                    {payments[order._id] ? (
                      <div className="flex items-center gap-3 p-3 bg-green-50 rounded-lg border border-green-200">
                        <CheckCircle className="w-5 h-5 text-green-600" />
                        <span className="text-sm text-green-700 font-medium flex-1">Preuve de paiement reçue</span>
                        <button
                          onClick={() => {
                            setSelectedPayment(payments[order._id]);
                            setShowPaymentModal(true);
                          }}
                          className="flex items-center gap-2 px-3 py-1.5 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition-all"
                        >
                          <Eye className="w-4 h-4" />
                          Voir les détails
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-3 p-3 bg-yellow-50 rounded-lg border border-yellow-200">
                        <AlertCircle className="w-5 h-5 text-yellow-600" />
                        <span className="text-sm text-yellow-700">Le paiement n'a pas encore été effectué</span>
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-between pt-4 border-t border-gray-200">
                    {/* Status Update Actions */}
                    <div className="flex items-center gap-3">
                      {(order.status === "en attente" ||
                        (order.status === "en cours" &&
                          order.products.some(
                            (p) => lineStatusOf(p) === "pending"
                          ))) && (
                        <>
                          <button
                            onClick={() =>
                              void respondToPendingOrder(order._id, "accept")
                            }
                            disabled={updatingStatus === order._id}
                            className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {updatingStatus === order._id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <CheckCircle className="w-4 h-4" />
                            )}
                            Tout accepter
                          </button>
                          <button
                            onClick={() =>
                              void respondToPendingOrder(order._id, "reject")
                            }
                            disabled={updatingStatus === order._id}
                            className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg font-semibold hover:bg-red-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <X className="w-4 h-4" />
                            Tout refuser
                          </button>
                        </>
                      )}
                      {order.status === "en cours" &&
                        allLinesConfirmed(order) && (
                        <button
                          onClick={() => void confirmGlobalOrder(order)}
                          disabled={updatingStatus === order._id}
                          className="flex items-center gap-2 px-4 py-2 bg-orange-600 text-white rounded-lg font-semibold hover:bg-orange-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {updatingStatus === order._id ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              Confirmation...
                            </>
                          ) : (
                            <>
                              <Truck className="w-4 h-4" />
                              Confirmer la commande globale
                            </>
                          )}
                        </button>
                      )}
                      {order.status === "on route" && (
                        <div className="flex items-center gap-2 text-orange-600">
                          <Truck className="w-5 h-5" />
                          <span className="font-semibold">En route — en attente de confirmation du labo</span>
                        </div>
                      )}
                      {order.status === "arrived" && (
                        <div className="flex items-center gap-2 text-green-600">
                          <CheckCircle className="w-5 h-5" />
                          <span className="font-semibold">Réserve reçue par le labo</span>
                        </div>
                      )}
                      {order.status === "refusée" && (
                        <div className="flex items-center gap-2 text-red-600">
                          <X className="w-5 h-5" />
                          <span className="font-semibold">Réserve refusée</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {(order.status === "on route" ||
                        order.status === "arrived" ||
                        (order.status === "en cours" &&
                          allLinesConfirmed(order))) && (
                        <button
                          type="button"
                          onClick={() => handlePrintDeliveryNote(order)}
                          className="flex items-center gap-2 px-4 py-2 bg-emerald-700 text-white rounded-lg font-semibold hover:bg-emerald-800 transition-all"
                        >
                          <FileText className="w-4 h-4" />
                          Bon de livraison
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handlePrintInvoice(order)}
                        className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 transition-all"
                      >
                        <Printer className="w-4 h-4" />
                        Facture
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {ordersHasMore && (
              <div className="flex justify-center pt-4">
                <button
                  type="button"
                  onClick={() => void loadMoreOrders()}
                  disabled={loadingMoreOrders}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-white border border-gray-300 text-gray-800 rounded-xl font-semibold hover:bg-gray-50 disabled:opacity-50"
                >
                  {loadingMoreOrders ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Chargement...
                    </>
                  ) : (
                    "Charger plus de réserves"
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Payment Details Modal */}
      {isMounted &&
        showPaymentModal &&
        selectedPayment &&
        createPortal(
        <>
          <div
              className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[2147483646] transition-opacity animate-fade-in"
            onClick={() => {
              setShowPaymentModal(false);
              setSelectedPayment(null);
            }}
          />
            <div className="fixed inset-0 z-[2147483647] flex items-center justify-center p-3 sm:p-4 md:p-6 pointer-events-none">
            <div className="bg-white rounded-xl sm:rounded-2xl shadow-2xl max-w-5xl w-full max-h-[95vh] sm:max-h-[90vh] flex flex-col pointer-events-auto" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="flex justify-between items-center border-b border-gray-200 px-4 sm:px-6 py-3 sm:py-4 bg-gradient-to-r from-green-50 to-emerald-50 rounded-t-xl sm:rounded-t-2xl sticky top-0 z-10">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                <div className="w-8 h-8 sm:w-10 sm:h-10 bg-green-600 rounded-lg flex items-center justify-center flex-shrink-0">
                  <FileText className="w-4 h-4 sm:w-6 sm:h-6 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg md:text-xl font-bold text-gray-900 truncate">Détails de la preuve de paiement</h3>
                  <p className="text-xs sm:text-sm text-gray-600 truncate">Document de paiement de la Poste Algérienne</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setShowPaymentModal(false);
                  setSelectedPayment(null);
                }}
                className="p-1.5 sm:p-2 hover:bg-gray-100 rounded-lg transition-colors flex-shrink-0 ml-2"
              >
                <X className="w-5 h-5 sm:w-6 sm:h-6 text-gray-600" />
              </button>
            </div>
            
            {/* Content - Scrollable */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 sm:space-y-6">
              {/* Payment Info Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
                <div className="bg-green-50 rounded-lg sm:rounded-xl p-3 sm:p-4 border border-green-200">
                  <p className="text-xs font-medium text-green-600 uppercase tracking-wide mb-1">Montant</p>
                  <p className="text-xl sm:text-2xl font-bold text-green-900">{selectedPayment.total.toFixed(2)} DA</p>
                </div>
                <div className="bg-purple-50 rounded-lg sm:rounded-xl p-3 sm:p-4 border border-purple-200">
                  <p className="text-xs font-medium text-purple-600 uppercase tracking-wide mb-1">Date d'upload</p>
                  <p className="text-base sm:text-lg font-semibold text-purple-900">
                    {new Date(selectedPayment.createdAt).toLocaleDateString("fr-FR", {
                      day: "2-digit",
                      month: "long",
                      year: "numeric"
                    })}
                  </p>
                  <p className="text-xs sm:text-sm text-purple-700 mt-1">
                    {new Date(selectedPayment.createdAt).toLocaleTimeString("fr-FR", {
                      hour: "2-digit",
                      minute: "2-digit"
                    })}
                  </p>
                </div>
                <div className="bg-green-50 rounded-lg sm:rounded-xl p-3 sm:p-4 border border-green-200">
                  <p className="text-xs font-medium text-green-600 uppercase tracking-wide mb-1">Statut</p>
                  <div className="flex items-center gap-2 mt-1">
                    <CheckCircle className="w-4 h-4 sm:w-5 sm:h-5 text-green-600" />
                    <p className="text-base sm:text-lg font-semibold text-green-900">Confirmé</p>
                  </div>
                </div>
              </div>

              {/* PDF Viewer */}
              <div className="border-t border-gray-200 pt-4 sm:pt-6">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 mb-3 sm:mb-4">
                  <div className="min-w-0">
                    <p className="text-base sm:text-lg font-semibold text-gray-900 mb-1">Document PDF</p>
                    <p className="text-xs sm:text-sm text-gray-600">Preuve de paiement de la Poste Algérienne</p>
                  </div>
                  <a
                    href={getMediaUrl(`uploads/payments/${selectedPayment.image}`) || "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 bg-green-600 text-white rounded-lg font-semibold text-sm sm:text-base hover:bg-green-700 transition-all shadow-lg hover:shadow-xl w-full sm:w-auto justify-center"
                  >
                    <FileText className="w-4 h-4" />
                    Télécharger
                  </a>
                </div>
                <div className="bg-gray-50 rounded-lg sm:rounded-xl p-2 sm:p-4 border-2 border-gray-200 shadow-inner">
                  <iframe
                    src={getMediaUrl(`uploads/payments/${selectedPayment.image}`) || ""}
                    className="w-full h-[400px] sm:h-[500px] md:h-[600px] rounded-lg border border-gray-300"
                    title="Payment proof"
                  />
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex justify-end gap-3 px-4 sm:px-6 py-3 sm:py-4 border-t border-gray-200 bg-gray-50 rounded-b-xl sm:rounded-b-2xl sticky bottom-0">
              <button
                onClick={() => {
                  setShowPaymentModal(false);
                  setSelectedPayment(null);
                }}
                className="px-4 sm:px-6 py-2 sm:py-2.5 bg-gray-200 text-gray-700 rounded-lg font-semibold text-sm sm:text-base hover:bg-gray-300 transition-all w-full sm:w-auto"
              >
                Fermer
              </button>
            </div>
          </div>
          </div>
          </>,
          document.body
      )}

      {/* Confirmation Modal Before Status Change */}
      {isMounted &&
        showConfirmStatusModal &&
        pendingStatusChange &&
        createPortal(
        <>
          <div
              className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[2147483646] transition-opacity animate-fade-in"
            onClick={() => {
              setShowConfirmStatusModal(false);
              setPendingStatusChange(null);
            }}
          />
            <div className="fixed inset-0 z-[2147483647] flex items-center justify-center p-3 sm:p-4 md:p-6 pointer-events-none">
            <div className="bg-white rounded-xl sm:rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto pointer-events-auto" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className={`px-4 sm:px-6 py-4 sm:py-5 sticky top-0 z-10 ${payments[pendingStatusChange.orderId] ? 'bg-gradient-to-r from-green-700 to-emerald-800' : 'bg-gradient-to-r from-yellow-600 to-orange-600'}`}>
              <div className="flex items-center gap-2 sm:gap-3">
                <div className={`w-10 h-10 sm:w-12 sm:h-12 bg-white/20 rounded-full flex items-center justify-center backdrop-blur-sm flex-shrink-0`}>
                  {payments[pendingStatusChange.orderId] ? (
                    <CheckCircle className="w-5 h-5 sm:w-7 sm:h-7 text-white" />
                  ) : (
                    <AlertCircle className="w-5 h-5 sm:w-7 sm:h-7 text-white" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg md:text-xl font-bold text-white">
                    Confirmer le changement de statut
                  </h3>
                  <p className="text-xs sm:text-sm text-white/90 mt-1">
                    Mettre la réserve en route
                  </p>
                </div>
              </div>
            </div>
            
            {/* Content */}
            <div className="p-4 sm:p-6 space-y-4 sm:space-y-6">
              {/* Payment Info if exists */}
              {payments[pendingStatusChange.orderId] ? (
                <>
                  <div className="bg-green-50 rounded-lg sm:rounded-xl p-4 sm:p-5 border-2 border-green-200">
                    <div className="flex items-center gap-2 sm:gap-3 mb-3 sm:mb-4">
                      <CheckCircle className="w-5 h-5 sm:w-6 sm:h-6 text-green-600 flex-shrink-0" />
                      <p className="font-semibold text-sm sm:text-base text-green-900">Preuve de paiement disponible</p>
                    </div>
                    <div className="space-y-2 sm:space-y-3">
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 sm:gap-0 py-2 border-b border-green-200">
                        <span className="text-xs sm:text-sm font-medium text-gray-700 flex items-center gap-2">
                          <CreditCard className="w-3 h-3 sm:w-4 sm:h-4 text-green-600" />
                          Montant:
                        </span>
                        <span className="text-base sm:text-lg font-bold text-green-900">{payments[pendingStatusChange.orderId].total.toFixed(2)} DA</span>
                      </div>
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 sm:gap-0 py-2">
                        <span className="text-xs sm:text-sm font-medium text-gray-700 flex items-center gap-2">
                          <Clock className="w-3 h-3 sm:w-4 sm:h-4 text-green-600" />
                          Date d'upload:
                        </span>
                        <span className="text-xs sm:text-sm font-semibold text-gray-900">
                          {new Date(payments[pendingStatusChange.orderId].createdAt).toLocaleString("fr-FR", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit"
                          })}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setSelectedPayment(payments[pendingStatusChange.orderId]);
                        setShowPaymentModal(true);
                        setShowConfirmStatusModal(false);
                      }}
                      className="mt-3 sm:mt-4 w-full px-3 sm:px-4 py-2 bg-green-600 text-white rounded-lg font-semibold text-sm sm:text-base hover:bg-green-700 transition-all flex items-center justify-center gap-2"
                    >
                      <Eye className="w-4 h-4" />
                      Voir le document complet
                    </button>
                  </div>
                  <p className="text-xs sm:text-sm text-gray-600 text-center">
                    La preuve de paiement a été vérifiée. Êtes-vous sûr de vouloir mettre cette réserve en route ?
                  </p>
                </>
              ) : (
                <>
                  <div className="bg-yellow-50 rounded-lg sm:rounded-xl p-4 sm:p-5 border-2 border-yellow-200">
                    <div className="flex items-center gap-2 sm:gap-3 mb-2">
                      <AlertCircle className="w-5 h-5 sm:w-6 sm:h-6 text-yellow-600 flex-shrink-0" />
                      <p className="font-semibold text-sm sm:text-base text-yellow-900">Aucune preuve de paiement</p>
                    </div>
                    <p className="text-xs sm:text-sm text-yellow-800">
                      Aucune preuve de paiement n&apos;a été uploadée pour cette réserve. Voulez-vous quand même mettre la réserve en route ?
                    </p>
                  </div>
                </>
              )}

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 pt-2">
                <button
                  onClick={() => {
                    setShowConfirmStatusModal(false);
                    setPendingStatusChange(null);
                  }}
                  className="flex-1 px-4 py-2 sm:py-2.5 bg-gray-200 text-gray-700 rounded-lg font-semibold text-sm sm:text-base hover:bg-gray-300 transition-all"
                >
                  Annuler
                </button>
                <button
                  onClick={confirmStatusChange}
                  disabled={updatingStatus === pendingStatusChange.orderId}
                  className={`flex-1 px-4 py-2 sm:py-2.5 rounded-lg font-semibold text-sm sm:text-base transition-all shadow-lg hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 ${
                    payments[pendingStatusChange.orderId]
                      ? "bg-green-600 text-white hover:bg-green-700"
                      : "bg-yellow-600 text-white hover:bg-yellow-700"
                  }`}
                >
                  {updatingStatus === pendingStatusChange.orderId ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Mise à jour...
                    </>
                  ) : (
                    <>
                      <CheckCircle className="w-4 h-4" />
                      Oui, confirmer
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
          </div>
          </>,
          document.body
      )}

      {/* Payment Alert Modal (when confirming order to on route) */}
      {isMounted &&
        showPaymentAlert &&
        alertPayment &&
        createPortal(
        <>
          <div
              className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[2147483646] transition-opacity animate-fade-in"
            onClick={() => {
              setShowPaymentAlert(false);
              setAlertPayment(null);
            }}
          />
            <div className="fixed inset-0 z-[2147483647] flex items-center justify-center p-3 sm:p-4 md:p-6 pointer-events-none">
            <div className="bg-white rounded-xl sm:rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto pointer-events-auto" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="bg-gradient-to-r from-green-700 to-emerald-800 px-4 sm:px-6 py-4 sm:py-5 sticky top-0 z-10">
              <div className="flex items-center gap-2 sm:gap-3">
                <div className="w-10 h-10 sm:w-12 sm:h-12 bg-white/20 rounded-full flex items-center justify-center backdrop-blur-sm flex-shrink-0">
                  <CheckCircle className="w-5 h-5 sm:w-7 sm:h-7 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg md:text-xl font-bold text-white">Preuve de paiement confirmée</h3>
                  <p className="text-xs sm:text-sm text-green-100 mt-1">
                    Réserve mise en route avec succès
                  </p>
                </div>
              </div>
            </div>
            
            {/* Content */}
            <div className="p-4 sm:p-6 space-y-3 sm:space-y-4">
              <p className="text-xs sm:text-sm text-gray-600">
                La réserve a été confirmée et mise en route. Voici les détails de la preuve de paiement :
              </p>
              
              <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-lg sm:rounded-xl p-4 sm:p-5 border-2 border-green-200 space-y-2 sm:space-y-3">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 sm:gap-0 py-2 border-b border-green-200">
                  <span className="text-xs sm:text-sm font-medium text-gray-700 flex items-center gap-2">
                    <CreditCard className="w-3 h-3 sm:w-4 sm:h-4 text-green-600" />
                    Montant:
                  </span>
                  <span className="text-base sm:text-lg font-bold text-green-900">{alertPayment.total.toFixed(2)} DA</span>
                </div>
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 sm:gap-0 py-2">
                  <span className="text-xs sm:text-sm font-medium text-gray-700 flex items-center gap-2">
                    <Clock className="w-3 h-3 sm:w-4 sm:h-4 text-green-600" />
                    Date d'upload:
                  </span>
                  <span className="text-xs sm:text-sm font-semibold text-gray-900">
                    {new Date(alertPayment.createdAt).toLocaleString("fr-FR", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit"
                    })}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 pt-2">
                <button
                  onClick={() => {
                    setShowPaymentAlert(false);
                    setAlertPayment(null);
                  }}
                  className="flex-1 px-4 py-2 sm:py-2.5 bg-green-600 text-white rounded-lg font-semibold text-sm sm:text-base hover:bg-green-700 transition-all shadow-lg hover:shadow-xl"
                >
                  OK
                </button>
                <button
                  onClick={() => {
                    setSelectedPayment(alertPayment);
                    setShowPaymentModal(true);
                    setShowPaymentAlert(false);
                    setAlertPayment(null);
                  }}
                  className="flex-1 px-4 py-2 sm:py-2.5 bg-green-600 text-white rounded-lg font-semibold text-sm sm:text-base hover:bg-green-700 transition-all flex items-center justify-center gap-2 shadow-lg hover:shadow-xl"
                >
                  <Eye className="w-4 h-4" />
                  Voir le document
                </button>
              </div>
            </div>
          </div>
          </div>
          </>,
          document.body
      )}

      {/* Stock problem modal (accepting a reservation) */}
      {isMounted &&
        stockProblem &&
        createPortal(
          <>
            <div
              className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[2147483646] animate-fade-in"
              onClick={() => setStockProblem(null)}
            />
            <div className="fixed inset-0 z-[2147483647] flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none">
              <div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="stock-problem-title"
                className="pointer-events-auto flex w-full max-w-lg max-h-[90dvh] flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl ring-4 ring-red-500/40 animate-fade-in-up"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="shrink-0 bg-gradient-to-r from-red-600 to-rose-600 px-4 sm:px-6 py-4 sm:py-5">
                  <div className="flex items-start gap-3">
                    <div className="flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-full bg-white/20 animate-pulse">
                      <AlertTriangle className="h-6 w-6 sm:h-7 sm:w-7 text-white" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-red-100">Urgent</p>
                      <h3 id="stock-problem-title" className="text-base sm:text-xl font-bold text-white">
                        {stockProblem.kind === "insufficient"
                          ? "Stock insuffisant — réserve non acceptée"
                          : "Réserve acceptée — stock critique"}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStockProblem(null)}
                      className="shrink-0 rounded-lg p-1.5 text-white hover:bg-white/20 transition-colors"
                      aria-label="Fermer"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4">
                  <div className="rounded-xl border-2 border-red-200 bg-red-50 p-3 sm:p-4 text-sm text-red-900">
                    {stockProblem.kind === "insufficient" ? (
                      <>
                        <p className="font-semibold">Vous ne pouvez pas accepter cette réserve.</p>
                        <p className="mt-1">
                          La quantité disponible est inférieure à la quantité demandée par le laboratoire.
                          Mettez à jour le stock de l&apos;article puis acceptez à nouveau, ou refusez la réserve.
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="font-semibold">Le stock restant est très bas (≤ 20% du stock initial).</p>
                        <p className="mt-1">
                          Réapprovisionnez rapidement pour ne pas bloquer les prochaines réserves.
                        </p>
                      </>
                    )}
                  </div>

                  {stockProblem.items.length > 0 ? (
                    <ul className="space-y-2">
                      {stockProblem.items.map((item, index) => (
                        <li
                          key={`${item.productId || item.name}-${index}`}
                          className="flex flex-col gap-3 rounded-xl border border-red-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-900 break-words">{item.name}</p>
                            <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                              {stockProblem.kind === "insufficient" ? (
                                <>
                                  <span className="rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-700">
                                    Disponible : {item.available ?? 0}
                                  </span>
                                  <span className="rounded-full bg-gray-100 px-2 py-0.5 font-semibold text-gray-700">
                                    Demandé : {item.requested ?? "—"}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <span className="rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-700">
                                    Restant : {item.remaining ?? 0}
                                  </span>
                                  {item.firstQu != null && (
                                    <span className="rounded-full bg-gray-100 px-2 py-0.5 font-semibold text-gray-700">
                                      Stock initial : {item.firstQu}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setStockProblem(null);
                              router.push(stockItemHref(item));
                            }}
                            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 transition-colors"
                          >
                            <ExternalLink className="h-4 w-4" />
                            {item.itemType === "machine" ? "Voir la machine" : "Voir le produit"}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    stockProblem.message && (
                      <p className="rounded-xl border border-red-200 bg-white p-3 text-sm font-medium text-gray-800 break-words">
                        {stockProblem.message}
                      </p>
                    )
                  )}
                </div>

                <div
                  className="shrink-0 flex flex-col-reverse gap-2 border-t border-gray-100 p-4 sm:flex-row sm:justify-end sm:px-6"
                  style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
                >
                  <button
                    type="button"
                    onClick={() => setStockProblem(null)}
                    className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
                  >
                    Fermer
                  </button>
                  {stockProblem.items.length !== 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setStockProblem(null);
                        router.push("/dashboard-supplier/products");
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 transition-colors"
                    >
                      <Package className="h-4 w-4" />
                      Voir mes produits
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>,
          document.body
        )}
    </div>
  );
}
