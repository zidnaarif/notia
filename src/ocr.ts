// OCR nota di perangkat memakai Tesseract.js. Semua aset (worker, core
// wasm, data bahasa ind+eng) dimuat dari bundel lokal public/tesseract/
// yang disiapkan scripts/fetch-ocr-assets.mjs — tanpa CDN saat runtime.

export type OcrProgress = (status: string, progress: number) => void;

let workerPromise: Promise<unknown> | null = null;

async function getWorker(onProgress?: OcrProgress) {
  if (!workerPromise) {
    workerPromise = (async () => {
      const Tesseract = await import('tesseract.js');
      const base = import.meta.env.BASE_URL.replace(/\/$/, '');
      return Tesseract.createWorker(['ind', 'eng'], undefined, {
        workerPath: `${base}/tesseract/worker.min.js`,
        corePath: `${base}/tesseract`,
        langPath: `${base}/tesseract/lang`,
        workerBlobURL: false,
        logger: (m: { status: string; progress: number }) =>
          onProgress?.(m.status, m.progress),
      });
    })();
  }
  return workerPromise as Promise<{
    recognize: (image: string) => Promise<{ data: { text: string } }>;
  }>;
}

export async function recognizeReceipt(
  imageDataUrl: string,
  onProgress?: OcrProgress,
): Promise<string> {
  const worker = await getWorker(onProgress);
  const { data } = await worker.recognize(imageDataUrl);
  return data.text;
}

/** Kecilkan foto nota agar lampiran hemat tempat di penyimpanan lokal. */
export async function shrinkImage(dataUrl: string, maxWidth = 900): Promise<string> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Foto tidak bisa dibaca.'));
    img.src = dataUrl;
  });
  if (img.width <= maxWidth) return dataUrl;
  const canvas = document.createElement('canvas');
  canvas.width = maxWidth;
  canvas.height = Math.round((img.height * maxWidth) / img.width);
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.72);
}
