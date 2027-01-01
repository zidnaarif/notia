// Logo Notia memakai GAMBAR hasil potongan gambar acuan resmi Konsep 1
// (scripts/crop-logo.mjs -> public/logo-notia.png, latar transparan),
// bukan gambar ulang SVG, agar persis dengan acuan.
export function NotiaLogo({ size = 44 }: { size?: number }) {
  return (
    <img
      className="logo-img"
      src="/logo-notia.png"
      alt="Logo Notia"
      width={Math.round(size * 1.036)}
      height={size}
      style={{ flex: 'none', objectFit: 'contain' }}
      draggable={false}
    />
  );
}

export function Wordmark({ dark }: { dark?: boolean }) {
  return (
    <span className="wordmark" style={{ color: dark ? '#EEF7FF' : '#062A4A' }}>
      Not<span className="wordmark-i">i</span>a
    </span>
  );
}
