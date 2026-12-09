"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type PreReserveDraftItem = {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  image?: string;
  supplierId: string;
  supplierName?: string;
};

type PreReserveContextValue = {
  items: PreReserveDraftItem[];
  isOpen: boolean;
  openWithProduct: (item: Omit<PreReserveDraftItem, "quantity"> & { quantity?: number }) => void;
  openDrawer: () => void;
  closeDrawer: () => void;
  setQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  clear: () => void;
  count: number;
};

const PreReserveContext = createContext<PreReserveContextValue | null>(null);

export function PreReserveProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<PreReserveDraftItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);

  const openWithProduct = useCallback(
    (item: Omit<PreReserveDraftItem, "quantity"> & { quantity?: number }) => {
      setItems((prev) => {
        const existing = prev.find((p) => p.productId === item.productId);
        if (existing) {
          return prev.map((p) =>
            p.productId === item.productId
              ? {
                  ...p,
                  quantity: Math.max(1, item.quantity ?? p.quantity),
                }
              : p
          );
        }
        if (prev.length > 0 && prev[0].supplierId !== item.supplierId) {
          // Replace draft when switching supplier (one reservation = one supplier)
          return [
            {
              ...item,
              quantity: Math.max(1, item.quantity ?? 1),
            },
          ];
        }
        return [
          ...prev,
          {
            ...item,
            quantity: Math.max(1, item.quantity ?? 1),
          },
        ];
      });
      setIsOpen(true);
    },
    []
  );

  const setQuantity = useCallback((productId: string, quantity: number) => {
    const q = Math.max(1, Math.floor(quantity) || 1);
    setItems((prev) =>
      prev.map((p) => (p.productId === productId ? { ...p, quantity: q } : p))
    );
  }, []);

  const removeItem = useCallback((productId: string) => {
    setItems((prev) => prev.filter((p) => p.productId !== productId));
  }, []);

  const clear = useCallback(() => setItems([]), []);

  const value = useMemo(
    () => ({
      items,
      isOpen,
      openWithProduct,
      openDrawer: () => setIsOpen(true),
      closeDrawer: () => setIsOpen(false),
      setQuantity,
      removeItem,
      clear,
      count: items.length,
    }),
    [items, isOpen, openWithProduct, setQuantity, removeItem, clear]
  );

  return (
    <PreReserveContext.Provider value={value}>
      {children}
    </PreReserveContext.Provider>
  );
}

export function usePreReserve() {
  const ctx = useContext(PreReserveContext);
  if (!ctx) {
    throw new Error("usePreReserve must be used within PreReserveProvider");
  }
  return ctx;
}
