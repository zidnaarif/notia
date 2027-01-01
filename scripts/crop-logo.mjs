// Memotong ikon N logo resmi Notia (Konsep 1) dari gambar acuan dan
// membuat latarnya transparan, agar logo di aplikasi & ikon launcher
// PERSIS gambar acuan — bukan gambar ulang SVG.
//
// Cara pakai:
//   npm run assets:logo -- [path-gambar-acuan]
//   NOTIA_LOGO_REFERENCE=/path/acuan.webp npm run assets:logo
// Tanpa argumen, script mencari acuan di (berurutan):
//   assets/logo-reference.webp
//   ~/workspace/user/media_library/image/media-generation-buat-preview-logo-untuk-aplika-0-b222782a-fd81-4d51-b4eb-86cdef89bdc5.webp
//
// Hasil (biner hasil generate, di-gitignore):
//   public/logo-notia.png  -> dipakai UI (header Beranda, kartu brand)
//   assets/logo-notia.png  -> sumber ikon launcher & splash Android
//                             (npm run assets:android)
//
// Metode: ikon N besar di bagian atas acuan dideteksi otomatis (piksel
// biru jenuh di 40% atas gambar), dipotong dengan padding kecil, lalu
// transparansi dibuat dengan alpha matting terhadap warna latar pucat
// acuan: alpha sebanding jarak warna piksel dari warna latar, dan warna
// tepi di-decontaminasi (unblend dari latar) agar tidak ada halo biru muda.
import { access, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const candidates = [
  process.argv[2],
  process.env.NOTIA_LOGO_REFERENCE,
  path.join(root, 'assets/logo-reference.webp'),
  path.join(
    os.homedir(),
    'workspace/user/media_library/image/media-generation-buat-preview-logo-untuk-aplika-0-b222782a-fd81-4d51-b4eb-86cdef89bdc5.webp',
  ),
].filter(Boolean);

let source;
for (const candidate of candidates) {
  try {
    await access(candidate);
    source = candidate;
    break;
  } catch { /* coba kandidat berikutnya */ }
}
if (!source) {
  console.error(
    'Gambar acuan logo tidak ditemukan. Jalankan:\n'
    + '  npm run assets:logo -- /path/ke/gambar-acuan.webp',
  );
  process.exit(1);
}

const { data, info } = await sharp(source).raw().toBuffer({ resolveWithObject: true });
const { width, height, channels } = info;
const px = (x, y) => {
  const i = (y * width + x) * channels;
  return [data[i], data[i + 1], data[i + 2]];
};

// Warna latar acuan dari sudut kiri atas.
const bg = px(8, 8);

// Deteksi bbox ikon N: pita baris pertama berisi piksel biru jenuh/gelap
// di bagian atas gambar. Pita berhenti pada celah kosong sebelum wordmark,
// jadi wordmark & kartu contoh di bawahnya tidak ikut terpotong.
const isLogoPixel = (x, y) => {
  const [r, , b] = px(x, y);
  return b - r > 45 && r < 190;
};
let minX = Infinity, maxX = -1, minY = Infinity, maxY = -1;
let gapRows = 0;
for (let y = 0; y < Math.floor(height * 0.6); y++) {
  let rowMin = Infinity, rowMax = -1;
  for (let x = 0; x < width; x++) {
    if (isLogoPixel(x, y)) {
      if (x < rowMin) rowMin = x;
      if (x > rowMax) rowMax = x;
    }
  }
  if (rowMax < 0) {
    if (maxY >= 0 && ++gapRows > 12) break; // celah setelah ikon N: selesai
    continue;
  }
  gapRows = 0;
  if (rowMin < minX) minX = rowMin;
  if (rowMax > maxX) maxX = rowMax;
  if (y < minY) minY = y;
  maxY = y;
}
if (maxX < 0) {
  console.error('Ikon N tidak terdeteksi di bagian atas gambar acuan.');
  process.exit(1);
}

const PAD = 8;
const left = Math.max(0, minX - PAD);
const top = Math.max(0, minY - PAD);
const cropWidth = Math.min(width - left, maxX - minX + 1 + PAD * 2);
const cropHeight = Math.min(height - top, maxY - minY + 1 + PAD * 2);

// Alpha matting: alpha dari jarak warna ke latar; warna di-unblend
// dari latar agar tepi anti-alias tidak menyisakan halo pucat.
const out = Buffer.alloc(cropWidth * cropHeight * 4);
const NEAR = 14; // jarak <= ini: latar murni, alpha 0
const FAR = 90; // jarak >= ini: logo murni, alpha 255
for (let y = 0; y < cropHeight; y++) {
  for (let x = 0; x < cropWidth; x++) {
    const [r, g, b] = px(left + x, top + y);
    const dist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
    const alpha = Math.max(0, Math.min(1, (dist - NEAR) / (FAR - NEAR)));
    const i = (y * cropWidth + x) * 4;
    if (alpha <= 0) {
      out[i + 3] = 0;
      continue;
    }
    const unblend = (c, bgc) => Math.max(0, Math.min(255, Math.round((c - (1 - alpha) * bgc) / alpha)));
    out[i] = unblend(r, bg[0]);
    out[i + 1] = unblend(g, bg[1]);
    out[i + 2] = unblend(b, bg[2]);
    out[i + 3] = Math.round(alpha * 255);
  }
}

const logo = sharp(out, { raw: { width: cropWidth, height: cropHeight, channels: 4 } });
for (const dest of ['public/logo-notia.png', 'assets/logo-notia.png']) {
  const file = path.join(root, dest);
  await mkdir(path.dirname(file), { recursive: true });
  await logo.clone().png().toFile(file);
  console.log('generated', dest, `${cropWidth}x${cropHeight}`);
}
console.log(
  `Sumber: ${source}\nBbox ikon N: x ${minX}..${maxX}, y ${minY}..${maxY} `
  + `(rasio ${((maxX - minX + 1) / (maxY - minY + 1)).toFixed(3)}), latar rgb(${bg.join(',')})`,
);
