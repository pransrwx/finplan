// Image downscaling for receipts. Stored as ArrayBuffer + mime (never Blob objects in IndexedDB).
const MAX_SIDE = 1280;
const MAX_BYTES = 1.5 * 1024 * 1024;
const THUMB = 160;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the image'));
    };
    img.decoding = 'async';
    img.src = url;
  });
}

function toBlob(canvas, quality) {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image encode failed'))), 'image/jpeg', quality));
}

function draw(img, maxSide) {
  const w = img.naturalWidth || img.width;
  const hgt = img.naturalHeight || img.height;
  const scale = Math.min(1, maxSide / Math.max(w, hgt));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(hgt * scale));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

export async function processImage(file) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('Not an image');
  if (file.size > 40 * 1024 * 1024) throw new Error('Image is too large');
  const img = await loadImage(file);
  let side = MAX_SIDE;
  let quality = 0.7;
  let canvas = draw(img, side);
  let blob = await toBlob(canvas, quality);
  let guard = 0;
  while (blob.size > MAX_BYTES && guard++ < 5) {
    side = Math.round(side * 0.8);
    quality = Math.max(0.5, quality - 0.05);
    canvas = draw(img, side);
    blob = await toBlob(canvas, quality);
  }
  const thumbBlob = await toBlob(draw(img, THUMB), 0.7);
  return { bytes: await blob.arrayBuffer(), thumbBytes: await thumbBlob.arrayBuffer(), mime: 'image/jpeg', canvas };
}

export function bytesToURL(bytes, mime = 'image/jpeg') {
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}
