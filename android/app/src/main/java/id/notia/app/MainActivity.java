package id.notia.app;

import android.content.Intent;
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
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
    }

    // Tanpa EdgeToEdge: WebView tidak masuk ke area status bar, jadi header
    // tidak tertutup jam/baterai. Warna status bar diatur plugin StatusBar
    // mengikuti tema terang/gelap dari sisi web.
}
