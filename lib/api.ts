import { getApiUrl, getBaseUrl, parseResponseJson } from "./api-config";
import { hasAuthSessionHint, markSessionActive, markSessionInactive } from "./auth-session";
import { devLog, devError, devWarn } from "./dev-logger";
import { toUserFacingError } from "./sanitize-error";

// Use a getter function instead of a constant to ensure env vars are read dynamically
const getApiBaseUrl = () => getApiUrl();

// Helper function to get appropriate error message based on environment
const getConnectionErrorMessage = (): string => {
  if (process.env.NODE_ENV === "development") {
    const baseUrl = getBaseUrl();
    return `Impossible de se connecter au serveur. Vérifiez que le serveur backend est démarré sur ${baseUrl}.`;
  }
  return "Impossible de se connecter au serveur. Veuillez réessayer plus tard.";
};

if (typeof window !== "undefined" && process.env.NODE_ENV === "development") {
  devLog("API Base URL:", getApiBaseUrl());
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isAbortError = (err: unknown): boolean =>
  (typeof DOMException !== "undefined" &&
    err instanceof DOMException &&
    err.name === "AbortError") ||
  (err instanceof Error && err.name === "AbortError");

/** Browser aborts / offline / hard navigation mid-request */
const isTransientNetworkError = (err: unknown): boolean => {
  if (isAbortError(err)) return true;
  if (!(err instanceof TypeError)) return false;
  const msg = err.message || "";
  return (
    msg === "Failed to fetch" ||
    msg.includes("NetworkError") ||
    msg === "Load failed" ||
    msg.includes("network")
  );
};

/** Set from Retry-After on any 429 — retrying before then only burns the remaining budget. */
let rateLimitedUntil = 0;

const noteRateLimit = (response: Response): void => {
  if (response.status !== 429) return;
  const seconds = Number.parseInt(response.headers.get("retry-after") || "", 10);
  const waitSeconds = Number.isFinite(seconds) && seconds > 0 ? seconds : 30;
  rateLimitedUntil = Date.now() + waitSeconds * 1000;
};

const isRateLimited = (): boolean => Date.now() < rateLimitedUntil;

/** Retry transient catalog failures (cold start / 502) — common on first page load. */
const withCatalogRetry = async <T extends { success: boolean }>(
  run: () => Promise<T>,
  attempts = 3
): Promise<T> => {
  let last = await run();
  for (let i = 1; i < attempts && !last.success; i++) {
    if (isRateLimited()) break;
    // Do not hammer retries during page unload / abort
    if (
      typeof document !== "undefined" &&
      document.visibilityState === "hidden"
    ) {
      break;
    }
    await sleep(400 * i);
    last = await run();
  }
  return last;
};

const AUTH_SKIP_REFRESH_PATHS = [
  "/client/refresh-token",
  "/client/logout",
  "/client/login",
  "/client/register",
];

const shouldAttemptRefresh = (url: string): boolean =>
  !AUTH_SKIP_REFRESH_PATHS.some((path) => url.includes(path));

const CSRF_COOKIE_NAME = "ml_csrf";
const CSRF_HEADER_NAME = "X-CSRF-Token";

const getCsrfTokenFromDocument = (): string | null => {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(
    new RegExp(`(?:^|;\\s*)${CSRF_COOKIE_NAME}=([^;]*)`)
  );
  return match ? decodeURIComponent(match[1]) : null;
};

const withCsrfHeaders = (headers?: HeadersInit): Headers => {
  const next = new Headers(headers || {});
  const csrf = getCsrfTokenFromDocument();
  if (csrf && !next.has(CSRF_HEADER_NAME)) {
    next.set(CSRF_HEADER_NAME, csrf);
  }
  return next;
};

let refreshInFlight: Promise<boolean> | null = null;

const refreshSession = async (): Promise<boolean> => {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${getApiBaseUrl()}/client/refresh-token`, {
        method: "POST",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        credentials: "include",
        body: JSON.stringify({}),
      });

      if (response.ok) {
        markSessionActive();
        return true;
      }

      markSessionInactive();
      return false;
    } catch {
      markSessionInactive();
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
};

/** Authenticated fetch — sends HttpOnly session cookies + CSRF header on mutations */
export const apiFetch = async (
  input: RequestInfo | URL,
  init?: RequestInit,
  isRetry = false
): Promise<Response> => {
  const method = (init?.method || "GET").toUpperCase();
  const needsCsrf = !["GET", "HEAD", "OPTIONS"].includes(method);
  const isSafeRead = method === "GET" || method === "HEAD";

  let response: Response;
  try {
    response = await fetch(input, {
      ...init,
      credentials: "include",
      headers: needsCsrf ? withCsrfHeaders(init?.headers) : init?.headers,
    });
  } catch (err) {
    // Page unload / HMR / backend bounce — one short retry for safe reads only
    if (isSafeRead && !isRetry && isTransientNetworkError(err) && !isAbortError(err)) {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        throw err;
      }
      await sleep(350);
      return apiFetch(input, init, true);
    }
    throw err;
  }

  noteRateLimit(response);

  if (response.status !== 401 || typeof window === "undefined") {
    return response;
  }

  const requestUrl =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;

  if (!isRetry && shouldAttemptRefresh(requestUrl)) {
    const refreshed = await refreshSession();
    if (refreshed) {
      return apiFetch(input, init, true);
    }
  }

  markSessionInactive();
  return response;
};

/** @deprecated Tokens are HttpOnly cookies — use checkAuthSession() */
export const getAuthToken = (): string | null => null;

/** @deprecated Tokens are set via HttpOnly cookies by the server */
export const setAuthToken = (_token: string): void => {
  markSessionActive();
};

export const removeAuthToken = (): void => {
  markSessionInactive();
};

/** @deprecated Refresh token is HttpOnly cookie */
export const getRefreshToken = (): string | null => null;

/** @deprecated Refresh token is HttpOnly cookie */
export const setRefreshToken = (_token: string): void => {};

export const checkAuthSession = async (): Promise<boolean> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/role`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (response.ok) {
      markSessionActive();
      return true;
    }
    markSessionInactive();
    return false;
  } catch {
    markSessionInactive();
    return false;
  }
};

/**
 * Server-side session check that tells "logged out" apart from "network problem":
 * `invalid` only when the backend rejects the session (after the refresh attempt in apiFetch).
 */
export const verifySessionStatus = async (): Promise<"valid" | "invalid" | "unknown"> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/role`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });
    if (response.ok) {
      markSessionActive();
      return "valid";
    }
    if (response.status === 401 || response.status === 403) {
      markSessionInactive();
      return "invalid";
    }
    return "unknown";
  } catch {
    return "unknown";
  }
};

export interface SessionRole {
  role: string;
  email: string;
  id?: string;
}

export const getSessionRole = async (): Promise<SessionRole | null> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/role`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      markSessionInactive();
      return null;
    }
    const result = await response.json();
    if (result.success && result.data) {
      markSessionActive();
      return result.data as SessionRole;
    }
    return null;
  } catch {
    markSessionInactive();
    return null;
  }
};

export const logoutClient = async (): Promise<void> => {
  try {
    await apiFetch(`${getApiBaseUrl()}/client/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } finally {
    markSessionInactive();
  }
};

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data?: T;
  token?: string;
  errors?: string[];
}

export interface ClientRegisterData {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  phone: string;
  address: string;
  latitude: number;
  longitude: number;
  wilaya: string;
  daira?: string;
  commune: string;
  placeId?: string;
  role?: string;
  laboType?: "Labo médical" | "labo d'ana pathologies";
}

export interface ClientLoginData {
  email: string;
  password: string;
}

export interface ClientData {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  profileImage?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  wilaya?: string;
  daira?: string;
  commune?: string;
  wilayas?: string[];
  coversAllWilayas?: boolean;
  deliveryNoteAll?: string;
  deliveryByWilaya?: Record<string, string>;
  /** Supplier offers official invoicing shown to labs */
  usesFacturation?: boolean;
  rip_post?: string;
  rip_bank?: string;
  methode_payment?: string[];
  role?: string;
  status?: boolean;
  laboType?: string;
  email_confirme?: boolean;
  onboardingStep?: "confirm_email" | "upload_documents" | "choose_subscription";
  redirectTo?: string;
}

export const checkBackendHealth = async (): Promise<boolean> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/health`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });
    return response.ok;
  } catch (error) {
    devError("Backend health check failed:", error);
    return false;
  }
};

