/** Polite auto message when a lab asks a supplier about a machine price. */

export type MachinePriceInquiryDetails = {
  name: string;
  brand?: string | null;
  category?: string | null;
  sousCategory?: string | null;
  deliveryTime?: string | null;
};

export const buildMachinePriceInquiryMessage = (
  machine: MachinePriceInquiryDetails
): string => {
  const name = (machine.name || "cette machine").trim();
  const parts: string[] = [`Bonjour, je souhaite un devis pour « ${name} ».`];

  const details: string[] = [];
  if (machine.brand?.trim()) details.push(`marque ${machine.brand.trim()}`);
  if (machine.category?.trim()) {
    const cat = machine.sousCategory?.trim()
      ? `${machine.category.trim()} / ${machine.sousCategory.trim()}`
      : machine.category.trim();
    details.push(cat);
  }
  if (machine.deliveryTime?.trim()) {
    details.push(`délai ${machine.deliveryTime.trim()}`);
  }
  if (details.length > 0) {
    parts.push(`(${details.join(" · ")})`);
  }

  parts.push("Merci de me communiquer le prix et la disponibilité.");
  return parts.join(" ");
};
