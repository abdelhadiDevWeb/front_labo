"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Package,
  Upload,
  FileSpreadsheet,
  Plus,
  X,
  CheckCircle,
  AlertCircle,
  Loader2,
  FileText,
  Image as ImageIcon,
  Cpu,
  Wrench,
  ArrowLeft,
  Layers,
  History,
  Eye,
  Edit,
  Trash2,
  ArrowRight,
} from "lucide-react";
import {
  apiFetch,
  getPublicCategories,
  getSessionRole,
  getSupplierHistoryXls,
  getHistoryXlsItems,
  deleteHistoryXlsItems,
  deleteProduct,
  deleteMachine,
  deleteService,
  getMyListingQuota,
  checkExcelListingQuota,
  Category,
  HistoryXlsRecord,
  HistoryXlsItem,
  ListingQuotaStatus,
  ExcelListingQuotaCheck,
} from "@/lib/api";
import { getApiUrl } from "@/lib/api-config";
import { getMediaUrl } from "@/lib/media-url";
import { uploadSupplierImages } from "@/lib/supplier-image-upload";
import {
  SingleCatalogType,
  columnsForCategory,
  editableFieldsFromColumns,
  columnsHaveFicheTechnique,
  catalogTypeToCategoryKind,
  createEndpointForType,
} from "@/lib/catalog-form-fields";
import { LABO_TYPE_OPTIONS, type LaboTypeValue } from "@/lib/labo-types";
import { scrollPageToTop } from "@/lib/scroll-to-top";
import { LISTING_QUOTA_CHANGED_EVENT } from "@/components/supplier/ListingQuotaHeaderAlert";
import { isServicesSupplierRole } from "@/lib/user-roles";

type ExcelImportType = SingleCatalogType | null;

/** Rendering thousands of thumbnails would freeze the page. */
const MAX_EXCEL_IMAGE_PREVIEWS = 24;

type CategoryKind = "machine" | "services" | "product";

const excelTypeToCategoryType = (type: ExcelImportType): CategoryKind | null => {
  if (!type) return null;
  return catalogTypeToCategoryKind(type);
};

const historyTypeLabel = (type: HistoryXlsRecord["type"]) =>
  type === "product" ? "Produit" : type === "machine" ? "Machine" : "Service";

const historyTypeBadge = (type: HistoryXlsRecord["type"]) =>
  type === "product"
    ? "bg-green-100 text-green-700"
    : type === "machine"
      ? "bg-green-100 text-green-700"
      : "bg-amber-100 text-amber-800";

const itemDetailPath = (type: HistoryXlsRecord["type"], id: string) =>
  type === "product"
    ? `/dashboard-supplier/products/${id}`
    : type === "machine"
      ? `/dashboard-supplier/machines/${id}`
      : `/dashboard-supplier/services/${id}`;

const pickItemName = (item: HistoryXlsItem): string => {
  if (item.name && String(item.name).trim()) return String(item.name).trim();
  const d = item.unique_data || {};
  for (const key of ["Désignation", "designation", "name", "nom", "Nom"]) {
    const v = d[key];
    if (v !== undefined && v !== null && String(v).trim()) return String(v).trim();
  }
  return "Sans nom";
};

