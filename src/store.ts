export type TxType = 'in' | 'out' | 'transfer' | 'saving';
export type AccountType = 'Bank' | 'E-Wallet' | 'Tunai' | 'Tabungan' | 'Investasi';

export interface Account { id: string; name: string; type: AccountType; initial: number }
export interface Category { id: string; name: string; kind: 'in' | 'out'; order: number }
export interface Tx {
  id: string; type: TxType; amount: number; categoryId?: string;
  accountId: string; toAccountId?: string; date: string; note: string;
  /** Timestamp (epoch ms) saat transaksi DICATAT di aplikasi. Urutan
   *  Riwayat/Transaksi Terbaru memakai ini (terbaru di atas), bukan
   *  tanggal transaksi — tanggal masa depan karena salah ketik tidak
   *  menguasai urutan teratas. Data lama tanpa createdAt diberi nilai
   *  turunan saat normalisasi (lihat normalizeImportedState). */
  createdAt?: number;
  /** Lampiran hasil scan nota (foto data URL + rincian terbaca). */
  receipt?: {
    image: string; merchant?: string; payment?: string;
    items?: { name: string; amount: number }[];
  };
}

/** Konfigurasi sinkron Google Sheets per akun Google (per email).
 *  Token akses TIDAK pernah disimpan di sini maupun di backup JSON. */
