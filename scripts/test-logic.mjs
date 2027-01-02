// Uji logika murni: parser nota, payload/parser Google Sheets, impor
// Gabungkan/Ganti Semua, dan konfigurasi sinkron per akun (ganti email).
// Jalankan: npm run test:logic
import assert from 'node:assert/strict';
import { parseReceiptText } from '../src/receipt.ts';
import {
  applyImport, buildSheetsPayload, extractSpreadsheetId, getAccountConfig,
  decideReconnect, parseSheetsData, previewImport, shouldAutoReconnect, withAccountConfig, withCurrentAccount,
} from '../src/sheets.ts';
import { accountBalance, defaultState, normalizeImportedState, sortTxNewestFirst } from '../src/store.ts';
import { chartBuckets, periodRange, totalsInRange } from '../src/period.ts';
import {
  buildReport, buildReportPdf, buildReportXlsx, presetRange, reportFileName,
  validateRange,
} from '../src/report.ts';

let passed = 0;
const pending = [];
const check = (name, fn) => { pending.push(Promise.resolve().then(fn).then(() => { passed++; console.log(`ok - ${name}`); })); };

// ---------- Parser nota ----------
const receiptText = `
WARUNG MAKAN BU TINI
Jl. Merdeka No. 12 Kediri
Tanggal: 01/01/2027 12:30
Nasi Ayam Geprek 25.000
Es Teh Manis 5.000
Mie Goreng Spesial 22.850
Kerupuk 2.000
Subtotal 54.850
Pajak 5.000
TOTAL BAYAR Rp 69.850
Tunai 100.000
Kembalian 30.150
QRIS
Terima kasih
`;
check('parser nota: total bayar, bukan subtotal/kembalian', () => {
  const r = parseReceiptText(receiptText, ['Makan & Minum', 'Belanja', 'Lainnya']);
  assert.equal(r.isReceipt, true);
  assert.equal(r.total, 69850);
  assert.match(r.merchant, /WARUNG MAKAN BU TINI/);
  assert.equal(r.dateISO, '2027-01-01');
  assert.equal(r.payment, 'QRIS');
  assert.equal(r.categoryName, 'Makan & Minum');
  assert.equal(r.items.length, 4);
});
check('parser nota: gambar bukan nota ditolak tanpa karangan nominal', () => {
  const r = parseReceiptText('halo dunia ini bukan nota sama sekali', ['Belanja']);
  assert.equal(r.isReceipt, false);
  assert.equal(r.total, undefined);
});

check('parser nota: OCR foto asli ber-bayangan (Sraung Coffee, kata kunci salah baca)', () => {
  // Teks persis hasil OCR varian adaptive-threshold atas foto nota asli user.
  const text = `po
fo ee Toe,
a eto
Bo Sraung Coffee re
K3 oi, aantaran 1 No. Ja, Banjara, Kec, Kota, Kota p - |
15 racirt, Jawa fimut, Kota Kediri, Jawa Timur, 64
Ne, 129 Na
Kan 08152952124 Tg
aa Queue Ho:41 aa 7 .
ra 4 a . 7 weer votes steers reese
tj Tas 2926 11:26
Dika 2 sept Number BAADWH
2-4 Oder ID ATHOO4|
wa 5.1) dame kak arif
Tg > Itacted By Sraung Coffee
2 1. Dine in
hog Jt Day xl Rp 28.000
LP Satotal - Rp 28.000
ia T-tet Rp 28.000 ,
Yea Rp 28.000
W Sraunayuntice
Yu 1 tes | | vo eee
a geword Mifi : fullaravica`;
  const r = parseReceiptText(text, ['Makan & Minum', 'Belanja']);
  assert.equal(r.isReceipt, true);
  assert.equal(r.total, 28000);
  assert.match(r.merchant, /Sraung Coffee/);
  assert.equal(r.categoryName, 'Makan & Minum');
});
check('parser nota: tanggal 31 Des 2026 dan 31 Dec 2026', () => {
  assert.equal(parseReceiptText('Sraung Coffee\n31 Des 2026 11:26\nTotal Rp 28.000').dateISO, '2026-12-31');
  assert.equal(parseReceiptText('Sraung Coffee\n31 Dec 2026 11:26\nTotal Rp 28.000').dateISO, '2026-12-31');
});
check('parser nota: hanya subtotal terbaca jadi perkiraan total + peringatan', () => {
  const r = parseReceiptText('Kedai Kopi\nSubtotal Rp 28.000', ['Makan & Minum']);
  assert.equal(r.total, 28000);
  assert.ok(r.warnings.some((w) => /Subtotal/.test(w)));
});

