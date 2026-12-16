export type PdfJsRenderTask = {
  promise: Promise<void>;
  /** Abort an in-flight render (rejects `promise` with RenderingCancelledException). */
  cancel: () => void;
};

export type PdfJsPage = {
  getViewport: (opts: { scale: number }) => {
    width: number;
    height: number;
  };
  render: (opts: {
    canvasContext: CanvasRenderingContext2D;
    viewport: { width: number; height: number };
  }) => PdfJsRenderTask;
};

export type PdfJsDocument = {
  numPages: number;
  getPage: (n: number) => Promise<PdfJsPage>;
  /** Free the worker-side document (call when the viewer closes). */
  destroy: () => Promise<void>;
};

type PdfJsLib = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (src: string | { data: ArrayBuffer } | { url: string }) => {
    promise: Promise<PdfJsDocument>;
  };
};

let loading: Promise<PdfJsLib> | null = null;

/** Load vendored PDF.js from `/public/pdfjs` (same-origin, CSP-safe). */
export function loadPdfJs(): Promise<PdfJsLib> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("PDF.js requires a browser"));
  }
  const existing = (window as unknown as { pdfjsLib?: PdfJsLib }).pdfjsLib;
  if (existing) return Promise.resolve(existing);

  if (loading) return loading;

  loading = new Promise<PdfJsLib>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/pdfjs/pdf.min.js";
    script.async = true;
    script.onload = () => {
      const lib = (window as unknown as { pdfjsLib?: PdfJsLib }).pdfjsLib;
      if (!lib) {
        reject(new Error("PDF.js failed to initialize"));
        loading = null;
        return;
      }
      lib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.js";
      resolve(lib);
    };
    script.onerror = () => {
      loading = null;
      reject(new Error("Impossible de charger PDF.js"));
    };
    document.head.appendChild(script);
  });

  return loading;
}
