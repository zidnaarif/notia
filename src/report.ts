// Laporan keuangan per rentang tanggal: perhitungan murni dari state,
// ekspor PDF bergrafik (jsPDF, digambar vektor) dan Excel .xlsx (zip+XML
// ditulis manual, tanpa dependensi tambahan). Semua berjalan offline di
// perangkat. Format mengikuti contoh laporan yang disetujui user:
// header logo+wordmark, tabel Ringkasan, Ringkasan Grafik ±setengah
// halaman (batang + donut berdampingan, strip saldo berjalan), lalu tabel
// Saldo per Akun, Pengeluaran per Kategori, Anggaran vs Realisasi, dan
// Transaksi lengkap. Font semua tabel satu ukuran seragam.
import type { jsPDF } from 'jspdf';
import type { NotiaState, Tx } from './store.ts';
import { fmtDate, rp, todayISO } from './store.ts';

export interface ReportRange { from: string; to: string }

export interface ReportBucket { label: string; income: number; expense: number }
export interface ReportCategory { name: string; total: number; pct: number }
export interface ReportAccountRow {
  name: string; type: string; opening: number; closing: number;
}
export interface ReportBudgetRow {
  name: string; budget: number; monthlyBudget: number; realized: number;
  remaining: number; pct: number;
}
export interface ReportTxRow {
  date: string; typeLabel: string; type: Tx['type']; category: string;
  account: string; toAccount: string; amount: number; signedAmount: number;
  note: string;
}
export interface ReportData {
  from: string; to: string; periodLabel: string;
  openingBalance: number; closingBalance: number;
  income: number; expense: number; net: number;
  savingTotal: number; savingRatio: number; // persen, 1 desimal
  txCount: number;
  accounts: ReportAccountRow[];
  expenseByCategory: ReportCategory[];
  budgets: ReportBudgetRow[];
  budgetMonths: number;
  buckets: ReportBucket[];
  bucketKind: 'minggu' | 'bulan';
  balanceSeries: { date: string; balance: number }[];
  transactions: ReportTxRow[];
}

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu',
  'Sep', 'Okt', 'Nov', 'Des'];
const TX_LABEL: Record<Tx['type'], string> = {
  in: 'Pemasukan', out: 'Pengeluaran', transfer: 'Transfer', saving: 'Tabungan',
};
// Palet donut yang sama dengan donut aplikasi.
export const REPORT_PALETTE = ['#1E88E5', '#FF7043', '#26A69A', '#AB47BC',
  '#EF5350', '#66BB6A', '#FFA726', '#5C6BC0', '#EC407A', '#8D6E63',
  '#26C6DA', '#9CCC65'];

const parseISO = (iso: string): Date => new Date(`${iso}T00:00:00`);
const isoOf = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number): Date => {
  const next = new Date(d); next.setDate(next.getDate() + n); return next;
};
const dayDiff = (a: string, b: string): number =>
  Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86400000);

/** Label periode manusiawi: "Januari 2027" bila tepat satu bulan kalender,
 *  selain itu "01/01/2027 – 15/02/2027". */
export function reportPeriodLabel(from: string, to: string): string {
  const f = parseISO(from); const t = parseISO(to);
  const lastDay = new Date(f.getFullYear(), f.getMonth() + 1, 0).getDate();
  if (f.getDate() === 1 && f.getFullYear() === t.getFullYear()
    && f.getMonth() === t.getMonth() && t.getDate() === lastDay) {
    return `${MONTHS[f.getMonth()]} ${f.getFullYear()}`;
  }
  if (from === to) return fmtDate(from);
  return `${fmtDate(from)} – ${fmtDate(to)}`;
}

export type ReportPreset = 'bulan-ini' | 'bulan-lalu' | '3-bulan' | 'tahun-ini' | 'semua';
export const REPORT_PRESETS: { id: ReportPreset; label: string }[] = [
  { id: 'bulan-ini', label: 'Bulan ini' },
  { id: 'bulan-lalu', label: 'Bulan lalu' },
  { id: '3-bulan', label: '3 bulan terakhir' },
  { id: 'tahun-ini', label: 'Tahun ini' },
  { id: 'semua', label: 'Semua' },
];

/** Rentang preset cepat. Bulan ini/lalu = bulan kalender penuh agar
 *  transaksi bertanggal di dalam bulan itu ikut tertarik. */
export function presetRange(preset: ReportPreset, state: NotiaState, ref = new Date()): ReportRange {
  const y = ref.getFullYear(); const m = ref.getMonth();
  const monthStart = (yy: number, mm: number) => isoOf(new Date(yy, mm, 1));
  const monthEnd = (yy: number, mm: number) => isoOf(new Date(yy, mm + 1, 0));
  switch (preset) {
    case 'bulan-ini': return { from: monthStart(y, m), to: monthEnd(y, m) };
    case 'bulan-lalu': return { from: monthStart(y, m - 1), to: monthEnd(y, m - 1) };
    case '3-bulan': return { from: monthStart(y, m - 2), to: monthEnd(y, m) };
    case 'tahun-ini': return { from: `${y}-01-01`, to: `${y}-12-31` };
    case 'semua': {
      const dates = state.transactions.map((t) => t.date).sort();
      if (!dates.length) { const t = todayISO(); return { from: t, to: t }; }
      const today = todayISO();
      return { from: dates[0], to: dates[dates.length - 1] > today ? dates[dates.length - 1] : today };
    }
  }
}