// ---------- Payload & parser Sheets ----------
function sampleState() {
  const s = defaultState();
  s.accounts = [{ id: 'acc-1', name: 'BSI', type: 'Bank', initial: 1000000 }];
  s.transactions = [
    { id: 'tx-1', type: 'in', amount: 500000, categoryId: s.categories.find((c) => c.name === 'Gaji').id, accountId: 'acc-1', date: '2027-01-01', note: 'Gaji Januari' },
    { id: 'tx-2', type: 'out', amount: 69850, categoryId: s.categories.find((c) => c.name === 'Makan & Minum').id, accountId: 'acc-1', date: '2027-01-01', note: 'Warung Bu Tini' },
  ];
  s.budgets = [{ id: 'b-1', categoryId: s.categories.find((c) => c.name === 'Makan & Minum').id, amount: 1500000 }];
  s.liabilities = [{ id: 'l-1', name: 'Cicilan Motor', total: 12000000, paid: 3000000, dueDate: '2027-02-01' }];
  s.debts = [{ id: 'd-1', name: 'Pinjaman Budi', kind: 'hutang', total: 500000, paid: 100000, dueDate: '2027-02-15' }];
  s.recurring = [{ id: 'r-1', name: 'Bayar listrik', type: 'out', amount: 200000, categoryId: s.categories.find((c) => c.name === 'Tagihan').id, accountId: 'acc-1', freq: 'bulanan', nextDate: '2027-02-01' }];
  return s;
}
check('payload Sheets: 7 worksheet format Notia', () => {
  const payload = buildSheetsPayload(sampleState());
  assert.deepEqual(Object.keys(payload), [
    'Ringkasan', 'Transaksi', 'Akun', 'Kategori', 'Anggaran', 'Cicilan & Hutang', 'Berulang',
  ]);
  assert.equal(payload.Transaksi.length, 3);
  assert.equal(payload.Transaksi[1][2], 'Pemasukan');
});
check('parser Sheets: round-trip payload kembali jadi data', () => {
  const parsed = parseSheetsData(buildSheetsPayload(sampleState()));
  assert.equal(parsed.accounts.length, 1);
  assert.equal(parsed.transactions.length, 2);
  assert.equal(parsed.budgets.length, 1);
  assert.equal(parsed.liabilities.length, 1);
  assert.equal(parsed.debts.length, 1);
  assert.equal(parsed.recurring.length, 1);
  assert.equal(parsed.invalid.length, 0);
});
check('parser Sheets: format longgar + baris invalid dilaporkan', () => {
  const parsed = parseSheetsData({
    Transaksi: [
      ['ID', 'Tanggal', 'Jenis', 'Kategori', 'Akun', 'Akun Tujuan', 'Nominal', 'Catatan'],
      ['x1', '02/01/2027', 'pengeluaran', 'Kopi', 'Dompet', '', 'Rp45.000', 'Ngopi'],
      ['x2', 'bukan tanggal', 'Pengeluaran', 'Kopi', 'Dompet', '', '10000', 'Rusak'],
      ['x3', '03/01/2027', 'Aneh', 'Kopi', 'Dompet', '', '10000', 'Rusak'],
    ],
  });
  assert.equal(parsed.transactions.length, 1);
  assert.equal(parsed.transactions[0].amount, 45000);
  assert.equal(parsed.invalid.length, 2);
  assert.ok(parsed.accounts.some((a) => a.name === 'Dompet'));
  assert.ok(parsed.categories.some((c) => c.name === 'Kopi'));
});
check('impor Gabungkan: duplikat dilewati, tarik dua kali tidak menggandakan', () => {
  const state = sampleState();
  const parsed = parseSheetsData(buildSheetsPayload(state));
  const preview = previewImport(state, parsed);
  assert.equal(preview.duplicateTx, 2);
  const once = applyImport(state, parsed, 'merge');
  assert.equal(once.addedTx, 0);
  assert.equal(once.skippedTx, 2);
  const fresh = defaultState();
  const first = applyImport(fresh, parsed, 'merge');
  assert.equal(first.addedTx, 2);
  const second = applyImport(first.state, parsed, 'merge');
  assert.equal(second.addedTx, 0);
  assert.equal(second.state.transactions.length, 2);
});
check('impor Ganti Semua: data mengikuti isi sheet, konfigurasi Sheets dipertahankan', () => {
  const state = sampleState();
  state.sheets = {
    currentEmail: 'a@example.com',
    accounts: { 'a@example.com': { email: 'a@example.com', spreadsheetId: 'sheet-a', enabled: true } },
  };
  const parsed = parseSheetsData(buildSheetsPayload(sampleState()));
  const result = applyImport(state, parsed, 'replace');
  assert.equal(result.state.transactions.length, 2);
  assert.equal(result.state.sheets.accounts['a@example.com'].spreadsheetId, 'sheet-a');
});
check('extractSpreadsheetId dari link dan ID mentah', () => {
  assert.equal(
    extractSpreadsheetId('https://docs.google.com/spreadsheets/d/1AbC_dEf-1234567890/edit#gid=0'),
    '1AbC_dEf-1234567890',
  );
  assert.equal(extractSpreadsheetId('bukan link'), undefined);
});