export default function AddProductPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"single" | "excel" | "history">("single");
  const [excelImportType, setExcelImportType] = useState<ExcelImportType>(null);
  const contentSectionRef = useRef<HTMLDivElement | null>(null);
  const [excelTypeLabo, setExcelTypeLabo] = useState<LaboTypeValue | "">("");
  const [excelCategoryId, setExcelCategoryId] = useState("");
  const [excelSousCategoryId, setExcelSousCategoryId] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [pdfFiles, setPdfFiles] = useState<File[]>([]);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [imageUploadCount, setImageUploadCount] = useState<{ done: number; total: number } | null>(
    null
  );
  /** Photos already stored in the supplier image library (lets a failed import resume). */
  const uploadedImageKeysRef = useRef<Set<string>>(new Set());
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoadingCategories, setIsLoadingCategories] = useState(true);

  // XLS history
  const [xlsHistory, setXlsHistory] = useState<HistoryXlsRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [viewingHistory, setViewingHistory] = useState<HistoryXlsRecord | null>(null);
  const [historyItems, setHistoryItems] = useState<HistoryXlsItem[]>([]);
  const [isLoadingHistoryItems, setIsLoadingHistoryItems] = useState(false);
  const [historyItemsError, setHistoryItemsError] = useState<string | null>(null);
  const [itemToDelete, setItemToDelete] = useState<HistoryXlsItem | null>(null);
  const [isDeletingItem, setIsDeletingItem] = useState(false);
  const [deleteItemError, setDeleteItemError] = useState<string | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [isDeletingAll, setIsDeletingAll] = useState(false);
  const [deleteAllError, setDeleteAllError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  // One-by-one form state
  const [singleType, setSingleType] = useState<SingleCatalogType | null>(null);
  const [singleTypeLabo, setSingleTypeLabo] = useState<LaboTypeValue | "">("");
  const [singleCategoryId, setSingleCategoryId] = useState("");
  const [singleSousCategoryId, setSingleSousCategoryId] = useState("");
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [singleImages, setSingleImages] = useState<File[]>([]);
  const [fichePdf, setFichePdf] = useState<File | null>(null);
  /** null = role not loaded yet; true = supplier_services (services only). */
  const [servicesOnly, setServicesOnly] = useState<boolean | null>(null);

  // Listing quota (products + machines + services vs. subscription max_products)
  const [listingQuota, setListingQuota] = useState<ListingQuotaStatus | null>(null);
  const [excelQuotaCheck, setExcelQuotaCheck] = useState<{
    file: File;
    result: ExcelListingQuotaCheck;
  } | null>(null);
  const [isCheckingExcelQuota, setIsCheckingExcelQuota] = useState(false);
  const currentExcelQuotaCheck =
    excelQuotaCheck && excelQuotaCheck.file === excelFile ? excelQuotaCheck.result : null;

  const refreshListingQuota = async (): Promise<ListingQuotaStatus | null> => {
    const result = await getMyListingQuota();
    if (result.success && result.data) {
      setListingQuota(result.data);
      window.dispatchEvent(new Event(LISTING_QUOTA_CHANGED_EVENT));
      return result.data;
    }
    return null;
  };

  const runExcelQuotaCheck = async (file: File): Promise<ExcelListingQuotaCheck | null> => {
    setIsCheckingExcelQuota(true);
    try {
      const result = await checkExcelListingQuota(file);
      if (result.success && result.data) {
        setExcelQuotaCheck({ file, result: result.data });
        return result.data;
      }
      setExcelQuotaCheck(null);
      if (result.message) setError(result.message);
      return null;
    } finally {
      setIsCheckingExcelQuota(false);
    }
  };

  useEffect(() => {
    void refreshListingQuota();
    const onFocus = () => void refreshListingQuota();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getSessionRole().then((session) => {
      if (cancelled) return;
      const onlyServices = isServicesSupplierRole(session?.role);
      setServicesOnly(onlyServices);
      if (onlyServices) {
        setSingleType("service");
        setExcelImportType("service");
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const resetExcelImportState = () => {
    setExcelQuotaCheck(null);
    setExcelFile(null);
    setImageFiles([]);
    setPdfFiles([]);
    setUploadProgress(0);
    setUploadErrors([]);
    setError(null);
    setSuccess(null);
    setExcelTypeLabo("");
    setExcelCategoryId("");
    setExcelSousCategoryId("");
  };

  const resetSingleForm = () => {
    setFieldValues({});
    setSingleImages([]);
    setFichePdf(null);
    setSingleTypeLabo("");
    setSingleCategoryId("");
    setSingleSousCategoryId("");
  };

  const loadXlsHistory = async () => {
    setIsLoadingHistory(true);
    try {
      const result = await getSupplierHistoryXls();
      if (result.success && result.data?.history) {
        setXlsHistory(result.data.history);
      }
    } catch (err) {
      console.error("Load XLS history error:", err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const openHistoryItems = async (row: HistoryXlsRecord) => {
    setViewingHistory(row);
    setHistoryItems([]);
    setHistoryItemsError(null);
    setIsLoadingHistoryItems(true);
    try {
      const result = await getHistoryXlsItems(row.id);
      if (result.success && result.data) {
        setHistoryItems(result.data.items || []);
      } else {
        setHistoryItemsError(result.message || "Impossible de charger les éléments");
      }
    } catch (err) {
      console.error("Load history items error:", err);
      setHistoryItemsError("Une erreur est survenue");
    } finally {
      setIsLoadingHistoryItems(false);
    }
  };

  const closeHistoryItems = () => {
    setViewingHistory(null);
    setHistoryItems([]);
    setHistoryItemsError(null);
    setItemToDelete(null);
    setDeleteItemError(null);
    setConfirmDeleteAll(false);
    setDeleteAllError(null);
  };

  const confirmDeleteAllHistoryItems = async () => {
    if (!viewingHistory) return;
    setIsDeletingAll(true);
    setDeleteAllError(null);
    try {
      const result = await deleteHistoryXlsItems(viewingHistory.id);
      if (!result.success) {
        setDeleteAllError(result.message || "Erreur lors de la suppression");
        return;
      }
      const deletedId = viewingHistory.id;
      setXlsHistory((prev) => prev.filter((h) => h.id !== deletedId));
      void refreshListingQuota();
      setConfirmDeleteAll(false);
      closeHistoryItems();
      setSuccess(
        `${result.data?.deleted ?? 0} élément(s) de cet import ont été supprimés`
      );
      setTimeout(() => setSuccess(null), 4000);
    } catch (err) {
      console.error("Delete all history items error:", err);
      setDeleteAllError("Une erreur est survenue");
    } finally {
      setIsDeletingAll(false);
    }
  };

  const confirmDeleteHistoryItem = async () => {
    if (!viewingHistory || !itemToDelete) return;
    setIsDeletingItem(true);
    setDeleteItemError(null);
    try {
      const id = String(itemToDelete.id);
      const result =
        viewingHistory.type === "product"
          ? await deleteProduct(id)
          : viewingHistory.type === "machine"
            ? await deleteMachine(id)
            : await deleteService(id);

      if (!result.success) {
        setDeleteItemError(result.message || "Erreur lors de la suppression");
        return;
      }

      setHistoryItems((prev) => prev.filter((i) => String(i.id) !== id));
      setXlsHistory((prev) =>
        prev.map((h) =>
          h.id === viewingHistory.id
            ? { ...h, itemsCount: Math.max(0, h.itemsCount - 1) }
            : h
        )
      );
      setViewingHistory((prev) =>
        prev ? { ...prev, itemsCount: Math.max(0, prev.itemsCount - 1) } : prev
      );
      void refreshListingQuota();
      setItemToDelete(null);
    } catch (err) {
      console.error("Delete history item error:", err);
      setDeleteItemError("Une erreur est survenue");
    } finally {
      setIsDeletingItem(false);
    }
  };

  const formatHistoryDate = (value: string) => {
    try {
      return new Date(value).toLocaleString("fr-DZ", {
        dateStyle: "medium",
        timeStyle: "short",
      });
    } catch {
      return value;
    }
  };

  useEffect(() => {
    setMounted(true);
    const loadCategories = async () => {
      setIsLoadingCategories(true);
      try {
        const result = await getPublicCategories();
        if (result.success && result.data) {
          setCategories(result.data.categories);
        } else {
          setError(result.message || "Erreur lors du chargement des catégories");
        }
      } catch (err) {
        console.error("Load categories error:", err);
        setError("Impossible de charger les catégories");
      } finally {
        setIsLoadingCategories(false);
      }
    };

    void loadCategories();
    void loadXlsHistory();
  }, []);

  // Pick up the admin's new category Excel columns when the supplier comes back to this tab.
  useEffect(() => {
    const refreshCategories = async () => {
      if (document.visibilityState !== "visible") return;
      const result = await getPublicCategories();
      if (result.success && result.data) setCategories(result.data.categories);
    };
    const onVisible = () => void refreshCategories();
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (success || error) {
      scrollPageToTop();
    }
  }, [success, error]);

  const excelCategoryType = excelTypeToCategoryType(excelImportType);
  const excelFilteredCategories = excelCategoryType
    ? categories.filter((c) => (c.type_catgory || "product") === excelCategoryType)
    : [];
  const selectedExcelCategory = excelFilteredCategories.find((c) => c.id === excelCategoryId);
  const excelSousCategories = selectedExcelCategory?.sousCategories ?? [];
  const hasExcelSousCategories = excelSousCategories.length > 0;
  const selectedExcelSousCategory = excelSousCategories.find((sc) => sc.id === excelSousCategoryId);
  const excelNeedsTypeLabo = excelImportType === "product";
  const excelHasTypeLabo = !excelNeedsTypeLabo || !!excelTypeLabo;
  const showExcelCategoryStep = !!excelImportType && excelHasTypeLabo;
  const showExcelUploadSection =
    showExcelCategoryStep &&
    !!selectedExcelCategory &&
    (!hasExcelSousCategories || !!excelSousCategoryId);

  const excelColumnsForType = excelImportType
    ? columnsForCategory(excelImportType, selectedExcelCategory?.excelColumns)
    : [];
  const excelHasCategoryTemplate = (selectedExcelCategory?.excelColumns?.length ?? 0) > 0;

  const singleCategoryKind = singleType ? catalogTypeToCategoryKind(singleType) : null;
  const singleNeedsTypeLabo = singleType === "product";
  const singleHasTypeLabo = !singleNeedsTypeLabo || !!singleTypeLabo;
  const showSingleCategoryStep = !!singleType && singleHasTypeLabo;
  const singleFilteredCategories = singleCategoryKind
    ? categories.filter((c) => (c.type_catgory || "product") === singleCategoryKind)
    : [];
  const selectedSingleCategory = singleFilteredCategories.find((c) => c.id === singleCategoryId);
  const singleSousCategories = selectedSingleCategory?.sousCategories ?? [];
  const hasSingleSousCategories = singleSousCategories.length > 0;
  const selectedSingleSousCategory = singleSousCategories.find(
    (sc) => sc.id === singleSousCategoryId
  );
  const showSingleFields =
    showSingleCategoryStep &&
    !!selectedSingleCategory &&
    (!hasSingleSousCategories || !!singleSousCategoryId);
  const singleColumns = singleType
    ? columnsForCategory(singleType, selectedSingleCategory?.excelColumns)
    : [];
  const singleEditableFields = editableFieldsFromColumns(singleColumns);
  const showFicheUpload = columnsHaveFicheTechnique(singleColumns);

  const handlePickExcelCategory = (categoryId: string) => {
    setExcelCategoryId(categoryId);
    setExcelSousCategoryId("");
    setExcelFile(null);
    setImageFiles([]);
    setPdfFiles([]);
    setUploadErrors([]);
  };

  const handlePickExcelSousCategory = (sousCategoryId: string) => {
    setExcelSousCategoryId(sousCategoryId);
    setExcelFile(null);
    setImageFiles([]);
    setPdfFiles([]);
    setUploadErrors([]);
  };

  const handleExcelBack = () => {
    if (showExcelUploadSection && hasExcelSousCategories) {
      setExcelSousCategoryId("");
      setExcelFile(null);
      setImageFiles([]);
      setPdfFiles([]);
      return;
    }
    if (excelCategoryId) {
      setExcelCategoryId("");
      setExcelSousCategoryId("");
      setExcelFile(null);
      setImageFiles([]);
      setPdfFiles([]);
      return;
    }
    if (excelNeedsTypeLabo && excelTypeLabo) {
      setExcelTypeLabo("");
      setExcelCategoryId("");
      setExcelSousCategoryId("");
      setExcelFile(null);
      setImageFiles([]);
      setPdfFiles([]);
      return;
    }
    resetExcelImportState();
    setExcelImportType(servicesOnly ? "service" : null);
  };

  const handlePickSingleCategory = (categoryId: string) => {
    setSingleCategoryId(categoryId);
    setSingleSousCategoryId("");
    setFieldValues({});
    setSingleImages([]);
    setFichePdf(null);
  };

  const handlePickSingleSousCategory = (sousCategoryId: string) => {
    setSingleSousCategoryId(sousCategoryId);
    setFieldValues({});
    setSingleImages([]);
    setFichePdf(null);
  };

  const handleSingleBack = () => {
    if (showSingleFields && hasSingleSousCategories) {
      setSingleSousCategoryId("");
      setFieldValues({});
      setSingleImages([]);
      setFichePdf(null);
      return;
    }
    if (singleCategoryId) {
      setSingleCategoryId("");
      setSingleSousCategoryId("");
      setFieldValues({});
      setSingleImages([]);
      setFichePdf(null);
      return;
    }
    if (singleNeedsTypeLabo && singleTypeLabo) {
      setSingleTypeLabo("");
      setSingleCategoryId("");
      setSingleSousCategoryId("");
      setFieldValues({});
      setSingleImages([]);
      setFichePdf(null);
      return;
    }
    resetSingleForm();
    setSingleType(servicesOnly ? "service" : null);
  };

  const handleFieldChange = (label: string, value: string) => {
    setFieldValues((prev) => ({ ...prev, [label]: value }));
  };

  const handleSingleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files) {
      const imgs = Array.from(files).filter((file) => file.type.startsWith("image/"));
      if (imgs.length !== files.length) {
        setError("Seuls les fichiers image sont acceptés");
      }
      setSingleImages((prev) => [...prev, ...imgs].slice(0, 10));
    }
  };

  const removeSingleImage = (index: number) => {
    setSingleImages((prev) => prev.filter((_, i) => i !== index));
  };

  const handleFichePdfChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setError("Seuls les fichiers PDF sont acceptés pour la fiche technique");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("La fiche technique PDF ne doit pas dépasser 20MB");
      return;
    }
    setFichePdf(file);
    setError(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setExcelQuotaCheck(null);
      const allowedExtensions = [".xlsx", ".xls"];
      const fileExtension = file.name.toLowerCase().substring(file.name.lastIndexOf("."));

      if (!allowedExtensions.includes(fileExtension)) {
        setError("Seuls les fichiers Excel (.xlsx, .xls) sont acceptés");
        setExcelFile(null);
        return;
      }

      if (file.size > 10 * 1024 * 1024) {
        setError("La taille du fichier ne doit pas dépasser 10MB");
        setExcelFile(null);
        return;
      }

      setExcelFile(file);
      setError(null);

      const check = await runExcelQuotaCheck(file);
      if (check && !check.canImport && check.message) {
        setError(check.message);
      }
    }
  };

  const handleImagesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const imageFilesArray = Array.from(files).filter((file) => file.type.startsWith("image/"));
      if (imageFilesArray.length !== files.length) {
        setError("Seuls les fichiers image sont acceptés");
        return;
      }
      setImageFiles(imageFilesArray);
      setError(null);
    }
  };

  const handlePdfsChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const pdfFilesArray = Array.from(files).filter(
        (file) =>
          file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
      );
      if (pdfFilesArray.length !== files.length) {
        setError("Seuls les fichiers PDF sont acceptés pour la fiche technique");
        return;
      }
      const tooLarge = pdfFilesArray.find((f) => f.size > 20 * 1024 * 1024);
      if (tooLarge) {
        setError(`Le PDF « ${tooLarge.name} » dépasse 20MB`);
        return;
      }
      setPdfFiles(pdfFilesArray);
      setError(null);
    }
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (servicesOnly && singleType !== "service") {
      setError("Votre compte fournisseur services ne peut publier que des services.");
      setSingleType("service");
      return;
    }

    if (!singleType || !selectedSingleCategory) {
      setError("Veuillez choisir un type et une catégorie");
      return;
    }

    if (singleNeedsTypeLabo && !singleTypeLabo) {
      setError("Veuillez choisir le type de laboratoire destinataire");
      return;
    }

    if (hasSingleSousCategories && !singleSousCategoryId) {
      setError("Veuillez sélectionner une sous-catégorie");
      return;
    }

    for (const field of singleEditableFields) {
      if (field.required && !(fieldValues[field.label] || "").trim()) {
        setError(`Le champ « ${field.label} » est obligatoire`);
        return;
      }
    }

    const totalBytes =
      singleImages.reduce((sum, f) => sum + f.size, 0) + (fichePdf?.size || 0);
    const maxBytes = 45 * 1024 * 1024;
    if (totalBytes > maxBytes) {
      setError(
        "Les fichiers sont trop volumineux (max ~45MB au total). Réduisez la taille des images ou du PDF."
      );
      return;
    }

    setIsLoading(true);

    const freshQuota = await refreshListingQuota();
    if (freshQuota && !freshQuota.canAdd) {
      setError(freshQuota.message || "Vous avez atteint la limite d'annonces de votre abonnement.");
      setIsLoading(false);
      scrollPageToTop();
      return;
    }

    try {
      const API_BASE_URL = getApiUrl();
      const unique_data: Record<string, string | number> = {};
      for (const [key, value] of Object.entries(fieldValues)) {
        const trimmed = value.trim();
        if (!trimmed) continue;
        const def = singleEditableFields.find((f) => f.label === key);
        if (def?.inputType === "number") {
          const num = Number(trimmed.replace(",", "."));
          unique_data[key] = Number.isFinite(num) ? num : trimmed;
        } else {
          unique_data[key] = trimmed;
        }
      }

      if (singleType === "product" && singleTypeLabo) {
        unique_data.type_labo = singleTypeLabo;
        unique_data.productType = singleTypeLabo;
      }

      const formDataToSend = new FormData();
      formDataToSend.append("id_catgory", singleCategoryId);
      if (singleSousCategoryId) {
        formDataToSend.append("id_sous_catgory", singleSousCategoryId);
      }
      formDataToSend.append("unique_data", JSON.stringify(unique_data));

      singleImages.forEach((image) => {
        formDataToSend.append("images", image);
      });

      if (fichePdf) {
        formDataToSend.append("ficheTechnique", fichePdf);
      }

      const endpoint = `${API_BASE_URL}${createEndpointForType(singleType)}`;
      const response = await apiFetch(endpoint, {
        method: "POST",
        body: formDataToSend,
      });

      let result: { success?: boolean; message?: string; errors?: string[] } = {};
      try {
        result = await response.json();
      } catch {
        setError(
          response.ok
            ? "Réponse invalide du serveur"
            : "Échec de la création (fichier trop volumineux ou serveur indisponible). Réessayez avec des images plus légères."
        );
        return;
      }

      if (!response.ok) {
        if (result.errors && Array.isArray(result.errors) && result.errors.length > 0) {
          setError(result.errors.join(". "));
        } else {
          setError(result.message || "Erreur lors de la création");
        }
        return;
      }

      if (result.success) {
        const label =
          singleType === "machine"
            ? "Machine créée"
            : singleType === "service"
              ? "Service créé"
              : "Produit créé";
        setSuccess(`${label} avec succès !`);
        void refreshListingQuota();
        resetSingleForm();
        setSingleType(servicesOnly ? "service" : null);
        setTimeout(() => setSuccess(null), 3000);
      } else {
        setError(result.message || "Erreur lors de la création");
      }
    } catch (err) {
      setError(
        "Impossible de contacter le serveur. Vérifiez votre connexion, ou réduisez la taille des images/PDF."
      );
      console.error("Create catalog item error:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownloadTemplate = async () => {
    if (!excelImportType) {
      return;
    }

    if (!selectedExcelCategory) {
      setError("Veuillez choisir une catégorie avant de télécharger le modèle");
      return;
    }

    try {
      const API_BASE_URL = getApiUrl();
      const params = new URLSearchParams({
        category: selectedExcelCategory.name_catgory,
      });
      if (selectedExcelSousCategory) {
        params.set("sousCategory", selectedExcelSousCategory.name_sou_catgory);
      }

      const endpoint = excelHasCategoryTemplate
        ? `${API_BASE_URL}/categories/public/${encodeURIComponent(selectedExcelCategory.id)}/excel-template`
        : excelImportType === "machine"
          ? `${API_BASE_URL}/machines/download-template?${params.toString()}`
          : excelImportType === "service"
            ? `${API_BASE_URL}/services/download-template?${params.toString()}`
            : `${API_BASE_URL}/products/download-template?${params.toString()}`;
      const filename = excelHasCategoryTemplate
        ? `modele_${selectedExcelCategory.name_catgory.replace(/[\\/:*?"<>|\s]+/g, "_")}.xlsx`
        : excelImportType === "machine"
          ? "modele_automates_biologie_medicale.xlsx"
          : excelImportType === "service"
            ? "modele_services_divers.xlsx"
            : "modele_produits.xlsx";

      const response = await apiFetch(endpoint, { method: "GET" });

      if (!response.ok) {
        setError("Erreur lors du téléchargement du modèle");
        return;
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      setSuccess("Modèle Excel téléchargé avec succès !");
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      console.error("Download template error:", err);
      setError("Erreur lors du téléchargement du modèle");
    }
  };

  const handleExcelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (servicesOnly && excelImportType !== "service") {
      setError("Votre compte fournisseur services ne peut importer que des services.");
      setExcelImportType("service");
      return;
    }

    if (!excelImportType) {
      setError("Veuillez choisir un type d'import");
      return;
    }

    if (!excelFile) {
      setError("Veuillez sélectionner un fichier Excel");
      return;
    }

    if (!excelCategoryId) {
      setError("Veuillez sélectionner une catégorie (les colonnes catégorie de l'Excel sont ignorées)");
      return;
    }

    if (hasExcelSousCategories && !excelSousCategoryId) {
      setError("Veuillez sélectionner une sous-catégorie");
      return;
    }

    if (excelNeedsTypeLabo && !excelTypeLabo) {
      setError("Veuillez choisir le type de laboratoire destinataire");
      return;
    }

    setIsLoading(true);
    setUploadProgress(10);

    const quotaCheck = await runExcelQuotaCheck(excelFile);
    if (quotaCheck && !quotaCheck.canImport) {
      setError(quotaCheck.message || "Ce fichier dépasse la limite d'annonces de votre abonnement.");
      setUploadErrors([]);
      setIsLoading(false);
      setUploadProgress(0);
      return;
    }

    setUploadProgress(30);

    try {
      if (imageFiles.length > 0) {
        setImageUploadCount({ done: 0, total: imageFiles.length });
        const imageResult = await uploadSupplierImages(imageFiles, {
          alreadyUploaded: uploadedImageKeysRef.current,
          onProgress: (done, total) => {
            setImageUploadCount({ done, total });
            setUploadProgress(30 + Math.round((done / Math.max(total, 1)) * 50));
          },
        });
        if (!imageResult.ok) {
          setError(
            `${imageResult.message} — ${imageResult.uploaded} / ${imageFiles.length} images envoyées. Cliquez à nouveau sur « Importer » pour reprendre l'envoi là où il s'est arrêté.`
          );
          setUploadErrors([]);
          return;
        }
      }

      const API_BASE_URL = getApiUrl();
      const endpoint =
        excelImportType === "machine"
          ? `${API_BASE_URL}/machines/upload-excel`
          : excelImportType === "service"
            ? `${API_BASE_URL}/services/upload-excel`
            : `${API_BASE_URL}/products/upload-excel`;
      const itemLabel =
        excelImportType === "machine"
          ? "machine(s)"
          : excelImportType === "service"
            ? "service(s)"
            : "produit(s)";

      const formDataUpload = new FormData();
      formDataUpload.append("excelFile", excelFile);
      formDataUpload.append("id_catgory", excelCategoryId);
      if (excelSousCategoryId) {
        formDataUpload.append("id_sous_catgory", excelSousCategoryId);
      }
      if (excelImportType === "product" && excelTypeLabo) {
        formDataUpload.append("type_labo", excelTypeLabo);
      }

      pdfFiles.forEach((pdfFile) => {
        formDataUpload.append("ficheTechniques", pdfFile);
      });

      setUploadProgress(imageFiles.length > 0 ? 85 : 60);

      const response = await apiFetch(endpoint, {
        method: "POST",
        body: formDataUpload,
      });

      const result = await response.json();
      setUploadProgress(100);

      if (!response.ok) {
        if (result.errors && Array.isArray(result.errors) && result.errors.length > 0) {
          setUploadErrors(result.errors);
          setError(result.message || "Erreur lors de l'upload du fichier");
        } else if (result.errorDetails && Array.isArray(result.errorDetails)) {
          setUploadErrors(result.errorDetails);
          setError(result.message || "Erreur lors de l'upload du fichier");
        } else {
          let errorMessage = result.message || "Erreur lors de l'upload du fichier";
          if (result.foundColumns) {
            errorMessage += `\n\nColonnes trouvées: ${result.foundColumns.join(", ")}`;
          }
          setError(errorMessage);
          setUploadErrors([]);
        }
        return;
      }

      if (result.success) {
        const created = Number(result.data?.created ?? result.data?.imported ?? 0);
        const updated = Number(result.data?.updated ?? 0);
        setSuccess(
          updated > 0
            ? `Importation réussie ! ${created} créé(s), ${updated} mis à jour (même nom) sur ${result.data.total}`
            : `Importation réussie ! ${result.data.imported} ${itemLabel} importé(s) sur ${result.data.total}`
        );
        setExcelFile(null);
        setImageFiles([]);
        uploadedImageKeysRef.current.clear();
        setPdfFiles([]);
        const fileInput = document.getElementById("excelFile") as HTMLInputElement;
        if (fileInput) fileInput.value = "";
        const imagesInput = document.getElementById("productImages") as HTMLInputElement;
        if (imagesInput) imagesInput.value = "";
        const pdfsInput = document.getElementById("excelFichePdfs") as HTMLInputElement;
        if (pdfsInput) pdfsInput.value = "";

        if (result.errorDetails && result.errorDetails.length > 0) {
          setUploadErrors(result.errorDetails);
        } else {
          setUploadErrors([]);
        }
        void loadXlsHistory();
        void refreshListingQuota();
      } else {
        setError(result.message || "Erreur lors de l'upload du fichier");
        setUploadErrors(result.errors || result.errorDetails || []);
      }
    } catch (err) {
      setError("Une erreur est survenue. Veuillez réessayer.");
      setUploadErrors([]);
      console.error("Upload Excel error:", err);
    } finally {
      setIsLoading(false);
      setUploadProgress(0);
      setImageUploadCount(null);
    }
  };

  const quotaBlocked = listingQuota !== null && !listingQuota.canAdd;
  const excelQuotaRefused = currentExcelQuotaCheck !== null && !currentExcelQuotaCheck.canImport;

  const renderListingQuotaBanner = () => {
    if (!listingQuota) return null;
    const { quota, message } = listingQuota;

    if (!quota.hasActiveSubscription) {
      return (
        <div className="p-5 bg-red-50 border-l-4 border-red-500 rounded-xl shadow flex items-start gap-4">
          <AlertCircle className="w-6 h-6 text-red-600 shrink-0" />
            <div>
            <p className="font-semibold text-red-900 mb-1">Aucun abonnement actif</p>
            <p className="text-sm text-red-700">
              {message ||
                "Vous devez avoir un abonnement actif pour ajouter des produits, machines ou services."}
              </p>
            </div>
          </div>
      );
    }

    if (quota.max === null) {
      return (
        <div className="p-4 bg-gray-50 border border-gray-200 rounded-xl flex items-center gap-3 text-sm text-gray-700">
          <Layers className="w-5 h-5 text-gray-500 shrink-0" />
          <span>
            Annonces publiées : <strong>{quota.used}</strong> (produits, machines et services) —
            aucune limite définie pour votre abonnement « {quota.subscriptionType} ».
          </span>
              </div>
      );
    }

    const remaining = quota.remaining ?? 0;
    const percent = quota.max > 0 ? Math.min(100, Math.round((quota.used / quota.max) * 100)) : 100;
    const tone = remaining <= 0 ? "red" : percent >= 80 ? "amber" : "green";
    const toneClasses = {
      red: { box: "bg-red-50 border-red-300", text: "text-red-800", bar: "bg-red-500" },
      amber: { box: "bg-amber-50 border-amber-300", text: "text-amber-800", bar: "bg-amber-500" },
      green: { box: "bg-green-50 border-green-300", text: "text-green-800", bar: "bg-green-500" },
    }[tone];

    return (
      <div className={`p-5 border-2 rounded-xl shadow-sm ${toneClasses.box}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <p className={`font-semibold flex items-center gap-2 ${toneClasses.text}`}>
            <Layers className="w-5 h-5" />
            Annonces : {quota.used} / {quota.max}
            <span className="text-xs font-normal">(produits, machines et services)</span>
          </p>
          <p className={`text-sm font-semibold ${toneClasses.text}`}>
            {remaining > 0
              ? `Il vous reste ${remaining} annonce(s)`
              : "Limite atteinte"}{" "}
            <span className="font-normal">— abonnement « {quota.subscriptionType} »</span>
          </p>
            </div>
        <div className="w-full bg-white/70 rounded-full h-2.5 overflow-hidden">
          <div className={`h-2.5 rounded-full ${toneClasses.bar}`} style={{ width: `${percent}%` }} />
              </div>
        {remaining <= 0 && message && (
          <p className="mt-3 text-sm text-red-700">{message}</p>
        )}
            </div>
    );
  };

  const goToSection = (tab: "single" | "excel" | "history") => {
    setError(null);
    setSuccess(null);
    if (tab === "single") {
      setActiveTab("single");
      resetSingleForm();
      setSingleType(servicesOnly ? "service" : null);
    } else if (tab === "excel") {
      setActiveTab("excel");
      resetExcelImportState();
      setExcelImportType(servicesOnly ? "service" : null);
    } else {
      setActiveTab("history");
      void loadXlsHistory();
    }
    requestAnimationFrame(() => {
      contentSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const navCards: Array<{
    id: "single" | "excel" | "history";
    title: string;
    subtitle: string;
    icon: typeof Plus;
    accent: string;
    iconBg: string;
    activeRing: string;
    delay: string;
    badge?: string;
  }> = [
    {
      id: "single",
      title: "Ajout un par un",
      subtitle: "Formulaire guidé",
      icon: Plus,
      accent: "from-green-500 to-green-600",
      iconBg: "bg-green-400/25",
      activeRing: "ring-green-400/70",
      delay: "animation-delay-200",
    },
    {
      id: "excel",
      title: "Import XLS",
      subtitle: "Import en masse",
      icon: FileSpreadsheet,
      accent: "from-green-500 to-emerald-600",
      iconBg: "bg-green-400/25",
      activeRing: "ring-green-400/70",
      delay: "animation-delay-300",
    },
    {
      id: "history",
      title: "Historique XLS",
      subtitle: "Vos imports",
      icon: History,
      accent: "from-slate-600 to-slate-800",
      iconBg: "bg-white/20",
      activeRing: "ring-slate-300/80",
      delay: "animation-delay-400",
      badge:
        xlsHistory.length > 0
          ? `${xlsHistory.length}`
          : undefined,
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header — compact modern action cards */}
      <div className="relative bg-gradient-to-br from-green-700 via-green-600 to-emerald-700 rounded-2xl p-4 sm:p-5 shadow-lg overflow-hidden">
        <div className="absolute -top-16 -right-10 w-40 h-40 rounded-full bg-white/10 blur-2xl pointer-events-none animate-pulse-glow" />
        <div className="absolute -bottom-12 -left-8 w-32 h-32 rounded-full bg-green-300/20 blur-2xl pointer-events-none animate-pulse-glow" style={{ animationDelay: "1s" }} />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(255,255,255,0.1),transparent_50%)] pointer-events-none" />

        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-3.5 animate-fade-in-up">
            <div className="w-10 h-10 bg-white/15 backdrop-blur-md rounded-xl flex items-center justify-center border border-white/20 shadow-md">
              <Package className="w-5 h-5 text-white" />
              </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight truncate">
                Ajouter au catalogue
              </h1>
              <p className="text-green-50/85 text-xs sm:text-sm">
                Choisissez une méthode
              </p>
        </div>
      </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-2.5">
            {navCards.map((card) => {
              const Icon = card.icon;
              const isActive = activeTab === card.id;
              return (
          <button
                  key={card.id}
                  type="button"
                  onClick={() => goToSection(card.id)}
                  className={`group relative text-left rounded-xl px-3 py-2.5 sm:px-3.5 sm:py-3 border overflow-hidden animate-scale-in ${card.delay} transition-all duration-300 ease-out will-change-transform ${
                    isActive
                      ? `bg-white text-gray-900 shadow-lg ring-2 ${card.activeRing} -translate-y-0.5`
                      : "bg-white/10 backdrop-blur-md border-white/20 text-white hover:bg-white/20 hover:border-white/40 hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98]"
                  }`}
                >
                  {/* shimmer on hover */}
                  <span
                    className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-full"
                    aria-hidden
                  />
                  <div className="relative flex items-center gap-2.5">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-all duration-300 ${
                        isActive
                          ? `bg-gradient-to-br ${card.accent} text-white shadow-sm scale-105`
                          : `${card.iconBg} text-white group-hover:scale-110`
                      }`}
                    >
                      <Icon className="w-4 h-4" />
            </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p
                          className={`text-sm font-bold truncate ${
                            isActive ? "text-gray-900" : "text-white"
                          }`}
                        >
                          {card.title}
                        </p>
                        {card.badge ? (
                          <span
                            className={`inline-flex h-4.5 min-w-[1.15rem] items-center justify-center rounded-full px-1.5 text-[10px] font-bold leading-none ${
                              isActive
                                ? "bg-slate-100 text-slate-700"
                                : "bg-white/20 text-white"
                            }`}
                          >
                            {card.badge}
                          </span>
                        ) : null}
            </div>
                      <p
                        className={`text-[11px] leading-tight truncate ${
                          isActive ? "text-gray-500" : "text-white/70"
                        }`}
                      >
                        {card.subtitle}
                      </p>
                    </div>
                    <ArrowRight
                      className={`w-3.5 h-3.5 shrink-0 transition-all duration-300 ${
                        isActive
                          ? "text-green-600 translate-x-0.5"
                          : "text-white/45 group-hover:text-white group-hover:translate-x-1"
                      }`}
                    />
                  </div>
          </button>
              );
            })}
          </div>
        </div>
      </div>

      {renderListingQuotaBanner()}

      <div ref={contentSectionRef} className="space-y-6 scroll-mt-6">
      {/* Messages - Enhanced Design */}
      {success && (
        <div className="p-5 bg-gradient-to-r from-green-50 to-emerald-50 border-l-4 border-green-500 rounded-xl shadow-lg flex items-start gap-4 animate-fade-in-up">
          <div className="p-2 bg-green-100 rounded-lg">
            <CheckCircle className="w-6 h-6 text-green-600" />
          </div>
          <div className="flex-1">
            <p className="font-semibold text-green-900 mb-1">Succès !</p>
            <p className="text-sm text-green-700 whitespace-pre-line">{success}</p>
          </div>
        </div>
      )}

      {error && (
        <div className="p-5 bg-gradient-to-r from-red-50 to-pink-50 border-l-4 border-red-500 rounded-xl shadow-lg flex items-start gap-4 animate-fade-in-up">
          <div className="p-2 bg-red-100 rounded-lg">
            <AlertCircle className="w-6 h-6 text-red-600" />
          </div>
          <div className="flex-1">
            <p className="font-semibold text-red-900 mb-1">Erreur</p>
            <p className="text-sm text-red-700 whitespace-pre-line">{error}</p>
          </div>
        </div>
      )}

      {/* Single Product Form */}
      {activeTab === "single" && (
        <div className="bg-white rounded-2xl shadow-xl border border-gray-200 overflow-hidden">
          <div className="bg-gradient-to-r from-green-50 to-emerald-50 border-b border-gray-200 px-6 sm:px-8 py-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-gradient-to-br from-green-700 to-emerald-800 rounded-xl flex items-center justify-center shadow-lg">
                <Plus className="w-6 h-6 text-white" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-gray-900">Ajout un par un</h2>
                <p className="text-sm text-gray-600">
                  {servicesOnly
                    ? "Compte services — ajout de services uniquement"
                    : singleType
                      ? singleType === "machine"
                        ? "Machine — champs de la catégorie"
                        : singleType === "service"
                          ? "Service — champs de la catégorie"
                          : "Produit — champs de la catégorie"
                      : "Choisissez le type : Produit, Machine ou Service"}
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 sm:p-8">
            {servicesOnly === null && !singleType && (
              <div className="rounded-2xl border border-gray-200 bg-gray-50 px-6 py-10 text-center text-sm text-gray-600">
                Vérification de votre accès catalogue…
              </div>
            )}

            {!singleType && servicesOnly === false && (
              <div className="grid gap-4 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => {
                    resetSingleForm();
                    setSingleType("product");
                    setError(null);
                    setSuccess(null);
                  }}
                  className="p-6 rounded-2xl border-2 border-green-200 bg-gradient-to-br from-green-50 to-emerald-50 hover:border-green-500 hover:shadow-lg transition-all text-left group"
                >
                  <div className="w-12 h-12 bg-green-600 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                    <Package className="w-6 h-6 text-white" />
                  </div>
                  <h3 className="font-bold text-gray-900 text-lg mb-1">Produit</h3>
                  <p className="text-sm text-gray-600">Réactifs, consommables, etc.</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    resetSingleForm();
                    setSingleType("machine");
                    setError(null);
                    setSuccess(null);
                  }}
                  className="p-6 rounded-2xl border-2 border-green-200 bg-gradient-to-br from-green-50 to-emerald-50 hover:border-green-500 hover:shadow-lg transition-all text-left group"
                >
                  <div className="w-12 h-12 bg-green-600 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                    <Cpu className="w-6 h-6 text-white" />
                  </div>
                  <h3 className="font-bold text-gray-900 text-lg mb-1">Machine</h3>
                  <p className="text-sm text-gray-600">Automates de biologie médicale</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    resetSingleForm();
                    setSingleType("service");
                    setError(null);
                    setSuccess(null);
                  }}
                  className="p-6 rounded-2xl border-2 border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50 hover:border-amber-500 hover:shadow-lg transition-all text-left group"
                >
                  <div className="w-12 h-12 bg-amber-600 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                    <Wrench className="w-6 h-6 text-white" />
                  </div>
                  <h3 className="font-bold text-gray-900 text-lg mb-1">Services</h3>
                  <p className="text-sm text-gray-600">Services divers</p>
                </button>
              </div>
            )}

            {singleType && (
              <div className="space-y-6">
                {!(
                  servicesOnly &&
                  !singleCategoryId &&
                  !(singleNeedsTypeLabo && singleTypeLabo)
                ) && (
                  <button
                    type="button"
                    onClick={handleSingleBack}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-gray-600 hover:text-gray-900"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    {showSingleFields && hasSingleSousCategories
                      ? "Retour aux sous-catégories"
                      : singleCategoryId
                        ? "Retour aux catégories"
                        : singleNeedsTypeLabo && singleTypeLabo
                          ? "Retour au type de laboratoire"
                          : "Retour aux options"}
                  </button>
                )}

                {singleNeedsTypeLabo && !singleTypeLabo && (
                  <div>
                    <h3 className="text-lg font-bold text-gray-900 mb-1">
                      Type de laboratoire
                    </h3>
                    <p className="text-sm text-gray-600 mb-4">
                      Ce produit est conçu pour quel type de laboratoire ?
                    </p>
                    <div className="grid sm:grid-cols-2 gap-4">
                      {LABO_TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setSingleTypeLabo(opt.value);
                            setError(null);
                          }}
                          className="text-left p-5 rounded-2xl border-2 border-green-200 bg-gradient-to-br from-green-50 to-emerald-50 hover:border-green-500 hover:shadow-md transition-all"
                        >
                          <p className="font-bold text-gray-900">{opt.label}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {showSingleCategoryStep && !singleCategoryId && (
                  <div>
                    {singleTypeLabo && (
                      <div className="mb-4 p-3 rounded-xl bg-green-50 border border-green-200 text-sm text-green-900">
                        Destiné à :{" "}
                        <strong>
                          {LABO_TYPE_OPTIONS.find((o) => o.value === singleTypeLabo)?.label ||
                            singleTypeLabo}
                        </strong>
                      </div>
                    )}
                    <h3 className="text-lg font-bold text-gray-900 mb-1">
                      Catégories{" "}
                      {singleType === "machine"
                        ? "Machine"
                        : singleType === "service"
                          ? "Services"
                          : "Produit"}
                    </h3>
                    <p className="text-sm text-gray-600 mb-4">
                      Choisissez une catégorie (type{" "}
                      <span className="font-semibold">{singleCategoryKind}</span>)
                    </p>
                    {isLoadingCategories ? (
                      <div className="flex items-center justify-center py-10 text-gray-500 gap-2">
                        <Loader2 className="w-5 h-5 animate-spin" />
                        Chargement des catégories...
                      </div>
                    ) : singleFilteredCategories.length === 0 ? (
                      <div className="p-8 text-center border-2 border-dashed border-gray-200 rounded-2xl bg-gray-50">
                        <Package className="w-10 h-10 text-gray-400 mx-auto mb-2" />
                        <p className="text-sm text-gray-500">
                          Aucune catégorie de type {singleCategoryKind} pour le moment.
                        </p>
                      </div>
                    ) : (
                      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {singleFilteredCategories.map((cat) => {
                          const imageUrl = getMediaUrl(cat.image);
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => handlePickSingleCategory(cat.id)}
                              className="text-left rounded-2xl border-2 border-gray-200 overflow-hidden transition-all hover:border-green-400 hover:shadow-md"
                            >
                              <div className="h-28 bg-gray-100">
                                {imageUrl ? (
                                  <img
                                    src={imageUrl}
                                    alt={cat.name_catgory}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <Package className="w-8 h-8 text-gray-300" />
                                  </div>
                                )}
                              </div>
                              <div className="p-3">
                                <p className="font-semibold text-gray-900 truncate">
                                  {cat.name_catgory}
                                </p>
                                <p className="text-xs text-gray-500 mt-1 line-clamp-2">{cat.des}</p>
                                <p className="text-xs text-green-600 mt-2">
                                  {cat.sousCategories?.length || 0} sous-catégorie(s)
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {showSingleCategoryStep &&
                  selectedSingleCategory &&
                  hasSingleSousCategories &&
                  !singleSousCategoryId && (
                  <div>
                    <div className="mb-4 p-3 rounded-xl bg-green-50 border border-green-200 text-sm text-green-800">
                      Catégorie : <strong>{selectedSingleCategory.name_catgory}</strong>
                    </div>
                    <h3 className="text-lg font-bold text-gray-900 mb-1">Sous-catégories</h3>
                    <p className="text-sm text-gray-600 mb-4">
                      Choisissez une sous-catégorie pour continuer
                    </p>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {singleSousCategories.map((sc) => {
                        const imageUrl = getMediaUrl(sc.image);
                        return (
                          <button
                            key={sc.id}
                            type="button"
                            onClick={() => handlePickSingleSousCategory(sc.id)}
                            className="text-left rounded-2xl border-2 border-gray-200 overflow-hidden transition-all hover:border-green-400 hover:shadow-md"
                          >
                            <div className="h-24 bg-gray-100">
                              {imageUrl ? (
                                <img
                                  src={imageUrl}
                                  alt={sc.name_sou_catgory}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center">
                                  <Layers className="w-8 h-8 text-gray-300" />
                                </div>
                              )}
                            </div>
                            <div className="p-3">
                              <p className="font-semibold text-gray-900 truncate">
                                {sc.name_sou_catgory}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {showSingleFields && selectedSingleCategory && (
                  <form onSubmit={handleSingleSubmit} className="space-y-6">
                    <div className="p-3 rounded-xl bg-green-50 border border-green-200 text-sm text-green-800 space-y-1">
                      <p>
                        Type :{" "}
                        <strong>
                          {singleType === "machine"
                            ? "Machine"
                            : singleType === "service"
                              ? "Service"
                              : "Produit"}
                        </strong>
                      </p>
                      {singleType === "product" && singleTypeLabo && (
                        <p>
                          Destiné à :{" "}
                          <strong>
                            {LABO_TYPE_OPTIONS.find((o) => o.value === singleTypeLabo)?.label ||
                              singleTypeLabo}
                          </strong>
                        </p>
                      )}
                      <p>
                        Catégorie : <strong>{selectedSingleCategory.name_catgory}</strong>
                      </p>
                      {selectedSingleSousCategory && (
                        <p>
                          Sous-catégorie :{" "}
                          <strong>{selectedSingleSousCategory.name_sou_catgory}</strong>
                        </p>
                      )}
                      {!hasSingleSousCategories && (
                        <p className="text-xs text-green-700">
                          Aucune sous-catégorie — le champ « Sous catégorie » restera vide.
                        </p>
                      )}
                    </div>

                    {singleType === "product" && (
                      <div>
                        <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-2">
                          <FileText className="w-4 h-4 text-green-600" />
                          <span>Type de laboratoire</span>
                          <span className="text-red-500">*</span>
                        </label>
                        <p className="text-xs text-gray-500 mb-2">
                          Laboratoire pour lequel ce produit est conçu
                        </p>
                        <select
                          required
                          value={singleTypeLabo}
                          onChange={(e) =>
                            setSingleTypeLabo(e.target.value as LaboTypeValue | "")
                          }
                          className="w-full px-4 py-3 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all bg-gray-50 focus:bg-white"
                        >
                          <option value="" disabled>
                            Sélectionnez un type de laboratoire
                          </option>
                          {LABO_TYPE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="grid md:grid-cols-2 gap-5">
                      {singleEditableFields.map((field) => (
                        <div
                          key={field.label}
                          className={
                            field.label === "Désignation" || field.label === "Assistance technique"
                              ? "md:col-span-2"
                              : ""
                          }
                        >
                          <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-2">
                            <FileText className="w-4 h-4 text-green-600" />
                            <span>{field.label}</span>
                            {field.required && <span className="text-red-500">*</span>}
                          </label>
                          {field.desc && (
                          <p className="text-xs text-gray-500 mb-2">{field.desc}</p>
                          )}
                          <input
                            type={field.inputType === "number" ? "number" : "text"}
                            step={field.inputType === "number" ? "any" : undefined}
                            required={!!field.required}
                            value={fieldValues[field.label] || ""}
                            onChange={(e) => handleFieldChange(field.label, e.target.value)}
                            className="w-full px-4 py-3 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all bg-gray-50 focus:bg-white"
                            placeholder={field.desc || field.label}
                          />
                        </div>
                      ))}
                    </div>

                    <div>
                      <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
                        <ImageIcon className="w-4 h-4 text-green-600" />
                        <span>Images</span>
                        <span className="text-xs text-gray-500">(jusqu&apos;à 10)</span>
                      </label>
                      <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-gray-300 rounded-xl cursor-pointer bg-gray-50 hover:bg-gray-100 transition-colors group">
                        <ImageIcon className="w-8 h-8 mb-2 text-gray-400 group-hover:text-green-600" />
                        <p className="text-sm text-gray-600">
                          <span className="font-semibold">Cliquez pour ajouter</span> des images
                        </p>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={handleSingleImageChange}
                          className="hidden"
                        />
                      </label>
                      {singleImages.length > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 mt-3">
                          {singleImages.map((image, index) => (
                            <div key={`${image.name}-${index}`} className="relative group">
                              <img
                                src={URL.createObjectURL(image)}
                                alt={`Preview ${index + 1}`}
                                className="w-full h-28 object-cover rounded-xl border-2 border-gray-200"
                              />
                              <button
                                type="button"
                                onClick={() => removeSingleImage(index)}
                                className="absolute top-2 right-2 p-1.5 bg-red-500 text-white rounded-lg opacity-0 group-hover:opacity-100 transition-opacity"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {showFicheUpload && (
                      <div>
                        <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
                          <FileText className="w-4 h-4 text-green-600" />
                          <span>Fiche Technique (PDF)</span>
                        </label>
                        {fichePdf ? (
                          <div className="flex items-center justify-between p-4 bg-green-50 border-2 border-green-200 rounded-xl">
                            <div className="flex items-center gap-3">
                              <div className="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center">
                                <FileText className="w-6 h-6 text-green-600" />
                              </div>
                              <div>
                                <p className="text-sm font-medium text-gray-900">{fichePdf.name}</p>
                                <p className="text-xs text-gray-500">
                                  {(fichePdf.size / 1024).toFixed(1)} KB
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setFichePdf(null)}
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </div>
                        ) : (
                          <label className="flex flex-col items-center justify-center w-full h-28 border-2 border-dashed border-gray-300 rounded-xl cursor-pointer bg-gray-50 hover:bg-gray-100 transition-colors">
                            <Upload className="w-8 h-8 mb-2 text-gray-400" />
                            <p className="text-sm text-gray-600 font-semibold">
                              Téléverser le PDF de la fiche technique
                            </p>
                            <p className="text-xs text-gray-500 mt-1">PDF uniquement — max 20MB</p>
                            <input
                              type="file"
                              accept="application/pdf,.pdf"
                              onChange={handleFichePdfChange}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    )}

                    <div className="flex gap-4 pt-6 border-t border-gray-200">
                      <button
                        type="submit"
                        disabled={isLoading || quotaBlocked}
                        className="flex-1 px-8 py-4 bg-gradient-to-r from-green-700 to-emerald-800 text-white rounded-xl font-bold text-lg hover:from-green-800 hover:to-emerald-900 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-3"
                      >
                        {isLoading ? (
                          <>
                            <Loader2 className="w-6 h-6 animate-spin" />
                            <span>Création en cours...</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-6 h-6" />
                            <span>
                              Créer{" "}
                              {singleType === "machine"
                                ? "la machine"
                                : singleType === "service"
                                  ? "le service"
                                  : "le produit"}
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Excel Upload Form */}
      {activeTab === "excel" && (
        <div className="bg-white rounded-2xl shadow-xl border border-gray-200 overflow-hidden">
          <div className="bg-gradient-to-r from-green-50 to-emerald-50 border-b border-gray-200 px-6 sm:px-8 py-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-gradient-to-br from-green-700 to-emerald-800 rounded-xl flex items-center justify-center shadow-lg">
                <FileSpreadsheet className="w-6 h-6 text-white" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-gray-900">Importation Excel</h2>
                <p className="text-sm text-gray-600">
                  {servicesOnly
                    ? "Compte services — import Excel de services uniquement"
                    : excelImportType
                      ? excelImportType === "machine"
                        ? "Import Automates de biologie médicale"
                        : excelImportType === "service"
                          ? "Import Services divers"
                          : "Import Produits"
                      : "Choisissez le type d'import"}
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 sm:p-8">
            {servicesOnly === null && !excelImportType && (
              <div className="rounded-2xl border border-gray-200 bg-gray-50 px-6 py-10 text-center text-sm text-gray-600">
                Vérification de votre accès catalogue…
              </div>
            )}

            {!excelImportType && servicesOnly === false && (
              <div className="grid gap-4 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => {
                    resetExcelImportState();
                    setExcelImportType("machine");
                  }}
                  className="p-6 rounded-2xl border-2 border-green-200 bg-gradient-to-br from-green-50 to-emerald-50 hover:border-green-500 hover:shadow-lg transition-all text-left group"
                >
                  <div className="w-12 h-12 bg-green-600 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                    <Cpu className="w-6 h-6 text-white" />
                  </div>
                  <h3 className="font-bold text-gray-900 text-lg mb-1">Machine</h3>
                  <p className="text-sm text-gray-600">
                    Automates de biologie médicale
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    resetExcelImportState();
                    setExcelImportType("service");
                  }}
                  className="p-6 rounded-2xl border-2 border-green-200 bg-gradient-to-br from-green-50 to-emerald-50 hover:border-green-500 hover:shadow-lg transition-all text-left group"
                >
                  <div className="w-12 h-12 bg-green-600 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                    <Wrench className="w-6 h-6 text-white" />
                  </div>
                  <h3 className="font-bold text-gray-900 text-lg mb-1">Services</h3>
                  <p className="text-sm text-gray-600">Services divers</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    resetExcelImportState();
                    setExcelImportType("product");
                  }}
                  className="p-6 rounded-2xl border-2 border-gray-200 bg-gradient-to-br from-gray-50 to-slate-50 hover:border-gray-400 hover:shadow-lg transition-all text-left group"
                >
                  <div className="w-12 h-12 bg-gray-600 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                    <Package className="w-6 h-6 text-white" />
                  </div>
                  <h3 className="font-bold text-gray-900 text-lg mb-1">Produit</h3>
                  <p className="text-sm text-gray-600">Réactifs, consommables, etc.</p>
                </button>
              </div>
            )}

            {excelImportType && (
              <div className="space-y-6">
                {!(
                  servicesOnly &&
                  !excelCategoryId &&
                  !(excelNeedsTypeLabo && excelTypeLabo)
                ) && (
                  <button
                    type="button"
                    onClick={handleExcelBack}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-gray-600 hover:text-gray-900"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    {showExcelUploadSection && hasExcelSousCategories
                      ? "Retour aux sous-catégories"
                      : excelCategoryId
                        ? "Retour aux catégories"
                        : excelNeedsTypeLabo && excelTypeLabo
                          ? "Retour au type de laboratoire"
                          : "Retour aux options"}
                  </button>
                )}

                {excelNeedsTypeLabo && !excelTypeLabo && (
                  <div>
                    <h3 className="text-lg font-bold text-gray-900 mb-1">
                      Type de laboratoire
                    </h3>
                    <p className="text-sm text-gray-600 mb-4">
                      Ces produits sont conçus pour quel type de laboratoire ?
                    </p>
                    <div className="grid sm:grid-cols-2 gap-4">
                      {LABO_TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setExcelTypeLabo(opt.value);
                            setError(null);
                          }}
                          className="text-left p-5 rounded-2xl border-2 border-green-200 bg-gradient-to-br from-green-50 to-emerald-50 hover:border-green-500 hover:shadow-md transition-all"
                        >
                          <p className="font-bold text-gray-900">{opt.label}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Step: pick category */}
                {showExcelCategoryStep && !excelCategoryId && (
                  <div>
                    {excelTypeLabo && (
                      <div className="mb-4 p-3 rounded-xl bg-green-50 border border-green-200 text-sm text-green-900">
                        Destiné à :{" "}
                        <strong>
                          {LABO_TYPE_OPTIONS.find((o) => o.value === excelTypeLabo)?.label ||
                            excelTypeLabo}
                        </strong>
                      </div>
                    )}
                    <h3 className="text-lg font-bold text-gray-900 mb-1">
                      {excelImportType === "machine"
                        ? "Catégories Machine"
                        : excelImportType === "service"
                          ? "Catégories Services"
                          : "Catégories Produit"}
                    </h3>
                    <p className="text-sm text-gray-600 mb-4">
                      Choisissez une catégorie (
                      <span className="font-semibold">
                        type {excelCategoryType}
                      </span>
                      )
                    </p>
                    {isLoadingCategories ? (
                      <div className="flex items-center justify-center py-10 text-gray-500 gap-2">
                        <Loader2 className="w-5 h-5 animate-spin" />
                        Chargement des catégories...
                      </div>
                    ) : excelFilteredCategories.length === 0 ? (
                      <div className="p-8 text-center border-2 border-dashed border-gray-200 rounded-2xl bg-gray-50">
                        <Package className="w-10 h-10 text-gray-400 mx-auto mb-2" />
                        <p className="text-sm text-gray-500">
                          Aucune catégorie de type {excelCategoryType} pour le moment.
                        </p>
                      </div>
                    ) : (
                      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {excelFilteredCategories.map((cat) => {
                          const imageUrl = getMediaUrl(cat.image);
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => handlePickExcelCategory(cat.id)}
                              className="text-left rounded-2xl border-2 border-gray-200 overflow-hidden transition-all hover:border-green-400 hover:shadow-md"
                            >
                              <div className="h-28 bg-gray-100">
                                {imageUrl ? (
                                  <img src={imageUrl} alt={cat.name_catgory} className="w-full h-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <Package className="w-8 h-8 text-gray-300" />
                                  </div>
                                )}
                              </div>
                              <div className="p-3">
                                <p className="font-semibold text-gray-900 truncate">{cat.name_catgory}</p>
                                <p className="text-xs text-gray-500 mt-1 line-clamp-2">{cat.des}</p>
                                <p className="text-xs text-green-600 mt-2">
                                  {cat.sousCategories?.length || 0} sous-catégorie(s)
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Step 2: pick sous-category if any */}
                {showExcelCategoryStep &&
                  selectedExcelCategory &&
                  hasExcelSousCategories &&
                  !excelSousCategoryId && (
                  <div>
                    <div className="mb-4 p-3 rounded-xl bg-green-50 border border-green-200 text-sm text-green-800">
                      Catégorie : <strong>{selectedExcelCategory.name_catgory}</strong>
                    </div>
                    <h3 className="text-lg font-bold text-gray-900 mb-1">Sous-catégories</h3>
                    <p className="text-sm text-gray-600 mb-4">
                      Choisissez une sous-catégorie pour continuer
                    </p>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {excelSousCategories.map((sc) => {
                        const imageUrl = getMediaUrl(sc.image);
                        return (
                          <button
                            key={sc.id}
                            type="button"
                            onClick={() => handlePickExcelSousCategory(sc.id)}
                            className="text-left rounded-2xl border-2 border-gray-200 overflow-hidden transition-all hover:border-green-400 hover:shadow-md"
                          >
                            <div className="h-24 bg-gray-100">
                              {imageUrl ? (
                                <img src={imageUrl} alt={sc.name_sou_catgory} className="w-full h-full object-cover" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center">
                                  <Layers className="w-8 h-8 text-gray-300" />
                                </div>
                              )}
                            </div>
                            <div className="p-3">
                              <p className="font-semibold text-gray-900 truncate">{sc.name_sou_catgory}</p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Step 3: XLS download + columns + upload */}
                {showExcelUploadSection && selectedExcelCategory && (
                  <>
                    <div className="p-3 rounded-xl bg-green-50 border border-green-200 text-sm text-green-800 space-y-1">
                      {excelTypeLabo && (
                        <p>
                          Destiné à :{" "}
                          <strong>
                            {LABO_TYPE_OPTIONS.find((o) => o.value === excelTypeLabo)?.label ||
                              excelTypeLabo}
                          </strong>
                        </p>
                      )}
                      <p>
                        Catégorie : <strong>{selectedExcelCategory.name_catgory}</strong>
                      </p>
                      {selectedExcelSousCategory && (
                        <p>
                          Sous-catégorie : <strong>{selectedExcelSousCategory.name_sou_catgory}</strong>
                        </p>
                      )}
                      {!hasExcelSousCategories && (
                        <p className="text-green-700 text-xs">
                          Aucune sous-catégorie — la colonne « Sous catégorie » restera vide dans le XLS.
                        </p>
                      )}
                      {hasExcelSousCategories && selectedExcelSousCategory && (
                        <p className="text-green-700 text-xs">
                          Catégorie et sous-catégorie seront remplies automatiquement à l&apos;import.
                        </p>
                      )}
                    </div>

                    <div className="p-5 bg-gradient-to-br from-green-50 via-emerald-50 to-green-50 border-2 border-green-200 rounded-2xl shadow-sm">
                      <div className="flex items-start gap-3 mb-4">
                        <div className="p-2 bg-green-100 rounded-lg">
                          <FileText className="w-5 h-5 text-green-600" />
                        </div>
                        <div className="flex-1">
                          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                            <div>
                              <h3 className="font-bold text-green-900 mb-2 text-lg">
                                Modèle Excel — {selectedExcelCategory.name_catgory}
                              </h3>
                              <p className="text-sm text-green-700">
                                Votre fichier Excel doit contenir les colonnes suivantes :
                              </p>
                            </div>
                            {excelImportType && (
                              <button
                                type="button"
                                onClick={handleDownloadTemplate}
                                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors flex items-center gap-2 text-sm font-semibold whitespace-nowrap"
                              >
                                <FileText className="w-4 h-4" />
                                Télécharger le modèle
                              </button>
                            )}
                          </div>
                          <div className="grid sm:grid-cols-2 gap-2">
                            {excelColumnsForType.map((col, idx) => (
                              <div
                                key={col.label}
                                className="flex items-center gap-2 p-2 bg-white/60 rounded-lg border border-green-100"
                              >
                                <div className="w-6 h-6 bg-green-600 text-white rounded text-xs font-bold flex items-center justify-center flex-shrink-0">
                                  {idx + 1}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <span className="text-xs font-semibold text-green-900">{col.label}</span>
                                  {col.desc && <p className="text-xs text-green-700">{col.desc}</p>}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>

                    {excelImportType && (
                      <form onSubmit={handleExcelSubmit} className="space-y-6">
                        <div>
                          <label htmlFor="excelFile" className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
                            <FileSpreadsheet className="w-4 h-4 text-green-600" />
                            <span>Fichier Excel</span>
                            <span className="text-red-500">*</span>
                          </label>
                          {excelFile ? (
                            <div className="flex items-center justify-between p-5 bg-gradient-to-r from-green-50 to-emerald-50 border-2 border-green-300 rounded-2xl shadow-lg">
                              <div className="flex items-center gap-4">
                                <div className="w-14 h-14 bg-green-100 rounded-xl flex items-center justify-center">
                                  <FileSpreadsheet className="w-7 h-7 text-green-600" />
                                </div>
                                <div>
                                  <p className="text-sm font-bold text-gray-900 mb-1">{excelFile.name}</p>
                                  <div className="flex items-center gap-3 text-xs text-gray-600">
                                    <span>{(excelFile.size / 1024).toFixed(2)} KB</span>
                                    {isCheckingExcelQuota ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-gray-200 text-gray-700 rounded-full font-medium">
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                        Vérification du quota...
                                      </span>
                                    ) : excelQuotaRefused ? (
                                      <span className="px-2 py-0.5 bg-red-200 text-red-700 rounded-full font-medium">
                                        Import refusé
                                      </span>
                                    ) : (
                                    <span className="px-2 py-0.5 bg-green-200 text-green-700 rounded-full font-medium">
                                      Prêt à importer
                                    </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setExcelFile(null);
                                  const fileInput = document.getElementById("excelFile") as HTMLInputElement;
                                  if (fileInput) fileInput.value = "";
                                }}
                                className="p-2.5 text-red-600 hover:bg-red-50 rounded-xl transition-colors"
                              >
                                <X className="w-5 h-5" />
                              </button>
                            </div>
                          ) : (
                            <label className="flex flex-col items-center justify-center w-full h-48 border-2 border-dashed border-gray-300 rounded-2xl cursor-pointer bg-gradient-to-br from-gray-50 to-gray-100 hover:from-green-50 hover:to-emerald-50 hover:border-green-400 transition-all group">
                              <div className="flex flex-col items-center justify-center pt-5 pb-6">
                                <div className="w-20 h-20 bg-gradient-to-br from-green-100 to-emerald-100 rounded-2xl flex items-center justify-center mb-4 group-hover:scale-110 transition-all shadow-lg">
                                  <Upload className="w-10 h-10 text-green-600" />
                                </div>
                                <p className="mb-2 text-sm font-semibold text-gray-700">Cliquez pour télécharger</p>
                                <p className="text-xs text-gray-500 mb-1">ou glissez-déposez votre fichier ici</p>
                                <p className="text-xs font-medium text-green-600 bg-green-50 px-3 py-1 rounded-full mt-2">
                                  Excel (.xlsx, .xls) — MAX. 10MB
                                </p>
                              </div>
                              <input
                                type="file"
                                id="excelFile"
                                name="excelFile"
                                accept=".xlsx,.xls"
                                onChange={handleFileChange}
                                className="hidden"
                              />
                            </label>
                          )}
                          {excelFile && currentExcelQuotaCheck && !isCheckingExcelQuota && (
                            <p
                              className={`mt-3 text-sm font-medium ${
                                currentExcelQuotaCheck.canImport ? "text-green-700" : "text-red-700"
                              }`}
                            >
                              {currentExcelQuotaCheck.canImport
                                ? currentExcelQuotaCheck.quota.remaining === null
                                  ? `Ce fichier contient ${currentExcelQuotaCheck.rows} annonce(s) — aucune limite définie pour votre abonnement.`
                                  : `Ce fichier contient ${currentExcelQuotaCheck.rows} annonce(s) — il vous en reste ${currentExcelQuotaCheck.quota.remaining} sur ${currentExcelQuotaCheck.quota.max}. Après l'import : ${currentExcelQuotaCheck.quota.remaining - currentExcelQuotaCheck.rows} restante(s).`
                                : currentExcelQuotaCheck.message}
                            </p>
                          )}
                        </div>

                        <div>
                          <label htmlFor="productImages" className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
                            <ImageIcon className="w-4 h-4 text-green-600" />
                            <span>Images (optionnel)</span>
                          </label>
                          <p className="text-xs text-gray-500 mb-3">
                            Images correspondant à la colonne &quot;Image&quot; du fichier Excel
                            (ex: <code className="bg-gray-100 px-1 rounded">photo1.jpg</code>).
                            Optionnel : une ligne sans image (ou dont le fichier est introuvable) est
                            quand même importée, avec l&apos;emplacement image vide. Les images sont
                            compressées puis envoyées par petits lots avant l&apos;import.
                          </p>
                          {imageFiles.length > 0 ? (
                            <div className="p-4 bg-gradient-to-r from-green-50 to-emerald-50 border-2 border-green-300 rounded-2xl">
                              <div className="flex items-center justify-between mb-3">
                                <span className="text-sm font-semibold text-gray-900">
                                  {imageFiles.length} image(s)
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setImageFiles([]);
                                    const imagesInput = document.getElementById("productImages") as HTMLInputElement;
                                    if (imagesInput) imagesInput.value = "";
                                  }}
                                  className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2 max-h-40 overflow-y-auto">
                                {imageFiles.slice(0, MAX_EXCEL_IMAGE_PREVIEWS).map((file, idx) => (
                                  <div key={idx} className="relative group">
                                    <img
                                      src={URL.createObjectURL(file)}
                                      alt={file.name}
                                      className="w-full h-20 object-cover rounded-lg border-2 border-gray-200"
                                    />
                                  </div>
                                ))}
                                {imageFiles.length > MAX_EXCEL_IMAGE_PREVIEWS && (
                                  <div className="flex h-20 items-center justify-center rounded-lg border-2 border-dashed border-green-300 bg-white text-sm font-semibold text-green-700">
                                    +{imageFiles.length - MAX_EXCEL_IMAGE_PREVIEWS} autres
                                  </div>
                                )}
                              </div>
                            </div>
                          ) : (
                            <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-gray-300 rounded-2xl cursor-pointer bg-gray-50 hover:border-green-400 transition-all">
                              <ImageIcon className="w-8 h-8 text-green-600 mb-2" />
                              <p className="text-sm font-semibold text-gray-700">Sélectionner les images</p>
                              <input
                                type="file"
                                id="productImages"
                                name="productImages"
                                accept="image/*"
                                multiple
                                onChange={handleImagesChange}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>

                        {excelImportType && columnsHaveFicheTechnique(excelColumnsForType) && (
                          <div>
                            <label
                              htmlFor="excelFichePdfs"
                              className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3"
                            >
                              <FileText className="w-4 h-4 text-green-600" />
                              <span>Fiches techniques PDF (optionnel)</span>
                            </label>
                            <p className="text-xs text-gray-500 mb-3">
                              Si la colonne &quot;Fiche Technique&quot; de l&apos;Excel contient un nom de fichier
                              (ex: <code className="bg-gray-100 px-1 rounded">fiche_produit1.pdf</code>),
                              uploadez ici les PDF correspondants — un PDF par ligne / produit.
                              Optionnel : sans PDF (ou fichier introuvable), la ligne est importée avec
                              la fiche technique vide.
                            </p>
                            {pdfFiles.length > 0 ? (
                              <div className="p-4 bg-gradient-to-r from-green-50 to-emerald-50 border-2 border-green-300 rounded-2xl">
                                <div className="flex items-center justify-between mb-3">
                                  <span className="text-sm font-semibold text-gray-900">
                                    {pdfFiles.length} PDF(s)
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPdfFiles([]);
                                      const pdfsInput = document.getElementById(
                                        "excelFichePdfs"
                                      ) as HTMLInputElement;
                                      if (pdfsInput) pdfsInput.value = "";
                                    }}
                                    className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                </div>
                                <ul className="space-y-2 max-h-40 overflow-y-auto">
                                  {pdfFiles.map((file, idx) => (
                                    <li
                                      key={`${file.name}-${idx}`}
                                      className="flex items-center gap-2 text-sm text-gray-800 bg-white/70 rounded-lg px-3 py-2 border border-green-100"
                                    >
                                      <FileText className="w-4 h-4 text-green-600 shrink-0" />
                                      <span className="truncate font-medium">{file.name}</span>
                                      <span className="text-xs text-gray-500 shrink-0 ml-auto">
                                        {(file.size / 1024).toFixed(1)} KB
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : (
                              <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-gray-300 rounded-2xl cursor-pointer bg-gray-50 hover:border-green-400 transition-all">
                                <FileText className="w-8 h-8 text-green-600 mb-2" />
                                <p className="text-sm font-semibold text-gray-700">
                                  Sélectionner les PDF
                                </p>
                                <p className="text-xs text-gray-500 mt-1">PDF — MAX. 20MB chacun</p>
                                <input
                                  type="file"
                                  id="excelFichePdfs"
                                  name="excelFichePdfs"
                                  accept="application/pdf,.pdf"
                                  multiple
                                  onChange={handlePdfsChange}
                                  className="hidden"
                                />
                              </label>
                            )}
                          </div>
                        )}

                        {uploadErrors.length > 0 && (
                          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl">
                            <p className="text-sm font-semibold text-amber-900 mb-2">
                              Avertissements ({uploadErrors.length})
                            </p>
                            <ul className="text-xs text-amber-800 space-y-1 max-h-40 overflow-y-auto">
                              {uploadErrors.map((errMsg, idx) => (
                                <li key={idx}>• {errMsg}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {isLoading && (
                          <div className="space-y-3 p-5 bg-green-50 rounded-2xl border-2 border-green-200">
                            <div className="flex items-center justify-between text-sm font-semibold text-green-900">
                              <span className="flex items-center gap-2">
                                <Loader2 className="w-4 h-4 animate-spin" />
                                {imageUploadCount
                                  ? `Envoi des images : ${imageUploadCount.done} / ${imageUploadCount.total}`
                                  : "Importation en cours..."}
                              </span>
                              <span className="font-bold">{uploadProgress}%</span>
                            </div>
                            <div className="w-full bg-green-200 rounded-full h-3 overflow-hidden">
                              <div
                                className="bg-gradient-to-r from-green-700 to-emerald-800 h-3 rounded-full transition-all"
                                style={{ width: `${uploadProgress}%` }}
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex gap-4 pt-6 border-t border-gray-200">
                          <button
                            type="submit"
                            disabled={
                              isLoading ||
                              !excelFile ||
                              isCheckingExcelQuota ||
                              quotaBlocked ||
                              excelQuotaRefused
                            }
                            className="flex-1 px-8 py-4 bg-gradient-to-r from-green-700 to-emerald-800 text-white rounded-xl font-bold text-lg hover:from-green-800 hover:to-emerald-900 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-3"
                          >
                            {isLoading ? (
                              <>
                                <Loader2 className="w-6 h-6 animate-spin" />
                                <span>Importation en cours...</span>
                              </>
                            ) : (
                              <>
                                <FileSpreadsheet className="w-6 h-6" />
                                <span>
                                  Importer les{" "}
                                  {excelImportType === "machine"
                                    ? "machines"
                                    : excelImportType === "service"
                                      ? "services"
                                      : "produits"}
                                </span>
                              </>
                            )}
                          </button>
                        </div>
                      </form>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Historique XLS section */}
      {activeTab === "history" && (
        <div className="bg-white rounded-2xl shadow-xl border border-gray-200 overflow-hidden">
          <div className="bg-gradient-to-r from-slate-50 to-gray-100 border-b border-gray-200 px-6 sm:px-8 py-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-gradient-to-br from-slate-700 to-slate-900 rounded-xl flex items-center justify-center shadow-lg">
                <History className="w-6 h-6 text-white" />
    </div>
              <div>
                <h2 className="text-xl font-bold text-gray-900">Historique XLS</h2>
                <p className="text-sm text-gray-600">
                  {xlsHistory.length} import{xlsHistory.length > 1 ? "s" : ""} Excel —
                  produits, machines et services
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 sm:p-8">
            {isLoadingHistory ? (
              <div className="flex items-center justify-center gap-2 py-12 text-gray-500">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span className="text-sm">Chargement de l&apos;historique…</span>
              </div>
            ) : xlsHistory.length === 0 ? (
              <div className="text-center py-12">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100">
                  <FileSpreadsheet className="w-7 h-7 text-slate-400" />
                </div>
                <p className="text-gray-800 font-semibold">Aucun import Excel</p>
                <p className="text-sm text-gray-500 mt-1 max-w-md mx-auto">
                  Vos imports depuis « Import XLS » apparaîtront ici
                </p>
                <button
                  type="button"
                  onClick={() => goToSection("excel")}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-green-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-700 transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Aller à l&apos;import XLS
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {xlsHistory.map((row) => (
                  <div
                    key={row.id}
                    className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-gray-200 bg-gradient-to-r from-gray-50 to-white p-4 hover:border-green-200 hover:shadow-md transition-all"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold ${historyTypeBadge(row.type)}`}
                        >
                          {historyTypeLabel(row.type)}
                        </span>
                        <span className="text-xs text-gray-500">
                          {formatHistoryDate(row.created)}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-gray-900 truncate">
                        {row.catgory_name || "Catégorie"}
                        {row.sou_catgory_name ? ` → ${row.sou_catgory_name}` : ""}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                        <span>
                          {row.itemsCount} élément{row.itemsCount > 1 ? "s" : ""}
                        </span>
                        {(row.createdCount ?? row.itemsCount) > 0 && (
                          <span className="inline-flex items-center rounded-full bg-green-100 px-2 py-0.5 font-semibold text-green-800">
                            {row.createdCount ?? row.itemsCount} créé
                            {(row.createdCount ?? row.itemsCount) > 1 ? "s" : ""}
                          </span>
                        )}
                        {(row.updatedCount ?? 0) > 0 && (
                          <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                            {row.updatedCount} mis à jour
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void openHistoryItems(row)}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-700 transition-colors shrink-0"
                    >
                      <Eye className="w-4 h-4" />
                      Voir les{" "}
                      {row.type === "product"
                        ? "produits"
                        : row.type === "machine"
                          ? "machines"
                          : "services"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      </div>

      {mounted &&
        viewingHistory &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <div
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
              onClick={closeHistoryItems}
            />
            <div className="relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-gray-200 max-h-[85vh] flex flex-col overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-gray-200 px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span
                      className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold ${historyTypeBadge(viewingHistory.type)}`}
                    >
                      {historyTypeLabel(viewingHistory.type)}
                    </span>
                    <span className="text-xs text-gray-500">
                      {formatHistoryDate(viewingHistory.created)}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-gray-900 truncate">
                    {viewingHistory.catgory_name || "Import Excel"}
                    {viewingHistory.sou_catgory_name
                      ? ` → ${viewingHistory.sou_catgory_name}`
                      : ""}
                  </h3>
                  <p className="text-sm text-gray-500">
                    {isLoadingHistoryItems
                      ? "Chargement…"
                      : `${historyItems.length} ${
                          viewingHistory.type === "product"
                            ? "produit(s)"
                            : viewingHistory.type === "machine"
                              ? "machine(s)"
                              : "service(s)"
                        }${
                          (viewingHistory.updatedCount ?? 0) > 0
                            ? ` · ${viewingHistory.createdCount ?? 0} créé(s), ${viewingHistory.updatedCount} mis à jour`
                            : ""
                        }`}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!isLoadingHistoryItems && historyItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteAllError(null);
                        setConfirmDeleteAll(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Tout supprimer
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={closeHistoryItems}
                    className="rounded-lg p-2 hover:bg-gray-100"
                  >
                    <X className="h-5 w-5 text-gray-500" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-5">
                {isLoadingHistoryItems ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-gray-500">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span className="text-sm">Chargement des éléments…</span>
                  </div>
                ) : historyItemsError ? (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                    {historyItemsError}
                  </div>
                ) : historyItems.length === 0 ? (
                  <div className="text-center py-12 text-gray-500">
                    <Package className="w-10 h-10 mx-auto mb-3 text-gray-300" />
                    <p>Aucun élément lié à cet import</p>
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {historyItems.map((item) => {
                      const img =
                        Array.isArray(item.images) && item.images[0]
                          ? getMediaUrl(String(item.images[0]))
                          : null;
                      return (
                        <li
                          key={String(item.id)}
                          className="flex items-center gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3"
                        >
                          <div className="h-12 w-12 flex-shrink-0 overflow-hidden rounded-lg bg-gray-200">
                            {img ? (
                              <img
                                src={img}
                                alt=""
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full items-center justify-center">
                                <Package className="h-5 w-5 text-gray-400" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-semibold text-gray-900">
                                {pickItemName(item)}
                              </p>
                              {item.wasUpdated ? (
                                <span className="inline-flex shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                                  Mis à jour
                                </span>
                              ) : (
                                <span className="inline-flex shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-green-800">
                                  Nouveau
                                </span>
                              )}
                            </div>
                            {item.brand ? (
                              <p className="truncate text-xs text-gray-500">
                                {String(item.brand)}
                              </p>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                router.push(
                                  itemDetailPath(viewingHistory.type, String(item.id))
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold text-green-700 hover:bg-green-100"
                              title="Modifier"
                            >
                              <Edit className="w-3.5 h-3.5" />
                              Modifier
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteItemError(null);
                                setItemToDelete(item);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                              title="Supprimer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Supprimer
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {mounted &&
        itemToDelete &&
        viewingHistory &&
        createPortal(
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
            <div
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => {
                if (!isDeletingItem) {
                  setItemToDelete(null);
                  setDeleteItemError(null);
                }
              }}
            />
            <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-gray-200 p-6">
              <div className="flex items-start gap-3 mb-4">
                <div className="w-11 h-11 rounded-xl bg-red-50 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5 text-red-600" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-gray-900">
                    Confirmer la suppression
                  </h3>
                  <p className="text-sm text-gray-600 mt-1">
                    Voulez-vous vraiment supprimer{" "}
                    <span className="font-semibold text-gray-900">
                      « {pickItemName(itemToDelete)} »
                    </span>
                    ? Cette action est irréversible.
                  </p>
                </div>
              </div>

              {deleteItemError && (
                <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {deleteItemError}
                </div>
              )}

              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={isDeletingItem}
                  onClick={() => {
                    setItemToDelete(null);
                    setDeleteItemError(null);
                  }}
                  className="flex-1 rounded-xl border border-gray-300 px-4 py-3 font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={isDeletingItem}
                  onClick={() => void confirmDeleteHistoryItem()}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {isDeletingItem ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Suppression…
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" />
                      Supprimer
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {mounted &&
        confirmDeleteAll &&
        viewingHistory &&
        createPortal(
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
            <div
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => {
                if (!isDeletingAll) {
                  setConfirmDeleteAll(false);
                  setDeleteAllError(null);
                }
              }}
            />
            <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-gray-200 p-6">
              <div className="flex items-start gap-3 mb-4">
                <div className="w-11 h-11 rounded-xl bg-red-50 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5 text-red-600" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-gray-900">
                    Supprimer tout l&apos;import
                  </h3>
                  <p className="text-sm text-gray-600 mt-1">
                    Voulez-vous vraiment supprimer{" "}
                    <span className="font-semibold text-gray-900">
                      les {historyItems.length}{" "}
                      {viewingHistory.type === "product"
                        ? "produit(s)"
                        : viewingHistory.type === "machine"
                          ? "machine(s)"
                          : "service(s)"}
                    </span>{" "}
                    liés à cet import Excel
                    {viewingHistory.catgory_name
                      ? ` (${viewingHistory.catgory_name}${
                          viewingHistory.sou_catgory_name
                            ? ` → ${viewingHistory.sou_catgory_name}`
                            : ""
                        })`
                      : ""}
                    ? Cette action est irréversible.
                  </p>
                </div>
              </div>

              {deleteAllError && (
                <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {deleteAllError}
                </div>
              )}

              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={isDeletingAll}
                  onClick={() => {
                    setConfirmDeleteAll(false);
                    setDeleteAllError(null);
                  }}
                  className="flex-1 rounded-xl border border-gray-300 px-4 py-3 font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={isDeletingAll}
                  onClick={() => void confirmDeleteAllHistoryItems()}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {isDeletingAll ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Suppression…
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" />
                      Tout supprimer
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