export function validateRange(from: string, to: string): string | null {
  if (!from || !to) return 'Pilih tanggal mulai dan tanggal selesai dulu.';
  if (from > to) return 'Tanggal mulai tidak boleh setelah tanggal selesai.';
  return null;
}

/**
 * Hitung seluruh isi laporan untuk rentang inklusif [from, to].
 * Saldo awal = saldo sebelum rentang (saldo awal akun + transaksi sebelum
 * `from`); saldo akhir = saldo awal + arus kas rentang. Transfer/tabungan
 * antar akun tidak mengubah total, hanya memindahkan antar akun.
 */
export function buildReport(state: NotiaState, from: string, to: string): ReportData {
  const catName = (id?: string) => state.categories.find((c) => c.id === id)?.name ?? '';
  const accOf = (id?: string) => state.accounts.find((a) => a.id === id);
  const accName = (id?: string) => accOf(id)?.name ?? '';

  const sorted = [...state.transactions].sort((a, b) =>
    a.date.localeCompare(b.date) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
  const before = sorted.filter((t) => t.date < from);
  const inRange = sorted.filter((t) => t.date >= from && t.date <= to);

  // Saldo per akun: awal (sebelum rentang) dan akhir (setelah rentang).
  const openingByAcc = new Map<string, number>();
  const closingByAcc = new Map<string, number>();
  for (const a of state.accounts) {
    openingByAcc.set(a.id, a.initial);
    closingByAcc.set(a.id, a.initial);
  }
  const apply = (map: Map<string, number>, t: Tx) => {
    const add = (id: string | undefined, delta: number) => {
      if (id && map.has(id)) map.set(id, (map.get(id) ?? 0) + delta);
    };
    if (t.type === 'in') add(t.accountId, t.amount);
    else if (t.type === 'out') add(t.accountId, -t.amount);
    else { add(t.accountId, -t.amount); add(t.toAccountId, t.amount); }
  };
  for (const t of before) { apply(openingByAcc, t); apply(closingByAcc, t); }
  for (const t of inRange) apply(closingByAcc, t);

  const accounts: ReportAccountRow[] = state.accounts.map((a) => ({
    name: a.name, type: a.type,
    opening: openingByAcc.get(a.id) ?? 0,
    closing: closingByAcc.get(a.id) ?? 0,
  }));
  const openingBalance = accounts.reduce((s, a) => s + a.opening, 0);
  const closingBalance = accounts.reduce((s, a) => s + a.closing, 0);

  let income = 0; let expense = 0; let savingTotal = 0;
  const expenseCat = new Map<string, number>();
  for (const t of inRange) {
    if (t.type === 'in') income += t.amount;
    else if (t.type === 'out') {
      expense += t.amount;
      const name = catName(t.categoryId) || 'Lainnya';
      expenseCat.set(name, (expenseCat.get(name) ?? 0) + t.amount);
    } else if (t.type === 'saving'
      || (t.type === 'transfer' && accOf(t.toAccountId)?.type === 'Tabungan')) {
      savingTotal += t.amount;
    }
  }
  const net = income - expense;
  const expenseByCategory: ReportCategory[] = [...expenseCat.entries()]
    .map(([name, total]) => ({
      name, total,
      pct: expense > 0 ? Math.round((total / expense) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.total - a.total);

  // Anggaran bulanan yang berlaku: realisasi rentang dibandingkan dengan
  // anggaran per bulan × jumlah bulan kalender yang disentuh rentang.
  const f = parseISO(from); const tEnd = parseISO(to);
  const budgetMonths = (tEnd.getFullYear() - f.getFullYear()) * 12
    + (tEnd.getMonth() - f.getMonth()) + 1;
  const budgets: ReportBudgetRow[] = state.budgets.map((b) => {
    const realized = inRange
      .filter((t) => t.type === 'out' && t.categoryId === b.categoryId)
      .reduce((s, t) => s + t.amount, 0);
    const budget = b.amount * budgetMonths;
    return {
      name: catName(b.categoryId) || 'Kategori',
      budget, monthlyBudget: b.amount, realized,
      remaining: budget - realized,
      pct: budget > 0 ? Math.round((realized / budget) * 100) : 0,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  // Kelompok batang: per minggu (potongan 7 hari dari awal rentang) untuk
  // rentang ≤ 62 hari, per bulan kalender untuk rentang lebih panjang.
  const totalDays = dayDiff(from, to) + 1;
  const bucketKind: 'minggu' | 'bulan' = totalDays <= 62 ? 'minggu' : 'bulan';
  const buckets: ReportBucket[] = [];
  if (bucketKind === 'minggu') {
    const count = Math.ceil(totalDays / 7);
    for (let i = 0; i < count; i++) {
      buckets.push({ label: `Mg ${i + 1}`, income: 0, expense: 0 });
    }
    for (const t of inRange) {
      const idx = Math.min(count - 1, Math.floor(dayDiff(from, t.date) / 7));
      if (t.type === 'in') buckets[idx].income += t.amount;
      else if (t.type === 'out') buckets[idx].expense += t.amount;
    }
  } else {
    const cursor = new Date(f.getFullYear(), f.getMonth(), 1);
    const keys: string[] = [];
    while (cursor <= tEnd) {
      keys.push(`${cursor.getFullYear()}-${cursor.getMonth()}`);
      buckets.push({
        label: `${MONTHS_SHORT[cursor.getMonth()]} ${String(cursor.getFullYear()).slice(2)}`,
        income: 0, expense: 0,
      });
      cursor.setMonth(cursor.getMonth() + 1);
    }
    for (const t of inRange) {
      const d = parseISO(t.date);
      const idx = keys.indexOf(`${d.getFullYear()}-${d.getMonth()}`);
      if (idx < 0) continue;
      if (t.type === 'in') buckets[idx].income += t.amount;
      else if (t.type === 'out') buckets[idx].expense += t.amount;
    }
  }

  // Saldo berjalan harian dalam rentang (transfer tidak mengubah total).
  const balanceSeries: { date: string; balance: number }[] = [];
  {
    let bal = openingBalance;
    let idx = 0;
    const step = totalDays > 186 ? Math.ceil(totalDays / 186) : 1;
    for (let d = 0; d < totalDays; d++) {
      const iso = isoOf(addDays(f, d));
      while (idx < inRange.length && inRange[idx].date === iso) {
        const t = inRange[idx++];
        if (t.type === 'in') bal += t.amount;
        else if (t.type === 'out') bal -= t.amount;
      }
      if (d % step === 0 || d === totalDays - 1) balanceSeries.push({ date: iso, balance: bal });
    }
  }

  const transactions: ReportTxRow[] = inRange.map((t) => ({
    date: t.date,
    type: t.type,
    typeLabel: TX_LABEL[t.type],
    category: t.type === 'in' || t.type === 'out' ? (catName(t.categoryId) || '-') : '-',
    account: accName(t.accountId) || '-',
    toAccount: accName(t.toAccountId) || '-',
    amount: t.amount,
    signedAmount: t.type === 'in' ? t.amount : t.type === 'out' ? -t.amount : t.amount,
    note: t.note,
  }));

  return {
    from, to, periodLabel: reportPeriodLabel(from, to),
    openingBalance, closingBalance, income, expense, net,
    savingTotal,
    savingRatio: income > 0 ? Math.round((savingTotal / income) * 1000) / 10 : 0,
    txCount: inRange.length,
    accounts, expenseByCategory, budgets, budgetMonths,
    buckets, bucketKind, balanceSeries, transactions,
  };
}

export const reportFileName = (r: ReportData, ext: 'pdf' | 'xlsx'): string =>
  `Laporan-Notia-${r.from}_sd_${r.to}.${ext}`;

const pctID = (n: number): string =>
  `${n.toFixed(1).replace('.', ',').replace(/,0$/, '')}%`;
const signedRp = (n: number): string => (n > 0 ? `+${rp(n)}` : rp(n));

// ---------------------------------------------------------------- PDF ----
export interface ReportPdfAssets {
  /** Data URL PNG logo & wordmark gambar asli (opsional). */
  logoDataUrl?: string;
  wordmarkDataUrl?: string;
  /** Base64 TTF Plus Jakarta Sans 400/700 (opsional; fallback Helvetica). */
  fontRegularBase64?: string;
  fontBoldBase64?: string;
}

const NAVY = '#062A4A'; const BLUE700 = '#0B5394'; const BLUE = '#1E88E5';
const RED = '#D92D20'; const MUTED = '#5B7186'; const BORDER = '#D7E9F8';
const ROW_ALT = '#EEF7FF';
const TABLE_FONT = 8.8; // satu ukuran seragam untuk SEMUA tabel

export async function buildReportPdf(r: ReportData, assets: ReportPdfAssets = {}): Promise<Uint8Array> {
  // jsPDF dimuat dinamis agar bundle utama tidak membengkak; chunk-nya
  // tetap terbundel di APK sehingga ekspor jalan offline.
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const pageW = 210; const pageH = 297; const margin = 14;
  const contentW = pageW - margin * 2;
  let font = 'helvetica';
  if (assets.fontRegularBase64 && assets.fontBoldBase64) {
    doc.addFileToVFS('PlusJakartaSans-Regular.ttf', assets.fontRegularBase64);
    doc.addFont('PlusJakartaSans-Regular.ttf', 'PlusJakartaSans', 'normal');
    doc.addFileToVFS('PlusJakartaSans-Bold.ttf', assets.fontBoldBase64);
    doc.addFont('PlusJakartaSans-Bold.ttf', 'PlusJakartaSans', 'bold');
    font = 'PlusJakartaSans';
  }
  const setFont = (size: number, bold = false, color = '#10243A') => {
    doc.setFont(font, bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(color);
  };
  let y = margin;
  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - margin - 8) { doc.addPage(); y = margin; }
  };

  // ----- Header (halaman pertama) -----
  if (assets.logoDataUrl) {
    try { doc.addImage(assets.logoDataUrl, 'PNG', margin, y, 13, 12.6); } catch { /* abaikan */ }
  }
  if (assets.wordmarkDataUrl) {
    try { doc.addImage(assets.wordmarkDataUrl, 'PNG', margin + 15.5, y + 2.2, 30, 9.6); } catch { /* abaikan */ }
  } else {
    setFont(20, true, NAVY); doc.text('Notia', margin + 15.5, y + 10);
  }
  y += 17;
  setFont(19, true, NAVY);
  doc.text('Laporan Keuangan', margin, y + 6);
  y += 11;
  setFont(9.5, false, MUTED);
  doc.text(`Periode: ${r.periodLabel} (${fmtDate(r.from)} – ${fmtDate(r.to)})`
    + ' • Dibuat dengan Notia — Catat pemasukan & pengeluaran harian', margin, y + 3);
  y += 6.5;
  doc.setDrawColor(BLUE); doc.setLineWidth(0.7);
  doc.line(margin, y, margin + contentW, y);
  y += 6;

  // ----- Tabel generik (font seragam) -----
  interface Col { title: string; width: number; align?: 'left' | 'right' | 'center' }
  interface Cell { text: string; color?: string; bold?: boolean }
  const drawTable = (title: string, cols: Col[], rows: Cell[][], note?: string) => {
    ensureSpace(14 + Math.min(rows.length, 3) * 6.2);
    setFont(12.5, true, NAVY);
    doc.text(title, margin, y + 4.5);
    y += 8;
    const drawHead = () => {
      doc.setFillColor(BLUE700);
      doc.rect(margin, y, contentW, 7, 'F');
      setFont(TABLE_FONT, true, '#FFFFFF');
      let x = margin;
      for (const c of cols) {
        const tx = c.align === 'right' ? x + c.width - 2
          : c.align === 'center' ? x + c.width / 2 : x + 2;
        doc.text(c.title, tx, y + 4.8, { align: c.align ?? 'left' });
        x += c.width;
      }
      y += 7;
    };
    drawHead();
    rows.forEach((row, ri) => {
      // Tinggi baris mengikuti sel terpanjang yang membungkus.
      const wrapped = row.map((cell, ci) => {
        setFont(TABLE_FONT, !!cell.bold);
        return doc.splitTextToSize(cell.text || '-', cols[ci].width - 4) as string[];
      });
      const lines = Math.max(1, ...wrapped.map((w) => w.length));
      const rowH = Math.max(6.2, lines * 3.6 + 2.4);
      if (y + rowH > pageH - margin - 8) { doc.addPage(); y = margin; drawHead(); }
      if (ri % 2 === 1) { doc.setFillColor(ROW_ALT); doc.rect(margin, y, contentW, rowH, 'F'); }
      doc.setDrawColor(BORDER); doc.setLineWidth(0.2);
      doc.line(margin, y + rowH, margin + contentW, y + rowH);
      let x = margin;
      row.forEach((cell, ci) => {
        setFont(TABLE_FONT, !!cell.bold, cell.color ?? '#10243A');
        const align = cols[ci].align ?? 'left';
        const tx = align === 'right' ? x + cols[ci].width - 2
          : align === 'center' ? x + cols[ci].width / 2 : x + 2;
        wrapped[ci].forEach((line: string, li: number) => {
          doc.text(line, tx, y + 4.4 + li * 3.6, { align });
        });
        x += cols[ci].width;
      });
      y += rowH;
    });
    if (note) {
      ensureSpace(6);
      setFont(8, false, MUTED);
      doc.text(note, margin, y + 4);
      y += 6;
    }
    y += 4;
  };

  // ----- Ringkasan -----
  drawTable('Ringkasan',
    [{ title: 'Keterangan', width: 122 }, { title: 'Nominal', width: 60, align: 'right' }],
    [
      [{ text: 'Total saldo awal periode' }, { text: rp(r.openingBalance), bold: true }],
      [{ text: 'Total pemasukan' }, { text: signedRp(r.income), color: BLUE700, bold: true }],
      [{ text: 'Total pengeluaran' }, { text: r.expense ? `-${rp(r.expense)}` : rp(0), color: RED, bold: true }],
      [{ text: 'Arus kas bersih' }, { text: signedRp(r.net), color: r.net < 0 ? RED : BLUE700, bold: true }],
      [{ text: 'Total saldo akhir periode' }, { text: rp(r.closingBalance), bold: true }],
      [{ text: 'Tabungan periode ini (transfer ke Tabungan)' }, { text: rp(r.savingTotal) }],
      [{ text: 'Rasio tabungan dari pemasukan' }, { text: pctID(r.savingRatio) }],
    ],
    r.txCount === 0 ? 'Tidak ada transaksi pada rentang ini; angka di atas adalah saldo berjalan.' : undefined);

  // ----- Ringkasan Grafik (±setengah halaman) -----
  ensureSpace(86);
  setFont(12.5, true, NAVY);
  doc.text('Ringkasan Grafik', margin, y + 4.5);
  y += 8;
  const colW = (contentW - 6) / 2;
  const chartTop = y;
  const chartH = 46;
  drawBarChart(doc, r, margin, chartTop, colW, chartH, setFont);
  drawDonutChart(doc, r, margin + colW + 6, chartTop, colW, chartH, setFont);
  y = chartTop + chartH + 3;
  drawBalanceStrip(doc, r, margin, y, contentW, 27, setFont);
  y += 27 + 6;

  // ----- Saldo per Akun -----
  drawTable('Saldo per Akun',
    [{ title: 'Akun', width: 62 }, { title: 'Jenis', width: 40 },
     { title: 'Saldo Awal', width: 40, align: 'right' },
     { title: 'Saldo Akhir', width: 40, align: 'right' }],
    [
      ...r.accounts.map((a) => [
        { text: a.name }, { text: a.type },
        { text: rp(a.opening) }, { text: rp(a.closing), bold: true },
      ]),
      [{ text: 'Total', bold: true }, { text: '' },
       { text: rp(r.openingBalance), bold: true },
       { text: rp(r.closingBalance), bold: true }],
    ]);

  // ----- Pengeluaran per Kategori -----
  drawTable('Pengeluaran per Kategori',
    [{ title: 'Kategori', width: 92 }, { title: 'Total', width: 50, align: 'right' },
     { title: '% Pengeluaran', width: 40, align: 'right' }],
    r.expenseByCategory.length
      ? [
          ...r.expenseByCategory.map((c) => [
            { text: c.name }, { text: rp(c.total) }, { text: pctID(c.pct) },
          ]),
          [{ text: 'Total pengeluaran', bold: true },
           { text: rp(r.expense), bold: true }, { text: '100%', bold: true }],
        ]
      : [[{ text: 'Tidak ada pengeluaran pada rentang ini' }, { text: rp(0) }, { text: '-' }]]);

  // ----- Anggaran vs Realisasi -----
  drawTable('Anggaran vs Realisasi',
    [{ title: 'Kategori', width: 46 }, { title: 'Anggaran', width: 38, align: 'right' },
     { title: 'Realisasi', width: 38, align: 'right' },
     { title: 'Sisa', width: 34, align: 'right' },
     { title: 'Terpakai', width: 26, align: 'right' }],
    r.budgets.length
      ? r.budgets.map((b) => [
          { text: b.name }, { text: rp(b.budget) }, { text: rp(b.realized) },
          { text: rp(b.remaining), color: b.remaining < 0 ? RED : undefined },
          { text: `${b.pct}%`, color: b.pct >= 100 ? RED : undefined, bold: b.pct >= 90 },
        ])
      : [[{ text: 'Belum ada anggaran bulanan' }, { text: '-' }, { text: '-' }, { text: '-' }, { text: '-' }]],
    r.budgetMonths > 1
      ? `Anggaran = anggaran bulanan × ${r.budgetMonths} bulan kalender dalam rentang.`
      : 'Anggaran = anggaran bulanan yang berlaku.');

  // ----- Transaksi lengkap -----
  drawTable(`Transaksi ${r.periodLabel}`,
    [{ title: 'Tanggal', width: 24 }, { title: 'Jenis', width: 26 },
     { title: 'Kategori', width: 30 }, { title: 'Akun', width: 24 },
     { title: 'Akun Tujuan', width: 24 },
     { title: 'Nominal', width: 28, align: 'right' },
     { title: 'Catatan', width: 26 }],
    r.transactions.length
      ? r.transactions.map((t) => [
          { text: fmtDate(t.date) },
          { text: t.typeLabel },
          { text: t.category },
          { text: t.account },
          { text: t.toAccount },
          {
            text: t.type === 'in' ? `+${rp(t.amount)}`
              : t.type === 'out' ? `-${rp(t.amount)}` : rp(t.amount),
            color: t.type === 'in' ? BLUE700 : t.type === 'out' ? RED : undefined,
            bold: t.type === 'in' || t.type === 'out',
          },
          { text: t.note || '-' },
        ])
      : [[{ text: '-' }, { text: 'Tidak ada transaksi pada rentang ini' },
          { text: '-' }, { text: '-' }, { text: '-' }, { text: '-' }, { text: '-' }]]);

  // ----- Footer tiap halaman -----
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    setFont(8, false, MUTED);
    doc.text(`Laporan Notia — ${r.periodLabel}`, margin, pageH - 9);
    doc.text(`Halaman ${p} dari ${pages}`, margin + contentW, pageH - 9, { align: 'right' });
  }
  return new Uint8Array(doc.output('arraybuffer'));
}

type SetFont = (size: number, bold?: boolean, color?: string) => void;

const compactRp = (n: number, max = n): string => {
  if (max >= 1000000) {
    return (n / 1000000).toFixed(2).replace(/0$/, '').replace(/\.$/, '').replace('.', ',');
  }
  if (n >= 1000) return `${Math.round(n / 1000)}rb`;
  return String(Math.round(n));
};

function drawBarChart(doc: jsPDF, r: ReportData, x: number, y: number,
  w: number, h: number, setFont: SetFont) {
  setFont(10, true, NAVY);
  doc.text(r.bucketKind === 'minggu'
    ? 'Pemasukan vs Pengeluaran per Minggu'
    : 'Pemasukan vs Pengeluaran per Bulan', x, y + 4);
  // Legenda
  const ly = y + 7.5;
  doc.setFillColor(BLUE); doc.rect(x, ly - 2.6, 3.4, 2.6, 'F');
  setFont(7.5, false, '#10243A'); doc.text('Pemasukan', x + 4.6, ly);
  const lx2 = x + 4.6 + doc.getTextWidth('Pemasukan') + 5;
  doc.setFillColor('#EF5350'); doc.rect(lx2, ly - 2.6, 3.4, 2.6, 'F');
  doc.text('Pengeluaran', lx2 + 4.6, ly);
  const plotTop = y + 13; const plotBottom = y + h - 5;
  const axisX = x + 9; const plotW = w - 11;
  const max = Math.max(1, ...r.buckets.flatMap((b) => [b.income, b.expense]));
  // Garis bantu + label sumbu (juta Rp bila cukup besar)
  setFont(7, false, MUTED);
  for (let i = 0; i <= 3; i++) {
    const gy = plotBottom - ((plotBottom - plotTop) * i) / 3;
    doc.setDrawColor(BORDER); doc.setLineWidth(0.2);
    doc.line(axisX, gy, axisX + plotW, gy);
    const val = (max * i) / 3;
    doc.text(compactRp(val, max),
      axisX - 1.5, gy + 1, { align: 'right' });
  }
  if (max >= 1000000) {
    doc.text('Juta Rp', x, plotTop - 2.5);
  }
  const slot = plotW / Math.max(1, r.buckets.length);
  const barW = Math.min(7, slot * 0.32);
  r.buckets.forEach((b, i) => {
    const cx = axisX + slot * i + slot / 2;
    const ih = ((plotBottom - plotTop) * b.income) / max;
    const eh = ((plotBottom - plotTop) * b.expense) / max;
    if (b.income > 0) {
      doc.setFillColor(BLUE);
      doc.rect(cx - barW - 0.4, plotBottom - ih, barW, ih, 'F');
      setFont(7, false, BLUE700);
      doc.text(compactRp(b.income, max), cx - barW / 2 - 0.4, plotBottom - ih - 1.2, { align: 'center' });
    }
    if (b.expense > 0) {
      doc.setFillColor('#EF5350');
      doc.rect(cx + 0.4, plotBottom - eh, barW, eh, 'F');
      setFont(7, false, RED);
      doc.text(compactRp(b.expense, max), cx + barW / 2 + 0.4, plotBottom - eh - 1.2, { align: 'center' });
    }
    setFont(7.5, false, MUTED);
    doc.text(b.label, cx, plotBottom + 4, { align: 'center' });
  });
}

function drawDonutChart(doc: jsPDF, r: ReportData, x: number, y: number,
  w: number, h: number, setFont: SetFont) {
  setFont(10, true, NAVY);
  doc.text('Pengeluaran per Kategori', x, y + 4);
  const cats = r.expenseByCategory.slice(0, 8);
  const rest = r.expenseByCategory.slice(8);
  const slices = rest.length
    ? [...cats, {
        name: 'Lainnya',
        total: rest.reduce((s, c) => s + c.total, 0),
        pct: Math.round(rest.reduce((s, c) => s + c.pct, 0) * 10) / 10,
      }]
    : cats;
  const cx = x + 21; const cy = y + 13 + (h - 13) / 2;
  const radius = 16.5; const inner = 10.5;
  if (!slices.length || r.expense === 0) {
    doc.setFillColor(BORDER);
    doc.circle(cx, cy, radius, 'F');
    doc.setFillColor('#FFFFFF');
    doc.circle(cx, cy, inner, 'F');
    setFont(7, false, MUTED);
    doc.text('Pengeluaran', cx, cy - 1, { align: 'center' });
    doc.text(rp(0), cx, cy + 3.4, { align: 'center' });
    setFont(8, false, MUTED);
    doc.text('Tidak ada pengeluaran', x + 42, cy, {});
    return;
  }
  let angle = -Math.PI / 2;
  slices.forEach((s, i) => {
    const sweep = (s.total / r.expense) * Math.PI * 2;
    const steps = Math.max(2, Math.ceil(sweep / (Math.PI / 90)));
    const pts: [number, number][] = [];
    for (let k = 0; k <= steps; k++) {
      const a = angle + (sweep * k) / steps;
      pts.push([cx + radius * Math.cos(a), cy + radius * Math.sin(a)]);
    }
    doc.setFillColor(REPORT_PALETTE[i % REPORT_PALETTE.length]);
    // Wedge dari titik tengah mengikuti busur, lalu lubang putih di
    // tengah digambar sekali di akhir agar jadi cincin donut.
    doc.lines(
      [
        [pts[0][0] - cx, pts[0][1] - cy] as [number, number],
        ...pts.slice(1).map((p, k) => [p[0] - pts[k][0], p[1] - pts[k][1]] as [number, number]),
      ],
      cx, cy, [1, 1], 'F', true,
    );
    angle += sweep;
  });
  doc.setFillColor('#FFFFFF');
  doc.circle(cx, cy, inner, 'F');
  // Angka tengah harus muat di dalam lubang donut.
  const totalText = rp(r.expense);
  let size = 8.5;
  setFont(size, true, NAVY);
  while (doc.getTextWidth(totalText) > inner * 2 - 2 && size > 5.5) {
    size -= 0.5; setFont(size, true, NAVY);
  }
  setFont(7, false, MUTED);
  doc.text('Pengeluaran', cx, cy - 1.2, { align: 'center' });
  setFont(size, true, NAVY);
  doc.text(totalText, cx, cy + 3.6, { align: 'center' });
  // Legenda
  const lx = x + 42;
  let ly = y + 16;
  slices.forEach((s, i) => {
    doc.setFillColor(REPORT_PALETTE[i % REPORT_PALETTE.length]);
    doc.rect(lx, ly - 2.6, 3.2, 3.2, 'F');
    setFont(7.5, false, '#10243A');
    const label = `${s.name} ${pctID(s.pct)}`;
    doc.text(doc.splitTextToSize(label, w - 47)[0] as string, lx + 4.6, ly);
    ly += 4.6;
  });
}

function drawBalanceStrip(doc: jsPDF, r: ReportData, x: number, y: number,
  w: number, h: number, setFont: SetFont) {
  setFont(10, true, NAVY);
  doc.text('Saldo Berjalan', x, y + 4);
  const plotTop = y + 7; const plotBottom = y + h - 4.5;
  const series = r.balanceSeries.length
    ? r.balanceSeries
    : [{ date: r.from, balance: r.openingBalance }, { date: r.to, balance: r.closingBalance }];
  const values = series.map((p) => p.balance);
  let min = Math.min(...values); let max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const pad = (max - min) * 0.12; min -= pad; max += pad;
  const px = (i: number) => x + (series.length === 1 ? w / 2 : (w * i) / (series.length - 1));
  const py = (v: number) => plotBottom - ((v - min) / (max - min)) * (plotBottom - plotTop);
  // Area + garis
  const pts = series.map((p, i) => [px(i), py(p.balance)] as [number, number]);
  doc.setFillColor('#BBDEFB');
  const area: [number, number][] = [
    ...pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]] as [number, number]),
    [0, plotBottom - pts[pts.length - 1][1]],
    [x - pts[pts.length - 1][0], 0],
  ];
  doc.lines(area, pts[0][0], pts[0][1], [1, 1], 'F', true);
  doc.setDrawColor(BLUE); doc.setLineWidth(0.55);
  for (let i = 1; i < pts.length; i++) doc.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  doc.setFillColor(BLUE700);
  doc.circle(pts[0][0], pts[0][1], 0.9, 'F');
  doc.circle(pts[pts.length - 1][0], pts[pts.length - 1][1], 0.9, 'F');
  setFont(7.5, false, MUTED);
  doc.text(`${fmtDate(r.from)} • ${rp(r.openingBalance)}`, x, y + h - 0.5);
  doc.text(`${fmtDate(r.to)} • ${rp(r.closingBalance)}`, x + w, y + h - 0.5, { align: 'right' });
}

// --------------------------------------------------------------- Excel ---
// .xlsx ditulis manual: zip (stored, tanpa kompresi) berisi XML Office
// Open XML. Nominal sebagai angka dengan format ribuan '#,##0'.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
const crc32 = (data: Uint8Array): number => {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function zipStored(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const nameBytes = encoder.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8
    local.setUint16(8, 0, true); // stored
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, f.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, f.data.length, true);
    cen.setUint32(24, f.data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + f.data.length;
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let pos = 0;
  for (const c of [...chunks, ...central, new Uint8Array(end.buffer)]) {
    out.set(c, pos); pos += c.length;
  }
  return out;
}

const xmlEsc = (s: string): string => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');
const colLetter = (i: number): string => {
  let s = ''; let n = i + 1;
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
};

type XCell = string | number | { v: string | number; style: number };
// Style: 0 biasa, 1 kepala (biru+putih+tebal), 2 angka ribuan, 3 angka
// ribuan tebal, 4 tebal, 5 persen 1 desimal.
function sheetXml(rows: XCell[][], widths: number[]): string {
  const cols = widths.map((w, i) =>
    `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const body = rows.map((row, ri) => {
    const cells = row.map((cell, ci) => {
      const ref = `${colLetter(ci)}${ri + 1}`;
      const value = typeof cell === 'object' ? cell.v : cell;
      const style = typeof cell === 'object' ? cell.style : 0;
      const sAttr = style ? ` s="${style}"` : '';
      return typeof value === 'number'
        ? `<c r="${ref}"${sAttr}><v>${value}</v></c>`
        : `<c r="${ref}" t="inlineStr"${sAttr}><is><t xml:space="preserve">${xmlEsc(String(value))}</t></is></c>`;
    }).join('');
    return `<row r="${ri + 1}">${cells}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${body}</sheetData></worksheet>`;
}

export function buildReportXlsx(r: ReportData): Uint8Array {
  const head = (cells: string[]): XCell[] => cells.map((v) => ({ v, style: 1 }));
  const num = (v: number, bold = false): XCell => ({ v, style: bold ? 3 : 2 });

  const ringkasan: XCell[][] = [
    head(['Keterangan', 'Nominal']),
    ['Periode', `${r.periodLabel} (${fmtDate(r.from)} – ${fmtDate(r.to)})`],
    ['Total saldo awal periode', num(r.openingBalance, true)],
    ['Total pemasukan', num(r.income, true)],
    ['Total pengeluaran', num(-r.expense, true)],
    ['Arus kas bersih', num(r.net, true)],
    ['Total saldo akhir periode', num(r.closingBalance, true)],
    ['Tabungan periode ini (transfer ke Tabungan)', num(r.savingTotal)],
    [{ v: 'Rasio tabungan dari pemasukan', style: 0 }, { v: r.savingRatio / 100, style: 5 }],
    ['Jumlah transaksi', r.txCount],
    [],
    head(['Pengeluaran per Kategori', 'Total', '% Pengeluaran']),
    ...r.expenseByCategory.map((c) => [c.name, num(c.total), { v: c.pct / 100, style: 5 } as XCell]),
  ];
  const transaksi: XCell[][] = [
    head(['Tanggal', 'Jenis', 'Kategori', 'Akun', 'Akun Tujuan', 'Nominal', 'Catatan']),
    ...r.transactions.map((t) => [
      fmtDate(t.date), t.typeLabel, t.category, t.account, t.toAccount,
      num(t.signedAmount), t.note,
    ]),
  ];
  const akun: XCell[][] = [
    head(['Akun', 'Jenis', 'Saldo Awal', 'Saldo Akhir']),
    ...r.accounts.map((a) => [a.name, a.type, num(a.opening), num(a.closing, true)]),
    [{ v: 'Total', style: 4 }, '', num(r.openingBalance, true), num(r.closingBalance, true)],
  ];
  const anggaran: XCell[][] = [
    head(['Kategori', 'Anggaran', 'Realisasi', 'Sisa', 'Terpakai']),
    ...r.budgets.map((b) => [
      b.name, num(b.budget), num(b.realized), num(b.remaining),
      { v: b.pct / 100, style: 5 } as XCell,
    ]),
    ...(r.budgetMonths > 1
      ? [[`Catatan: Anggaran = anggaran bulanan × ${r.budgetMonths} bulan kalender dalam rentang.`]]
      : []),
  ];

  const sheets = [
    { name: 'Ringkasan', xml: sheetXml(ringkasan, [46, 22, 18]) },
    { name: 'Transaksi', xml: sheetXml(transaksi, [13, 14, 20, 18, 18, 16, 34]) },
    { name: 'Akun', xml: sheetXml(akun, [26, 16, 18, 18]) },
    { name: 'Anggaran', xml: sheetXml(anggaran, [26, 18, 18, 18, 14]) },
  ];
  const encoder = new TextEncoder();
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0"/><numFmt numFmtId="165" formatCode="0.0%"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B5394"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

  return zipStored([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
    { name: '_rels/.rels', data: encoder.encode(rels) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRels) },
    { name: 'xl/styles.xml', data: encoder.encode(styles) },
    ...sheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`, data: encoder.encode(s.xml),
    })),
  ]);
}
