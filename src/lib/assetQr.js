// QR codes for asset stickers. The payload is the Asset ID itself ("A001"),
// so any phone scanner shows it. Codes are drawn from the QR module matrix:
// as an SVG path on screen, a PNG for one sticker, and vector squares in the
// sticker PDF so they print sharp at 1 inch.

import QRCode from 'qrcode';
import { instituteToday } from './instituteTime.js';

const QUIET = 2; // modules of white border around the code

export function qrMatrix(text) {
  const { modules } = QRCode.create(String(text), { errorCorrectionLevel: 'M' });
  return { size: modules.size, dark: (x, y) => modules.get(y, x) === 1 || modules.get(y, x) === true };
}

// Runs of dark modules per row: [{ x, y, w }], cheaper to draw than squares.
function runs(matrix) {
  const out = [];
  for (let y = 0; y < matrix.size; y += 1) {
    let x = 0;
    while (x < matrix.size) {
      if (!matrix.dark(x, y)) { x += 1; continue; }
      const start = x;
      while (x < matrix.size && matrix.dark(x, y)) x += 1;
      out.push({ x: start, y, w: x - start });
    }
  }
  return out;
}

// { viewBox, d } for an <svg><path d/></svg> of the code with its quiet zone.
export function qrSvg(text) {
  const matrix = qrMatrix(text);
  const total = matrix.size + QUIET * 2;
  const d = runs(matrix).map((r) => `M${r.x + QUIET} ${r.y + QUIET}h${r.w}v1h-${r.w}z`).join('');
  return { viewBox: `0 0 ${total} ${total}`, d };
}

function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// One sticker as a PNG: the code with the Asset ID under it.
export async function downloadQrPng(code) {
  const matrix = qrMatrix(code);
  const total = matrix.size + QUIET * 2;
  const cell = Math.floor(560 / total);
  const qrPx = cell * total;
  const canvas = document.createElement('canvas');
  canvas.width = qrPx;
  canvas.height = qrPx + Math.round(cell * 6);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  runs(matrix).forEach((r) => ctx.fillRect((r.x + QUIET) * cell, (r.y + QUIET) * cell, r.w * cell, cell));
  ctx.font = `700 ${Math.round(cell * 3.6)}px Helvetica, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, canvas.width / 2, qrPx + (canvas.height - qrPx) / 2 - cell * 0.6);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  saveBlob(blob, `${code}_QR.png`);
}

// Named by today on the institute's calendar, not the browser's.
export function qrPdfFileName(date = new Date()) {
  return `Assets_QR_${instituteToday(date)}.pdf`;
}

const INCH = 72;
const PAGE = { w: 595.28, h: 841.89 }; // A4 in points
const MARGIN = 0.5 * INCH;

// Stickers per A4 page: 7 across, 10 down, 1 inch each, no gap between them
// (a faint guide marks where to cut).
export const STICKER_LAYOUT = {
  cols: Math.floor((PAGE.w - MARGIN * 2) / INCH),
  rows: Math.floor((PAGE.h - MARGIN * 2) / INCH),
};

/**
 * A print-ready PDF of 1 inch × 1 inch stickers, one per code, the QR on top
 * and the Asset ID under it. Returns the PDF bytes.
 *
 * @param {string[]} codes
 */
export async function buildQrStickerPdf(codes) {
  const lib = await import('pdf-lib');
  const { PDFDocument, StandardFonts, rgb } = lib;
  const doc = await PDFDocument.create();
  doc.setTitle('Asset QR stickers');
  doc.setCreator('Crispr Pilot');
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const { cols, rows } = STICKER_LAYOUT;
  const perPage = cols * rows;
  const left = (PAGE.w - cols * INCH) / 2;
  const top = PAGE.h - (PAGE.h - rows * INCH) / 2;
  const guide = rgb(0.82, 0.84, 0.87);
  const black = rgb(0, 0, 0);

  const qrBox = 0.76 * INCH; // code incl. quiet zone
  const textSize = 8.5;

  let page = null;
  codes.forEach((code, index) => {
    const slot = index % perPage;
    if (slot === 0) page = doc.addPage([PAGE.w, PAGE.h]);
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    const x0 = left + col * INCH;
    const y0 = top - (row + 1) * INCH; // bottom-left of the sticker

    page.drawRectangle({ x: x0, y: y0, width: INCH, height: INCH, borderColor: guide, borderWidth: 0.35, borderDashArray: [1.5, 1.5] });

    const matrix = qrMatrix(code);
    const total = matrix.size + QUIET * 2;
    const cell = qrBox / total;
    const qx = x0 + (INCH - qrBox) / 2;
    const qTop = y0 + INCH - 2; // 2 pt from the sticker's top edge
    runs(matrix).forEach((r) => {
      page.drawRectangle({
        x: qx + (r.x + QUIET) * cell,
        y: qTop - (r.y + QUIET + 1) * cell,
        width: r.w * cell + 0.02, // a hair of overlap so runs do not show seams
        height: cell + 0.02,
        color: black,
      });
    });

    const width = font.widthOfTextAtSize(code, textSize);
    page.drawText(code, { x: x0 + (INCH - width) / 2, y: y0 + 6, size: textSize, font, color: black });
  });

  return doc.save();
}

export async function downloadQrStickerPdf(codes, fileName = qrPdfFileName()) {
  const bytes = await buildQrStickerPdf(codes);
  saveBlob(new Blob([bytes], { type: 'application/pdf' }), fileName);
}
