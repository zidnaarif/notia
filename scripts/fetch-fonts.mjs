// Mengunduh font Plus Jakarta Sans (woff2 variable, subset latin) dari
// Google Fonts resmi ke public/fonts/ agar aplikasi berjalan offline di
// APK tanpa CDN. Font yang sama dengan Space Notia (bobot 400-800).
// File font biner tidak di-commit (di-gitignore); jalankan saat build:
//   npm run assets:fonts
import { mkdir, writeFile, access, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'public', 'fonts');
const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

await mkdir(outDir, { recursive: true });
// Bersihkan font lama (Poppins & Roboto) agar tidak ikut terbundel.
for (const w of [400, 500, 600, 700, 800]) {
  await rm(path.join(outDir, `poppins-${w}.woff2`), { force: true });
  await rm(path.join(outDir, `roboto-${w}.woff2`), { force: true });
}
await rm(path.join(outDir, 'roboto.woff2'), { force: true });

// Plus Jakarta Sans adalah variable font: satu file woff2 subset latin
// melayani bobot 200-800 (CSS memakai font-weight: 400 800).
const dest = path.join(outDir, 'plus-jakarta-sans.woff2');
try {
  await access(dest);
  console.log('exists plus-jakarta-sans.woff2');
} catch {
  const cssUrl =
    'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@200..800&display=swap';
  const cssRes = await fetch(cssUrl, { headers: { 'User-Agent': UA } });
  if (!cssRes.ok) throw new Error(`Gagal mengambil CSS Google Fonts: ${cssRes.status}`);
  const css = await cssRes.text();
  const blocks = css.split('@font-face').slice(1);
  let url;
  for (const block of blocks) {
    if (!block.includes('U+0000-00FF')) continue; // subset latin
    url = block.match(/url\((https:[^)]+\.woff2)\)/)?.[1];
    if (url) break;
  }
  if (!url) throw new Error('URL woff2 Plus Jakarta Sans tidak ditemukan di CSS Google Fonts');
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Gagal mengunduh Plus Jakarta Sans: ${res.status}`);
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  console.log('downloaded plus-jakarta-sans.woff2');
}

// TTF statis bobot 400 & 700 untuk menanam font yang sama ke PDF laporan
// (jsPDF addFont butuh TTF, bukan woff2 variable). UA lama membuat Google
// Fonts mengembalikan URL .ttf.
for (const weight of [400, 700]) {
  const destTtf = path.join(outDir, `plus-jakarta-sans-${weight}.ttf`);
  try {
    await access(destTtf);
    console.log(`exists plus-jakarta-sans-${weight}.ttf`);
  } catch {
    const cssRes = await fetch(
      `https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@${weight}&display=swap`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } },
    );
    if (!cssRes.ok) throw new Error(`Gagal mengambil CSS TTF ${weight}: ${cssRes.status}`);
    const url = (await cssRes.text()).match(/url\((https:[^)]+\.ttf)\)/)?.[1];
    if (!url) throw new Error(`URL TTF Plus Jakarta Sans ${weight} tidak ditemukan`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Gagal mengunduh TTF ${weight}: ${res.status}`);
    await writeFile(destTtf, Buffer.from(await res.arrayBuffer()));
    console.log(`downloaded plus-jakarta-sans-${weight}.ttf`);
  }
}

console.log('Selesai: font Plus Jakarta Sans lokal siap di public/fonts/');
