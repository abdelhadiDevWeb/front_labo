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
  const lines: string[] = [
    "Bonjour,",
    "",
    `Je vous contacte au sujet de la machine « ${name} » publiée sur Dz Labmarket.`,
  ];

  const details: string[] = [];
  if (machine.brand?.trim()) details.push(`marque : ${machine.brand.trim()}`);
  if (machine.category?.trim()) {
    const cat = machine.sousCategory?.trim()
      ? `${machine.category.trim()} / ${machine.sousCategory.trim()}`
      : machine.category.trim();
    details.push(`catégorie : ${cat}`);
  }
  if (machine.deliveryTime?.trim()) {
    details.push(`délai indiqué : ${machine.deliveryTime.trim()}`);
  }
  if (details.length > 0) {
    lines.push(`Référence consultée — ${details.join(" · ")}.`);
  }

  lines.push(
    "",
    "Pourriez-vous, s'il vous plaît, me communiquer :",
    "• le prix actuel (TTC) et les conditions éventuelles ;",
    "• la disponibilité et le délai de livraison ;",
    "• toute information utile (garantie, installation, formation, SAV).",
    "",
    "Je reste à votre disposition pour en discuter.",
    "",
    "Cordialement,"
  );

  return lines.join("\n");
};
