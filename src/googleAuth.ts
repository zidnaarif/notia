// Login & penyambungan ulang Google (untuk sinkron Sheets).
//
// Token akses hanya hidup di memori aplikasi; TIDAK masuk state, backup
// JSON, atau log. Saat aplikasi dibuka dan pengguna belum Keluar
// (currentEmail tersimpan), reconnectGoogle() menyambung ulang SENYAP
// TOTAL lewat plugin native GoogleSilentAuth (AuthorizationClient.
// authorize, scope drive.file, akun terkunci ke email tersimpan):
// bila izin sudah pernah diberikan, access token baru langsung kembali
// tanpa UI; bila Google butuh interaksi, resolusinya tidak pernah
// ditampilkan dan statusnya "belum tersambung" — popup Google hanya
// boleh muncul dari aksi eksplisit pengguna menekan tombol Login.
// (Jalur lama SocialLogin.refresh() Credential Manager memunculkan
// bottom sheet "Sign in to Notia?" saat token kedaluwarsa, jadi tidak
// dipakai lagi untuk penyambungan otomatis.) Keluar menghapus sesi
// plugin sekaligus currentEmail, jadi aplikasi tidak menyambung
// otomatis lagi.
import { SocialLogin } from '@capgo/capacitor-social-login';
import { registerPlugin } from '@capacitor/core';
import { GOOGLE_WEB_CLIENT_ID } from './config';
import { DRIVE_FILE_SCOPE, decideReconnect } from './sheets';

interface GoogleSilentAuthPlugin {
  authorize(opts: { scope: string; email: string }): Promise<{ accessToken: string }>;
}
const GoogleSilentAuth = registerPlugin<GoogleSilentAuthPlugin>('GoogleSilentAuth');

let initialized = false;
async function initializeGoogle(): Promise<void> {
  if (initialized) return;
  await SocialLogin.initialize({
    google: { webClientId: GOOGLE_WEB_CLIENT_ID, mode: 'online' },
  });
  initialized = true;
}

const emailOfJwt = async (jwt?: string): Promise<string | undefined> => {
  if (!jwt) return undefined;
  try {
    const { claims } = await SocialLogin.decodeIdToken({ idToken: jwt });
    const email = typeof claims.email === 'string' ? claims.email : undefined;
    return email?.trim().toLowerCase() || undefined;
  } catch {
    return undefined;
  }
};

/** Login interaktif: pemilih akun penuh, email mana pun bisa dipilih. */
export async function loginGoogle(): Promise<{ token: string; email: string }> {
  await initializeGoogle();
  const res = await SocialLogin.login({
    provider: 'google',
    options: {
      scopes: [DRIVE_FILE_SCOPE],
      style: 'standard',
      filterByAuthorizedAccounts: false,
      autoSelectEnabled: false,
      forcePrompt: true,
      prompt: 'select_account',
    },
  });
  const result = res.result as {
    accessToken?: { token: string } | null;
    profile?: { email?: string };
  };
  const token = result.accessToken?.token;
  const email = result.profile?.email?.trim().toLowerCase();
  if (!token || !email) {
    throw new Error('Login Google tidak mengembalikan akses Drive. Pastikan izin drive.file disetujui dan coba lagi.');
  }
  return { token, email };
}

/**
 * Sambungkan ulang senyap total untuk email yang tersimpan (pengguna
 * belum Keluar). Tidak pernah menampilkan popup/dialog apa pun:
 * 1) otorisasi senyap native (AuthorizationClient) scope drive.file
 *    terkunci ke email tersimpan — token segar tanpa UI bila izin
 *    sudah pernah diberikan;
 * 2) token sesi plugin tersimpan bila masih ada (email diverifikasi);
 * 3) selain itu melempar Error "belum tersambung" dan pengguna menekan
 *    tombol Login sendiri bila ingin menyambung.
 */
export async function reconnectGoogle(expectedEmail: string): Promise<string> {
  const expected = expectedEmail.trim().toLowerCase();

  let silentToken: string | undefined;
  try {
    const res = await GoogleSilentAuth.authorize({ scope: DRIVE_FILE_SCOPE, email: expected });
    silentToken = res.accessToken || undefined;
  } catch {
    // Butuh interaksi / izin dicabut / offline: tetap senyap, tanpa popup.
    silentToken = undefined;
  }

  let storedToken: string | undefined;
  if (!silentToken) {
    try {
      await initializeGoogle();
      const code = await SocialLogin.getAuthorizationCode({ provider: 'google' });
      if (code.accessToken) {
        const email = await emailOfJwt(code.jwt);
        if (!email || email === expected) storedToken = code.accessToken;
        // Akun sesi berbeda: jangan dipakai, jangan diam-diam berganti akun.
      }
    } catch { /* sesi kosong: lanjut ke keputusan di bawah */ }
  }

  const decision = decideReconnect({ silentToken, storedToken });
  if (decision.action !== 'needs-login') return decision.token;
  throw new Error(
    'Belum tersambung ke Google. Tekan tombol Login Google & Pilih Akun '
    + 'di halaman ini untuk menyambung; data lokal tetap utuh.',
  );
}

/** Keluar permanen: sesi plugin dihapus, tidak ada auto-reconnect lagi. */
export async function logoutGoogle(): Promise<void> {
  try {
    await initializeGoogle();
    await SocialLogin.logout({ provider: 'google' });
  } catch { /* tetap keluar lokal */ }
}
