// Menghasilkan semua PNG ikon & splash Android dari GAMBAR logo resmi
// hasil potongan acuan Konsep 1 (assets/logo-notia.png, dibuat oleh
// `npm run assets:logo` — lihat scripts/crop-logo.mjs), bukan gambar
// ulang SVG, agar ikon launcher persis logo resmi:
//   assets/logo-notia.png -> assets/icon.png (1024)
//                         -> mipmap ic_launcher{,_round,_foreground}
//                         -> drawable{,-port-*,-land-*}/splash.png
//
// PNG hasil generate tidak perlu di-commit (lihat .gitignore); jalankan
// `npm run assets:logo` lalu `npm run assets:android` sebelum build APK.
import { access, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const resDir = path.join(root, 'android/app/src/main/res');
const logoPath = path.join(root, 'assets/logo-notia.png');
// Latar ikon/splash: biru sangat muda agar kaki navy logo terbaca.
const BG = { r: 0xee, g: 0xf7, b: 0xff, alpha: 1 };

try {
  await access(logoPath);
} catch {
  console.error(
    'assets/logo-notia.png belum ada. Buat dulu dari gambar acuan:\n'
    + '  npm run assets:logo -- /path/ke/gambar-acuan.webp',
  );
  process.exit(1);
}

async function writePng(file, pipeline) {
  await mkdir(path.dirname(file), { recursive: true });
  await pipeline.png().toFile(file);
  console.log('generated', path.relative(root, file));
}

/** Logo terpusat di kanvas persegi; logoWidthRatio = lebar logo / kanvas. */
async function iconCanvas(size, logoWidthRatio, background) {
  const logoWidth = Math.round(size * logoWidthRatio);
  const logo = await sharp(logoPath).resize({ width: logoWidth }).png().toBuffer();
  const meta = await sharp(logo).metadata();
  return sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{
      input: logo,
      left: Math.round((size - meta.width) / 2),
      top: Math.round((size - meta.height) / 2),
    }]);
}

// --- Ikon utama 1024x1024 (sumber untuk store / keperluan lain) ---
await writePng(path.join(root, 'assets/icon.png'), await iconCanvas(1024, 0.58, BG));

// --- Ikon launcher per densitas ---
const densities = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [density, size] of Object.entries(densities)) {
  const folder = path.join(resDir, `mipmap-${density}`);
  // Legacy: logo 58% lebar kanvas di atas latar biru sangat muda,
  // agar tidak mepet border ikon.
  const iconPng = await (await iconCanvas(size, 0.58, BG)).png().toBuffer();
  await writePng(path.join(folder, 'ic_launcher.png'), sharp(iconPng));

  // Varian round: ikon yang sama dipotong lingkaran.
  const circle = Buffer.from(
    `<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`,
  );
  await writePng(
    path.join(folder, 'ic_launcher_round.png'),
    sharp(iconPng).composite([{ input: circle, blend: 'dest-in' }]),
  );

  // Foreground adaptif: kanvas 108dp transparan, tetapi mask launcher
  // hanya menampilkan viewport 72dp di tengah, jadi logo dibuat
  // 0,58 x 72/108 = 38,7% lebar kanvas agar hasil tampil di mask
  // juga ≈58% (sama seperti legacy) dan utuh di zona aman 66dp.
  const fgSize = Math.round((size * 108) / 48);
  await writePng(
    path.join(folder, 'ic_launcher_foreground.png'),
    await iconCanvas(fgSize, 0.387, { r: 0, g: 0, b: 0, alpha: 0 }),
  );
}

// --- Splash: logo gambar acuan di tengah latar #EEF7FF ---
const splashes = {
  drawable: [480, 320],
  'drawable-port-mdpi': [320, 480],
  'drawable-port-hdpi': [480, 800],
  'drawable-port-xhdpi': [720, 1280],
  'drawable-port-xxhdpi': [960, 1600],
  'drawable-port-xxxhdpi': [1280, 1920],
  'drawable-land-mdpi': [480, 320],
  'drawable-land-hdpi': [800, 480],
  'drawable-land-xhdpi': [1280, 720],
  'drawable-land-xxhdpi': [1600, 960],
  'drawable-land-xxxhdpi': [1920, 1280],
};
for (const [folder, [width, height]] of Object.entries(splashes)) {
  const logoWidth = Math.round(Math.min(width, height) * 0.29);
  const logo = await sharp(logoPath).resize({ width: logoWidth }).png().toBuffer();
  const meta = await sharp(logo).metadata();
  await writePng(
    path.join(resDir, folder, 'splash.png'),
    sharp({ create: { width, height, channels: 4, background: BG } }).composite([{
      input: logo,
      left: Math.round((width - meta.width) / 2),
      top: Math.round((height - meta.height) / 2),
    }]),
  );
}

console.log('Selesai: ikon & splash Android dihasilkan dari assets/logo-notia.png (gambar acuan)');
