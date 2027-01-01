// Menyiapkan aset OCR Tesseract.js secara LOKAL di public/tesseract/ agar
// scan nota bekerja di perangkat tanpa CDN saat runtime.
//
// Aset ini biner besar (worker, core wasm, traineddata bahasa), jadi tidak
// di-commit (lihat .gitignore). Jalankan sebelum build APK / web:
//   npm run assets:ocr
// CI menjalankannya otomatis sebelum build.
import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public/tesseract');
const langDir = path.join(outDir, 'lang');
await mkdir(langDir, { recursive: true });

async function exists(file) {
  try { return (await stat(file)).size > 0; } catch { return false; }
}

// Worker + core dari node_modules (sudah terpasang lewat npm install).
const copies = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core.wasm.js', 'tesseract-core.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd.wasm.js', 'tesseract-core-simd.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
];
for (const [src, dest] of copies) {
  await copyFile(path.join(root, src), path.join(outDir, dest));
  console.log('copied', dest);
}

// Data bahasa Indonesia + Inggris (tessdata_fast, model LSTM).
for (const lang of ['ind', 'eng']) {
  const dest = path.join(langDir, `${lang}.traineddata.gz`);
  if (await exists(dest)) { console.log('exists', `${lang}.traineddata.gz`); continue; }
  const url = `https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/${lang}.traineddata`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Gagal mengunduh ${url}: HTTP ${res.status}`);
  const { gzipSync } = await import('node:zlib');
  await writeFile(dest, gzipSync(Buffer.from(await res.arrayBuffer())));
  console.log('downloaded', `${lang}.traineddata.gz`);
}
console.log('Selesai: aset OCR lokal siap di public/tesseract/');
