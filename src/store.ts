export type TxType = 'in' | 'out' | 'transfer' | 'saving';
export type AccountType = 'Bank' | 'E-Wallet' | 'Tunai' | 'Tabungan' | 'Investasi';

export interface Account { id: string; name: string; type: AccountType; initial: number }
export interface Category { id: string; name: string; kind: 'in' | 'out'; order: number }
export interface Tx {
  id: string; type: TxType; amount: number; categoryId?: string;
  accountId: string; toAccountId?: string; date: string; note: string;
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
  const txs: Tx[] = [
    { id: uid(), type: 'in', amount: 345000, categoryId: cat('in', 'Hasil Usaha'), accountId: bsi.id, date: iso(1), note: 'Hasil Usaha (Contoh)' },
    { id: uid(), type: 'out', amount: 85000, categoryId: cat('out', 'Belanja'), accountId: gaji.id, date: iso(2), note: 'Belanja mingguan (Contoh)' },
    { id: uid(), type: 'out', amount: 45000, categoryId: cat('out', 'Makan & Minum'), accountId: tunai.id, date: iso(3), note: 'Makan siang (Contoh)' },
    { id: uid(), type: 'saving', amount: 500000, accountId: gaji.id, toAccountId: tab.id, date: iso(4), note: 'Nabung rutin (Contoh)' },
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

const KEY = 'notia-v1';
export function loadState(): NotiaState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as NotiaState;
      if (parsed && Array.isArray(parsed.accounts) && Array.isArray(parsed.categories)) return { ...defaultState(), ...parsed };
    }
  } catch { /* abaikan */ }
  return defaultState();
}
export function saveState(s: NotiaState) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* abaikan */ }
}
