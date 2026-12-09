"use client";

import { useState, useEffect, Suspense, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import {
  Package,
  Filter,
  Eye,
  Edit,
  Trash2,
  Image as ImageIcon,
  DollarSign,
  Clock,
  Plus,
  Loader2,
  AlertCircle,
  Megaphone,
  CheckCircle,
  X,
  CreditCard,
  History,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Crown,
  FileText,
  ExternalLink,
  FlaskConical,
  HandCoins,
  Layers,
  Upload,
  Video,
  Cpu,
  Wrench,
  FileImage,
} from "lucide-react";
import SupplierCatalogSearchSelect, {
  type SupplierCatalogOption,
} from "@/components/SupplierCatalogSearchSelect";
import {
  getSupplierProducts,
  getSupplierMachines,
  getSupplierServices,
  getSupplierHistoryXls,
  getPublicCategories,
  Product,
  UniqueDataItem,
  HistoryXlsRecord,
  Category,
  getSponsorPlans,
  getSupplierSponsorProducts,
  createSponsorProduct,
  createSubscriptionSponsorProduct,
  SponsorPlan,
  SponsorProductRecord,
  SponsorPaymentMethod,
  SponsorItemType,
  SubscriptionSponsorQuota,
  verifySponsorProductPayment,
  resumeSponsorPayment,
} from "@/lib/api";
import { validateCheckoutUrl } from "@/lib/security";
import { getMediaUrl } from "@/lib/media-url";
import { isFicheTechniquePdfValue } from "@/lib/fiche-technique-url";
import { isFicheTechniqueField } from "@/lib/catalog-form-fields";
import { LABO_TYPE_OPTIONS, type LaboTypeValue } from "@/lib/labo-types";
import AppLoadingScreen from "@/components/AppLoadingScreen";
import ExpandableValue from "@/components/ExpandableValue";

type MarketplaceKind = "product" | "machine" | "service";
type SponsorKind = SponsorItemType;

interface MarketplaceItem {
  id: string;
  kind: MarketplaceKind;
  unique_data: Record<string, unknown>;
  images: string[];
  video?: string;
  id_catgory?: string | null;
  id_sous_catgory?: string | null;
}

const kindToCategoryType = (kind: MarketplaceKind): Category["type_catgory"] =>
  kind === "service" ? "services" : kind;

const TITLE_KEYS = ["Désignation", "designation", "name", "nom", "Nom"];
const HIDDEN_UNIQUE_KEYS = new Set([
  "images",
  "video",
  "latitude",
  "longitude",
  "wilaya",
  "daira",
  "commune",
]);

const pickStr = (data: Record<string, unknown>, keys: string[], fallback = ""): string => {
  for (const key of keys) {
    const value = data[key];
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      return String(value).trim();
    }
  }
  const lower = new Map(
    Object.entries(data).map(([k, v]) => [k.toLowerCase().trim(), v])
  );
  for (const key of keys) {
    const value = lower.get(key.toLowerCase().trim());
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      return String(value).trim();
    }
  }
  return fallback;
};

const getItemTitle = (item: MarketplaceItem): string => {
  const fromData = pickStr(item.unique_data, TITLE_KEYS);
  if (fromData) return fromData;
  return item.kind === "machine" ? "Machine" : item.kind === "service" ? "Service" : "Produit";
};

const getUniqueDataEntries = (data: Record<string, unknown>) =>
  Object.entries(data).filter(([key, value]) => {
    if (HIDDEN_UNIQUE_KEYS.has(key)) return false;
    if (value === undefined || value === null || value === "") return false;
    if (Array.isArray(value)) return false;
    if (typeof value === "object") return false;
    return true;
  });

const formatUniqueValue = (value: unknown): string => {
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  return String(value);
};

const getItemImages = (data: Record<string, unknown>): string[] =>
  Array.isArray(data.images) ? (data.images as string[]).filter(Boolean) : [];

const getItemCategory = (item: MarketplaceItem): string =>
  pickStr(item.unique_data, ["Catégorie", "category", "categorie"]);

const getItemSousCategory = (item: MarketplaceItem): string =>
  pickStr(item.unique_data, [
    "Sous catégorie",
    "sous categorie",
    "sousCategory",
    "Sous-catégorie",
  ]);

const getItemLaboType = (item: MarketplaceItem): string =>
  pickStr(item.unique_data, ["type_labo", "productType", "type", "Type"]);

const uniqueDataToItem = (item: UniqueDataItem, kind: "machine" | "service"): MarketplaceItem => {
  const d = item.unique_data || {};
  return {
    id: String(item.id),
    kind,
    unique_data: d,
    images: getItemImages(d),
    video: pickStr(d, ["video"]) || undefined,
    id_catgory: item.id_catgory || null,
    id_sous_catgory: item.id_sous_catgory || null,
  };
};

const productToItem = (product: Product): MarketplaceItem => {
  const d: Record<string, unknown> = {
    ...(product.unique_data || {}),
  };
  // Keep flat API fields if unique_data is missing some keys
  if (!d.name && product.name) d.name = product.name;
  if (!d.brand && product.brand) d.brand = product.brand;
  if (!d.Catégorie && !d.category && product.category) d.Catégorie = product.category;
  if (d.purchasePrice === undefined && product.purchasePrice != null) {
    d.purchasePrice = product.purchasePrice;
  }
  if (d.sellingPrice === undefined && product.sellingPrice != null) {
    d.sellingPrice = product.sellingPrice;
  }
  if (d.quantity === undefined && product.quantity != null) d.quantity = product.quantity;
  if (!d.deliveryTime && product.deliveryTime) d.deliveryTime = product.deliveryTime;
  if (!d.productType && product.productType) d.productType = product.productType;
  if (!d.type_labo && product.productType) d.type_labo = product.productType;
  if (!Array.isArray(d.images) && product.images?.length) d.images = product.images;
  if (!d.video && product.video) d.video = product.video;

  return {
    id: product.id,
    kind: "product",
    unique_data: d,
    images: getItemImages(d),
    video: pickStr(d, ["video"]) || product.video,
    id_catgory: product.id_catgory || null,
    id_sous_catgory: product.id_sous_catgory || null,
  };
};

function PublicitePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [marketplaceItems, setMarketplaceItems] = useState<MarketplaceItem[]>([]);
  const [xlsHistory, setXlsHistory] = useState<HistoryXlsRecord[]>([]);
  const [isLoadingXlsHistory, setIsLoadingXlsHistory] = useState(true);
  const [xlsHistoryOpen, setXlsHistoryOpen] = useState(true);
  const [filterXlsType, setFilterXlsType] = useState<"all" | MarketplaceKind>("all");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [filterSousCategory, setFilterSousCategory] = useState<string>("all");
  const [filterKind, setFilterKind] = useState<"all" | MarketplaceKind>("all");
  const [filterType, setFilterType] = useState<"all" | LaboTypeValue>("all");
  const [catalogCategories, setCatalogCategories] = useState<Category[]>([]);
  const [sponsorPlans, setSponsorPlans] = useState<SponsorPlan[]>([]);
  const [sponsorProducts, setSponsorProducts] = useState<SponsorProductRecord[]>([]);
  const [subscriptionQuota, setSubscriptionQuota] = useState<SubscriptionSponsorQuota | null>(null);
  const [activeProductIds, setActiveProductIds] = useState<string[]>([]);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Set<string>>(new Set());
  const [isLoadingSponsor, setIsLoadingSponsor] = useState(true);
  const [showVipSponsorModal, setShowVipSponsorModal] = useState(false);
  const [showSubscriptionSponsorModal, setShowSubscriptionSponsorModal] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedSubscriptionProductId, setSelectedSubscriptionProductId] = useState("");
  const [selectedVipOption, setSelectedVipOption] = useState<SupplierCatalogOption | null>(null);
  const [selectedSubscriptionOption, setSelectedSubscriptionOption] =
    useState<SupplierCatalogOption | null>(null);
  const [vipPaymentMethod, setVipPaymentMethod] =
    useState<SponsorPaymentMethod>("hand_to_hand");
  const [sponsorItemKind, setSponsorItemKind] = useState<SponsorKind>("product");
  const [sponsorTitle, setSponsorTitle] = useState("");
  const [isCreatingSponsor, setIsCreatingSponsor] = useState(false);
  const [isCreatingSubscriptionSponsor, setIsCreatingSubscriptionSponsor] = useState(false);
  const [resumingPaymentId, setResumingPaymentId] = useState<string | null>(null);
  const [sponsorSuccess, setSponsorSuccess] = useState<string | null>(null);
  const [sponsorError, setSponsorError] = useState<string | null>(null);
  const [sponsorImageFile, setSponsorImageFile] = useState<File | null>(null);
  const [sponsorVideoFile, setSponsorVideoFile] = useState<File | null>(null);
  const [sponsorImagePath, setSponsorImagePath] = useState("");
  const [sponsorVideoPath, setSponsorVideoPath] = useState("");
  const [sponsorImagePreview, setSponsorImagePreview] = useState<string | null>(null);
  const [sponsorMediaType, setSponsorMediaType] = useState<"image" | "video">("image");
  const [sponsorVideoPreview, setSponsorVideoPreview] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [failedImageIds, setFailedImageIds] = useState<Set<string>>(new Set());
  const [fichePdfViewer, setFichePdfViewer] = useState<{
    url: string;
    title: string;
  } | null>(null);

  const loadSponsorData = async () => {
    setIsLoadingSponsor(true);
    try {
      const [plansResult, sponsorResult] = await Promise.all([
        getSponsorPlans(),
        getSupplierSponsorProducts(),
      ]);
      if (plansResult.success && plansResult.data) {
        setSponsorPlans(plansResult.data.plans);
      }
      if (sponsorResult.success && sponsorResult.data) {
        setSponsorProducts(sponsorResult.data.sponsorProducts);
        if (sponsorResult.data.subscriptionQuota) {
          setSubscriptionQuota(sponsorResult.data.subscriptionQuota);
        }
        const fromApi = sponsorResult.data.activeProductIds;
        if (fromApi?.length) {
          setActiveProductIds(fromApi);
        } else {
          setActiveProductIds([
            ...new Set(
              sponsorResult.data.sponsorProducts
                .filter(
                  (s) =>
                    s.id_product &&
                    (s.isActive ||
                      (s.payment_status && new Date(s.end_time) > new Date()))
                )
                .map((s) => s.id_product as string)
            ),
          ]);
        }
      }
    } catch {
      setSponsorError("Erreur lors du chargement des données de publicité");
    } finally {
      setIsLoadingSponsor(false);
    }
  };

  useEffect(() => {
    setMounted(true);

    const init = async () => {
      try {
        setIsLoading(true);
        const [productsResult, machinesResult, servicesResult, categoriesResult, historyResult] =
          await Promise.all([
            getSupplierProducts(),
            getSupplierMachines(),
            getSupplierServices(),
            getPublicCategories(),
            getSupplierHistoryXls(),
          ]);

        const loadedProducts =
          productsResult.success && productsResult.data ? productsResult.data.products || [] : [];
        const loadedMachines =
          machinesResult.success && machinesResult.data ? machinesResult.data.machines || [] : [];
        const loadedServices =
          servicesResult.success && servicesResult.data ? servicesResult.data.services || [] : [];

        setMarketplaceItems([
          ...loadedProducts.map(productToItem),
          ...loadedMachines.map((m) => uniqueDataToItem(m, "machine")),
          ...loadedServices.map((s) => uniqueDataToItem(s, "service")),
        ]);

        if (categoriesResult.success && categoriesResult.data?.categories) {
          setCatalogCategories(categoriesResult.data.categories);
        }

        if (historyResult.success && historyResult.data?.history) {
          setXlsHistory(historyResult.data.history);
        }
        setIsLoadingXlsHistory(false);

        if (!productsResult.success && !machinesResult.success && !servicesResult.success) {
          setError(
            productsResult.message ||
              machinesResult.message ||
              servicesResult.message ||
              "Erreur lors du chargement du MarketPlace"
          );
        }
      } catch (err) {
        setError("Une erreur est survenue");
        console.error("Load marketplace error:", err);
        setIsLoadingXlsHistory(false);
      } finally {
        setIsLoading(false);
      }

      const sponsorParam = searchParams.get("sponsor");
      const ref = searchParams.get("ref");

      if (sponsorParam === "success" && ref) {
        const verifyResult = await verifySponsorProductPayment(ref);
        if (verifyResult.success && verifyResult.data?.paid) {
          setSponsorSuccess("Paiement confirmé ! Votre publicité est maintenant active.");
        } else {
          setSponsorSuccess("Paiement réussi ! Confirmation en cours...");
        }
      } else if (sponsorParam === "success") {
        setSponsorSuccess("Paiement réussi ! Votre publicité sera activée sous peu.");
      } else if (sponsorParam === "failed") {
        setSponsorError("Le paiement a échoué ou a été annulé.");
      }

      await loadSponsorData();
    };

    void init();
  }, [router, searchParams]);

  const handleCompletePayment = async (sponsorProductId: string) => {
    setResumingPaymentId(sponsorProductId);
    setSponsorError(null);

    try {
      const result = await resumeSponsorPayment(sponsorProductId);

      if (result.success && result.data?.paid) {
        setSponsorSuccess("Paiement déjà confirmé !");
        await loadSponsorData();
        return;
      }

      if (result.success && result.data?.checkoutUrl) {
        const safeUrl = validateCheckoutUrl(result.data.checkoutUrl);
        if (!safeUrl) {
          setSponsorError("URL de paiement invalide");
          return;
        }
        window.location.href = safeUrl;
        return;
      }

      setSponsorError(result.message || "Impossible de reprendre le paiement");
    } catch {
      setSponsorError("Une erreur est survenue lors de la reprise du paiement");
    } finally {
      setResumingPaymentId(null);
    }
  };

  const sponsorMediaPayload = () =>
    sponsorMediaType === "image"
      ? {
          imageFile: sponsorImageFile,
          videoFile: null,
          imagePath: sponsorImageFile ? null : sponsorImagePath || null,
          videoPath: null,
        }
      : {
          imageFile: null,
          videoFile: sponsorVideoFile,
          imagePath: null,
          videoPath: sponsorVideoFile ? null : sponsorVideoPath || null,
        };

  const handleCreateSubscriptionSponsor = async (e: React.FormEvent) => {
    e.preventDefault();
    const isFiche = sponsorItemKind === "fiche";
    if (!isFiche && !selectedSubscriptionProductId) return;
    if (isFiche && !sponsorImageFile) {
      setSponsorError("Uploadez une image pour la fiche sponsor");
      return;
    }

    setIsCreatingSubscriptionSponsor(true);
    setSponsorError(null);
    setSponsorSuccess(null);

    try {
      const result = await createSubscriptionSponsorProduct({
        id_product: isFiche ? null : selectedSubscriptionProductId,
        itemType: sponsorItemKind,
        title: isFiche ? sponsorTitle.trim() || "Fiche sponsor" : null,
        ...(isFiche
          ? { imageFile: sponsorImageFile, videoFile: null, imagePath: null, videoPath: null }
          : sponsorMediaPayload()),
      });

      if (result.success) {
        const created = result.data?.sponsorProduct;
        const durationLabel =
          created?.timeUnit === "hours"
            ? `${created.time} heure${created.time === 1 ? "" : "s"}`
            : created
              ? `${created.time} jour${created.time === 1 ? "" : "s"}`
              : null;
        setSponsorSuccess(
          durationLabel && created
            ? `Publicité activée (${durationLabel}) : ${formatDateTime(created.start_time)} → ${formatDateTime(created.end_time)}`
            : "Publicité activée via votre abonnement (sans paiement) !"
        );
        setShowSubscriptionSponsorModal(false);
        resetSponsorMedia();
        setSponsorTitle("");
        if (result.data?.quota) {
          setSubscriptionQuota(result.data.quota);
        }
        await loadSponsorData();
        return;
      }

      setSponsorError(result.message || "Impossible de créer la publicité");
    } catch {
      setSponsorError("Une erreur est survenue");
    } finally {
      setIsCreatingSubscriptionSponsor(false);
    }
  };

  const handleCreateSponsor = async (e: React.FormEvent) => {
    e.preventDefault();
    const isFiche = sponsorItemKind === "fiche";
    if (!selectedPlanId) return;
    if (!isFiche && !selectedProductId) return;
    if (isFiche && !sponsorImageFile) {
      setSponsorError("Uploadez une image pour la fiche sponsor");
      return;
    }

    setIsCreatingSponsor(true);
    setSponsorError(null);
    setSponsorSuccess(null);

    try {
      const result = await createSponsorProduct({
        id_plan_sponsor: selectedPlanId,
        id_product: isFiche ? null : selectedProductId,
        itemType: sponsorItemKind,
        title: isFiche ? sponsorTitle.trim() || "Fiche sponsor" : null,
        payment_method: vipPaymentMethod,
        ...(isFiche
          ? { imageFile: sponsorImageFile, videoFile: null, imagePath: null, videoPath: null }
          : sponsorMediaPayload()),
      });

      if (result.success) {
        if (vipPaymentMethod === "hand_to_hand") {
          setSponsorSuccess(
            result.message ||
              "Demande envoyée — votre publicité VIP sera activée après confirmation du paiement en main propre par l'administrateur."
          );
          setShowVipSponsorModal(false);
          resetSponsorMedia();
          setSponsorTitle("");
          setVipPaymentMethod("hand_to_hand");
          await loadSponsorData();
          return;
        }

        const checkoutUrl = result.data?.checkoutUrl;
        if (checkoutUrl) {
          const safeUrl = validateCheckoutUrl(checkoutUrl);
          if (!safeUrl) {
            setSponsorError("URL de paiement invalide");
            return;
          }
          window.location.href = safeUrl;
          return;
        }
      }

      setSponsorError(result.message || "Impossible de créer la publicité");
    } catch {
      setSponsorError("Une erreur est survenue");
    } finally {
      setIsCreatingSponsor(false);
    }
  };

  const formatDate = (value: string) =>
    new Date(value).toLocaleDateString("fr-FR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

  const formatDateTime = (value: string | Date) =>
    new Date(value).toLocaleString("fr-FR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  const subscriptionSponsorDurationHours =
    subscriptionQuota?.sponsorDurationHours ??
    subscriptionQuota?.abonnement?.sponsorDurationHours ??
    0;

  const subscriptionSponsorPeriodPreview = useMemo(() => {
    if (!subscriptionSponsorDurationHours || subscriptionSponsorDurationHours < 1) {
      return null;
    }
    const start = new Date();
    let end = new Date(start.getTime() + subscriptionSponsorDurationHours * 60 * 60 * 1000);
    const abonnementEnd = subscriptionQuota?.abonnement?.end
      ? new Date(subscriptionQuota.abonnement.end)
      : null;
    if (abonnementEnd && end > abonnementEnd) {
      end = abonnementEnd;
    }
    return { start, end, hours: subscriptionSponsorDurationHours };
  }, [subscriptionSponsorDurationHours, subscriptionQuota?.abonnement?.end]);

  const getSponsorStatus = (record: SponsorProductRecord) => {
    if (record.source === "subscription" && record.payment_status) {
      return { label: "Abonnement", className: "bg-green-100 text-green-800" };
    }
    if (record.isActive) {
      return { label: "Actif", className: "bg-green-100 text-green-800" };
    }
    if (!record.payment_status) {
      if (record.payment_method === "hand_to_hand") {
        if (record.request_status === "rejected") {
          return { label: "Refusée", className: "bg-red-100 text-red-800" };
        }
        return {
          label: "En attente confirmation admin",
          className: "bg-amber-100 text-amber-800",
        };
      }
      return { label: "En attente de paiement", className: "bg-amber-100 text-amber-800" };
    }
    if (new Date(record.end_time) > new Date()) {
      return { label: "Actif", className: "bg-green-100 text-green-800" };
    }
    return { label: "Expiré", className: "bg-gray-100 text-gray-700" };
  };

  const activeProductIdSet = useMemo(() => new Set(activeProductIds), [activeProductIds]);

  const pendingSponsorProducts = useMemo(
    () =>
      sponsorProducts.filter(
        (record) => !record.payment_status && (record.source ?? "vip") === "vip"
      ),
    [sponsorProducts]
  );

  const pendingProductIdSet = useMemo(
    () =>
      new Set(
        pendingSponsorProducts
          .map((record) => record.id_product)
          .filter((id): id is string => Boolean(id))
      ),
    [pendingSponsorProducts]
  );

  const itemsAvailableForSponsor = useMemo(
    () =>
      marketplaceItems.filter(
        (item) => !activeProductIdSet.has(item.id) && !pendingProductIdSet.has(item.id)
      ),
    [marketplaceItems, activeProductIdSet, pendingProductIdSet]
  );

  const sponsorItemsForKind = useMemo(
    () =>
      sponsorItemKind === "fiche"
        ? []
        : itemsAvailableForSponsor.filter((item) => item.kind === sponsorItemKind),
    [itemsAvailableForSponsor, sponsorItemKind]
  );

  const sponsorKindTotal =
    sponsorItemKind === "fiche"
      ? 0
      : marketplaceItems.filter((item) => item.kind === sponsorItemKind).length;

  const sponsorHistoryByProduct = useMemo(() => {
    const grouped = new Map<
      string,
      {
        groupKey: string;
        itemType: SponsorKind;
        productName: string;
        productImage?: string;
        history: SponsorProductRecord[];
      }
    >();

    for (const record of sponsorProducts) {
      const itemType: SponsorKind = record.itemType || "product";
      const groupKey =
        itemType === "fiche"
          ? `fiche:${record.id}`
          : `${itemType}:${record.id_product || record.id}`;
      const existing = grouped.get(groupKey);
      if (existing) {
        existing.history.push(record);
      } else {
        grouped.set(groupKey, {
          groupKey,
          itemType,
          productName:
            record.product?.name ||
            record.title ||
            (itemType === "machine"
              ? "Machine"
              : itemType === "service"
                ? "Service"
                : itemType === "fiche"
                  ? "Fiche sponsor"
                  : "Produit"),
          productImage: record.image || record.product?.images?.[0],
          history: [record],
        });
      }
    }

    return Array.from(grouped.values()).sort((a, b) =>
      a.productName.localeCompare(b.productName, "fr")
    );
  }, [sponsorProducts]);

  const getActiveSponsorForProduct = (productId: string) =>
    sponsorProducts.find((record) => record.id_product === productId && record.isActive);

  const getPendingSponsorForProduct = (productId: string) =>
    pendingSponsorProducts.find((record) => record.id_product === productId);

  const toggleHistoryExpand = (productId: string) => {
    setExpandedHistoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const clearSponsorImage = () => {
    setSponsorImageFile(null);
    setSponsorImagePath("");
    setSponsorImagePreview(null);
  };

  const clearSponsorVideo = () => {
    setSponsorVideoFile(null);
    setSponsorVideoPath("");
    setSponsorVideoPreview(null);
  };

  const resetSponsorMedia = () => {
    clearSponsorImage();
    clearSponsorVideo();
  };

  const handleSponsorMediaTypeChange = (type: "image" | "video") => {
    if (type === sponsorMediaType) return;
    if (type === "image") clearSponsorVideo();
    else clearSponsorImage();
    setSponsorMediaType(type);
  };

  const openVipSponsorModal = () => {
    setSponsorItemKind("product");
    setSelectedPlanId(sponsorPlans[0]?.id || "");
    setSelectedProductId("");
    setSelectedVipOption(null);
    setVipPaymentMethod("hand_to_hand");
    setSponsorTitle("");
    resetSponsorMedia();
    setSponsorMediaType("image");
    setSponsorError(null);
    setShowVipSponsorModal(true);
  };

  const openSubscriptionSponsorModal = () => {
    setSponsorItemKind("product");
    setSelectedSubscriptionProductId("");
    setSelectedSubscriptionOption(null);
    setSponsorTitle("");
    resetSponsorMedia();
    setSponsorMediaType("image");
    setSponsorError(null);
    setShowSubscriptionSponsorModal(true);
  };

  const handleSponsorKindChange = (kind: SponsorKind, modal: "vip" | "subscription") => {
    setSponsorItemKind(kind);
    if (modal === "vip") {
      setSelectedProductId("");
      setSelectedVipOption(null);
    } else {
      setSelectedSubscriptionProductId("");
      setSelectedSubscriptionOption(null);
    }
    setSponsorTitle("");
    resetSponsorMedia();
    setSponsorMediaType("image");
  };

  const kindOfLabel = (kind: SponsorKind | MarketplaceKind) =>
    kind === "machine" ? "de la machine" : kind === "service" ? "du service" : "du produit";

  const renderSponsorMediaFields = (
    itemId: string,
    selectedOption: SupplierCatalogOption | null
  ) => {
    const fromList = marketplaceItems.find((i) => i.id === itemId && i.kind === sponsorItemKind);
    const productImages = fromList?.images?.length
      ? fromList.images
      : selectedOption?.images ?? [];
    const productVideo = fromList?.video || selectedOption?.video || null;
    const ofKind = kindOfLabel(sponsorItemKind);
    const previewUrl = sponsorImageFile
      ? sponsorImagePreview
      : sponsorImagePath
        ? getMediaUrl(sponsorImagePath)
        : null;
    const videoPreviewUrl = sponsorVideoFile
      ? sponsorVideoPreview
      : sponsorVideoPath
        ? getMediaUrl(sponsorVideoPath)
        : null;

    return (
      <div className="space-y-4 rounded-xl border border-gray-200 bg-gray-50 p-4">
        <p className="text-sm font-semibold text-gray-800">Média de la publicité (optionnel)</p>
        <p className="text-xs text-gray-500">
          Choisissez une image <strong>ou</strong> une vidéo : uploadez-en une nouvelle, ou
          choisissez parmi celles {ofKind}.
        </p>

        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Type de média">
          {(
            [
              { type: "image", label: "Image", Icon: ImageIcon },
              { type: "video", label: "Vidéo", Icon: Video },
            ] as const
          ).map(({ type, label, Icon }) => {
            const selected = sponsorMediaType === type;
            return (
              <button
                key={type}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => handleSponsorMediaTypeChange(type)}
                className={`flex items-center justify-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm font-semibold transition-colors ${
                  selected
                    ? "border-purple-600 bg-purple-50 text-purple-900"
                    : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            );
          })}
        </div>

        {sponsorMediaType === "image" && (
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-2">Image</label>
          {productImages.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 mb-3">
              {productImages.map((img) => {
                const selected = !sponsorImageFile && sponsorImagePath === img;
                return (
                  <button
                    key={img}
                    type="button"
                    onClick={() => {
                      setSponsorImageFile(null);
                      setSponsorImagePreview(null);
                      setSponsorImagePath(selected ? "" : img);
                    }}
                    className={`relative aspect-square overflow-hidden rounded-lg border-2 ${
                      selected ? "border-purple-600 ring-2 ring-purple-200" : "border-gray-200"
                    }`}
                  >
                    <img
                      src={getMediaUrl(img)}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  </button>
                );
              })}
            </div>
          )}
          <label className="flex items-center justify-center gap-2 w-full rounded-xl border-2 border-dashed border-gray-300 bg-white px-3 py-3 text-sm text-gray-600 cursor-pointer hover:bg-gray-50">
            <Upload className="w-4 h-4" />
            <span>{sponsorImageFile ? sponsorImageFile.name : "Uploader une nouvelle image"}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,image/bmp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setSponsorImageFile(file);
                setSponsorImagePath("");
                setSponsorImagePreview(file ? URL.createObjectURL(file) : null);
              }}
            />
          </label>
          {previewUrl && (
            <div className="mt-2 flex items-center gap-3">
              <img src={previewUrl} alt="" className="h-16 w-16 rounded-lg object-cover border" />
              <button
                type="button"
                onClick={clearSponsorImage}
                className="text-xs font-semibold text-red-600 hover:text-red-700"
              >
                Retirer l&apos;image
              </button>
            </div>
          )}
        </div>
        )}

        {sponsorMediaType === "video" && (
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-2">Vidéo</label>
          {productVideo && (
            <button
              type="button"
              onClick={() => {
                setSponsorVideoFile(null);
                setSponsorVideoPath(
                  !sponsorVideoFile && sponsorVideoPath === productVideo ? "" : productVideo
                );
              }}
              className={`mb-3 w-full flex items-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm text-left ${
                !sponsorVideoFile && sponsorVideoPath === productVideo
                  ? "border-purple-600 bg-purple-50 text-purple-900"
                  : "border-gray-200 bg-white text-gray-700"
              }`}
            >
              <Video className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {!sponsorVideoFile && sponsorVideoPath === productVideo
                  ? `Vidéo ${ofKind} sélectionnée`
                  : `Utiliser la vidéo ${ofKind}`}
              </span>
            </button>
          )}
          <label className="flex items-center justify-center gap-2 w-full rounded-xl border-2 border-dashed border-gray-300 bg-white px-3 py-3 text-sm text-gray-600 cursor-pointer hover:bg-gray-50">
            <Upload className="w-4 h-4" />
            <span>{sponsorVideoFile ? sponsorVideoFile.name : "Uploader une nouvelle vidéo"}</span>
            <input
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/x-msvideo"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setSponsorVideoFile(file);
                setSponsorVideoPath("");
                setSponsorVideoPreview(file ? URL.createObjectURL(file) : null);
              }}
            />
          </label>
          {videoPreviewUrl && (
            <video
              key={videoPreviewUrl}
              src={videoPreviewUrl}
              className="mt-2 w-full max-h-48 rounded-lg border bg-black object-contain"
              controls
              muted
              playsInline
              preload="metadata"
            />
          )}
          {(sponsorVideoFile || sponsorVideoPath) && (
            <button
              type="button"
              onClick={clearSponsorVideo}
              className="mt-2 text-xs font-semibold text-red-600 hover:text-red-700"
            >
              Retirer la vidéo
            </button>
          )}
        </div>
        )}
      </div>
    );
  };

  // Categories available for the selected kind
  const filterableCategories = useMemo(() => {
    if (filterKind === "all") return [] as Category[];
    const type = kindToCategoryType(filterKind);
    return catalogCategories
      .filter((c) => (c.type_catgory || "product") === type)
      .sort((a, b) => a.name_catgory.localeCompare(b.name_catgory, "fr"));
  }, [catalogCategories, filterKind]);

  const selectedFilterCategory = filterableCategories.find((c) => c.id === filterCategory);
  const filterableSousCategories = selectedFilterCategory?.sousCategories ?? [];

  const handleFilterKindChange = (value: "all" | MarketplaceKind) => {
    setFilterKind(value);
    setFilterCategory("all");
    setFilterSousCategory("all");
    setFilterType("all");
  };

  const handleFilterCategoryChange = (value: string) => {
    setFilterCategory(value);
    setFilterSousCategory("all");
  };

  const filteredItems = marketplaceItems.filter((item) => {
    const matchesKind = filterKind === "all" || item.kind === filterKind;

    let matchesCategory = true;
    if (filterKind !== "all" && filterCategory !== "all") {
      const cat = selectedFilterCategory;
      matchesCategory = cat
        ? item.id_catgory === cat.id || getItemCategory(item) === cat.name_catgory
        : getItemCategory(item) === filterCategory;
    }

    let matchesSousCategory = true;
    if (filterKind !== "all" && filterSousCategory !== "all") {
      const sous = filterableSousCategories.find((s) => s.id === filterSousCategory);
      matchesSousCategory = sous
        ? item.id_sous_catgory === sous.id ||
          getItemSousCategory(item) === sous.name_sou_catgory
        : getItemSousCategory(item) === filterSousCategory;
    }

    const matchesType =
      filterType === "all" ||
      item.kind !== "product" ||
      getItemLaboType(item) === filterType;

    return matchesKind && matchesCategory && matchesSousCategory && matchesType;
  });

  const kindCounts = {
    all: marketplaceItems.length,
    product: marketplaceItems.filter((i) => i.kind === "product").length,
    machine: marketplaceItems.filter((i) => i.kind === "machine").length,
    service: marketplaceItems.filter((i) => i.kind === "service").length,
  };

  const kindLabel = (kind: SponsorKind | MarketplaceKind) =>
    kind === "product"
      ? "Produit"
      : kind === "machine"
        ? "Machine"
        : kind === "service"
          ? "Service"
          : "Fiche sponsor";

  const kindBadgeClass = (kind: SponsorKind | MarketplaceKind) =>
    kind === "product"
      ? "bg-green-100 text-green-700"
      : kind === "machine"
        ? "bg-green-100 text-green-700"
        : kind === "service"
          ? "bg-amber-100 text-amber-800"
          : "bg-rose-100 text-rose-800";

  const kindSectionClass = (kind: MarketplaceKind) =>
    kind === "product"
      ? "border-green-200"
      : kind === "machine"
        ? "border-green-200"
        : "border-amber-200";

  const sectionsToShow: MarketplaceKind[] =
    filterKind === "all" ? ["product", "machine", "service"] : [filterKind];

  const filteredXlsHistory =
    filterXlsType === "all"
      ? xlsHistory
      : xlsHistory.filter((h) => h.type === filterXlsType);

  const formatXlsDate = (value: string) => {
    try {
      return new Date(value).toLocaleString("fr-DZ", {
        dateStyle: "medium",
        timeStyle: "short",
      });
    } catch {
      return value;
    }
  };

  const renderFicheSponsorFields = () => {
    const previewUrl = sponsorImageFile ? sponsorImagePreview : null;
    return (
      <div className="space-y-4 rounded-xl border border-rose-200 bg-rose-50/40 p-4">
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Titre de la fiche (optionnel)
          </label>
          <input
            type="text"
            value={sponsorTitle}
            onChange={(e) => setSponsorTitle(e.target.value.slice(0, 120))}
            maxLength={120}
            placeholder="Ex. Promo laboratoire — printemps"
            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-200"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Image de la fiche <span className="text-red-500">*</span>
          </label>
          <p className="text-xs text-gray-500 mb-3">
            Publicité image seule — non liée à un produit, une machine ou un service.
          </p>
          {previewUrl ? (
            <div className="relative mb-3 overflow-hidden rounded-xl border border-gray-200 bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={previewUrl} alt="Aperçu fiche" className="h-40 w-full object-contain" />
              <button
                type="button"
                onClick={clearSponsorImage}
                className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
                aria-label="Retirer l'image"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : null}
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-rose-300 bg-white px-4 py-6 text-sm font-semibold text-rose-800 hover:bg-rose-50">
            <Upload className="h-5 w-5" />
            {sponsorImageFile ? "Changer l'image" : "Uploader une image"}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                e.target.value = "";
                if (!file) return;
                setSponsorImageFile(file);
                setSponsorImagePath("");
                setSponsorImagePreview(URL.createObjectURL(file));
                setSponsorVideoFile(null);
                setSponsorVideoPath("");
                setSponsorVideoPreview(null);
              }}
            />
          </label>
        </div>
      </div>
    );
  };

  const renderSponsorItemPicker = (modal: "vip" | "subscription") => {
    const isVip = modal === "vip";
    const selectedId = isVip ? selectedProductId : selectedSubscriptionProductId;
    const selectedOption = isVip ? selectedVipOption : selectedSubscriptionOption;
    const setSelectedId = isVip ? setSelectedProductId : setSelectedSubscriptionProductId;
    const setSelectedOption = isVip ? setSelectedVipOption : setSelectedSubscriptionOption;
    const selectedClass = isVip
      ? "border-purple-600 bg-purple-50 text-purple-900 ring-2 ring-purple-200"
      : "border-green-600 bg-green-50 text-green-900 ring-2 ring-green-200";
    const focusClass = isVip
      ? "focus:ring-purple-500 focus:border-purple-500"
      : "focus:ring-green-500 focus:border-green-500";
    const kindName = kindLabel(sponsorItemKind);
    const kindArticle =
      sponsorItemKind === "machine"
        ? "une machine"
        : sponsorItemKind === "service"
          ? "un service"
          : "un produit";
    const isFiche = sponsorItemKind === "fiche";

    return (
      <>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Que voulez-vous mettre en publicité ? <span className="text-red-500">*</span>
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { kind: "product", label: "Produit", Icon: FlaskConical },
                { kind: "machine", label: "Machine", Icon: Cpu },
                { kind: "service", label: "Service", Icon: Wrench },
                { kind: "fiche", label: "Fiche", Icon: FileImage },
              ] as const
            ).map(({ kind, label, Icon }) => {
              const selected = sponsorItemKind === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => handleSponsorKindChange(kind, modal)}
                  className={`flex flex-col items-center gap-1 rounded-xl border-2 px-2 py-3 text-sm font-semibold transition-all ${
                    selected
                      ? selectedClass
                      : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {isFiche ? (
          renderFicheSponsorFields()
        ) : (
          <>
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">
                {kindName} à mettre en publicité <span className="text-red-500">*</span>
              </label>
              <SupplierCatalogSearchSelect
                kind={sponsorItemKind}
                value={selectedId}
                selectedLabel={selectedOption?.name}
                onChange={(id, option) => {
                  setSelectedId(id);
                  setSelectedOption(option);
                  resetSponsorMedia();
                }}
                excludeIds={[...activeProductIdSet, ...pendingProductIdSet]}
                placeholder={`Rechercher ${kindArticle}…`}
                emptyLabel={`Aucun ${kindName.toLowerCase()} disponible`}
                focusRingClassName={focusClass}
              />
              <p className="text-xs text-gray-500 mt-2">
                Tapez un nom ou une marque — la recherche se fait sur le serveur. Les éléments déjà
                en publicité (active ou en attente) sont exclus automatiquement.
              </p>
            </div>

            {selectedId ? renderSponsorMediaFields(selectedId, selectedOption) : null}
          </>
        )}
      </>
    );
  };

  const renderMarketplaceCard = (item: MarketplaceItem) => {
    const title = getItemTitle(item);
    const entries = getUniqueDataEntries(item.unique_data);
    const activeSponsor = getActiveSponsorForProduct(item.id);
    const pendingSponsor = getPendingSponsorForProduct(item.id);
    const itemKey = `${item.kind}-${item.id}`;
    const mainImage =
      item.images && item.images.length > 0 ? getMediaUrl(item.images[0]) : null;

    return (
      <div
        key={itemKey}
        className="bg-white rounded-2xl shadow-lg border border-gray-200 overflow-hidden hover:shadow-xl transition-all duration-300 group"
      >
        <div className="relative h-44 bg-gradient-to-br from-gray-100 to-gray-200 overflow-hidden">
          {mainImage && !failedImageIds.has(itemKey) ? (
            <img
              src={mainImage}
              alt={title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              onError={() => {
                setFailedImageIds((prev) => new Set(prev).add(itemKey));
              }}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <ImageIcon className="w-14 h-14 text-gray-400" />
            </div>
          )}
          <span
            className={`absolute top-3 right-3 px-3 py-1 rounded-full text-xs font-semibold ${kindBadgeClass(item.kind)}`}
          >
            {kindLabel(item.kind)}
          </span>
          {activeSponsor && (
            <span className="absolute top-3 left-3 px-3 py-1 bg-purple-600 text-white rounded-full text-xs font-semibold flex items-center gap-1">
              <Megaphone className="w-3 h-3" />
              Publicité
            </span>
          )}
        </div>

        <div className="p-4 space-y-3">
          <ExpandableValue
            value={title}
            title="Nom"
            maxLength={42}
            lines={2}
            className="w-full"
            valueClassName="text-lg font-bold text-gray-900"
          />

          <div className="max-h-56 overflow-y-auto rounded-xl border border-gray-100 bg-gray-50 p-3 space-y-2">
            {entries.length === 0 ? (
              <p className="text-xs text-gray-500">Aucune donnée dans unique_data</p>
            ) : (
              entries.map(([key, value]) => {
                const isFiche =
                  isFicheTechniqueField(key) && isFicheTechniquePdfValue(value);
                const pdfUrl = isFiche ? getMediaUrl(String(value)) : "";

                return (
                  <div
                    key={key}
                    className="flex justify-between gap-3 text-sm border-b border-gray-100 last:border-0 pb-1.5 last:pb-0 items-center"
                  >
                    <span className="text-gray-500 font-medium shrink-0 max-w-[40%] truncate" title={key}>
                      {key}
                    </span>
                    {isFiche && pdfUrl ? (
                      <button
                        type="button"
                        onClick={() =>
                          setFichePdfViewer({
                            url: pdfUrl,
                            title: `${title} — Fiche technique`,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-600 text-white text-xs font-semibold hover:bg-green-700 transition-colors shrink-0"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Voir le PDF
                      </button>
                    ) : isFicheTechniqueField(key) && !pdfUrl ? (
                      <span className="text-gray-400 text-xs italic">Non disponible</span>
                    ) : (
                      <ExpandableValue
                        value={formatUniqueValue(value)}
                        title={key}
                        maxLength={20}
                        className="min-w-0 max-w-[60%] justify-end"
                        valueClassName="text-gray-900 text-right font-semibold"
                      />
                    )}
                  </div>
                );
              })
            )}
          </div>

          {item.images.length > 0 && (
            <div className="flex items-center gap-1 text-xs text-gray-500">
              <ImageIcon className="w-3.5 h-3.5" />
              {item.images.length} image{item.images.length > 1 ? "s" : ""}
            </div>
          )}

          {activeSponsor && (
            <p className="text-xs text-purple-700 bg-purple-50 border border-purple-100 rounded-lg px-3 py-2">
              Publicité active jusqu&apos;au {formatDate(activeSponsor.end_time)}
            </p>
          )}
          {pendingSponsor && !activeSponsor && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
              <p className="text-xs text-amber-900 mb-2">
                {pendingSponsor.payment_method === "hand_to_hand"
                  ? `Main à main — en attente de confirmation admin (${pendingSponsor.price.toLocaleString("fr-FR")} DA)`
                  : `Paiement en attente — ${pendingSponsor.price.toLocaleString("fr-FR")} DA`}
              </p>
              {pendingSponsor.payment_method !== "hand_to_hand" && (
                <button
                  type="button"
                  onClick={() => void handleCompletePayment(pendingSponsor.id)}
                  disabled={resumingPaymentId === pendingSponsor.id}
                  className="w-full px-3 py-2 bg-amber-600 text-white rounded-lg text-sm font-semibold hover:bg-amber-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {resumingPaymentId === pendingSponsor.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CreditCard className="w-4 h-4" />
                  )}
                  Compléter le paiement
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (item.kind === "product") {
                router.push(`/dashboard-supplier/products/${item.id}`);
              } else if (item.kind === "machine") {
                router.push(`/dashboard-supplier/machines/${item.id}`);
              } else {
                router.push(`/dashboard-supplier/services/${item.id}`);
              }
            }}
            className="w-full px-4 py-2.5 bg-gradient-to-r from-green-700 to-emerald-800 text-white rounded-xl font-semibold hover:from-green-800 hover:to-emerald-900 transition-all flex items-center justify-center gap-2"
          >
            <Eye className="w-4 h-4" />
            Voir les détails
          </button>
        </div>
      </div>
    );
  };

  if (isLoading) {
    return <AppLoadingScreen />;
  }

  return (
    <div className="space-y-4 sm:space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-bold text-gray-900 flex items-center gap-2 sm:gap-3">
            <Megaphone className="w-6 h-6 sm:w-8 sm:h-8 text-purple-600 shrink-0" />
            Publicité
          </h1>
          <p className="text-sm sm:text-base text-gray-600 mt-1">
            Gérez la publicité de vos produits, machines et services (abonnement et VIP)
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3 sm:p-4 bg-red-50 border-l-4 border-red-500 rounded-xl flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
          <p className="text-sm text-red-700 min-w-0 break-words">{error}</p>
        </div>
      )}

      {/* Sponsor Sections */}
      <div className="space-y-4 sm:space-y-6">
        {sponsorSuccess && (
          <div className="p-3 sm:p-4 bg-green-50 border border-green-200 rounded-xl flex items-start gap-3 text-green-800">
            <CheckCircle className="w-5 h-5 mt-0.5 flex-shrink-0" />
            <p className="text-sm min-w-0 break-words">{sponsorSuccess}</p>
          </div>
        )}

        {sponsorError && (
          <div className="p-3 sm:p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 text-red-800">
            <AlertCircle className="w-5 h-5 mt-0.5 flex-shrink-0" />
            <p className="text-sm min-w-0 break-words">{sponsorError}</p>
          </div>
        )}

        {/* Subscription sponsor (included in abonnement) */}
        <div className="bg-white rounded-2xl shadow-lg border border-green-200 p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
            <div className="min-w-0">
              <h2 className="text-lg sm:text-2xl font-bold text-gray-900 flex items-center gap-2">
                <Sparkles className="w-5 h-5 sm:w-6 sm:h-6 text-green-600 shrink-0" />
                Publicité abonnement
              </h2>
              <p className="text-xs sm:text-sm text-gray-600 mt-1">
                Utilisez les publicités incluses dans votre abonnement actif (sans paiement) pour vos
                produits, machines ou services
              </p>
            </div>
            <button
              onClick={openSubscriptionSponsorModal}
              disabled={!subscriptionQuota?.canCreateSubscriptionSponsor}
              className="w-full sm:w-auto min-h-11 sm:min-h-0 shrink-0 flex items-center justify-center gap-2 px-4 py-2 bg-green-600 text-white rounded-xl font-semibold hover:bg-green-700 active:bg-green-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus className="w-5 h-5" />
              Publier (abonnement)
            </button>
          </div>

          {isLoadingSponsor ? (
            <div className="flex justify-center py-6">
              <Loader2 className="w-8 h-8 animate-spin text-green-600" />
            </div>
          ) : subscriptionQuota?.hasActiveAbonnement && subscriptionQuota.abonnement ? (
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 sm:gap-4">
              <div className="col-span-2 sm:col-span-1 min-w-0 p-3 sm:p-4 rounded-xl bg-green-50 border border-green-100">
                <p className="text-xs text-green-700 font-medium">Abonnement</p>
                <p className="text-base sm:text-lg font-bold text-gray-900 break-words">{subscriptionQuota.abonnement.type}</p>
                <p className="text-xs text-gray-500 mt-1">
                  Jusqu&apos;au {formatDate(subscriptionQuota.abonnement.end)}
                </p>
              </div>
              <div className="min-w-0 p-3 sm:p-4 rounded-xl bg-green-50 border border-green-100">
                <p className="text-xs text-green-700 font-medium">Durée / publicité</p>
                <p className="text-base sm:text-lg font-bold text-gray-900">
                  {subscriptionSponsorDurationHours > 0
                    ? `${subscriptionSponsorDurationHours} h`
                    : "—"}
                </p>
                <p className="text-xs text-gray-500 mt-1">Selon votre abonnement</p>
              </div>
              <div className="min-w-0 p-3 sm:p-4 rounded-xl bg-green-50 border border-green-100">
                <p className="text-xs text-green-700 font-medium">Publicités incluses</p>
                <p className="text-base sm:text-lg font-bold text-gray-900">
                  {subscriptionQuota.sponsorsAllocated}
                </p>
              </div>
              <div className="min-w-0 p-3 sm:p-4 rounded-xl bg-green-50 border border-green-100">
                <p className="text-xs text-green-700 font-medium">Utilisés</p>
                <p className="text-base sm:text-lg font-bold text-gray-900">{subscriptionQuota.sponsorsUsed}</p>
              </div>
              <div className="min-w-0 p-3 sm:p-4 rounded-xl bg-green-50 border border-green-100">
                <p className="text-xs text-green-700 font-medium">Restants</p>
                <p
                  className={`text-base sm:text-lg font-bold ${
                    subscriptionQuota.sponsorsRemaining > 0 ? "text-green-700" : "text-red-600"
                  }`}
                >
                  {subscriptionQuota.sponsorsRemaining}
                </p>
              </div>
            </div>
          ) : (
            <div className="p-3 sm:p-4 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-600">
              Aucun abonnement actif. Contactez l&apos;administrateur pour activer votre compte.
            </div>
          )}

          {subscriptionQuota?.hasActiveAbonnement && subscriptionQuota.sponsorsAllocated <= 0 && (
            <div className="p-3 sm:p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-900">
              Votre abonnement n&apos;inclut pas de publicités gratuites. Utilisez la publicité VIP payant
              ci-dessous.
            </div>
          )}

          {subscriptionQuota?.hasActiveAbonnement &&
            subscriptionQuota.sponsorsAllocated > 0 &&
            subscriptionQuota.sponsorsRemaining <= 0 && (
              <div className="p-3 sm:p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800">
                Vous n&apos;avez plus de publicités disponibles ({subscriptionQuota.sponsorsUsed}/
                {subscriptionQuota.sponsorsAllocated} utilisés). Vous pouvez utiliser la publicité VIP.
              </div>
            )}
        </div>

        {/* VIP sponsor (online or hand-to-hand) */}
        <div className="bg-white rounded-2xl shadow-lg border border-purple-200 p-4 sm:p-6 space-y-5 sm:space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
            <div className="min-w-0">
              <h2 className="text-lg sm:text-2xl font-bold text-gray-900 flex items-center gap-2">
                <Crown className="w-5 h-5 sm:w-6 sm:h-6 text-purple-600 shrink-0" />
                Publicité VIP
              </h2>
              <p className="text-xs sm:text-sm text-gray-600 mt-1">
                Pack VIP — paiement en ligne (Chargily) ou en main propre (confirmé par l&apos;admin)
              </p>
            </div>
            <button
              onClick={openVipSponsorModal}
              disabled={sponsorPlans.length === 0}
              className="w-full sm:w-auto min-h-11 sm:min-h-0 shrink-0 flex items-center justify-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-xl font-semibold hover:bg-purple-700 active:bg-purple-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus className="w-5 h-5" />
              Publier en VIP
            </button>
          </div>

        {pendingSponsorProducts.length > 0 && (
          <div className="p-3 sm:p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-3">
            <div className="flex items-center gap-2 text-amber-900 font-semibold">
              <CreditCard className="w-5 h-5 shrink-0" />
              Paiements en attente ({pendingSponsorProducts.length})
            </div>
            <div className="space-y-2">
              {pendingSponsorProducts.map((record) => (
                <div
                  key={record.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-white rounded-lg border border-amber-100"
                >
                  <div className="text-sm min-w-0">
                    <p className="font-medium text-gray-900 flex flex-wrap items-center gap-2 break-words">
                      <span className="min-w-0 break-words">
                        {record.product?.name || kindLabel(record.itemType || "product")}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${kindBadgeClass(record.itemType || "product")}`}
                      >
                        {kindLabel(record.itemType || "product")}
                      </span>
                    </p>
                    <p className="text-gray-600">
                      {record.price.toLocaleString("fr-FR")} DA · {record.time}{" "}
                      {record.timeUnit === "hours"
                        ? record.time === 1
                          ? "heure"
                          : "heures"
                        : record.time === 1
                          ? "jour"
                          : "jours"}
                      {record.payment_method === "hand_to_hand" ? " · Main à main" : ""}
                    </p>
                  </div>
                  {record.payment_method === "hand_to_hand" ? (
                    <span className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2 bg-amber-100 text-amber-900 rounded-lg text-sm font-semibold whitespace-nowrap">
                      <HandCoins className="w-4 h-4" />
                      En attente admin
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleCompletePayment(record.id)}
                      disabled={resumingPaymentId === record.id}
                      className="w-full sm:w-auto min-h-10 sm:min-h-0 shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2 bg-amber-600 text-white rounded-lg text-sm font-semibold hover:bg-amber-700 active:bg-amber-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      {resumingPaymentId === record.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CreditCard className="w-4 h-4" />
                      )}
                      Compléter le paiement
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeProductIds.length > 0 && (
          <div className="p-3 bg-purple-50 border border-purple-200 rounded-xl text-sm text-purple-900">
            {activeProductIds.length} élément{activeProductIds.length > 1 ? "s" : ""} avec publicité active —
            impossible d&apos;en créer un nouveau tant que la période n&apos;est pas terminée.
          </div>
        )}

        <div>
          <h3 className="text-base sm:text-lg font-semibold text-gray-900 mb-3">Plans VIP disponibles</h3>
          {isLoadingSponsor ? (
            <div className="flex justify-center py-8">
              <Loader2 className="w-8 h-8 animate-spin text-purple-600" />
            </div>
          ) : sponsorPlans.length > 0 ? (
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-4">
              {sponsorPlans.map((plan) => (
                <div
                  key={plan.id}
                  className="min-w-0 border border-purple-200 rounded-xl p-3 sm:p-4 bg-gradient-to-br from-purple-50 to-white"
                >
                  <div className="flex items-center gap-1.5 sm:gap-2 text-sm sm:text-base text-purple-700 font-semibold mb-1 sm:mb-2">
                    <Clock className="w-4 h-4 shrink-0" />
                    {plan.time} {plan.time === 1 ? "jour" : "jours"}
                  </div>
                  <div className="flex items-center gap-1 sm:gap-2 text-base sm:text-2xl font-bold text-gray-900 min-w-0">
                    <DollarSign className="w-4 h-4 sm:w-5 sm:h-5 text-green-600 shrink-0" />
                    <span className="min-w-0 break-words">{plan.price.toLocaleString("fr-FR")} DA</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-500 text-sm">Aucun plan de publicité configuré par l&apos;administrateur.</p>
          )}
        </div>

        <div>
          <h3 className="text-base sm:text-lg font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <History className="w-5 h-5 text-purple-600 shrink-0" />
            Historique par élément
          </h3>
          {isLoadingSponsor ? (
            <div className="flex justify-center py-8">
              <Loader2 className="w-8 h-8 animate-spin text-purple-600" />
            </div>
          ) : sponsorHistoryByProduct.length > 0 ? (
            <div className="space-y-3">
              {sponsorHistoryByProduct.map((group) => {
                const isExpanded = expandedHistoryIds.has(group.groupKey);
                const activeRecord = group.history.find((r) => r.isActive);
                const pendingRecord = group.history.find((r) => !r.payment_status);
                const historyCount = group.history.length;

                return (
                  <div
                    key={group.groupKey}
                    className="border border-gray-200 rounded-xl overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleHistoryExpand(group.groupKey)}
                      className="w-full flex items-center justify-between gap-2 sm:gap-3 p-3 sm:p-4 bg-gray-50 hover:bg-gray-100 active:bg-gray-100 transition-colors text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {group.productImage ? (
                          <img
                            src={getMediaUrl(group.productImage)}
                            alt={group.productName}
                            className="w-10 h-10 rounded-lg object-cover flex-shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-lg bg-gray-200 flex items-center justify-center flex-shrink-0">
                            <Package className="w-5 h-5 text-gray-500" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm sm:text-base font-semibold text-gray-900 truncate flex items-center gap-2">
                            <span className="truncate">{group.productName}</span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${kindBadgeClass(group.itemType)}`}
                            >
                              {kindLabel(group.itemType)}
                            </span>
                          </p>
                          <p className="text-xs text-gray-500">
                            {historyCount} publicité{historyCount > 1 ? "s" : ""}
                            {activeRecord
                              ? ` · actif jusqu'au ${formatDate(activeRecord.end_time)}`
                              : ""}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {pendingRecord &&
                          (pendingRecord.payment_method === "hand_to_hand" ? (
                            <span className="inline-flex items-center justify-center gap-1 px-2 py-1 bg-amber-100 text-amber-900 rounded-lg text-xs font-semibold">
                              <HandCoins className="w-3 h-3" />
                              <span className="hidden sm:inline">Attente admin</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleCompletePayment(pendingRecord.id);
                              }}
                              disabled={resumingPaymentId === pendingRecord.id}
                              aria-label="Compléter le paiement"
                              className="inline-flex items-center justify-center gap-1 min-h-10 min-w-10 sm:min-h-0 sm:min-w-0 px-2 py-1 bg-amber-600 text-white rounded-lg text-xs font-semibold hover:bg-amber-700 active:bg-amber-800 disabled:opacity-50"
                            >
                              {resumingPaymentId === pendingRecord.id ? (
                                <Loader2 className="w-4 h-4 sm:w-3 sm:h-3 animate-spin" />
                              ) : (
                                <CreditCard className="w-4 h-4 sm:w-3 sm:h-3" />
                              )}
                              <span className="hidden sm:inline">Compléter</span>
                            </button>
                          ))}
                        {activeRecord && (
                          <span className="px-2 py-1 rounded-full text-[11px] sm:text-xs font-semibold bg-green-100 text-green-800">
                            Actif
                          </span>
                        )}
                        {isExpanded ? (
                          <ChevronUp className="w-5 h-5 text-gray-500" />
                        ) : (
                          <ChevronDown className="w-5 h-5 text-gray-500" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <>
                      <div className="hidden md:block overflow-x-auto border-t border-gray-200">
                        <table className="w-full min-w-[760px]">
                          <thead>
                            <tr className="border-b border-gray-100 text-left text-xs text-gray-500">
                              <th className="py-2 px-3 font-semibold">Date</th>
                              <th className="py-2 px-3 font-semibold">Média</th>
                              <th className="py-2 px-3 font-semibold">Durée</th>
                              <th className="py-2 px-3 font-semibold">Prix</th>
                              <th className="py-2 px-3 font-semibold">Période</th>
                              <th className="py-2 px-3 font-semibold">Statut</th>
                              <th className="py-2 px-3 font-semibold text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {group.history.map((record) => {
                              const status = getSponsorStatus(record);
                              return (
                                <tr key={record.id} className="border-b border-gray-50 text-sm">
                                  <td className="py-2 px-3 text-gray-600">
                                    {record.createdAt
                                      ? formatDate(record.createdAt)
                                      : "—"}
                                  </td>
                                  <td className="py-2 px-3">
                                    <div className="flex items-center gap-2">
                                      {record.image ? (
                                        <a
                                          href={getMediaUrl(record.image)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="shrink-0"
                                          title="Voir l'image de la publicité"
                                        >
                                          <img
                                            src={getMediaUrl(record.image)}
                                            alt=""
                                            className="h-9 w-9 rounded-md object-cover border border-gray-200"
                                          />
                                        </a>
                                      ) : (
                                        <span className="text-xs text-gray-400">—</span>
                                      )}
                                      {record.video ? (
                                        <a
                                          href={getMediaUrl(record.video)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-xs font-semibold text-purple-700 hover:underline"
                                          title="Voir la vidéo de la publicité"
                                        >
                                          <Video className="w-3.5 h-3.5" />
                                          Vidéo
                                        </a>
                                      ) : null}
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 text-gray-700">
                                    {record.time}{" "}
                                    {record.timeUnit === "hours"
                                      ? record.time === 1
                                        ? "heure"
                                        : "heures"
                                      : record.time === 1
                                        ? "jour"
                                        : "jours"}
                                  </td>
                                  <td className="py-2 px-3 text-gray-700">
                                    {record.price.toLocaleString("fr-FR")} DA
                                  </td>
                                  <td className="py-2 px-3 text-gray-600">
                                    {formatDate(record.start_time)} → {formatDate(record.end_time)}
                                  </td>
                                  <td className="py-2 px-3">
                                    <span
                                      className={`px-2 py-1 rounded-full text-xs font-semibold ${status.className}`}
                                    >
                                      {status.label}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 text-right">
                                    {!record.payment_status &&
                                      (record.payment_method === "hand_to_hand" ? (
                                        <span className="inline-flex items-center gap-1 px-2 py-1 bg-amber-100 text-amber-900 rounded-lg text-xs font-semibold">
                                          <HandCoins className="w-3 h-3" />
                                          Attente admin
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => void handleCompletePayment(record.id)}
                                          disabled={resumingPaymentId === record.id}
                                          className="inline-flex items-center gap-1 px-2 py-1 bg-amber-600 text-white rounded-lg text-xs font-semibold hover:bg-amber-700 disabled:opacity-50"
                                        >
                                          {resumingPaymentId === record.id ? (
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                          ) : (
                                            <CreditCard className="w-3 h-3" />
                                          )}
                                          Compléter le paiement
                                        </button>
                                      ))}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="md:hidden divide-y divide-gray-100 border-t border-gray-200">
                        {group.history.map((record) => {
                          const status = getSponsorStatus(record);
                          const duration = `${record.time} ${
                            record.timeUnit === "hours"
                              ? record.time === 1
                                ? "heure"
                                : "heures"
                              : record.time === 1
                                ? "jour"
                                : "jours"
                          }`;
                          return (
                            <div key={record.id} className="p-3 space-y-2.5">
                              <div className="flex items-start gap-3">
                                {record.image ? (
                                  <a
                                    href={getMediaUrl(record.image)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="shrink-0"
                                    title="Voir l'image de la publicité"
                                  >
                                    <img
                                      src={getMediaUrl(record.image)}
                                      alt=""
                                      className="h-12 w-12 rounded-lg object-cover border border-gray-200"
                                    />
                                  </a>
                                ) : (
                                  <div className="h-12 w-12 shrink-0 rounded-lg bg-gray-100 flex items-center justify-center">
                                    <Package className="w-5 h-5 text-gray-400" />
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-sm font-semibold text-gray-900">
                                      {record.price.toLocaleString("fr-FR")} DA
                                    </p>
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${status.className}`}
                                    >
                                      {status.label}
                                    </span>
                                  </div>
                                  <p className="text-xs text-gray-600">
                                    {duration} · {formatDate(record.start_time)} →{" "}
                                    {formatDate(record.end_time)}
                                  </p>
                                  <p className="text-[11px] text-gray-400">
                                    Créé le {record.createdAt ? formatDate(record.createdAt) : "—"}
                                  </p>
                                </div>
                              </div>
                              {(record.video || !record.payment_status) && (
                                <div className="flex gap-2">
                                  {record.video ? (
                                    <a
                                      href={getMediaUrl(record.video)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="flex-1 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50 text-xs font-semibold text-purple-700 active:bg-purple-100"
                                    >
                                      <Video className="w-4 h-4" />
                                      Voir la vidéo
                                    </a>
                                  ) : null}
                                  {!record.payment_status &&
                                    (record.payment_method === "hand_to_hand" ? (
                                      <span className="flex-1 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-amber-100 text-xs font-semibold text-amber-900">
                                        <HandCoins className="w-4 h-4" />
                                        Attente admin
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => void handleCompletePayment(record.id)}
                                        disabled={resumingPaymentId === record.id}
                                        className="flex-1 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-amber-600 text-xs font-semibold text-white active:bg-amber-700 disabled:opacity-50"
                                      >
                                        {resumingPaymentId === record.id ? (
                                          <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                          <CreditCard className="w-4 h-4" />
                                        )}
                                        Compléter le paiement
                                      </button>
                                    ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-gray-500 text-sm">
              Aucun historique de publicité pour vos produits, machines ou services.
            </p>
          )}
        </div>
        </div>
      </div>

      {mounted &&
        showVipSponsorModal &&
        createPortal(
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
              <div className="bg-gradient-to-r from-purple-600 to-indigo-600 p-6 flex items-center justify-between rounded-t-2xl">
                <div className="flex items-center gap-3">
                  <Crown className="w-6 h-6 text-white" />
                  <h3 className="text-xl font-bold text-white">Publicité VIP</h3>
                </div>
                <button
                  onClick={() => {
                    setShowVipSponsorModal(false);
                    resetSponsorMedia();
                  }}
                  className="text-white/80 hover:text-white hover:bg-white/20 p-2 rounded-lg"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>
              <form onSubmit={handleCreateSponsor} className="p-6 space-y-4">
                {renderSponsorItemPicker("vip")}
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">
                    Plan VIP <span className="text-red-500">*</span>
                  </label>
                  <select
                    required
                    value={selectedPlanId}
                    onChange={(e) => setSelectedPlanId(e.target.value)}
                    className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none"
                  >
                    <option value="">Sélectionner un plan</option>
                    {sponsorPlans.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.time} jours — {plan.price.toLocaleString("fr-FR")} DA
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">
                    Type de paiement <span className="text-red-500">*</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setVipPaymentMethod("hand_to_hand")}
                      className={`flex items-start gap-3 p-4 rounded-xl border-2 text-left transition-colors ${
                        vipPaymentMethod === "hand_to_hand"
                          ? "border-purple-500 bg-purple-50"
                          : "border-gray-200 hover:border-gray-300"
                      }`}
                    >
                      <HandCoins
                        className={`w-5 h-5 mt-0.5 shrink-0 ${
                          vipPaymentMethod === "hand_to_hand" ? "text-purple-600" : "text-gray-400"
                        }`}
                      />
                      <span>
                        <span className="block font-semibold text-gray-900">Main à main</span>
                        <span className="block text-xs text-gray-500 mt-0.5">
                          Payez en main propre — l&apos;admin active votre publicité après confirmation
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVipPaymentMethod("online")}
                      className={`flex items-start gap-3 p-4 rounded-xl border-2 text-left transition-colors ${
                        vipPaymentMethod === "online"
                          ? "border-purple-500 bg-purple-50"
                          : "border-gray-200 hover:border-gray-300"
                      }`}
                    >
                      <CreditCard
                        className={`w-5 h-5 mt-0.5 shrink-0 ${
                          vipPaymentMethod === "online" ? "text-purple-600" : "text-gray-400"
                        }`}
                      />
                      <span>
                        <span className="block font-semibold text-gray-900">En ligne (Chargily)</span>
                        <span className="block text-xs text-gray-500 mt-0.5">
                          EDAHABIA / CIB — redirection immédiate vers le paiement
                        </span>
                      </span>
                    </button>
                  </div>
                </div>
                {selectedPlanId && (
                  <div className="p-4 bg-purple-50 border border-purple-200 rounded-xl text-sm text-purple-900">
                    {vipPaymentMethod === "hand_to_hand"
                      ? "Une demande sera envoyée à l'administrateur. Votre publicité VIP sera activée après confirmation du paiement en main propre."
                      : "Vous serez redirigé vers Chargily pour payer en ligne (EDAHABIA / CIB)."}
                  </div>
                )}
                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowVipSponsorModal(false);
                      resetSponsorMedia();
                    }}
                    className="flex-1 px-4 py-3 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-50"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isCreatingSponsor ||
                      !selectedPlanId ||
                      (sponsorItemKind === "fiche"
                        ? !sponsorImageFile
                        : !selectedProductId)
                    }
                    className="flex-1 px-4 py-3 bg-purple-600 text-white rounded-xl hover:bg-purple-700 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isCreatingSponsor ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : vipPaymentMethod === "hand_to_hand" ? (
                      <HandCoins className="w-4 h-4" />
                    ) : (
                      <CreditCard className="w-4 h-4" />
                    )}
                    {vipPaymentMethod === "hand_to_hand"
                      ? "Demander (main à main)"
                      : "Payer avec Chargily"}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {mounted &&
        showSubscriptionSponsorModal &&
        createPortal(
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
              <div className="bg-gradient-to-r from-green-700 to-emerald-800 p-6 flex items-center justify-between rounded-t-2xl">
                <div className="flex items-center gap-3">
                  <Sparkles className="w-6 h-6 text-white" />
                  <h3 className="text-xl font-bold text-white">Publicité abonnement</h3>
                </div>
                <button
                  onClick={() => {
                    setShowSubscriptionSponsorModal(false);
                    resetSponsorMedia();
                  }}
                  className="text-white/80 hover:text-white hover:bg-white/20 p-2 rounded-lg"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>
              <form onSubmit={handleCreateSubscriptionSponsor} className="p-6 space-y-4">
                {subscriptionQuota && (
                  <div className="p-4 bg-green-50 border border-green-200 rounded-xl text-sm text-green-900 space-y-2">
                    <p>
                      <strong>Abonnement:</strong> {subscriptionQuota.abonnement?.type}
                    </p>
                    <p>
                      <strong>Quota restant:</strong> {subscriptionQuota.sponsorsRemaining} /{" "}
                      {subscriptionQuota.sponsorsAllocated}
                    </p>
                    <p>
                      <strong>Durée de la publicité :</strong>{" "}
                      {subscriptionSponsorDurationHours > 0
                        ? `${subscriptionSponsorDurationHours} heure${subscriptionSponsorDurationHours === 1 ? "" : "s"}`
                        : "non définie"}{" "}
                      · Sans paiement
                    </p>
                    {subscriptionSponsorPeriodPreview && (
                      <div className="mt-2 pt-2 border-t border-green-200 space-y-1 text-xs text-green-800">
                        <p>
                          <strong>Début (estimé):</strong>{" "}
                          {formatDateTime(subscriptionSponsorPeriodPreview.start)}
                        </p>
                        <p>
                          <strong>Fin (estimée):</strong>{" "}
                          {formatDateTime(subscriptionSponsorPeriodPreview.end)}
                        </p>
                        <p className="text-green-700/80">
                          Calcul: maintenant + {subscriptionSponsorPeriodPreview.hours} h
                          {subscriptionQuota.abonnement?.end &&
                          subscriptionSponsorPeriodPreview.end.getTime() ===
                            new Date(subscriptionQuota.abonnement.end).getTime()
                            ? " (limité à la fin de l'abonnement)"
                            : ""}
                        </p>
                      </div>
                    )}
                  </div>
                )}
                {renderSponsorItemPicker("subscription")}
                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSubscriptionSponsorModal(false);
                      resetSponsorMedia();
                    }}
                    className="flex-1 px-4 py-3 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-50"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isCreatingSubscriptionSponsor ||
                      !subscriptionQuota?.canCreateSubscriptionSponsor ||
                      (sponsorItemKind === "fiche"
                        ? !sponsorImageFile
                        : !selectedSubscriptionProductId)
                    }
                    className="flex-1 px-4 py-3 bg-green-600 text-white rounded-xl hover:bg-green-700 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isCreatingSubscriptionSponsor ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    Activer (gratuit)
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}


    </div>
  );
}

export default function PublicitePage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[400px]">
          <Loader2 className="w-12 h-12 animate-spin text-green-600" />
        </div>
      }
    >
      <PublicitePageContent />
    </Suspense>
  );
}
