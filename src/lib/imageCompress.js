// Shrinks a photo in the browser until it fits a byte budget (the asset photo
// is stored on Bunny at ≤ 100 KB). It redraws the picture on a canvas as a
// JPEG, lowering the quality and then the size until it fits, and gives up
// with an error when even a small, low-quality copy is too big.

const KEEP_AS_IS = ['image/jpeg', 'image/png', 'image/webp'];
const SIDES = [1600, 1280, 1024, 800, 640, 480, 360];
const QUALITIES = [0.86, 0.76, 0.66, 0.56, 0.46];

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file could not be read as an image.')); };
    img.src = url;
  });
}

function toBlob(canvas, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/**
 * @returns {Promise<{ blob: Blob, fileName: string, width: number, height: number, originalBytes: number, compressed: boolean }>}
 */
export async function compressImage(file, maxBytes) {
  if (!file || !/^image\//.test(file.type || '')) throw new Error('Choose a JPEG, PNG or WebP image.');
  const img = await loadImage(file);
  const base = (file.name || 'asset').replace(/\.[^.]+$/, '') || 'asset';

  if (file.size <= maxBytes && KEEP_AS_IS.includes(file.type)) {
    return { blob: file, fileName: file.name, width: img.naturalWidth, height: img.naturalHeight, originalBytes: file.size, compressed: false };
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const longest = Math.max(img.naturalWidth, img.naturalHeight) || 1;
  for (const side of SIDES) {
    const scale = Math.min(1, side / longest);
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    ctx.fillStyle = '#fff'; // a transparent PNG would turn black as a JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of QUALITIES) {
      // eslint-disable-next-line no-await-in-loop
      const blob = await toBlob(canvas, quality);
      if (blob && blob.size <= maxBytes) {
        return { blob, fileName: `${base}.jpg`, width: canvas.width, height: canvas.height, originalBytes: file.size, compressed: true };
      }
    }
  }
  throw new Error(`Image must be ≤ ${Math.round(maxBytes / 1024)} KB after compression.`);
}
