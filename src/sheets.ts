// Sinkronisasi Google Sheets (opsional, multi-pengguna).
//
// - Aplikasi adalah sumber utama; sinkron menyalin aplikasi -> Sheets.
// - Tarik data Sheets -> aplikasi selalu manual dengan pratinjau + konfirmasi.
// - Konfigurasi disimpan PER EMAIL akun Google yang login, jadi berganti
//   akun tidak memakai spreadsheet milik akun sebelumnya.
// - Token akses hanya hidup di memori aplikasi; tidak disimpan di state,
//   backup JSON, atau log. Koneksi bertahan antar buka-tutup aplikasi
//   lewat sesi Google yang disimpan plugin login di penyimpanan privat
//   perangkat dan disambungkan ulang otomatis saat aplikasi dibuka
//   (lihat src/googleAuth.ts), selama pengguna belum Keluar.
import {
  accountBalance, budgetUsed, defaultState, fmtDate, monthTotals, rp, todayISO, uid,
} from './store.ts';
import type {
  Account, AccountType, Budget, Category, Debt, Liability, NotiaState, Recurring,
  SheetsAccountConfig, Tx, TxType,
} from './store.ts';

// Izin drive.file (non-sensitif): aplikasi hanya mengakses file yang
// dibuatnya sendiri atau yang dibuka pengguna lewat pemilih file Google,
// jadi aplikasi bisa dipublikasikan tanpa verifikasi scope sensitif.
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const SHEET_NAMES = [
  'Ringkasan', 'Transaksi', 'Akun', 'Kategori', 'Anggaran', 'Cicilan & Hutang', 'Berulang',
] as const;

const TX_LABEL: Record<TxType, string> = {
  in: 'Pemasukan', out: 'Pengeluaran', transfer: 'Transfer', saving: 'Tabungan',
};
const TX_FROM_LABEL: Record<string, TxType> = {
  pemasukan: 'in', pengeluaran: 'out', transfer: 'transfer', tabungan: 'saving',
  in: 'in', out: 'out', saving: 'saving',
};

