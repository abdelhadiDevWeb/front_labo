"use client";

/**
 * Home section: all platform suppliers as image + name,
 * scrolling in a seamless continuous loop (right → left, then wraps forever).
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Building2 } from "lucide-react";
import { getAllSuppliersPublic, type SupplierCard } from "@/lib/api";
import { getMediaUrl } from "@/lib/media-url";

function supplierName(s: SupplierCard) {
  return `${s.firstName || ""} ${s.lastName || ""}`.trim() || "Fournisseur";
}

function SupplierChip({ supplier }: { supplier: SupplierCard }) {
  const name = supplierName(supplier);
  const image = supplier.profileImage ? getMediaUrl(supplier.profileImage) : null;

  return (
    <Link
      href={`/supplier/${supplier.id}`}
      className="group flex w-[140px] shrink-0 flex-col items-center gap-2.5 px-3 sm:w-[160px]"
      aria-label={name}
    >
      <div className="relative h-16 w-16 overflow-hidden rounded-full border border-neutral-200 bg-white shadow-sm ring-2 ring-white transition-transform duration-300 group-hover:scale-105 sm:h-20 sm:w-20">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-neutral-100">
            <Building2 className="h-7 w-7 text-neutral-400 sm:h-8 sm:w-8" />
          </div>
        )}
      </div>
      <span className="line-clamp-2 w-full text-center text-xs font-semibold leading-snug text-neutral-800 sm:text-sm">
        {name}
      </span>
    </Link>
  );
}

export default function OurSponsorsMarquee() {
  const [suppliers, setSuppliers] = useState<SupplierCard[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await getAllSuppliersPublic();
        if (cancelled) return;
        if (result.success && result.data?.suppliers?.length) {
          setSuppliers(result.data.suppliers);
        } else {
          setSuppliers([]);
        }
      } catch {
        if (!cancelled) setSuppliers([]);
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** One full sequence wide enough to fill the screen, then duplicated exactly once for seamless -50% loop. */
  const sequence = useMemo(() => {
    if (!suppliers.length) return [];
    const minItems = Math.max(8, suppliers.length);
    const repeats = Math.ceil(minItems / suppliers.length);
    const base: SupplierCard[] = [];
    for (let i = 0; i < repeats; i++) {
      base.push(...suppliers);
    }
    return base;
  }, [suppliers]);

  const loopSuppliers = useMemo(
    () => (sequence.length ? [...sequence, ...sequence] : []),
    [sequence]
  );

  const durationSec = Math.max(sequence.length * 3.5, 30);

  if (!loaded || suppliers.length === 0) return null;

  return (
    <section
      id="our-sponsors"
      className="border-t border-neutral-200 bg-gradient-to-b from-neutral-50 to-white py-10 sm:py-14"
      aria-labelledby="our-sponsors-title"
    >
      <div className="mx-auto mb-6 max-w-7xl px-4 text-center sm:mb-8 sm:px-6 lg:px-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-rose-600 sm:text-xs">
          Partenaires
        </p>
        <h2
          id="our-sponsors-title"
          className="mt-1 text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl md:text-4xl"
        >
          Our Sponsors
        </h2>
      </div>

      <div className="relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-y-0 left-0 z-[1] w-10 bg-gradient-to-r from-neutral-50 to-transparent sm:w-16"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute inset-y-0 right-0 z-[1] w-10 bg-gradient-to-l from-white to-transparent sm:w-16"
          aria-hidden
        />

        <div
          className="sponsored-marquee-track flex items-start gap-2 py-2 sm:gap-4"
          style={{ animationDuration: `${durationSec}s` }}
        >
          {loopSuppliers.map((supplier, index) => (
            <SupplierChip
              key={`${supplier.id}-${index}`}
              supplier={supplier}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
