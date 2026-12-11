const PDF_MIME = "application/pdf";
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46]; // %PDF

const IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const IMAGE_EXT = /\.(jpe?g|png|gif|webp)$/i;
const PDF_EXT = /\.pdf$/i;

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

const readFileHeader = async (file: File, length = 4): Promise<Uint8Array> => {
  const slice = file.slice(0, length);
  const buffer = await slice.arrayBuffer();
  return new Uint8Array(buffer);
};

const matchesMagic = (header: Uint8Array, magic: number[]): boolean =>
  magic.every((byte, index) => header[index] === byte);

const looksLikePdf = (file: File) =>
  file.type === PDF_MIME || PDF_EXT.test(file.name);

const looksLikeImage = (file: File) =>
  IMAGE_MIMES.has(file.type) || IMAGE_EXT.test(file.name);

export const validatePdfFile = async (
  file: File,
  maxSizeMb = 5
): Promise<FileValidationResult> => {
  if (!looksLikePdf(file)) {
    return { valid: false, error: "Seuls les fichiers PDF sont acceptés" };
  }
  if (file.size > maxSizeMb * 1024 * 1024) {
    return { valid: false, error: `La taille du fichier ne doit pas dépasser ${maxSizeMb}MB` };
  }
  try {
    const header = await readFileHeader(file);
    if (!matchesMagic(header, PDF_MAGIC)) {
      return { valid: false, error: "Le fichier n'est pas un PDF valide" };
    }
  } catch {
    return { valid: false, error: "Impossible de lire le fichier" };
  }
  return { valid: true };
};

export const validateImageFile = async (
  file: File,
  maxSizeMb = 5
): Promise<FileValidationResult> => {
  if (!looksLikeImage(file)) {
    return { valid: false, error: "Format d'image non supporté (JPEG, PNG, WebP, GIF)" };
  }
  if (file.size > maxSizeMb * 1024 * 1024) {
    return { valid: false, error: `La taille de l'image ne doit pas dépasser ${maxSizeMb}MB` };
  }
  return { valid: true };
};

/** Identity / registration docs: PDF or image only. */
export const validateDocumentFile = async (
  file: File,
  maxSizeMb = 5
): Promise<FileValidationResult> => {
  if (looksLikePdf(file)) {
    return validatePdfFile(file, maxSizeMb);
  }
  if (looksLikeImage(file)) {
    return validateImageFile(file, maxSizeMb);
  }
  return {
    valid: false,
    error: "Seuls les fichiers PDF ou images (JPEG, PNG, WebP, GIF) sont acceptés",
  };
};

export const DOCUMENT_FILE_ACCEPT =
  "application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png,image/webp,.webp,image/gif,.gif";

export const validatePaymentProofFile = async (file: File): Promise<FileValidationResult> => {
  return validatePdfFile(file, 10);
};