export function extractSpreadsheetId(input: string): string | undefined {
  const trimmed = input.trim();
  const fromUrl = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (fromUrl) return fromUrl[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return undefined;
}

// ---------- Konfigurasi per akun ----------

export function getAccountConfig(
  state: NotiaState, email: string,
): SheetsAccountConfig {
  return state.sheets.accounts[email.toLowerCase()]
    ?? { email: email.toLowerCase(), enabled: false };
}

/** Catat akun yang sedang login; konfigurasi akun lain tidak disentuh. */
export function withCurrentAccount(
  state: NotiaState, email: string,
): { state: NotiaState; config: SheetsAccountConfig; isNewAccount: boolean } {
  const key = email.toLowerCase();
  const existing = state.sheets.accounts[key];
  const config: SheetsAccountConfig = existing ?? { email: key, enabled: false };
  const next: NotiaState = {
    ...state,
    sheets: {
      ...state.sheets,
      currentEmail: key,
      accounts: { ...state.sheets.accounts, [key]: config },
    },
  };
  return { state: next, config, isNewAccount: !existing };
}

/**
 * Keputusan penyambungan ulang otomatis saat aplikasi dibuka:
 * sambung hanya bila ada email tersimpan (pengguna belum Keluar),
 * build terkonfigurasi, platform native, dan belum ada token sesi ini.
 * Setelah Keluar currentEmail kosong, jadi tidak pernah menyambung lagi
 * sampai pengguna login manual.
 */
export function shouldAutoReconnect(opts: {
  currentEmail?: string;
  configured: boolean;
  nativePlatform: boolean;
  hasToken: boolean;
}): boolean {
  return Boolean(opts.currentEmail?.trim())
    && opts.configured
    && opts.nativePlatform
    && !opts.hasToken;
}

/**
 * Keputusan hasil penyambungan ulang SENYAP saat aplikasi dibuka.
 * Tidak ada jalur yang menampilkan popup: token senyap dipakai bila
 * ada; selain itu token sesi tersimpan dipakai bila masih ada; selain
 * itu statusnya "belum tersambung" dan pengguna menekan tombol Login
 * sendiri bila ingin menyambung (popup hanya dari aksi eksplisit itu).
 */
export type ReconnectDecision =
  | { action: 'use-silent-token'; token: string }
  | { action: 'use-stored-token'; token: string }
  | { action: 'needs-login' };

export function decideReconnect(opts: {
  silentToken?: string | null;
  storedToken?: string | null;
}): ReconnectDecision {
  if (opts.silentToken) return { action: 'use-silent-token', token: opts.silentToken };
  if (opts.storedToken) return { action: 'use-stored-token', token: opts.storedToken };
  return { action: 'needs-login' };
}

export function withAccountConfig(
  state: NotiaState, config: SheetsAccountConfig,
): NotiaState {
  const key = config.email.toLowerCase();
  return {
    ...state,
    sheets: {
      ...state.sheets,
      accounts: { ...state.sheets.accounts, [key]: { ...config, email: key } },
    },
  };
}

// ---------- Payload aplikasi -> Sheets ----------

export type SheetValues = Record<string, string[][]>;

export function buildSheetsPayload(state: NotiaState): SheetValues {
  const catName = (id?: string) => state.categories.find((c) => c.id === id)?.name ?? '';
  const accName = (id?: string) => state.accounts.find((a) => a.id === id)?.name ?? '';
  const mt = monthTotals(state);
  const totalSaldo = state.accounts.reduce((s, a) => s + accountBalance(state, a.id), 0);
  return {
    Ringkasan: [
      ['Keterangan', 'Nilai'],
      ['Total Saldo Keseluruhan', String(totalSaldo)],
      ['Pemasukan Bulan Ini', String(mt.income)],
      ['Pengeluaran Bulan Ini', String(mt.expense)],
      ['Arus Kas Bersih Bulan Ini', String(mt.net)],
      ['Jumlah Akun', String(state.accounts.length)],
      ['Jumlah Transaksi', String(state.transactions.length)],
      ['Terakhir Sinkron', new Date().toISOString()],
      [],
      ['Saldo per Akun', 'Saldo'],
      ...state.accounts.map((a) => [a.name, String(accountBalance(state, a.id))]),
    ],
    Transaksi: [
      ['ID', 'Tanggal', 'Jenis', 'Kategori', 'Akun', 'Akun Tujuan', 'Nominal', 'Catatan', 'Dibuat Pada'],
      ...[...state.transactions]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((t) => [
          t.id, fmtDate(t.date), TX_LABEL[t.type], catName(t.categoryId),
          accName(t.accountId), accName(t.toAccountId), String(t.amount), t.note,
          t.createdAt ? new Date(t.createdAt).toISOString() : '',
        ]),
    ],
    Akun: [
      ['ID', 'Nama', 'Jenis', 'Saldo Awal', 'Saldo Saat Ini'],
      ...state.accounts.map((a) => [
        a.id, a.name, a.type, String(a.initial), String(accountBalance(state, a.id)),
      ]),
    ],
    Kategori: [
      ['ID', 'Jenis', 'Nama', 'Urutan'],
      ...[...state.categories]
        .sort((a, b) => a.kind.localeCompare(b.kind) || a.order - b.order)
        .map((c) => [c.id, c.kind === 'in' ? 'Pemasukan' : 'Pengeluaran', c.name, String(c.order)]),
    ],
    Anggaran: [
      ['ID', 'Kategori', 'Anggaran per Bulan', 'Terpakai Bulan Ini', 'Sisa', 'Persen'],
      ...state.budgets.map((b) => {
        const used = budgetUsed(state, b.categoryId);
        return [
          b.id, catName(b.categoryId), String(b.amount), String(used),
          String(b.amount - used), b.amount ? `${Math.round((used / b.amount) * 100)}%` : '0%',
        ];
      }),
    ],
    'Cicilan & Hutang': [
      ['ID', 'Jenis', 'Nama', 'Total', 'Sudah Dibayar', 'Sisa', 'Jatuh Tempo'],
      ...state.liabilities.map((l) => [
        l.id, 'Cicilan', l.name, String(l.total), String(l.paid),
        String(Math.max(0, l.total - l.paid)), fmtDate(l.dueDate),
      ]),
      ...state.debts.map((d) => [
        d.id, d.kind === 'hutang' ? 'Hutang' : 'Piutang', d.name, String(d.total),
        String(d.paid), String(Math.max(0, d.total - d.paid)), fmtDate(d.dueDate),
      ]),
    ],
    Berulang: [
      ['ID', 'Nama', 'Jenis', 'Kategori', 'Akun', 'Nominal', 'Frekuensi', 'Jadwal Berikutnya'],
      ...state.recurring.map((r) => [
        r.id, r.name, TX_LABEL[r.type], catName(r.categoryId), accName(r.accountId),
        String(r.amount), r.freq, fmtDate(r.nextDate),
      ]),
    ],
  };
}

// ---------- Parser Sheets -> aplikasi ----------

export interface ParsedSheets {
  accounts: Account[];
  categories: Category[];
  transactions: Tx[];
  budgets: Budget[];
  liabilities: Liability[];
  debts: Debt[];
  recurring: Recurring[];
  invalid: { sheet: string; row: number; reason: string }[];
  sheetsFound: string[];
}

export interface ImportPreview {
  counts: Record<string, number>;
  invalid: ParsedSheets['invalid'];
  duplicateTx: number;
  newAccounts: string[];
  newCategories: string[];
  totalIncome: number;
  totalExpense: number;
  dateRange?: [string, string];
  sheetsFound: string[];
}

function parseSheetAmount(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = String(raw).replace(/rp\.?/gi, '').trim();
  // "1.250.000" / "1,250,000" / "1250000" / "75.000,00"
  const noSen = cleaned.replace(/[.,]00$/, '');
  return Number(noSen.replace(/[^\d-]/g, '')) || 0;
}

function parseSheetDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const s = String(raw).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/);
  if (m) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return undefined;
}

