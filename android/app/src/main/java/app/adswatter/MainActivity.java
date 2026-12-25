package app.adswatter;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Insets;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.net.VpnService;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.Collator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The window. Its screens are the pages in assets/ui, and they talk to the app through Bridge. */
public class MainActivity extends Activity {
    static volatile MainActivity shown;
    private static final String HOME = "https://app.adswatter.invalid/";
    private static final int ALLOW = 1, SAVE = 2, OPEN = 3;
    private final ExecutorService calls = Executors.newCachedThreadPool();
    private WebView view;
    private int waiting; // the call that waits for a question of Android
    private String insets = "";

    @SuppressLint({"SetJavaScriptEnabled"})
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setDecorFitsSystemWindows(false);
        view = new WebView(this);
        view.setBackgroundColor(0xff06281f);
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setAllowFileAccess(false);
        view.getSettings().setTextZoom(100);
        view.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        view.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return page(r.getUrl()); }
            @Override public void onPageFinished(WebView v, String url) { v.evaluateJavascript(insets, null); }
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { recreate(); return true; }
        });
        view.addJavascriptInterface(new Bridge(), "phone");
        view.setOnApplyWindowInsetsListener((v, all) -> {
            Insets i = all.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Insets keys = all.getInsets(WindowInsets.Type.ime());
            float d = getResources().getDisplayMetrics().density;
            insets = String.format(java.util.Locale.ROOT, "for(const [k,v] of [['top',%.1f],['right',%.1f],['bottom',%.1f],['left',%.1f],['keys',%.1f]])document.documentElement.style.setProperty('--'+k,v+'px')",
                i.top / d, i.right / d, i.bottom / d, i.left / d, Math.max(0, keys.bottom - i.bottom) / d);
            view.evaluateJavascript(insets, null);
            return WindowInsets.CONSUMED;
        });
        setContentView(view);
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        view.loadUrl(HOME + "index.html");
    }
    @SuppressLint("GestureBackNavigation") @SuppressWarnings("deprecation") @Override public void onBackPressed() { back(); }
    private void back() { view.evaluateJavascript("window.back&&back()", (r) -> { if (!"true".equals(r)) moveTaskToBack(true); }); }

    @Override protected void onResume() {
        super.onResume();
        shown = this;
        view.onResume();
        calls.execute(() -> { try { App.state.call("checkCertificate", new JSONObject()); } catch (Exception e) { App.state.log("resume " + e); } App.state.resume(); App.state.push(); });
    }
    @Override protected void onPause() { shown = null; view.onPause(); super.onPause(); }
    @Override protected void onDestroy() { calls.shutdown(); view.destroy(); super.onDestroy(); }

    private WebResourceResponse page(Uri url) {
        String name = url.getPath() == null ? "" : url.getPath().substring(1);
        if (!url.toString().startsWith(HOME) || name.contains("..")) return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null);
        try {
            if (name.startsWith("icon/")) return icon(name.substring(5));
            String type = name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" : "text/html";
            return new WebResourceResponse(type, "utf-8", getAssets().open("ui/" + name));
        } catch (IOException | PackageManager.NameNotFoundException e) { return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null); }
    }
    private WebResourceResponse icon(String app) throws PackageManager.NameNotFoundException {
        Drawable d = getPackageManager().getApplicationIcon(app);
        Bitmap b = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888);
        d.setBounds(0, 0, 96, 96);
        d.draw(new Canvas(b));
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.PNG, 100, o);
        return new WebResourceResponse("image/png", null, new java.io.ByteArrayInputStream(o.toByteArray()));
    }

    void send(String kind, Object data) { runOnUiThread(() -> { if (!isDestroyed()) view.evaluateJavascript("window.still&&still.get_" + kind + "(" + script(data) + ")", null); }); }
    // These two end a line in older JavaScript.
    private static String script(Object data) { return String.valueOf(data).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"); }
    private void answer(int id, Object value, String error) {
        JSONObject o = new JSONObject();
        try { if (error == null) o.put("ok", true).put("value", value == null ? JSONObject.NULL : value); else o.put("ok", false).put("error", error); } catch (JSONException ignored) {}
        runOnUiThread(() -> { if (!isDestroyed()) view.evaluateJavascript("still.done(" + id + "," + script(o) + ")", null); });
    }
    private void run(int id, java.util.concurrent.Callable<Object> what) {
        calls.execute(() -> {
            try { answer(id, what.call(), null); }
            catch (Exception e) {
                Throwable t = e instanceof java.util.concurrent.ExecutionException && e.getCause() != null ? e.getCause() : e;
                if (!"LOCKED".equals(t.getMessage())) App.state.log("call " + t);
                answer(id, null, t.getMessage() == null ? t.toString() : t.getMessage());
            }
        });
    }

    private class Bridge {
        @JavascriptInterface public void call(int id, String name, String json) {
            try {
                JSONObject a = new JSONObject(json);
                switch (name) {
                    case "turnOn" -> runOnUiThread(() -> turnOn(id));
                    case "open" -> runOnUiThread(() -> { openSettings(a.optString("what")); answer(id, null, null); });
                    case "apps" -> run(id, MainActivity.this::apps);
                    case "exportSettings" -> runOnUiThread(() -> { waiting = id; pick(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, "AdSwatter settings.json"), SAVE); });
                    case "importSettings" -> runOnUiThread(() -> { waiting = id; pick(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), OPEN); });
                    case "report" -> run(id, () -> {
                        String text = App.state.report();
                        runOnUiThread(() -> startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, "AdSwatter report").putExtra(Intent.EXTRA_TEXT, text), null)));
                        return null;
                    });
                    default -> run(id, () -> App.state.call(name, a));
                }
            } catch (JSONException e) { answer(id, null, e.getMessage()); }
        }
    }

    @SuppressWarnings("deprecation") private void pick(Intent i, int code) {
        try { startActivityForResult(i, code); } catch (ActivityNotFoundException e) { answer(waiting, null, "This phone has no app for that."); }
    }
    private void turnOn(int id) {
        waiting = id;
        Intent ask = VpnService.prepare(this);
        if (ask == null) onActivityResult(ALLOW, RESULT_OK, null); else pick(ask, ALLOW);
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        int id = waiting;
        if (code == ALLOW) {
            if (result != RESULT_OK) { answer(id, null, "Android didn't get your OK, so protection is still off. If you didn't see a question, another VPN may be set to \"Always-on\"."); return; }
            run(id, () -> { App.state.change(new JSONObject().put("enabled", true)); return null; });
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
            return;
        }
        Uri at = data == null ? null : data.getData();
        if (result != RESULT_OK || at == null) { answer(id, false, null); return; }
        run(id, () -> {
            if (code == SAVE) { try (OutputStream o = getContentResolver().openOutputStream(at, "wt")) { o.write(App.state.exported().getBytes(StandardCharsets.UTF_8)); } }
            else try (InputStream in = getContentResolver().openInputStream(at)) { App.state.imported(new String(in.readAllBytes(), StandardCharsets.UTF_8)); }
            return true;
        });
    }

    @SuppressLint("BatteryLife") private void openSettings(String what) {
        String[] all = switch (what) {
            case "certificate" -> new String[] {Settings.ACTION_SECURITY_SETTINGS};
            case "certificates" -> new String[] {"com.android.settings.TRUSTED_CREDENTIALS_USER", Settings.ACTION_SECURITY_SETTINGS};
            case "vpn" -> new String[] {Settings.ACTION_VPN_SETTINGS};
            case "network" -> new String[] {Settings.ACTION_WIRELESS_SETTINGS};
            case "battery" -> new String[] {Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS};
            default -> new String[0];
        };
        for (String a : all) {
            Intent i = new Intent(a);
            if (a.equals(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)) i.setData(Uri.parse("package:" + getPackageName()));
            try { startActivity(i); return; } catch (ActivityNotFoundException | SecurityException ignored) {}
        }
        try { startActivity(new Intent(Settings.ACTION_SETTINGS)); } catch (ActivityNotFoundException ignored) {}
    }

    private Object apps() throws JSONException {
        PackageManager pm = getPackageManager();
        Map<String, String> names = new TreeMap<>(Collator.getInstance());
        List<ResolveInfo> all = pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0);
        for (ResolveInfo r : all) if (!r.activityInfo.packageName.equals(getPackageName())) names.put(r.loadLabel(pm) + "\n" + r.activityInfo.packageName, r.activityInfo.packageName);
        JSONArray out = new JSONArray();
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (Map.Entry<String, String> e : names.entrySet()) if (seen.add(e.getValue())) out.put(new JSONObject().put("id", e.getValue()).put("name", e.getKey().split("\n")[0]));
        return out;
    }
}