// ---------- Multi-akun: ganti email, konfigurasi terpisah ----------
check('ganti akun: konfigurasi per email terpisah, data lokal utuh', () => {
  let state = sampleState();
  // Akun A login dan mengaktifkan sinkron ke spreadsheet-nya.
  let r = withCurrentAccount(state, 'Pengguna.A@Example.com');
  state = r.state;
  assert.equal(r.isNewAccount, true);
  assert.equal(state.sheets.currentEmail, 'pengguna.a@example.com');
  state = withAccountConfig(state, {
    email: 'pengguna.a@example.com', spreadsheetId: 'sheet-milik-a',
    spreadsheetTitle: 'Notia — Catatan Keuangan', enabled: true,
    lastSyncAt: '2027-01-01T00:00:00.000Z', lastStatus: 'success',
  });
  const txBefore = state.transactions.length;
  // Ganti ke akun B: tidak boleh memakai spreadsheet milik A.
  r = withCurrentAccount(state, 'pengguna.b@example.com');
  state = r.state;
  assert.equal(r.isNewAccount, true);
  assert.equal(r.config.spreadsheetId, undefined);
  assert.equal(r.config.enabled, false);
  assert.equal(state.transactions.length, txBefore);
  state = withAccountConfig(state, {
    email: 'pengguna.b@example.com', spreadsheetId: 'sheet-milik-b', enabled: true,
  });
  // Kembali ke akun A: konfigurasi lamanya masih ada, tidak tertukar B.
  r = withCurrentAccount(state, 'pengguna.a@example.com');
  assert.equal(r.isNewAccount, false);
  assert.equal(r.config.spreadsheetId, 'sheet-milik-a');
  assert.equal(getAccountConfig(r.state, 'pengguna.b@example.com').spreadsheetId, 'sheet-milik-b');
  assert.equal(r.state.transactions.length, txBefore);
});

