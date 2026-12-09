"use client";

import { ClipboardList } from "lucide-react";
import { usePreReserve } from "@/contexts/PreReserveContext";

type Props = {
  productId: string;
  name: string;
  price: number;
  image?: string;
  supplierId: string;
  supplierName?: string;
  className?: string;
  label?: string;
};

export default function PreReserveButton({
  productId,
  name,
  price,
  image,
  supplierId,
  supplierName,
  className,
  label = "Pré-réserver",
}: Props) {
  const { openWithProduct } = usePreReserve();

  return (
    <button
      type="button"
      onClick={() =>
        openWithProduct({
          productId,
          name,
          price,
          image,
          supplierId,
          supplierName,
          quantity: 1,
        })
      }
      className={
        className ||
        "inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-700"
      }
    >
      <ClipboardList className="h-4 w-4 shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  );
}
