// Client-side PDF compression for class notes, before upload.
//
// Class-note PDFs are mostly large because of the images inside them: scanned
// pages, photos of the board, screenshots. This re-encodes each large image as
// a smaller JPEG (downscaled to the level's longest side, at the level's JPEG
// quality) and rewrites the file with compact object streams. Text, fonts and
// vector drawings are left untouched, so text stays sharp and searchable —
// unlike rasterising whole pages.
//
// Images this can't safely re-encode are kept as they are: CMYK and indexed
// colour, 16-bit or 1-bit images, stencil masks, colour-key masks, custom
// Decode arrays, PNG-predicted streams, and the soft masks (alpha) of other
// images. An image is only replaced when the new one is clearly smaller.
//
// The output is deterministic for the same input and level in the same
// browser (no new timestamps are written), so re-compressing the same
// original gives the same bytes — and the same SHA-256 — which keeps the
// duplicate check working.
//
// pdf-lib (~0.5 MB) is loaded on first use, so it stays out of the main bundle.

export const COMPRESSION_LEVELS = [
  { id: 'less', label: 'Less compression', hint: 'High quality, smaller saving', maxSide: 2400, quality: 0.85 },
  { id: 'recommended', label: 'Recommended', hint: 'Good quality, good saving', maxSide: 1600, quality: 0.7 },
  { id: 'extreme', label: 'Extreme compression', hint: 'Lower quality, biggest saving', maxSide: 1100, quality: 0.5 },
];

export const DEFAULT_COMPRESSION_LEVEL = 'recommended';

// Images smaller than this (encoded bytes) aren't worth touching.
const MIN_IMAGE_BYTES = 20 * 1024;
// A re-encoded image must be at least this much smaller to replace the original.
const MIN_IMAGE_SAVING = 0.9;

function levelById(id) {
  return COMPRESSION_LEVELS.find((l) => l.id === id) || COMPRESSION_LEVELS[1];
}

function nameOf(lib, value) {
  return value instanceof lib.PDFName ? value.asString().replace(/^\//, '') : null;
}

// The image's filters as a list of names (['DCTDecode'], ['FlateDecode'], …);
// null when the Filter entry is something unexpected.
function filtersOf(lib, dict) {
  const filter = dict.lookup(lib.PDFName.of('Filter'));
  if (!filter) return [];
  if (filter instanceof lib.PDFName) return [nameOf(lib, filter)];
  if (filter instanceof lib.PDFArray) {
    const names = filter.asArray().map((f) => nameOf(lib, dict.context.lookup(f)));
    return names.every(Boolean) ? names : null;
  }
  return null;
}

// Number of colour components when the colour space is plain gray or RGB
// (directly, or as an ICC profile with N = 1 or 3); null otherwise.
function grayOrRgbComponents(lib, dict) {
  const cs = dict.lookup(lib.PDFName.of('ColorSpace'));
  if (cs instanceof lib.PDFName) {
    const name = nameOf(lib, cs);
    if (name === 'DeviceRGB' || name === 'CalRGB') return 3;
    if (name === 'DeviceGray' || name === 'CalGray') return 1;
    return null;
  }
  if (cs instanceof lib.PDFArray) {
    const family = nameOf(lib, dict.context.lookup(cs.get(0)));
    if (family === 'CalRGB') return 3;
    if (family === 'CalGray') return 1;
    if (family === 'ICCBased') {
      const profile = dict.context.lookup(cs.get(1));
      const n = profile?.dict?.lookup(lib.PDFName.of('N'));
      const count = n instanceof lib.PDFNumber ? n.asNumber() : null;
      return count === 3 || count === 1 ? count : null;
    }
  }
  return null;
}

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Decode the image into something drawImage() accepts, or null when it can't be decoded safely.
async function decodeImage(lib, stream, width, height) {
  const dict = stream.dict;
  const filters = filtersOf(lib, dict);
  if (!filters || filters.length !== 1) return null;
  if (dict.has(lib.PDFName.of('Decode')) || dict.has(lib.PDFName.of('DecodeParms'))) return null;
  const components = grayOrRgbComponents(lib, dict);
  if (!components) return null;

  if (filters[0] === 'DCTDecode') {
    try {
      return await createImageBitmap(new Blob([stream.contents], { type: 'image/jpeg' }));
    } catch {
      return null;
    }
  }

  if (filters[0] === 'FlateDecode') {
    const bpc = dict.lookup(lib.PDFName.of('BitsPerComponent'));
    if (!(bpc instanceof lib.PDFNumber) || bpc.asNumber() !== 8) return null;
    let raw;
    try {
      raw = await inflate(stream.contents);
    } catch {
      return null;
    }
    if (raw.length < width * height * components) return null;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0, p = 0; i < width * height; i += 1, p += components) {
      const r = raw[p];
      rgba[i * 4] = r;
      rgba[i * 4 + 1] = components === 3 ? raw[p + 1] : r;
      rgba[i * 4 + 2] = components === 3 ? raw[p + 2] : r;
      rgba[i * 4 + 3] = 255;
    }
    return createImageBitmap(new ImageData(rgba, width, height));
  }

  return null;
}

function canvasToJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('JPEG encoding failed'))), 'image/jpeg', quality);
  });
}

/**
 * Compress a PDF File/Blob in the browser.
 *
 * @param {File|Blob} file
 * @param {{ level?: string, onProgress?: (done: number, total: number, estimatedSize: number) => void }} options
 *   `estimatedSize` is the original size less what the images re-encoded so far saved.
 * @returns {Promise<{ blob: Blob, originalSize: number, size: number, imagesTotal: number, imagesCompressed: number }>}
 */
export async function compressPdf(file, { level = DEFAULT_COMPRESSION_LEVEL, onProgress } = {}) {
  const lib = await import('pdf-lib');
  const { maxSide, quality } = levelById(level);
  const original = new Uint8Array(await file.arrayBuffer());
  // updateMetadata: false keeps the output deterministic (no new ModDate/Producer).
  const doc = await lib.PDFDocument.load(original, { updateMetadata: false, ignoreEncryption: false });
  const context = doc.context;

  const images = [];
  const softMasks = new Set();
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof lib.PDFRawStream)) continue;
    const dict = object.dict;
    if (nameOf(lib, dict.lookup(lib.PDFName.of('Subtype'))) !== 'Image') continue;
    const smask = dict.get(lib.PDFName.of('SMask'));
    if (smask instanceof lib.PDFRef) softMasks.add(smask.toString());
    images.push([ref, object]);
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let compressed = 0;
  let saved = 0;
  let done = 0;
  onProgress?.(0, images.length, original.length);

  for (const [ref, stream] of images) {
    done += 1;
    const dict = stream.dict;
    const width = dict.lookup(lib.PDFName.of('Width'))?.asNumber?.();
    const height = dict.lookup(lib.PDFName.of('Height'))?.asNumber?.();
    const imageMask = dict.lookup(lib.PDFName.of('ImageMask'));
    const skip = softMasks.has(ref.toString())
      || stream.contents.length < MIN_IMAGE_BYTES
      || !width || !height
      || (imageMask instanceof lib.PDFBool && imageMask.asBoolean())
      || dict.lookup(lib.PDFName.of('Mask')) instanceof lib.PDFArray;
    if (!skip) {
      const bitmap = await decodeImage(lib, stream, width, height);
      if (bitmap) {
        const scale = Math.min(1, maxSide / Math.max(width, height));
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close?.();
        const jpeg = new Uint8Array(await (await canvasToJpeg(canvas, quality)).arrayBuffer());
        if (jpeg.length < stream.contents.length * MIN_IMAGE_SAVING) {
          const entries = {
            Type: 'XObject',
            Subtype: 'Image',
            Width: canvas.width,
            Height: canvas.height,
            ColorSpace: 'DeviceRGB',
            BitsPerComponent: 8,
            Filter: 'DCTDecode',
          };
          const replacement = context.stream(jpeg, entries);
          // Keep the soft mask (alpha) and rendering hints; a soft mask may differ in size.
          for (const key of ['SMask', 'Interpolate', 'Intent', 'OC']) {
            const value = dict.get(lib.PDFName.of(key));
            if (value !== undefined) replacement.dict.set(lib.PDFName.of(key), value);
          }
          context.assign(ref, replacement);
          compressed += 1;
          saved += stream.contents.length - jpeg.length;
        }
      }
    }
    onProgress?.(done, images.length, original.length - saved);
    // Let the page repaint between images on long documents.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  const bytes = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
  return {
    blob: new Blob([bytes], { type: 'application/pdf' }),
    originalSize: original.length,
    size: bytes.length,
    imagesTotal: images.length,
    imagesCompressed: compressed,
  };
}

// Open a PDF Blob in a new tab for a quality check. Returns false when the
// browser blocked the pop-up.
export function previewPdf(blob) {
  const url = URL.createObjectURL(blob);
  const tab = window.open(url, '_blank');
  // The tab has loaded the blob by then; free the memory.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return tab !== null;
}

// How many pages a PDF has. Password-protected files are counted too.
export async function countPdfPages(file) {
  const lib = await import('pdf-lib');
  const doc = await lib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false });
  return doc.getPageCount();
}
