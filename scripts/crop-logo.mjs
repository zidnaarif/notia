// Memotong ikon N dan tulisan "Notia" logo resmi Notia (Konsep 1) dari
// gambar acuan dan membuat latarnya transparan, agar logo & wordmark di
// aplikasi PERSIS gambar acuan — bukan gambar ulang SVG/teks.
//
// Cara pakai:
//   npm run assets:logo -- [path-gambar-acuan]
//   NOTIA_LOGO_REFERENCE=/path/acuan.webp npm run assets:logo
// Tanpa argumen, script mencari acuan di (berurutan):
//   assets/logo-reference.webp
//   ~/workspace/user/media_library/image/media-generation-buat-preview-logo-untuk-aplika-0-b222782a-fd81-4d51-b4eb-86cdef89bdc5.webp
//
// Hasil (biner hasil generate, di-gitignore):
//   public/logo-notia.png            -> ikon N UI (header, kartu brand)
//   assets/logo-notia.png            -> sumber ikon launcher & splash
//   public/wordmark-notia.png        -> tulisan "Notia" navy (tema terang)
//   public/wordmark-notia-light.png  -> tulisan "Notia" putih (tema gelap /
//                                       kartu brand gelap, dari kartu gelap
//                                       di acuan)
//   public/logo-notia-light.png      -> ikon N biru terang dari kartu gelap
//                                       acuan, transparan tanpa alas putih
//                                       untuk kartu brand biru tua
//
// Metode: pita baris berisi piksel logo di bagian atas acuan dideteksi
// otomatis — pita pertama ikon N besar, pita kedua tulisan "Notia" besar
// di bawahnya (tagline kecil di bawahnya tidak ikut). Varian putih dipotong
// dari kartu gelap di kanan bawah acuan. Transparansi dibuat dengan alpha
// matting terhadap warna latar masing-masing potongan: alpha sebanding
// jarak warna piksel dari warna latar, dan warna tepi di-decontaminasi
// (unblend dari latar) agar tidak ada halo.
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
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Warna latar acuan dari sudut kiri atas.
const bg = px(8, 8);

// Pita baris berisi piksel yang jauh dari latar, di 60% atas gambar:
// pita 1 = ikon N, pita 2 = tulisan "Notia", pita 3 = tagline (diabaikan).
const bands = [];
let band = null;
for (let y = 0; y < Math.floor(height * 0.6); y++) {
  let rowMin = Infinity, rowMax = -1;
  for (let x = 0; x < width; x++) {
    if (dist(px(x, y), bg) > 45) {
      if (x < rowMin) rowMin = x;
      if (x > rowMax) rowMax = x;
    }
  }
  if (rowMax < 0) {
    if (band && y - band.maxY > 12) { bands.push(band); band = null; }
    continue;
  }
  if (!band) band = { minX: rowMin, maxX: rowMax, minY: y, maxY: y };
  else {
    band.minX = Math.min(band.minX, rowMin);
    band.maxX = Math.max(band.maxX, rowMax);
    band.maxY = y;
  }
}
if (band) bands.push(band);
if (bands.length < 2) {
  console.error('Ikon N / tulisan Notia tidak terdeteksi di bagian atas gambar acuan.');
  process.exit(1);
}
const [iconBand, wordmarkBand] = bands;

