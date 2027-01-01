// Periode ringkasan & statistik: Harian / Mingguan / Bulanan / Kuartalan /
// Rentang. Satu definisi jendela tanggal dipakai bersama oleh ringkasan
// Beranda, grafik Pemasukan vs Pengeluaran, dan tab Statistik, agar
// pilihan periode benar-benar menggerakkan semua angka & grafik.
import type { Tx } from './store.ts';

export type Period = 'harian' | 'mingguan' | 'bulanan' | 'kuartalan' | 'rentang';
export const PERIODS: Period[] = ['harian', 'mingguan', 'bulanan', 'kuartalan', 'rentang'];
export const PERIOD_LABEL: Record<Period, string> = {
  harian: 'Harian', mingguan: 'Mingguan', bulanan: 'Bulanan',
  kuartalan: 'Kuartalan', rentang: 'Rentang',
};

export interface DateRange { from: string; to: string }

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const DAYS_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export const isoOf = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseISO = (iso: string): Date => new Date(`${iso}T00:00:00`);
const addDays = (d: Date, n: number): Date => {
  const next = new Date(d);
  next.setDate(next.getDate() + n);
  return next;
};
export const fmtShort = (iso: string): string => {
  const d = parseISO(iso);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
};

/** Jendela tanggal periode terpilih (inklusif kedua ujungnya). */
export function periodRange(period: Period, ref = new Date(), custom?: DateRange): DateRange {
  const today = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  switch (period) {
    case 'harian':
      return { from: isoOf(today), to: isoOf(today) };
    case 'mingguan':
      return { from: isoOf(addDays(today, -6)), to: isoOf(today) };
    case 'bulanan': {
      const first = new Date(today.getFullYear(), today.getMonth(), 1);
      const last = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      return { from: isoOf(first), to: isoOf(last) };
    }
    case 'kuartalan': {
      const q = Math.floor(today.getMonth() / 3);
      const first = new Date(today.getFullYear(), q * 3, 1);
      const last = new Date(today.getFullYear(), q * 3 + 3, 0);
      return { from: isoOf(first), to: isoOf(last) };
    }
    case 'rentang': {
      const fallback = periodRange('bulanan', ref);
      let from = custom?.from || fallback.from;
      let to = custom?.to || isoOf(today);
      if (from > to) [from, to] = [to, from];
      return { from, to };
    }
  }
}

export function periodLabel(period: Period, ref = new Date(), custom?: DateRange): string {
  const { from, to } = periodRange(period, ref, custom);
  if (period === 'harian') return `Hari ini · ${fmtShort(from)} ${parseISO(from).getFullYear()}`;
  if (period === 'bulanan') return `${MONTHS_SHORT[ref.getMonth()]} ${ref.getFullYear()}`;
  if (period === 'kuartalan') return `Kuartal ${Math.floor(ref.getMonth() / 3) + 1} ${ref.getFullYear()} · ${fmtShort(from)} – ${fmtShort(to)}`;
  return `${fmtShort(from)} – ${fmtShort(to)} ${parseISO(to).getFullYear()}`;
}

export const inRange = (iso: string, range: DateRange): boolean =>
  iso >= range.from && iso <= range.to;

export function totalsInRange(
  transactions: Tx[], range: DateRange,
): { income: number; expense: number; net: number } {
  let income = 0, expense = 0;
  for (const t of transactions) {
    if (!inRange(t.date, range)) continue;
    if (t.type === 'in') income += t.amount;
    if (t.type === 'out') expense += t.amount;
  }
  return { income, expense, net: income - expense };
}

export interface ChartBucket { label: string; income: number; expense: number }

/**
 * Kelompok batang grafik mengikuti periode:
 * - harian: 1 kelompok hari ini
 * - mingguan: 7 hari terakhir, per hari
 * - bulanan: per minggu dalam bulan (Mg 1–5)
 * - kuartalan: per bulan dalam kuartal
 * - rentang: per hari (≤14 hari), per minggu (≤70 hari), selain itu per bulan
 */
export function chartBuckets(
  transactions: Tx[], period: Period, ref = new Date(), custom?: DateRange,
): ChartBucket[] {
  const range = periodRange(period, ref, custom);
  const buckets: (ChartBucket & { from: string; to: string })[] = [];
  const push = (label: string, from: Date, to: Date) =>
    buckets.push({ label, income: 0, expense: 0, from: isoOf(from), to: isoOf(to) });

  if (period === 'harian') {
    push('Hari ini', parseISO(range.from), parseISO(range.to));
  } else if (period === 'mingguan') {
    for (let i = 0; i < 7; i++) {
      const day = addDays(parseISO(range.from), i);
      push(DAYS_SHORT[day.getDay()], day, day);
    }
  } else if (period === 'bulanan') {
    const first = parseISO(range.from);
    const last = parseISO(range.to);
    for (let w = 0; w < 5; w++) {
      const from = addDays(first, w * 7);
      if (from > last) break;
      const to = addDays(from, 6) > last ? last : addDays(from, 6);
      push(`Mg ${w + 1}`, from, to);
    }
  } else if (period === 'kuartalan') {
    const first = parseISO(range.from);
    for (let m = 0; m < 3; m++) {
      const from = new Date(first.getFullYear(), first.getMonth() + m, 1);
      const to = new Date(first.getFullYear(), first.getMonth() + m + 1, 0);
      push(MONTHS_SHORT[from.getMonth()], from, to);
    }
  } else {
    const from = parseISO(range.from);
    const to = parseISO(range.to);
    const days = Math.round((to.getTime() - from.getTime()) / 86400000) + 1;
    if (days <= 14) {
      for (let i = 0; i < days; i++) {
        const day = addDays(from, i);
        push(fmtShort(isoOf(day)), day, day);
      }
    } else if (days <= 70) {
      for (let start = from, w = 1; start <= to; start = addDays(start, 7), w++) {
        const end = addDays(start, 6) > to ? to : addDays(start, 6);
        push(`Mg ${w}`, start, end);
      }
    } else {
      for (
        let cursor = new Date(from.getFullYear(), from.getMonth(), 1);
        cursor <= to;
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)
      ) {
        const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
        push(
          `${MONTHS_SHORT[cursor.getMonth()]} ${String(cursor.getFullYear()).slice(2)}`,
          cursor < from ? from : cursor,
          monthEnd > to ? to : monthEnd,
        );
      }
    }
  }

  for (const t of transactions) {
    if (t.type !== 'in' && t.type !== 'out') continue;
    const bucket = buckets.find((b) => t.date >= b.from && t.date <= b.to);
    if (!bucket) continue;
    if (t.type === 'in') bucket.income += t.amount;
    else bucket.expense += t.amount;
  }
  return buckets.map(({ label, income, expense }) => ({ label, income, expense }));
}