function rowsByHeader(values: string[][] | undefined): Record<string, string>[] {
  if (!values?.length) return [];
  const headers = values[0].map((h) => String(h).trim().toLowerCase());
  return values.slice(1)
    .filter((row) => row.some((cell) => String(cell ?? '').trim() !== ''))
    .map((row) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => { obj[h] = String(row[i] ?? '').trim(); });
      return obj;
    });
}

export function parseSheetsData(sheets: SheetValues): ParsedSheets {
  const invalid: ParsedSheets['invalid'] = [];
  const sheetsFound = SHEET_NAMES.filter((n) => sheets[n]?.length);
  const accounts: Account[] = [];
  const categories: Category[] = [];
  const accountByName = new Map<string, Account>();
  const categoryByKey = new Map<string, Category>();

  for (const row of rowsByHeader(sheets['Akun'])) {
    if (!row['nama']) continue;
    const acc: Account = {
      id: row['id'] || uid(), name: row['nama'],
      type: (['Bank', 'E-Wallet', 'Tunai', 'Tabungan', 'Investasi'].includes(row['jenis'])
        ? row['jenis'] : 'Bank') as AccountType,
      initial: parseSheetAmount(row['saldo awal']),
    };
    accounts.push(acc);
    accountByName.set(acc.name.toLowerCase(), acc);
  }
  for (const row of rowsByHeader(sheets['Kategori'])) {
    if (!row['nama']) continue;
    const kind = row['jenis']?.toLowerCase().startsWith('pemasukan') ? 'in' : 'out';
    const cat: Category = {
      id: row['id'] || uid(), name: row['nama'], kind,
      order: Number(row['urutan']) || categories.filter((c) => c.kind === kind).length,
    };
    categories.push(cat);
    categoryByKey.set(`${kind}:${cat.name.toLowerCase()}`, cat);
  }
  const ensureAccount = (name: string): Account => {
    const key = name.toLowerCase();
    let acc = accountByName.get(key);
    if (!acc) {
      acc = { id: uid(), name, type: 'Bank', initial: 0 };
      accounts.push(acc);
      accountByName.set(key, acc);
    }
    return acc;
  };
  const ensureCategory = (name: string, kind: 'in' | 'out'): Category => {
    const key = `${kind}:${name.toLowerCase()}`;
    let cat = categoryByKey.get(key);
    if (!cat) {
      cat = {
        id: uid(), name, kind,
        order: categories.filter((c) => c.kind === kind).length,
      };
      categories.push(cat);
      categoryByKey.set(key, cat);
    }
    return cat;
  };

  const transactions: Tx[] = [];
  const txRows = rowsByHeader(sheets['Transaksi']);
  txRows.forEach((row, i) => {
    const type = TX_FROM_LABEL[(row['jenis'] ?? '').toLowerCase()];
    const amount = parseSheetAmount(row['nominal']);
    const date = parseSheetDate(row['tanggal']);
    if (!type) { invalid.push({ sheet: 'Transaksi', row: i + 2, reason: `Jenis "${row['jenis']}" tidak dikenali` }); return; }
    if (!amount) { invalid.push({ sheet: 'Transaksi', row: i + 2, reason: 'Nominal kosong/tidak valid' }); return; }
    if (!date) { invalid.push({ sheet: 'Transaksi', row: i + 2, reason: `Tanggal "${row['tanggal']}" tidak valid` }); return; }
    if (!row['akun']) { invalid.push({ sheet: 'Transaksi', row: i + 2, reason: 'Akun kosong' }); return; }
    const createdRaw = row['dibuat pada'] ?? row['createdat'] ?? row['created_at'];
    const createdParsed = createdRaw ? Date.parse(createdRaw) : NaN;
    transactions.push({
      id: row['id'] || uid(), type, amount, date,
      // Sheet lama belum punya kolom Dibuat Pada: urutan baris adalah
      // proksi urutan pencatatan (payload ditulis kronologis tanggal),
      // beri timestamp turunan berurutan agar urutan tidak teracak.
      createdAt: Number.isFinite(createdParsed) && createdParsed > 0
        ? createdParsed
        : Date.now() - (txRows.length - i) * 1000,
      categoryId: (type === 'in' || type === 'out') && row['kategori']
        ? ensureCategory(row['kategori'], type).id : undefined,
      accountId: ensureAccount(row['akun']).id,
      toAccountId: row['akun tujuan'] ? ensureAccount(row['akun tujuan']).id : undefined,
      note: row['catatan'] ?? '',
    });
  });

  const budgets: Budget[] = [];
  for (const row of rowsByHeader(sheets['Anggaran'])) {
    if (!row['kategori']) continue;
    budgets.push({
      id: row['id'] || uid(),
      categoryId: ensureCategory(row['kategori'], 'out').id,
      amount: parseSheetAmount(row['anggaran per bulan']),
    });
  }

  const liabilities: Liability[] = [];
  const debts: Debt[] = [];
  for (const row of rowsByHeader(sheets['Cicilan & Hutang'])) {
    if (!row['nama']) continue;
    const base = {
      id: row['id'] || uid(), name: row['nama'],
      total: parseSheetAmount(row['total']),
      paid: parseSheetAmount(row['sudah dibayar']),
      dueDate: parseSheetDate(row['jatuh tempo']) ?? todayISO(),
    };
    const jenis = (row['jenis'] ?? '').toLowerCase();
    if (jenis === 'hutang' || jenis === 'piutang') debts.push({ ...base, kind: jenis });
    else liabilities.push(base);
  }

  const recurring: Recurring[] = [];
  for (const row of rowsByHeader(sheets['Berulang'])) {
    if (!row['nama'] || !row['akun']) continue;
    const type = TX_FROM_LABEL[(row['jenis'] ?? '').toLowerCase()] === 'in' ? 'in' : 'out';
    recurring.push({
      id: row['id'] || uid(), name: row['nama'], type,
      amount: parseSheetAmount(row['nominal']),
      categoryId: row['kategori'] ? ensureCategory(row['kategori'], type).id : undefined,
      accountId: ensureAccount(row['akun']).id,
      freq: (['harian', 'mingguan', 'bulanan'].includes((row['frekuensi'] ?? '').toLowerCase())
        ? (row['frekuensi'] ?? '').toLowerCase() : 'bulanan') as Recurring['freq'],
      nextDate: parseSheetDate(row['jadwal berikutnya']) ?? todayISO(),
    });
  }

  return { accounts, categories, transactions, budgets, liabilities, debts, recurring, invalid, sheetsFound };
}