// ---------- Impor backup Notia Space (web) -> skema APK ----------
check('impor Space: akun/kategori/transaksi/anggaran terpetakan, saldo terjaga, tanpa NaN', () => {
  const spaceBackup = {
    accounts: [
      { id: 'a-bank', name: 'Bank Contoh', kind: 'bank', initialBalance: 1000000, isSample: false },
      { id: 'a-ewallet', name: 'E-Wallet Contoh', kind: 'ewallet', initialBalance: 250000 },
      { id: 'a-cash', name: 'Dompet Contoh', kind: 'cash', initialBalance: 'Rp50.000' },
      { id: 'a-rusak', name: 'Akun Rusak', kind: 'aneh', initialBalance: 'bukan angka' },
    ],
    categories: [
      { id: 'c-gaji', name: 'Gaji', type: 'income', sortOrder: 0 },
      { id: 'c-makan', name: 'Makan & Minum', type: 'expense', sortOrder: 0 },
      { id: 'c-lain-in', name: 'Lainnya', type: 'income', sortOrder: 1 },
      { id: 'c-lain-out', name: 'Lainnya', type: 'expense', sortOrder: 1 },
    ],
    transactions: [
      { id: 't-1', type: 'income', amount: 500000, category: 'gaji', accountId: 'a-bank', date: '2027-01-01', title: 'Gaji Januari', note: 'dari kantor' },
      { id: 't-2', type: 'expense', amount: 69850, category: 'Makan & Minum', accountId: 'a-ewallet', date: '2027-01-02', title: 'Warung Contoh' },
      { id: 't-3', type: 'expense', amount: 45000, category: 'Coffee & Cafe', accountId: 'a-cash', date: '2027-01-03', note: 'Ngopi' },
      { id: 't-4', type: 'transfer', amount: 100000, accountId: 'a-bank', toAccountId: 'a-ewallet', date: '2027-01-04', title: 'Top up' },
      { id: 't-5', type: 'income', amount: 'bukan angka', category: 'Lainnya', accountId: 'a-bank', date: '2027-01-05' },
    ],
    budgets: [{ id: 'b-1', category: 'Makan & Minum', amount: 1500000 }],
    liabilities: [{ id: 'l-1', name: 'Cicilan Contoh', totalAmount: 12000000, paidAmount: 3000000, dueDate: '2027-02-01' }],
    debts: [{ id: 'd-1', name: 'Teman Contoh', type: 'receivable', amount: 200000, paid: 50000, dueDate: '2027-02-15' }],
    recurring: [{ id: 'r-1', name: 'Listrik', type: 'expense', amount: 200000, category: 'Tagihan', accountId: 'a-bank', frequency: 'monthly', nextDate: '2027-02-01' }],
    googleSheets: { enabled: true, spreadsheetId: 'sheet-space' },
    notificationReads: { 'notif-1': true, 'notif-2': false },
  };
  const s = normalizeImportedState(spaceBackup);
  assert.ok(s);
  // Akun: kind -> type, initialBalance -> initial, invalid -> 0
  assert.deepEqual(s.accounts.map((a) => [a.type, a.initial]), [
    ['Bank', 1000000], ['E-Wallet', 250000], ['Tunai', 50000], ['Bank', 0],
  ]);
  // Kategori: type -> kind, sortOrder -> order
  assert.equal(s.categories.find((c) => c.id === 'c-gaji').kind, 'in');
  assert.equal(s.categories.find((c) => c.id === 'c-makan').kind, 'out');
  // Transaksi: type terpetakan, nama kategori -> categoryId (case-insensitive,
  // 'Lainnya' pemasukan tidak tertukar dengan 'Lainnya' pengeluaran),
  // kategori tak dikenal dibuat baru, title+note digabung
  const tx = Object.fromEntries(s.transactions.map((t) => [t.id, t]));
  assert.equal(tx['t-1'].type, 'in');
  assert.equal(tx['t-1'].categoryId, 'c-gaji');
  assert.equal(tx['t-1'].note, 'Gaji Januari — dari kantor');
  assert.equal(tx['t-2'].type, 'out');
  assert.equal(tx['t-2'].categoryId, 'c-makan');
  const coffee = s.categories.find((c) => c.name === 'Coffee & Cafe');
  assert.ok(coffee && coffee.kind === 'out' && tx['t-3'].categoryId === coffee.id);
  assert.equal(tx['t-4'].type, 'transfer');
  assert.equal(tx['t-4'].toAccountId, 'a-ewallet');
  assert.equal(tx['t-5'].categoryId, 'c-lain-in');
  assert.equal(tx['t-5'].amount, 0);
  // Anggaran nama kategori -> categoryId; cicilan/hutang/berulang terpetakan
  assert.equal(s.budgets[0].categoryId, 'c-makan');
  assert.equal(s.budgets[0].amount, 1500000);
  assert.deepEqual([s.liabilities[0].total, s.liabilities[0].paid], [12000000, 3000000]);
  assert.equal(s.debts[0].kind, 'piutang');
  assert.equal(s.recurring[0].freq, 'bulanan');
  assert.equal(s.recurring[0].type, 'out');
  // googleSheets Space tidak dibawa; notificationReads terpetakan
  assert.deepEqual(s.sheets, { currentEmail: undefined, accounts: {} });
  assert.deepEqual(s.readNotifs, ['notif-1']);
  // Saldo terjaga persis dan tidak ada NaN di mana pun
  assert.equal(accountBalance(s, 'a-bank'), 1000000 + 500000 - 100000);
  assert.equal(accountBalance(s, 'a-ewallet'), 250000 - 69850 + 100000);
  assert.equal(accountBalance(s, 'a-cash'), 50000 - 45000);
  assert.ok(!JSON.stringify(s).includes('NaN'));
  for (const a of s.accounts) assert.ok(Number.isFinite(accountBalance(s, a.id)));
});
check('impor APK rusak sebagian: angka invalid jadi 0, tidak ada NaN', () => {
  const s = normalizeImportedState({
    accounts: [{ id: 'a1', name: 'BSI', type: 'Bank' }], // initial hilang
    categories: [{ id: 'c1', name: 'Gaji', kind: 'in', order: 'x' }],
    transactions: [
      { id: 't1', type: 'in', amount: null, categoryId: 'c1', accountId: 'a1', date: '2027-01-01', note: '' },
      { id: 't2', type: 'out', amount: 'Rp25.000', categoryId: 'tidak-ada', accountId: 'tidak-ada', date: '02/01/2027', note: 'Uji' },
    ],
    budgets: [{ id: 'b1', categoryId: 'c1', amount: undefined }],
    sheets: { currentEmail: 'a@example.com', accounts: { 'a@example.com': { email: 'a@example.com', spreadsheetId: 'sheet-a', enabled: true } } },
  });
  assert.ok(s);
  assert.equal(s.accounts[0].initial, 0);
  assert.equal(s.transactions[0].amount, 0);
  assert.equal(s.transactions[1].amount, 25000);
  assert.equal(s.transactions[1].accountId, 'a1'); // akun tak dikenal -> akun pertama
  assert.equal(s.transactions[1].date, '2027-01-02');
  assert.equal(accountBalance(s, 'a1'), -25000);
  assert.equal(s.sheets.accounts['a@example.com'].spreadsheetId, 'sheet-a');
  assert.ok(!JSON.stringify(s).includes('NaN'));
  assert.equal(normalizeImportedState({ halo: 'dunia' }), null);
  assert.equal(normalizeImportedState(null), null);
});

