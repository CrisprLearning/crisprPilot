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

/**
 * A square avatar from any picture: the middle of the picture, cropped to a
 * square and drawn at `side` pixels as a JPEG, with the quality lowered until
 * it is at most `maxBytes`. A picture smaller than `side` is not enlarged
 * (but is never smaller than `minSide`, the least the server accepts).
 *
 * @returns {Promise<{ blob: Blob, side: number }>}
 */
export async function squareAvatar(file, { side = 256, minSide = 64, maxBytes = 60 * 1024 } = {}) {
  if (!file || !KEEP_AS_IS.includes(file.type || '')) throw new Error('Choose a JPEG, PNG or WebP image.');
  const img = await loadImage(file);
  const shortest = Math.min(img.naturalWidth, img.naturalHeight);
  if (!shortest) throw new Error('That file could not be read as an image.');
  if (shortest < minSide) throw new Error(`That picture is too small. Choose one at least ${minSide} pixels wide and tall.`);

  const size = Math.min(side, shortest);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // a transparent PNG would turn black as a JPEG
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    img,
    (img.naturalWidth - shortest) / 2, (img.naturalHeight - shortest) / 2, shortest, shortest,
    0, 0, size, size,
  );
  for (const quality of [0.9, ...QUALITIES]) {
    // eslint-disable-next-line no-await-in-loop
    const blob = await toBlob(canvas, quality);
    if (blob && blob.size <= maxBytes) return { blob, side: size };
  }
  throw new Error('That picture could not be made small enough. Try another one.');
}