export function previewImport(state: NotiaState, parsed: ParsedSheets): ImportPreview {
  const existingTxIds = new Set(state.transactions.map((t) => t.id));
  const existingAccNames = new Set(state.accounts.map((a) => a.name.toLowerCase()));
  const existingCatKeys = new Set(state.categories.map((c) => `${c.kind}:${c.name.toLowerCase()}`));
  const dates = parsed.transactions.map((t) => t.date).sort();
  return {
    counts: {
      akun: parsed.accounts.length,
      kategori: parsed.categories.length,
      transaksi: parsed.transactions.length,
      anggaran: parsed.budgets.length,
      cicilan: parsed.liabilities.length,
      hutangPiutang: parsed.debts.length,
      berulang: parsed.recurring.length,
    },
    invalid: parsed.invalid,
    duplicateTx: parsed.transactions.filter((t) => existingTxIds.has(t.id)).length,
    newAccounts: parsed.accounts.filter((a) => !existingAccNames.has(a.name.toLowerCase())).map((a) => a.name),
    newCategories: parsed.categories
      .filter((c) => !existingCatKeys.has(`${c.kind}:${c.name.toLowerCase()}`))
      .map((c) => c.name),
    totalIncome: parsed.transactions.filter((t) => t.type === 'in').reduce((s, t) => s + t.amount, 0),
    totalExpense: parsed.transactions.filter((t) => t.type === 'out').reduce((s, t) => s + t.amount, 0),
    dateRange: dates.length ? [dates[0], dates[dates.length - 1]] : undefined,
    sheetsFound: parsed.sheetsFound,
  };
}

