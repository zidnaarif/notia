export function NotiaLogo({ size = 44 }: { size?: number }) {
  return (
    <svg width={size * 1.03} height={size} viewBox="0 0 62 60" role="img" aria-label="Logo Notia" style={{ flex: 'none' }}>
      <defs>
        <linearGradient id="notia-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0B5394" />
          <stop offset="0.55" stopColor="#1E88E5" />
          <stop offset="1" stopColor="#64B5F6" />
        </linearGradient>
        <linearGradient id="notia-r" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1E88E5" />
          <stop offset="1" stopColor="#64B5F6" />
        </linearGradient>
      </defs>
      {/* Diagonal gradasi biru */}
      <path d="M6 4 L20 4 L58 55 L56 49.5 L54 55 L52 49.5 L50 55 L48 49.5 L46 55 L44 49.5 L42 55 L4 8 Z" fill="url(#notia-g)" />
      {/* Bayangan lipatan */}
      <path d="M24 31 L42 55 L42 42 Z" fill="#062A4A" opacity="0.68" />
      {/* Kaki kiri navy bergerigi nota */}
      <path d="M4 8 L20 27 L20 55 L18 49.5 L16 55 L14 49.5 L12 55 L10 49.5 L8 55 L6 49.5 L4 55 Z" fill="#062A4A" />
      {/* Kaki kanan gradasi terang bergerigi nota */}
      <path d="M42 12 L45 5 L50 4 L58 4 L58 55 L56 49.5 L54 55 L52 49.5 L50 55 L48 49.5 L46 55 L44 49.5 L42 55 Z" fill="url(#notia-r)" />
    </svg>
  );
}

export function Wordmark({ dark }: { dark?: boolean }) {
  return (
    <span className="wordmark" style={{ color: dark ? '#EEF7FF' : '#062A4A' }}>
      Not<span className="wordmark-i">i</span>a
    </span>
  );
}
