// Parser teks nota hasil OCR: mengambil total bayar, merchant, tanggal,
// rincian item, metode pembayaran, dan saran kategori. Murni fungsi teks
// agar bisa diuji tanpa kamera/OCR (scripts/test-logic.mjs).

export interface ReceiptItem { name: string; amount: number }
export interface ParsedReceipt {
  isReceipt: boolean;
  merchant: string;
  dateISO?: string;
  total?: number;
  items: ReceiptItem[];
  payment?: string;
  categoryName?: string;
  warnings: string[];
  rawText: string;
}

const MONTH_ID: Record<string, number> = {
  jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, maret: 3, apr: 4, april: 4,
  mei: 5, jun: 6, juni: 6, jul: 7, juli: 7, agu: 8, ags: 8, agustus: 8,
  sep: 9, september: 9, okt: 10, oktober: 10, nov: 11, november: 11, des: 12, desember: 12,
};

/** Ambil nominal terakhir dari sebaris teks nota ("TOTAL Rp 69.850" -> 69850). */
export function amountInLine(line: string): number | undefined {
  const matches = line.match(/\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?|\d{4,}/g);
  if (!matches?.length) return undefined;
  const raw = matches[matches.length - 1];
  // Buang desimal sen di ujung bila ada (mis. 69.850,00), lalu ambil digitnya.
  const cleaned = raw.replace(/[.,]\d{2}$/, (m) => (raw.includes('.') && raw.includes(',') ? '' : m));
  const value = Number(cleaned.replace(/[^\d]/g, ''));
  return value > 0 ? value : undefined;
}