export interface SheetsAccountConfig {
  email: string;
  spreadsheetId?: string;
  spreadsheetTitle?: string;
  enabled: boolean;
  lastSyncAt?: string;
  lastStatus?: 'success' | 'error';
  lastError?: string;
}
export interface SheetsConfig {
  /** Web Client ID OAuth TIDAK disimpan di data pengguna: nilainya ditanam
   *  saat build dari VITE_GOOGLE_WEB_CLIENT_ID (lihat src/config.ts). */
  currentEmail?: string;
  accounts: Record<string, SheetsAccountConfig>;
}
export interface Budget { id: string; categoryId: string; amount: number }
export interface Liability { id: string; name: string; total: number; paid: number; dueDate: string }
export interface Debt { id: string; name: string; kind: 'hutang' | 'piutang'; total: number; paid: number; dueDate: string }
export interface Recurring {
  id: string; name: string; type: 'in' | 'out'; amount: number;
  categoryId?: string; accountId: string; freq: 'harian' | 'mingguan' | 'bulanan'; nextDate: string;
}
export interface NotiaState {
  accounts: Account[]; categories: Category[]; transactions: Tx[];
  budgets: Budget[]; liabilities: Liability[]; debts: Debt[]; recurring: Recurring[];
  dark: boolean; readNotifs: string[]; sample: boolean;
  sheets: SheetsConfig;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const rp = (n: number) =>
  (n < 0 ? '-Rp ' : 'Rp ') + Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
export const fmtDate = (iso: string) => {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};
export const parseAmount = (s: string) => Number(s.replace(/[^\d]/g, '')) || 0;
export const formatInput = (n: number) => (n ? n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '');

const outCats = ['Makan & Minum', 'Transportasi', 'Belanja', 'Tagihan', 'Kesehatan', 'Hiburan', 'Pendidikan', 'Tempat Tinggal', 'Lainnya'];
const inCats = ['Gaji', 'Hasil Usaha', 'Bonus', 'Investasi', 'Hadiah', 'Lainnya'];

export function defaultState(): NotiaState {
  return {
    accounts: [],
    categories: [
      ...outCats.map((name, i) => ({ id: uid() + 'o' + i, name, kind: 'out' as const, order: i })),
      ...inCats.map((name, i) => ({ id: uid() + 'i' + i, name, kind: 'in' as const, order: i })),
    ],
    transactions: [], budgets: [], liabilities: [], debts: [], recurring: [],
    dark: false, readNotifs: [], sample: false,
    sheets: { accounts: {} },
  };
}

export function sampleState(base: NotiaState): NotiaState {
  const now = new Date();
  const iso = (day: number) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(Math.min(day, 28)).padStart(2, '0')}`;
  const gaji: Account = { id: uid(), name: 'Gaji (Contoh)', type: 'Bank', initial: 5000000 };
  const bsi: Account = { id: uid(), name: 'BSI (Contoh)', type: 'Bank', initial: 350000 };
  const tunai: Account = { id: uid(), name: 'Tunai (Contoh)', type: 'Tunai', initial: 200000 };
  const tab: Account = { id: uid(), name: 'Tabungan (Contoh)', type: 'Tabungan', initial: 1000000 };
  const cat = (kind: 'in' | 'out', name: string) => base.categories.find((c) => c.kind === kind && c.name === name)?.id;
  const baseCreated = Date.now() - 4000;
  const txs: Tx[] = [
    { id: uid(), type: 'in', amount: 345000, categoryId: cat('in', 'Hasil Usaha'), accountId: bsi.id, date: iso(1), note: 'Hasil Usaha (Contoh)', createdAt: baseCreated + 0 },
    { id: uid(), type: 'out', amount: 85000, categoryId: cat('out', 'Belanja'), accountId: gaji.id, date: iso(2), note: 'Belanja mingguan (Contoh)', createdAt: baseCreated + 1000 },
    { id: uid(), type: 'out', amount: 45000, categoryId: cat('out', 'Makan & Minum'), accountId: tunai.id, date: iso(3), note: 'Makan siang (Contoh)', createdAt: baseCreated + 2000 },
    { id: uid(), type: 'saving', amount: 500000, accountId: gaji.id, toAccountId: tab.id, date: iso(4), note: 'Nabung rutin (Contoh)', createdAt: baseCreated + 3000 },
  ];
  const belanja = cat('out', 'Belanja');
  return {
    ...base, sample: true,
    accounts: [gaji, bsi, tunai, tab], transactions: txs,
    budgets: belanja ? [{ id: uid(), categoryId: belanja, amount: 100000 }] : [],
    liabilities: [{ id: uid(), name: 'Cicilan Motor (Contoh)', total: 12000000, paid: 4000000, dueDate: iso(25) }],
  };
}

export function accountBalance(state: NotiaState, accountId: string): number {
  const acc = state.accounts.find((a) => a.id === accountId);
  if (!acc) return 0;
  let bal = acc.initial;
  for (const t of state.transactions) {
    if (t.type === 'in' && t.accountId === accountId) bal += t.amount;
    else if (t.type === 'out' && t.accountId === accountId) bal -= t.amount;
    else if ((t.type === 'transfer' || t.type === 'saving')) {
      if (t.accountId === accountId) bal -= t.amount;
      if (t.toAccountId === accountId) bal += t.amount;
    }
  }
  return bal;
}

export const inMonth = (iso: string, ref = new Date()) => {
  const [y, m] = iso.split('-').map(Number);
  return y === ref.getFullYear() && m === ref.getMonth() + 1;
};

export function monthTotals(state: NotiaState, ref = new Date()) {
  let income = 0, expense = 0;
  for (const t of state.transactions) {
    if (!inMonth(t.date, ref)) continue;
    if (t.type === 'in') income += t.amount;
    if (t.type === 'out') expense += t.amount;
  }
  return { income, expense, net: income - expense };
}

export function budgetUsed(state: NotiaState, categoryId: string): number {
  return state.transactions
    .filter((t) => t.type === 'out' && t.categoryId === categoryId && inMonth(t.date))
    .reduce((s, t) => s + t.amount, 0);
}

const validCreatedAt = (v: unknown): number | undefined => {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n;
    const parsed = Date.parse(v);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
};

/**
 * Urutkan transaksi: paling baru DICATAT paling atas (createdAt menurun).
 * Transaksi tanpa createdAt (belum ternormalisasi) dianggap lebih lama
 * dari yang punya; di antara sesama tanpa createdAt, cadangan urutannya
 * tanggal transaksi menurun lalu urutan penyimpanan (belakangan = baru).
 */
export function sortTxNewestFirst(txs: Tx[]): Tx[] {
  return txs
    .map((t, i) => ({ t, i }))
    .sort((a, b) => {
      const ca = validCreatedAt(a.t.createdAt);
      const cb = validCreatedAt(b.t.createdAt);
      if (ca !== undefined && cb !== undefined && ca !== cb) return cb - ca;
      if (ca !== undefined && cb === undefined) return -1;
      if (ca === undefined && cb !== undefined) return 1;
      if (ca === undefined && cb === undefined && a.t.date !== b.t.date) {
        return b.t.date.localeCompare(a.t.date);
      }
      return b.i - a.i;
    })
    .map(({ t }) => t);
}

// ---------- Normalisasi impor backup (format APK & Notia Space/web) ----------
// Backup dari Notia Space memakai skema berbeda dari APK:
//   accounts   { kind: 'bank'|'ewallet'|..., initialBalance }
//   categories { type: 'income'|'expense', sortOrder }
//   transactions { type: 'income'|'expense'|..., category: '<nama>', title }
//   budgets    { category: '<nama>' }, googleSheets, notificationReads
// sedangkan APK memakai type/initial, kind/order, categoryId, note.
// normalizeImportedState memetakan keduanya ke skema APK dan memvalidasi
// semua angka (invalid -> 0) agar tidak ada NaN yang lolos ke state.
type Raw = Record<string, unknown>;
const asRaw = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const asArr = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').map(asRaw) : []);
const asStr = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');

/** Angka aman: number finite apa adanya; string format Indonesia
 *  ("Rp1.000.000", "1.000.000,50", "1000000") diurai; selain itu 0. */
export function safeNum(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v !== 'string') return 0;
  let s = v.trim().replace(/rp/i, '').replace(/[\s_]/g, '');
  if (!s) return 0;
  const neg = s.startsWith('-');
  s = s.replace(/[^0-9.,]/g, '');
  if (!s) return 0;
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',')) s = s.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : 0;
}

const safeDate = (v: unknown): string => {
  const s = asStr(v).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return todayISO();
};

function mapAccountType(v: unknown): AccountType {
  const s = asStr(v).trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (s === 'ewallet' || s === 'wallet' || s === 'dompetdigital') return 'E-Wallet';
  if (s === 'cash' || s === 'tunai' || s === 'dompet') return 'Tunai';
  if (s === 'saving' || s === 'savings' || s === 'tabungan') return 'Tabungan';
  if (s === 'investment' || s === 'investasi') return 'Investasi';
  return 'Bank'; // 'bank' dan nilai tak dikenal
}

const mapKind = (v: unknown): 'in' | 'out' =>
  ['in', 'income', 'pemasukan'].includes(asStr(v).trim().toLowerCase()) ? 'in' : 'out';

function mapTxType(v: unknown): TxType {
  const s = asStr(v).trim().toLowerCase();
  if (s === 'in' || s === 'income' || s === 'pemasukan') return 'in';
  if (s === 'transfer') return 'transfer';
  if (s === 'saving' || s === 'savings' || s === 'tabungan') return 'saving';
  return 'out'; // 'out' | 'expense' | 'pengeluaran' | tak dikenal
}

function normalizeSheetsConfig(v: unknown): SheetsConfig {
  const raw = asRaw(v);
  const accounts: Record<string, SheetsAccountConfig> = {};
  for (const [key, val] of Object.entries(asRaw(raw.accounts))) {
    const a = asRaw(val);
    const email = (asStr(a.email) || key).trim().toLowerCase();
    if (!email) continue;
    accounts[email] = {
      email,
      spreadsheetId: asStr(a.spreadsheetId) || undefined,
      spreadsheetTitle: asStr(a.spreadsheetTitle) || undefined,
      enabled: a.enabled === true,
      lastSyncAt: asStr(a.lastSyncAt) || undefined,
      lastStatus: a.lastStatus === 'success' || a.lastStatus === 'error' ? a.lastStatus : undefined,
      lastError: asStr(a.lastError) || undefined,
    };
  }
  const currentEmail = asStr(raw.currentEmail).trim().toLowerCase();
  return { currentEmail: currentEmail || undefined, accounts };
}

/**
 * Ubah JSON backup format apa pun (APK sendiri atau Notia Space/web)
 * menjadi NotiaState yang valid. Mengembalikan null bila struktur dasarnya
 * bukan backup Notia. Konfigurasi googleSheets dari Space TIDAK dibawa;
 * hanya konfigurasi sinkron format APK (per email, tanpa token) yang
 * dipertahankan — pemanggil impor sebaiknya menimpanya dengan konfigurasi
 * perangkat saat ini.
 */
export function normalizeImportedState(input: unknown): NotiaState | null {
  const raw = asRaw(input);
  if (!Array.isArray(raw.accounts) || !Array.isArray(raw.transactions)) return null;
  const base = defaultState();

  const usedIds = new Set<string>();
  const idOf = (v: unknown): string => {
    let id = asStr(v).trim();
    if (!id || usedIds.has(id)) id = uid();
    usedIds.add(id);
    return id;
  };

  const accounts: Account[] = asArr(raw.accounts).map((a) => ({
    id: idOf(a.id),
    name: asStr(a.name).trim() || 'Akun',
    type: mapAccountType(a.type ?? a.kind),
    initial: safeNum(a.initial ?? a.initialBalance ?? a.balance ?? a.saldoAwal),
  }));
  const accountIds = new Set(accounts.map((a) => a.id));
  const accountIdOf = (v: unknown): string => {
    const id = asStr(v).trim();
    return accountIds.has(id) ? id : (accounts[0]?.id ?? '');
  };

  const rawCats = asArr(raw.categories);
  const categories: Category[] = (rawCats.length ? rawCats : (base.categories as unknown as Raw[])).map((c, i) => ({
    id: idOf(c.id),
    name: asStr(c.name).trim() || 'Lainnya',
    kind: mapKind(c.kind ?? c.type),
    order: Number.isFinite(safeNum(c.order ?? c.sortOrder)) && (c.order ?? c.sortOrder) !== undefined
      ? safeNum(c.order ?? c.sortOrder) : i,
  }));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  /** Cari kategori dari categoryId (APK) atau nama kategori (Space);
   *  bila nama tidak ketemu, buat kategori baru sesuai jenis transaksi. */
  const resolveCategory = (idVal: unknown, nameVal: unknown, kind: 'in' | 'out'): string | undefined => {
    const byId = categoryById.get(asStr(idVal).trim());
    if (byId) return byId.id;
    const name = asStr(nameVal).trim();
    if (!name) return undefined;
    const lower = name.toLowerCase();
    const found = categories.find((c) => c.kind === kind && c.name.toLowerCase() === lower)
      ?? categories.find((c) => c.name.toLowerCase() === lower);
    if (found) return found.id;
    const created: Category = {
      id: idOf(undefined), name, kind,
      order: categories.filter((c) => c.kind === kind).length,
    };
    categories.push(created);
    categoryById.set(created.id, created);
    return created.id;
  };

  const rawTxs = asArr(raw.transactions);
  // Data lama belum punya createdAt: urutan penyimpanan adalah proksi
  // terbaik urutan pencatatan (transaksi baru selalu di-push ke akhir),
  // jadi beri timestamp turunan berurutan mengikuti urutan array —
  // data lama tidak teracak dan tanggal masa depan tidak naik ke atas.
  // Bila sebagian sudah punya createdAt, yang lama ditaruh sebelum yang
  // paling awal di antaranya agar tidak melompati transaksi yang benar
  // baru dicatat.
  const knownCreated = rawTxs
    .map((t) => validCreatedAt(t.createdAt ?? t.created_at))
    .filter((v): v is number => v !== undefined);
  const legacyCeiling = knownCreated.length ? Math.min(...knownCreated) : Date.now();
  const transactions: Tx[] = rawTxs.map((t, i) => {
    const type = mapTxType(t.type);
    const title = asStr(t.title).trim();
    const note = asStr(t.note).trim();
    const mergedNote = title && note && title !== note ? `${title} — ${note}` : (note || title);
    const toId = asStr(t.toAccountId ?? t.toAccount ?? t.destinationAccountId).trim();
    const receiptRaw = asRaw(t.receipt);
    const receiptUrl = asStr(t.receiptUrl).trim();
    const receipt = asStr(receiptRaw.image)
      ? {
          image: asStr(receiptRaw.image),
          merchant: asStr(receiptRaw.merchant) || undefined,
          payment: asStr(receiptRaw.payment) || undefined,
          items: Array.isArray(receiptRaw.items)
            ? asArr(receiptRaw.items).map((it) => ({ name: asStr(it.name), amount: safeNum(it.amount) }))
            : undefined,
        }
      : receiptUrl ? { image: receiptUrl } : undefined;
    return {
      id: idOf(t.id),
      type,
      amount: Math.abs(safeNum(t.amount ?? t.nominal)),
      categoryId: type === 'in' || type === 'out'
        ? resolveCategory(t.categoryId, t.category ?? t.categoryName, type)
        : undefined,
      accountId: accountIdOf(t.accountId ?? t.account),
      toAccountId: accountIds.has(toId) ? toId : undefined,
      date: safeDate(t.date ?? t.tanggal),
      createdAt: validCreatedAt(t.createdAt ?? t.created_at)
        ?? legacyCeiling - (rawTxs.length - i) * 1000,
      note: mergedNote,
      receipt,
    };
  });

  const budgets: Budget[] = asArr(raw.budgets)
    .map((b) => ({
      id: idOf(b.id),
      categoryId: resolveCategory(b.categoryId, b.category ?? b.categoryName, 'out') ?? '',
      amount: Math.abs(safeNum(b.amount ?? b.limit ?? b.nominal)),
    }))
    .filter((b) => b.categoryId);

  const liabilities: Liability[] = asArr(raw.liabilities).map((l) => ({
    id: idOf(l.id),
    name: (asStr(l.name) || asStr(l.title)).trim() || 'Cicilan',
    total: Math.abs(safeNum(l.total ?? l.totalAmount ?? l.amount ?? l.principal)),
    paid: Math.abs(safeNum(l.paid ?? l.paidAmount)),
    dueDate: safeDate(l.dueDate ?? l.nextDueDate ?? l.due),
  }));

  const debts: Debt[] = asArr(raw.debts).map((d) => {
    const k = asStr(d.kind ?? d.type ?? d.direction).trim().toLowerCase();
    return {
      id: idOf(d.id),
      name: (asStr(d.name) || asStr(d.title) || asStr(d.person)).trim() || 'Hutang/Piutang',
      kind: (k === 'piutang' || k === 'receivable' || k === 'lent' ? 'piutang' : 'hutang') as Debt['kind'],
      total: Math.abs(safeNum(d.total ?? d.totalAmount ?? d.amount)),
      paid: Math.abs(safeNum(d.paid ?? d.paidAmount)),
      dueDate: safeDate(d.dueDate ?? d.nextDueDate ?? d.due),
    };
  });

  const recurring: Recurring[] = asArr(raw.recurring).map((r) => {
    const type = mapKind(r.type ?? r.kind);
    const f = asStr(r.freq ?? r.frequency).trim().toLowerCase();
    return {
      id: idOf(r.id),
      name: (asStr(r.name) || asStr(r.title)).trim() || 'Berulang',
      type,
      amount: Math.abs(safeNum(r.amount ?? r.nominal)),
      categoryId: resolveCategory(r.categoryId, r.category ?? r.categoryName, type),
      accountId: accountIdOf(r.accountId ?? r.account),
      freq: (f === 'harian' || f === 'daily' ? 'harian'
        : f === 'mingguan' || f === 'weekly' ? 'mingguan' : 'bulanan') as Recurring['freq'],
      nextDate: safeDate(r.nextDate ?? r.nextDueDate ?? r.startDate ?? r.date),
    };
  });

  const readRaw = raw.readNotifs ?? raw.notificationReads;
  const readNotifs = Array.isArray(readRaw)
    ? readRaw.map(asStr).filter(Boolean)
    : Object.entries(asRaw(readRaw)).filter(([, v]) => v).map(([k]) => k);

  return {
    accounts, categories, transactions, budgets, liabilities, debts, recurring,
    dark: raw.dark === true,
    readNotifs,
    sample: raw.sample === true,
    // googleSheets (Space) sengaja tidak dibawa; hanya format APK yang lolos.
    sheets: normalizeSheetsConfig(raw.sheets),
  };
}

const KEY = 'notia-v1';
export function loadState(): NotiaState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      // Normalisasi juga saat memuat: state lama yang terlanjur berisi
      // format Space / angka rusak ikut terperbaiki, bukan NaN selamanya.
      const normalized = normalizeImportedState(JSON.parse(raw));
      if (normalized) return normalized;
    }
  } catch { /* abaikan */ }
  return defaultState();
}
export function saveState(s: NotiaState) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* abaikan */ }
}
