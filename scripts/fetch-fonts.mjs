// Mengunduh font Roboto (woff2, subset latin) dari Google Fonts resmi
// ke public/fonts/ agar aplikasi berjalan offline di APK tanpa CDN.
// File font biner tidak di-commit (di-gitignore); jalankan saat build:
//   npm run assets:fonts
import { mkdir, writeFile, access, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'public', 'fonts');
const WEIGHTS = [400, 500, 700];
const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

await mkdir(outDir, { recursive: true });
// Bersihkan font lama (Poppins & salinan per-bobot) agar tidak ikut terbundel.
for (const w of [400, 500, 600, 700, 800]) {
  await rm(path.join(outDir, `poppins-${w}.woff2`), { force: true });
  await rm(path.join(outDir, `roboto-${w}.woff2`), { force: true });
}

const cssUrl =
  'https://fonts.googleapis.com/css2?family=Roboto:wght@' +
  WEIGHTS.join(';') +
  '&display=swap';
const cssRes = await fetch(cssUrl, { headers: { 'User-Agent': UA } });
if (!cssRes.ok) throw new Error(`Gagal mengambil CSS Google Fonts: ${cssRes.status}`);
const css = await cssRes.text();

// Ambil blok @font-face subset latin untuk tiap bobot.
const blocks = css.split('@font-face').slice(1);
const byWeight = new Map();
for (const block of blocks) {
  if (!block.includes('U+0000-00FF')) continue; // subset latin
  const weight = block.match(/font-weight:\s*(\d+)/)?.[1];
  const url = block.match(/url\((https:[^)]+\.woff2)\)/)?.[1];
  if (weight && url) byWeight.set(Number(weight), url);
}

// Roboto kini variable font: satu file woff2 melayani bobot 400-800
// (CSS memakai font-weight: 400 800), jadi cukup unduh satu file.
const dest = path.join(outDir, 'roboto.woff2');
try {
  await access(dest);
  console.log('exists roboto.woff2');
} catch {
  const url = byWeight.get(400) ?? [...byWeight.values()][0];
  if (!url) throw new Error('URL woff2 Roboto tidak ditemukan di CSS Google Fonts');
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Gagal mengunduh Roboto: ${res.status}`);
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  console.log('downloaded roboto.woff2');
}
console.log('Selesai: font Roboto lokal siap di public/fonts/');
