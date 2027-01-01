// Mengunduh font Poppins (woff2, subset latin) dari Google Fonts resmi
// ke public/fonts/ agar aplikasi berjalan offline di APK tanpa CDN.
// File font biner tidak di-commit (di-gitignore); jalankan saat build:
//   npm run assets:fonts
import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'public', 'fonts');
const WEIGHTS = [400, 500, 600, 700, 800];
const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

await mkdir(outDir, { recursive: true });

const cssUrl =
  'https://fonts.googleapis.com/css2?family=Poppins:wght@' +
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

for (const weight of WEIGHTS) {
  const dest = path.join(outDir, `poppins-${weight}.woff2`);
  try {
    await access(dest);
    console.log(`exists poppins-${weight}.woff2`);
    continue;
  } catch {}
  const url = byWeight.get(weight);
  if (!url) throw new Error(`URL woff2 Poppins ${weight} tidak ditemukan di CSS Google Fonts`);
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Gagal mengunduh Poppins ${weight}: ${res.status}`);
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  console.log(`downloaded poppins-${weight}.woff2`);
}
console.log('Selesai: font Poppins lokal siap di public/fonts/');