// ---------- Auto-reconnect Google saat aplikasi dibuka ----------
check('auto-reconnect: ada email & belum logout -> sambung; sudah logout -> tidak', () => {
  const base = { configured: true, nativePlatform: true, hasToken: false };
  // Login pernah berhasil, aplikasi ditutup lalu dibuka lagi.
  assert.equal(shouldAutoReconnect({ ...base, currentEmail: 'a@example.com' }), true);
  // Setelah Keluar currentEmail dikosongkan: tidak menyambung otomatis.
  assert.equal(shouldAutoReconnect({ ...base, currentEmail: undefined }), false);
  assert.equal(shouldAutoReconnect({ ...base, currentEmail: '  ' }), false);
  // Sudah ada token sesi ini / build belum terkonfigurasi / bukan native.
  assert.equal(shouldAutoReconnect({ ...base, currentEmail: 'a@example.com', hasToken: true }), false);
  assert.equal(shouldAutoReconnect({ ...base, currentEmail: 'a@example.com', configured: false }), false);
  assert.equal(shouldAutoReconnect({ ...base, currentEmail: 'a@example.com', nativePlatform: false }), false);
});

check('reconnect senyap: token senyap > token tersimpan > perlu login, tanpa popup', () => {
  // Token akses lama kedaluwarsa setelah lama tidak dibuka, otorisasi
  // senyap memberi token baru: langsung tersambung tanpa user menekan apa pun.
  assert.deepEqual(decideReconnect({ silentToken: 'baru', storedToken: 'lama' }),
    { action: 'use-silent-token', token: 'baru' });
  assert.deepEqual(decideReconnect({ silentToken: 'baru' }),
    { action: 'use-silent-token', token: 'baru' });
  // Otorisasi senyap gagal sesaat tapi token sesi masih ada: pakai itu.
  assert.deepEqual(decideReconnect({ silentToken: undefined, storedToken: 'lama' }),
    { action: 'use-stored-token', token: 'lama' });
  // Izin dicabut / mustahil senyap: status belum tersambung, BUKAN popup;
  // pengguna menekan tombol Login sendiri di halaman Google Sheets.
  assert.deepEqual(decideReconnect({}), { action: 'needs-login' });
  assert.deepEqual(decideReconnect({ silentToken: null, storedToken: null }),
    { action: 'needs-login' });
  assert.deepEqual(decideReconnect({ silentToken: '', storedToken: '' }),
    { action: 'needs-login' });
});

// ---------- Periode ringkasan/statistik menggerakkan grafik ----------
check('periode: bucket & total berubah mengikuti harian/mingguan/bulanan/kuartalan/rentang', () => {
  const ref = new Date(2027, 0, 15); // 15 Jan 2027 (Jumat), kuartal 1
  const txs = [
    { id: 'a', type: 'in', amount: 100000, accountId: 'x', date: '2027-01-15', note: '' },
    { id: 'b', type: 'out', amount: 40000, accountId: 'x', date: '2027-01-15', note: '' },
    { id: 'c', type: 'out', amount: 30000, accountId: 'x', date: '2027-01-10', note: '' },
    { id: 'd', type: 'in', amount: 200000, accountId: 'x', date: '2027-01-02', note: '' },
    { id: 'e', type: 'out', amount: 50000, accountId: 'x', date: '2027-02-20', note: '' },
    { id: 'f', type: 'in', amount: 999000, accountId: 'x', date: '2026-12-31', note: '' },
  ];
  const sum = (buckets) => buckets.reduce((s, b) => [s[0] + b.income, s[1] + b.expense], [0, 0]);

  // Harian: hanya hari ini, 1 bucket
  let buckets = chartBuckets(txs, 'harian', ref);
  assert.equal(buckets.length, 1);
  assert.deepEqual(sum(buckets), [100000, 40000]);
  assert.deepEqual(totalsInRange(txs, periodRange('harian', ref)), { income: 100000, expense: 40000, net: 60000 });

  // Mingguan: 7 hari terakhir per hari (9–15 Jan), transaksi 2 Jan di luar
  buckets = chartBuckets(txs, 'mingguan', ref);
  assert.equal(buckets.length, 7);
  assert.deepEqual(sum(buckets), [100000, 70000]);
  assert.equal(buckets[6].label, 'Jum'); // 15 Jan 2027 hari Jumat
  assert.equal(buckets[6].income, 100000);

  // Bulanan: Januari per minggu; Februari & Desember tidak ikut
  buckets = chartBuckets(txs, 'bulanan', ref);
  assert.deepEqual(buckets.map((b) => b.label), ['Mg 1', 'Mg 2', 'Mg 3', 'Mg 4', 'Mg 5']);
  assert.deepEqual(sum(buckets), [300000, 70000]);
  assert.equal(buckets[0].income, 200000); // 2 Jan di Mg 1
  assert.equal(buckets[2].income, 100000); // 15 Jan di Mg 3

  // Kuartalan: Jan–Mar per bulan; pengeluaran Februari masuk bucket Feb
  buckets = chartBuckets(txs, 'kuartalan', ref);
  assert.deepEqual(buckets.map((b) => b.label), ['Jan', 'Feb', 'Mar']);
  assert.deepEqual(sum(buckets), [300000, 120000]);
  assert.equal(buckets[1].expense, 50000);

  // Rentang kustom 1–31 Jan sama dengan bulanan; rentang terbalik ditukar
  const custom = { from: '2027-01-01', to: '2027-01-31' };
  assert.deepEqual(sum(chartBuckets(txs, 'rentang', ref, custom)), [300000, 70000]);
  assert.deepEqual(periodRange('rentang', ref, { from: '2027-01-31', to: '2027-01-01' }), custom);
  // Maks grafik mengikuti periode: harian 100rb, bulanan 200rb
  const maxOf = (p, c) => Math.max(...chartBuckets(txs, p, ref, c).flatMap((b) => [b.income, b.expense]));
  assert.equal(maxOf('harian'), 100000);
  assert.equal(maxOf('bulanan'), 200000);
});

