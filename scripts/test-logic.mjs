// Uji logika murni: parser nota, payload/parser Google Sheets, impor
// Gabungkan/Ganti Semua, dan konfigurasi sinkron per akun (ganti email).
// Jalankan: npm run test:logic
import assert from 'node:assert/strict';
import { parseReceiptText } from '../src/receipt.ts';
import {
  applyImport, buildSheetsPayload, extractSpreadsheetId, getAccountConfig,
  parseSheetsData, previewImport, withAccountConfig, withCurrentAccount,
} from '../src/sheets.ts';
import { defaultState } from '../src/store.ts';

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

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
    clientId: 'abc.apps.googleusercontent.com', currentEmail: 'a@example.com',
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

console.log(`\nSemua ${passed} uji logika lolos.`);