function parseDate(text: string): string | undefined {
  const iso = (y: number, m: number, d: number) => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
    const yy = y < 100 ? 2000 + y : y;
    return `${yy}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  let m = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = text.match(/\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\b/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = text.toLowerCase().match(/\b(\d{1,2})\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|jan|feb|mar|apr|jun|jul|agu|ags|sep|okt|nov|des)\.?\s+(\d{4})\b/);
  if (m) return iso(+m[3], MONTH_ID[m[2]], +m[1]);
  return undefined;
}

const CATEGORY_HINTS: { keywords: string[]; category: string }[] = [
  { keywords: ['warung makan', 'resto', 'restaurant', 'cafe', 'coffee', 'kopi', 'bakso', 'ayam', 'sate', 'mie', 'nasi', 'mcdonald', 'kfc', 'burger', 'pizza', 'warteg', 'kedai', 'dapur', 'food', 'makan'], category: 'Makan & Minum' },
  { keywords: ['spbu', 'pertamina', 'shell', 'bensin', 'parkir', 'tol ', 'ojek', 'grab', 'gojek', 'bengkel', 'transport'], category: 'Transportasi' },
  { keywords: ['apotek', 'kimia farma', 'obat', 'klinik', 'rumah sakit', 'puskesmas', 'vitamin'], category: 'Kesehatan' },
  { keywords: ['indomaret', 'alfamart', 'alfamidi', 'supermarket', 'minimarket', 'hypermart', 'lottemart', 'superindo', 'pasar', 'toko', 'mart'], category: 'Belanja' },
  { keywords: ['pln', 'pdam', 'listrik', 'internet', 'indihome', 'pulsa', 'telkomsel', 'tagihan'], category: 'Tagihan' },
  { keywords: ['sekolah', 'kursus', 'buku', 'gramedia', 'pendidikan', 'les '], category: 'Pendidikan' },
  { keywords: ['hotel', 'kos', 'sewa', 'penginapan'], category: 'Tempat Tinggal' },
  { keywords: ['bioskop', 'cinema', 'game', 'steam', 'netflix', 'spotify'], category: 'Hiburan' },
];

export function parseReceiptText(rawText: string, outCategoryNames: string[] = []): ParsedReceipt {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const lower = rawText.toLowerCase();
  const warnings: string[] = [];

  // Merchant: baris bermakna pertama yang bukan kop nota.
  let merchant = '';
  for (const line of lines.slice(0, 6)) {
    const l = line.toLowerCase();
    if (/struk|nota|receipt|kasir|tanggal|telp|telepon|jl\.|jalan|npwp|terima kasih/.test(l)) continue;
    if (line.replace(/[^a-zA-Z]/g, '').length < 3) continue;
    merchant = line.replace(/\s+/g, ' ').slice(0, 60);
    break;
  }

  // Total bayar: prioritaskan baris TOTAL BAYAR / GRAND TOTAL / TOTAL,
  // jangan ambil subtotal, kembalian, uang tunai diterima, diskon, pajak.
  let total: number | undefined;
  let bestScore = -1;
  for (const line of lines) {
    const l = line.toLowerCase();
    if (/sub\s*total|kembalian|change|tunai|cash|diterima|diskon|discount|pajak|tax|ppn|service/.test(l)) continue;
    let score = -1;
    if (/total\s*bayar|grand\s*total|jumlah\s*bayar|total\s*belanja|total\s*tagihan/.test(l)) score = 3;
    else if (/\btotal\b/.test(l)) score = 2;
    else if (/\bbayar\b|\bamount\b/.test(l)) score = 1;
    if (score < 0) continue;
    const amount = amountInLine(line);
    if (amount && score >= bestScore) { total = amount; bestScore = score; }
  }
  if (!total) warnings.push('Total bayar tidak terbaca. Isi nominalnya manual ya.');

  const dateISO = parseDate(rawText);
  if (!dateISO) warnings.push('Tanggal nota tidak terbaca, dipakai tanggal hari ini.');

  // Rincian item: baris berhuruf dengan nominal di ujung, di luar baris ringkasan.
  const items: ReceiptItem[] = [];
  for (const line of lines) {
    const l = line.toLowerCase();
    if (/total|subtotal|kembalian|tunai|cash|diskon|pajak|ppn|service|qris|debit|kredit|terima kasih|kasir|tanggal|telp/.test(l)) continue;
    const amount = amountInLine(line);
    if (!amount || amount < 500) continue;
    const name = line
      .replace(/rp\.?\s*[\d.,]+/gi, '')
      .replace(/\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?|\d{4,}/g, '')
      .replace(/^\d+\s*[x×]\s*/i, '')
      .replace(/[@:.\-–—]+$/g, '')
      .trim();
    if (name.replace(/[^a-zA-Z]/g, '').length < 3) continue;
    if (merchant && name.toLowerCase() === merchant.toLowerCase()) continue;
    items.push({ name: name.slice(0, 60), amount });
    if (items.length >= 30) break;
  }

  let payment: string | undefined;
  if (/qris/.test(lower)) payment = 'QRIS';
  else if (/gopay/.test(lower)) payment = 'GoPay';
  else if (/ovo/.test(lower)) payment = 'OVO';
  else if (/\bdana\b/.test(lower)) payment = 'DANA';
  else if (/shopeepay/.test(lower)) payment = 'ShopeePay';
  else if (/debit/.test(lower)) payment = 'Kartu Debit';
  else if (/kredit|credit/.test(lower)) payment = 'Kartu Kredit';
  else if (/transfer/.test(lower)) payment = 'Transfer';
  else if (/tunai|cash/.test(lower)) payment = 'Tunai';

  let categoryName: string | undefined;
  const haystack = `${merchant} ${lower}`.toLowerCase();
  for (const hint of CATEGORY_HINTS) {
    if (hint.keywords.some((k) => haystack.includes(k))) {
      categoryName = outCategoryNames.find((c) => c.toLowerCase() === hint.category.toLowerCase());
      if (categoryName) break;
    }
  }

  const isReceipt = Boolean(total) || /struk|kasir|sub\s*total|kembalian/.test(lower);
  if (!isReceipt) warnings.unshift('Gambar ini sepertinya bukan nota. Coba foto ulang lebih dekat dan terang.');

  return { isReceipt, merchant, dateISO, total, items, payment, categoryName, warnings, rawText };
}
