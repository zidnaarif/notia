// OCR nota di perangkat memakai Tesseract.js. Semua aset (worker, core
// wasm, data bahasa ind+eng) dimuat dari bundel lokal public/tesseract/
// yang disiapkan scripts/fetch-ocr-assets.mjs — tanpa CDN saat runtime.
//
// PENTING (penyebab scan gagal di APK 1.0.1–1.0.14): aapt Android
// mengupas ekstensi .gz dari aset dan menyimpannya tanpa kompresi,
// jadi file "ind.traineddata.gz" tidak ada di dalam APK (yang ada
// "ind.traineddata"). Karena itu data bahasa disimpan TANPA gzip dan
// worker dibuat dengan gzip:false — jangan kembalikan ke .gz.
// Semua varian core (termasuk relaxedsimd) wajib dibundel: worker
// memilihnya sesuai kemampuan perangkat dan importScripts 404 bila
// varian terpilih tidak ada (kasus 1.0.15 di HP modern).

import { parseReceiptText } from './receipt';

export type OcrProgress = (status: string, progress: number) => void;

interface OcrWorker {
  recognize: (image: string) => Promise<{ data: { text: string } }>;
  setParameters: (params: Record<string, string>) => Promise<unknown>;
}

let workerPromise: Promise<OcrWorker> | null = null;

async function getWorker(onProgress?: OcrProgress): Promise<OcrWorker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const Tesseract = await import('tesseract.js');
      const base = import.meta.env.BASE_URL.replace(/\/$/, '');
      return Tesseract.createWorker(['ind', 'eng'], undefined, {
        workerPath: `${base}/tesseract/worker.min.js`,
        corePath: `${base}/tesseract`,
        langPath: `${base}/tesseract/lang`,
        gzip: false,
        workerBlobURL: false,
        logger: (m: { status: string; progress: number }) =>
          onProgress?.(m.status, m.progress),
      }) as Promise<OcrWorker>;
    })();
    // Bila worker gagal dibuat (aset hilang dsb), jangan simpan promise
    // gagal selamanya — percobaan berikutnya harus bisa mencoba lagi.
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

async function loadBitmap(dataUrl: string): Promise<ImageBitmap | HTMLImageElement> {
  // createImageBitmap menghormati EXIF orientation foto galeri.
  try {
    const blob = await (await fetch(dataUrl)).blob();
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Foto tidak bisa dibaca.'));
      img.src = dataUrl;
    });
    return img;
  }
}

function toCanvas(img: ImageBitmap | HTMLImageElement, targetWidth = 1400) {
  const scale = targetWidth / img.width;
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas tidak tersedia.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

/** Grayscale + rentang kontras persentil (menjinakkan bayangan di kertas). */
function grayscaleNormalized(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const image = ctx.getImageData(0, 0, w, h);
  const d = image.data;
  const gray = new Uint8ClampedArray(w * h);
  const hist = new Array<number>(256).fill(0);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    gray[p] = g;
    hist[g]++;
  }
  const total = w * h;
  let lo = 0; let hi = 255; let acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > total * 0.01) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > total * 0.01) { hi = v; break; } }
  const range = Math.max(1, hi - lo);
  for (let p = 0; p < gray.length; p++) {
    gray[p] = Math.max(0, Math.min(255, Math.round(((gray[p] - lo) * 255) / range)));
  }
  return { image, gray };
}

function putGray(ctx: CanvasRenderingContext2D, image: ImageData, gray: Uint8ClampedArray) {
  const d = image.data;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    d[i] = gray[p]; d[i + 1] = gray[p]; d[i + 2] = gray[p]; d[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}

/** Adaptive threshold (mean lokal via integral image): teks tetap hitam
 *  walau separuh nota kena bayangan tangan / kertas melengkung. */
function adaptiveThreshold(gray: Uint8ClampedArray, w: number, h: number, win = 41, offset = 18) {
  const integ = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      integ[(y + 1) * (w + 1) + x + 1] = integ[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Uint8ClampedArray(w * h);
  const r = Math.floor(win / 2);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r); const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r); const x1 = Math.min(w, x + r + 1);
      const sum = integ[y1 * (w + 1) + x1] - integ[y0 * (w + 1) + x1]
        - integ[y1 * (w + 1) + x0] + integ[y0 * (w + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      out[y * w + x] = gray[y * w + x] < mean - offset ? 0 : 255;
    }
  }
  return out;
}

interface Variant { name: string; psm: string; dataUrl: string }

async function buildVariants(dataUrl: string): Promise<Variant[]> {
  const img = await loadBitmap(dataUrl);
  const { canvas, ctx } = toCanvas(img);
  const { width: w, height: h } = canvas;
  const { image, gray } = grayscaleNormalized(ctx, w, h);

  const variants: Variant[] = [];
  // 1) Adaptive threshold + PSM 6: paling tahan bayangan (terbukti di
  //    foto nota asli ber-bayangan tangan).
  putGray(ctx, image, adaptiveThreshold(gray, w, h));
  variants.push({ name: 'adaptif', psm: '6', dataUrl: canvas.toDataURL('image/png') });
  // 2) Grayscale kontras + PSM 6.
  putGray(ctx, image, gray);
  variants.push({ name: 'grayscale', psm: '6', dataUrl: canvas.toDataURL('image/png') });
  // 3) Asli berwarna + PSM 3 (bawaan) sebagai cadangan terakhir.
  ctx.drawImage(img, 0, 0, w, h);
  variants.push({ name: 'asli', psm: '3', dataUrl: canvas.toDataURL('image/jpeg', 0.9) });
  return variants;
}

/** Skor hasil OCR: total terbaca paling berharga, lalu merchant/kata kunci. */
function scoreText(text: string): number {
  const parsed = parseReceiptText(text);
  let score = 0;
  if (parsed.total) score += 50;
  if (parsed.merchant) score += 10;
  if (parsed.dateISO) score += 8;
  score += Math.min(parsed.items.length, 5) * 3;
  const lower = text.toLowerCase();
  for (const kw of ['total', 'subtotal', 'rp', 'kasir', 'struk', 'receipt', 'queue']) {
    if (lower.includes(kw)) score += 4;
  }
  score += Math.min((text.match(/\d{1,3}[.,]\d{3}/g) ?? []).length, 6) * 2;
  return score;
}

export async function recognizeReceipt(
  imageDataUrl: string,
  onProgress?: OcrProgress,
): Promise<string> {
  const worker = await getWorker(onProgress);
  const variants = await buildVariants(imageDataUrl);
  let bestText = '';
  let bestScore = -1;
  for (const variant of variants) {
    await worker.setParameters({ tessedit_pageseg_mode: variant.psm });
    const { data } = await worker.recognize(variant.dataUrl);
    const score = scoreText(data.text);
    if (score > bestScore) { bestScore = score; bestText = data.text; }
    // Total + merchant sudah ketemu: tidak perlu varian berikutnya.
    if (bestScore >= 64) break;
  }
  return bestText;
}

/** Kecilkan foto nota agar lampiran hemat tempat di penyimpanan lokal. */
export async function shrinkImage(dataUrl: string, maxWidth = 900): Promise<string> {
  const img = await loadBitmap(dataUrl);
  if (img.width <= maxWidth) return dataUrl;
  const canvas = document.createElement('canvas');
  canvas.width = maxWidth;
  canvas.height = Math.round((img.height * maxWidth) / img.width);
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.72);
}