// ---------- Urutan transaksi: terbaru dicatat paling atas ----------
check('urutan: tanggal masa depan dicatat dulu di bawah yang dicatat kemudian', () => {
  const txs = [
    { id: 'transfer', type: 'transfer', amount: 1285000, accountId: 'a', toAccountId: 'b', date: '2027-01-31', note: 'Transfer', createdAt: 1000 },
    { id: 'gaji', type: 'in', amount: 2629357, accountId: 'a', date: '2027-01-01', note: 'Gaji', createdAt: 2000 },
    { id: 'makan', type: 'out', amount: 2000, accountId: 'a', date: '2027-01-02', note: 'Makan', createdAt: 3000 },
  ];
  assert.deepEqual(sortTxNewestFirst(txs).map((t) => t.id), ['makan', 'gaji', 'transfer']);
});

check('urutan: edit tidak mengubah posisi, duplikasi naik ke atas', () => {
  const lama = { id: 'lama', type: 'out', amount: 5000, accountId: 'a', date: '2026-12-31', note: 'Pengeluaran', createdAt: 1000 };
  const baru = { id: 'baru', type: 'out', amount: 2000, accountId: 'a', date: '2027-01-02', note: 'Makan', createdAt: 2000 };
  // Edit mempertahankan createdAt (seperti submit form saat editTx ada).
  const edited = { ...lama, amount: 6000, date: '2027-01-31', createdAt: lama.createdAt };
  assert.deepEqual(sortTxNewestFirst([edited, baru]).map((t) => t.id), ['baru', 'lama']);
  // Duplikasi mendapat createdAt sekarang (seperti tombol Duplikasi).
  const dup = { ...lama, id: 'dup', date: '2027-01-02', createdAt: 3000 };
  assert.deepEqual(sortTxNewestFirst([lama, baru, dup]).map((t) => t.id), ['dup', 'baru', 'lama']);
});

check('urutan: data lama tanpa createdAt mengikuti urutan penyimpanan, tidak teracak', () => {
  const legacy = normalizeImportedState({
    accounts: [{ id: 'a', name: 'BCA', type: 'Bank', initial: 0 }],
    transactions: [
      { id: 'pengeluaran', type: 'out', amount: 5000, accountId: 'a', date: '2026-12-31', note: 'Pengeluaran' },
      { id: 'transfer', type: 'transfer', amount: 1285000, accountId: 'a', date: '2027-01-31', note: 'Transfer' },
      { id: 'makan', type: 'out', amount: 2000, accountId: 'a', date: '2027-01-02', note: 'Makan' },
    ],
  });
  assert.ok(legacy.transactions.every((t) => typeof t.createdAt === 'number' && t.createdAt > 0));
  // Transfer bertanggal 31/01 tidak lagi di atas Makan yang dicatat belakangan.
  assert.deepEqual(sortTxNewestFirst(legacy.transactions).map((t) => t.id),
    ['makan', 'transfer', 'pengeluaran']);
  // createdAt yang sudah ada (backup baru / ISO string) dipertahankan.
  const restored = normalizeImportedState({
    accounts: [{ id: 'a', name: 'BCA', type: 'Bank', initial: 0 }],
    transactions: [
      { id: 'x', type: 'out', amount: 1, accountId: 'a', date: '2027-01-31', note: '', createdAt: 123456 },
      { id: 'y', type: 'out', amount: 1, accountId: 'a', date: '2027-01-01', note: '', createdAt: '2027-01-02T03:00:00.000Z' },
    ],
  });
  assert.equal(restored.transactions[0].createdAt, 123456);
  assert.equal(restored.transactions[1].createdAt, Date.parse('2027-01-02T03:00:00.000Z'));
  assert.deepEqual(sortTxNewestFirst(restored.transactions).map((t) => t.id), ['y', 'x']);
});