export interface ImportResult {
  state: NotiaState;
  addedTx: number;
  skippedTx: number;
  addedAccounts: number;
  addedCategories: number;
}

export function applyImport(
  state: NotiaState, parsed: ParsedSheets, mode: 'merge' | 'replace',
): ImportResult {
  if (mode === 'replace') {
    const next: NotiaState = {
      ...defaultState(),
      dark: state.dark,
      readNotifs: state.readNotifs,
      sheets: state.sheets,
      accounts: parsed.accounts,
      categories: parsed.categories.length ? parsed.categories : defaultState().categories,
      transactions: parsed.transactions,
      budgets: parsed.budgets,
      liabilities: parsed.liabilities,
      debts: parsed.debts,
      recurring: parsed.recurring,
      sample: false,
    };
    return {
      state: next, addedTx: parsed.transactions.length, skippedTx: 0,
      addedAccounts: parsed.accounts.length, addedCategories: parsed.categories.length,
    };
  }

  // Gabungkan: petakan akun/kategori sheet ke yang sudah ada (nama sama),
  // buat yang belum ada, lewati transaksi dengan ID yang sudah ada.
  const next: NotiaState = structuredClone(state);
  const accIdMap = new Map<string, string>();
  let addedAccounts = 0;
  for (const acc of parsed.accounts) {
    const existing = next.accounts.find(
      (a) => a.id === acc.id || a.name.toLowerCase() === acc.name.toLowerCase(),
    );
    if (existing) accIdMap.set(acc.id, existing.id);
    else { next.accounts.push(acc); accIdMap.set(acc.id, acc.id); addedAccounts++; }
  }
  const catIdMap = new Map<string, string>();
  let addedCategories = 0;
  for (const cat of parsed.categories) {
    const existing = next.categories.find(
      (c) => c.id === cat.id
        || (c.kind === cat.kind && c.name.toLowerCase() === cat.name.toLowerCase()),
    );
    if (existing) catIdMap.set(cat.id, existing.id);
    else {
      next.categories.push({
        ...cat,
        order: next.categories.filter((c) => c.kind === cat.kind).length,
      });
      catIdMap.set(cat.id, cat.id);
      addedCategories++;
    }
  }
  const remapTx = (t: Tx): Tx => ({
    ...t,
    accountId: accIdMap.get(t.accountId) ?? t.accountId,
    toAccountId: t.toAccountId ? accIdMap.get(t.toAccountId) ?? t.toAccountId : undefined,
    categoryId: t.categoryId ? catIdMap.get(t.categoryId) ?? t.categoryId : undefined,
  });
  const existingTxIds = new Set(next.transactions.map((t) => t.id));
  let addedTx = 0;
  let skippedTx = 0;
  for (const t of parsed.transactions) {
    if (existingTxIds.has(t.id)) { skippedTx++; continue; }
    next.transactions.push(remapTx(t));
    existingTxIds.add(t.id);
    addedTx++;
  }
  for (const b of parsed.budgets) {
    const categoryId = catIdMap.get(b.categoryId) ?? b.categoryId;
    if (!next.budgets.some((x) => x.categoryId === categoryId)) {
      next.budgets.push({ ...b, categoryId });
    }
  }
  for (const l of parsed.liabilities) {
    if (!next.liabilities.some((x) => x.id === l.id)) next.liabilities.push(l);
  }
  for (const d of parsed.debts) {
    if (!next.debts.some((x) => x.id === d.id)) next.debts.push(d);
  }
  for (const r of parsed.recurring) {
    if (!next.recurring.some((x) => x.id === r.id)) {
      next.recurring.push({
        ...r,
        accountId: accIdMap.get(r.accountId) ?? r.accountId,
        categoryId: r.categoryId ? catIdMap.get(r.categoryId) ?? r.categoryId : undefined,
      });
    }
  }
  next.sample = false;
  return { state: next, addedTx, skippedTx, addedAccounts, addedCategories };
}

