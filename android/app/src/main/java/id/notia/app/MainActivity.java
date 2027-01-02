package id.notia.app;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;

public class MainActivity extends BridgeActivity
        implements ModifiedMainActivityForSocialLoginPlugin {

    // Marker untuk @capgo/capacitor-social-login agar scope Google kustom
    // (spreadsheets) bisa meminta otorisasi lewat activity result.
    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {
        // Sengaja kosong: hanya penanda untuk plugin.
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin otorisasi Google senyap lokal (tanpa popup saat app dibuka).
        registerPlugin(GoogleSilentAuthPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
    }

    // Tanpa EdgeToEdge: WebView tidak masuk ke area status bar, jadi header
    // tidak tertutup jam/baterai. Warna status bar diatur plugin StatusBar
    // mengikuti tema terang/gelap dari sisi web.
}
