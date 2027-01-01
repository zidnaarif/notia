import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'id.notia.app',
  appName: 'Notia',
  webDir: 'dist',
  plugins: {
    // Notia hanya memakai login Google (untuk Google Sheets).
    SocialLogin: {
      providers: {
        google: true,
        facebook: false,
        apple: false,
        twitter: false,
      },
    },
  },
};

export default config;