// Kartu gelap di kanan bawah acuan: kolom-kolom di 25% bawah gambar yang
// mayoritas pikselnya navy gelap; rentang kolom terkanan yang rapat adalah
// kartu gelapnya. Di dalamnya, tulisan "Notia" putih adalah pita baris
// berisi piksel terang (ikon N biru tidak ikut karena tidak putih).
const navy = (x, y) => { const [r, g, b] = px(x, y); return r < 30 && g < 55 && b > 35 && b < 120; };
const yStart = Math.floor(height * 0.75);
let cardMinX = -1, cardMaxX = -1, cardMinY = Infinity, cardMaxY = -1;
for (let x = Math.floor(width * 0.4); x < width; x++) {
  let n = 0;
  for (let y = yStart; y < height; y++) if (navy(x, y)) n++;
  if (n > (height - yStart) * 0.5) {
    if (cardMinX < 0) cardMinX = x;
    cardMaxX = x;
  }
}
if (cardMinX >= 0) {
  for (let y = yStart; y < height; y++) {
    let n = 0;
    for (let x = cardMinX; x <= cardMaxX; x++) if (navy(x, y)) n++;
    if (n > (cardMaxX - cardMinX) * 0.5) {
      cardMinY = Math.min(cardMinY, y);
      cardMaxY = y;
    }
  }
}
let lightBand = null;
let lightIconBand = null;
let cardBg = null;
if (cardMaxX > cardMinX && cardMaxY > cardMinY) {
  cardBg = px(cardMinX + 40, cardMinY + 40);
  // Interior kartu (jauhi tepi & bayangan kartu): klaster kolom berisi
  // piksel bukan-latar; klaster pertama = ikon N biru terang, sisanya
  // tulisan "Notia" putih + tagline kecil.
  const ix0 = cardMinX + 30, ix1 = cardMaxX - 30;
  const iy0 = cardMinY + 30, iy1 = cardMaxY - 30;
  const colHas = [];
  for (let x = ix0; x <= ix1; x++) {
    let n = 0;
    for (let y = iy0; y <= iy1; y++) if (dist(px(x, y), cardBg) > 60) n++;
    colHas.push(n > 2);
  }
  const clusters = [];
  let start = -1;
  for (let i = 0; i <= colHas.length; i++) {
    if (i < colHas.length && colHas[i]) { if (start < 0) start = i; }
    else if (start >= 0 && i - start > 20) { clusters.push([ix0 + start, ix0 + i - 1]); start = -1; }
    else if (start >= 0 && i - start <= 20) { /* celah antarhuruf: lanjut */ }
    if (start >= 0 && i < colHas.length && !colHas[i]) {
      // tutup klaster bila celah kosong > 18 kolom
      let gap = 0;
      while (i + gap < colHas.length && !colHas[i + gap]) gap++;
      if (gap > 18) { clusters.push([ix0 + start, ix0 + i - 1]); start = -1; i += gap - 1; }
    }
  }
  if (clusters.length >= 2) {
    const bboxOf = (x0, x1, test) => {
      let mnX = Infinity, mxX = -1, mnY = Infinity, mxY = -1;
      for (let y = iy0; y <= iy1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (test(x, y)) {
            mnX = Math.min(mnX, x); mxX = Math.max(mxX, x);
            mnY = Math.min(mnY, y); mxY = Math.max(mxY, y);
          }
        }
      }
      return mxX >= 0 ? { minX: mnX, maxX: mxX, minY: mnY, maxY: mxY } : null;
    };
    lightIconBand = bboxOf(clusters[0][0], clusters[0][1],
      (x, y) => dist(px(x, y), cardBg) > 60);
    // Tulisan putih: hanya pita baris pertama (tagline kecil di bawahnya
    // berwarna biru muda redup dan tidak ikut kriteria putih/titik-i).
    const textX0 = clusters[1][0];
    const textX1 = clusters[clusters.length - 1][1];
    let cur = null;
    for (let y = iy0; y <= iy1; y++) {
      let rowMin = Infinity, rowMax = -1;
      for (let x = textX0; x <= textX1; x++) {
        const [r, g, b] = px(x, y);
        if ((r > 190 && g > 190 && b > 190) || (b - r > 90 && b > 170)) {
          if (x < rowMin) rowMin = x;
          if (x > rowMax) rowMax = x;
        }
      }
      if (rowMax < 0) {
        if (cur && y - cur.maxY > 8) break;
        continue;
      }
      if (!cur) cur = { minX: rowMin, maxX: rowMax, minY: y, maxY: y };
      else {
        cur.minX = Math.min(cur.minX, rowMin);
        cur.maxX = Math.max(cur.maxX, rowMax);
        cur.maxY = y;
      }
    }
    lightBand = cur;
  }
}

// Alpha matting satu bbox terhadap warna latarnya: alpha dari jarak warna
// ke latar; warna di-unblend dari latar agar tepi anti-alias tidak
// menyisakan halo.
async function cropMatted(bandBox, bgColor, dests, label) {
  const PAD = 6;
  const left = Math.max(0, bandBox.minX - PAD);
  const top = Math.max(0, bandBox.minY - PAD);
  const cropWidth = Math.min(width - left, bandBox.maxX - bandBox.minX + 1 + PAD * 2);
  const cropHeight = Math.min(height - top, bandBox.maxY - bandBox.minY + 1 + PAD * 2);
  const out = Buffer.alloc(cropWidth * cropHeight * 4);
  const NEAR = 14; // jarak <= ini: latar murni, alpha 0
  const FAR = 90; // jarak >= ini: logo murni, alpha 255
  for (let y = 0; y < cropHeight; y++) {
    for (let x = 0; x < cropWidth; x++) {
      const [r, g, b] = px(left + x, top + y);
      const d = dist([r, g, b], bgColor);
      const alpha = Math.max(0, Math.min(1, (d - NEAR) / (FAR - NEAR)));
      const i = (y * cropWidth + x) * 4;
      if (alpha <= 0) {
        out[i + 3] = 0;
        continue;
      }
      const unblend = (c, bgc) => Math.max(0, Math.min(255, Math.round((c - (1 - alpha) * bgc) / alpha)));
      out[i] = unblend(r, bgColor[0]);
      out[i + 1] = unblend(g, bgColor[1]);
      out[i + 2] = unblend(b, bgColor[2]);
      out[i + 3] = Math.round(alpha * 255);
    }
  }
  const img = sharp(out, { raw: { width: cropWidth, height: cropHeight, channels: 4 } });
  for (const dest of dests) {
    const file = path.join(root, dest);
    await mkdir(path.dirname(file), { recursive: true });
    await img.clone().png().toFile(file);
    console.log('generated', dest, `${cropWidth}x${cropHeight}`);
  }
  console.log(
    `${label}: bbox x ${bandBox.minX}..${bandBox.maxX}, y ${bandBox.minY}..${bandBox.maxY} `
    + `(rasio ${((bandBox.maxX - bandBox.minX + 1) / (bandBox.maxY - bandBox.minY + 1)).toFixed(3)}), `
    + `latar rgb(${bgColor.join(',')})`,
  );
}

console.log(`Sumber: ${source}`);
await cropMatted(iconBand, bg, ['public/logo-notia.png', 'assets/logo-notia.png'], 'Ikon N');
await cropMatted(wordmarkBand, bg, ['public/wordmark-notia.png'], 'Wordmark');
if (lightBand && lightIconBand && cardBg) {
  await cropMatted(lightIconBand, cardBg, ['public/logo-notia-light.png'], 'Ikon N terang');
  await cropMatted(lightBand, cardBg, ['public/wordmark-notia-light.png'], 'Wordmark putih');
} else {
  console.error('Kartu gelap / logo terang tidak terdeteksi di acuan.');
  process.exit(1);
}
