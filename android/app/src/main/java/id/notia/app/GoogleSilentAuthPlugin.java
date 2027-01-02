package id.notia.app;

import android.accounts.Account;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;

import java.util.Collections;

/**
 * Otorisasi Google SENYAP untuk penyambungan ulang saat aplikasi dibuka.
 *
 * Memakai AuthorizationClient.authorize() (play-services-auth) dengan
 * scope drive.file dan akun yang tersimpan. Bila Google sudah pernah
 * diberi izin untuk akun+scope ini, hasilnya langsung access token
 * tanpa UI apa pun. Bila hasilnya hasResolution() (butuh persetujuan /
 * interaksi pengguna), resolusi itu SENGAJA tidak pernah ditampilkan
 * dari sini — panggilan ditolak dengan kode NEEDS_INTERACTION dan
 * aplikasi tetap jalan dengan status "belum tersambung". Popup Google
 * hanya boleh muncul dari aksi eksplisit pengguna menekan tombol
 * Login di halaman Google Sheets (jalur Credential Manager plugin
 * social-login), bukan saat aplikasi dibuka.
 */
@CapacitorPlugin(name = "GoogleSilentAuth")
public class GoogleSilentAuthPlugin extends Plugin {

    @PluginMethod
    public void authorize(PluginCall call) {
        String scope = call.getString("scope");
        String email = call.getString("email");
        if (scope == null || scope.isEmpty()) {
            call.reject("Scope kosong", "INVALID_ARGUMENT");
            return;
        }
        AuthorizationRequest.Builder builder = AuthorizationRequest.builder()
                .setRequestedScopes(Collections.singletonList(new Scope(scope)));
        if (email != null && !email.trim().isEmpty()) {
            // Kunci ke akun yang tersimpan agar tidak diam-diam berganti akun.
            builder.setAccount(new Account(email.trim(), "com.google"));
        }
        Identity.getAuthorizationClient(getActivity())
                .authorize(builder.build())
                .addOnSuccessListener((AuthorizationResult result) -> {
                    if (result.hasResolution()) {
                        // Butuh interaksi: jangan tampilkan apa pun.
                        call.reject("Otorisasi senyap butuh interaksi pengguna", "NEEDS_INTERACTION");
                        return;
                    }
                    String token = result.getAccessToken();
                    if (token == null || token.isEmpty()) {
                        call.reject("Otorisasi senyap tidak mengembalikan access token", "NO_TOKEN");
                        return;
                    }
                    JSObject ret = new JSObject();
                    ret.put("accessToken", token);
                    call.resolve(ret);
                })
                .addOnFailureListener(e ->
                        call.reject(
                                e.getMessage() != null ? e.getMessage() : "Otorisasi senyap gagal",
                                "AUTHORIZE_FAILED"));
    }
}
