package app.adswatter;

import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.provider.MediaStore;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.util.Collections;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** This phone's own certificate. Its key is locked by the phone's key store and never leaves the phone. */
class Certs {
    static final String FILE = "AdSwatter certificate.crt";
    private static final String LOCK = "certificate";
    private final Context context;
    private final File pem, key;

    Certs(Context context) {
        this.context = context;
        pem = new File(context.getFilesDir(), "certificate.pem");
        key = new File(context.getFilesDir(), "certificate.key");
    }

    private SecretKey lock() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.getKey(LOCK, null) instanceof SecretKey k) return k;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(LOCK, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return g.generateKey();
    }

    boolean exists() { return pem.exists() && key.exists(); }

    /** What the filter needs, or null when there is no certificate yet. */
    JSONObject read() throws Exception {
        if (!exists()) return null;
        byte[] locked = Files.readAllBytes(key.toPath());
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, lock(), new GCMParameterSpec(128, locked, 0, 12));
        return new JSONObject().put("cert", new String(Files.readAllBytes(pem.toPath()), StandardCharsets.UTF_8)).put("key", new String(c.doFinal(locked, 12, locked.length - 12), StandardCharsets.UTF_8));
    }

    void write(JSONObject made) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, lock());
        byte[] text = c.doFinal(made.getString("key").getBytes(StandardCharsets.UTF_8));
        byte[] all = new byte[12 + text.length];
        System.arraycopy(c.getIV(), 0, all, 0, 12);
        System.arraycopy(text, 0, all, 12, text.length);
        Files.write(key.toPath(), all);
        Files.write(pem.toPath(), made.getString("cert").getBytes(StandardCharsets.UTF_8));
    }

    void delete() { pem.delete(); key.delete(); }

    private Certificate own() throws Exception {
        return CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(Files.readAllBytes(pem.toPath())));
    }
    private static KeyStore trusted() throws Exception { KeyStore s = KeyStore.getInstance("AndroidCAStore"); s.load(null); return s; }

    /** Did the person add the certificate in Android's settings? */
    boolean isTrusted() {
        if (!exists()) return false;
        try {
            Certificate own = own();
            KeyStore store = trusted();
            for (String a : Collections.list(store.aliases())) if (a.startsWith("user:") && own.equals(store.getCertificate(a))) return true;
        } catch (Exception e) { App.state.log("certificate " + e); }
        return false;
    }

    /** The certificates that this phone trusts for websites. The filter's own list gets old, the phone's is updated. */
    JSONArray roots() throws Exception {
        JSONArray out = new JSONArray();
        Certificate own = exists() ? own() : null;
        KeyStore store = trusted();
        for (String a : Collections.list(store.aliases())) {
            Certificate c = store.getCertificate(a);
            if (c == null || c.equals(own)) continue;
            out.put("-----BEGIN CERTIFICATE-----\n" + Base64.encodeToString(c.getEncoded(), Base64.DEFAULT).trim() + "\n-----END CERTIFICATE-----\n");
        }
        return out;
    }

    /** Puts the certificate, without its key, in Downloads, where Android's settings can pick it. */
    void export() throws IOException, JSONException {
        ContentValues v = new ContentValues();
        v.put(MediaStore.Downloads.DISPLAY_NAME, FILE);
        v.put(MediaStore.Downloads.MIME_TYPE, "application/x-x509-ca-cert");
        Uri all = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
        // An older copy of ours would leave "AdSwatter certificate (1).crt" behind.
        context.getContentResolver().delete(all, MediaStore.Downloads.DISPLAY_NAME + " LIKE ?", new String[] {"AdSwatter certificate%"});
        Uri to = context.getContentResolver().insert(all, v);
        if (to == null) throw new IOException("The certificate could not be saved in Downloads.");
        try (OutputStream o = context.getContentResolver().openOutputStream(to)) { o.write(Files.readAllBytes(pem.toPath())); }
    }
}
