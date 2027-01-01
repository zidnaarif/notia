// Login & penyambungan ulang Google (untuk sinkron Sheets).
//
// Token akses hanya hidup di memori aplikasi; TIDAK masuk state, backup
// JSON, atau log. Agar koneksi bertahan antar buka-tutup aplikasi, plugin
// @capgo/capacitor-social-login menyimpan sesi Google di penyimpanan
// privat perangkat (SharedPreferences MODE_PRIVATE milik aplikasi) dan
// memulihkannya saat initialize(). Saat aplikasi dibuka dan pengguna
// belum Keluar (currentEmail tersimpan), reconnectGoogle() mengambil
// access token dari sesi itu — refresh senyap (filter akun yang sudah
// pernah mengizinkan + auto-select) bila token lama kedaluwarsa — tanpa
// menampilkan pemilih akun penuh. Keluar menghapus sesi plugin sekaligus
// currentEmail, jadi aplikasi tidak menyambung otomatis lagi.
import { SocialLogin } from '@capgo/capacitor-social-login';
import { GOOGLE_WEB_CLIENT_ID } from './config';
import { DRIVE_FILE_SCOPE } from './sheets';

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
 * Sambungkan ulang senyap untuk email yang tersimpan (pengguna belum
 * Keluar). Mengembalikan access token baru scope drive.file.
 * Melempar Error bila sesi tidak ada/kedaluwarsa dan refresh senyap
 * gagal, atau akun yang kembali bukan email yang tersimpan (tidak
 * diam-diam berganti akun, agar konfigurasi sinkron tidak tertukar).
 */
export async function reconnectGoogle(expectedEmail: string): Promise<string> {
  await initializeGoogle();
  const expected = expectedEmail.trim().toLowerCase();

  const currentToken = async (): Promise<string | undefined> => {
    const code = await SocialLogin.getAuthorizationCode({ provider: 'google' });
    if (!code.accessToken) return undefined;
    const email = await emailOfJwt(code.jwt);
    if (email && email !== expected) {
      throw new Error(
        `Sesi Google di perangkat milik ${email}, bukan ${expected}. `
        + 'Tekan Login Google & Pilih Akun untuk memilih akun yang benar.',
      );
    }
    return code.accessToken;
  };

  // 1) Token tersimpan plugin masih berlaku? Langsung pakai, tanpa UI.
  try {
    const token = await currentToken();
    if (token) return token;
  } catch (e) {
    // Ketidakcocokan akun harus berhenti di sini; sesi kosong/kedaluwarsa
    // lanjut ke refresh senyap di bawah.
    if (e instanceof Error && e.message.startsWith('Sesi Google di perangkat')) throw e;
  }

  // 2) Refresh senyap: Credential Manager hanya menawarkan akun yang
  //    sudah pernah mengizinkan aplikasi ini dan memilihnya otomatis.
  await SocialLogin.refresh({
    provider: 'google',
    options: { scopes: [DRIVE_FILE_SCOPE] },
  });
  const token = await currentToken();
  if (!token) {
    throw new Error(
      'Sesi Google tidak bisa disambungkan ulang otomatis. '
      + 'Tekan Login Google & Pilih Akun untuk masuk lagi; data lokal tetap utuh.',
    );
  }
  return token;
}

/** Keluar permanen: sesi plugin dihapus, tidak ada auto-reconnect lagi. */
export async function logoutGoogle(): Promise<void> {
  try {
    await initializeGoogle();
    await SocialLogin.logout({ provider: 'google' });
  } catch { /* tetap keluar lokal */ }
}
