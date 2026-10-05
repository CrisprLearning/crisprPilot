// A subtle "Crispr Learning" watermark on every page of a class-note PDF,
// added in the browser before upload.
//
// Each page gets the Crispr logo with "Crispr Learning" under it, centred on
// the visible page and tilted 30°, at a few percent opacity: visible when you
// look for it, but never in the way of reading. It is drawn on top of the
// page content (so full-page scans can't hide it) and adds vector text plus
// one shared logo image, so the file barely grows.
//
// Like compression, the output is deterministic for the same input, so the
// SHA-256 duplicate check keeps working.

import logoUrl from '../../assets/logo/crispr-logo-for-bright-bg.png?url';

const TEXT = 'Crispr Learning';
const ANGLE = 30; // degrees, counter-clockwise as seen on the page
const LOGO_OPACITY = 0.07;
const TEXT_OPACITY = 0.08;
const TEXT_GRAY = 0.35;
const LOGO_WIDTH_RATIO = 0.42; // logo width as a share of the page's shorter side
const TEXT_SIZE_RATIO = 0.06; // font size as a share of the page's shorter side
const GAP_RATIO = 0.02; // space between logo and text

let logoBytesPromise = null;
function logoBytes() {
  logoBytesPromise ??= fetch(logoUrl).then((r) => {
    if (!r.ok) throw new Error('Watermark logo not found');
    return r.arrayBuffer();
  });
  return logoBytesPromise;
}

// Rotate (x, y) by `deg` degrees about the origin.
function rotate(x, y, deg) {
  const rad = (deg * Math.PI) / 180;
  return [x * Math.cos(rad) - y * Math.sin(rad), x * Math.sin(rad) + y * Math.cos(rad)];
}

/**
 * Add the watermark to every page.
 *
 * @param {Blob} file a PDF
 * @param {{ onProgress?: (done: number, total: number) => void }} options
 * @returns {Promise<Blob>}
 */
export async function watermarkPdf(file, { onProgress } = {}) {
  const lib = await import('pdf-lib');
  const doc = await lib.PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
  const font = await doc.embedFont(lib.StandardFonts.HelveticaBold);
  const logo = await doc.embedPng(await logoBytes());

  const pages = doc.getPages();
  pages.forEach((page, index) => {
    const box = page.getCropBox();
    const pageRotation = ((page.getRotation().angle % 360) + 360) % 360;
    const shorter = Math.min(box.width, box.height);
    // Drawn angle so the mark appears at ANGLE on the displayed page
    // (viewers turn the page clockwise by /Rotate).
    const angle = ANGLE + pageRotation;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    const logoWidth = shorter * LOGO_WIDTH_RATIO;
    const logoHeight = logoWidth * (logo.height / logo.width);
    const fontSize = shorter * TEXT_SIZE_RATIO;
    const textWidth = font.widthOfTextAtSize(TEXT, fontSize);
    const gap = shorter * GAP_RATIO;
    const groupHeight = logoHeight + gap + fontSize;

    // Lay the group out around (0, 0) unrotated — logo on top, text below,
    // both centred — then rotate each element's bottom-left corner into place.
    const place = (localX, localY) => {
      const [x, y] = rotate(localX, localY, angle);
      return { x: cx + x, y: cy + y };
    };
    const logoAt = place(-logoWidth / 2, groupHeight / 2 - logoHeight);
    const textAt = place(-textWidth / 2, -groupHeight / 2);

    page.drawImage(logo, {
      ...logoAt,
      width: logoWidth,
      height: logoHeight,
      rotate: lib.degrees(angle),
      opacity: LOGO_OPACITY,
    });
    page.drawText(TEXT, {
      ...textAt,
      size: fontSize,
      font,
      color: lib.grayscale(TEXT_GRAY),
      rotate: lib.degrees(angle),
      opacity: TEXT_OPACITY,
    });
    onProgress?.(index + 1, pages.length);
  });

  const bytes = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
  return new Blob([bytes], { type: 'application/pdf' });
}
