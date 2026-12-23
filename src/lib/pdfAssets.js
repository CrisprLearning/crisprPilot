import { formatMoney, formatMoneyCompact, currencySymbol } from './money';
import { currencyInfo } from './localisation';
import { cachedPhotoUrl } from './photoCache';

/** What the PDF reports (Student 360, Batch Performance) share outside the page itself. */

// The PDF font has Latin glyphs only: a symbol such as ₹ is written as its code.
const plainSymbol = (currency) => {
  return /^[\x20-\x7e]*$/.test(currencySymbol(currency)) ? undefined : `${currencyInfo(currency).code} `;
};
export const pdfMoney = (minor, currency) => formatMoney(minor, { currency, symbol: plainSymbol(currency) });
/** Abbreviated as on screen once that reads better: "INR 12.4 L". */
export const pdfMoneyCompact = (minor, currency) => formatMoneyCompact(minor ?? 0, { currency, symbol: plainSymbol(currency) });

/** A photo as a square JPEG data URL, or null when it cannot be read (CORS, missing, slow). */
export function photoDataUrl(url, size = 240) {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new window.Image();
    const timer = setTimeout(() => resolve(null), 6000);
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      clearTimeout(timer);
      try {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        canvas.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    cachedPhotoUrl(url).then((src) => { img.src = src; });
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
