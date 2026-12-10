export const FULL_SUPPLIER_ROLE = "supplier" as const;
export const LIVE_SUPPLIER_ROLE = "supplier_Onlylive" as const;
export const SERVICES_SUPPLIER_ROLE = "supplier_services" as const;
export const SOU_ADMIN_SUPPLIER_ROLE = "sou-admin-supplier" as const;

export const isFullSupplierRole = (role: string | undefined | null): boolean =>
  role === FULL_SUPPLIER_ROLE;

export const isLiveSupplierRole = (role: string | undefined | null): boolean =>
  role === LIVE_SUPPLIER_ROLE;

export const isServicesSupplierRole = (role: string | undefined | null): boolean =>
  role === SERVICES_SUPPLIER_ROLE;

export const isSouAdminSupplierRole = (role: string | undefined | null): boolean =>
  role === SOU_ADMIN_SUPPLIER_ROLE;

export const isSupplierFamilyRole = (role: string | undefined | null): boolean =>
  isFullSupplierRole(role) ||
  isLiveSupplierRole(role) ||
  isServicesSupplierRole(role) ||
  isSouAdminSupplierRole(role);
