import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  AlertCircle, AlertTriangle, ArrowDown, ArrowLeft, ArrowLeftRight, ArrowUp,
  BarChart3, Bell, CalendarClock, CheckCircle2, ChevronDown, ChevronRight, ChevronUp,
  Banknote, Eye, EyeOff, FileText, HandCoins, History as HistoryIcon, Home, Info, Landmark, Moon, MoreHorizontal,
  Copy, FileDown, Pencil, PiggyBank, Plus, ReceiptText, ScanLine, Settings as SettingsIcon, Sheet, Sun, Tag, Target, Trash2, TrendingUp,
  Wallet, X,
} from 'lucide-react';
import {
  accountBalance, budgetUsed, defaultState, fmtDate, formatInput, inMonth, loadState,
  monthTotals, normalizeImportedState, parseAmount, rp, sampleState, saveState, sortTxNewestFirst, todayISO, uid,
} from './store';
import type {
  Account, AccountType, Budget, Category, Debt, Liability, NotiaState, Recurring, Tx, TxType,
} from './store';
import { NotiaLogo, Wordmark } from './logo';
import ScanSheet from './ScanSheet';
import type { ScanResult } from './ScanSheet';
import SheetsPage from './SheetsPage';
import {
  buildSheetsPayload, getAccountConfig, SheetsApi, shouldAutoReconnect, withAccountConfig,
} from './sheets';
import { googleLoginConfigured } from './config';
import { reconnectGoogle } from './googleAuth';
import {
  chartBuckets, inRange, isoOf, periodLabel, periodRange, PERIODS, PERIOD_LABEL,
  totalsInRange,
} from './period';
import type { DateRange, Period } from './period';
import {
  buildReport, buildReportPdf, buildReportXlsx, presetRange, REPORT_PRESETS,
  reportFileName, validateRange,
} from './report';
import type { ReportPdfAssets, ReportPreset } from './report';

type View = 'home' | 'stats' | 'accounts' | 'more' | 'history' | 'budgets' | 'liabilities' | 'debts' | 'recurring' | 'categories' | 'settings' | 'sheets' | 'report';
type Modal =
  | { kind: 'tx'; editId?: string; preset?: TxType; scan?: ScanResult }
  | { kind: 'account'; editId?: string }
  | { kind: 'budget'; editId?: string }
  | { kind: 'liability'; editId?: string }
  | { kind: 'debt'; editId?: string }
  | { kind: 'recurring'; editId?: string }
  | null;

const TX_LABEL: Record<TxType, string> = { in: 'Pemasukan', out: 'Pengeluaran', transfer: 'Transfer', saving: 'Tabungan' };
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
// Palet kategorikal donut: variatif & kontras antar segmen berurutan, harmonis dgn Sky Blue.
const PALETTE = ['#1E88E5', '#FF7043', '#26A69A', '#AB47BC', '#EF5350', '#66BB6A',
  '#FFA726', '#5C6BC0', '#EC407A', '#8D6E63', '#26C6DA', '#9CCC65'];

