"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Upload,
  FileText,
  CheckCircle,
  AlertCircle,
  ArrowLeft,
  X,
  Loader2,
  Info,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { getApiUrl, parseResponseJson } from "@/lib/api-config";
import { DOCUMENT_FILE_ACCEPT, validateDocumentFile } from "@/lib/file-validation";
import { validateOnboardingRedirect } from "@/lib/security";
import { useOnboardingBackGuard } from "@/components/OnboardingBackGuard";
import { uploadFormDataWithProgress } from "@/lib/upload-with-progress";
import RegistrationStepper from "@/components/RegistrationStepper";

type DocField = "Tax_number" | "identity" | "commercial_register";

type ExistingDocs = {
  hasDocuments: boolean;
  Tax_number: boolean;
  identity: boolean;
  commercial_register: boolean;
};

function SupplierUploadForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isEditMode = searchParams.get("edit") === "1";
  const choosePlanHref = "/supplier/choose-subscription";

  const [files, setFiles] = useState<Record<DocField, File | null>>({
    Tax_number: null,
    identity: null,
    commercial_register: null,
  });
  const [existing, setExisting] = useState<ExistingDocs | null>(null);
  const [isCheckingDocs, setIsCheckingDocs] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const hasExistingDocs = Boolean(existing?.hasDocuments);
  const { openModal, modal } = useOnboardingBackGuard("/", !isEditMode && !hasExistingDocs);

  useEffect(() => {
    let cancelled = false;
    const loadDocs = async () => {
      setIsCheckingDocs(true);
      try {
        const response = await apiFetch(`${getApiUrl()}/supplier/documents`, {
          method: "GET",
          cache: "no-store",
        });
        const result = await parseResponseJson<{
          success: boolean;
          message?: string;
          data?: ExistingDocs;
        }>(response);
        if (response.status === 403 && result.message === "email_unconfirmed") {
          router.replace("/confirm-email");
          return;
        }
        if (!cancelled && result.success && result.data) {
          setExisting(result.data);
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) setIsCheckingDocs(false);
      }
    };
    void loadDocs();
    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    if (!isCheckingDocs && hasExistingDocs && !isEditMode) {
      router.replace(choosePlanHref);
    }
  }, [isCheckingDocs, hasExistingDocs, isEditMode, router, choosePlanHref]);

  useEffect(() => {
    if (!isLoading) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isLoading]);

  const handleFileChange = async (field: DocField, file: File | null) => {
    if (isLoading) return;
    if (!file) {
      setFiles((prev) => ({ ...prev, [field]: null }));
      return;
    }
    const validation = await validateDocumentFile(file);
    if (!validation.valid) {
      setError(validation.error || "Fichier invalide");
      return;
    }
    setFiles((prev) => ({ ...prev, [field]: file }));
    setError(null);
  };

  const handleRemoveFile = (field: DocField) => {
    if (isLoading) return;
    setFiles((prev) => ({ ...prev, [field]: null }));
  };

  const goToChoosePlan = () => {
    if (isLoading) return;
    router.replace(choosePlanHref);
  };

  const handleBack = () => {
    if (isLoading) return;
    if (isEditMode || hasExistingDocs) {
      goToChoosePlan();
      return;
    }
    openModal();
  };

  const hasAnyNewFile = Boolean(
    files.Tax_number || files.identity || files.commercial_register
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setError(null);
    setSuccess(null);

    if (hasExistingDocs && !hasAnyNewFile) {
      goToChoosePlan();
      return;
    }

    if (!hasExistingDocs) {
      if (!files.Tax_number || !files.identity || !files.commercial_register) {
        setError(
          "Veuillez télécharger les trois documents requis : Numéro Fiscal, Pièce d'identité et Registre du Commerce"
        );
        return;
      }
    }

    const toValidate = [
      files.Tax_number,
      files.identity,
      files.commercial_register,
    ].filter(Boolean) as File[];

    for (const file of toValidate) {
      const validation = await validateDocumentFile(file);
      if (!validation.valid) {
        setError(validation.error || "Fichier invalide");
        return;
      }
    }

    setIsLoading(true);
    setUploadProgress(0);

    try {
      const formData = new FormData();
      if (files.Tax_number) formData.append("Tax_number", files.Tax_number);
      if (files.identity) formData.append("identity", files.identity);
      if (files.commercial_register) {
        formData.append("commercial_register", files.commercial_register);
      }

      const { ok, status, data: result } = await uploadFormDataWithProgress<{
        success?: boolean;
        message?: string;
        data?: { redirectTo?: string };
      }>(`${getApiUrl()}/supplier/documents`, formData, setUploadProgress);

      if (status === 401 || status === 403) {
        setError(result.message || "Session expirée. Veuillez vous reconnecter.");
        setIsLoading(false);
        setUploadProgress(0);
        return;
      }

      if (!ok || !result.success) {
        setError(result.message || "Une erreur est survenue lors de l'upload");
        setIsLoading(false);
        setUploadProgress(0);
        return;
      }

      // Keep overlay at 100% until navigation — do not unlock UI
      setUploadProgress(100);
      setSuccess("Documents téléchargés avec succès");
      await new Promise((r) => setTimeout(r, 400));
      router.replace(
        validateOnboardingRedirect(result.data?.redirectTo) || choosePlanHref
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Une erreur est survenue. Veuillez réessayer."
      );
      console.error("Upload error:", err);
      setIsLoading(false);
      setUploadProgress(0);
    }
  };

  const renderField = (field: DocField, label: string) => {
    const selected = files[field];
    const alreadyUploaded = Boolean(existing?.[field]);

    return (
      <div key={field}>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          {label}
          {hasExistingDocs && alreadyUploaded ? (
            <span className="ml-2 text-xs font-normal text-green-700">
              (déjà téléchargé)
            </span>
          ) : null}
        </label>
        <div className="mt-1">
          {selected ? (
            <div className="flex items-center justify-between p-4 bg-blue-50 border border-blue-200 rounded-xl">
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="w-5 h-5 text-blue-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">
                    {selected.name}
                  </p>
                  <p className="text-xs text-gray-500">
                    {(selected.size / 1024).toFixed(2)} KB — nouveau fichier
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleRemoveFile(field)}
                className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-40"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          ) : alreadyUploaded && hasExistingDocs ? (
            <div className="space-y-2">
              <div className="flex items-center gap-3 p-4 bg-green-50 border border-green-200 rounded-xl">
                <CheckCircle className="w-5 h-5 text-green-600 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-green-900">
                    Document déjà enregistré
                  </p>
                  <p className="text-xs text-green-700">
                    Conservé tel quel — remplacez uniquement si besoin
                  </p>
                </div>
              </div>
              <label
                className={`flex flex-col items-center justify-center w-full h-24 border-2 border-dashed border-gray-300 rounded-xl bg-gray-50 transition-colors ${
                  isLoading
                    ? "pointer-events-none opacity-50"
                    : "cursor-pointer hover:bg-gray-100"
                }`}
              >
                <Upload className="w-6 h-6 mb-1 text-gray-400" />
                <p className="text-xs text-gray-500">
                  <span className="font-semibold">Remplacer (PDF ou image)</span>
                </p>
                <input
                  type="file"
                  className="hidden"
                  accept={DOCUMENT_FILE_ACCEPT}
                  disabled={isLoading}
                  onChange={(e) =>
                    void handleFileChange(field, e.target.files?.[0] || null)
                  }
                />
              </label>
            </div>
          ) : (
            <label
              className={`flex flex-col items-center justify-center w-full h-32 border-2 border-gray-300 border-dashed rounded-xl bg-gray-50 transition-colors group ${
                isLoading
                  ? "pointer-events-none opacity-50"
                  : "cursor-pointer hover:bg-gray-100"
              }`}
            >
              <div className="flex flex-col items-center justify-center px-4 pt-5 pb-6 text-center">
                <Upload className="w-8 h-8 sm:w-10 sm:h-10 mb-2 sm:mb-3 text-gray-400 group-hover:text-blue-600 transition-colors" />
                <p className="mb-2 text-sm text-gray-500">
                  <span className="font-semibold">
                    <span className="sm:hidden">Touchez pour choisir PDF ou image</span>
                    <span className="hidden sm:inline">Cliquez pour télécharger</span>
                  </span>
                  <span className="hidden sm:inline"> ou glissez-déposez</span>
                </p>
                <p className="text-xs text-gray-500">PDF ou image (MAX. 5MB)</p>
              </div>
              <input
                type="file"
                className="hidden"
                accept={DOCUMENT_FILE_ACCEPT}
                disabled={isLoading}
                onChange={(e) =>
                  void handleFileChange(field, e.target.files?.[0] || null)
                }
              />
            </label>
          )}
        </div>
      </div>
    );
  };

  const canSubmitFirstTime =
    Boolean(files.Tax_number) &&
    Boolean(files.identity) &&
    Boolean(files.commercial_register);

  return (
    <div
      className={`min-h-[100dvh] bg-gradient-to-br from-blue-50 via-white to-cyan-50 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:py-12 px-3 sm:px-6 lg:px-8 ${
        isLoading ? "pointer-events-none select-none" : ""
      }`}
      aria-busy={isLoading}
    >
      {modal}

      {isLoading && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm pointer-events-auto">
          <div className="mx-4 w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-gray-200">
            <div className="flex items-center gap-3 mb-4">
              <Loader2 className="w-6 h-6 text-blue-600 animate-spin shrink-0" />
              <div>
                <p className="font-bold text-gray-900">
                  {uploadProgress >= 100
                    ? "Terminé — redirection…"
                    : uploadProgress >= 96
                      ? "Traitement des documents…"
                      : "Téléchargement en cours…"}
                </p>
                <p className="text-sm text-gray-500">
                  Ne fermez pas cette page et n&apos;interagissez pas pendant
                  l&apos;envoi.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between text-sm mb-2">
              <span className="text-gray-600">Progression</span>
              <span className="font-bold text-blue-700">{uploadProgress}%</span>
            </div>
            <div className="w-full bg-blue-100 rounded-full h-3 overflow-hidden">
              <div
                className="bg-gradient-to-r from-blue-600 to-cyan-600 h-3 rounded-full transition-all duration-300"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        </div>
      )}

      <div className="max-w-3xl mx-auto">
        <div className="mb-5 sm:mb-8">
          <button
            type="button"
            onClick={handleBack}
            disabled={isLoading}
            className="inline-flex items-center gap-2 py-1 text-sm sm:text-base text-gray-600 hover:text-blue-600 transition-colors mb-3 sm:mb-4 group disabled:opacity-40"
          >
            <ArrowLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" />
            <span>
              {isEditMode || hasExistingDocs ? "Retour au choix du plan" : "Retour"}
            </span>
          </button>
          {!isEditMode && (
            <RegistrationStepper role="supplier" current={3} className="mb-5 sm:mb-6 max-w-lg" />
          )}
          <h1 className="text-2xl sm:text-4xl font-bold text-gray-900 mb-1 sm:mb-2">
            {hasExistingDocs ? "Vos documents" : "Télécharger vos documents"}
          </h1>
          <p className="text-sm sm:text-base text-gray-600">
            Étape 2/3 —{" "}
            {hasExistingDocs
              ? "Vous pouvez conserver vos documents ou en remplacer certains."
              : "Après l'envoi, vous choisirez votre plan d'abonnement."}
          </p>
        </div>

        <div className="bg-white/80 backdrop-blur-md rounded-2xl shadow-xl sm:shadow-2xl p-4 sm:p-8 border border-gray-200">
          {isCheckingDocs ? (
            <div className="flex justify-center py-10">
              <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
            </div>
          ) : (
            <>
              {hasExistingDocs && (
                <div className="mb-6 p-4 bg-blue-50 border border-blue-200 rounded-xl flex items-start gap-3">
                  <Info className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                  <div className="text-sm text-blue-900 space-y-1">
                    <p className="font-semibold flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 text-green-600" />
                      Vous avez déjà téléchargé vos documents
                    </p>
                    <p>
                      Remplacez uniquement les fichiers que vous souhaitez changer,
                      ou continuez vers le choix du plan sans modification.
                    </p>
                  </div>
                </div>
              )}

              {error && (
                <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-red-700">{error}</p>
                </div>
              )}

              {success && !isLoading && (
                <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-xl flex items-start gap-3">
                  <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-green-700">{success}</p>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-6">
                {renderField("Tax_number", "Numéro Fiscal (PDF ou image)")}
                {renderField("identity", "Pièce d'identité (PDF ou image)")}
                {renderField("commercial_register", "Registre du Commerce (PDF ou image)")}

                <div className="pt-4 flex flex-col sm:flex-row gap-3">
                  {hasExistingDocs && !hasAnyNewFile && (
                    <button
                      type="button"
                      onClick={goToChoosePlan}
                      disabled={isLoading}
                      className="flex-1 py-3 px-4 rounded-xl text-sm font-medium border-2 border-blue-200 text-blue-700 bg-white hover:bg-blue-50 disabled:opacity-50"
                    >
                      Continuer sans modifier
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={
                      isLoading ||
                      (!hasExistingDocs && !canSubmitFirstTime) ||
                      (hasExistingDocs && !hasAnyNewFile)
                    }
                    className="flex-1 flex justify-center py-3 px-4 rounded-xl shadow-lg text-sm font-medium text-white bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isLoading
                      ? `Téléchargement… ${uploadProgress}%`
                      : hasExistingDocs && hasAnyNewFile
                        ? "Enregistrer et continuer"
                        : "Continuer vers le choix d'abonnement"}
                  </button>
                </div>
                {!hasExistingDocs &&
                  (!files.Tax_number ||
                    !files.identity ||
                    !files.commercial_register) && (
                    <p className="text-sm text-gray-500 text-center">
                      Tous les trois documents sont requis pour les fournisseurs
                    </p>
                  )}
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function UploadDocumentsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
        </div>
      }
    >
      <SupplierUploadForm />
    </Suspense>
  );
}