// Get user profile
export const getProfile = async (): Promise<ApiResponse<ClientData & { createdAt?: string; updatedAt?: string }>> => {
  try {
    const session = await getSessionRole();
    const endpoint =
      session?.role === "supplier" ||
      session?.role === "supplier_Onlylive" ||
      session?.role === "supplier_services" ||
      session?.role === "sou-admin-supplier"
        ? "/supplier/profile"
        : "/client/profile";

    try {
      const response = await apiFetch(`${getApiBaseUrl()}${endpoint}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch profile",
      };
    }

    const result = await response.json();
    return result;
    } catch (fetchError) {
      devError("Fetch error for endpoint:", endpoint, fetchError);
      // Return error with helpful message
      const isDevelopment = process.env.NODE_ENV === 'development' || getApiBaseUrl().includes('localhost');
      const errorMsg = fetchError instanceof Error ? fetchError.message : 'Network error';
      const apiUrl = getApiBaseUrl();
      
      // More detailed error message for local development
      if (isDevelopment) {
        devError(`❌ Failed to connect to: ${apiUrl}${endpoint}`);
        devError(`💡 Make sure:`);
        devError(`   1. Server is running: cd server && bun run dev`);
        devError(`   2. Server is on port 3001`);
        devError(`   3. .env.local exists with: NEXT_PUBLIC_API_URL=http://localhost:3001/api`);
        devError(`   4. Test server directly: http://localhost:3001/api/health`);
      }
      
      return {
        success: false,
        message: isDevelopment
          ? `Network error: ${errorMsg}. Server URL: ${apiUrl}. Check console for details.`
          : `Network error: ${errorMsg}. Please check your connection or contact support.`,
      };
    }
  } catch (error) {
    devError("Get profile error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

/** Lab (client) profile photo upload */
export const uploadClientProfileImage = async (
  file: File
): Promise<ApiResponse<{ id: string; image: string }>> => {
  try {
    const formData = new FormData();
    formData.append("image", file);
    const response = await apiFetch(`${getApiBaseUrl()}/client/profile-image`, {
      method: "POST",
      body: formData,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || "Failed to upload profile image",
      };
    }
    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const getClientProfileImage = async (): Promise<
  ApiResponse<{ image: string }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/profile-image`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || "Profile image not found",
      };
    }
    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Update user profile
export const updateProfile = async (data: {
  firstName: string;
  lastName: string;
  phone?: string;
  address?: string;
}): Promise<ApiResponse<ClientData>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/client/profile`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to update profile",
        errors: errorData.errors || [],
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Update profile error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Update password
export const updatePassword = async (data: {
  currentPassword: string;
  newPassword: string;
}): Promise<ApiResponse<null>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/client/password`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to update password",
        errors: errorData.errors || [],
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Update password error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Request password reset (send code via email)
export const requestPasswordReset = async (email: string): Promise<ApiResponse<null>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/forgot-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to send reset code",
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Request password reset error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Verify password reset code
export const verifyPasswordResetCode = async (email: string, code: string): Promise<ApiResponse<{ resetToken: string }>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/verify-reset-code`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, code }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to verify code",
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Verify password reset code error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

/** Confirm registration email with the 6-digit OTP. */
export const verifyEmailCode = async (
  code: string
): Promise<
  ApiResponse<{
    email_confirme: boolean;
    role?: string;
    onboardingStep?: string;
    redirectTo?: string;
  }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/verify-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to verify email code",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Verify email code error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

/** Resend registration email OTP. */
export const resendEmailCode = async (): Promise<ApiResponse<null>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/resend-email-code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to resend email code",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Resend email code error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Reset password with verified code
export const resetPassword = async (newPassword: string): Promise<ApiResponse<null>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/reset-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ newPassword }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to reset password",
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Reset password error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Get connected devices
export interface Device {
  id: string;
  name: string;
  type: string;
  browser: string;
  lastActive: string;
  current?: boolean;
}

export const getDevices = async (): Promise<ApiResponse<{ devices: Device[] }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/client/devices`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch devices",
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Get devices error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Client Registration API
export const registerClient = async (
  data: ClientRegisterData
): Promise<ApiResponse<ClientData>> => {
  try {
    const registerUrl = `${getApiBaseUrl()}/client/register`;
    devLog("Sending request to:", registerUrl);
    const response = await apiFetch(registerUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });

    const result = await parseResponseJson<ApiResponse<ClientData> & { errors?: string[] }>(
      response
    );

    if (!response.ok) {
      const detail =
        result.errors && result.errors.length > 0
          ? result.errors.join(" · ")
          : result.message || `Registration failed (${response.status})`;
      return {
        success: false,
        message: detail,
        errors: result.errors || [detail],
      };
    }

    // Register now issues HttpOnly session cookies for onboarding
    if (result.success) {
      markSessionActive();
    }

    return result;
  } catch (error) {
    devError("Registration error:", error);
    
    // Provide more helpful error messages
    let errorMessage = "Une erreur réseau est survenue.";
    
    if (error instanceof TypeError && error.message === "Failed to fetch") {
      errorMessage = getConnectionErrorMessage();
    } else if (error instanceof Error) {
      errorMessage = toUserFacingError(error.message, errorMessage);
    }
    
    return {
      success: false,
      message: errorMessage,
      errors: [errorMessage],
    };
  }
};

// Client Login API
export const loginClient = async (
  data: ClientLoginData
): Promise<ApiResponse<ClientData>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });

    const result = await parseResponseJson<any>(response);

    if (!response.ok) {
      markSessionInactive();
      const rawMessage = result.message || `Login failed (${response.status})`;
      const message =
        rawMessage === "Invalid email or password"
          ? "Email ou mot de passe incorrect"
          : rawMessage === "Validation error"
            ? "Veuillez vérifier votre email et mot de passe"
            : rawMessage;
      return {
        success: false,
        message,
        errors: result.errors || [message],
        data: result.data,
      };
    }

    if (result.success) {
      markSessionActive();
    } else {
      markSessionInactive();
    }

    return result;
  } catch (error) {
    // Provide more helpful error messages
    let errorMessage = "Une erreur réseau est survenue.";
    
    if (error instanceof TypeError && error.message === "Failed to fetch") {
      errorMessage = getConnectionErrorMessage();
    } else if (error instanceof Error) {
      errorMessage = toUserFacingError(error.message, errorMessage);
    }
    
    return {
      success: false,
      message: errorMessage,
      errors: [errorMessage],
    };
  }
};

// Refresh token API (uses HttpOnly refresh cookie)
export const refreshAuthToken = async (): Promise<ApiResponse<{ token: string }>> => {
  try {
    const refreshed = await refreshSession();
    if (refreshed) {
      return { success: true, message: "Session refreshed" };
    }
    return {
      success: false,
      message: toUserFacingError(undefined, "Session expirée. Veuillez vous reconnecter."),
    };
  } catch {
    return {
      success: false,
      message: toUserFacingError(undefined, "Impossible de rafraîchir la session."),
    };
  }
};

// Product interfaces
export interface Product {
  id: string;
  name: string;
  purchasePrice: number;
  sellingPrice: number;
  quantity: number;
  /** Supplier max qty per lab commande; null = no extra limit */
  maxOrderQty?: number | null;
  category: string;
  sousCategory?: string | null;
  deliveryTime: string;
  brand: string;
  productType: "Labo médical" | "labo d'ana pathologies";
  images: string[];
  video?: string;
  unique_data?: Record<string, unknown>;
  id_catgory?: string | null;
  id_sous_catgory?: string | null;
  wilaya?: string | null;
  daira?: string | null;
  commune?: string | null;
  supplierId: string;
  recommended?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateProductData {
  name: string;
  purchasePrice: number;
  sellingPrice: number;
  quantity: number;
  category: string;
  deliveryTime: string;
  brand: string;
  productType: "Labo médical" | "labo d'ana pathologies";
  id_catgory?: string;
  id_sous_catgory?: string;
  images?: File[];
  video?: File;
}

// Create a single product
export const createProduct = async (
  data: CreateProductData
): Promise<ApiResponse<Product>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/products`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      // Include errors array if available
      return {
        success: false,
        message: errorData.message || "Failed to create product",
        errors: errorData.errors || [],
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Create product error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Upload products from Excel
export const uploadProductsFromExcel = async (
  file: File
): Promise<ApiResponse<{ imported: number; total: number; errors: number; products: Product[] }>> => {
  try {
const formData = new FormData();
    formData.append("excelFile", file);

    const response = await apiFetch(`${getApiBaseUrl()}/products/upload-excel`, {
      method: "POST",
      headers: {},
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to upload Excel file",
        errors: errorData.errors || [],
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Upload Excel error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export type SupplierCatalogListParams = {
  search?: string;
  limit?: number;
  cursor?: string;
  all?: boolean;
  /** Omit these catalog item ids from results (e.g. already sponsored). */
  excludeIds?: string[];
};

const buildSupplierCatalogQuery = (params?: SupplierCatalogListParams): string => {
  if (!params) return "";
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (typeof params.limit === "number" && Number.isFinite(params.limit)) {
    qs.set("limit", String(Math.trunc(params.limit)));
  }
  if (params.cursor?.trim()) qs.set("cursor", params.cursor.trim());
  if (params.all) qs.set("all", "1");
  if (params.excludeIds?.length) {
    const unique = Array.from(
      new Set(params.excludeIds.map((id) => String(id).trim()).filter(Boolean))
    ).slice(0, 200);
    if (unique.length) qs.set("excludeIds", unique.join(","));
  }
  const s = qs.toString();
  return s ? `?${s}` : "";
};

/** Real owned catalog totals for Marché cards (not affected by list page size). */
export const getSupplierCatalogCounts = async (): Promise<
  ApiResponse<{ product: number; machine: number; service: number; all: number }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/supplier/catalog-counts`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || "Failed to fetch catalog counts",
      };
    }
    const data = result.data || {};
    return {
      success: true,
      message: result.message || "OK",
      data: {
        product: Number(data.product) || 0,
        machine: Number(data.machine) || 0,
        service: Number(data.service) || 0,
        all: Number(data.all) || 0,
      },
    };
  } catch (error) {
    devError("Get catalog counts error:", error);
    return {
      success: false,
      message: "Network error while fetching catalog counts",
    };
  }
};

// Get supplier products (optional backend search + limit)
export const getSupplierProducts = async (
  params?: SupplierCatalogListParams
): Promise<
  ApiResponse<{
    products: Product[];
    total: number;
    hasMore?: boolean;
    nextCursor?: string | null;
    limit?: number;
  }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/products${buildSupplierCatalogQuery(params)}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch products",
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Get products error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

/** Load every supplier product (bypasses the 100-item page cap). */
export const getAllSupplierProducts = async (
  params?: Omit<SupplierCatalogListParams, "cursor">
): Promise<ApiResponse<{ products: Product[]; total: number }>> => {
  const allResult = await getSupplierProducts({
    ...params,
    all: true,
    limit: 10000,
    cursor: undefined,
  });
  if (allResult.success && allResult.data) {
    const products = allResult.data.products || [];
    const total = allResult.data.total ?? products.length;
    if (!allResult.data.hasMore && products.length >= total) {
      return { success: true, message: "OK", data: { products, total } };
    }
    if (!allResult.data.hasMore && products.length > 100) {
      return {
        success: true,
        message: "OK",
        data: { products, total: Math.max(total, products.length) },
      };
    }
  }

  const collected: Product[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  let total = 0;
  let lastError = allResult.message || "Failed to fetch products";

  for (let page = 0; page < 500; page += 1) {
    const result = await getSupplierProducts({
      ...params,
      all: undefined,
      limit: 100,
      cursor,
    });
    if (!result.success || !result.data) {
      if (page === 0 && collected.length === 0) {
        return { success: false, message: result.message || lastError };
      }
      break;
    }

    lastError = result.message || lastError;
    total = result.data.total ?? total;
    const batch = result.data.products || [];
    for (const product of batch) {
      const id = String(product.id);
      if (seen.has(id)) continue;
      seen.add(id);
      collected.push(product);
    }

    if (!result.data.hasMore || !result.data.nextCursor || batch.length === 0) break;
    cursor = result.data.nextCursor;
  }

  return {
    success: true,
    message: "OK",
    data: {
      products: collected,
      total: Math.max(total, collected.length),
    },
  };
};

/** Safe id/ref → string for API payloads (never calls `.toString()` on null). */
const safeApiId = (value: unknown): string | null => {
  if (value == null || value === "") return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "bigint") {
    const s = String(value).trim();
    return s && s !== "[object Object]" ? s : null;
  }
  if (typeof value === "object") {
    const obj = value as { _id?: unknown; id?: unknown };
    return safeApiId(obj._id) || safeApiId(obj.id);
  }
  return null;
};

const MONGO_OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

/**
 * Normalize a route/API catalog id to a 24-char hex ObjectId.
 * Rejects mojibake from ObjectId Buffer→UTF-8 (e.g. "k�OI…") that caused
 * getSupplierProductById → 400 "Produit invalide".
 */
export const normalizeMongoObjectId = (value: unknown): string | null => {
  const raw = safeApiId(value);
  if (!raw) return null;
  let candidate = raw;
  if (/%[0-9A-Fa-f]{2}/.test(candidate)) {
    try {
      candidate = decodeURIComponent(candidate).trim();
    } catch {
      /* keep original */
    }
  }
  return MONGO_OBJECT_ID_RE.test(candidate) ? candidate : null;
};

/** Fetch one owned product by id (avoids list pagination misses). */
export const getSupplierProductById = async (
  productId: string
): Promise<ApiResponse<{ product: Product }>> => {
  try {
    const routeId = normalizeMongoObjectId(productId);
    if (!routeId) {
      console.warn("[getSupplierProductById] API rejected", {
        productId,
        status: 400,
        reason: "Produit invalide",
      });
      return { success: false, message: "Produit invalide" };
    }
    const response = await apiFetch(
      `${getApiBaseUrl()}/products/${encodeURIComponent(routeId)}`,
      {
        method: "GET",
        credentials: "include",
      }
    );
    const result = await response.json().catch(() => ({} as Record<string, unknown>));
    if (!response.ok) {
      const message =
        (typeof result?.message === "string" && result.message) ||
        "Failed to fetch product";
      console.warn("[getSupplierProductById] API rejected", {
        productId: routeId,
        status: response.status,
        reason: message,
      });
      return {
        success: false,
        message,
      };
    }

    const data = result?.data;
    const productRaw =
      data && typeof data === "object" && !Array.isArray(data)
        ? ((data as { product?: unknown }).product &&
          typeof (data as { product?: unknown }).product === "object"
            ? ((data as { product: Product & { _id?: unknown } }).product)
            : (data as Product & { _id?: unknown }))
        : null;

    if (!productRaw || typeof productRaw !== "object") {
      console.warn("[getSupplierProductById] missing product in response", {
        productId,
        reason: "response.data.product is missing or invalid",
        dataKeys:
          data && typeof data === "object" ? Object.keys(data as object) : null,
      });
      return { success: false, message: "Produit non trouvé" };
    }

    const resolvedId = safeApiId(productRaw.id) || safeApiId(productRaw._id) || "";
    if (!resolvedId) {
      console.warn("[getSupplierProductById] product has no usable id", {
        productId,
        reason: "product.id and product._id are empty",
        rawId: productRaw.id,
        raw_id: (productRaw as { _id?: unknown })._id,
      });
      return { success: false, message: "Produit invalide" };
    }

    const productType =
      productRaw.productType === "Labo médical" ||
      productRaw.productType === "labo d'ana pathologies"
        ? productRaw.productType
        : "Labo médical";

    const numField = (value: unknown, fallback = 0): number => {
      if (value == null || value === "") return fallback;
      const n = Number(value);
      return Number.isFinite(n) ? n : fallback;
    };

    const product: Product = {
      ...productRaw,
      id: resolvedId,
      name: productRaw.name || "",
      brand: productRaw.brand || "",
      category: productRaw.category || "",
      deliveryTime: productRaw.deliveryTime || "",
      purchasePrice: numField(productRaw.purchasePrice),
      sellingPrice: numField(productRaw.sellingPrice),
      quantity: numField(productRaw.quantity),
      images: Array.isArray(productRaw.images) ? productRaw.images : [],
      productType,
      supplierId: safeApiId(productRaw.supplierId) || "",
      id_catgory: safeApiId(productRaw.id_catgory),
      id_sous_catgory: safeApiId(productRaw.id_sous_catgory),
    };

    return {
      success: true,
      message:
        (typeof result?.message === "string" && result.message) || "OK",
      data: { product },
    };
  } catch (error) {
    console.error("[getSupplierProductById] crash", {
      productId,
      error,
      reason: error instanceof Error ? error.message : String(error),
    });
    return {
      success: false,
      message: "Network error while fetching product",
    };
  }
};

export interface HistoryXlsRecord {
  id: string;
  type: "product" | "machine" | "service";
  catgory: string | null;
  catgory_name: string | null;
  sou_catgory: string | null;
  sou_catgory_name: string | null;
  itemsCount: number;
  /** Rows created as new listings in this import */
  createdCount?: number;
  /** Rows matched by name and updated (qty / images / PDF / fields) */
  updatedCount?: number;
  created: string;
}

export const getSupplierHistoryXls = async (params?: {
  type?: "product" | "machine" | "service";
}): Promise<ApiResponse<{ history: HistoryXlsRecord[]; total: number }>> => {
  try {
    const query = params?.type ? `?type=${encodeURIComponent(params.type)}` : "";
    const response = await apiFetch(`${getApiBaseUrl()}/history-xls${query}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch XLS history",
      };
    }

    return await response.json();
  } catch (error) {
    devError("Get history XLS error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export interface HistoryXlsItem {
  id: string;
  name?: string;
  unique_data?: Record<string, unknown>;
  brand?: string;
  images?: string[];
  id_xls?: string | null;
  id_catgory?: string | null;
  id_sous_catgory?: string | null;
  createdAt?: string;
  /** True when this row already existed (matched by name) and was updated */
  wasUpdated?: boolean;
  [key: string]: unknown;
}

export const getHistoryXlsItems = async (
  historyId: string
): Promise<
  ApiResponse<{ history: HistoryXlsRecord; items: HistoryXlsItem[]; total: number }>
> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/history-xls/${encodeURIComponent(historyId)}/items`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      }
    );

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch history items",
      };
    }

    return await response.json();
  } catch (error) {
    devError("Get history XLS items error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const deleteHistoryXlsItems = async (
  historyId: string
): Promise<ApiResponse<{ deleted: number; historyId: string; type: string }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/history-xls/${encodeURIComponent(historyId)}/items`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      }
    );

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to delete history items",
      };
    }

    return await response.json();
  } catch (error) {
    devError("Delete history XLS items error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export interface UniqueDataItem {
  id: string;
  unique_data: Record<string, unknown>;
  id_catgory?: string | null;
  id_sous_catgory?: string | null;
  recommended?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export const getSupplierMachines = async (
  params?: SupplierCatalogListParams
): Promise<
  ApiResponse<{
    machines: UniqueDataItem[];
    total: number;
    hasMore?: boolean;
    nextCursor?: string | null;
    limit?: number;
  }>
> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/machines${buildSupplierCatalogQuery(params)}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch machines",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get machines error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const getAllSupplierMachines = async (
  params?: Omit<SupplierCatalogListParams, "cursor">
): Promise<ApiResponse<{ machines: UniqueDataItem[]; total: number }>> => {
  const allResult = await getSupplierMachines({
    ...params,
    all: true,
    limit: 10000,
    cursor: undefined,
  });
  if (allResult.success && allResult.data) {
    const machines = allResult.data.machines || [];
    const total = allResult.data.total ?? machines.length;
    if (!allResult.data.hasMore && machines.length >= total) {
      return { success: true, message: "OK", data: { machines, total } };
    }
    if (!allResult.data.hasMore && machines.length > 100) {
      return {
        success: true,
        message: "OK",
        data: { machines, total: Math.max(total, machines.length) },
      };
    }
  }

  const collected: UniqueDataItem[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  let total = 0;
  let lastError = allResult.message || "Failed to fetch machines";

  for (let page = 0; page < 500; page += 1) {
    const result = await getSupplierMachines({
      ...params,
      all: undefined,
      limit: 100,
      cursor,
    });
    if (!result.success || !result.data) {
      if (page === 0 && collected.length === 0) {
        return { success: false, message: result.message || lastError };
      }
      break;
    }

    lastError = result.message || lastError;
    total = result.data.total ?? total;
    const batch = result.data.machines || [];
    for (const machine of batch) {
      const id = String(machine.id);
      if (seen.has(id)) continue;
      seen.add(id);
      collected.push(machine);
    }

    if (!result.data.hasMore || !result.data.nextCursor || batch.length === 0) break;
    cursor = result.data.nextCursor;
  }

  return {
    success: true,
    message: "OK",
    data: {
      machines: collected,
      total: Math.max(total, collected.length),
    },
  };
};

export const getSupplierMachineById = async (
  machineId: string
): Promise<ApiResponse<{ machine: UniqueDataItem }>> => {
  try {
    const routeId = normalizeMongoObjectId(machineId);
    if (!routeId) {
      console.warn("[getSupplierMachineById] API rejected", {
        machineId,
        status: 400,
        reason: "Machine invalide",
      });
      return { success: false, message: "Machine invalide" };
    }
    const response = await apiFetch(
      `${getApiBaseUrl()}/machines/${encodeURIComponent(routeId)}`,
      {
        method: "GET",
        credentials: "include",
      }
    );
    const result = await response.json().catch(() => ({} as Record<string, unknown>));
    if (!response.ok) {
      const message =
        (typeof result?.message === "string" && result.message) ||
        "Failed to fetch machine";
      console.warn("[getSupplierMachineById] API rejected", {
        machineId: routeId,
        status: response.status,
        reason: message,
      });
      return {
        success: false,
        message,
      };
    }
    const data = result?.data;
    const machine =
      data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      (data as { machine?: unknown }).machine &&
      typeof (data as { machine?: unknown }).machine === "object"
        ? ((data as { machine: UniqueDataItem }).machine)
        : null;
    if (!machine) {
      console.warn("[getSupplierMachineById] missing machine in response", {
        machineId,
        reason: "response.data.machine is missing or invalid",
      });
      return { success: false, message: "Machine introuvable" };
    }
    const resolvedId = safeApiId((machine as UniqueDataItem & { _id?: unknown }).id) ||
      safeApiId((machine as UniqueDataItem & { _id?: unknown })._id) ||
      "";
    if (!resolvedId) {
      console.warn("[getSupplierMachineById] machine has no usable id", {
        machineId,
        reason: "machine.id and machine._id are empty",
      });
      return { success: false, message: "Machine invalide" };
    }
    return {
      success: true,
      message:
        (typeof result?.message === "string" && result.message) || "OK",
      data: {
        machine: { ...machine, id: resolvedId },
      },
    };
  } catch (error) {
    console.error("[getSupplierMachineById] crash", {
      machineId,
      error,
      reason: error instanceof Error ? error.message : String(error),
    });
    return {
      success: false,
      message: "Network error while fetching machine",
    };
  }
};

export const getSupplierServices = async (
  params?: SupplierCatalogListParams
): Promise<
  ApiResponse<{
    services: UniqueDataItem[];
    total: number;
    hasMore?: boolean;
    nextCursor?: string | null;
    limit?: number;
  }>
> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/services${buildSupplierCatalogQuery(params)}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch services",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get services error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const getAllSupplierServices = async (
  params?: Omit<SupplierCatalogListParams, "cursor">
): Promise<ApiResponse<{ services: UniqueDataItem[]; total: number }>> => {
  const allResult = await getSupplierServices({
    ...params,
    all: true,
    limit: 10000,
    cursor: undefined,
  });
  if (allResult.success && allResult.data) {
    const services = allResult.data.services || [];
    const total = allResult.data.total ?? services.length;
    if (!allResult.data.hasMore && services.length >= total) {
      return { success: true, message: "OK", data: { services, total } };
    }
    if (!allResult.data.hasMore && services.length > 100) {
      return {
        success: true,
        message: "OK",
        data: { services, total: Math.max(total, services.length) },
      };
    }
  }

  const collected: UniqueDataItem[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  let total = 0;
  let lastError = allResult.message || "Failed to fetch services";

  for (let page = 0; page < 500; page += 1) {
    const result = await getSupplierServices({
      ...params,
      all: undefined,
      limit: 100,
      cursor,
    });
    if (!result.success || !result.data) {
      if (page === 0 && collected.length === 0) {
        return { success: false, message: result.message || lastError };
      }
      break;
    }

    lastError = result.message || lastError;
    total = result.data.total ?? total;
    const batch = result.data.services || [];
    for (const service of batch) {
      const id = String(service.id);
      if (seen.has(id)) continue;
      seen.add(id);
      collected.push(service);
    }

    if (!result.data.hasMore || !result.data.nextCursor || batch.length === 0) break;
    cursor = result.data.nextCursor;
  }

  return {
    success: true,
    message: "OK",
    data: {
      services: collected,
      total: Math.max(total, collected.length),
    },
  };
};

export const getSupplierServiceById = async (
  serviceId: string
): Promise<ApiResponse<{ service: UniqueDataItem }>> => {
  try {
    const routeId = normalizeMongoObjectId(serviceId);
    if (!routeId) {
      console.warn("[getSupplierServiceById] API rejected", {
        serviceId,
        status: 400,
        reason: "Service invalide",
      });
      return { success: false, message: "Service invalide" };
    }
    const response = await apiFetch(
      `${getApiBaseUrl()}/services/${encodeURIComponent(routeId)}`,
      {
        method: "GET",
        credentials: "include",
      }
    );
    const result = await response.json().catch(() => ({} as Record<string, unknown>));
    if (!response.ok) {
      const message =
        (typeof result?.message === "string" && result.message) ||
        "Failed to fetch service";
      console.warn("[getSupplierServiceById] API rejected", {
        serviceId,
        status: response.status,
        reason: message,
      });
      return {
        success: false,
        message,
      };
    }
    const data = result?.data;
    const service =
      data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      (data as { service?: unknown }).service &&
      typeof (data as { service?: unknown }).service === "object"
        ? ((data as { service: UniqueDataItem }).service)
        : null;
    if (!service) {
      console.warn("[getSupplierServiceById] missing service in response", {
        serviceId,
        reason: "response.data.service is missing or invalid",
      });
      return { success: false, message: "Service introuvable" };
    }
    const resolvedId = safeApiId((service as UniqueDataItem & { _id?: unknown }).id) ||
      safeApiId((service as UniqueDataItem & { _id?: unknown })._id) ||
      "";
    if (!resolvedId) {
      console.warn("[getSupplierServiceById] service has no usable id", {
        serviceId,
        reason: "service.id and service._id are empty",
      });
      return { success: false, message: "Service invalide" };
    }
    return {
      success: true,
      message:
        (typeof result?.message === "string" && result.message) || "OK",
      data: {
        service: { ...service, id: resolvedId },
      },
    };
  } catch (error) {
    console.error("[getSupplierServiceById] crash", {
      serviceId,
      error,
      reason: error instanceof Error ? error.message : String(error),
    });
    return {
      success: false,
      message: "Network error while fetching service",
    };
  }
};

export type UpdateCatalogItemData = {
  unique_data: Record<string, string | number>;
  images?: File[];
  ficheTechnique?: File | null;
};

export const updateMachine = async (
  machineId: string,
  data: UpdateCatalogItemData
): Promise<ApiResponse<UniqueDataItem>> => {
  try {
    const formData = new FormData();
    formData.append("unique_data", JSON.stringify(data.unique_data || {}));
    if (data.images && Array.isArray(data.images)) {
      data.images.forEach((image) => formData.append("images", image));
    }
    if (data.ficheTechnique) {
      formData.append("ficheTechnique", data.ficheTechnique);
    }

    const response = await apiFetch(`${getApiBaseUrl()}/machines/${machineId}`, {
      method: "PUT",
      headers: {},
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to update machine",
        errors: errorData.errors || [],
      };
    }

    return await response.json();
  } catch (error) {
    devError("Update machine error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const deleteMachine = async (machineId: string): Promise<ApiResponse<null>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/machines/${machineId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to delete machine",
      };
    }

    return await response.json();
  } catch (error) {
    devError("Delete machine error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const updateService = async (
  serviceId: string,
  data: UpdateCatalogItemData
): Promise<ApiResponse<UniqueDataItem>> => {
  try {
    const formData = new FormData();
    formData.append("unique_data", JSON.stringify(data.unique_data || {}));
    if (data.images && Array.isArray(data.images)) {
      data.images.forEach((image) => formData.append("images", image));
    }
    if (data.ficheTechnique) {
      formData.append("ficheTechnique", data.ficheTechnique);
    }

    const response = await apiFetch(`${getApiBaseUrl()}/services/${serviceId}`, {
      method: "PUT",
      headers: {},
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to update service",
        errors: errorData.errors || [],
      };
    }

    return await response.json();
  } catch (error) {
    devError("Update service error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const deleteService = async (serviceId: string): Promise<ApiResponse<null>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/services/${serviceId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to delete service",
      };
    }

    return await response.json();
  } catch (error) {
    devError("Delete service error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Update a product
export const setCatalogOrderLimit = async (
  kind: "product" | "machine",
  itemId: string,
  maxOrderQty: number | null
): Promise<ApiResponse<{ id: string; maxOrderQty: number | null }>> => {
  try {
    const path =
      kind === "machine"
        ? `/machines/${itemId}/order-limit`
        : `/products/${itemId}/order-limit`;
    const response = await apiFetch(`${getApiBaseUrl()}${path}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ maxOrderQty }),
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible d'enregistrer la limite",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Set catalog order limit error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const updateProduct = async (
  productId: string,
  data: Partial<CreateProductData> & {
    images?: File[];
    video?: File;
    ficheTechnique?: File | null;
  }
): Promise<ApiResponse<Product>> => {
  try {
const formData = new FormData();
    
    // Append text fields
    if (data.name !== undefined) formData.append("name", data.name);
    if (data.purchasePrice != null && !Number.isNaN(Number(data.purchasePrice))) {
      formData.append("purchasePrice", String(data.purchasePrice));
    }
    if (data.sellingPrice != null && !Number.isNaN(Number(data.sellingPrice))) {
      formData.append("sellingPrice", String(data.sellingPrice));
    }
    if (data.quantity != null && !Number.isNaN(Number(data.quantity))) {
      formData.append("quantity", String(data.quantity));
    }
    if (data.category !== undefined) formData.append("category", data.category);
    if (data.deliveryTime !== undefined) formData.append("deliveryTime", data.deliveryTime);
    if (data.brand !== undefined) formData.append("brand", data.brand);
    if (data.productType !== undefined) formData.append("productType", data.productType);
    if (data.id_catgory) formData.append("id_catgory", data.id_catgory);
    if (data.id_sous_catgory) formData.append("id_sous_catgory", data.id_sous_catgory);

    // Append files
    if (data.images && Array.isArray(data.images)) {
      data.images.forEach((image) => {
        formData.append("images", image);
      });
    }
    if (data.video) {
      formData.append("video", data.video);
    }
    if (data.ficheTechnique) {
      formData.append("ficheTechnique", data.ficheTechnique);
    }

    const response = await apiFetch(`${getApiBaseUrl()}/products/${productId}`, {
      method: "PUT",
      headers: {},
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to update product",
        errors: errorData.errors || [],
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Update product error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Delete a product
export const deleteProduct = async (productId: string): Promise<ApiResponse<null>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/products/${productId}`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to delete product",
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Delete product error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export type CatalogRecommendKind = "product" | "machine" | "service";

/** Toggle (or set) the supplier "recommandé" flag for a catalog item. */
export const setCatalogItemRecommended = async (
  kind: CatalogRecommendKind,
  id: string,
  recommended?: boolean
): Promise<ApiResponse<{ id: string; recommended: boolean }>> => {
  try {
    const path =
      kind === "product"
        ? `/products/${id}/recommended`
        : kind === "machine"
          ? `/machines/${id}/recommended`
          : `/services/${id}/recommended`;
    const response = await apiFetch(`${getApiBaseUrl()}${path}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        typeof recommended === "boolean" ? { recommended } : {}
      ),
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to update recommendation",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Set catalog recommended error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Notification interfaces
export interface NotificationData {
  _id: string;
  idSender: {
    _id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
  idReceiver: string;
  type:
    | "order_status"
    | "new_order"
    | "system"
    | "subscription"
    | "chat"
    | "live_update"
    | "pre_reservation";
  message: string;
  /** Deep-link target (e.g. conversation id for chat) */
  refId?: string | null;
  isRead: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChatPeer {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  name: string;
}

export interface ChatConversation {
  id: string;
  clientId: string;
  supplierId: string;
  productId?: string | null;
  lastMessage: { text: string; senderId: string | null; at: string | null } | null;
  unread: number;
  /** Supplier view: conversation peer is a loyal lab */
  isLoyalPeer?: boolean;
  peer: ChatPeer | null;
  updatedAt?: string;
  createdAt?: string;
}

export type ChatCallOutcome = "answered" | "missed" | "rejected" | "cancelled";

export interface ChatCallMeta {
  callId: string;
  media: "audio" | "video";
  outcome: ChatCallOutcome;
  durationSec: number;
  callerId?: string | null;
  calleeId?: string | null;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  type?: "text" | "call";
  callMeta?: ChatCallMeta | null;
  clientMessageId?: string | null;
  createdAt: string;
}

export const listConversations = async (): Promise<
  ApiResponse<{ conversations: ChatConversation[]; unreadTotal: number }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/chats`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch conversations",
      };
    }
    return await response.json();
  } catch (error) {
    devError("List conversations error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const getOrCreateConversation = async (payload: {
  supplierId?: string;
  clientId?: string;
  productId?: string;
}): Promise<ApiResponse<{ conversation: ChatConversation; created: boolean }>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/chats`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to open conversation",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get or create conversation error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const getChatMessages = async (
  conversationId: string,
  before?: string
): Promise<ApiResponse<{ messages: ChatMessage[]; hasMore: boolean }>> => {
  try {
    const qs = before ? `?before=${encodeURIComponent(before)}` : "";
    const response = await apiFetch(
      `${getApiBaseUrl()}/chats/${conversationId}/messages${qs}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch messages",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get chat messages error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

/** Reliable send via HTTP (Socket.IO still fans out to the peer in realtime). */
export const sendChatMessage = async (
  conversationId: string,
  payload: { text: string; clientMessageId?: string }
): Promise<ApiResponse<{ message: ChatMessage }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/chats/${conversationId}/messages`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible d'envoyer le message",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Send chat message error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const markConversationRead = async (
  conversationId: string
): Promise<ApiResponse<{ unread: number }>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/chats/${conversationId}/read`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to mark conversation read",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Mark conversation read error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export type LiveRegistrant = {
  labId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  registeredAt: string;
};

export type LivePublication = {
  id: string;
  supplierId: string;
  topic: string;
  duration: number;
  description: string;
  aboutTalk: string;
  image?: string;
  recordRequested?: boolean;
  recording?: string;
  roomName?: string;
  startedAt?: string | null;
  endedAt?: string | null;
  durationWarningAt?: string | null;
  current_number: LiveRegistrant[];
  registeredCount?: number;
  startAt: string;
  status: "scheduled" | "live" | "ended" | "cancelled";
  createdAt: string;
  updatedAt: string;
  supplier?: {
    id: string;
    firstName: string;
    lastName: string;
    name: string;
  } | null;
  isRegistered?: boolean;
  canJoin?: boolean;
};

export type LiveKitSession = {
  token: string;
  roomName: string;
  url: string;
  expiresIn: number;
};

export type LiveDurationTiming = {
  startedAt: string | null;
  allowedMinutes: number;
  elapsedMinutes: number;
  remainingMinutes: number;
  graceSeconds: number;
  warningAt: string | null;
  graceEndsAt: string | null;
  status: "ok" | "warning" | "ended";
  serverNow: string;
  message?: string;
};

export type LiveComment = {
  id: string;
  liveId: string;
  userId: string;
  firstName: string;
  lastName: string;
  text: string;
  createdAt: string;
};

export type LiveDashboardData = {
  account: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    address: string;
    wilaya: string | null;
    role: string;
    status: boolean;
    createdAt: string;
  };
  subscription: {
    id: string;
    type: string;
    price: number;
    start: string;
    end: string;
    status: boolean;
    max_lives: number | null;
    livesRemaining: number | null;
    liveDurationMinutes: number | null;
  } | null;
  stats: {
    publicationsTotal: number;
    upcomingCount: number;
  };
  upcoming: LivePublication[];
};

export const getLiveDashboard = async (): Promise<
  ApiResponse<LiveDashboardData>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/lives/dashboard`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de charger le tableau de bord live",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get live dashboard error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const listMyLivePublications = async (): Promise<
  ApiResponse<{ lives: LivePublication[] }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/lives`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de charger les lives",
      };
    }
    return await response.json();
  } catch (error) {
    devError("List live publications error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const createLivePublication = async (payload: {
  topic: string;
  duration: number;
  description?: string;
  aboutTalk?: string;
  startAt: string;
  image?: File | null;
}): Promise<
  ApiResponse<{
    live: LivePublication;
    subscription: {
      max_lives: number | null;
      livesRemaining: number;
      liveDurationMinutes: number | null;
    };
  }>
> => {
  try {
    const formData = new FormData();
    formData.append("topic", payload.topic);
    formData.append("duration", String(payload.duration));
    formData.append("startAt", payload.startAt);
    if (payload.description) formData.append("description", payload.description);
    if (payload.aboutTalk) formData.append("aboutTalk", payload.aboutTalk);
    if (payload.image) formData.append("image", payload.image);

    const response = await apiFetch(`${getApiBaseUrl()}/lives`, {
      method: "POST",
      headers: {},
      body: formData,
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de créer la publication live",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Create live publication error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const getMyLiveById = async (
  liveId: string
): Promise<ApiResponse<{ live: LivePublication }>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/lives/${liveId}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de charger le live",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get my live by id error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const updateLivePublication = async (
  liveId: string,
  payload: {
    topic: string;
    duration: number;
    description?: string;
    aboutTalk?: string;
    startAt: string;
    image?: File | null;
    removeImage?: boolean;
  }
): Promise<
  ApiResponse<{ live: LivePublication; notifiedCount: number }>
> => {
  try {
    const formData = new FormData();
    formData.append("topic", payload.topic);
    formData.append("duration", String(payload.duration));
    formData.append("startAt", payload.startAt);
    if (payload.description !== undefined) {
      formData.append("description", payload.description);
    }
    if (payload.aboutTalk !== undefined) {
      formData.append("aboutTalk", payload.aboutTalk);
    }
    if (payload.removeImage) formData.append("removeImage", "true");
    if (payload.image) formData.append("image", payload.image);

    const response = await apiFetch(`${getApiBaseUrl()}/lives/${liveId}`, {
      method: "PUT",
      headers: {},
      body: formData,
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de mettre à jour le live",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Update live publication error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const deleteLivePublication = async (
  liveId: string
): Promise<ApiResponse<{ notifiedCount: number }>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/lives/${liveId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de supprimer le live",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Delete live publication error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const startLiveSession = async (
  liveId: string,
  options?: { record?: boolean }
): Promise<
  ApiResponse<{
    live: LivePublication;
    livekit: LiveKitSession;
    role: "host" | "viewer";
    notifiedCount: number;
    timing?: LiveDurationTiming;
  }>
> => {
  try {
    const body: Record<string, unknown> = {};
    if (typeof options?.record === "boolean") body.record = options.record;
    const response = await apiFetch(
      `${getApiBaseUrl()}/lives/${liveId}/start`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de démarrer le live",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Start live session error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const uploadLiveRecording = async (
  liveId: string,
  file: Blob,
  filename = "live-recording.webm",
  onProgress?: (percent: number) => void
): Promise<ApiResponse<{ live: LivePublication }>> => {
  try {
    const formData = new FormData();
    formData.append("recording", file, filename);
    const { uploadFormDataWithProgress } = await import(
      "@/lib/upload-with-progress"
    );
    const { ok, data } = await uploadFormDataWithProgress<{
      success?: boolean;
      message?: string;
      data?: { live: LivePublication };
    }>(`${getApiBaseUrl()}/lives/${liveId}/recording`, formData, onProgress);
    if (!ok || !data?.success) {
      return {
        success: false,
        message: data?.message || "Impossible d'envoyer l'enregistrement",
      };
    }
    return {
      success: true,
      message: data.message || "OK",
      data: data.data,
    };
  } catch (error) {
    devError("Upload live recording error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const joinLiveSession = async (
  liveId: string
): Promise<
  ApiResponse<{
    live: LivePublication;
    livekit: LiveKitSession;
    role: "host" | "viewer";
    timing?: LiveDurationTiming;
  }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/lives/${liveId}/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de rejoindre le live",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Join live session error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const endLiveSession = async (
  liveId: string
): Promise<ApiResponse<{ live: LivePublication; notifiedCount: number }>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/lives/${liveId}/end`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de terminer le live",
      };
    }
    return await response.json();
  } catch (error) {
    devError("End live session error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const checkLiveDuration = async (
  liveId: string
): Promise<ApiResponse<{ timing: LiveDurationTiming }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/lives/${liveId}/duration-check`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de vérifier la durée",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Check live duration error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const getLivePublicById = async (
  liveId: string
): Promise<ApiResponse<{ live: LivePublication }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/lives/${liveId}/public`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de charger le live",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get live public error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const getLiveComments = async (
  liveId: string
): Promise<ApiResponse<{ comments: LiveComment[] }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/lives/${liveId}/comments`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de charger les commentaires",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get live comments error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const postLiveComment = async (
  liveId: string,
  text: string
): Promise<ApiResponse<{ comment: LiveComment }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/lives/${liveId}/comments`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible d'envoyer le commentaire",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Post live comment error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const deleteLiveComment = async (
  liveId: string,
  commentId: string
): Promise<ApiResponse<{ liveId: string; commentId: string }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/lives/${liveId}/comments/${commentId}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de supprimer le commentaire",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Delete live comment error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

/** Upcoming lives for the public / lab Live page (not started yet). */
export const getUpcomingLives = async (): Promise<
  ApiResponse<{ lives: LivePublication[] }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/lives/upcoming`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de charger les lives",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get upcoming lives error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

/** Lab registers for a live publication. */
export const registerForLive = async (
  liveId: string
): Promise<
  ApiResponse<{ live: LivePublication; alreadyRegistered?: boolean }>
> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/lives/${liveId}/register`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Inscription impossible",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Register for live error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const getUnreadChatCount = async (): Promise<
  ApiResponse<{ unreadTotal: number }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/chats/unread-count`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch unread chat count",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get unread chat count error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Get notifications
export const getNotifications = async (unreadOnly: boolean = true): Promise<ApiResponse<{ notifications: NotificationData[]; unreadCount: number }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/notifications?unreadOnly=${unreadOnly}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch notifications",
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Get notifications error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Mark notification as read
export const markNotificationAsRead = async (notificationId: string): Promise<ApiResponse<NotificationData>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/notifications/${notificationId}/read`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to mark notification as read",
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Mark notification as read error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Mark all notifications as read
export const markAllNotificationsAsRead = async (): Promise<ApiResponse<null>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/notifications/read-all`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to mark all notifications as read",
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Mark all notifications as read error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Public product interfaces (for clients)
export interface PublicProduct {
  id: string;
  name: string;
  price: number; // selling price
  quantity: number;
  category: string;
  id_catgory?: string | null;
  id_sous_catgory?: string | null;
  deliveryTime: string;
  brand: string;
  productType: "Labo médical" | "labo d'ana pathologies";
  images: string[];
  video?: string;
  unique_data?: Record<string, unknown>;
  wilaya?: string | null;
  daira?: string | null;
  commune?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  recommended?: boolean;
  /** Supplier max qty per lab commande; null = no extra limit */
  maxOrderQty?: number | null;
  supplier: {
    id: string;
    name: string;
    email: string;
    phone: string;
    address: string;
    certife?: boolean;
    wilaya?: string | null;
    wilayas?: string[];
    coversAllWilayas?: boolean;
    deliveryNoteAll?: string;
    deliveryByWilaya?: Record<string, string>;
    usesFacturation?: boolean;
  } | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface SponsoredPublicProduct extends Omit<PublicProduct, "price"> {
  itemType?: "product" | "machine" | "service" | "fiche";
  price: number | null;
  sponsorEndDate: string;
  sponsorImage?: string | null;
  sponsorVideo?: string | null;
  isFiche?: boolean;
}

export const getSponsoredProducts = async (): Promise<
  ApiResponse<{ products: SponsoredPublicProduct[] }>
> => {
  return withCatalogRetry(async () => {
    try {
      const response = await apiFetch(`${getApiBaseUrl()}/sponsored-products`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return {
          success: false,
          message: errorData.message || `Failed to fetch sponsored products (${response.status})`,
        };
      }

      return await parseResponseJson(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.message || "Network error. Please check your connection.",
      };
    }
  });
};

export interface PublicPromotion {
  id: string;
  itemType?: CatalogItemType;
  id_product: string;
  id_product_free?: string | null;
  id_supplier?: string | null;
  price_discount: number;
  normal_price: number;
  min_quantity: number;
  start_day: string;
  end_day: string;
  discountPercent: number;
  product?: {
    id: string;
    name: string;
    price: number;
    /** Stock left; null when the item does not track stock. */
    quantity?: number | null;
    images: string[];
    brand?: string;
    category?: string;
    productType?: string;
    wilaya?: string;
    supplierName?: string;
  };
  freeProduct?: {
    id: string;
    name: string;
    price: number;
    images: string[];
    brand?: string;
    category?: string;
    productType?: string;
    wilaya?: string;
    supplierName?: string;
  };
}

export const getPublicPromotions = async (): Promise<
  ApiResponse<{ promotions: PublicPromotion[] }>
> => {
  return withCatalogRetry(async () => {
    try {
      const response = await apiFetch(`${getApiBaseUrl()}/public-promotions`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return {
          success: false,
          message: errorData.message || `Failed to fetch promotions (${response.status})`,
        };
      }

      return await parseResponseJson(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.message || "Network error. Please check your connection.",
      };
    }
  });
};

export interface PromotionAlert {
  hasNew: boolean;
  count: number;
  lastSeenPromotion: string | null;
}

/** Fired on window after the lab's promotions were marked as seen. */
export const PROMOTIONS_SEEN_EVENT = "promotions:seen";

export const getPromotionAlert = async (): Promise<ApiResponse<PromotionAlert>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/promotions/alert`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch promotion alert (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

/** Labs: stamp `last_seen_promotion` and clear the header alert. No-op for guests. */
export const markPromotionsSeen = async (): Promise<void> => {
  if (!hasAuthSessionHint()) return;
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/promotions/seen`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (response.ok && typeof window !== "undefined") {
      window.dispatchEvent(new Event(PROMOTIONS_SEEN_EVENT));
    }
  } catch {
    // Best effort — the alert simply stays until the next visit.
  }
};

export interface GroupSelleAlert {
  hasNew: boolean;
  count: number;
  lastSeenGroupSelle: string | null;
}

/** Fired on window after the lab's group sales were marked as seen. */
export const GROUP_SELLES_SEEN_EVENT = "group-selles:seen";

export const getGroupSelleAlert = async (): Promise<ApiResponse<GroupSelleAlert>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/group-selles/alert`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch group-sale alert (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

/** Labs: stamp `last_seen_group_selle` and clear the header alert. No-op for guests. */
export const markGroupSellesSeen = async (): Promise<void> => {
  if (!hasAuthSessionHint()) return;
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/group-selles/seen`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (response.ok && typeof window !== "undefined") {
      window.dispatchEvent(new Event(GROUP_SELLES_SEEN_EVENT));
    }
  } catch {
    // Best effort — the alert simply stays until the next visit.
  }
};

export interface GroupSelleProductInfo {
  id: string;
  name: string;
  brand: string;
  images: string[];
  category: string;
  stockQuantity: number;
  sellingPrice?: number;
  purchasePrice?: number;
  deliveryTime?: string;
  productType?: string;
  conditionnement?: string | null;
  wilaya?: string | null;
  daira?: string | null;
  commune?: string | null;
  unique_data?: Record<string, unknown>;
}

export interface GroupSelleItem {
  id: string;
  id_item: string;
  supplierId: string;
  qu: number;
  price_by_one: number;
  total: number;
  users: Array<{
    userId: string;
    quantity: number;
    joinedAt?: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
  }>;
  committedQuantity: number;
  remainingQuantity: number;
  progressPercent: number;
  status: "open" | "close";
  stockReserved?: boolean;
  start_time: string;
  end_time: string;
  product: GroupSelleProductInfo | null;
  createdAt?: string;
  updatedAt?: string;
  yourQuantity?: number;
  yourCost?: number;
}

export const getPublicGroupSelles = async (): Promise<
  ApiResponse<{ groupSelles: GroupSelleItem[]; total: number }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/group-selles/public`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      // Always revalidate, but let the browser keep a copy so unchanged polls get a 304.
      cache: "no-cache",
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch group sells",
      };
    }
    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const getSupplierGroupSelles = async (): Promise<
  ApiResponse<{ groupSelles: GroupSelleItem[]; total: number }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/group-selles`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch group sells",
      };
    }
    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const createGroupSelle = async (data: {
  id_item: string;
  qu: number;
  price_by_one: number;
  end_time: string;
  start_time: string;
}): Promise<ApiResponse<GroupSelleItem>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/group-selles`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || "Failed to create group sell",
      };
    }
    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const joinGroupSelle = async (
  groupSelleId: string,
  quantity: number
): Promise<ApiResponse<GroupSelleItem>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/group-selles/${groupSelleId}/join`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity }),
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || "Failed to join group sell",
      };
    }
    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export interface PublicCatalogItem {
  id: string;
  name: string;
  price: number;
  purchasePrice?: number;
  sellingPrice?: number;
  quantity: number;
  category: string;
  sousCategory?: string | null;
  /** Supplier max qty per lab commande; null = no extra limit */
  maxOrderQty?: number | null;
  id_catgory?: string | null;
  id_sous_catgory?: string | null;
  deliveryTime: string;
  brand: string;
  images: string[];
  unique_data?: Record<string, unknown>;
  wilaya?: string | null;
  daira?: string | null;
  commune?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  recommended?: boolean;
  supplier: {
    id: string;
    name: string;
    email: string;
    phone: string;
    address: string;
    certife?: boolean;
    wilaya?: string | null;
    wilayas?: string[];
    coversAllWilayas?: boolean;
    deliveryNoteAll?: string;
    deliveryByWilaya?: Record<string, string>;
    usesFacturation?: boolean;
  } | null;
  createdAt?: string;
  updatedAt?: string;
}

export const getPublicMachines = async (filters?: {
  categoryId?: string;
  sousCategoryId?: string;
  wilayaCode?: string;
  limit?: number;
  cursor?: string;
  /** Matches the "Famille" column of the catalog item (contains, case-insensitive). */
  famille?: string;
}): Promise<
  ApiResponse<{
    machines: PublicCatalogItem[];
    total: number;
    totalCount?: number;
    clientWilayaCode?: string | null;
    nextCursor?: string | null;
    hasMore?: boolean;
    limit?: number;
  }>
> => {
  return withCatalogRetry(async () => {
    try {
      const params = new URLSearchParams();
      if (filters?.categoryId) params.append("categoryId", filters.categoryId);
      if (filters?.sousCategoryId) params.append("sousCategoryId", filters.sousCategoryId);
      if (filters?.wilayaCode) params.append("wilayaCode", filters.wilayaCode);
      if (filters?.limit != null) params.append("limit", String(filters.limit));
      if (filters?.cursor) params.append("cursor", filters.cursor);
      if (filters?.famille?.trim()) params.append("famille", filters.famille.trim());
      const query = params.toString() ? `?${params.toString()}` : "";
      const response = await apiFetch(`${getApiBaseUrl()}/machines/public${query}`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return {
          success: false,
          message: errorData.message || "Failed to fetch machines",
        };
      }
      return await parseResponseJson(response);
    } catch (error) {
      if (!isAbortError(error)) {
        devWarn(
          "Get public machines:",
          isTransientNetworkError(error)
            ? "network unavailable (will retry or show empty)"
            : error instanceof Error
              ? error.message
              : error
        );
      }
      return {
        success: false,
        message: "Network error. Please check your connection.",
      };
    }
  });
};

export const getPublicServices = async (filters?: {
  categoryId?: string;
  sousCategoryId?: string;
  wilayaCode?: string;
  limit?: number;
  cursor?: string;
}): Promise<
  ApiResponse<{
    services: PublicCatalogItem[];
    total: number;
    totalCount?: number;
    clientWilayaCode?: string | null;
    nextCursor?: string | null;
    hasMore?: boolean;
    limit?: number;
  }>
> => {
  return withCatalogRetry(async () => {
    try {
      const params = new URLSearchParams();
      if (filters?.categoryId) params.append("categoryId", filters.categoryId);
      if (filters?.sousCategoryId) params.append("sousCategoryId", filters.sousCategoryId);
      if (filters?.wilayaCode) params.append("wilayaCode", filters.wilayaCode);
      if (filters?.limit != null) params.append("limit", String(filters.limit));
      if (filters?.cursor) params.append("cursor", filters.cursor);
      const query = params.toString() ? `?${params.toString()}` : "";
      const response = await apiFetch(`${getApiBaseUrl()}/services/public${query}`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return {
          success: false,
          message: errorData.message || "Failed to fetch services",
        };
      }
      return await parseResponseJson(response);
    } catch (error) {
      if (!isAbortError(error)) {
        devWarn(
          "Get public services:",
          isTransientNetworkError(error)
            ? "network unavailable (will retry or show empty)"
            : error instanceof Error
              ? error.message
              : error
        );
      }
      return {
        success: false,
        message: "Network error. Please check your connection.",
      };
    }
  });
};

export const getPublicMachineById = async (
  id: string
): Promise<ApiResponse<PublicCatalogItem>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/machines/public/${id}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch machine",
      };
    }
    const result = await response.json();
    return { success: true, data: result.data, message: result.message };
  } catch (error) {
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const getPublicServiceById = async (
  id: string
): Promise<ApiResponse<PublicCatalogItem>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/services/public/${id}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch service",
      };
    }
    const result = await response.json();
    return { success: true, data: result.data, message: result.message };
  } catch (error) {
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Get all products (public - for clients)
export const getAllProducts = async (filters?: {
  categoryId?: string;
  sousCategoryId?: string;
  wilayaCode?: string;
  limit?: number;
  cursor?: string;
  hasQuantity?: boolean;
  /** Only items with stock above 0 (server-side). */
  inStock?: boolean;
  /** Matches the "Famille" column of the catalog item (contains, case-insensitive). */
  famille?: string;
}): Promise<
  ApiResponse<{
    products: PublicProduct[];
    total: number;
    totalCount?: number;
    clientWilayaCode?: string | null;
    nextCursor?: string | null;
    hasMore?: boolean;
    limit?: number;
  }>
> => {
  return withCatalogRetry(async () => {
    try {
      const params = new URLSearchParams();
      if (filters?.categoryId) params.append("categoryId", filters.categoryId);
      if (filters?.sousCategoryId) params.append("sousCategoryId", filters.sousCategoryId);
      if (filters?.wilayaCode) params.append("wilayaCode", filters.wilayaCode);
      if (filters?.limit != null) params.append("limit", String(filters.limit));
      if (filters?.cursor) params.append("cursor", filters.cursor);
      if (filters?.hasQuantity) params.append("hasQuantity", "1");
      if (filters?.inStock) params.append("inStock", "1");
      if (filters?.famille?.trim()) params.append("famille", filters.famille.trim());
      const query = params.toString() ? `?${params.toString()}` : "";

      const response = await apiFetch(`${getApiBaseUrl()}/products/public${query}`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return {
          success: false,
          message: errorData.message || "Failed to fetch products",
        };
      }

      return await parseResponseJson(response);
    } catch (error) {
      if (!isAbortError(error)) {
        devWarn(
          "Get all products:",
          isTransientNetworkError(error)
            ? "network unavailable (will retry or show empty)"
            : error instanceof Error
              ? error.message
              : error
        );
      }
      return {
        success: false,
        message: "Network error. Please check your connection.",
      };
    }
  });
};

// Get product by ID (public - for clients)
export const getProductById = async (id: string): Promise<ApiResponse<PublicProduct>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/products/public/${id}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch product",
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Get product by ID error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Supplier Statistics interfaces
export interface SupplierStatistics {
  totalRevenue: number;
  totalProductsSold: number;
  totalOrders: number;
  totalClients: number;
  ordersByStatus: {
    "en cours": number;
    "on route": number;
    "arrived": number;
  };
  recentOrders: Array<{
    _id: string;
    total: number;
    status: "en cours" | "on route" | "arrived";
    productsCount: number;
    buyer: {
      firstName: string;
      lastName: string;
      email: string;
    } | null;
    createdAt: string;
  }>;
  ordersGrowth: number;
}

// Get supplier statistics
export const getSupplierStatistics = async (): Promise<ApiResponse<SupplierStatistics>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/commandes/supplier/statistics`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch statistics",
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Get supplier statistics error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export type StatsPeriod = "1m" | "3m" | "6m" | "1y";
/** @deprecated Prefer StatsPeriod — kept for labo page imports */
export type ClientStatsPeriod = StatsPeriod;

// Detailed Supplier Statistics interfaces
export interface DetailedSupplierStatistics {
  period?: StatsPeriod;
  periodLabel?: string;
  periodStart?: string;
  periodEnd?: string;
  periodRangeLabel?: string;
  totalRevenue: number;
  totalProductsSold: number;
  totalOrders: number;
  totalClients: number;
  monthlyRevenue: { [key: string]: number };
  monthlyOrders?: { [key: string]: number };
  dailyRevenue: { [key: string]: number };
  dailyRevenueMonth?: string;
  bestProducts: Array<{
    name: string;
    quantity: number;
    revenue: number;
    orders: number;
  }>;
  topCustomers: Array<{
    buyer: {
      _id: string;
      firstName: string;
      lastName: string;
      email: string;
    };
    totalSpent: number;
    ordersCount: number;
    productsCount: number;
  }>;
  ordersByStatus: {
    "en attente"?: number;
    refusée?: number;
    "en cours": number;
    "on route": number;
    arrived: number;
  };
  revenueByStatus: {
    "en attente"?: number;
    refusée?: number;
    "en cours": number;
    "on route": number;
    arrived: number;
  };
  comparison?: {
    currentMonthRevenue: number;
    previousMonthRevenue: number;
    currentMonthOrders: number;
    previousMonthOrders: number;
    revenueChange: number;
    ordersChange: number;
  };
  topProductsByRevenue?: Array<{
    name: string;
    revenue: number;
  }>;
}

export interface DetailedClientStatistics {
  period?: ClientStatsPeriod;
  periodLabel?: string;
  periodStart?: string;
  periodEnd?: string;
  periodRangeLabel?: string;
  totalSpent: number;
  totalItemsBought: number;
  totalOrders: number;
  totalSuppliers: number;
  monthlySpend: { [key: string]: number };
  monthlyOrders: { [key: string]: number };
  dailySpend: { [key: string]: number };
  dailySpendMonth?: string;
  topProducts: Array<{
    name: string;
    quantity: number;
    spent: number;
    orders: number;
    itemType: string;
  }>;
  topProductsBySpend: Array<{ name: string; spent: number }>;
  topSuppliers: Array<{
    supplier: {
      _id: string;
      firstName?: string;
      lastName?: string;
      email?: string;
    };
    totalSpent: number;
    ordersCount: number;
    itemsCount: number;
  }>;
  ordersByStatus: {
    "en attente": number;
    refusée: number;
    "en cours": number;
    "on route": number;
    arrived: number;
  };
  spendByStatus: {
    "en attente": number;
    refusée: number;
    "en cours": number;
    "on route": number;
    arrived: number;
  };
  bySource: { cart: number; group_sell: number };
  comparison?: {
    currentMonthSpend: number;
    previousMonthSpend: number;
    currentMonthOrders: number;
    previousMonthOrders: number;
    spendChange: number;
    ordersChange: number;
  };
}

/** Labo client — statistics from their own réserves / commandes */
export const getClientDetailedStatistics = async (
  period: ClientStatsPeriod = "1m"
): Promise<ApiResponse<DetailedClientStatistics>> => {
  try {
    const url = `${getApiBaseUrl()}/commandes/client/statistics/detailed?period=${period}`;

    const response = await apiFetch(url, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch client statistics",
      };
    }

    return await response.json();
  } catch (error) {
    devError("Get client detailed statistics error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Get detailed supplier statistics
export const getSupplierDetailedStatistics = async (
  period: StatsPeriod = "1m"
): Promise<ApiResponse<DetailedSupplierStatistics>> => {
  try {
    const url = `${getApiBaseUrl()}/commandes/supplier/statistics/detailed?period=${period}`;

    const response = await apiFetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch detailed statistics",
      };
    }

    const result = await response.json();
    return result;
  } catch (error) {
    devError("Get detailed supplier statistics error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export interface SupplierBuyerSummary {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  profileImage?: string | null;
  totalSpent: number;
  ordersCount: number;
  productsCount: number;
  lastOrderAt: string | null;
  /** Marked loyal by this supplier (loyalties table) */
  isLoyal?: boolean;
}

export interface LoyaltyRecord {
  id: string;
  id_supplier: string;
  id_client: string;
  createdAt?: string | null;
}

/** One loyal client row from GET /loyalties (with lab profile + purchase stats). */
export interface LoyalClientRow extends LoyaltyRecord {
  client: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    laboType: string | null;
    wilaya: string | null;
  };
  totalSpent: number;
  ordersCount: number;
  productsCount: number;
  lastOrderAt: string | null;
  isLoyal: true;
}

export interface SupplierBuyerStatistics {
  period?: StatsPeriod;
  periodLabel?: string;
  periodStart?: string;
  periodEnd?: string;
  periodRangeLabel?: string;
  buyer: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    laboType?: string | null;
    wilaya?: string | null;
    profileImage?: string | null;
  };
  totalSpent: number;
  totalItemsBought: number;
  totalOrders: number;
  monthlySpend: { [key: string]: number };
  monthlyOrders: { [key: string]: number };
  topProducts: Array<{
    name: string;
    quantity: number;
    revenue: number;
    orders: number;
    itemType: string;
  }>;
  ordersByStatus: {
    "en attente": number;
    refusée: number;
    "en cours": number;
    "on route": number;
    arrived: number;
  };
  recentOrders: Array<{
    id: string;
    total: number;
    status: string;
    createdAt: string;
    itemsCount: number;
    products: Array<{
      name: string;
      quantity: number;
      price: number;
      itemType: string;
    }>;
  }>;
}

/** Supplier: all labs that bought from them */
export const getSupplierBuyers = async (
  q?: string
): Promise<ApiResponse<{ buyers: SupplierBuyerSummary[]; total: number }>> => {
  try {
    const params = new URLSearchParams();
    if (q?.trim()) params.set("q", q.trim());
    const qs = params.toString();
    const url = `${getApiBaseUrl()}/commandes/supplier/buyers${qs ? `?${qs}` : ""}`;
    const response = await apiFetch(url, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch buyers",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get supplier buyers error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

/** Mark a buying lab as loyal client */
export const addLoyalClient = async (
  clientId: string
): Promise<ApiResponse<{ loyalty: LoyaltyRecord }>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/loyalties`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id_client: clientId }),
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible d'ajouter le client fidèle",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Add loyal client error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