async function saveFile(name: string, content: string, mime: string) {
  if (Capacitor.isNativePlatform()) {
    const res = await Filesystem.writeFile({ path: name, data: content, directory: Directory.Documents, encoding: Encoding.UTF8 });
    await Share.share({ title: name, files: [res.uri] });
    return;
  }
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const bytesToBase64 = (bytes: Uint8Array): string => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

async function saveFileBinary(name: string, bytes: Uint8Array, mime: string) {
  if (Capacitor.isNativePlatform()) {
    // Tanpa encoding = data base64: cara Filesystem menyimpan file biner.
    const res = await Filesystem.writeFile({ path: name, data: bytesToBase64(bytes), directory: Directory.Documents });
    await Share.share({ title: name, files: [res.uri] });
    return;
  }
  const url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

interface Notif { id: string; level: 'danger' | 'warn' | 'info'; title: string; desc: string; view: View }

function computeNotifs(s: NotiaState): Notif[] {
  const list: Notif[] = [];
  const now = new Date();
  for (const b of s.budgets) {
    if (!b.amount) continue;
    const used = budgetUsed(s, b.categoryId);
    const pct = Math.round((used / b.amount) * 100);
    const name = s.categories.find((c) => c.id === b.categoryId)?.name ?? 'Kategori';
    if (pct >= 100) list.push({ id: `budget-${b.id}-100`, level: 'danger', title: `Anggaran ${name} melebihi batas`, desc: `Terpakai ${rp(used)} dari ${rp(b.amount)} (${pct}%).`, view: 'budgets' });
    else if (pct >= 90) list.push({ id: `budget-${b.id}-90`, level: 'warn', title: `Anggaran ${name} hampir habis`, desc: `Terpakai ${rp(used)} dari ${rp(b.amount)} (${pct}%), sisa ${rp(b.amount - used)}.`, view: 'budgets' });
    else if (pct >= 80) list.push({ id: `budget-${b.id}-80`, level: 'warn', title: `Anggaran ${name} mendekati batas`, desc: `Terpakai ${rp(used)} dari ${rp(b.amount)} (${pct}%), sisa ${rp(b.amount - used)}.`, view: 'budgets' });
  }
  const mt = monthTotals(s);
  if (mt.expense > mt.income && mt.expense > 0)
    list.push({ id: `negcf-${now.getFullYear()}-${now.getMonth()}`, level: 'danger', title: 'Pengeluaran bulan ini melebihi pemasukan', desc: `Keluar ${rp(mt.expense)}, masuk ${rp(mt.income)}, selisih ${rp(mt.net)}.`, view: 'stats' });
  const daysUntil = (iso: string) => Math.ceil((new Date(iso + 'T00:00:00').getTime() - new Date(todayISO() + 'T00:00:00').getTime()) / 86400000);
  for (const l of s.liabilities) {
    const sisa = l.total - l.paid; const d = daysUntil(l.dueDate);
    if (sisa > 0 && d <= 7) list.push({ id: `liab-${l.id}-${l.dueDate}`, level: d < 0 ? 'danger' : 'warn', title: d < 0 ? `Cicilan ${l.name} sudah lewat jatuh tempo` : `Cicilan ${l.name} jatuh tempo ${d === 0 ? 'hari ini' : `${d} hari lagi`}`, desc: `Sisa ${rp(sisa)}, jatuh tempo ${fmtDate(l.dueDate)}.`, view: 'liabilities' });
  }
  for (const db of s.debts) {
    const sisa = db.total - db.paid; const d = daysUntil(db.dueDate);
    if (sisa > 0 && d <= 7) list.push({ id: `debt-${db.id}-${db.dueDate}`, level: d < 0 ? 'danger' : 'warn', title: `${db.kind === 'hutang' ? 'Hutang' : 'Piutang'} ${db.name} ${d < 0 ? 'sudah lewat jatuh tempo' : `jatuh tempo ${d === 0 ? 'hari ini' : `${d} hari lagi`}`}`, desc: `Sisa ${rp(sisa)}, jatuh tempo ${fmtDate(db.dueDate)}.`, view: 'debts' });
  }
  for (const r of s.recurring) {
    const d = daysUntil(r.nextDate);
    if (d <= 3) list.push({ id: `rec-${r.id}-${r.nextDate}`, level: d < 0 ? 'danger' : 'info', title: d < 0 ? `Jadwal ${r.name} terlewat` : `Jadwal ${r.name} ${d === 0 ? 'hari ini' : `${d} hari lagi`}`, desc: `${TX_LABEL[r.type]} ${rp(r.amount)}, jadwal ${fmtDate(r.nextDate)}.`, view: 'recurring' });
  }
  for (const a of s.accounts) {
    const bal = accountBalance(s, a.id);
    if (bal < 0) list.push({ id: `negacc-${a.id}`, level: 'danger', title: `Saldo ${a.name} negatif`, desc: `Saldo saat ini ${rp(bal)}.`, view: 'accounts' });
  }
  const order = { danger: 0, warn: 1, info: 2 };
  return list.sort((a, b) => order[a.level] - order[b.level]);
}


// Kunci scroll halaman belakang saat panel notifikasi/sheet/modal terbuka:
// body difixed pada posisi scroll saat ini, hanya isi sheet yang bisa
// di-scroll; posisi semula dikembalikan saat panel ditutup.
function useScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return;
    const y = window.scrollY;
    const body = document.body;
    const html = document.documentElement;
    const prev = {
      position: body.style.position, top: body.style.top, left: body.style.left,
      right: body.style.right, width: body.style.width,
      bodyOverflow: body.style.overflow, htmlOverflow: html.style.overflow,
    };
    body.style.position = 'fixed';
    body.style.top = `-${y}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    html.style.overflow = 'hidden';
    return () => {
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.left = prev.left;
      body.style.right = prev.right;
      body.style.width = prev.width;
      body.style.overflow = prev.bodyOverflow;
      html.style.overflow = prev.htmlOverflow;
      window.scrollTo(0, y);
    };
  }, [locked]);
}

export default function App() {
  const [state, setState] = useState<NotiaState>(loadState);
  const [view, setView] = useState<View>('home');
  const [modal, setModal] = useState<Modal>(null);
  const [showNotif, setShowNotif] = useState(false);
  const [hideSaldo, setHideSaldo] = useState(false);
  const [period, setPeriod] = useState<Period>('bulanan');
  const [customRange, setCustomRange] = useState<DateRange>(() => {
    const ref = new Date();
    return { from: isoOf(new Date(ref.getFullYear(), ref.getMonth(), 1)), to: isoOf(ref) };
  });
  const [toast, setToast] = useState('');
  const [showScan, setShowScan] = useState(false);
  const [sheetsToken, setSheetsToken] = useState<string | null>(null);
  const [sheetsConn, setSheetsConn] = useState<'idle' | 'reconnecting' | 'failed'>('idle');
  const [sheetsConnError, setSheetsConnError] = useState('');
  const reconnectTried = useRef(false);
  const lastSyncedHash = useRef('');

  useScrollLock(showNotif || modal !== null || showScan);
  useEffect(() => { saveState(state); }, [state]);
  useEffect(() => { document.documentElement.dataset.theme = state.dark ? 'dark' : 'light'; }, [state.dark]);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    void (async () => {
      try {
        await StatusBar.setOverlaysWebView({ overlay: false });
        await StatusBar.setBackgroundColor({ color: state.dark ? '#041C33' : '#EEF7FF' });
        await StatusBar.setStyle({ style: state.dark ? Style.Dark : Style.Light });
      } catch { /* status bar tetap aman lewat safe-area CSS */ }
    })();
  }, [state.dark]);
  // Sambungkan ulang Google otomatis saat aplikasi dibuka, bila pengguna
  // belum Keluar (currentEmail tersimpan permanen di perangkat).
  // Senyap total tanpa popup: token akses yang sudah kedaluwarsa karena
  // lama tidak dibuka diganti token baru lewat otorisasi yang sudah
  // pernah disetujui; bila itu mustahil, statusnya "belum tersambung"
  // di halaman Google Sheets dan pengguna menekan tombol Login sendiri.
  // Setelah Keluar currentEmail kosong sehingga tidak menyambung lagi.
  useEffect(() => {
    if (reconnectTried.current) return;
    const email = state.sheets.currentEmail;
    if (!shouldAutoReconnect({
      currentEmail: email,
      configured: googleLoginConfigured,
      nativePlatform: Capacitor.isNativePlatform(),
      hasToken: Boolean(sheetsToken),
    })) return;
    reconnectTried.current = true;
    setSheetsConn('reconnecting');
    setSheetsConnError('');
    reconnectGoogle(email!)
      .then((token) => { setSheetsToken(token); setSheetsConn('idle'); })
      .catch((e: unknown) => {
        setSheetsConn('failed');
        setSheetsConnError(e instanceof Error ? e.message : String(e));
      });
    // Hanya sekali saat aplikasi dibuka; state awal adalah penentunya.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Sinkron otomatis aplikasi -> Sheets setiap data berubah (bila aktif & login).
  // Saat token baru tersambung (termasuk auto-reconnect), efek ini langsung
  // mengirim keadaan data terakhir, jadi perubahan selama token kosong
  // ikut terkirim.
  useEffect(() => {
    const email = state.sheets.currentEmail;
    if (!sheetsToken || !email) return;
    const cfg = getAccountConfig(state, email);
    if (!cfg.enabled || !cfg.spreadsheetId) return;
    const dataHash = JSON.stringify([
      state.accounts, state.categories, state.transactions, state.budgets,
      state.liabilities, state.debts, state.recurring,
    ]);
    if (dataHash === lastSyncedHash.current) return;
    const timer = setTimeout(() => {
      const api = new SheetsApi(sheetsToken);
      api.pushAll(cfg.spreadsheetId!, buildSheetsPayload(state))
        .then(() => {
          // Tandai terkirim hanya setelah berhasil; gagal akan dicoba
          // lagi pada perubahan data / penyambungan berikutnya.
          lastSyncedHash.current = dataHash;
          update((s) => withAccountConfig(s, {
            ...getAccountConfig(s, email), lastSyncAt: new Date().toISOString(),
            lastStatus: 'success', lastError: undefined,
          }));
        })
        .catch((e: unknown) => update((s) => withAccountConfig(s, {
          ...getAccountConfig(s, email), lastSyncAt: new Date().toISOString(),
          lastStatus: 'error', lastError: e instanceof Error ? e.message : String(e),
        })));
    }, 2500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, sheetsToken]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 3200); return () => clearTimeout(t); }, [toast]);

  const update = (fn: (s: NotiaState) => NotiaState) => setState((s) => fn(structuredClone(s)));
  const catName = (id?: string) => state.categories.find((c) => c.id === id)?.name ?? '-';
  const accName = (id?: string) => state.accounts.find((a) => a.id === id)?.name ?? '-';
  const totalSaldo = state.accounts.reduce((sum, a) => sum + accountBalance(state, a.id), 0);
  const mt = monthTotals(state);
  const notifs = useMemo(() => computeNotifs(state), [state]);
  const unread = notifs.filter((n) => !state.readNotifs.includes(n.id)).length;
  const now = new Date();

  const periodTotals = useMemo(
    () => totalsInRange(state.transactions, periodRange(period, new Date(), customRange)),
    [state, period, customRange],
  );

  const totalTabungan = state.accounts
    .filter((a) => a.type === 'Tabungan' || a.type === 'Investasi')
    .reduce((sum, a) => sum + accountBalance(state, a.id), 0);
  const sisaLiabilitas = state.liabilities.reduce((s, l) => s + Math.max(0, l.total - l.paid), 0);
  const sisaAnggaran = state.budgets.reduce((s, b) => s + (b.amount - budgetUsed(state, b.categoryId)), 0);

  const topCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of state.transactions) if (t.type === 'out' && inMonth(t.date) && t.categoryId)
      map.set(t.categoryId, (map.get(t.categoryId) ?? 0) + t.amount);
    const top = [...map.entries()].sort((a, b) => b[1] - a[1])[0];
    return top ? { name: state.categories.find((c) => c.id === top[0])?.name ?? '-', amount: top[1] } : null;
  }, [state]);

  const healthScore = useMemo(() => {
    if (!mt.income && !mt.expense) return 100;
    let score = 100;
    if (mt.expense > mt.income) score -= 35;
    const ratio = mt.income ? mt.net / mt.income : 0;
    if (ratio < 0.1) score -= 15; else if (ratio < 0.2) score -= 7;
    const over = state.budgets.filter((b) => b.amount && budgetUsed(state, b.categoryId) > b.amount).length;
    score -= over * 10;
    if (sisaLiabilitas > totalSaldo && totalSaldo > 0) score -= 10;
    return Math.max(5, Math.min(100, score));
  }, [state, mt, sisaLiabilitas, totalSaldo]);

  const openTx = (preset: TxType) => {
    if (!state.accounts.length) { setToast('Tambahkan akun pertama dulu di menu Akun.'); setView('accounts'); return; }
    setModal({ kind: 'tx', preset });
  };

  const greeting = now.getHours() < 11 ? 'selamat pagi' : now.getHours() < 15 ? 'selamat siang' : now.getHours() < 19 ? 'selamat sore' : 'selamat malam';

  return (
    <div className="app">
      <main className="main">
        {view === 'home' && (
          <>
            <header className="home-head">
              <div className="brand">
                <NotiaLogo size={32} light={state.dark} />
                <div>
                  <Wordmark dark={state.dark} height={21} />
                  <div className="tagline">Catat pemasukan &amp; pengeluaran harian</div>
                </div>
              </div>
              <button className="bell" aria-label="Notifikasi" onClick={() => setShowNotif(true)}>
                <Bell size={24} strokeWidth={2} />
                {unread > 0 && <span className="badge">{unread}</span>}
              </button>
            </header>
            <p className="greeting">Halo, {greeting}{state.sample ? ' · data contoh aktif' : ''}</p>

            <section className="saldo-card">
              <div className="saldo-top">
                <div>
                  <div className="saldo-label">Total Saldo Keseluruhan</div>
                  <div className="saldo-sub">{state.accounts.length} akun aktif • {MONTHS[now.getMonth()]} {now.getFullYear()}</div>
                </div>
                <button className="eye" aria-label="Sembunyikan saldo" onClick={() => setHideSaldo(!hideSaldo)}>
                  {hideSaldo ? <EyeOff size={21} /> : <Eye size={21} />}
                </button>
              </div>
              <div className="saldo-amount">{hideSaldo ? 'Rp •••••••' : rp(totalSaldo)}</div>
              <div className="saldo-io">
                <div><span className="io-label"><ArrowDown size={14} className="io-arrow-in" /> Pemasukan</span><strong>{hideSaldo ? '•••' : rp(mt.income)}</strong></div>
                <div><span className="io-label"><ArrowUp size={14} className="io-arrow-out" /> Pengeluaran</span><strong>{hideSaldo ? '•••' : rp(mt.expense)}</strong></div>
              </div>
            </section>

            {!state.accounts.length && (
              <section className="card empty-guide">
                <h3>Mulai dari akun pertama</h3>
                <p>Tambahkan akun bank, e-wallet, tunai, atau tabungan beserta saldo awalnya, lalu catat transaksi pertamamu.</p>
                <div className="row-gap">
                  <button className="btn primary" onClick={() => setModal({ kind: 'account' })}>+ Tambah Akun</button>
                  <button className="btn ghost" onClick={() => { setState((s) => sampleState(s)); setToast('Data contoh dimuat. Bisa dihapus di Pengaturan.'); }}>Muat Data Contoh</button>
                </div>
              </section>
            )}

            <section className="quick">
              <button onClick={() => openTx('in')}><span className="q-ic in"><ArrowDown size={20} /></span><span className="q-label">Pemasukan</span></button>
              <button onClick={() => openTx('out')}><span className="q-ic out"><ArrowUp size={20} /></span><span className="q-label">Pengeluaran</span></button>
              <button onClick={() => openTx('transfer')}><span className="q-ic tr"><ArrowLeftRight size={20} /></span><span className="q-label">Transfer</span></button>
              <button onClick={() => openTx('saving')}><span className="q-ic sv"><PiggyBank size={20} /></span><span className="q-label">Tabungan</span></button>
            </section>
            <button className="btn primary full big scan-btn" onClick={() => setShowScan(true)}>
              <ScanLine size={20} /><span className="scan-btn-label">Scan Nota — catat otomatis</span>
            </button>

            <section className="card">
              <div className="card-head"><h3>Ringkasan Keuangan</h3><span className="muted">{periodLabel(period, now, customRange)}</span></div>
              <PeriodPicker period={period} setPeriod={setPeriod} customRange={customRange} setCustomRange={setCustomRange} />
              <div className="grid2">
                <div className="stat"><span>Arus Kas Bersih</span><strong className={periodTotals.net < 0 ? 'neg' : 'pos'}>{periodTotals.net >= 0 ? '+' : ''}{rp(periodTotals.net)}</strong></div>
                <div className="stat"><span>Total Tabungan</span><strong>{rp(totalTabungan)}</strong></div>
                <div className="stat"><span>Sisa Liabilitas</span><strong>{rp(sisaLiabilitas)}</strong></div>
                <div className="stat"><span>Sisa Anggaran Bln</span><strong className={sisaAnggaran < 0 ? 'neg' : ''}>{rp(sisaAnggaran)}</strong></div>
              </div>
            </section>

            <section className="card">
              <div className="card-head"><h3>Pemasukan vs Pengeluaran</h3><button className="link" onClick={() => setView('stats')}>Lihat Statistik</button></div>
              <p className="muted chart-period">{PERIOD_LABEL[period]} · {periodLabel(period, now, customRange)}</p>
              <PeriodChart state={state} period={period} customRange={customRange} />
            </section>

            <section className="card">
              <div className="card-head"><h3 className="h3-ic"><TrendingUp size={19} /> Wawasan Keuangan</h3><span className="score">{healthScore}/100 • {healthScore >= 80 ? 'Sangat Sehat' : healthScore >= 60 ? 'Sehat' : healthScore >= 40 ? 'Perlu Perhatian' : 'Kritis'}</span></div>
              <div className="score-bar"><div style={{ width: `${healthScore}%` }} /></div>
              <dl className="insight">
                <div><dt>Kategori pengeluaran tertinggi</dt><dd>{topCategory ? `${topCategory.name} (${rp(topCategory.amount)})` : '- (Rp 0)'}</dd></div>
                <div><dt>Rasio tabungan periode ({PERIOD_LABEL[period].toLowerCase()})</dt><dd>{periodTotals.income ? `${Math.max(0, Math.round((periodTotals.net / periodTotals.income) * 100))}% dari pemasukan` : '-'}</dd></div>
                <div><dt>Arus kas bulan ini</dt><dd className={mt.net < 0 ? 'neg' : 'pos'}>{mt.net >= 0 ? '+' : ''}{rp(mt.net)}</dd></div>
              </dl>
            </section>

            <section>
              <div className="card-head"><h3>Transaksi Terbaru</h3><button className="link" onClick={() => setView('history')}>Lihat Semua</button></div>
              <TxList txs={sortTxNewestFirst(state.transactions).slice(0, 5)}
                catName={catName} accName={accName} emptyText="Belum ada transaksi. Tap tombol + untuk mencatat." />
            </section>
          </>
        )}

        {view === 'stats' && <Stats state={state} catName={catName} />}
        {view === 'accounts' && (
          <Accounts state={state} onAdd={() => setModal({ kind: 'account' })} onEdit={(id) => setModal({ kind: 'account', editId: id })}
            onDelete={(id) => update((s) => { s.accounts = s.accounts.filter((a) => a.id !== id); return s; })} />
        )}
        {view === 'more' && <More go={setView} sample={state.sample} onScan={() => setShowScan(true)} />}
        {view === 'history' && (
          <History state={state} catName={catName} accName={accName}
            onEdit={(id) => setModal({ kind: 'tx', editId: id })}
            onDelete={(id) => update((s) => { s.transactions = s.transactions.filter((t) => t.id !== id); return s; })}
            onDuplicate={(t) => { update((s) => { s.transactions.push({ ...t, id: uid(), date: todayISO(), createdAt: Date.now() }); return s; }); setToast('Transaksi diduplikasi ke hari ini.'); }}
            back={() => setView('more')} />
        )}
        {view === 'budgets' && (
          <Budgets state={state} catName={catName} onAdd={() => setModal({ kind: 'budget' })} onEdit={(id) => setModal({ kind: 'budget', editId: id })}
            onDelete={(id) => update((s) => { s.budgets = s.budgets.filter((b) => b.id !== id); return s; })} back={() => setView('more')} />
        )}
        {view === 'liabilities' && (
          <Liabilities state={state} onAdd={() => setModal({ kind: 'liability' })} onEdit={(id) => setModal({ kind: 'liability', editId: id })}
            onDelete={(id) => update((s) => { s.liabilities = s.liabilities.filter((l) => l.id !== id); return s; })} back={() => setView('more')} />
        )}
        {view === 'debts' && (
          <Debts state={state} onAdd={() => setModal({ kind: 'debt' })} onEdit={(id) => setModal({ kind: 'debt', editId: id })}
            onDelete={(id) => update((s) => { s.debts = s.debts.filter((d) => d.id !== id); return s; })} back={() => setView('more')} />
        )}
        {view === 'recurring' && (
          <RecurringPage state={state} catName={catName} accName={accName} onAdd={() => setModal({ kind: 'recurring' })}
            onEdit={(id) => setModal({ kind: 'recurring', editId: id })}
            onDelete={(id) => update((s) => { s.recurring = s.recurring.filter((r) => r.id !== id); return s; })}
            onApply={(r) => {
              update((s) => {
                s.transactions.push({ id: uid(), type: r.type, amount: r.amount, categoryId: r.categoryId, accountId: r.accountId, date: todayISO(), note: r.name, createdAt: Date.now() });
                const item = s.recurring.find((x) => x.id === r.id);
                if (item) {
                  const d = new Date(item.nextDate + 'T00:00:00');
                  if (item.freq === 'harian') d.setDate(d.getDate() + 1);
                  else if (item.freq === 'mingguan') d.setDate(d.getDate() + 7);
                  else d.setMonth(d.getMonth() + 1);
                  item.nextDate = d.toISOString().slice(0, 10);
                }
                return s;
              });
              setToast(`"${r.name}" diterapkan sebagai transaksi hari ini.`);
            }}
            back={() => setView('more')} />
        )}
        {view === 'report' && (
          <ReportPage state={state} setToast={setToast} back={() => setView('more')} />
        )}
        {view === 'categories' && <Categories state={state} update={update} setToast={setToast} back={() => setView('settings')} />}
        {view === 'settings' && (
          <Settings state={state} update={update} setState={setState} setToast={setToast} go={setView} back={() => setView('more')} />
        )}
        {view === 'sheets' && (
          <SheetsPage state={state} setState={setState} update={update} setToast={setToast}
            token={sheetsToken} setToken={setSheetsToken} back={() => setView('more')}
            connStatus={sheetsConn} connError={sheetsConnError}
            onConnReset={() => { setSheetsConn('idle'); setSheetsConnError(''); }}
            saveBackup={async () => {
              const { sheets: _sheets, ...rest } = state;
              void _sheets;
              await saveFile(`notia-cadangan-${todayISO()}.json`,
                JSON.stringify({ ...rest, sheets: { accounts: {} } }, null, 2),
                'application/json');
            }} />
        )}
      </main>

      <nav className="bottom-nav">
        <button className={view === 'home' ? 'active' : ''} onClick={() => setView('home')}><span><Home size={22} /></span>Beranda</button>
        <button className={view === 'stats' ? 'active' : ''} onClick={() => setView('stats')}><span><BarChart3 size={22} /></span>Statistik</button>
        <button className="fab" aria-label="Tambah transaksi" onClick={() => openTx('out')}><Plus size={34} strokeWidth={2.2} /></button>
        <button className={view === 'accounts' ? 'active' : ''} onClick={() => setView('accounts')}><span><Wallet size={22} /></span>Akun</button>
        <button className={['more', 'history', 'budgets', 'liabilities', 'debts', 'recurring', 'categories', 'settings', 'sheets', 'report'].includes(view) ? 'active' : ''} onClick={() => setView('more')}><span><MoreHorizontal size={22} /></span>Lainnya</button>
      </nav>

      {showNotif && (
        <div className="overlay" onClick={() => setShowNotif(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><h3>Notifikasi</h3><button className="icon-btn" aria-label="Tutup" onClick={() => setShowNotif(false)}><X size={18} /></button></div>
            <div className="summary-box">
              <strong>Summary {MONTHS[now.getMonth()]} {now.getFullYear()}</strong>
              <p>Masuk {rp(mt.income)} · Keluar {rp(mt.expense)} · Bersih {mt.net >= 0 ? '+' : ''}{rp(mt.net)}</p>
              <p>Pengeluaran terbesar: {topCategory ? `${topCategory.name} ${rp(topCategory.amount)}` : '-'} · Sisa anggaran: {rp(sisaAnggaran)}</p>
            </div>
            {notifs.length === 0 && <p className="empty h3-ic"><CheckCircle2 size={18} /> Semua aman. Tidak ada hal mendesak saat ini.</p>}
            {notifs.map((n) => (
              <button key={n.id} className={`notif ${n.level} ${state.readNotifs.includes(n.id) ? 'read' : ''}`}
                onClick={() => {
                  update((s) => { if (!s.readNotifs.includes(n.id)) s.readNotifs.push(n.id); return s; });
                  setShowNotif(false); setView(n.view);
                }}>
                <strong className="h3-ic">{n.level === 'danger' ? <AlertCircle size={17} /> : n.level === 'warn' ? <AlertTriangle size={17} /> : <Info size={17} />} {n.title}</strong>
                <span>{n.desc}</span>
              </button>
            ))}
            {unread > 0 && (
              <button className="btn ghost full" onClick={() => update((s) => { s.readNotifs = [...new Set([...s.readNotifs, ...notifs.map((n) => n.id)])]; return s; })}>
                Tandai semua dibaca
              </button>
            )}
          </div>
        </div>
      )}

      {modal && (
        <ModalForm modal={modal} state={state} close={() => setModal(null)}
          onScan={() => { setModal(null); setShowScan(true); }}
          save={(fn, msg) => { update(fn); setModal(null); setToast(msg); }} />
      )}
      {showScan && (
        <ScanSheet
          outCategoryNames={state.categories.filter((c) => c.kind === 'out').map((c) => c.name)}
          close={() => setShowScan(false)}
          onManual={() => { setShowScan(false); openTx('out'); }}
          onResult={(scan) => { setShowScan(false); setModal({ kind: 'tx', preset: 'out', scan }); }}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function PeriodPicker({ period, setPeriod, customRange, setCustomRange }: {
  period: Period; setPeriod: (p: Period) => void;
  customRange: DateRange; setCustomRange: (r: DateRange) => void;
}) {
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabsRef.current?.querySelector('.tab.active')
      ?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [period]);
  return (
    <>
      <div className="tabs period-tabs" ref={tabsRef}>
        {PERIODS.map((p) => (
          <button key={p} className={period === p ? 'tab active' : 'tab'} onClick={() => setPeriod(p)}>
            {PERIOD_LABEL[p]}
          </button>
        ))}
      </div>
      {period === 'rentang' && (
        <div className="range-inputs">
          <label className="field"><span>Dari tanggal</span>
            <input type="date" value={customRange.from}
              onChange={(e) => setCustomRange({ ...customRange, from: e.target.value })} />
          </label>
          <label className="field"><span>Sampai tanggal</span>
            <input type="date" value={customRange.to}
              onChange={(e) => setCustomRange({ ...customRange, to: e.target.value })} />
          </label>
        </div>
      )}
    </>
  );
}

function PeriodChart({ state, period, customRange }: {
  state: NotiaState; period: Period; customRange: DateRange;
}) {
  const buckets = chartBuckets(state.transactions, period, new Date(), customRange);
  const max = Math.max(1, ...buckets.flatMap((x) => [x.income, x.expense]));
  const hasData = buckets.some((x) => x.income > 0 || x.expense > 0);
  return (
    <div>
      <div className="legend"><span><i className="dot blue" /> Pemasukan</span><span><i className="dot red" /> Pengeluaran</span><span className="muted">Maks: {rp(hasData ? max : 0)}</span></div>
      <div className="chart" style={{ gridTemplateColumns: `repeat(${buckets.length}, 1fr)` }}>
        {buckets.map((x, i) => (
          <div className="chart-col" key={`${x.label}-${i}`}>
            <div className="bars">
              <div className="bar blue" style={{ height: `${(x.income / max) * 100}%` }} title={rp(x.income)} />
              <div className="bar red" style={{ height: `${(x.expense / max) * 100}%` }} title={rp(x.expense)} />
            </div>
            <span>{x.label}</span>
          </div>
        ))}
      </div>
      {!hasData && <p className="empty">Belum ada pemasukan/pengeluaran pada periode ini.</p>}
    </div>
  );
}

/** Ikon vektor per jenis akun: bank, e-wallet, tunai, tabungan, investasi. */
export function AccountIcon({ type, size = 20 }: { type: AccountType; size?: number }) {
  switch (type) {
    case 'E-Wallet': return <Wallet size={size} />;
    case 'Tunai': return <Banknote size={size} />;
    case 'Tabungan': return <PiggyBank size={size} />;
    case 'Investasi': return <TrendingUp size={size} />;
    default: return <Landmark size={size} />;
  }
}
const ACCOUNT_ICON_CLASS: Record<AccountType, string> = {
  Bank: 'acc-ic-bank', 'E-Wallet': 'acc-ic-ewallet', Tunai: 'acc-ic-tunai',
  Tabungan: 'acc-ic-tabungan', Investasi: 'acc-ic-investasi',
};

function Donut({ items, centerLabel, centerValue }: {
  items: { label: string; value: number; icon?: React.ReactNode }[];
  centerLabel: string; centerValue: string;
}) {
  const total = items.reduce((s, i) => s + Math.max(0, i.value), 0);
  if (!total) return <p className="empty">Belum ada distribusi data pada periode ini.</p>;
  const R = 54, C = 2 * Math.PI * R;
  const shown = items.filter((i) => i.value > 0);
  // Font angka tengah menyesuaikan panjang nominal agar muat di lubang donut (diameter dalam 92 unit).
  const valueFont = Math.min(15, 84 / (centerValue.length * 0.6));
  let offset = 0;
  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 140 140" className="donut">
        <circle cx="70" cy="70" r={R} fill="none" className="donut-track" strokeWidth="16" />
        {shown.map((i, idx) => {
          const frac = i.value / total;
          const gap = shown.length > 1 ? 2 : 0;
          const el = (
            <circle key={i.label} cx="70" cy="70" r={R} fill="none" stroke={PALETTE[idx % PALETTE.length]} strokeWidth="16"
              strokeDasharray={`${Math.max(frac * C - gap, 0.5)} ${C}`} strokeDashoffset={-offset * C} transform="rotate(-90 70 70)" />
          );
          offset += frac;
          return el;
        })}
        <text x="70" y="64" textAnchor="middle" className="donut-label">{centerLabel}</text>
        <text x="70" y="83" textAnchor="middle" className="donut-value" style={{ fontSize: valueFont }}>{centerValue}</text>
      </svg>
      <ul className="donut-legend">
        {shown.map((i, idx) => (
          <li key={i.label}><i className="dot" style={{ background: PALETTE[idx % PALETTE.length] }} />{i.icon} {i.label}<b>{Math.round((i.value / total) * 100)}%</b></li>
        ))}
      </ul>
    </div>
  );
}

function TxList({ txs, catName, accName, emptyText, actions }: {
  txs: Tx[]; catName: (id?: string) => string; accName: (id?: string) => string;
  emptyText: string; actions?: (t: Tx) => React.ReactNode;
}) {
  const [viewReceipt, setViewReceipt] = useState<Tx | null>(null);
  useScrollLock(viewReceipt !== null);
  if (!txs.length) return <p className="empty">{emptyText}</p>;
  return (
    <div className="tx-list">
      {txs.map((t) => (
        <div className="tx" key={t.id}>
          <span className={`tx-ic ${t.type}`}>{t.type === 'in' ? <ArrowDown size={18} /> : t.type === 'out' ? <ArrowUp size={18} /> : t.type === 'transfer' ? <ArrowLeftRight size={18} /> : <PiggyBank size={18} />}</span>
          <div className="tx-main">
            <strong>{t.note || (t.categoryId ? catName(t.categoryId) : TX_LABEL[t.type])}</strong>
            <span>{t.categoryId ? `${catName(t.categoryId)} • ` : ''}{accName(t.accountId)}{t.toAccountId ? ` → ${accName(t.toAccountId)}` : ''}</span>
            {t.receipt && (
              <button className="link receipt-link" onClick={() => setViewReceipt(t)}>
                <ReceiptText size={14} /> Lihat foto nota
              </button>
            )}
            {actions?.(t)}
          </div>
          <div className="tx-amt">
            <strong className={t.type === 'in' ? 'pos' : t.type === 'out' ? 'neg' : ''}>
              {t.type === 'in' ? '+' : t.type === 'out' ? '-' : ''}{rp(t.amount)}
            </strong>
            <span>{fmtDate(t.date)}</span>
          </div>
        </div>
      ))}
      {viewReceipt?.receipt && (
        <div className="overlay" onClick={() => setViewReceipt(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h3>Foto Nota</h3>
              <button className="icon-btn" aria-label="Tutup" onClick={() => setViewReceipt(null)}><X size={18} /></button>
            </div>
            {viewReceipt.receipt.merchant && <p className="muted">{viewReceipt.receipt.merchant}{viewReceipt.receipt.payment ? ` · ${viewReceipt.receipt.payment}` : ''}</p>}
            <img className="receipt-preview" src={viewReceipt.receipt.image} alt="Foto nota transaksi" />
            {viewReceipt.receipt.items && viewReceipt.receipt.items.length > 0 && (
              <ul className="receipt-items">
                {viewReceipt.receipt.items.map((item, i) => (
                  <li key={i}><span>{item.name}</span><b>{rp(item.amount)}</b></li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function PageHead({ title, sub, back, action }: { title: string; sub?: string; back?: () => void; action?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div>
        {back && <button className="link back-link" onClick={back}><ArrowLeft size={16} /> Kembali</button>}
        <h2>{title}</h2>
        {sub && <p className="muted">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

function Stats({ state, catName }: { state: NotiaState; catName: (id?: string) => string }) {
  const [period, setPeriod] = useState<Period>('bulanan');
  const [customRange, setCustomRange] = useState<DateRange>(() => {
    const ref = new Date();
    return { from: isoOf(new Date(ref.getFullYear(), ref.getMonth(), 1)), to: isoOf(ref) };
  });
  const range = periodRange(period, new Date(), customRange);
  const label = `${PERIOD_LABEL[period]} · ${periodLabel(period, new Date(), customRange)}`;

  const catItemsOf = (type: 'in' | 'out') => {
    const map = new Map<string, number>();
    for (const t of state.transactions) if (t.type === type && inRange(t.date, range) && t.categoryId)
      map.set(t.categoryId, (map.get(t.categoryId) ?? 0) + t.amount);
    return [...map.entries()].map(([id, value]) => ({ label: catName(id), value })).sort((a, b) => b.value - a.value);
  };
  const outCatItems = catItemsOf('out');
  const inCatItems = catItemsOf('in');

  // Saldo akun per akhir periode terpilih (transaksi setelahnya tidak ikut).
  const balanceAt = (accountId: string, until: string) => {
    const acc = state.accounts.find((a) => a.id === accountId);
    if (!acc) return 0;
    let bal = acc.initial;
    for (const t of state.transactions) {
      if (t.date > until) continue;
      if (t.type === 'in' && t.accountId === accountId) bal += t.amount;
      else if (t.type === 'out' && t.accountId === accountId) bal -= t.amount;
      else if (t.type === 'transfer' || t.type === 'saving') {
        if (t.accountId === accountId) bal -= t.amount;
        if (t.toAccountId === accountId) bal += t.amount;
      }
    }
    return bal;
  };
  const accItems = state.accounts.map((a) => ({
    label: `${a.name} (${a.type})`,
    value: Math.max(0, balanceAt(a.id, range.to)),
    icon: <span className={`acc-ic ${ACCOUNT_ICON_CLASS[a.type]}`}><AccountIcon type={a.type} size={15} /></span>,
  }));
  const totalSaldoPeriode = accItems.reduce((s, i) => s + i.value, 0);

  const savingAccounts = state.accounts.filter((a) => a.type === 'Tabungan' || a.type === 'Investasi');
  const tabunganAkhir = savingAccounts.reduce((s, a) => s + balanceAt(a.id, range.to), 0);
  const dayBefore = isoOf(new Date(new Date(`${range.from}T00:00:00`).getTime() - 86400000));
  const tabunganAwal = savingAccounts.reduce((s, a) => s + balanceAt(a.id, dayBefore), 0);
  const tabunganDelta = tabunganAkhir - tabunganAwal;

  const sisaLiabilitas = state.liabilities.reduce((s, l) => s + Math.max(0, l.total - l.paid), 0)
    + state.debts.filter((d) => d.kind === 'hutang').reduce((s, d) => s + Math.max(0, d.total - d.paid), 0);
  const totalKewajiban = state.liabilities.reduce((s, l) => s + l.total, 0)
    + state.debts.filter((d) => d.kind === 'hutang').reduce((s, d) => s + d.total, 0);
  const sudahDibayar = Math.max(0, totalKewajiban - sisaLiabilitas);
  const jatuhTempoPeriode = [...state.liabilities, ...state.debts.filter((d) => d.kind === 'hutang')]
    .filter((x) => inRange(x.dueDate, range)).length;

  return (
    <>
      <PageHead title="Statistik" sub={label} />
      <section className="card">
        <div className="card-head"><h3>Ringkasan</h3><span className="muted">{label}</span></div>
        <PeriodPicker period={period} setPeriod={setPeriod} customRange={customRange} setCustomRange={setCustomRange} />
        {(() => {
          const t = totalsInRange(state.transactions, range);
          return (
            <div className="grid2">
              <div className="stat"><span>Pemasukan</span><strong className="pos">{rp(t.income)}</strong></div>
              <div className="stat"><span>Pengeluaran</span><strong className="neg">{rp(t.expense)}</strong></div>
              <div className="stat"><span>Arus Kas Bersih</span><strong className={t.net < 0 ? 'neg' : 'pos'}>{t.net >= 0 ? '+' : ''}{rp(t.net)}</strong></div>
              <div className="stat"><span>Rasio Tabungan</span><strong>{t.income ? `${Math.max(0, Math.round((t.net / t.income) * 100))}%` : '-'}</strong></div>
            </div>
          );
        })()}
      </section>
      <section className="card"><h3>1. Pemasukan vs Pengeluaran</h3><p className="muted chart-period">{label}</p>
        <PeriodChart state={state} period={period} customRange={customRange} /></section>
      <section className="card"><h3>2. Distribusi Pengeluaran per Kategori</h3><p className="muted chart-period">{label}</p>
        <Donut items={outCatItems} centerLabel="Pengeluaran" centerValue={rp(outCatItems.reduce((s, i) => s + i.value, 0))} /></section>
      <section className="card"><h3>3. Distribusi Pemasukan per Kategori</h3><p className="muted chart-period">{label}</p>
        <Donut items={inCatItems} centerLabel="Pemasukan" centerValue={rp(inCatItems.reduce((s, i) => s + i.value, 0))} /></section>
      <section className="card"><h3>4. Distribusi Saldo Akun</h3>
        <p className="muted">Komposisi aset per akhir periode ({label})</p>
        <Donut items={accItems} centerLabel="Saldo" centerValue={rp(totalSaldoPeriode)} /></section>
      <section className="card"><h3>5. Pertumbuhan Tabungan &amp; Investasi</h3>
        <p className="muted chart-period">{label}</p>
        <p className="big-num">{rp(tabunganAkhir)}</p>
        <p className="muted">
          {tabunganDelta === 0
            ? 'Tidak berubah pada periode ini.'
            : `${tabunganDelta > 0 ? 'Naik' : 'Turun'} ${rp(Math.abs(tabunganDelta))} pada periode ini (dari ${rp(tabunganAwal)}).`}
        </p>
        {!savingAccounts.length && <p className="empty">Tambahkan akun Tabungan / Investasi untuk memantau pertumbuhan.</p>}</section>
      <section className="card"><h3>6. Progres Hutang &amp; Cicilan</h3>
        <p className="muted chart-period">{label}</p>
        <p className="big-num neg">{rp(sisaLiabilitas)}</p>
        {totalKewajiban > 0 ? (
          <>
            <div className="progress"><div style={{ width: `${Math.min(100, Math.round((sudahDibayar / totalKewajiban) * 100))}%` }} /></div>
            <p className="muted">
              Sudah dibayar {rp(sudahDibayar)} dari {rp(totalKewajiban)} ({Math.round((sudahDibayar / totalKewajiban) * 100)}%).
              {' '}{jatuhTempoPeriode
                ? `${jatuhTempoPeriode} kewajiban jatuh tempo pada periode ini.`
                : 'Tidak ada jatuh tempo pada periode ini.'}
            </p>
          </>
        ) : <p className="empty">Tidak ada cicilan atau hutang aktif saat ini. Pertahankan!</p>}</section>
    </>
  );
}

function Accounts({ state, onAdd, onEdit, onDelete }: { state: NotiaState; onAdd: () => void; onEdit: (id: string) => void; onDelete: (id: string) => void }) {
  return (
    <>
      <PageHead title="Akun" sub="Bank, e-wallet, tunai, tabungan & investasi"
        action={<button className="btn primary" onClick={onAdd}>+ Akun</button>} />
      {!state.accounts.length && <p className="empty">Belum ada akun. Tambahkan akun pertamamu untuk mulai mencatat.</p>}
      {state.accounts.map((a) => (
        <div className="card account-card" key={a.id}>
          <div className="account-main">
            <span className={`menu-ic acc-ic ${ACCOUNT_ICON_CLASS[a.type]}`}><AccountIcon type={a.type} size={20} /></span>
            <div className="account-text">
              <strong>{a.name}</strong>
              <span className="muted block">{a.type} · saldo awal {rp(a.initial)}</span>
            </div>
          </div>
          <div className="account-side">
            <strong className={`account-balance ${accountBalance(state, a.id) < 0 ? 'neg' : ''}`}>{rp(accountBalance(state, a.id))}</strong>
            <span className="account-actions">
              <button className="action-icon-btn edit" aria-label="Ubah" title="Ubah" onClick={() => onEdit(a.id)}><Pencil size={20} /></button>
              <button className="action-icon-btn delete" aria-label="Hapus" title="Hapus" onClick={() => { if (confirm(`Hapus akun "${a.name}"? Transaksi yang memakai akun ini tetap ada tapi akunnya hilang.`)) onDelete(a.id); }}><Trash2 size={20} /></button>
            </span>
          </div>
        </div>
      ))}
    </>
  );
}

function More({ go, sample, onScan }: { go: (v: View) => void; sample: boolean; onScan: () => void }) {
  const items: { view: View; icon: React.ReactNode; title: string; sub: string }[] = [
    { view: 'history', icon: <HistoryIcon size={21} />, title: 'Riwayat Transaksi', sub: 'Cari, filter, duplikasi & ubah catatan' },
    { view: 'report', icon: <FileDown size={21} />, title: 'Laporan', sub: 'Ekspor PDF bergrafik & Excel per rentang tanggal' },
    { view: 'budgets', icon: <Target size={21} />, title: 'Anggaran Bulanan', sub: 'Batas per kategori & peringatan 80/90/100%' },
    { view: 'liabilities', icon: <Wallet size={21} />, title: 'Cicilan & Liabilitas', sub: 'Motor, mobil, KPR, PayLater & jadwal bayar' },
    { view: 'debts', icon: <HandCoins size={21} />, title: 'Hutang & Piutang', sub: 'Catatan pinjaman & pembayaran sebagian' },
    { view: 'recurring', icon: <CalendarClock size={21} />, title: 'Kalender & Transaksi Berulang', sub: 'Jadwal tagihan, jatuh tempo & langganan' },
    { view: 'categories', icon: <Tag size={21} />, title: 'Kategori', sub: 'Tambah, ubah, hapus & urutkan kategori' },
    { view: 'sheets', icon: <Sheet size={21} />, title: 'Google Sheets', sub: 'Sinkron opsional, login email mana pun' },
    { view: 'settings', icon: <SettingsIcon size={21} />, title: 'Pengaturan & Keamanan', sub: 'Mode gelap/terang, backup JSON & ekspor' },
  ];
  return (
    <>
      <div className="brand-card">
        <NotiaLogo size={40} light />
        <div><Wordmark dark height={27} /><div className="tagline light">Notia • Catat pemasukan &amp; pengeluaran harian</div></div>
      </div>
      {sample && <p className="warn-box">Data contoh sedang aktif. Hapus lewat Pengaturan → Hapus Semua Data bila mau mulai dari nol.</p>}
      <button className="menu-item" onClick={onScan}>
        <span className="menu-ic"><ScanLine size={21} /></span>
        <span className="menu-main"><strong>Scan Nota</strong><small>Foto nota, pengeluaran tercatat otomatis</small></span>
        <ChevronRight size={19} />
      </button>
      {items.map((i) => (
        <button className="menu-item" key={i.view} onClick={() => go(i.view)}>
          <span className="menu-ic">{i.icon}</span>
          <span className="menu-main"><strong>{i.title}</strong><small>{i.sub}</small></span>
          <ChevronRight size={19} />
        </button>
      ))}
    </>
  );
}

function History({ state, catName, accName, onEdit, onDelete, onDuplicate, back }: {
  state: NotiaState; catName: (id?: string) => string; accName: (id?: string) => string;
  onEdit: (id: string) => void; onDelete: (id: string) => void; onDuplicate: (t: Tx) => void; back: () => void;
}) {
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [cat, setCat] = useState('');
  const [acc, setAcc] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const txs = sortTxNewestFirst(state.transactions
    .filter((t) => (!q || (t.note + catName(t.categoryId) + accName(t.accountId)).toLowerCase().includes(q.toLowerCase()))
      && (!type || t.type === type) && (!cat || t.categoryId === cat) && (!acc || t.accountId === acc || t.toAccountId === acc)
      && (!from || t.date >= from) && (!to || t.date <= to)));
  return (
    <>
      <PageHead title="Riwayat Transaksi" back={back} />
      <div className="card filters">
        <label className="filter-field filter-wide">
          <span>Cari</span>
          <input placeholder="Catatan / kategori / akun…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="filter-grid">
          <label className="filter-field">
            <span>Jenis</span>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Semua jenis</option>
              {Object.entries(TX_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="filter-field">
            <span>Kategori</span>
            <select value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">Semua kategori</option>
              {state.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="filter-field filter-wide">
            <span>Akun</span>
            <select value={acc} onChange={(e) => setAcc(e.target.value)}>
              <option value="">Semua akun</option>
              {state.accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type})</option>)}
            </select>
          </label>
          <label className="filter-field">
            <span>Dari tanggal</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="filter-field">
            <span>Sampai tanggal</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        {(q || type || cat || acc || from || to) && (
          <button className="outline-btn filter-reset" onClick={() => {
            setQ(''); setType(''); setCat(''); setAcc(''); setFrom(''); setTo('');
          }}>Reset Filter</button>
        )}
      </div>
      <TxList txs={txs} catName={catName} accName={accName} emptyText="Tidak ada transaksi yang cocok."
        actions={(t) => (
          <span className="tx-actions">
            <button className="action-icon-btn edit" aria-label="Ubah" title="Ubah" onClick={() => onEdit(t.id)}><Pencil size={20} /></button>
            <button className="action-icon-btn edit" aria-label="Duplikasi" title="Duplikasi" onClick={() => onDuplicate(t)}><Copy size={20} /></button>
            <button className="action-icon-btn delete" aria-label="Hapus" title="Hapus" onClick={() => { if (confirm('Hapus transaksi ini? Saldo akan terkoreksi.')) onDelete(t.id); }}><Trash2 size={20} /></button>
          </span>
        )} />
    </>
  );
}

function Budgets({ state, catName, onAdd, onEdit, onDelete, back }: {
  state: NotiaState; catName: (id?: string) => string; onAdd: () => void; onEdit: (id: string) => void; onDelete: (id: string) => void; back: () => void;
}) {
  return (
    <>
      <PageHead title="Anggaran Bulanan" sub="Peringatan otomatis di 80%, 90%, dan 100%" back={back}
        action={<button className="btn primary" onClick={onAdd}>+ Anggaran</button>} />
      {!state.budgets.length && <p className="empty">Belum ada anggaran. Buat batas bulanan per kategori pengeluaran.</p>}
      {state.budgets.map((b) => {
        const used = budgetUsed(state, b.categoryId);
        const pct = b.amount ? Math.round((used / b.amount) * 100) : 0;
        return (
          <div className="card" key={b.id}>
            <div className="card-head"><strong>{catName(b.categoryId)}</strong><span>{rp(used)} / {rp(b.amount)} ({pct}%)</span></div>
            <div className={`progress ${pct >= 100 ? 'danger' : pct >= 80 ? 'warn' : ''}`}><div style={{ width: `${Math.min(100, pct)}%` }} /></div>
            <p className={pct >= 100 ? 'neg' : 'muted'}>
              {pct >= 100 ? `Melebihi anggaran sebesar ${rp(used - b.amount)}!` : pct >= 90 ? `Hampir habis, sisa ${rp(b.amount - used)}.` : pct >= 80 ? `Mendekati batas, sisa ${rp(b.amount - used)}.` : `Sisa ${rp(b.amount - used)} bulan ini.`}
            </p>
            <span className="row-gap small">
              <button className="action-icon-btn edit" aria-label="Ubah" title="Ubah" onClick={() => onEdit(b.id)}><Pencil size={20} /></button>
              <button className="action-icon-btn delete" aria-label="Hapus" title="Hapus" onClick={() => { if (confirm('Hapus anggaran ini?')) onDelete(b.id); }}><Trash2 size={20} /></button>
            </span>
          </div>
        );
      })}
    </>
  );
}

function Liabilities({ state, onAdd, onEdit, onDelete, back }: {
  state: NotiaState; onAdd: () => void; onEdit: (id: string) => void; onDelete: (id: string) => void; back: () => void;
}) {
  return (
    <>
      <PageHead title="Cicilan & Liabilitas" back={back} action={<button className="btn primary" onClick={onAdd}>+ Cicilan</button>} />
      {!state.liabilities.length && <p className="empty">Tidak ada cicilan aktif. Pertahankan!</p>}
      {state.liabilities.map((l) => {
        const sisa = Math.max(0, l.total - l.paid);
        const pct = l.total ? Math.round((l.paid / l.total) * 100) : 0;
        return (
          <div className="card" key={l.id}>
            <div className="card-head"><strong>{l.name}</strong><span>Sisa {rp(sisa)}</span></div>
            <div className="progress"><div style={{ width: `${pct}%` }} /></div>
            <p className="muted">Terbayar {rp(l.paid)} dari {rp(l.total)} ({pct}%) · jatuh tempo {fmtDate(l.dueDate)}</p>
            <span className="row-gap small">
              <button className="action-icon-btn edit" aria-label="Ubah / Catat Pembayaran" title="Ubah / Catat Pembayaran" onClick={() => onEdit(l.id)}><Pencil size={20} /></button>
              <button className="action-icon-btn delete" aria-label="Hapus" title="Hapus" onClick={() => { if (confirm('Hapus cicilan ini?')) onDelete(l.id); }}><Trash2 size={20} /></button>
            </span>
          </div>
        );
      })}
    </>
  );
}

function Debts({ state, onAdd, onEdit, onDelete, back }: {
  state: NotiaState; onAdd: () => void; onEdit: (id: string) => void; onDelete: (id: string) => void; back: () => void;
}) {
  return (
    <>
      <PageHead title="Hutang & Piutang" back={back} action={<button className="btn primary" onClick={onAdd}>+ Catatan</button>} />
      {!state.debts.length && <p className="empty">Belum ada catatan hutang/piutang.</p>}
      {state.debts.map((d) => {
        const sisa = Math.max(0, d.total - d.paid);
        return (
          <div className="card" key={d.id}>
            <div className="card-head"><strong>{d.kind === 'hutang' ? 'Hutang' : 'Piutang'} · {d.name}</strong><span>Sisa {rp(sisa)}</span></div>
            <p className="muted">Total {rp(d.total)} · sudah dibayar {rp(d.paid)} · jatuh tempo {fmtDate(d.dueDate)}</p>
            <span className="row-gap small">
              <button className="action-icon-btn edit" aria-label="Ubah / Pembayaran Sebagian" title="Ubah / Pembayaran Sebagian" onClick={() => onEdit(d.id)}><Pencil size={20} /></button>
              <button className="action-icon-btn delete" aria-label="Hapus" title="Hapus" onClick={() => { if (confirm('Hapus catatan ini?')) onDelete(d.id); }}><Trash2 size={20} /></button>
            </span>
          </div>
        );
      })}
    </>
  );
}

function RecurringPage({ state, catName, accName, onAdd, onEdit, onDelete, onApply, back }: {
  state: NotiaState; catName: (id?: string) => string; accName: (id?: string) => string;
  onAdd: () => void; onEdit: (id: string) => void; onDelete: (id: string) => void; onApply: (r: Recurring) => void; back: () => void;
}) {
  return (
    <>
      <PageHead title="Transaksi Berulang" sub="Tagihan, langganan & jadwal rutin" back={back}
        action={<button className="btn primary" onClick={onAdd}>+ Jadwal</button>} />
      {!state.recurring.length && <p className="empty">Belum ada jadwal berulang.</p>}
      {[...state.recurring].sort((a, b) => a.nextDate.localeCompare(b.nextDate)).map((r) => (
        <div className="card" key={r.id}>
          <div className="card-head"><strong>{r.name}</strong><span className={r.type === 'in' ? 'pos' : 'neg'}>{r.type === 'in' ? '+' : '-'}{rp(r.amount)}</span></div>
          <p className="muted">{TX_LABEL[r.type]} · {catName(r.categoryId)} · {accName(r.accountId)} · {r.freq} · berikutnya {fmtDate(r.nextDate)}</p>
          <span className="row-gap small">
            <button className="btn primary small-btn" onClick={() => onApply(r)}>Terapkan Sekarang</button>
            <button className="action-icon-btn edit" aria-label="Ubah" title="Ubah" onClick={() => onEdit(r.id)}><Pencil size={20} /></button>
            <button className="action-icon-btn delete" aria-label="Hapus" title="Hapus" onClick={() => { if (confirm('Hapus jadwal ini?')) onDelete(r.id); }}><Trash2 size={20} /></button>
          </span>
        </div>
      ))}
    </>
  );
}

function Categories({ state, update, setToast, back }: {
  state: NotiaState; update: (fn: (s: NotiaState) => NotiaState) => void; setToast: (m: string) => void; back: () => void;
}) {
  const [kind, setKind] = useState<'in' | 'out'>('out');
  const [name, setName] = useState('');
  const cats = state.categories.filter((c) => c.kind === kind).sort((a, b) => a.order - b.order);
  const usage = (id: string) => state.transactions.filter((t) => t.categoryId === id).length;

  const add = () => {
    const n = name.trim();
    if (!n) return;
    if (state.categories.some((c) => c.kind === kind && c.name.toLowerCase() === n.toLowerCase())) { setToast('Kategori itu sudah ada.'); return; }
    update((s) => { s.categories.push({ id: uid(), name: n, kind, order: s.categories.filter((c) => c.kind === kind).length }); return s; });
    setName(''); setToast(`Kategori "${n}" ditambahkan.`);
  };
  const rename = (c: Category) => {
    const n = prompt('Nama kategori baru:', c.name)?.trim();
    if (!n || n === c.name) return;
    if (state.categories.some((x) => x.kind === kind && x.id !== c.id && x.name.toLowerCase() === n.toLowerCase())) { setToast('Nama itu sudah dipakai kategori lain.'); return; }
    update((s) => { const item = s.categories.find((x) => x.id === c.id); if (item) item.name = n; return s; });
    setToast('Nama kategori diubah, catatan lama ikut berubah.');
  };
  const remove = (c: Category) => {
    const used = usage(c.id);
    const budgets = state.budgets.filter((b) => b.categoryId === c.id).length;
    if (!used && !budgets) {
      if (confirm(`Hapus kategori "${c.name}"?`)) update((s) => { s.categories = s.categories.filter((x) => x.id !== c.id); return s; });
      return;
    }
    const others = state.categories.filter((x) => x.kind === kind && x.id !== c.id);
    if (!others.length) { setToast('Tidak bisa dihapus: ini satu-satunya kategori dan masih dipakai.'); return; }
    const fallback = others.find((x) => x.name === 'Lainnya') ?? others[0];
    if (!confirm(`Kategori "${c.name}" dipakai ${used} transaksi${budgets ? ` dan ${budgets} anggaran` : ''}. Pindahkan semuanya ke "${fallback.name}" lalu hapus?`)) return;
    update((s) => {
      for (const t of s.transactions) if (t.categoryId === c.id) t.categoryId = fallback.id;
      for (const b of s.budgets) if (b.categoryId === c.id) b.categoryId = fallback.id;
      for (const r of s.recurring) if (r.categoryId === c.id) r.categoryId = fallback.id;
      s.categories = s.categories.filter((x) => x.id !== c.id);
      return s;
    });
    setToast(`Kategori dihapus, catatan dipindah ke "${fallback.name}".`);
  };
  const move = (c: Category, dir: -1 | 1) => {
    update((s) => {
      const list = s.categories.filter((x) => x.kind === kind).sort((a, b) => a.order - b.order);
      const i = list.findIndex((x) => x.id === c.id);
      const j = i + dir;
      if (j < 0 || j >= list.length) return s;
      [list[i].order, list[j].order] = [list[j].order, list[i].order];
      return s;
    });
  };
  const restoreDefaults = () => {
    const defaults = defaultState().categories.filter((c) => c.kind === kind);
    let added = 0;
    update((s) => {
      for (const d of defaults) {
        if (!s.categories.some((c) => c.kind === kind && c.name.toLowerCase() === d.name.toLowerCase())) {
          s.categories.push({ ...d, id: uid(), order: s.categories.filter((c) => c.kind === kind).length });
          added++;
        }
      }
      return s;
    });
    setToast(added ? `${added} kategori bawaan dikembalikan.` : 'Semua kategori bawaan sudah ada.');
  };

  return (
    <>
      <PageHead title="Kategori" sub="Kategori di form mengikuti daftar ini" back={back} />
      <div className="tabs">
        <button className={kind === 'out' ? 'tab active' : 'tab'} onClick={() => setKind('out')}>Pengeluaran</button>
        <button className={kind === 'in' ? 'tab active' : 'tab'} onClick={() => setKind('in')}>Pemasukan</button>
      </div>
      <div className="card row-gap">
        <input placeholder={`Nama kategori ${kind === 'out' ? 'pengeluaran' : 'pemasukan'} baru`} value={name}
          onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="btn primary" onClick={add}>Tambah</button>
      </div>
      {cats.map((c) => (
        <div className="card row-card" key={c.id}>
          <div><strong>{c.name}</strong><span className="muted block">{usage(c.id)} transaksi</span></div>
          <span className="row-gap small">
            <button className="link" aria-label="Naikkan urutan" onClick={() => move(c, -1)}><ChevronUp size={17} /></button>
            <button className="link" aria-label="Turunkan urutan" onClick={() => move(c, 1)}><ChevronDown size={17} /></button>
            <button className="action-icon-btn edit" aria-label="Ubah" title="Ubah" onClick={() => rename(c)}><Pencil size={20} /></button>
            <button className="action-icon-btn delete" aria-label="Hapus" title="Hapus" onClick={() => remove(c)}><Trash2 size={20} /></button>
          </span>
        </div>
      ))}
      {!cats.length && <p className="empty">Belum ada kategori. Tambahkan di atas agar bisa dipilih di form.</p>}
      <button className="btn ghost full" onClick={restoreDefaults}>Kembalikan Kategori Bawaan</button>
    </>
  );
}

async function fetchReportAssets(): Promise<ReportPdfAssets> {
  const asDataUrl = async (path: string): Promise<string | undefined> => {
    try {
      const res = await fetch(path);
      if (!res.ok) return undefined;
      const bytes = new Uint8Array(await res.arrayBuffer());
      const mime = path.endsWith('.png') ? 'image/png' : 'application/octet-stream';
      return `data:${mime};base64,${bytesToBase64(bytes)}`;
    } catch { return undefined; }
  };
  const asBase64 = async (path: string): Promise<string | undefined> => {
    try {
      const res = await fetch(path);
      if (!res.ok) return undefined;
      return bytesToBase64(new Uint8Array(await res.arrayBuffer()));
    } catch { return undefined; }
  };
  const [logoDataUrl, wordmarkDataUrl, fontRegularBase64, fontBoldBase64] = await Promise.all([
    asDataUrl('/logo-notia.png'),
    asDataUrl('/wordmark-notia.png'),
    asBase64('/fonts/plus-jakarta-sans-400.ttf'),
    asBase64('/fonts/plus-jakarta-sans-700.ttf'),
  ]);
  return { logoDataUrl, wordmarkDataUrl, fontRegularBase64, fontBoldBase64 };
}

function ReportPage({ state, setToast, back }: {
  state: NotiaState; setToast: (m: string) => void; back: () => void;
}) {
  const [preset, setPreset] = useState<ReportPreset | 'custom'>('bulan-ini');
  const [range, setRange] = useState<DateRange>(() => presetRange('bulan-ini', state));
  const [busy, setBusy] = useState<'pdf' | 'xlsx' | null>(null);
  const error = validateRange(range.from, range.to);
  const report = useMemo(
    () => (error ? null : buildReport(state, range.from, range.to)),
    [state, range, error],
  );
  const pickPreset = (p: ReportPreset) => {
    setPreset(p);
    setRange(presetRange(p, state));
  };
  const exportPdf = async () => {
    if (!report || busy) return;
    setBusy('pdf');
    try {
      const assets = await fetchReportAssets();
      await saveFileBinary(reportFileName(report, 'pdf'),
        await buildReportPdf(report, assets), 'application/pdf');
      setToast('Laporan PDF dibuat.');
    } catch { setToast('Ekspor PDF dibatalkan/gagal.'); }
    setBusy(null);
  };
  const exportXlsx = async () => {
    if (!report || busy) return;
    setBusy('xlsx');
    try {
      await saveFileBinary(reportFileName(report, 'xlsx'), buildReportXlsx(report),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      setToast('Laporan Excel dibuat.');
    } catch { setToast('Ekspor Excel dibatalkan/gagal.'); }
    setBusy(null);
  };
  return (
    <>
      <PageHead title="Laporan" sub="PDF bergrafik & Excel dari rentang tanggal pilihanmu" back={back} />
      <div className="card">
        <h3>Rentang Tanggal</h3>
        <div className="preset-grid">
          {REPORT_PRESETS.map((p) => (
            <button key={p.id} className={preset === p.id ? 'tab active' : 'tab'}
              onClick={() => pickPreset(p.id)}>{p.label}</button>
          ))}
        </div>
        <div className="range-inputs">
          <label className="field"><span>Dari tanggal</span>
            <input type="date" value={range.from}
              onChange={(e) => { setPreset('custom'); setRange({ ...range, from: e.target.value }); }} />
          </label>
          <label className="field"><span>Sampai tanggal</span>
            <input type="date" value={range.to}
              onChange={(e) => { setPreset('custom'); setRange({ ...range, to: e.target.value }); }} />
          </label>
        </div>
        {error && <p className="warn-box">{error}</p>}
        {report && (
          <p className="muted">
            Periode <strong>{report.periodLabel}</strong> ({fmtDate(report.from)} – {fmtDate(report.to)}):
            {' '}{report.txCount} transaksi, pemasukan {rp(report.income)},
            pengeluaran {rp(report.expense)}, saldo {rp(report.openingBalance)} → {rp(report.closingBalance)}.
            {report.txCount === 0 && ' Rentang ini kosong — laporan tetap bisa dibuat dengan angka saldo berjalan.'}
          </p>
        )}
      </div>
      <div className="card">
        <h3 className="h3-ic"><FileDown size={19} /> Ekspor Laporan</h3>
        <p className="muted">
          PDF berisi ringkasan, grafik (batang per {report?.bucketKind ?? 'minggu'}, donut kategori,
          saldo berjalan), saldo per akun, anggaran vs realisasi, dan transaksi lengkap.
          Excel berisi sheet Ringkasan, Transaksi, Akun, dan Anggaran. Keduanya dibuat
          langsung di perangkat, tanpa internet.
        </p>
        <div className="col-gap">
          <button className="btn primary full" disabled={!report || !!busy} onClick={exportPdf}>
            {busy === 'pdf' ? 'Membuat PDF…' : 'Ekspor PDF Bergrafik'}
          </button>
          <button className="btn ghost full" disabled={!report || !!busy} onClick={exportXlsx}>
            {busy === 'xlsx' ? 'Membuat Excel…' : 'Ekspor Excel (.xlsx)'}
          </button>
        </div>
      </div>
    </>
  );
}

function Settings({ state, update, setState, setToast, go, back }: {
  state: NotiaState; update: (fn: (s: NotiaState) => NotiaState) => void;
  setState: (s: NotiaState) => void; setToast: (m: string) => void; go: (v: View) => void; back: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const exportJSON = async () => {
    try { await saveFile(`notia-backup-${todayISO()}.json`, JSON.stringify({ ...state, sheets: { accounts: {} } }, null, 2), 'application/json'); setToast('Backup JSON dibuat.'); }
    catch { setToast('Backup dibatalkan/gagal.'); }
  };
  const exportCSV = async () => {
    const catName = (id?: string) => state.categories.find((c) => c.id === id)?.name ?? '';
    const accName = (id?: string) => state.accounts.find((a) => a.id === id)?.name ?? '';
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = [['Tanggal', 'Jenis', 'Kategori', 'Akun', 'Akun Tujuan', 'Nominal', 'Catatan'].join(',')];
    for (const t of [...state.transactions].sort((a, b) => a.date.localeCompare(b.date)))
      rows.push([fmtDate(t.date), TX_LABEL[t.type], esc(catName(t.categoryId)), esc(accName(t.accountId)), esc(accName(t.toAccountId)), String(t.amount), esc(t.note)].join(','));
    try { await saveFile(`notia-transaksi-${todayISO()}.csv`, rows.join('\n'), 'text/csv'); setToast('CSV transaksi dibuat.'); }
    catch { setToast('Ekspor dibatalkan/gagal.'); }
  };
  const importJSON = async (file: File) => {
    try {
      // Terima backup APK sendiri maupun ekspor Notia Space (web):
      // skemanya dipetakan + semua angka divalidasi agar tidak ada NaN.
      const normalized = normalizeImportedState(JSON.parse(await file.text()));
      if (!normalized) throw new Error('format');
      if (!confirm('Pulihkan backup ini? Data saat ini akan diganti dengan isi file.')) return;
      // Konfigurasi sinkron Google Sheets perangkat ini dipertahankan
      // (per email); konfigurasi dari file tidak dibawa.
      setState({ ...normalized, sheets: state.sheets });
      setToast('Backup berhasil dipulihkan.');
    } catch { setToast('File backup tidak valid.'); }
  };
  return (
    <>
      <PageHead title="Pengaturan & Keamanan" back={back} />
      <div className="card">
        <div className="row-card plain">
          <div className="row-gap"><span className="menu-ic">{state.dark ? <Moon size={20} /> : <Sun size={20} />}</span><div><strong>Mode Gelap</strong><span className="muted block">Tema biru tua untuk malam hari</span></div></div>
          <button className={`switch ${state.dark ? 'on' : ''}`} aria-label="Mode gelap"
            onClick={() => update((s) => { s.dark = !s.dark; return s; })}><span /></button>
        </div>
        <button className="menu-item flat" onClick={() => go('categories')}>
          <span className="menu-ic"><Tag size={20} /></span><span className="menu-main"><strong>Kelola Kategori</strong><small>Tambah, ubah, hapus &amp; urutkan</small></span><ChevronRight size={19} />
        </button>
        <button className="menu-item flat" onClick={() => go('sheets')}>
          <span className="menu-ic"><Sheet size={20} /></span><span className="menu-main"><strong>Google Sheets</strong><small>{state.sheets.currentEmail ? `Terhubung: ${state.sheets.currentEmail}` : 'Sinkron opsional, login email mana pun'}</small></span><ChevronRight size={19} />
        </button>
      </div>
      <div className="card">
        <h3 className="h3-ic"><FileText size={19} /> Backup &amp; Ekspor</h3>
        <p className="muted">Data tersimpan lokal di perangkat ini. Backup JSON bisa dipulihkan kapan pun, termasuk dari versi web Notia.</p>
        <div className="col-gap">
          <button className="btn primary full" onClick={exportJSON}>Unduh Backup JSON</button>
          <button className="btn ghost full" onClick={() => fileRef.current?.click()}>Pulihkan dari JSON</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void importJSON(f); e.target.value = ''; }} />
          <button className="btn ghost full" onClick={exportCSV}>Ekspor Transaksi CSV</button>
        </div>
      </div>
      <div className="card">
        <h3>Data</h3>
        {state.sample && <p className="muted">Data contoh sedang aktif.</p>}
        <button className="btn danger full" onClick={() => {
          if (confirm('Hapus SEMUA data Notia di perangkat ini? Tindakan ini tidak bisa dibatalkan.')) {
            setState({ ...defaultState(), dark: state.dark });
            setToast('Semua data dihapus. Mulai dari nol.');
          }
        }}>Hapus Semua Data</button>
      </div>
      <div className="brand-card">
        <NotiaLogo size={36} light />
        <div><Wordmark dark height={25} /><div className="tagline light">Notia v1.0.19 • Catat pemasukan &amp; pengeluaran harian</div></div>
      </div>
      <p className="muted note">Scan nota bekerja di perangkat (OCR lokal). Sinkron Google Sheets bersifat opsional — login dengan akun Google mana pun lewat menu Google Sheets.</p>
    </>
  );
}

function AmountInput({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <label className="field"><span>{label}</span>
      <span className="amount-wrap"><i>Rp</i>
        <input inputMode="numeric" placeholder="0" value={formatInput(value)}
          onChange={(e) => onChange(parseAmount(e.target.value))} />
      </span>
    </label>
  );
}

function ModalForm({ modal, state, close, save, onScan }: {
  modal: NonNullable<Modal>; state: NotiaState; close: () => void;
  save: (fn: (s: NotiaState) => NotiaState, msg: string) => void;
  onScan: () => void;
}) {
  const scan = modal.kind === 'tx' ? modal.scan : undefined;
  const editTx = modal.kind === 'tx' && modal.editId ? state.transactions.find((t) => t.id === modal.editId) : undefined;
  const [txType, setTxType] = useState<TxType>(editTx?.type ?? (modal.kind === 'tx' ? modal.preset ?? 'out' : 'out'));
  const [amount, setAmount] = useState(editTx?.amount ?? scan?.parsed.total ?? 0);
  const [categoryId, setCategoryId] = useState(editTx?.categoryId ?? state.categories.find((c) => c.kind === 'out' && c.name === scan?.parsed.categoryName)?.id ?? '');
  const [accountId, setAccountId] = useState(editTx?.accountId ?? state.accounts[0]?.id ?? '');
  const [toAccountId, setToAccountId] = useState(editTx?.toAccountId ?? state.accounts.find((a) => a.id !== (editTx?.accountId ?? state.accounts[0]?.id))?.id ?? '');
  const [date, setDate] = useState(editTx?.date ?? scan?.parsed.dateISO ?? todayISO());
  const [note, setNote] = useState(editTx?.note ?? (scan
    ? [scan.parsed.merchant, scan.parsed.payment].filter(Boolean).join(' · ')
    : ''));

  const editAcc = modal.kind === 'account' && modal.editId ? state.accounts.find((a) => a.id === modal.editId) : undefined;
  const [accName, setAccName] = useState(editAcc?.name ?? '');
  const [accType, setAccType] = useState<AccountType>(editAcc?.type ?? 'Bank');
  const [accInitial, setAccInitial] = useState(editAcc?.initial ?? 0);

  const editBudget = modal.kind === 'budget' && modal.editId ? state.budgets.find((b) => b.id === modal.editId) : undefined;
  const [budgetCat, setBudgetCat] = useState(editBudget?.categoryId ?? state.categories.find((c) => c.kind === 'out')?.id ?? '');
  const [budgetAmt, setBudgetAmt] = useState(editBudget?.amount ?? 0);

  const editLiab = modal.kind === 'liability' && modal.editId ? state.liabilities.find((l) => l.id === modal.editId) : undefined;
  const editDebt = modal.kind === 'debt' && modal.editId ? state.debts.find((d) => d.id === modal.editId) : undefined;
  const [itemName, setItemName] = useState(editLiab?.name ?? editDebt?.name ?? '');
  const [itemTotal, setItemTotal] = useState(editLiab?.total ?? editDebt?.total ?? 0);
  const [itemPaid, setItemPaid] = useState(editLiab?.paid ?? editDebt?.paid ?? 0);
  const [itemDue, setItemDue] = useState(editLiab?.dueDate ?? editDebt?.dueDate ?? todayISO());
  const [debtKind, setDebtKind] = useState<'hutang' | 'piutang'>(editDebt?.kind ?? 'hutang');

  const editRec = modal.kind === 'recurring' && modal.editId ? state.recurring.find((r) => r.id === modal.editId) : undefined;
  const [recName, setRecName] = useState(editRec?.name ?? '');
  const [recType, setRecType] = useState<'in' | 'out'>(editRec?.type ?? 'out');
  const [recAmt, setRecAmt] = useState(editRec?.amount ?? 0);
  const [recCat, setRecCat] = useState(editRec?.categoryId ?? '');
  const [recAcc, setRecAcc] = useState(editRec?.accountId ?? state.accounts[0]?.id ?? '');
  const [recFreq, setRecFreq] = useState<Recurring['freq']>(editRec?.freq ?? 'bulanan');
  const [recDate, setRecDate] = useState(editRec?.nextDate ?? todayISO());

  const [error, setError] = useState('');
  const catsFor = (kind: 'in' | 'out') => state.categories.filter((c) => c.kind === kind).sort((a, b) => a.order - b.order);

  const title = modal.kind === 'tx' ? `${editTx ? 'Ubah' : 'Tambah'} ${TX_LABEL[txType]}`
    : modal.kind === 'account' ? `${editAcc ? 'Ubah' : 'Tambah'} Akun`
    : modal.kind === 'budget' ? `${editBudget ? 'Ubah' : 'Tambah'} Anggaran`
    : modal.kind === 'liability' ? `${editLiab ? 'Ubah' : 'Tambah'} Cicilan`
    : modal.kind === 'debt' ? `${editDebt ? 'Ubah' : 'Tambah'} Hutang/Piutang`
    : `${editRec ? 'Ubah' : 'Tambah'} Transaksi Berulang`;

  const submit = () => {
    if (modal.kind === 'tx') {
      if (!amount) return setError('Nominal harus lebih dari 0.');
      if (!accountId) return setError('Pilih akun dulu.');
      if ((txType === 'in' || txType === 'out') && !categoryId) return setError('Pilih kategori dulu. Kategori bisa ditambah di Pengaturan → Kategori.');
      if ((txType === 'transfer' || txType === 'saving') && (!toAccountId || toAccountId === accountId)) return setError('Pilih akun tujuan yang berbeda.');
      if (scan && !editTx) {
        const dup = state.transactions.find((t) => t.type === 'out'
          && t.amount === amount && t.date === date
          && scan.parsed.merchant
          && (t.note.toLowerCase().includes(scan.parsed.merchant.toLowerCase())
            || t.receipt?.merchant?.toLowerCase() === scan.parsed.merchant.toLowerCase()));
        if (dup && !confirm(
          `Sepertinya nota ini sudah pernah dicatat: ${dup.note || 'Pengeluaran'} ${rp(dup.amount)} pada ${fmtDate(dup.date)}. Tetap simpan sebagai transaksi baru?`,
        )) return;
      }
      const tx: Tx = {
        id: editTx?.id ?? uid(), type: txType, amount,
        categoryId: txType === 'in' || txType === 'out' ? categoryId : undefined,
        accountId, toAccountId: txType === 'transfer' || txType === 'saving' ? toAccountId : undefined,
        date, note: note.trim(),
        createdAt: editTx ? editTx.createdAt : Date.now(),
        receipt: scan
          ? {
              image: scan.image, merchant: scan.parsed.merchant,
              payment: scan.parsed.payment, items: scan.parsed.items,
            }
          : editTx?.receipt,
      };
      save((s) => {
        if (editTx) s.transactions = s.transactions.map((t) => (t.id === tx.id ? tx : t));
        else s.transactions.push(tx);
        return s;
      }, `${TX_LABEL[txType]} ${rp(amount)} tercatat.`);
    } else if (modal.kind === 'account') {
      if (!accName.trim()) return setError('Nama akun wajib diisi.');
      const acc: Account = { id: editAcc?.id ?? uid(), name: accName.trim(), type: accType, initial: accInitial };
      save((s) => {
        if (editAcc) s.accounts = s.accounts.map((a) => (a.id === acc.id ? acc : a));
        else s.accounts.push(acc);
        return s;
      }, `Akun "${acc.name}" tersimpan.`);
    } else if (modal.kind === 'budget') {
      if (!budgetCat) return setError('Pilih kategori pengeluaran dulu.');
      if (!budgetAmt) return setError('Nominal anggaran harus lebih dari 0.');
      if (state.budgets.some((b) => b.categoryId === budgetCat && b.id !== editBudget?.id)) return setError('Kategori itu sudah punya anggaran.');
      const b: Budget = { id: editBudget?.id ?? uid(), categoryId: budgetCat, amount: budgetAmt };
      save((s) => {
        if (editBudget) s.budgets = s.budgets.map((x) => (x.id === b.id ? b : x));
        else s.budgets.push(b);
        return s;
      }, 'Anggaran tersimpan.');
    } else if (modal.kind === 'liability' || modal.kind === 'debt') {
      if (!itemName.trim()) return setError('Nama wajib diisi.');
      if (!itemTotal) return setError('Total harus lebih dari 0.');
      if (modal.kind === 'liability') {
        const l: Liability = { id: editLiab?.id ?? uid(), name: itemName.trim(), total: itemTotal, paid: Math.min(itemPaid, itemTotal), dueDate: itemDue };
        save((s) => {
          if (editLiab) s.liabilities = s.liabilities.map((x) => (x.id === l.id ? l : x));
          else s.liabilities.push(l);
          return s;
        }, 'Cicilan tersimpan.');
      } else {
        const d: Debt = { id: editDebt?.id ?? uid(), name: itemName.trim(), kind: debtKind, total: itemTotal, paid: Math.min(itemPaid, itemTotal), dueDate: itemDue };
        save((s) => {
          if (editDebt) s.debts = s.debts.map((x) => (x.id === d.id ? d : x));
          else s.debts.push(d);
          return s;
        }, 'Catatan tersimpan.');
      }
    } else if (modal.kind === 'recurring') {
      if (!recName.trim()) return setError('Nama jadwal wajib diisi.');
      if (!recAmt) return setError('Nominal harus lebih dari 0.');
      if (!recAcc) return setError('Pilih akun dulu.');
      if (!recCat) return setError('Pilih kategori dulu.');
      const r: Recurring = { id: editRec?.id ?? uid(), name: recName.trim(), type: recType, amount: recAmt, categoryId: recCat, accountId: recAcc, freq: recFreq, nextDate: recDate };
      save((s) => {
        if (editRec) s.recurring = s.recurring.map((x) => (x.id === r.id ? r : x));
        else s.recurring.push(r);
        return s;
      }, 'Jadwal berulang tersimpan.');
    }
  };

  return (
    <div className="overlay" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h3>{title}</h3><button className="icon-btn" aria-label="Tutup" onClick={close}><X size={18} /></button></div>
        {error && <p className="error-box">{error}</p>}

        {modal.kind === 'tx' && (
          <>
            <div className="tabs wrap">
              {(Object.keys(TX_LABEL) as TxType[]).map((t) => (
                <button key={t} className={txType === t ? 'tab active' : 'tab'} onClick={() => { setTxType(t); setCategoryId(''); }}>{TX_LABEL[t]}</button>
              ))}
            </div>
            {txType === 'out' && !editTx && !scan && (
              <button className="btn ghost full" onClick={onScan}>
                <ScanLine size={18} /> Scan Nota — isi otomatis dari foto
              </button>
            )}
            {scan && (
              <div className="summary-box">
                <strong className="h3-ic"><ReceiptText size={17} /> Hasil scan nota</strong>
                <p>
                  {scan.parsed.merchant || 'Merchant tidak terbaca'}
                  {scan.parsed.payment ? ` · ${scan.parsed.payment}` : ''}
                  {scan.parsed.items.length ? ` · ${scan.parsed.items.length} item terbaca` : ''}
                </p>
                {scan.parsed.warnings.map((w) => <p key={w} className="warn-text">{w}</p>)}
                <img className="receipt-preview small" src={scan.image} alt="Foto nota hasil scan" />
                <p className="muted">Cek nominal, kategori, akun, dan tanggal di bawah sebelum simpan. Foto nota ikut tersimpan sebagai lampiran.</p>
              </div>
            )}
            <AmountInput label="Nominal" value={amount} onChange={setAmount} />
            {(txType === 'in' || txType === 'out') && (
              <label className="field"><span>Kategori</span>
                <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">— Pilih kategori —</option>
                  {catsFor(txType).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                {!catsFor(txType).length && <small className="muted">Belum ada kategori. Tambahkan dulu di Pengaturan → Kategori.</small>}
              </label>
            )}
            <label className="field"><span>{txType === 'transfer' || txType === 'saving' ? 'Dari Akun' : 'Akun'}</span>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">— Pilih akun —</option>
                {state.accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type})</option>)}
              </select>
            </label>
            {(txType === 'transfer' || txType === 'saving') && (
              <label className="field"><span>{txType === 'saving' ? 'Ke Akun Tabungan' : 'Ke Akun'}</span>
                <select value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
                  <option value="">— Pilih akun tujuan —</option>
                  {state.accounts.filter((a) => a.id !== accountId).map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type})</option>)}
                </select>
              </label>
            )}
            <label className="field"><span>Tanggal</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label className="field"><span>Catatan</span><input placeholder="Contoh: Belanja mingguan" value={note} onChange={(e) => setNote(e.target.value)} /></label>
          </>
        )}

        {modal.kind === 'account' && (
          <>
            <label className="field"><span>Nama Akun</span><input placeholder="Contoh: BSI, Gaji, Dompet" value={accName} onChange={(e) => setAccName(e.target.value)} /></label>
            <label className="field"><span>Jenis</span>
              <select value={accType} onChange={(e) => setAccType(e.target.value as AccountType)}>
                {(['Bank', 'E-Wallet', 'Tunai', 'Tabungan', 'Investasi'] as AccountType[]).map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <AmountInput label="Saldo Awal" value={accInitial} onChange={setAccInitial} />
          </>
        )}

        {modal.kind === 'budget' && (
          <>
            <label className="field"><span>Kategori Pengeluaran</span>
              <select value={budgetCat} onChange={(e) => setBudgetCat(e.target.value)}>
                <option value="">— Pilih kategori —</option>
                {catsFor('out').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <AmountInput label="Anggaran per Bulan" value={budgetAmt} onChange={setBudgetAmt} />
          </>
        )}

        {(modal.kind === 'liability' || modal.kind === 'debt') && (
          <>
            {modal.kind === 'debt' && (
              <div className="tabs">
                <button className={debtKind === 'hutang' ? 'tab active' : 'tab'} onClick={() => setDebtKind('hutang')}>Hutang</button>
                <button className={debtKind === 'piutang' ? 'tab active' : 'tab'} onClick={() => setDebtKind('piutang')}>Piutang</button>
              </div>
            )}
            <label className="field"><span>Nama</span><input placeholder={modal.kind === 'liability' ? 'Contoh: Cicilan Motor' : 'Contoh: Pinjaman ke Budi'} value={itemName} onChange={(e) => setItemName(e.target.value)} /></label>
            <AmountInput label="Total" value={itemTotal} onChange={setItemTotal} />
            <AmountInput label="Sudah Dibayar" value={itemPaid} onChange={setItemPaid} />
            <label className="field"><span>Jatuh Tempo</span><input type="date" value={itemDue} onChange={(e) => setItemDue(e.target.value)} /></label>
          </>
        )}

        {modal.kind === 'recurring' && (
          <>
            <label className="field"><span>Nama Jadwal</span><input placeholder="Contoh: Bayar listrik" value={recName} onChange={(e) => setRecName(e.target.value)} /></label>
            <div className="tabs">
              <button className={recType === 'out' ? 'tab active' : 'tab'} onClick={() => { setRecType('out'); setRecCat(''); }}>Pengeluaran</button>
              <button className={recType === 'in' ? 'tab active' : 'tab'} onClick={() => { setRecType('in'); setRecCat(''); }}>Pemasukan</button>
            </div>
            <AmountInput label="Nominal" value={recAmt} onChange={setRecAmt} />
            <label className="field"><span>Kategori</span>
              <select value={recCat} onChange={(e) => setRecCat(e.target.value)}>
                <option value="">— Pilih kategori —</option>
                {catsFor(recType).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="field"><span>Akun</span>
              <select value={recAcc} onChange={(e) => setRecAcc(e.target.value)}>
                <option value="">— Pilih akun —</option>
                {state.accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type})</option>)}
              </select>
            </label>
            <div className="grid2">
              <label className="field"><span>Frekuensi</span>
                <select value={recFreq} onChange={(e) => setRecFreq(e.target.value as Recurring['freq'])}>
                  <option value="harian">Harian</option><option value="mingguan">Mingguan</option><option value="bulanan">Bulanan</option>
                </select>
              </label>
              <label className="field"><span>Jadwal Berikutnya</span><input type="date" value={recDate} onChange={(e) => setRecDate(e.target.value)} /></label>
            </div>
          </>
        )}

        <button className="btn primary full big" onClick={submit}>Simpan</button>
      </div>
    </div>
  );
}
