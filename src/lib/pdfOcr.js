// pdf.js and Tesseract, bundled from npm instead of injected from CDNs at
// runtime (no integrity checks, and the CDN pdf.js 3.x had CVE-2024-4367).
// Both are loaded on demand so they stay out of the main bundle, and their
// workers are same-origin files emitted by Vite.

let pdfjsPromise = null;
export function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]).then(([lib, worker]) => {
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      return lib;
    });
  }
  return pdfjsPromise;
}

// Open a user-supplied PDF. `isEvalSupported: false` keeps font programs
// from ever being evaluated as JavaScript.
export async function openPdf(data) {
  const lib = await loadPdfJs();
  return lib.getDocument({ data, isEvalSupported: false }).promise;
}

let tesseractPromise = null;
export function loadTesseract() {
  if (!tesseractPromise) {
    tesseractPromise = Promise.all([
      import('tesseract.js'),
      import('tesseract.js/dist/worker.min.js?url'),
    ]).then(([mod, worker]) => {
      const Tesseract = mod.default || mod;
      const options = {
        // A real same-origin worker script (not a blob URL) so it runs under
        // its own CSP; the OCR core and language data are fetched by the
        // worker from Tesseract's pinned CDN paths.
        workerPath: worker.default,
        workerBlobURL: false,
      };
      return {
        recognize: (image, lang = 'eng') => Tesseract.recognize(image, lang, options),
      };
    });
  }
  return tesseractPromise;
}