/** Remove loyal status for a lab */
export const removeLoyalClient = async (
  clientId: string
): Promise<ApiResponse<{ loyalty: LoyaltyRecord }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/loyalties/${encodeURIComponent(clientId)}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de retirer le client fidèle",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Remove loyal client error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

/** Supplier: all labs marked as loyal clients (optional name/email filter). */
export const getLoyalClients = async (
  q?: string
): Promise<ApiResponse<{ loyalties: LoyalClientRow[]; total: number }>> => {
  try {
    const params = new URLSearchParams();
    if (q?.trim()) params.set("q", q.trim());
    const qs = params.toString();
    const response = await apiFetch(`${getApiBaseUrl()}/loyalties${qs ? `?${qs}` : ""}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de charger les clients fidèles",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get loyal clients error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

/** Supplier: ids of labs marked as loyal clients. */
export const getLoyalClientIds = async (): Promise<ApiResponse<{ clientIds: string[] }>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/loyalties/ids`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de charger les clients fidèles",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get loyal client ids error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

/** Supplier: detailed stats for one buyer lab */
export const getSupplierBuyerStatistics = async (
  buyerId: string,
  period: StatsPeriod = "1y"
): Promise<ApiResponse<SupplierBuyerStatistics>> => {
  try {
    const url = `${getApiBaseUrl()}/commandes/supplier/buyers/${encodeURIComponent(buyerId)}/statistics?period=${period}`;
    const response = await apiFetch(url, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch buyer statistics",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get supplier buyer statistics error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Admin Statistics interfaces
export interface AdminStatistics {
  totalRevenue?: number;
  totalUsers: number;
  totalClients: number;
  totalSuppliers: number;
  totalOrders: number;
  totalProducts?: number;
  totalProblems?: number;
  unreadProblems?: number;
  isLimited?: boolean;
  recentOrders: Array<{
    id: string;
    customer: string;
    supplier: string;
    productCount: number;
    amount: number;
    status: "en cours" | "on route" | "arrived";
    date: string;
  }>;
  growth?: {
    revenue: {
      current: number;
      previous: number;
      percentage: number;
    };
    orders: {
      current: number;
      previous: number;
      percentage: number;
    };
  };
}

export interface DetailedAdminStatistics {
  monthlyRevenue: Array<{
    month: string;
    revenue: number;
    orders: number;
  }>;
  dailyRevenue: Array<{
    date: string;
    revenue: number;
    orders: number;
  }>;
  ordersByStatus: Array<{
    status: string;
    count: number;
    revenue: number;
  }>;
  usersByRole: Array<{
    role: string;
    count: number;
  }>;
  usersByStatus: Array<{
    status: string;
    count: number;
  }>;
  productsByCategory: Array<{
    category: string;
    count: number;
  }>;
  productsByType: Array<{
    type: string;
    count: number;
  }>;
  topSuppliers: Array<{
    supplierName: string;
    totalRevenue: number;
    orderCount: number;
  }>;
  topProducts: Array<{
    name: string;
    totalQuantity: number;
    totalRevenue: number;
  }>;
  isLimited?: boolean;
}

// Get admin statistics
export const getAdminStatistics = async (): Promise<ApiResponse<AdminStatistics>> => {
  try {
const url = `${getApiBaseUrl()}/admin/statistics`;
    devLog("Fetching admin statistics from:", url);

    const response = await apiFetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      devError("Admin statistics error response:", response.status, errorData);
      return {
        success: false,
        message: errorData.message || `Failed to fetch admin statistics (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get admin statistics error:", error);
    devError("Error details:", {
      message: error.message,
      stack: error.stack,
      API_BASE_URL: getApiBaseUrl(),
    });
    return {
      success: false,
      message: error.message || "Network error. Please check your connection and ensure the server is running.",
    };
  }
};

// Get detailed admin statistics for charts
export const getDetailedAdminStatistics = async (): Promise<ApiResponse<DetailedAdminStatistics>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/statistics/detailed`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch detailed statistics (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get detailed admin statistics error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export interface AdminStatsUserSummary {
  id: string;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  phone: string;
  role: "client" | "supplier" | "supplier_Onlylive" | "supplier_services";
  status: boolean;
  certife?: boolean;
  laboType?: string | null;
  wilaya?: string | null;
  profileImage?: string | null;
  ordersCount: number;
  totalAmount: number;
  catalogCount: number;
  lastOrderAt: string | null;
  createdAt: string;
}

export interface AdminStatsUsersResponse {
  users: AdminStatsUserSummary[];
  pagination: {
    currentPage: number;
    totalPages: number;
    totalCount: number;
    limit: number;
  };
  filters: {
    roleCounts: { client?: number; supplier?: number; [key: string]: number | undefined };
  };
}

export interface AdminUserStatistics {
  period?: StatsPeriod;
  periodLabel?: string;
  periodStart?: string;
  periodEnd?: string;
  periodRangeLabel?: string;
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    role: "client" | "supplier" | "supplier_Onlylive" | "supplier_services";
    status: boolean;
    laboType?: string | null;
    wilaya?: string | null;
    address?: string | null;
    certife?: boolean;
    profileImage?: string | null;
    createdAt?: string;
  };
  totalAmount: number;
  totalItems: number;
  totalOrders: number;
  totalPartners: number;
  monthlyAmount: { [key: string]: number };
  monthlyOrders: { [key: string]: number };
  ordersByStatus: {
    "en attente": number;
    refusée: number;
    "en cours": number;
    "on route": number;
    arrived: number;
  };
  topProducts: Array<{
    name: string;
    quantity: number;
    amount: number;
    orders: number;
    itemType: string;
  }>;
  topPartners: Array<{
    partner: { id: string; firstName: string; lastName: string; email: string };
    totalAmount: number;
    ordersCount: number;
    itemsCount: number;
  }>;
  catalog: { products: number; machines: number; services: number } | null;
  subscription: {
    type: string;
    price: number;
    start: string;
    end: string;
    status: boolean;
  } | null;
  comparison?: {
    currentAmount: number;
    previousAmount: number;
    currentOrders: number;
    previousOrders: number;
    amountChange: number;
    ordersChange: number;
  };
  recentOrders: Array<{
    id: string;
    total: number;
    status: string;
    createdAt: string;
    itemsCount: number;
    partnerName: string;
  }>;
}

/** Admin: list labs + suppliers for the statistics page */
export const getAdminUsersForStatistics = async (filters?: {
  role?: "all" | "client" | "supplier";
  search?: string;
  page?: number;
  limit?: number;
}): Promise<ApiResponse<AdminStatsUsersResponse>> => {
  try {
    const params = new URLSearchParams();
    if (filters?.role && filters.role !== "all") params.append("role", filters.role);
    if (filters?.search) params.append("search", filters.search);
    if (filters?.page) params.append("page", String(filters.page));
    if (filters?.limit) params.append("limit", String(filters.limit));
    const qs = params.toString();
    const response = await apiFetch(
      `${getApiBaseUrl()}/admin/statistics/users${qs ? `?${qs}` : ""}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch users for statistics",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get admin users for statistics error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

/** Admin: detailed stats + charts for one lab or supplier */
export const getAdminUserStatistics = async (
  userId: string,
  period: StatsPeriod = "1y"
): Promise<ApiResponse<AdminUserStatistics>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/admin/statistics/users/${encodeURIComponent(userId)}?period=${period}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch user statistics",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get admin user statistics error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

// Admin Users interfaces
export interface AdminUser {
  id: string;
  firstName: string;
  lastName: string;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  role: "client" | "supplier";
  status: boolean;
  certife?: boolean;
  laboType?: string;
  profileImage?: string | null;
  ordersCount: number;
  /** Suppliers only; null for other roles. */
  listingQuota?: ListingQuota | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUsersResponse {
  users: AdminUser[];
  pagination: {
    currentPage: number;
    totalPages: number;
    totalCount: number;
    limit: number;
  };
  filters: {
    roleCounts: {
      [key: string]: number;
    };
  };
}

// Get all users for admin with filtering
export const getAdminUsers = async (
  filters?: {
    role?: string;
    search?: string;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
  }
): Promise<ApiResponse<AdminUsersResponse>> => {
  try {
// Build query string
    const params = new URLSearchParams();
    if (filters?.role) params.append("role", filters.role);
    if (filters?.search) params.append("search", filters.search);
    if (filters?.page) params.append("page", filters.page.toString());
    if (filters?.limit) params.append("limit", filters.limit.toString());
    if (filters?.sortBy) params.append("sortBy", filters.sortBy);
    if (filters?.sortOrder) params.append("sortOrder", filters.sortOrder);

    const url = `${getApiBaseUrl()}/admin/users${params.toString() ? `?${params.toString()}` : ""}`;

    const response = await apiFetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch admin users (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get admin users error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Update user status (block/unblock)
export const updateUserStatus = async (
  userId: string,
  status: boolean
): Promise<ApiResponse<{ id: string; status: boolean }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/users/${userId}/status`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify({ status }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to update user status (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Update user status error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Update supplier certife (admin only)
export const updateUserCertife = async (
  userId: string,
  certife: boolean
): Promise<ApiResponse<{ id: string; certife: boolean }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/users/${userId}/certife`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify({ certife }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to update certife (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

/** Permanently delete a client or supplier (supplier cascade-deletes catalog items). */
export const deleteAdminUser = async (
  userId: string
): Promise<
  ApiResponse<{
    id: string;
    role: string;
    deletedProducts: number;
    deletedMachines: number;
    deletedServices: number;
    deletedGroupSelles: number;
    deletedAbonnements?: number;
  }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/admin/users/${userId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to delete user (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Admin Orders interfaces
export interface AdminOrder {
  id: string;
  orderNumber: string;
  customer: string;
  customerEmail?: string;
  supplier: string;
  supplierEmail?: string;
  products: Array<{
    name: string;
    quantity: number;
    price: number;
  }>;
  productCount: number;
  totalAmount: number;
  status: "en cours" | "on route" | "arrived";
  createdAt: string;
  updatedAt: string;
}

export interface AdminOrdersResponse {
  orders: AdminOrder[];
  pagination: {
    currentPage: number;
    totalPages: number;
    totalCount: number;
    limit: number;
  };
  filters: {
    statusCounts: {
      [key: string]: number;
    };
  };
}

// Get all orders for admin with filtering
export const getAdminOrders = async (
  filters?: {
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
  }
): Promise<ApiResponse<AdminOrdersResponse>> => {
  try {
// Build query string
    const params = new URLSearchParams();
    if (filters?.status) params.append("status", filters.status);
    if (filters?.search) params.append("search", filters.search);
    if (filters?.page) params.append("page", filters.page.toString());
    if (filters?.limit) params.append("limit", filters.limit.toString());
    if (filters?.sortBy) params.append("sortBy", filters.sortBy);
    if (filters?.sortOrder) params.append("sortOrder", filters.sortOrder);

    const url = `${getApiBaseUrl()}/admin/orders${params.toString() ? `?${params.toString()}` : ""}`;
    devLog("Fetching admin orders from:", url);

    const response = await apiFetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      devError("Admin orders error response:", response.status, errorData);
      return {
        success: false,
        message: errorData.message || `Failed to fetch admin orders (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get admin orders error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection and ensure the server is running.",
    };
  }
};

// Admin Profile interfaces
export interface AdminProfile {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  role: string;
  status: boolean;
  profileImage: string | null;
  createdAt: string;
  updatedAt: string;
}

// Get admin profile
export const getAdminProfile = async (): Promise<ApiResponse<AdminProfile>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/profile`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch admin profile (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get admin profile error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Update admin profile
export const updateAdminProfile = async (data: {
  firstName: string;
  lastName: string;
  phone?: string;
  address?: string;
}): Promise<ApiResponse<AdminProfile>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/profile`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to update admin profile (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Update admin profile error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Update admin password
export const updateAdminPassword = async (data: {
  currentPassword: string;
  newPassword: string;
}): Promise<ApiResponse<null>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/password`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to update password (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Update admin password error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Upload admin profile image
export const uploadAdminProfileImage = async (file: File): Promise<ApiResponse<{ id: string; image: string }>> => {
  try {
const formData = new FormData();
    formData.append("image", file);

    const response = await apiFetch(`${getApiBaseUrl()}/admin/profile-image`, {
      method: "POST",
      headers: {},
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to upload profile image (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Upload admin profile image error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Get admin profile image
export const getAdminProfileImage = async (): Promise<ApiResponse<{ id: string; image: string }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/profile-image`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch profile image (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get admin profile image error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Admin Management Interfaces
export interface AdminData {
  _id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  role: string;
  status: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminListResponse {
  admins: AdminData[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface CreateAdminData {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  phone: string;
  address: string;
  role?: "admin" | "sou-admin";
}

// Get all admins
export const getAllAdmins = async (
  filters?: {
    search?: string;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
  }
): Promise<ApiResponse<AdminListResponse>> => {
  try {
const params = new URLSearchParams();
    if (filters?.search) params.append("search", filters.search);
    if (filters?.page) params.append("page", filters.page.toString());
    if (filters?.limit) params.append("limit", filters.limit.toString());
    if (filters?.sortBy) params.append("sortBy", filters.sortBy);
    if (filters?.sortOrder) params.append("sortOrder", filters.sortOrder);

    const response = await apiFetch(`${getApiBaseUrl()}/admin/admins?${params.toString()}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch admins (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get all admins error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Create new admin
export const createAdmin = async (data: CreateAdminData): Promise<ApiResponse<AdminData>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/admins`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to create admin (${response.status})`,
        errors: errorData.errors,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Create admin error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Update admin status
export const updateAdminStatus = async (
  adminId: string,
  status: boolean
): Promise<ApiResponse<AdminData>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/admins/${adminId}/status`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify({ status }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to update admin status (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Update admin status error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Subscription Interfaces
export interface ChosenSubscription {
  userFavId: string;
  typeId: string;
  name: string;
  description?: string;
  time: number;
  price: number;
  sponsorsPerMonth?: number;
  sponsorDurationHours?: number;
}

export interface SubscriptionUser {
  _id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  role: string;
  status: boolean;
  createdAt: string;
  chosenSubscription?: ChosenSubscription | null;
}

export interface Subscription {
  _id: string;
  id_user: {
    _id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone?: string;
    role?: string;
  };
  type: string;
  price: number;
  sponsorsPerMonth?: number;
  sponsorsAllocated?: number;
  sponsorDurationHours?: number;
  start: string;
  end: string;
  status: "active" | "ended";
  createdAt: string;
  updatedAt: string;
}

export interface CreateSubscriptionData {
  id_user: string;
  typeId?: string; // New: subscription type ID (preferred)
  type?: string; // Old: subscription type name (for backward compatibility)
  price?: number; // Optional if typeId is provided
  start: string;
  end?: string; // Optional if typeId is provided (will be auto-calculated)
}

export interface UpdateSubscriptionData {
  type?: string;
  price?: number;
  start?: string;
  end?: string;
  status?: boolean;
  sponsorsPerMonth?: number;
  sponsorsAllocated?: number;
  sponsorDurationHours?: number;
}

// Get users with status false for subscriptions
export const getUsersForSubscription = async (): Promise<ApiResponse<{ users: SubscriptionUser[] }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/subscriptions/users`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch users (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get users for subscription error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Create subscription
export const createSubscription = async (data: CreateSubscriptionData): Promise<ApiResponse<Subscription>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/subscriptions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to create subscription (${response.status})`,
        errors: errorData.errors,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Create subscription error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Activate subscription from user's hand-to-hand choice (user_fav)
export const changeUserSubscriptionPlan = async (
  userId: string,
  typeId: string
): Promise<ApiResponse<Subscription & { previousType?: string | null }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/admin/subscriptions/users/${encodeURIComponent(userId)}/change-plan`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ typeId }),
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || "Impossible de changer l'abonnement",
        errors: result.errors,
      };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message:
        error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export const activateSubscriptionFromUserChoice = async (
  userId: string
): Promise<ApiResponse<Subscription>> => {
  try {
const response = await apiFetch(
      `${getApiBaseUrl()}/admin/subscriptions/users/${userId}/activate-choice`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",},
      }
    );

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to activate subscription (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

// Get all subscriptions
export const getAllSubscriptions = async (): Promise<ApiResponse<{ subscriptions: Subscription[] }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/subscriptions`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch subscriptions (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get all subscriptions error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Update subscription
export const updateSubscription = async (
  subscriptionId: string,
  data: UpdateSubscriptionData
): Promise<ApiResponse<Subscription>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/subscriptions/${subscriptionId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to update subscription (${response.status})`,
        errors: errorData.errors,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Update subscription error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

/** Permanently delete one subscription (abonnement). */
export const deleteSubscription = async (
  subscriptionId: string
): Promise<ApiResponse<{ id: string }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/admin/subscriptions/${subscriptionId}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      }
    );

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to delete subscription (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Subscription Type Interfaces
/** Who can buy a plan. Lab plans only have a price and a duration. */
export type SubscriptionAudience =
  | "supplier"
  | "labo"
  | "live_creator"
  | "supplier_services";

export interface SubscriptionType {
  id: string;
  type: SubscriptionAudience;
  name: string;
  description?: string;
  time: number; // Duration in days
  price: number;
  sponsorsPerMonth?: number;
  /** Duration of each included free sponsor, in hours */
  sponsorDurationHours?: number;
  /** Max listings (products + machines + services). null = not set (legacy type, no limit). */
  max_products?: number | null;
  /** Live-creator plans: how many lives are included. */
  max_lives?: number | null;
  /** Live-creator plans: max duration of each live, in minutes. */
  liveDurationMinutes?: number | null;
  /** Visible in public choose-subscription / register. Admin assign ignores this. */
  isPublic?: boolean;
  /** Supplier may browse and message all platform labs */
  canSeeAllLabs?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSubscriptionTypeData {
  type: SubscriptionAudience;
  name: string;
  description?: string;
  time: number;
  price: number;
  sponsorsPerMonth?: number;
  sponsorDurationHours?: number;
  /** Required for supplier plans, ignored for lab / live plans */
  max_products?: number;
  /** Required for live_creator plans */
  max_lives?: number;
  /** Required for live_creator plans (minutes per live) */
  liveDurationMinutes?: number;
  /** Default true — show plan to users when choosing a subscription */
  isPublic?: boolean;
  /** Supplier may browse and message all platform labs */
  canSeeAllLabs?: boolean;
}

export interface UpdateSubscriptionTypeData {
  type?: SubscriptionAudience;
  name?: string;
  description?: string;
  time?: number;
  price?: number;
  sponsorsPerMonth?: number;
  sponsorDurationHours?: number;
  max_products?: number;
  max_lives?: number;
  liveDurationMinutes?: number;
  isPublic?: boolean;
  canSeeAllLabs?: boolean;
}

/** Supplier listing quota from the active subscription. `max`/`remaining` null = no limit. */
export interface ListingQuota {
  hasActiveSubscription: boolean;
  subscriptionType: string | null;
  max: number | null;
  used: number;
  remaining: number | null;
}

export interface ListingQuotaStatus {
  quota: ListingQuota;
  canAdd: boolean;
  message: string | null;
  /** Active plan allows browsing / messaging all platform labs */
  canSeeAllLabs?: boolean;
}

export interface PlatformLab {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  wilaya: string;
  commune: string;
  daira: string;
  address: string;
  laboType: string;
}

export interface ExcelListingQuotaCheck {
  rows: number;
  canImport: boolean;
  quota: ListingQuota;
  message: string | null;
}

/** Supplier: live count of listings vs. the active subscription's max_products. */
export const getMyListingQuota = async (): Promise<ApiResponse<ListingQuotaStatus>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/supplier/listing-quota`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: data.message || "Impossible de vérifier votre quota d'annonces",
      };
    }
    return data;
  } catch (error) {
    devError("Get listing quota error:", error);
    return { success: false, message: "Network error. Please check your connection." };
  }
};

/** Supplier: all active labs on the platform (requires plan.canSeeAllLabs). */
export const getPlatformLabs = async (
  q?: string
): Promise<ApiResponse<{ labs: PlatformLab[]; total: number }>> => {
  try {
    const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
    const response = await apiFetch(`${getApiBaseUrl()}/supplier/platform-labs${qs}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: data.message || "Impossible de charger les laboratoires",
      };
    }
    return data;
  } catch (error) {
    devError("Get platform labs error:", error);
    return { success: false, message: "Network error. Please check your connection." };
  }
};

/** Supplier: count the Excel rows and compare with the remaining quota (nothing is imported). */
export const checkExcelListingQuota = async (
  file: File
): Promise<ApiResponse<ExcelListingQuotaCheck>> => {
  try {
    const formData = new FormData();
    formData.append("excelFile", file);
    const response = await apiFetch(`${getApiBaseUrl()}/supplier/listing-quota/excel-check`, {
      method: "POST",
      headers: {},
      body: formData,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: data.message || "Impossible de vérifier le fichier Excel",
      };
    }
    return data;
  } catch (error) {
    devError("Check Excel listing quota error:", error);
    return { success: false, message: "Network error. Please check your connection." };
  }
};

// Get all subscription types
export const getAllSubscriptionTypes = async (): Promise<ApiResponse<{ subscriptionTypes: SubscriptionType[] }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/subscription-types`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch subscription types (${response.status})`,
      };
    }

    const result = await response.json();
    // Transform _id to id for consistency
    if (result.success && result.data && result.data.subscriptionTypes) {
      result.data.subscriptionTypes = result.data.subscriptionTypes.map((type: any) => ({
        ...type,
        id: type.id || type._id?.toString() || type._id,
      }));
    }
    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Create subscription type
export const createSubscriptionType = async (data: CreateSubscriptionTypeData): Promise<ApiResponse<SubscriptionType>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/subscription-types`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to create subscription type (${response.status})`,
        errors: errorData.errors,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Update subscription type
export const updateSubscriptionType = async (
  typeId: string,
  data: UpdateSubscriptionTypeData
): Promise<ApiResponse<SubscriptionType>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/subscription-types/${typeId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to update subscription type (${response.status})`,
        errors: errorData.errors,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Delete subscription type
export const deleteSubscriptionType = async (typeId: string): Promise<ApiResponse<void>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/subscription-types/${typeId}`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to delete subscription type (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Sponsor Interfaces
export interface Sponsor {
  id: string;
  time: number;
  price: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateSponsorData {
  time: number;
  price: number;
}

export interface UpdateSponsorData {
  time?: number;
  price?: number;
}

export const getAllSponsors = async (): Promise<ApiResponse<{ sponsors: Sponsor[] }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/sponsors`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch sponsors (${response.status})`,
      };
    }

    const result = await response.json();
    if (result.success && result.data?.sponsors) {
      result.data.sponsors = result.data.sponsors.map((sponsor: any) => ({
        ...sponsor,
        id: sponsor.id || sponsor._id?.toString() || sponsor._id,
      }));
    }
    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const createSponsor = async (data: CreateSponsorData): Promise<ApiResponse<Sponsor>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/sponsors`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to create sponsor (${response.status})`,
        errors: errorData.errors,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const updateSponsor = async (
  sponsorId: string,
  data: UpdateSponsorData
): Promise<ApiResponse<Sponsor>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/sponsors/${sponsorId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to update sponsor (${response.status})`,
        errors: errorData.errors,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const deleteSponsor = async (sponsorId: string): Promise<ApiResponse<void>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/sponsors/${sponsorId}`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to delete sponsor (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Policy (registration terms per account type)
export type PolicyType = "labo" | "supplier";

export interface Policy {
  id: string;
  type: PolicyType;
  title: string;
  text: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PolicyFormData {
  type: PolicyType;
  title: string;
  text: string;
}

export const getPublicPolicies = async (
  type: PolicyType
): Promise<ApiResponse<{ policies: Policy[] }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/policies/public?type=${encodeURIComponent(type)}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      }
    );

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch policies (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const getAllPolicies = async (
  type?: PolicyType
): Promise<ApiResponse<{ policies: Policy[] }>> => {
  try {
    const query = type ? `?type=${encodeURIComponent(type)}` : "";
    const response = await apiFetch(`${getApiBaseUrl()}/admin/policies${query}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch policies (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const createPolicy = async (data: PolicyFormData): Promise<ApiResponse<Policy>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/admin/policies`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to create policy (${response.status})`,
        errors: errorData.errors,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const updatePolicy = async (
  policyId: string,
  data: Partial<PolicyFormData>
): Promise<ApiResponse<Policy>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/admin/policies/${policyId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to update policy (${response.status})`,
        errors: errorData.errors,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const deletePolicy = async (policyId: string): Promise<ApiResponse<void>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/admin/policies/${policyId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to delete policy (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Sponsor plan (admin-defined packs)
export interface SponsorPlan {
  id: string;
  time: number;
  price: number;
}

export type CatalogItemType = "product" | "machine" | "service";
/** Catalog types + standalone image flyer (no product/machine/service link). */
export type SponsorItemType = CatalogItemType | "fiche";

export type SponsorPaymentMethod = "online" | "hand_to_hand";
export type SponsorRequestStatus = "pending" | "approved" | "rejected";

export interface SponsorProductRecord {
  id: string;
  id_plan_sponsor?: string;
  id_abonnement?: string;
  id_product: string | null;
  itemType?: SponsorItemType;
  title?: string | null;
  id_supplier: string;
  source?: "vip" | "subscription";
  start_time: string;
  end_time: string;
  price: number;
  time: number;
  timeUnit?: "days" | "hours";
  payment_status: boolean;
  payment_method?: SponsorPaymentMethod;
  request_status?: SponsorRequestStatus | null;
  isActive?: boolean;
  chargily_checkout_id?: string;
  chargily_checkout_url?: string;
  image?: string | null;
  video?: string | null;
  product?: {
    id: string;
    name: string;
    images?: string[];
    video?: string | null;
  };
  createdAt?: string;
  updatedAt?: string;
}

export interface SubscriptionSponsorQuota {
  hasActiveAbonnement: boolean;
  abonnement: {
    id: string;
    type: string;
    sponsorsPerMonth: number;
    sponsorsAllocated?: number;
    /** Duration of each free sponsor from the abonnement (hours) */
    sponsorDurationHours?: number;
    start: string;
    end: string;
    isActive: boolean;
  } | null;
  sponsorsAllocated: number;
  sponsorsRemaining: number;
  sponsorsUsed: number;
  remaining: number;
  canCreateSubscriptionSponsor: boolean;
  /** Duration of each free sponsor from the active abonnement (hours) */
  sponsorDurationHours?: number;
  /** @deprecated use sponsorsUsed */
  usedThisMonth?: number;
}

export const getSubscriptionSponsorQuota = async (): Promise<
  ApiResponse<SubscriptionSponsorQuota>
> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/sponsor-products/subscription-quota`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || `Failed to fetch subscription quota (${response.status})`,
      };
    }

    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const createSubscriptionSponsorProduct = async (data: {
  id_product?: string | null;
  itemType?: SponsorItemType;
  title?: string | null;
  imageFile?: File | null;
  videoFile?: File | null;
  imagePath?: string | null;
  videoPath?: string | null;
}): Promise<
  ApiResponse<{ sponsorProduct: SponsorProductRecord; quota: SubscriptionSponsorQuota }>
> => {
  try {
    const formData = new FormData();
    const itemType = data.itemType || "product";
    formData.append("itemType", itemType);
    if (itemType !== "fiche" && data.id_product) {
      formData.append("id_product", data.id_product);
    }
    if (data.title?.trim()) formData.append("title", data.title.trim());
    if (data.imagePath) formData.append("imagePath", data.imagePath);
    if (data.videoPath) formData.append("videoPath", data.videoPath);
    if (data.imageFile) formData.append("image", data.imageFile);
    if (data.videoFile) formData.append("video", data.videoFile);

    const response = await apiFetch(`${getApiBaseUrl()}/sponsor-products/subscription`, {
      method: "POST",
      body: formData,
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || `Failed to create subscription sponsor (${response.status})`,
        errors: result.errors,
      };
    }

    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const getSponsorPlans = async (): Promise<ApiResponse<{ plans: SponsorPlan[] }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/sponsor-products/plans`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch sponsor plans (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const getSupplierSponsorProducts = async (): Promise<
  ApiResponse<{
    sponsorProducts: SponsorProductRecord[];
    activeProductIds: string[];
    subscriptionQuota?: SubscriptionSponsorQuota;
  }>
> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/sponsor-products`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch sponsor products (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const createSponsorProduct = async (data: {
  id_plan_sponsor: string;
  id_product?: string | null;
  itemType?: SponsorItemType;
  title?: string | null;
  payment_method?: SponsorPaymentMethod;
  imageFile?: File | null;
  videoFile?: File | null;
  imagePath?: string | null;
  videoPath?: string | null;
}): Promise<
  ApiResponse<{
    sponsorProduct: SponsorProductRecord;
    checkoutUrl: string | null;
  }>
> => {
  try {
    const formData = new FormData();
    const itemType = data.itemType || "product";
    formData.append("id_plan_sponsor", data.id_plan_sponsor);
    formData.append("itemType", itemType);
    formData.append("payment_method", data.payment_method || "online");
    if (itemType !== "fiche" && data.id_product) {
      formData.append("id_product", data.id_product);
    }
    if (data.title?.trim()) formData.append("title", data.title.trim());
    if (data.imagePath) formData.append("imagePath", data.imagePath);
    if (data.videoPath) formData.append("videoPath", data.videoPath);
    if (data.imageFile) formData.append("image", data.imageFile);
    if (data.videoFile) formData.append("video", data.videoFile);

    const response = await apiFetch(`${getApiBaseUrl()}/sponsor-products`, {
      method: "POST",
      body: formData,
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || `Failed to create sponsor product (${response.status})`,
        errors: result.errors,
      };
    }

    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export interface AdminSponsorPaymentRequest extends SponsorProductRecord {
  request_status: SponsorRequestStatus;
  supplier: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    role: string;
  } | null;
}

export const getSponsorPaymentRequests = async (
  status: "pending" | "processed" | "all" = "pending"
): Promise<ApiResponse<{ requests: AdminSponsorPaymentRequest[] }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/admin/sponsor-payment-requests?status=${status}`,
      { method: "GET", headers: { "Content-Type": "application/json" } }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || "Impossible de charger les demandes VIP",
      };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message:
        error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

const reviewSponsorPaymentRequest = async (
  sponsorProductId: string,
  action: "approve" | "reject",
  body: Record<string, unknown> = {}
): Promise<ApiResponse<{ sponsorProduct: SponsorProductRecord }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/admin/sponsor-payment-requests/${sponsorProductId}/${action}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { success: false, message: result.message || "Action impossible" };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message:
        error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export const approveSponsorPaymentRequest = (sponsorProductId: string) =>
  reviewSponsorPaymentRequest(sponsorProductId, "approve");

export const rejectSponsorPaymentRequest = (sponsorProductId: string, reason = "") =>
  reviewSponsorPaymentRequest(sponsorProductId, "reject", { reason });

export interface AdminActiveSponsor extends SponsorProductRecord {
  supplier: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    role: string;
  } | null;
}

export const getActiveSponsors = async (): Promise<
  ApiResponse<{ sponsors: AdminActiveSponsor[] }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/admin/active-sponsors`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || "Impossible de charger les publicités actives",
      };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message:
        error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export const stopActiveSponsor = async (
  sponsorProductId: string
): Promise<ApiResponse<{ sponsorProduct: SponsorProductRecord }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/admin/active-sponsors/${sponsorProductId}/stop`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { success: false, message: result.message || "Arrêt impossible" };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message:
        error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export const verifySponsorProductPayment = async (
  sponsorProductId: string
): Promise<ApiResponse<{ sponsorProduct: SponsorProductRecord; paid: boolean }>> => {
  try {
const response = await apiFetch(
      `${getApiBaseUrl()}/sponsor-products/${sponsorProductId}/verify-payment`,
      {
        method: "GET",
        headers: {
          "Content-Type": "application/json",},
      }
    );

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || `Failed to verify payment (${response.status})`,
      };
    }

    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const resumeSponsorPayment = async (
  sponsorProductId: string
): Promise<
  ApiResponse<{
    sponsorProduct: SponsorProductRecord;
    checkoutUrl: string | null;
    paid: boolean;
  }>
> => {
  try {
const response = await apiFetch(
      `${getApiBaseUrl()}/sponsor-products/${sponsorProductId}/resume-payment`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",},
      }
    );

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || `Failed to resume payment (${response.status})`,
      };
    }

    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Promotion interfaces (supplier discounts)
export interface Promotion {
  id: string;
  itemType?: CatalogItemType;
  id_product: string;
  id_product_free?: string | null;
  id_supplier: string;
  price_discount: number;
  normal_price: number;
  min_quantity: number;
  start_day: string;
  end_day: string;
  isActive?: boolean;
  product?: {
    id: string;
    name: string;
    sellingPrice: number;
    images?: string[];
  };
  freeProduct?: {
    id: string;
    name: string;
    sellingPrice: number;
    images?: string[];
  };
  createdAt?: string;
  updatedAt?: string;
}

export interface CreatePromotionData {
  itemType?: CatalogItemType;
  id_product: string;
  id_product_free?: string | null;
  price_discount: number;
  normal_price: number;
  min_quantity: number;
  start_day: string;
  end_day: string;
}

export interface UpdatePromotionData {
  itemType?: CatalogItemType;
  id_product?: string;
  id_product_free?: string | null;
  price_discount?: number;
  normal_price?: number;
  min_quantity?: number;
  start_day?: string;
  end_day?: string;
}

export const getSupplierPromotions = async (): Promise<ApiResponse<{ promotions: Promotion[] }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/promotions`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch promotions (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const createPromotion = async (data: CreatePromotionData): Promise<ApiResponse<Promotion>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/promotions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || `Failed to create promotion (${response.status})`,
        errors: result.errors,
      };
    }

    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const updatePromotion = async (
  promotionId: string,
  data: UpdatePromotionData
): Promise<ApiResponse<Promotion>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/promotions/${promotionId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify(data),
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || `Failed to update promotion (${response.status})`,
        errors: result.errors,
      };
    }

    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

export const deletePromotion = async (promotionId: string): Promise<ApiResponse<void>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/promotions/${promotionId}`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to delete promotion (${response.status})`,
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// User Papers and Documents Interfaces
export interface UserPapers {
  _id: string;
  id_user: string;
  type: string;
  Tax_number?: string;
  identity: string;
  commercial_register?: string;
  agrement?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserDocuments {
  _id: string;
  id_user: string;
  image: string;
  createdAt: string;
  updatedAt: string;
}

// Get user papers (Papier)
export const getUserPapers = async (userId: string): Promise<ApiResponse<{ papers: UserPapers | null }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/subscriptions/users/${userId}/papers`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch papers (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get user papers error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Get user documents (Attachment)
export const getUserDocuments = async (userId: string): Promise<ApiResponse<{ documents: UserDocuments | null }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/subscriptions/users/${userId}/documents`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch documents (${response.status})`,
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get user documents error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Payment interfaces
export interface Payment {
  _id: string;
  id_commande: string;
  id_owner: string;
  total: number;
  image: string;
  createdAt: string;
  updatedAt: string;
}

// Create payment (upload payment proof)
export const createPayment = async (
  commandeId: string,
  total: number,
  imageFile: File
): Promise<ApiResponse<Payment>> => {
  try {
const formData = new FormData();
    formData.append("id_commande", commandeId);
    // Convert total to string for FormData
    formData.append("total", total.toString());
    formData.append("image", imageFile);

    const response = await apiFetch(`${getApiBaseUrl()}/payments`, {
      method: "POST",
      headers: {},
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to upload payment proof",
        errors: errorData.errors || [],
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Create payment error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Get payment by commande ID
export const getPaymentByCommande = async (commandeId: string): Promise<ApiResponse<Payment>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/payments/commande/${commandeId}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch payment",
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get payment by commande error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

/** Batch-fetch payments for many commande IDs (one request). */
export const getPaymentsByCommandes = async (
  commandeIds: string[]
): Promise<ApiResponse<{ paymentsByCommande: Record<string, Payment> }>> => {
  try {
    const unique = [...new Set(commandeIds.filter(Boolean))].slice(0, 100);
    if (unique.length === 0) {
      return {
        success: true,
        message: "OK",
        data: { paymentsByCommande: {} },
      };
    }
    const params = new URLSearchParams({ ids: unique.join(",") });
    const response = await apiFetch(
      `${getApiBaseUrl()}/payments/by-commandes?${params.toString()}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch payments",
      };
    }
    return await response.json();
  } catch (error: any) {
    devError("Get payments by commandes error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Get all payments for current user
export const getUserPayments = async (): Promise<ApiResponse<Payment[]>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/payments/user`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch payments",
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get user payments error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Supplier Details interfaces
export interface SupplierDetails {
  supplier: {
    _id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    address: string;
    status: boolean;
    certife?: boolean;
    profileImage: string | null;
    rip_post?: string;
    usesFacturation?: boolean;
    rip_bank?: string;
    methode_payment?: string[];
    createdAt: string;
  };
  stats: {
    totalProducts: number;
    totalOrders: number;
    totalRevenue: number;
    displayedProducts: number;
  };
  products: Array<{
    _id: string;
    name: string;
    price: number;
    quantity: number;
    category: string;
    brand: string;
    productType: string;
    images: string[];
    recommended?: boolean;
    createdAt: string;
  }>;
}

export interface SupplierCard {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  address?: string;
  certife?: boolean;
  profileImage: string | null;
  productsCount: number;
}

// Get supplier details by ID (public)
export const getSupplierDetails = async (supplierId: string): Promise<ApiResponse<SupplierDetails>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/supplier/${supplierId}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch supplier details",
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get supplier details error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Get all suppliers (public, with optional auth for laboType filtering)
export const getAllSuppliersPublic = async (): Promise<ApiResponse<{ suppliers: SupplierCard[]; total: number }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/supplier/public`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch suppliers",
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Add supplier to favorites (client)
export const addSupplierToFavorites = async (supplierId: string): Promise<ApiResponse<null>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/client/favorites/suppliers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify({ supplierId }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to add supplier to favorites",
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Remove supplier from favorites (client)
export const removeSupplierFromFavorites = async (supplierId: string): Promise<ApiResponse<null>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/client/favorites/suppliers/${supplierId}`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to remove supplier from favorites",
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Get current client favorite suppliers
export const getFavoriteSuppliers = async (): Promise<ApiResponse<{ suppliers: SupplierCard[]; total: number }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/client/favorites/suppliers`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch favorite suppliers",
      };
    }

    return await response.json();
  } catch (error: any) {
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Problem interfaces
export interface Problem {
  _id: string;
  email: string;
  phone: string;
  message: string;
  is_read: boolean;
  mentionedUserId?: string | null;
  mentionedUserName?: string | null;
  mentionedUserRole?: "client" | "supplier" | "supplier_Onlylive" | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupportMentionUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

/** Autocomplete for support @mentions — labs list suppliers; suppliers list labs. */
export const searchSupportMentions = async (
  audience: "suppliers" | "labs",
  q = ""
): Promise<ApiResponse<{ users: SupportMentionUser[] }>> => {
  try {
    const path =
      audience === "suppliers"
        ? `/client/support/mentions?q=${encodeURIComponent(q)}`
        : `/supplier/support/mentions?q=${encodeURIComponent(q)}`;
    const response = await apiFetch(`${getApiBaseUrl()}${path}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to search mentions",
        errors: errorData.errors || [],
      };
    }

    return await response.json();
  } catch (error: any) {
    devError("Search support mentions error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Create support problem (public)
export const createProblem = async (data: {
  email: string;
  phone: string;
  message: string;
  mentionedUserId?: string | null;
}): Promise<ApiResponse<Problem>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/support`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: data.email,
        phone: data.phone,
        message: data.message,
        ...(data.mentionedUserId ? { mentionedUserId: data.mentionedUserId } : {}),
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to submit problem",
        errors: errorData.errors || [],
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Create problem error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Get all problems (admin only)
export const getAllProblems = async (): Promise<ApiResponse<Problem[]>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/problems`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch problems",
        errors: errorData.errors || [],
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get all problems error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Mark problem as read (admin only)
export const markProblemAsRead = async (problemId: string): Promise<ApiResponse<Problem>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/problems/${problemId}/read`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to mark problem as read",
        errors: errorData.errors || [],
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Mark problem as read error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Rate interfaces
export interface Rate {
  id: string;
  rater: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
  message: string;
  number: number;
  createdAt: string;
}

export interface SupplierRatingsResponse {
  ratings: Rate[];
  averageRating: string;
  totalRatings: number;
}

export interface CanRateResponse {
  canRate: boolean;
  hasRated: boolean;
  existingRate: {
    id: string;
    message: string;
    number: number;
    createdAt: string;
  } | null;
}

// Create a rating for a supplier
export const createRate = async (
  supplierId: string,
  message: string,
  number: number
): Promise<ApiResponse<Rate>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/client/rates`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify({
        id_supplier: supplierId,
        message: message.trim(),
        number: number,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to create rating",
        errors: errorData.errors || [],
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Create rate error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

/** Labo confirms delivery + saves star review */
export const confirmOrderArrival = async (
  orderId: string,
  number: number,
  message?: string
): Promise<ApiResponse<unknown>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/commandes/${orderId}/confirm-arrival`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          number,
          message: message?.trim() || undefined,
        }),
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || "Impossible de confirmer la réception",
      };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error",
    };
  }
};

// Get all ratings for a supplier
export const getSupplierRatings = async (supplierId: string): Promise<ApiResponse<SupplierRatingsResponse>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/client/rates/supplier/${supplierId}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to fetch ratings",
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Get supplier ratings error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Check if user can rate a supplier
export const canRateSupplier = async (supplierId: string): Promise<ApiResponse<CanRateResponse>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/client/rates/can-rate/${supplierId}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to check rating status",
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Check can rate supplier error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Save FCM token for push notifications
export const saveFcmToken = async (token: string): Promise<ApiResponse<null>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/client/fcm-token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify({ token }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Failed to save FCM token",
      };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    devError("Save FCM token error:", error);
    return {
      success: false,
      message: error.message || "Network error. Please check your connection.",
    };
  }
};

// Category interfaces
export interface SousCategory {
  id: string;
  name_sou_catgory: string;
  id_catgory: string;
  image: string;
  excelFile?: string | null;
  excelFileName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name_catgory: string;
  image: string;
  des: string;
  type_catgory: "machine" | "services" | "product";
  excelFile?: string | null;
  excelFileName?: string | null;
  /** Header row of the admin's category Excel (columns suppliers must fill) */
  excelColumns?: string[];
  createdAt: string;
  updatedAt: string;
  sousCategories: SousCategory[];
}

export interface CreateCategoryData {
  name_catgory: string;
  des: string;
  type_catgory: "machine" | "services" | "product";
  image: File;
  excelFile: File;
}

export interface UpdateCategoryData {
  name_catgory?: string;
  des?: string;
  type_catgory?: "machine" | "services" | "product";
  image?: File;
  excelFile?: File;
}

export interface CreateSousCategoryData {
  name_sou_catgory: string;
  image: File;
}

export interface UpdateSousCategoryData {
  name_sou_catgory?: string;
  id_catgory?: string;
  image?: File;
}

export const getPublicCategories = async (): Promise<ApiResponse<{ categories: Category[]; total: number }>> => {
  return withCatalogRetry(async () => {
    try {
      const response = await apiFetch(`${getApiBaseUrl()}/categories/public`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        cache: "no-cache",
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return { success: false, message: errorData.message || "Failed to fetch categories" };
      }

      return await parseResponseJson(response);
    } catch (error: any) {
      return { success: false, message: error.message || "Network error. Please check your connection." };
    }
  }, 4);
};

export const getPublicCategoryById = async (categoryId: string): Promise<ApiResponse<Category>> => {
  return withCatalogRetry(async () => {
    try {
      const response = await apiFetch(`${getApiBaseUrl()}/categories/public/${categoryId}`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return { success: false, message: errorData.message || "Failed to fetch category" };
      }

      return await parseResponseJson(response);
    } catch (error: any) {
      return { success: false, message: error.message || "Network error. Please check your connection." };
    }
  });
};

export const getAllCategories = async (): Promise<ApiResponse<{ categories: Category[]; total: number }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/categories`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return { success: false, message: errorData.message || "Failed to fetch categories" };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, message: error.message || "Network error. Please check your connection." };
  }
};

export const createCategory = async (data: CreateCategoryData): Promise<ApiResponse<Category>> => {
  try {
const formData = new FormData();
    formData.append("name_catgory", data.name_catgory);
    formData.append("des", data.des);
    formData.append("type_catgory", data.type_catgory);
    formData.append("image", data.image);
    formData.append("excelFile", data.excelFile);

    const response = await apiFetch(`${getApiBaseUrl()}/admin/categories`, {
      method: "POST",
body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return { success: false, message: errorData.message || "Failed to create category", errors: errorData.errors };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, message: error.message || "Network error. Please check your connection." };
  }
};

export const updateCategory = async (categoryId: string, data: UpdateCategoryData): Promise<ApiResponse<Category>> => {
  try {
const formData = new FormData();
    if (data.name_catgory) formData.append("name_catgory", data.name_catgory);
    if (data.des) formData.append("des", data.des);
    if (data.type_catgory) formData.append("type_catgory", data.type_catgory);
    if (data.image) formData.append("image", data.image);
    if (data.excelFile) formData.append("excelFile", data.excelFile);
    const response = await apiFetch(`${getApiBaseUrl()}/admin/categories/${categoryId}`, {
      method: "PUT",
body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return { success: false, message: errorData.message || "Failed to update category", errors: errorData.errors };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, message: error.message || "Network error. Please check your connection." };
  }
};

export const deleteCategory = async (categoryId: string): Promise<ApiResponse<null>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/categories/${categoryId}`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return { success: false, message: errorData.message || "Failed to delete category" };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, message: error.message || "Network error. Please check your connection." };
  }
};

export const createSousCategory = async (
  categoryId: string,
  data: CreateSousCategoryData
): Promise<ApiResponse<SousCategory>> => {
  try {
const formData = new FormData();
    formData.append("name_sou_catgory", data.name_sou_catgory);
    formData.append("image", data.image);

    const response = await apiFetch(`${getApiBaseUrl()}/admin/categories/${categoryId}/sous-categories`, {
      method: "POST",
body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return { success: false, message: errorData.message || "Failed to create sub-category", errors: errorData.errors };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, message: error.message || "Network error. Please check your connection." };
  }
};

export const updateSousCategory = async (
  sousCategoryId: string,
  data: UpdateSousCategoryData
): Promise<ApiResponse<SousCategory>> => {
  try {
const formData = new FormData();
    if (data.name_sou_catgory) formData.append("name_sou_catgory", data.name_sou_catgory);
    if (data.id_catgory) formData.append("id_catgory", data.id_catgory);
    if (data.image) formData.append("image", data.image);

    const response = await apiFetch(`${getApiBaseUrl()}/admin/categories/sous-categories/${sousCategoryId}`, {
      method: "PUT",
body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return { success: false, message: errorData.message || "Failed to update sub-category", errors: errorData.errors };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, message: error.message || "Network error. Please check your connection." };
  }
};

export const deleteSousCategory = async (sousCategoryId: string): Promise<ApiResponse<null>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/admin/categories/sous-categories/${sousCategoryId}`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",},
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return { success: false, message: errorData.message || "Failed to delete sub-category" };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, message: error.message || "Network error. Please check your connection." };
  }
};

const normalizeSubscriptionTypes = (
  result: ApiResponse<{ subscriptionTypes: SubscriptionType[] }>
): ApiResponse<{ subscriptionTypes: SubscriptionType[] }> => {
  if (result.success && result.data?.subscriptionTypes) {
    result.data.subscriptionTypes = result.data.subscriptionTypes.map(
      (type: SubscriptionType & { _id?: string }) => ({
        ...type,
        id: type.id || type._id?.toString() || "",
      })
    );
  }
  return result;
};

// Public subscription plans (post-registration)
export const getPublicSubscriptionPlans = async (
  audience?: SubscriptionAudience
): Promise<ApiResponse<{ subscriptionTypes: SubscriptionType[] }>> => {
  try {
    const query = audience ? `?type=${encodeURIComponent(audience)}` : "";
    const response = await apiFetch(`${getApiBaseUrl()}/abonnements/plans${query}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch plans (${response.status})`,
      };
    }

    return normalizeSubscriptionTypes(await response.json());
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

/** Logged-in registration / renewal step — plans for this account role only. */
export const getMySubscriptionPlans = async (): Promise<
  ApiResponse<{ subscriptionTypes: SubscriptionType[]; audience?: SubscriptionAudience }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/abonnements/plans/me`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || `Failed to fetch plans (${response.status})`,
      };
    }

    return normalizeSubscriptionTypes(await response.json()) as ApiResponse<{
      subscriptionTypes: SubscriptionType[];
      audience?: SubscriptionAudience;
    }>;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export type SupplierSouAdmin = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  role: string;
  status: boolean;
  email_confirme: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export const listSupplierSouAdmins = async (): Promise<
  ApiResponse<{ souAdmins: SupplierSouAdmin[]; total: number }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/supplier/sou-admins`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || "Impossible de charger les sous-admins",
      };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export const createSupplierSouAdmin = async (payload: {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  phone: string;
  address: string;
}): Promise<ApiResponse<{ souAdmin: SupplierSouAdmin; emailSent?: boolean }>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/supplier/sou-admins`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || "Impossible de créer le sous-admin",
        errors: result.errors,
      };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export const updateSupplierSouAdminStatus = async (
  souAdminId: string,
  status: boolean
): Promise<ApiResponse<{ souAdmin: SupplierSouAdmin }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/supplier/sou-admins/${encodeURIComponent(souAdminId)}/status`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        success: false,
        message: result.message || "Impossible de mettre à jour le sous-admin",
      };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

/** Onboarding-safe supplier profile (does not depend on /client/role). */
export const getSupplierOnboardingProfile = async (): Promise<
  ApiResponse<{ role: string; email?: string; id?: string }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/supplier/profile`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de charger le profil",
      };
    }
    return await response.json();
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export const createAbonnementCheckout = async (
  typeId: string
): Promise<ApiResponse<{ paymentId: string; checkoutUrl: string }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/abonnements/checkout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify({ typeId }),
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { success: false, message: result.message || "Échec de la création du paiement" };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export const registerHandToHandAbonnement = async (
  typeId: string
): Promise<ApiResponse<{ paymentId: string; planName: string }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/abonnements/hand-to-hand`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",},
      body: JSON.stringify({ typeId }),
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { success: false, message: result.message || "Échec de l'enregistrement" };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export const verifyAbonnementPayment = async (
  paymentId: string
): Promise<ApiResponse<{ paid: boolean; abonnementId?: string; checkoutStatus?: string }>> => {
  try {
const response = await apiFetch(`${getApiBaseUrl()}/abonnements/payments/${paymentId}/verify`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",},
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { success: false, message: result.message || "Échec de la vérification" };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export type SubscriptionPaymentMethod = "online" | "hand_to_hand" | "ccp_baridi";

/** Manual payment request (hand-to-hand / CCP receipt) for a new plan or an upgrade. */
export interface SubscriptionRequest {
  id: string;
  typeId: string | null;
  typeName: string;
  typeTime: number;
  price: number;
  sponsorsPerMonth: number;
  sponsorDurationHours: number;
  max_products: number | null;
  payment_method: SubscriptionPaymentMethod;
  is_upgrade: boolean;
  status: "pending" | "approved" | "rejected";
  reject_reason: string | null;
  receipt: string | null;
  createdAt: string;
  reviewed_at: string | null;
}

export interface AdminSubscriptionRequest extends SubscriptionRequest {
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    role: string;
  } | null;
  previousSubscription: {
    id: string;
    type: string;
    max_products: number | null;
    start: string;
    end: string;
    status: boolean;
  } | null;
  listingQuota: ListingQuota | null;
  /** Max after approval (new plan max + what the supplier still has), pending upgrades only */
  projectedMax: number | null;
}

const postSubscriptionForm = async <T,>(
  path: string,
  formData: FormData,
  fallbackMessage: string
): Promise<ApiResponse<T>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}${path}`, {
      method: "POST",
      headers: {},
      body: formData,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { success: false, message: result.message || fallbackMessage };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

/** Registration step 3: choose a plan and send the CCP / BaridiMob receipt. */
export const submitCcpReceiptAbonnement = (
  typeId: string,
  receipt: File
): Promise<ApiResponse<{ paymentId: string; planName: string }>> => {
  const formData = new FormData();
  formData.append("typeId", typeId);
  formData.append("receipt", receipt);
  return postSubscriptionForm("/abonnements/ccp-receipt", formData, "Échec de l'envoi du reçu");
};

/** Supplier with a running subscription: request a plan upgrade. */
export const requestSubscriptionUpgrade = (
  typeId: string,
  paymentMethod: Exclude<SubscriptionPaymentMethod, "online">,
  receipt?: File | null
): Promise<ApiResponse<{ request: SubscriptionRequest }>> => {
  const formData = new FormData();
  formData.append("typeId", typeId);
  formData.append("payment_method", paymentMethod);
  if (paymentMethod === "ccp_baridi" && receipt) {
    formData.append("receipt", receipt);
  }
  return postSubscriptionForm("/abonnements/upgrade", formData, "Échec de l'envoi de la demande");
};

export const getMySubscriptionRequest = async (): Promise<
  ApiResponse<{ request: SubscriptionRequest | null }>
> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/abonnements/requests/me`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { success: false, message: result.message || "Impossible de charger votre demande" };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export const getSubscriptionRequests = async (
  status: "pending" | "processed" | "all" = "pending"
): Promise<ApiResponse<{ requests: AdminSubscriptionRequest[] }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/admin/subscription-requests?status=${status}`,
      { method: "GET", headers: { "Content-Type": "application/json" } }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { success: false, message: result.message || "Impossible de charger les demandes" };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

const reviewSubscriptionRequest = async (
  paymentId: string,
  action: "approve" | "reject",
  body: Record<string, unknown>
): Promise<ApiResponse<{ request: SubscriptionRequest }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/admin/subscription-requests/${paymentId}/${action}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { success: false, message: result.message || "Action impossible" };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export const approveSubscriptionRequest = (
  paymentId: string,
  options?: { typeId?: string }
) =>
  reviewSubscriptionRequest(paymentId, "approve", {
    ...(options?.typeId ? { typeId: options.typeId } : {}),
  });

export const rejectSubscriptionRequest = (paymentId: string, reason: string) =>
  reviewSubscriptionRequest(paymentId, "reject", { reason });

// ============================================
// LIVRAISONS (supplier delivery note per wilaya)
// ============================================

export interface Livraison {
  id: string;
  supplierId: string;
  wilayaCode: string;
  wilayaName: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

const livraisonRequest = async <T>(
  path: string,
  init: RequestInit,
  fallback: string
): Promise<ApiResponse<T>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/livraisons${path}`, {
      ...init,
      headers: { "Content-Type": "application/json" },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { success: false, message: result.message || fallback };
    }
    return result;
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Network error. Please check your connection.",
    };
  }
};

export type PreReservationStatus =
  | "pending"
  | "available"
  | "converted"
  | "cancelled";

export type PreReservationProductLine = {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  image?: string;
  lineTotal?: number;
};

export type PreReservation = {
  id: string;
  labId: string;
  supplierId: string;
  products: PreReservationProductLine[];
  status: PreReservationStatus;
  note: string;
  orderId: string | null;
  availableNotifiedAt?: string | null;
  total: number;
  createdAt: string;
  updatedAt: string;
  lab?: {
    firstName: string;
    lastName: string;
    email: string;
    name: string;
  };
  supplier?: {
    firstName: string;
    lastName: string;
    email: string;
    name: string;
  };
};

export const createPreReservation = async (payload: {
  products: Array<{ productId: string; quantity: number }>;
  note?: string;
}): Promise<ApiResponse<{ preReservation: PreReservation }>> => {
  try {
    const response = await apiFetch(`${getApiBaseUrl()}/pre-reservations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de créer la pré-réservation",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Create pre-reservation error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const getMyPreReservations = async (
  status: string = "all"
): Promise<ApiResponse<{ preReservations: PreReservation[] }>> => {
  try {
    const qs = status ? `?status=${encodeURIComponent(status)}` : "";
    const response = await apiFetch(
      `${getApiBaseUrl()}/pre-reservations/mine${qs}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message: errorData.message || "Impossible de charger les pré-réservations",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get my pre-reservations error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const getSupplierPreReservations = async (): Promise<
  ApiResponse<{ preReservations: PreReservation[] }>
> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/pre-reservations/supplier`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message:
          errorData.message || "Impossible de charger les pré-réservations",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Get supplier pre-reservations error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const updatePreReservation = async (
  id: string,
  payload: {
    products?: Array<{ productId: string; quantity: number }>;
    note?: string;
  }
): Promise<ApiResponse<{ preReservation: PreReservation }>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/pre-reservations/${id}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message:
          errorData.message || "Impossible de mettre à jour la pré-réservation",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Update pre-reservation error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const deletePreReservation = async (
  id: string
): Promise<ApiResponse<null>> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/pre-reservations/${id}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message:
          errorData.message || "Impossible de supprimer la pré-réservation",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Delete pre-reservation error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const continuePreReservation = async (
  id: string
): Promise<
  ApiResponse<{ preReservation: PreReservation; orderId: string }>
> => {
  try {
    const response = await apiFetch(
      `${getApiBaseUrl()}/pre-reservations/${id}/continue`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }
    );
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        message:
          errorData.message ||
          "Impossible de convertir la pré-réservation en commande",
      };
    }
    return await response.json();
  } catch (error) {
    devError("Continue pre-reservation error:", error);
    return {
      success: false,
      message: "Network error. Please check your connection.",
    };
  }
};

export const getMyLivraisons = () =>
  livraisonRequest<{ livraisons: Livraison[] }>(
    "/me",
    { method: "GET" },
    "Impossible de charger les notes de livraison"
  );

export const createLivraison = (data: { wilayaCode: string; text: string }) =>
  livraisonRequest<{ livraison: Livraison }>(
    "",
    { method: "POST", body: JSON.stringify(data) },
    "Impossible d'ajouter la note de livraison"
  );

export const updateLivraison = (id: string, text: string) =>
  livraisonRequest<{ livraison: Livraison }>(
    `/${id}`,
    { method: "PUT", body: JSON.stringify({ text }) },
    "Impossible de modifier la note de livraison"
  );

export const deleteLivraison = (id: string) =>
  livraisonRequest<null>(
    `/${id}`,
    { method: "DELETE" },
    "Impossible de supprimer la note de livraison"
  );
