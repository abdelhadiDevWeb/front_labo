import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { logoutClient } from "@/lib/api";
import { markSessionInactive } from "@/lib/auth-session";
import { postMessageToNative } from "@/lib/security";

const notifyNativeLogout = (): void => {
  postMessageToNative({ type: "LOGOUT" });
};

const isAlreadyOnPath = (redirectTo: string): boolean => {
  if (typeof window === "undefined") return false;
  const target = redirectTo.split("?")[0] || redirectTo;
  return window.location.pathname === target;
};

/**
 * Clear session and leave private pages immediately.
 * Soft router navigation — no full /login reload, no wait on the logout API.
 */
export const performLogout = async (
  router: AppRouterInstance,
  options?: { clearCart?: boolean; redirectTo?: string }
): Promise<void> => {
  const redirectTo = options?.redirectTo || "/login";

  // Clear local session hint first so remounted pages don't treat us as logged in.
  markSessionInactive();

  if (typeof window !== "undefined") {
    if (options?.clearCart) {
      localStorage.removeItem("cart");
      window.dispatchEvent(new Event("cartUpdated"));
    }
    window.dispatchEvent(new Event("auth:logout"));
  }

  notifyNativeLogout();

  // Best-effort server logout — never block navigation.
  void logoutClient().catch(() => undefined);

  if (isAlreadyOnPath(redirectTo)) {
    return;
  }

  router.replace(redirectTo);
};
