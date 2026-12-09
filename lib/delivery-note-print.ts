import { escapeHtml } from "@/lib/security";

interface DeliveryBuyer {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
}

interface DeliveryProduct {
  name: string;
  price: number;
  quantity: number;
  itemType?: "product" | "machine";
  lineStatus?: "pending" | "accepted" | "rejected";
}

interface DeliveryOrder {
  _id: string;
  createdAt: string;
  status: string;
  total: number;
  idBuyer?: DeliveryBuyer | string | null;
  products: DeliveryProduct[];
}

type SupplierInfo = {
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
};

/**
 * Print a "Bon de livraison" for the delivery driver.
 * Only includes accepted lines (rejected items are excluded).
 */
export const printDeliveryNoteSafely = (
  order: DeliveryOrder,
  supplier?: SupplierInfo
): void => {
  const printWindow = window.open("", "_blank");
  if (!printWindow) return;

  const delivered = (order.products || []).filter((p) => {
    if (p.lineStatus === "rejected") return false;
    if (p.lineStatus === "pending") return false;
    // accepted or legacy orders without lineStatus
    return true;
  });

  const orderRef = escapeHtml(order._id.slice(-8).toUpperCase());
  const orderDate = escapeHtml(new Date(order.createdAt).toLocaleString("fr-FR"));
  const printDate = escapeHtml(new Date().toLocaleString("fr-FR"));

  const buyerSection =
    order.idBuyer && typeof order.idBuyer === "object"
      ? `
      <p><strong>${escapeHtml(order.idBuyer.firstName)} ${escapeHtml(order.idBuyer.lastName)}</strong></p>
      <p>${escapeHtml(order.idBuyer.email)}</p>
      ${order.idBuyer.phone ? `<p>Tél: ${escapeHtml(order.idBuyer.phone)}</p>` : ""}
    `
      : `<p><em>Informations client non disponibles</em></p>`;

  const supplierSection = `
    <p><strong>${escapeHtml(supplier?.name || "Fournisseur")}</strong></p>
    ${supplier?.email ? `<p>${escapeHtml(supplier.email)}</p>` : ""}
    ${supplier?.phone ? `<p>Tél: ${escapeHtml(supplier.phone)}</p>` : ""}
    ${supplier?.address ? `<p>${escapeHtml(supplier.address)}</p>` : ""}
  `;

  const rows = delivered
    .map(
      (product, index) => `
        <tr>
          <td>${index + 1}</td>
          <td>
            ${escapeHtml(product.name)}
            ${
              product.itemType === "machine"
                ? `<span class="tag">Machine</span>`
                : ""
            }
          </td>
          <td class="center">${escapeHtml(String(product.quantity))}</td>
          <td class="center">☐</td>
        </tr>
      `
    )
    .join("");

  const totalQty = delivered.reduce((sum, p) => sum + Number(p.quantity || 0), 0);

  const html = `
    <!DOCTYPE html>
    <html lang="fr">
      <head>
        <meta charset="utf-8" />
        <title>Bon de livraison ${orderRef}</title>
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body { font-family: Arial, Helvetica, sans-serif; padding: 32px; color: #111827; }
          .header { display: flex; justify-content: space-between; gap: 24px; border-bottom: 3px solid #047857; padding-bottom: 16px; margin-bottom: 24px; }
          .header h1 { color: #047857; font-size: 26px; margin-bottom: 6px; }
          .header p { font-size: 13px; color: #4b5563; }
          .meta { display: flex; gap: 24px; margin-bottom: 24px; }
          .box { flex: 1; border: 1px solid #d1d5db; border-radius: 10px; padding: 14px; }
          .box h3 { color: #047857; font-size: 14px; margin-bottom: 8px; text-transform: uppercase; letter-spacing: .04em; }
          .box p { font-size: 13px; margin: 3px 0; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
          th { background: #047857; color: #fff; text-align: left; padding: 10px; font-size: 13px; }
          td { padding: 10px; border-bottom: 1px solid #e5e7eb; font-size: 13px; vertical-align: top; }
          .center { text-align: center; }
          .tag { display: inline-block; margin-left: 6px; padding: 2px 6px; border-radius: 999px; background: #d1fae5; color: #065f46; font-size: 10px; font-weight: 700; }
          .summary { display: flex; justify-content: space-between; margin-bottom: 28px; font-size: 14px; }
          .signs { display: flex; gap: 24px; margin-top: 36px; }
          .sign { flex: 1; border: 1px dashed #9ca3af; border-radius: 10px; min-height: 110px; padding: 12px; }
          .sign h4 { font-size: 13px; margin-bottom: 8px; color: #374151; }
          .sign .line { margin-top: 48px; border-top: 1px solid #9ca3af; padding-top: 6px; font-size: 11px; color: #6b7280; }
          .footer { margin-top: 28px; font-size: 11px; color: #6b7280; text-align: center; }
          @media print {
            body { padding: 12px; }
            .no-print { display: none; }
          }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <h1>BON DE LIVRAISON</h1>
            <p>Document à remettre au livreur</p>
          </div>
          <div style="text-align:right">
            <p><strong>N° BL-${orderRef}</strong></p>
            <p>Réserve #${orderRef}</p>
            <p>Date commande: ${orderDate}</p>
            <p>Émis le: ${printDate}</p>
          </div>
        </div>

        <div class="meta">
          <div class="box">
            <h3>Expéditeur (fournisseur)</h3>
            ${supplierSection}
          </div>
          <div class="box">
            <h3>Destinataire (laboratoire)</h3>
            ${buyerSection}
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="width:48px">N°</th>
              <th>Désignation</th>
              <th class="center" style="width:90px">Qté</th>
              <th class="center" style="width:110px">Reçu</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows ||
              `<tr><td colspan="4"><em>Aucun article accepté à livrer</em></td></tr>`
            }
          </tbody>
        </table>

        <div class="summary">
          <p><strong>Nombre de lignes:</strong> ${delivered.length}</p>
          <p><strong>Quantité totale:</strong> ${totalQty}</p>
        </div>

        <div class="signs">
          <div class="sign">
            <h4>Visa fournisseur</h4>
            <div class="line">Nom / signature / cachet</div>
          </div>
          <div class="sign">
            <h4>Visa livreur</h4>
            <div class="line">Nom / signature / date</div>
          </div>
          <div class="sign">
            <h4>Visa laboratoire</h4>
            <div class="line">Nom / signature / cachet</div>
          </div>
        </div>

        <p class="footer">
          Bon de livraison généré depuis Dz Labmarket — à imprimer et remettre au livreur.
        </p>
      </body>
    </html>
  `;

  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
    printWindow.close();
  }, 250);
};
