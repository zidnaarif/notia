import { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  CloudUpload, Download, ExternalLink, LogOut, RefreshCw, Sheet, UserRound,
} from 'lucide-react';
import {
  applyImport, buildSheetsPayload, extractSpreadsheetId, getAccountConfig,
  parseSheetsData, previewImport, SheetsApi, sheetsSummaryLine,
  withAccountConfig, withCurrentAccount,
} from './sheets';
import type { ImportPreview, ParsedSheets } from './sheets';
import { fmtDate, rp } from './store';
import { googleLoginConfigured } from './config';
import { loginGoogle, logoutGoogle } from './googleAuth';
import type { NotiaState } from './store';

interface Props {
  state: NotiaState;
  setState: (s: NotiaState) => void;
  update: (fn: (s: NotiaState) => NotiaState) => void;
  setToast: (m: string) => void;
  token: string | null;
  setToken: (t: string | null) => void;
  /** Status penyambungan ulang otomatis saat aplikasi dibuka. */
  connStatus: 'idle' | 'reconnecting' | 'failed';
  connError: string;
  onConnReset: () => void;
  back: () => void;
  saveBackup: () => Promise<void>;
}

export default function SheetsPage({
  state, setState, update, setToast, token, setToken, connStatus, connError, onConnReset, back, saveBackup,
}: Props) {
  const [linkInput, setLinkInput] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{
    parsed: ParsedSheets; preview: ImportPreview; spreadsheetId: string; title: string;
  } | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');

  const email = state.sheets.currentEmail;
  const config = email ? getAccountConfig(state, email) : undefined;
  const configured = googleLoginConfigured;

  const fail = (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    setError(msg);
    setBusy('');
  };

  const login = async () => {
    if (!configured) {
      setError('Login Google belum dikonfigurasi pada build ini. Fitur lain tetap bisa dipakai; sinkron Sheets menunggu build yang sudah dikonfigurasi pengembang.');
      return;
    }
    setError('');
    setBusy('Membuka pemilih akun Google…');
    try {
      const { token: accessToken, email: userEmail } = await loginGoogle();
      setToken(accessToken);
      onConnReset();
      const { state: next, config: cfg, isNewAccount } = withCurrentAccount(state, userEmail);
      setState(next);
      setToast(isNewAccount
        ? `Terhubung sebagai ${userEmail}. Akun ini belum punya spreadsheet tujuan.`
        : `Terhubung sebagai ${userEmail}${cfg.spreadsheetTitle ? ` · ${cfg.spreadsheetTitle}` : ''}.`);
    } catch (e) {
      fail(e);
    } finally {
      setBusy('');
    }
  };

  const logout = async (thenLogin = false) => {
    setError('');
    // Keluar permanen: sesi plugin dihapus + currentEmail dikosongkan,
    // jadi buka aplikasi lagi tidak menyambung otomatis.
    await logoutGoogle();
    setToken(null);
    onConnReset();
    update((s) => { s.sheets.currentEmail = undefined; return s; });
    setPreview(null);
    setToast('Sudah keluar. Data lokal dan konfigurasi tiap akun tetap tersimpan.');
    if (thenLogin) await login();
  };

  const markSync = (ok: boolean, err?: string) => {
    if (!email) return;
    update((s) => {
      const cfg = getAccountConfig(s, email);
      return withAccountConfig(s, {
        ...cfg,
        lastSyncAt: new Date().toISOString(),
        lastStatus: ok ? 'success' : 'error',
        lastError: ok ? undefined : err,
      });
    });
  };

  const pushTo = async (spreadsheetId: string, title: string) => {
    if (!token || !email) throw new Error('Login Google dulu ya.');
    const api = new SheetsApi(token);
    await api.pushAll(spreadsheetId, buildSheetsPayload(state));
    update((s) => withAccountConfig(s, {
      ...getAccountConfig(s, email),
      spreadsheetId, spreadsheetTitle: title, enabled: true,
      lastSyncAt: new Date().toISOString(), lastStatus: 'success', lastError: undefined,
    }));
  };

  const activateNew = async () => {
    if (!token || !email) return;
    if (!confirm(
      `Buat spreadsheet "Notia — Catatan Keuangan" di Google Drive akun ${email} `
      + 'dan salin data aplikasi ini ke sana? Data lokal tidak berubah.',
    )) return;
    setBusy('Membuat spreadsheet & sinkron pertama…');
    setError('');
    try {
      const api = new SheetsApi(token);
      const created = await api.createSpreadsheet('Notia — Catatan Keuangan');
      await pushTo(created.id, created.title);
      setToast('Sinkron Google Sheets aktif.');
    } catch (e) { markSync(false, e instanceof Error ? e.message : String(e)); fail(e); }
    finally { setBusy(''); }
  };

  const activateExisting = async () => {
    if (!token || !email) return;
    const id = extractSpreadsheetId(linkInput);
    if (!id) { setError('Link/ID spreadsheet tidak valid.'); return; }
    setBusy('Memeriksa spreadsheet…');
    setError('');
    try {
      const api = new SheetsApi(token);
      const meta = await api.getSpreadsheet(id);
      if (!confirm(
        `Sinkronkan data aplikasi ke spreadsheet "${meta.title}" milik akun ${email}?\n\n`
        + 'Worksheet Notia (Ringkasan, Transaksi, Akun, Kategori, Anggaran, '
        + 'Cicilan & Hutang, Berulang) di spreadsheet itu akan ditimpa isi aplikasi. '
        + 'Worksheet lain tidak diubah.',
      )) { setBusy(''); return; }
      await pushTo(id, meta.title);
      setToast('Sinkron Google Sheets aktif.');
    } catch (e) { markSync(false, e instanceof Error ? e.message : String(e)); fail(e); }
    finally { setBusy(''); }
  };

  const syncNow = async () => {
    if (!config?.spreadsheetId) return;
    setBusy('Menyinkronkan…');
    setError('');
    try {
      await pushTo(config.spreadsheetId, config.spreadsheetTitle ?? 'Notia — Catatan Keuangan');
      setToast('Sinkron selesai.');
    } catch (e) { markSync(false, e instanceof Error ? e.message : String(e)); fail(e); }
    finally { setBusy(''); }
  };

  const pullPreview = async () => {
    if (!token) { setError('Login Google dulu ya.'); return; }
    const id = extractSpreadsheetId(linkInput) || config?.spreadsheetId;
    if (!id) { setError('Tempel link spreadsheet, atau aktifkan sinkron dulu.'); return; }
    setBusy('Membaca spreadsheet…');
    setError('');
    try {
      const api = new SheetsApi(token);
      const meta = await api.getSpreadsheet(id);
      const values = await api.pullAll(id);
      const parsed = parseSheetsData(values);
      if (!parsed.sheetsFound.includes('Transaksi')) {
        throw new Error('Worksheet "Transaksi" format Notia tidak ditemukan di spreadsheet itu. Tidak ada data yang diubah.');
      }
      setPreview({ parsed, preview: previewImport(state, parsed), spreadsheetId: id, title: meta.title });
    } catch (e) { fail(e); }
    finally { setBusy(''); }
  };

  const applyPull = async () => {
    if (!preview) return;
    const modeLabel = importMode === 'merge' ? 'Gabungkan' : 'Ganti Semua';
    if (!confirm(
      `${modeLabel} data dari "${preview.title}"?\n\n${sheetsSummaryLine(preview.preview)}`
      + (importMode === 'replace'
        ? '\n\nData aplikasi saat ini akan diganti total. Cadangan JSON diunduh dulu dan snapshot tersimpan.'
        : '\n\nData sheet ditambahkan; transaksi duplikat dilewati.'),
    )) return;
    setBusy('Menarik data…');
    try {
      if (importMode === 'replace') {
        localStorage.setItem('notia-sheets-snapshot', JSON.stringify(state));
        await saveBackup();
      }
      const result = applyImport(state, preview.parsed, importMode);
      setState(result.state);
      setPreview(null);
      setToast(
        `Tarik data selesai: ${result.addedTx} transaksi masuk, `
        + `${result.skippedTx} duplikat dilewati, ${result.addedAccounts} akun baru, `
        + `${result.addedCategories} kategori baru.`,
      );
    } catch (e) { fail(e); }
    finally { setBusy(''); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <button className="link back-link" onClick={back}>← Kembali</button>
          <h2>Google Sheets</h2>
          <p className="muted">Sinkron opsional. Tanpa diaktifkan, aplikasi &amp; backup JSON tetap jalan penuh.</p>
        </div>
      </div>

      {error && <p className="error-box">{error}</p>}
      {busy && <p className="summary-box">{busy}</p>}

      <section className="card">
        <h3><UserRound size={18} /> Akun Google</h3>
        {email && token ? (
          <>
            <p>Terhubung sebagai <strong>{email}</strong></p>
            <p className="muted">
              {config?.spreadsheetId
                ? `Spreadsheet tujuan: ${config.spreadsheetTitle ?? config.spreadsheetId} · sinkron ${config.enabled ? 'aktif' : 'mati'}`
                : 'Akun ini belum punya spreadsheet tujuan.'}
              {config?.lastSyncAt
                ? ` · terakhir ${config.lastStatus === 'success' ? 'berhasil' : 'gagal'} ${new Date(config.lastSyncAt).toLocaleString('id-ID')}`
                : ''}
            </p>
            {config?.lastError && <p className="error-box">{config.lastError}</p>}
            <div className="row-gap">
              <button className="btn ghost" onClick={() => void logout(true)}>Ganti Akun</button>
              <button className="btn ghost" onClick={() => void logout()}>
                <LogOut size={16} /> Keluar
              </button>
            </div>
            <p className="muted">
              Ganti akun membuka pemilih akun Google lagi — email mana pun di
              perangkat bisa dipilih. Konfigurasi tiap email tersimpan terpisah,
              data lokal aplikasi tidak ikut terhapus.
            </p>
          </>
        ) : email && connStatus === 'reconnecting' ? (
          <>
            <p>Menyambungkan ulang sebagai <strong>{email}</strong>…</p>
            <p className="muted">
              Koneksi Google dipulihkan otomatis dan senyap, tanpa popup
              dan tanpa memilih akun lagi. Data lokal tetap bisa dipakai
              selama proses ini.
            </p>
          </>
        ) : (
          <>
            {email && connStatus === 'failed' ? (
              <>
                <p>
                  Akun <strong>{email}</strong> tersimpan, tapi saat ini
                  belum tersambung ke Google.
                </p>
                <p className="muted">
                  {connError ? `${connError} ` : ''}
                  Data lokal dan konfigurasi spreadsheet tetap utuh. Ketuk
                  tombol di bawah untuk menyambung lagi — setelah itu
                  koneksi bertahan antar buka-tutup aplikasi, termasuk
                  setelah lama tidak dibuka.
                </p>
              </>
            ) : (
              <p className="muted">
                {configured
                  ? 'Belum login. Login akan menampilkan pemilih akun, jadi bisa memakai email mana pun. Setelah login, koneksi bertahan antar buka-tutup aplikasi sampai kamu menekan Keluar.'
                  : 'Login Google belum dikonfigurasi pada build ini, jadi sinkron Sheets belum bisa diaktifkan. Fitur lain tetap jalan penuh.'}
              </p>
            )}
            <button className="btn primary full big" disabled={Boolean(busy) || !configured} onClick={() => void login()}>
              Login Google &amp; Pilih Akun
            </button>
          </>
        )}
      </section>

      {email && token && (
        <section className="card">
          <h3><Sheet size={18} /> Sinkron ke Sheets</h3>
          <p className="muted">
            Arah sinkron: aplikasi → Sheets, otomatis setiap data berubah.
            Mengubah sel di Sheets tidak mengubah aplikasi dan tertimpa sinkron berikutnya.
          </p>
          <div className="col-gap">
            {!config?.spreadsheetId && (
              <button className="btn primary full big" disabled={Boolean(busy)} onClick={() => void activateNew()}>
                <CloudUpload size={18} /> Aktifkan &amp; Buat Spreadsheet
              </button>
            )}
            {config?.spreadsheetId && (
              <>
                <button className="btn primary full" disabled={Boolean(busy)} onClick={() => void syncNow()}>
                  <RefreshCw size={17} /> Sinkronkan Sekarang
                </button>
                <button
                  className="btn ghost full"
                  onClick={() => window.open(
                    `https://docs.google.com/spreadsheets/d/${config.spreadsheetId}`, '_blank',
                  )}
                >
                  <ExternalLink size={17} /> Buka di Google Sheets
                </button>
                <button
                  className="btn ghost full"
                  onClick={() => {
                    if (!email) return;
                    update((s) => withAccountConfig(s, {
                      ...getAccountConfig(s, email), enabled: !config.enabled,
                    }));
                    setToast(config.enabled ? 'Sinkron dimatikan. Data tetap ada.' : 'Sinkron diaktifkan lagi.');
                  }}
                >
                  {config.enabled ? 'Matikan Sinkron' : 'Aktifkan Sinkron Lagi'}
                </button>
              </>
            )}
          </div>
          <p className="muted">
            Notia memakai izin <strong>drive.file</strong>: aplikasi hanya bisa
            mengakses spreadsheet yang dibuat oleh Notia sendiri. Spreadsheet lama
            buatan manual tidak bisa dibuka lewat tempel link — untuk itu buat
            spreadsheet baru di Drive akun ini dengan tombol di atas.
          </p>
          <label className="field" style={{ marginTop: 14 }}>
            <span>Pakai spreadsheet buatan Notia yang sudah ada (link / ID)</span>
            <input
              placeholder="https://docs.google.com/spreadsheets/d/…"
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
            />
          </label>
          <div className="col-gap">
            <button className="btn ghost full" disabled={Boolean(busy)} onClick={() => void activateExisting()}>
              Pindah ke Spreadsheet Ini &amp; Sinkronkan
            </button>
          </div>
        </section>
      )}

      {email && token && (
        <section className="card">
          <h3><Download size={18} /> Tarik Data dari Sheets</h3>
          <p className="muted">
            Membaca spreadsheet format Notia (yang terhubung, atau link di atas),
            menampilkan pratinjau dulu, baru masuk setelah kamu konfirmasi.
          </p>
          <button className="btn ghost full" disabled={Boolean(busy)} onClick={() => void pullPreview()}>
            Periksa &amp; Pratinjau Data
          </button>
          {preview && (
            <div className="summary-box" style={{ marginTop: 12 }}>
              <strong>{preview.title}</strong>
              <p>
                {preview.preview.counts.akun} akun · {preview.preview.counts.kategori} kategori ·{' '}
                {preview.preview.counts.transaksi} transaksi · {preview.preview.counts.anggaran} anggaran ·{' '}
                {preview.preview.counts.cicilan} cicilan · {preview.preview.counts.hutangPiutang} hutang/piutang ·{' '}
                {preview.preview.counts.berulang} berulang
              </p>
              <p>
                Masuk {rp(preview.preview.totalIncome)} · Keluar {rp(preview.preview.totalExpense)}
                {preview.preview.dateRange
                  ? ` · ${fmtDate(preview.preview.dateRange[0])} s/d ${fmtDate(preview.preview.dateRange[1])}`
                  : ''}
              </p>
              <p>
                Duplikat: {preview.preview.duplicateTx} · Akun baru: {preview.preview.newAccounts.join(', ') || '-'}
                {' '}· Kategori baru: {preview.preview.newCategories.join(', ') || '-'}
              </p>
              {preview.preview.invalid.length > 0 && (
                <p className="warn-text">
                  {preview.preview.invalid.length} baris tidak valid dilewati:{' '}
                  {preview.preview.invalid.slice(0, 3).map((i) => `${i.sheet} baris ${i.row} (${i.reason})`).join('; ')}
                </p>
              )}
              <div className="tabs" style={{ marginTop: 10 }}>
                <button
                  className={importMode === 'merge' ? 'tab active' : 'tab'}
                  onClick={() => setImportMode('merge')}
                >
                  Gabungkan (disarankan)
                </button>
                <button
                  className={importMode === 'replace' ? 'tab active' : 'tab'}
                  onClick={() => setImportMode('replace')}
                >
                  Ganti Semua
                </button>
              </div>
              <button className="btn primary full big" disabled={Boolean(busy)} onClick={() => void applyPull()}>
                {importMode === 'merge' ? 'Gabungkan Data Ini' : 'Ganti Semua Data'}
              </button>
            </div>
          )}
        </section>
      )}

      <section className="card">
        <h3>Tentang Sinkron Google Sheets</h3>
        <p className="muted">
          Login memakai akun Google kamu sendiri — email mana pun di perangkat
          bisa dipilih, dan spreadsheet dibuat di Drive akun yang sedang login.
          Konfigurasi tiap email tersimpan terpisah, jadi berganti akun tidak
          mencampur data sinkron antar pengguna. Izin yang diminta hanya
          drive.file — Notia hanya mengakses file yang dibuatnya sendiri,
          bukan seluruh Drive kamu.
        </p>
        <p className="muted">
          Platform saat ini: {Capacitor.isNativePlatform() ? 'Android (APK)' : 'Web'}.
          Koneksi bertahan antar buka-tutup aplikasi: sesi Google disimpan di
          penyimpanan privat perangkat dan disambungkan ulang otomatis saat
          aplikasi dibuka, sampai kamu menekan Keluar. Token akses tidak
          disimpan di backup JSON.
        </p>
      </section>
    </>
  );
}
