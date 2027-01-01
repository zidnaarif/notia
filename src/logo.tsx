// Logo & wordmark Notia memakai GAMBAR hasil potongan gambar acuan resmi
// Konsep 1 (scripts/crop-logo.mjs, latar transparan), bukan gambar ulang
// SVG/teks, agar persis dengan acuan.
// - logo-notia.png / wordmark-notia.png: navy, untuk latar terang
// - logo-notia-light.png / wordmark-notia-light.png: varian biru terang +
//   tulisan putih dari kartu gelap acuan, transparan tanpa alas putih,
//   untuk kartu brand biru tua & tema gelap
export function NotiaLogo({ size = 44, light }: { size?: number; light?: boolean }) {
  return (
    <img
      className="logo-img"
      src={light ? '/logo-notia-light.png' : '/logo-notia.png'}
      alt="Logo Notia"
      width={Math.round(size * 1.04)}
      height={size}
      style={{ flex: 'none', objectFit: 'contain' }}
      draggable={false}
    />
  );
}

export function Wordmark({ dark, height = 30 }: { dark?: boolean; height?: number }) {
  return (
    <img
      className="wordmark-img"
      src={dark ? '/wordmark-notia-light.png' : '/wordmark-notia.png'}
      alt="Notia"
      height={height}
      style={{ height, width: 'auto', display: 'block' }}
      draggable={false}
    />
  );
}
