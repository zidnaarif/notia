# Notia

**Catat pemasukan & pengeluaran harian.**

Notia adalah aplikasi pencatat keuangan pribadi: saldo akun, pemasukan,
pengeluaran, transfer, tabungan, anggaran bulanan, statistik, cicilan,
hutang/piutang, transaksi berulang, dan notifikasi ringkasan — dengan tema
Sky Blue dan logo huruf **N** bergerigi nota.

Project ini adalah versi mandiri dari Notia: satu basis kode web
(Vite + React + TypeScript) yang dibungkus [Capacitor](https://capacitorjs.com)
menjadi aplikasi Android. Data tersimpan **lokal di perangkat**
(localStorage WebView), tanpa backend dan tanpa akun.

- **Nama aplikasi:** Notia
- **appId / package:** `id.notia.app`
- **Versi:** 1.0.18 (versionCode 19)
- **Lisensi:** MIT

## Fitur

- **Beranda** — total saldo keseluruhan (bisa disembunyikan), pemasukan &
  pengeluaran bulan berjalan, aksi cepat, ringkasan per periode
  (harian/mingguan/bulanan/kuartalan/rentang tanggal) yang menggerakkan
  grafik pemasukan vs pengeluaran (data, label sumbu, dan nilai Maks
  mengikuti periode terpilih), wawasan keuangan, transaksi terbaru, dan lonceng notifikasi
  berisi summary singkat + peringatan anggaran 80/90/100%, arus kas negatif,
  dan jatuh tempo.
- **Transaksi** — pemasukan, pengeluaran, transfer antar akun, dan tabungan;
  tambah/ubah/hapus/duplikasi; nominal terformat ribuan; saldo akun selalu
  konsisten.
- **Akun** — bank, e-wallet, tunai, tabungan, investasi, lengkap dengan
  saldo awal; ikon vektor berbeda per jenis akun (gedung bank, dompet
  digital, uang kertas, celengan, grafik naik) di daftar akun, pilihan
  akun pada form, dan distribusi saldo. Nominal saldo selalu satu baris
  dan tombol Ubah/Hapus berborder jelas.
- **Kategori** — bisa ditambah, diubah, dihapus, dan diurutkan dari
  Pengaturan (tab pemasukan/pengeluaran terpisah). Menghapus kategori yang
  masih dipakai akan memindahkan catatannya ke kategori lain.
- **Anggaran bulanan** per kategori dengan peringatan 80/90/100%.
- **Cicilan & liabilitas**, **hutang & piutang** (pembayaran sebagian),
  dan **transaksi berulang** yang bisa diterapkan.
- **Statistik** — pilihan periode yang sama (harian/mingguan/bulanan/
  kuartalan/rentang) di bagian atas; keenam grafik mengikuti periode
  terpilih: pemasukan vs pengeluaran, distribusi pengeluaran & pemasukan
  per kategori, distribusi saldo akun per akhir periode,
  tabungan/investasi, dan progres hutang/cicilan.
- **Riwayat** — cari dan filter jenis/kategori/akun/rentang tanggal.
- **Scan Nota** — foto nota dari kamera/galeri, OCR **di perangkat**
  (Tesseract.js, bahasa Indonesia + Inggris, tanpa internet/CDN saat
  runtime) membaca total bayar, merchant, tanggal, rincian item, metode
  pembayaran, dan saran kategori. Hasil masuk form pengeluaran untuk dicek
  sebelum disimpan; foto nota tersimpan sebagai lampiran transaksi dan bisa
  dilihat dari riwayat. Ada peringatan duplikat dan gagal baca.
- **Google Sheets (opsional, multi-pengguna)** — login Google selalu
  menampilkan pemilih akun, jadi email mana pun di perangkat bisa dipakai;
  ada tombol Ganti Akun dan Keluar. Setelah login, koneksi bertahan antar
  buka-tutup aplikasi, termasuk setelah lama tidak dibuka: status
  tersambung, email, dan konfigurasi spreadsheet per akun tersimpan
  permanen di perangkat, dan saat aplikasi dibuka lagi token akses baru
  diambil senyap lewat otorisasi yang sudah pernah disetujui — tanpa
  popup dan tanpa pemilih akun — lalu perubahan yang tertunda langsung
  terkirim. Hanya bila izin Google dicabut / kata sandi berubah sehingga
  otorisasi senyap mustahil, halaman Google Sheets menampilkan status
  belum tersambung dan pengguna menekan tombol Login sendiri; menekan
  Keluar memutus permanen sampai login manual lagi. Konfigurasi sinkron disimpan per email,
  spreadsheet dibuat di Drive akun yang sedang login, sinkron otomatis
  aplikasi → Sheets, plus tarik data Sheets → aplikasi dengan pratinjau dan
  mode Gabungkan / Ganti Semua. Tanpa diaktifkan, aplikasi dan backup JSON
  tetap jalan penuh.
- **Laporan** (menu Lainnya → Laporan) — ekspor laporan keuangan dari
  **rentang tanggal tertentu** (Dari tanggal – Sampai tanggal, plus preset
  Bulan ini, Bulan lalu, 3 bulan terakhir, Tahun ini, Semua) ke **PDF
  bergrafik** dan **Excel (.xlsx)**, dibuat langsung di perangkat tanpa
  internet. PDF A4 berisi header logo+wordmark, tabel Ringkasan (saldo
  awal = saldo sebelum rentang, saldo akhir = saldo awal + arus kas
  rentang), Ringkasan Grafik ±setengah halaman (batang pemasukan vs
  pengeluaran per minggu — per bulan untuk rentang > 62 hari — berdampingan
  dengan donut pengeluaran per kategori, strip saldo berjalan di bawahnya),
  lalu tabel Saldo per Akun, Pengeluaran per Kategori, Anggaran vs
  Realisasi (anggaran bulanan × jumlah bulan kalender dalam rentang), dan
  Transaksi lengkap pada rentang itu. Font semua tabel satu ukuran seragam,
  tema Sky Blue, Plus Jakarta Sans. Excel berisi sheet Ringkasan,
  Transaksi, Akun, dan Anggaran dengan nominal sebagai angka format ribuan.
  Nama file `Laporan-Notia-<dari>_sd_<sampai>.pdf/.xlsx`, disimpan ke
  Dokumen lalu dibagikan lewat share sheet. Rentang kosong tetap bisa
  diekspor (angka saldo berjalan). PDF memakai dependensi `jspdf`; Excel
  ditulis manual (zip+XML) tanpa dependensi tambahan. Font TTF Plus Jakarta
  Sans 400/700 untuk PDF diunduh `npm run assets:fonts` ke
  `public/fonts/` (tidak di-commit, sama seperti woff2).
- **Pengaturan** — mode gelap/terang, kelola kategori, Google Sheets,
  backup/restore JSON, ekspor CSV, hapus semua data. Restore menerima
  backup APK sendiri maupun ekspor Notia Space (web) — skemanya dipetakan
  otomatis dan angka yang rusak menjadi 0, bukan NaN; konfigurasi sinkron
  Google Sheets perangkat tidak ikut tertimpa file backup.
- Mulai dari kosong dengan panduan tambah akun pertama, plus opsi data
  contoh yang bisa dihapus.

## Scan nota & aset OCR

Aset OCR (worker Tesseract, core wasm, data bahasa `ind` + `eng`) tidak
di-commit ke repo. Siapkan sekali sebelum build web/APK:

```bash
npm run assets:ocr
```

Perintah itu menjalankan `scripts/fetch-ocr-assets.mjs`: menyalin worker dan
core dari paket npm `tesseract.js` / `tesseract.js-core`, lalu mengunduh data
bahasa dari repositori `tesseract-ocr/tessdata_fast` ke `public/tesseract/`
(ter-gitignore). Setelah itu OCR berjalan sepenuhnya di perangkat.

Font default aplikasi adalah **Plus Jakarta Sans** (variable font, bobot 400–800, sama dengan Space Notia)
yang dibundel lokal agar berjalan offline. File woff2-nya tidak di-commit;
siapkan sebelum build web/APK:

```bash
npm run assets:fonts
```

Perintah itu menjalankan `scripts/fetch-fonts.mjs`: mengunduh woff2 subset
latin dari Google Fonts resmi ke `public/fonts/` (ter-gitignore).

## Google Sheets: menyiapkan login Google (multi-pengguna)

Login Google membutuhkan OAuth client milik pengembang aplikasi. Satu
**Web Client ID** yang sama melayani semua pengguna; tiap pengguna login
dengan emailnya sendiri dan spreadsheet dibuat di Drive akunnya. Tidak ada
email, spreadsheet ID, atau kredensial pengguna tertentu yang ditanam di kode,
dan tidak ada client secret.

Web Client ID **tidak ditampilkan dan tidak diminta di aplikasi**. Nilainya
ditanam saat build (prebuild) dari environment variable
`VITE_GOOGLE_WEB_CLIENT_ID`, jadi orang yang menginstall APK tinggal menekan
**Login Google** dan memilih akunnya — tanpa mengisi apa pun. Client ID
adalah identitas publik aplikasi, bukan rahasia; nilainya memang ikut terbaca
di hasil build, dan itu normal untuk OAuth client aplikasi mobile/web.

Langkah di Google Cloud Console:

1. Buat/pilih project, aktifkan **Google Sheets API** dan **Google Drive API**.
2. Aktifkan **GitHub Pages** untuk halaman resmi aplikasi: di repo GitHub
   buka **Settings → Pages**, pilih source **Deploy from a branch**, branch
   **main**, folder **/docs**, lalu **Save**. Halaman di folder `docs/`
   repo ini akan terbit sebagai:
   - Homepage: `https://zidnaarif.github.io/notia/`
   - Kebijakan privasi: `https://zidnaarif.github.io/notia/privacy.html`
3. **Branding** (Google Auth Platform → Branding): isi konfigurasi aplikasi
   sampai lengkap, karena tombol **Publish app** tidak aktif sebelum
   Branding selesai:
   - **App name:** `Notia`
   - **User support email:** email dukungan pengembang
   - **Application home page:** `https://zidnaarif.github.io/notia/`
   - **Application privacy policy link:**
     `https://zidnaarif.github.io/notia/privacy.html`
   - **Developer contact information:** email kontak pengembang
4. **Audience** (Google Auth Platform → Audience): **User type** pilih
   **External**, lalu klik **Publish app** untuk pindah dari Testing ke
   Production. Izin yang diminta aplikasi hanya **drive.file**
   (`https://www.googleapis.com/auth/drive.file`, non-sensitif): aplikasi
   hanya mengakses file yang dibuatnya sendiri atau yang dibuka pengguna
   lewat pemilih file Google. Karena tidak ada scope sensitif, aplikasi
   bisa dipublikasikan (**Publish app** ke mode Production) **tanpa
   verifikasi Google** untuk scope sensitif, dan setelah Production siapa
   pun bisa login — daftar **test users** tidak lagi membatasi. Selama
   masih mode Testing, hanya email test user yang bisa login.
5. Buat **OAuth client ID tipe Android**: package `id.notia.app`, SHA-1
   sertifikat dari **keystore penandatangan tetap** pengembang (lihat
   bagian *Signing key tetap* di bawah). SHA-1 APK yang dibagikan harus
   sama persis dengan yang terdaftar di client ini — bila berbeda, login
   Google gagal dengan error 16. Jangan memakai SHA-1 debug keystore
   bawaan: kunci itu dibuat ulang di tiap mesin build sehingga SHA-1-nya
   berubah-ubah antar build.
6. Buat **OAuth client ID tipe Web application**, lalu tanam Client ID-nya
   saat build (bukan di aplikasi):
   - **Build lokal:** salin `.env.example` menjadi `.env.local`, isi
     `VITE_GOOGLE_WEB_CLIENT_ID=<client-id>.apps.googleusercontent.com`,
     lalu build seperti biasa. `.env.local` ter-gitignore, jadi nilai aslinya
     tidak ikut ter-commit.
   - **GitHub Actions:** buat repository variable (atau secret) bernama
     `GOOGLE_WEB_CLIENT_ID` di **Settings → Secrets and variables → Actions**;
     workflow meneruskannya sebagai env `VITE_GOOGLE_WEB_CLIENT_ID` saat
     build web.
7. Install APK hasil build, login, pilih akun Google mana pun, lalu aktifkan
   sinkron.

Bila Client ID belum terisi saat build, halaman Google Sheets menampilkan
status bahwa login Google belum dikonfigurasi pada build tersebut (tanpa
kolom isian), dan fitur lain tetap jalan penuh.

Catatan izin drive.file: spreadsheet tujuan dibuat oleh aplikasi lewat
Drive API di Drive akun yang login, lalu diisi lewat Sheets API. Spreadsheet
lama buatan manual tidak bisa dibuka hanya dengan menempel link/ID, karena
aplikasi tidak punya akses ke file yang bukan buatannya; UI menjelaskan hal
ini dan menawarkan membuat spreadsheet baru. Mengintegrasikan Google Picker
agar pengguna bisa memilih spreadsheet lama secara eksplisit adalah
pengembangan berikutnya (membutuhkan konfigurasi tambahan).

Token akses hanya hidup di memori aplikasi; tidak disimpan di state,
backup JSON, atau log. Koneksi awet jangka panjang bukan karena token
akses disimpan lama (token akses Google memang kedaluwarsa ±1 jam),
melainkan karena izin `drive.file` yang pernah disetujui pengguna
tersimpan di akun Google-nya: status tersambung, email, dan konfigurasi
spreadsheet per akun disimpan permanen di perangkat (state aplikasi +
sesi plugin login di SharedPreferences `MODE_PRIVATE`), dan tiap
aplikasi dibuka — termasuk setelah berminggu-minggu tidak dibuka —
plugin native lokal `GoogleSilentAuth`
(`android/.../GoogleSilentAuthPlugin.java`, AuthorizationClient dari
play-services-auth) meminta access token baru scope `drive.file`
terkunci ke email tersimpan. Bila izin masih berlaku, token kembali
tanpa UI apa pun dan sinkron langsung jalan lagi; bila Google
mengembalikan resolusi yang butuh interaksi, resolusi itu sengaja
tidak pernah ditampilkan dari jalur otomatis — tidak ada popup saat
membuka aplikasi. Batasnya: bila pengguna mencabut izin Notia di akun
Google, mengganti kata sandi, atau menekan Keluar (menghapus sesi
plugin + email tersimpan), otorisasi senyap tidak bisa lagi dan
halaman Google Sheets menampilkan status belum tersambung dengan
tombol Login untuk menyambung ulang secara eksplisit; data lokal dan
konfigurasi spreadsheet tidak berubah.

## Menjalankan versi web (pengembangan)

Butuh Node.js 20+.

```bash
npm install
npm run dev
```

Buka alamat yang ditampilkan Vite (biasanya http://localhost:5173).
Build produksi web:

```bash
npm run build
```

## Membangun APK Android

Butuh JDK 21 dan Android SDK (platform 37, build-tools 37.0.0).
Dari clone bersih:

```bash
npm install
npm run android:apk
```

`android:apk` menjalankan berurutan: potong logo dari gambar acuan,
siapkan aset OCR, generate ikon & splash, build web,
`cap sync android`, lalu `./gradlew assembleDebug`.

### Logo gambar acuan, ikon & splash

Logo Notia di aplikasi dan ikon launcher memakai **gambar hasil potongan
gambar acuan resmi Konsep 1**, bukan gambar ulang SVG, agar persis acuan.
Script `scripts/crop-logo.mjs` mendeteksi ikon N besar di bagian atas
gambar acuan, memotongnya, dan membuat latar transparan dengan alpha
matting terhadap warna latar pucat acuan (termasuk decontaminasi tepi
agar tidak ada halo biru muda):

```bash
npm run assets:logo -- /path/ke/gambar-acuan.webp
# atau: NOTIA_LOGO_REFERENCE=/path/ke/gambar-acuan.webp npm run assets:logo
```

Hasilnya `public/logo-notia.png` + `public/wordmark-notia.png` (ikon N dan
tulisan "Notia" navy untuk latar terang), `public/logo-notia-light.png` +
`public/wordmark-notia-light.png` (varian biru terang + tulisan putih dari
kartu gelap acuan, transparan tanpa alas kotak putih untuk kartu brand
biru tua & tema gelap), dan `assets/logo-notia.png` (sumber ikon/splash).
Semuanya biner hasil generate dan tidak di-commit. Tanpa argumen, script mencari
`assets/logo-reference.webp` lalu salinan acuan di
`~/workspace/user/media_library/image/…b222782a….webp`.

Semua PNG ikon launcher (semua densitas, termasuk varian round, dengan
logo 58% lebar kanvas agar tidak mepet border; foreground adaptif logo
38,7% kanvas 108dp agar hasil tampil di viewport mask 72dp juga ≈58%
dan utuh di zona aman mask lingkaran/squircle, latar `#EEF7FF`), PNG splash
(portrait/landscape semua densitas), dan `assets/icon.png` 1024×1024
**dihasilkan** dari gambar logo itu dan tidak di-commit:

```bash
npm run assets:android
```

Perintah itu menjalankan `scripts/generate-android-assets.mjs`
(menggunakan `sharp`). `gradle-wrapper.jar` juga tidak di-commit:
CI memasang Gradle lewat `gradle/actions/setup-gradle`, dan untuk lokal
wrapper bisa dihasilkan lagi dengan
`gradle wrapper --gradle-version 9.8.2` di folder `android/` bila belum ada.

APK debug hasil build ada di:

```
android/app/build/outputs/apk/debug/app-debug.apk
```

APK debug bisa langsung diinstall manual di HP (izinkan instalasi dari
sumber tidak dikenal). Untuk rilis Play Store perlu APK/AAB release yang
ditandatangani dengan keystore sendiri (`./gradlew bundleRelease` setelah
konfigurasi signing).

### Signing key tetap (wajib untuk login Google)

Login Google di Android memeriksa SHA-1 sertifikat APK terhadap OAuth
client Android yang terdaftar. Debug keystore bawaan Android dibuat ulang
di tiap mesin/lingkungan build, jadi SHA-1-nya berubah antar build dan
login gagal (error 16). Karena itu APK yang dibagikan **wajib**
ditandatangani dengan satu keystore tetap milik pengembang:

1. Buat keystore sekali saja dan simpan **di luar repo** (mis.
   `~/workspace/notia-signing/notia-release.keystore`, alias `notia`).
   Keystore + kata sandinya adalah **rahasia pengembang**: backup di
   tempat aman, jangan pernah commit ke repo publik — siapa pun yang
   memegangnya bisa menandatangani aplikasi atas nama Notia, dan bila
   hilang, APK berikutnya tidak bisa update di atas instalasi lama.
2. Beri tahu Gradle lokasinya lewat file `android/keystore.properties`
   (sudah di-gitignore) berisi `storeFile`, `storePassword`, `keyAlias`,
   `keyPassword` — atau lewat environment variable
   `NOTIA_KEYSTORE_FILE`, `NOTIA_KEYSTORE_PASSWORD`, `NOTIA_KEY_ALIAS`,
   `NOTIA_KEY_PASSWORD`. Di GitHub Actions, simpan keystore (base64) dan
   kata sandinya sebagai **repository secrets**, lalu decode dan ekspor
   env var tersebut sebelum build; jangan menaruhnya di repo.
3. Bila konfigurasi itu ada, build debug **dan** release memakai kunci
   tetap tersebut. Bila tidak ada (clone publik tanpa rahasia), build
   fallback ke debug keystore bawaan agar tetap bisa dibangun — tetapi
   APK hasil fallback tidak bisa login Google.
4. Daftarkan SHA-1 sertifikat kunci tetap itu di OAuth client Android
   (langkah 5 di bagian Google Cloud). Cek SHA-1 APK jadi dengan
   `apksigner verify --print-certs <apk>`.

### Build APK lewat GitHub Actions

Repo ini menyertakan workflow
[`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml) yang
membangun APK debug di CI setiap push ke `main` (atau manual lewat tab
Actions → *Build APK Android* → *Run workflow*). Hasilnya bisa diunduh
sebagai artifact **notia-debug-apk**, jadi tidak wajib punya Android SDK
lokal.

## Struktur project

```
notia-app/
├── src/
│   ├── App.tsx        # UI & halaman utama aplikasi
│   ├── ScanSheet.tsx  # Scan nota: kamera/galeri, preview, hasil OCR
│   ├── SheetsPage.tsx # Google Sheets: login multi-akun, sinkron, tarik data
│   ├── googleAuth.ts  # Login Google + penyambungan ulang otomatis senyap
│   ├── period.ts      # Periode harian–rentang: jendela tanggal & bucket grafik
│   ├── report.ts      # Laporan per rentang tanggal: hitung + PDF bergrafik + Excel
│   ├── config.ts      # Konfigurasi prebuild (VITE_GOOGLE_WEB_CLIENT_ID)
│   ├── receipt.ts     # Parser teks nota hasil OCR
│   ├── ocr.ts         # OCR Tesseract di perangkat (aset lokal)
│   ├── sheets.ts      # Payload/parser Sheets & konfigurasi per akun
│   ├── store.ts       # Model data, perhitungan saldo/anggaran, penyimpanan lokal
│   ├── logo.tsx       # Logo Notia (gambar acuan) & wordmark
│   └── styles.css     # Tema Sky Blue, mode terang/gelap
├── public/            # logo-notia.png hasil potongan acuan (generate)
├── assets/logo-notia.png  # Logo gambar acuan untuk ikon/splash (generate)
├── scripts/crop-logo.mjs  # Potong logo dari gambar acuan + transparansi
├── scripts/generate-android-assets.mjs  # PNG ikon & splash dari logo gambar (sharp)
├── scripts/fetch-ocr-assets.mjs         # Aset OCR lokal (worker/wasm/bahasa)
├── scripts/test-logic.mjs               # Uji parser nota, Sheets, ganti akun, laporan rentang
├── android/           # Project Android (Capacitor)
├── capacitor.config.ts
├── .env.example       # Contoh env build (tanpa nilai asli)
└── .github/workflows/build-apk.yml
```

## Data & privasi

Data keuangan tersimpan lokal di perangkat. Data hanya dikirim keluar bila
pengguna sendiri mengaktifkan sinkron Google Sheets (ke spreadsheet di Drive
akun Google-nya). Gunakan **Pengaturan → Unduh Backup JSON** secara berkala
agar data aman bila aplikasi dihapus atau ganti HP.