// ---------- Klien Sheets API ----------

export class SheetsApi {
  private token: string;
  constructor(token: string) { this.token = token; }

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      if (res.status === 403 || res.status === 404) {
        throw new Error(
          'Spreadsheet itu tidak bisa diakses Notia. Dengan izin drive.file, '
          + 'Notia hanya bisa membuka spreadsheet yang dibuat oleh Notia sendiri '
          + '(atau yang pernah dibuka lewat pemilih file Google). Spreadsheet lama '
          + 'buatan manual tidak bisa dipakai lewat tempel link — buat spreadsheet '
          + 'baru dari tombol "Aktifkan & Buat Spreadsheet" di Drive akun ini.',
        );
      }
      throw new Error(`Google Sheets API ${res.status}: ${body.slice(0, 200)}`);
    }
    return res.json() as Promise<T>;
  }

  async createSpreadsheet(title: string): Promise<{ id: string; title: string }> {
    // Dibuat lewat Drive API agar file tercatat sebagai buatan aplikasi,
    // sehingga izin drive.file mengizinkan Sheets API mengisinya.
    const res = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: title,
        mimeType: 'application/vnd.google-apps.spreadsheet',
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Google Drive API ${res.status}: ${body.slice(0, 200)}`);
    }
    const created = await res.json() as { id: string; name: string };
    await this.ensureSheets(created.id);
    return { id: created.id, title: created.name };
  }

  async getSpreadsheet(id: string): Promise<{ title: string; sheetTitles: string[] }> {
    const data = await this.call<{
      properties: { title: string };
      sheets: { properties: { title: string } }[];
    }>(`/${id}?fields=properties.title,sheets.properties.title`);
    return {
      title: data.properties.title,
      sheetTitles: data.sheets.map((s) => s.properties.title),
    };
  }

  async ensureSheets(id: string): Promise<void> {
    const { sheetTitles } = await this.getSpreadsheet(id);
    const missing = SHEET_NAMES.filter((n) => !sheetTitles.includes(n));
    if (!missing.length) return;
    const requests: unknown[] = [];
    let toAdd = [...missing];
    // Spreadsheet baru dari Drive API berisi satu worksheet bawaan "Sheet1";
    // pakai ulang sebagai worksheet Notia pertama agar tidak ada sisa kosong.
    if (sheetTitles.includes('Sheet1')) {
      const meta = await this.call<{ sheets: { properties: { sheetId: number; title: string } }[] }>(
        `/${id}?fields=sheets.properties(sheetId,title)`,
      );
      const sheet1 = meta.sheets.find((sh) => sh.properties.title === 'Sheet1');
      if (sheet1) {
        requests.push({
          updateSheetProperties: {
            properties: { sheetId: sheet1.properties.sheetId, title: toAdd[0] },
            fields: 'title',
          },
        });
        toAdd = toAdd.slice(1);
      }
    }
    requests.push(...toAdd.map((title) => ({ addSheet: { properties: { title } } })));
    await this.call(`/${id}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ requests }),
    });
  }

  /** Tulis ulang worksheet Notia saja; worksheet lain milik user tidak disentuh. */
  async pushAll(id: string, payload: SheetValues): Promise<void> {
    await this.ensureSheets(id);
    for (const name of SHEET_NAMES) {
      const range = encodeURIComponent(`${name}!A1:Z10000`);
      await this.call(`/${id}/values/${range}:clear`, { method: 'POST', body: '{}' });
      await this.call(
        `/${id}/values/${encodeURIComponent(`${name}!A1`)}?valueInputOption=RAW`,
        { method: 'PUT', body: JSON.stringify({ values: payload[name] }) },
      );
    }
  }

  async pullAll(id: string): Promise<SheetValues> {
    const { sheetTitles } = await this.getSpreadsheet(id);
    const result: SheetValues = {};
    for (const name of SHEET_NAMES) {
      if (!sheetTitles.includes(name)) continue;
      const data = await this.call<{ values?: string[][] }>(
        `/${id}/values/${encodeURIComponent(`${name}!A1:Z10000`)}`,
      );
      result[name] = data.values ?? [];
    }
    return result;
  }
}

export const sheetsSummaryLine = (p: ImportPreview) =>
  `${p.counts.transaksi} transaksi (masuk ${rp(p.totalIncome)}, keluar ${rp(p.totalExpense)})`;
