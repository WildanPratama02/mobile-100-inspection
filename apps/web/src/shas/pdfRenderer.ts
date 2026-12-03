/**
 * Draws a SHAS PDF with pdf.js (ADR-028 decision 6, doc 03 §4.12): Chrome on Android does not show a PDF inside a
 * page. pdf.js and its worker load only when a SHAS is opened; both are in the service worker's precache, and so are
 * the standard fonts under `/pdfjs/standard_fonts/` (`pdfjsAssets` in vite.config.ts), so the viewer works offline.
 * WebAssembly decoders (JBIG2, JPEG 2000 images) stay off: they would need `'wasm-unsafe-eval'` in the
 * Content-Security-Policy.
 */

export interface PdfDocument {
  pages: number;
  /**
   * Draws page `page` (1-based) into `canvas`, `width` CSS pixels wide at zoom 1. A newer call cancels a drawing
   * still under way; the cancelled call resolves without drawing.
   */
  render(page: number, canvas: HTMLCanvasElement, width: number, zoom: number): Promise<void>;
  destroy(): void;
}

export type OpenPdf = (pdf: Blob) => Promise<PdfDocument>;

/** Device pixels per canvas at most (about 16 megapixels): a zoomed page on a sharp screen stays drawable. */
const MAX_CANVAS_PIXELS = 16_000_000;

export const openPdf: OpenPdf = async (blob) => {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    // Bundled by Vite as a `.js` file: a server without the `.mjs` MIME type still sends it as JavaScript.
    import('pdfjs-dist/build/pdf.worker.min.mjs?worker&url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const loading = pdfjs.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    standardFontDataUrl: new URL('/pdfjs/standard_fonts/', window.location.href).href,
    useWasm: false,
  });
  const pdf = await loading.promise;
  let task: { cancel: () => void; promise: Promise<void> } | null = null;

  return {
    pages: pdf.numPages,
    async render(pageNumber, canvas, width, zoom) {
      task?.cancel();
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const css = (width / base.width) * zoom;
      const ratio = window.devicePixelRatio || 1;
      const fit = Math.sqrt(MAX_CANVAS_PIXELS / (base.width * base.height * (css * ratio) ** 2));
      const viewport = page.getViewport({ scale: css * ratio * Math.min(1, fit) });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(base.width * css)}px`;
      canvas.style.height = `${Math.floor(base.height * css)}px`;
      const current = page.render({ canvas, viewport });
      task = current;
      try {
        await current.promise;
      } catch (error) {
        if ((error as { name?: string }).name !== 'RenderingCancelledException') throw error;
      }
    },
    destroy() {
      task?.cancel();
      void loading.destroy();
    },
  };
};
