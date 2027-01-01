// Menghasilkan semua PNG ikon & splash Android dari sumber vektor teks:
//   assets/icon.svg   -> assets/icon.png + mipmap ic_launcher{,_round,_foreground}
//   assets/splash.svg -> drawable{,-port-*,-land-*}/splash.png
//
// PNG hasil generate tidak perlu di-commit (lihat .gitignore); jalankan
// `npm run assets:android` setelah clone bersih, sebelum build APK.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const resDir = path.join(root, 'android/app/src/main/res');
const BG = { r: 0xee, g: 0xf7, b: 0xff, alpha: 1 };

const iconSvg = await readFile(path.join(root, 'assets/icon.svg'));
const splashSvg = await readFile(path.join(root, 'assets/splash.svg'));

// Varian foreground adaptif: ikon yang sama tanpa latar, dengan padding
// lebih besar (logo menempati 52% lebar kanvas, sama seperti PNG lama).
// Caranya: buang <rect id="background"> lalu lebarkan viewBox-nya.
const foregroundSvg = Buffer.from(
  iconSvg
    .toString('utf8')
    .replace(/<rect id="background"[^>]*\/>/, '')
    .replace('viewBox="0 0 1024 1024"', 'viewBox="-157.2 -157.2 1338.4 1338.4"'),
);

// Varian launcher: padding lebih kecil (13%) daripada ikon 1024 (16%),
// sama seperti PNG launcher sebelumnya — dicapai dengan memotong viewBox.
const launcherSvg = Buffer.from(
  iconSvg
    .toString('utf8')
    .replace('viewBox="0 0 1024 1024"', 'viewBox="41.5 41.5 940.9 940.9"'),
);

async function writePng(file, pipeline) {
  await mkdir(path.dirname(file), { recursive: true });
  await pipeline.png().toFile(file);
  console.log('generated', path.relative(root, file));
}

// --- Ikon utama 1024x1024 (sumber untuk store / keperluan lain) ---
await writePng(
  path.join(root, 'assets/icon.png'),
  sharp(iconSvg, { density: 288 }).resize(1024, 1024),
);

// --- Ikon launcher per densitas ---
const densities = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [density, size] of Object.entries(densities)) {
  const folder = path.join(resDir, `mipmap-${density}`);
  const iconPng = await sharp(launcherSvg, { density: 288 })
    .resize(size, size)
    .png()
    .toBuffer();
  await writePng(path.join(folder, 'ic_launcher.png'), sharp(iconPng));

  // Varian round: ikon yang sama dipotong lingkaran.
  const circle = Buffer.from(
    `<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`,
  );
  await writePng(
    path.join(folder, 'ic_launcher_round.png'),
    sharp(iconPng).composite([{ input: circle, blend: 'dest-in' }]),
  );

  // Foreground ikon adaptif: kanvas 108dp (2,25x ukuran launcher).
  const fgSize = Math.round((size * 108) / 48);
  await writePng(
    path.join(folder, 'ic_launcher_foreground.png'),
    sharp(foregroundSvg, { density: 288 }).resize(fgSize, fgSize),
  );
}

// --- Splash: logo di tengah latar #EEF7FF, lebar artwork logo (54 dari
// viewBox 62) = 1/4 sisi terpendek, sama seperti splash sebelumnya ---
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
  const logoWidth = Math.round((Math.min(width, height) / 4) * (62 / 54));
  const logoHeight = Math.round((logoWidth * 60) / 62);
  const logo = await sharp(splashSvg, { density: 288 })
    .resize(logoWidth, logoHeight)
    .png()
    .toBuffer();
  await writePng(
    path.join(resDir, folder, 'splash.png'),
    sharp({
      create: { width, height, channels: 4, background: BG },
    }).composite([
      {
        input: logo,
        left: Math.round((width - logoWidth) / 2),
        top: Math.round((height - logoHeight) / 2),
      },
    ]),
  );
}

console.log('Selesai: ikon & splash Android dihasilkan dari assets/*.svg');
