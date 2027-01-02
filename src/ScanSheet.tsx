import { useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Camera as CameraIcon, Image as ImageIcon, RotateCcw, ScanLine, X } from 'lucide-react';
import { parseReceiptText } from './receipt';
import type { ParsedReceipt } from './receipt';
import { recognizeReceipt, shrinkImage } from './ocr';
import { rp } from './store';

export interface ScanResult {
  parsed: ParsedReceipt;
  image: string;
}

export default function ScanSheet({ outCategoryNames, close, onResult, onManual }: {
  outCategoryNames: string[];
  close: () => void;
  onResult: (r: ScanResult) => void;
  onManual: () => void;
}) {
  const [image, setImage] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<ScanResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const process = async (dataUrl: string) => {
    setError('');
    setResult(null);
    setBusy(true);
    try {
      const small = await shrinkImage(dataUrl, 900);
      setImage(small);
      setProgress('Menyiapkan OCR di perangkat…');
      const text = await recognizeReceipt(dataUrl, (status, p) => {
        setProgress(status === 'recognizing text'
          ? `Membaca nota… ${Math.round(p * 100)}%`
          : 'Menyiapkan OCR di perangkat…');
      });
      const parsed = parseReceiptText(text, outCategoryNames);
      const thumb = small;
      setResult({ parsed, image: thumb });
      if (!parsed.isReceipt) {
        setError(text.replace(/[^a-zA-Z]/g, '').length < 20
          ? 'Tulisan di foto hampir tidak terbaca. Coba foto ulang lebih dekat, terang, dan kertasnya diratakan.'
          : 'Gambar ini sepertinya bukan nota. Coba foto ulang lebih dekat, terang, dan tidak miring.');
      }
    } catch (err) {
      // Bedakan OCR-nya yang gagal jalan vs nota yang tidak terbaca:
      // tampilkan penyebab singkatnya agar tidak dikira foto yang salah.
      const detail = err instanceof Error ? err.message : String(err);
      setError(`OCR tidak bisa jalan di perangkat ini (${detail.slice(0, 120)}). Coba lagi, atau isi pengeluaran manual.`);
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const pickNative = async (source: CameraSource) => {
    try {
      const photo = await Camera.getPhoto({
        source,
        resultType: CameraResultType.DataUrl,
        quality: 85,
        width: 1600,
        correctOrientation: true,
      });
      if (photo.dataUrl) await process(photo.dataUrl);
    } catch {
      // User membatalkan kamera/galeri: tidak perlu pesan error.
    }
  };

  const pick = (source: 'camera' | 'gallery') => {
    if (Capacitor.isNativePlatform()) {
      void pickNative(source === 'camera' ? CameraSource.Camera : CameraSource.Photos);
    } else {
      fileRef.current?.click();
    }
  };

  return (
    <div className="overlay" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>Scan Nota</h3>
          <button className="icon-btn" aria-label="Tutup" onClick={close}><X size={18} /></button>
        </div>
        <p className="muted">
          Foto nota belanja, total dan rinciannya dibaca otomatis di perangkat
          (tanpa internet). Hasilnya kamu cek dulu sebelum disimpan.
        </p>

        {image && <img className="receipt-preview" src={image} alt="Foto nota" />}
        {busy && <p className="summary-box">{progress || 'Membaca nota…'}</p>}
        {error && <p className="error-box">{error}</p>}

        {result && result.parsed.isReceipt && (
          <div className="summary-box">
            <strong>{result.parsed.merchant || 'Nota terbaca'}</strong>
            <p>
              Total: <b>{result.parsed.total ? rp(result.parsed.total) : 'tidak terbaca'}</b>
              {result.parsed.dateISO ? ` · ${result.parsed.dateISO.split('-').reverse().join('/')}` : ''}
              {result.parsed.payment ? ` · ${result.parsed.payment}` : ''}
              {result.parsed.categoryName ? ` · Kategori: ${result.parsed.categoryName}` : ''}
            </p>
            {result.parsed.items.length > 0 && (
              <ul className="receipt-items">
                {result.parsed.items.map((item, i) => (
                  <li key={i}><span>{item.name}</span><b>{rp(item.amount)}</b></li>
                ))}
              </ul>
            )}
            {result.parsed.warnings.map((w) => <p key={w} className="warn-text">{w}</p>)}
          </div>
        )}

        <div className="col-gap">
          {result?.parsed.isReceipt ? (
            <>
              <button className="btn primary full big" onClick={() => onResult(result)}>
                <ScanLine size={19} /> Cek &amp; Simpan Pengeluaran
              </button>
              <button className="btn ghost full" disabled={busy} onClick={() => pick('camera')}>
                <RotateCcw size={17} /> Foto Ulang
              </button>
            </>
          ) : (
            <>
              <button className="btn primary full big" disabled={busy} onClick={() => pick('camera')}>
                <CameraIcon size={19} /> Foto Nota
              </button>
              <button className="btn ghost full" disabled={busy} onClick={() => pick('gallery')}>
                <ImageIcon size={17} /> Pilih dari Galeri
              </button>
            </>
          )}
          <button className="btn ghost full" disabled={busy} onClick={onManual}>
            Isi Manual Saja
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => void process(String(reader.result));
            reader.readAsDataURL(file);
          }}
        />
      </div>
    </div>
  );
}
