/**
 * Effective max qty for a cart line / QuantityInput:
 * min(stock, supplier maxOrderQty) when either is set.
 */
export const resolveOrderMaxQuantity = (
  stock?: number | null,
  maxOrderQty?: number | null
): number | undefined => {
  const caps: number[] = [];
  if (typeof stock === "number" && Number.isFinite(stock) && stock > 0) {
    caps.push(Math.floor(stock));
  }
  if (
    typeof maxOrderQty === "number" &&
    Number.isFinite(maxOrderQty) &&
    maxOrderQty > 0
  ) {
    caps.push(Math.floor(maxOrderQty));
  }
  if (caps.length === 0) return undefined;
  return Math.min(...caps);
};

export const pickMaxOrderQtyFromUnique = (
  unique_data?: Record<string, unknown> | null
): number | null => {
  if (!unique_data) return null;
  const raw =
    unique_data.maxOrderQty ??
    unique_data.max_order_qty ??
    unique_data.limiteCommande ??
    unique_data.limite_commande;
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.floor(n);
};
