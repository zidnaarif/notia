/**
 * Konfigurasi yang ditanam saat build (prebuild), bukan diisi pengguna.
 *
 * Web Client ID OAuth Google dibaca dari environment variable
 * VITE_GOOGLE_WEB_CLIENT_ID saat `npm run build`:
 * - lokal: isi di `.env.local` (ter-gitignore, contoh di `.env.example`)
 * - GitHub Actions: repository variable/secret `GOOGLE_WEB_CLIENT_ID`
 *   diteruskan workflow sebagai env VITE_GOOGLE_WEB_CLIENT_ID.
 *
 * Client ID adalah identitas publik aplikasi (bukan rahasia): satu Client ID
 * yang sama melayani semua pengguna, dan tiap pengguna login dengan email
 * Google-nya sendiri. Pengguna akhir tidak pernah melihat/mengisi nilai ini.
 * Bila kosong, login Google menampilkan status "belum dikonfigurasi pada
 * build ini" dan fitur lain tetap jalan penuh.
 */
export const GOOGLE_WEB_CLIENT_ID: string =
  (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined)?.trim() ?? '';

export const googleLoginConfigured = GOOGLE_WEB_CLIENT_ID.length > 0;