check('sheets: createdAt ikut payload Dibuat Pada dan terbaca kembali', () => {
  const state = defaultState();
  state.accounts = [{ id: 'a', name: 'BCA', type: 'Bank', initial: 0 }];
  state.transactions = [
    { id: 't1', type: 'out', amount: 28000, accountId: 'a', date: '2026-12-31', note: 'Sraung', createdAt: Date.parse('2027-01-02T01:00:00.000Z') },
  ];
  const payload = buildSheetsPayload(state);
  assert.equal(payload.Transaksi[0].at(-1), 'Dibuat Pada');
  assert.equal(payload.Transaksi[1].at(-1), '2027-01-02T01:00:00.000Z');
  const parsed = parseSheetsData(payload);
  assert.equal(parsed.transactions[0].createdAt, Date.parse('2027-01-02T01:00:00.000Z'));
  // Sheet lama tanpa kolom Dibuat Pada tetap bisa ditarik.
  const old = { Transaksi: [
    ['ID', 'Tanggal', 'Jenis', 'Kategori', 'Akun', 'Akun Tujuan', 'Nominal', 'Catatan'],
    ['t9', '31/01/2027', 'Pengeluaran', '', 'BCA', '', '5000', 'lama'],
  ] };
  const parsedOld = parseSheetsData(old);
  assert.equal(parsedOld.transactions.length, 1);
  assert.ok(parsedOld.transactions[0].createdAt > 0);
});


// ---------- Laporan per rentang tanggal ----------
// Dataset persis contoh laporan Januari 2027 yang disetujui user.
function contohJanuari() {
  const state = defaultState();
  const cat = (kind, name) => state.categories.find((c) => c.kind === kind && c.name === name).id;
  state.accounts = [
    { id: 'bca', name: 'BCA', type: 'Bank', initial: 5000000 },
    { id: 'tunai', name: 'Tunai', type: 'Tunai', initial: 500000 },
    { id: 'ewallet', name: 'E-Wallet', type: 'E-Wallet', initial: 500000 },
    { id: 'tabungan', name: 'Tabungan', type: 'Tabungan', initial: 2000000 },
  ];
  const tx = (id, type, amount, category, accountId, toAccountId, date, note) => ({
    id, type, amount, categoryId: category ? cat(type, category) : undefined,
    accountId, toAccountId, date, note, createdAt: Date.parse(date),
  });
  state.transactions = [
    tx('1', 'in', 6500000, 'Gaji', 'bca', undefined, '2027-01-01', 'Gaji Januari'),
    tx('2', 'out', 45000, 'Makan & Minum', 'tunai', undefined, '2027-01-02', 'Makan siang'),
    tx('3', 'out', 120000, 'Belanja', 'ewallet', undefined, '2027-01-03', 'Belanja kebutuhan'),
    tx('4', 'out', 50000, 'Transportasi', 'tunai', undefined, '2027-01-05', 'Bensin'),
    tx('5', 'out', 350000, 'Tagihan', 'bca', undefined, '2027-01-07', 'Listrik & internet'),
    tx('6', 'transfer', 1000000, null, 'bca', 'tabungan', '2027-01-10', 'Nabung rutin'),
    tx('7', 'out', 68000, 'Makan & Minum', 'ewallet', undefined, '2027-01-12', 'Kopi & camilan'),
    tx('8', 'in', 750000, 'Hasil Usaha', 'bca', undefined, '2027-01-15', 'Hasil usaha sampingan'),
    tx('9', 'out', 425000, 'Belanja', 'bca', undefined, '2027-01-18', 'Belanja bulanan'),
    tx('10', 'out', 85000, 'Kesehatan', 'tunai', undefined, '2027-01-20', 'Vitamin & obat'),
    tx('11', 'out', 99000, 'Hiburan', 'ewallet', undefined, '2027-01-22', 'Langganan streaming'),
    tx('12', 'out', 75000, 'Transportasi', 'ewallet', undefined, '2027-01-25', 'Transportasi online'),
    tx('13', 'out', 55000, 'Makan & Minum', 'tunai', undefined, '2027-01-28', 'Makan malam'),
    tx('14', 'transfer', 300000, null, 'bca', 'tunai', '2027-01-30', 'Tarik tunai'),
  ];
  state.budgets = [
    ['Makan & Minum', 600000], ['Belanja', 700000], ['Transportasi', 300000],
    ['Tagihan', 400000], ['Hiburan', 200000], ['Kesehatan', 200000],
  ].map(([name, amount], i) => ({ id: `b${i}`, categoryId: cat('out', name), amount }));
  return state;
}

