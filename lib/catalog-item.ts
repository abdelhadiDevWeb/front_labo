import type { CatalogItemType, SponsorItemType } from "@/lib/api";

export function catalogItemHref(type: CatalogItemType | undefined, id: string): string;
export function catalogItemHref(
  type: SponsorItemType | undefined,
  id: string
): string | null;
export function catalogItemHref(
  type: CatalogItemType | SponsorItemType | undefined,
  id: string
): string | null {
  if (type === "fiche" || !id) return null;
  return type === "machine"
    ? `/machines/${id}`
    : type === "service"
      ? `/services/${id}`
      : `/products/${id}`;
}