check('laporan: angka contoh Januari 2027 sama dengan contoh yang disetujui', () => {
  const r = buildReport(contohJanuari(), '2027-01-01', '2027-01-31');
  assert.equal(r.periodLabel, 'Januari 2027');
  assert.equal(r.openingBalance, 8000000);
  assert.equal(r.income, 7250000);
  assert.equal(r.expense, 1372000);
  assert.equal(r.net, 5878000);
  assert.equal(r.closingBalance, 13878000);
  assert.equal(r.savingTotal, 1000000);
  assert.equal(r.savingRatio, 13.8);
  assert.equal(r.txCount, 14);
  assert.deepEqual(r.accounts.map((a) => a.closing), [10175000, 565000, 138000, 3000000]);
  assert.deepEqual(
    r.expenseByCategory.map((c) => [c.name, c.total, c.pct]),
    [['Belanja', 545000, 39.7], ['Tagihan', 350000, 25.5], ['Makan & Minum', 168000, 12.2],
     ['Transportasi', 125000, 9.1], ['Hiburan', 99000, 7.2], ['Kesehatan', 85000, 6.2]],
  );
  // Batang mingguan: totalnya harus sama dengan total periode.
  assert.equal(r.bucketKind, 'minggu');
  assert.deepEqual(r.buckets.map((b) => b.income), [6500000, 0, 750000, 0, 0]);
  assert.deepEqual(r.buckets.map((b) => b.expense), [565000, 68000, 510000, 229000, 0]);
  // Saldo berjalan berakhir tepat di saldo akhir; transfer tidak mengubahnya.
  assert.equal(r.balanceSeries.at(-1).balance, 13878000);
  assert.equal(r.balanceSeries.find((p) => p.date === '2027-01-10').balance,
    r.balanceSeries.find((p) => p.date === '2027-01-09').balance);
  const tagihan = r.budgets.find((b) => b.name === 'Tagihan');
  assert.deepEqual([tagihan.budget, tagihan.realized, tagihan.pct], [400000, 350000, 88]);
  assert.equal(reportFileName(r, 'pdf'), 'Laporan-Notia-2027-01-01_sd_2027-01-31.pdf');
});

check('laporan: rentang tertentu hanya menarik transaksi di dalam rentang', () => {
  const state = contohJanuari();
  // Transaksi di luar rentang: sebelum (masuk saldo awal) dan sesudah (diabaikan).
  state.transactions.push(
    { id: 'pre', type: 'in', amount: 1000000, accountId: 'bca', date: '2026-12-20', note: 'sebelum' },
    { id: 'post', type: 'out', amount: 999000, accountId: 'bca', date: '2027-02-05', note: 'sesudah' },
  );
  const r = buildReport(state, '2027-01-08', '2027-01-21');
  assert.equal(r.openingBalance, 8000000 + 1000000 + 6500000 - 565000);
  assert.equal(r.income, 750000);
  assert.equal(r.expense, 68000 + 425000 + 85000);
  assert.equal(r.closingBalance, r.openingBalance + r.net);
  assert.equal(r.txCount, 5); // transfer nabung + 4 transaksi lain di rentang
  assert.equal(r.savingTotal, 1000000);
  // Rentang kosong tetap menghasilkan laporan angka nol/saldo berjalan.
  const kosong = buildReport(state, '2027-03-01', '2027-03-31');
  assert.equal(kosong.txCount, 0);
  assert.equal(kosong.income + kosong.expense, 0);
  assert.equal(kosong.openingBalance, kosong.closingBalance);
  assert.equal(validateRange('2027-02-01', '2027-01-01') !== null, true);
  assert.equal(validateRange('2027-01-01', '2027-01-31'), null);
});

check('laporan: rentang panjang dikelompokkan per bulan, anggaran dikali bulan', () => {
  const r = buildReport(contohJanuari(), '2026-11-01', '2027-02-28');
  assert.equal(r.bucketKind, 'bulan');
  assert.deepEqual(r.buckets.map((b) => b.label), ['Nov 26', 'Des 26', 'Jan 27', 'Feb 27']);
  assert.equal(r.buckets.reduce((s, b) => s + b.income, 0), 7250000);
  assert.equal(r.budgetMonths, 4);
  assert.equal(r.budgets.find((b) => b.name === 'Belanja').budget, 2800000);
  const preset = presetRange('bulan-lalu', contohJanuari(), new Date(2027, 1, 15));
  assert.deepEqual(preset, { from: '2027-01-01', to: '2027-01-31' });
  assert.deepEqual(presetRange('bulan-ini', contohJanuari(), new Date(2027, 1, 15)),
    { from: '2027-02-01', to: '2027-02-28' });
  assert.deepEqual(presetRange('3-bulan', contohJanuari(), new Date(2027, 1, 15)),
    { from: '2026-12-01', to: '2027-02-28' });
  const semua = presetRange('semua', contohJanuari(), new Date(2027, 1, 15));
  assert.equal(semua.from, '2027-01-01');
});

check('laporan: PDF dan Excel ter-generate dari data contoh', async () => {
  const r = buildReport(contohJanuari(), '2027-01-01', '2027-01-31');
  const pdf = await buildReportPdf(r);
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), '%PDF-');
  assert.ok(pdf.length > 10000, `PDF terlalu kecil: ${pdf.length}`);
  const xlsx = buildReportXlsx(r);
  assert.deepEqual([...xlsx.slice(0, 2)], [0x50, 0x4b]); // PK zip
  const text = new TextDecoder().decode(xlsx);
  for (const needle of ['Ringkasan', 'Transaksi', 'Akun', 'Anggaran',
    '<v>7250000</v>', '<v>-1372000</v>', '<v>13878000</v>', '#,##0'])
    assert.ok(text.includes(needle), `xlsx tidak memuat ${needle}`);
});


await Promise.all(pending);
console.log(`\nSemua ${passed} uji logika lolos.`);
