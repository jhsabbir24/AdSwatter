package app.adswatter;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.VpnService;
import android.os.Build;
import android.os.PowerManager;
import android.util.AtomicFile;
import android.util.Base64;
import android.util.Log;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.IDN;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Settings, counts and the decisions that belong to them. There is one of these, in the app's main process. */
class State implements FilterLink.Listener {
    private static final int PORT = 18450;
    private static final long HOUR = 3600000;
    private static final List<String> FAMILY = Arrays.asList("parental", "safeSearch", "blockPrograms", "parentalBlock", "parentalAllow");
    private static final List<String> SITES = Arrays.asList("allowedSites", "adSites", "buttonHidden", "excludedHosts", "parentalBlock", "parentalAllow");
    private static final List<String> ANSWERS = Arrays.asList("adApps", "adBlocking", "tracking", "browsingSecurity", "otherPrograms", "allowedSites", "parentalBlock", "parentalAllow");
    private static final List<String> NEW_LISTS = Arrays.asList("lists", "customLists", "rules", "parental");

    final Context context;
    final Certs certs;
    private final SharedPreferences store;
    private final ScheduledExecutorService work = Executors.newSingleThreadScheduledExecutor(); // slow things, one after another
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private final JSONObject defaults, config;
    private final JSONArray catalogue;
    private final Set<Runnable> watchers = new CopyOnWriteArraySet<>();

    private volatile GuardService guard;
    private FilterLink link;
    private volatile int proxyPort;
    private volatile String web = "off", webError = "";
    private int restarts;
    private boolean trusted, busy, taken;
    private volatile boolean ready;
    private long rules, unlockedUntil;
    private String error = "";
    private final Map<String, String> failed = new TreeMap<>();

    /** Everything that a decision about a name needs. It is replaced as a whole, so reading it needs no lock. */
    private static class Decision {
        Hosts ads = new Hosts().done(), allow = new Hosts().done(), trackers = new Hosts().done(), threats = new Hosts().done(), adult = new Hosts().done();
        Hosts own = new Hosts().done(), ownAllow = new Hosts().done(), sites = new Hosts().done(), familyBlock = new Hosts().done(), familyAllow = new Hosts().done();
        boolean adBlocking, tracking, security, parental, apps;
    }
    private volatile Decision rule = new Decision();

    State(Context context) {
        this.context = context;
        certs = new Certs(context);
        store = context.getSharedPreferences("state", Context.MODE_PRIVATE);
        try {
            unpack();
            defaults = new JSONObject(asset("filter/defaults.json"));
            catalogue = new JSONArray(asset("filter/lists.json"));
            config = new JSONObject(defaults.toString());
            JSONObject saved = load("settings.json");
            for (String k : keys(saved)) if (defaults.has(k)) config.put(k, saved.get(k));
            stats = load("stats.json");
            if (!stats.has("since")) resetStats();
        } catch (Exception e) { throw new IllegalStateException(e); }
        setRule(new Decision());
        work.execute(() -> { trusted = certs.isTrusted(); readLists(); if (enabled()) resume(); push(); });
        work.scheduleWithFixedDelay(this::refresh, 5 * 60, 30 * 60, TimeUnit.SECONDS);
    }

    // ---- files ----
    /** InputStream.readAllBytes only came with Android 13. */
    static byte[] read(InputStream in) throws IOException {
        java.io.ByteArrayOutputStream all = new java.io.ByteArrayOutputStream();
        byte[] b = new byte[65536];
        for (int n; (n = in.read(b)) > 0; ) all.write(b, 0, n);
        return all.toByteArray();
    }
    private File file(String name) { return new File(context.getFilesDir(), name); }
    private String asset(String name) throws IOException { try (InputStream in = context.getAssets().open(name)) { return new String(read(in), StandardCharsets.UTF_8); } }
    private JSONObject load(String name) {
        try { return new JSONObject(new String(new AtomicFile(file(name)).readFully(), StandardCharsets.UTF_8)); } catch (Exception e) { return new JSONObject(); }
    }
    /** Written in one step: a crash can't leave half a file behind. */
    private synchronized void save(String name, JSONObject data) {
        AtomicFile f = new AtomicFile(file(name));
        FileOutputStream out = null;
        try { out = f.startWrite(); out.write(data.toString().getBytes(StandardCharsets.UTF_8)); f.finishWrite(out); } catch (IOException e) { if (out != null) f.failWrite(out); log("save " + e); }
    }
    /** Node.js can only read real files, so the filter's few files are copied out of the app. */
    private void unpack() throws Exception {
        long stamp = context.getPackageManager().getPackageInfo(context.getPackageName(), 0).lastUpdateTime;
        File dir = file("filter");
        if (store.getLong("unpacked", 0) == stamp && new File(dir, "main.js").exists()) return;
        dir.mkdirs();
        file("lists").mkdirs();
        for (String n : context.getAssets().list("filter")) try (InputStream in = context.getAssets().open("filter/" + n)) { Files.write(new File(dir, n).toPath(), read(in)); }
        store.edit().putLong("unpacked", stamp).apply();
    }
    private final ArrayDeque<String> logged = new ArrayDeque<>();
    void log(String text) {
        Log.i("AdSwatter", text);
        synchronized (logged) { logged.add(java.time.Instant.now() + " " + text); if (logged.size() > 200) logged.remove(); }
    }

    static List<String> keys(JSONObject o) { List<String> l = new ArrayList<>(); for (Iterator<String> i = o.keys(); i.hasNext(); ) l.add(i.next()); return l; }
    private static List<String> strings(JSONArray a) { List<String> l = new ArrayList<>(); for (int i = 0; a != null && i < a.length(); i++) l.add(a.optString(i)); return l; }
    private synchronized boolean is(String key) { return config.optBoolean(key); }
    private synchronized List<String> list(String key) { return strings(config.optJSONArray(key)); }

    // ---- on and off ----
    boolean enabled() { return is("enabled"); }
    int proxyPort() { return proxyPort; }
    boolean ready() { return ready; }
    List<String> excludedApps() { return list("adApps"); }
    synchronized void markOn() { put("enabled", true); save("settings.json", config); }
    private synchronized void put(String key, Object value) { try { config.put(key, value); } catch (JSONException e) { throw new IllegalArgumentException(e); } }

    void turn(boolean on) {
        put("enabled", on);
        synchronized (this) { save("settings.json", config); }
        if (on) { taken = false; error = ""; start(); }
        else { GuardService g = guard; if (g != null) g.end(); work.execute(this::syncFilter); }
        push();
    }
    /** After a restart of the phone, an update of the app, or when Android stopped the app. */
    void resume() { if (enabled() && guard == null) start(); }
    private void start() {
        if (VpnService.prepare(context) != null) { error = "Android needs your permission again. Turn protection off and on."; push(); return; }
        try { context.startForegroundService(new Intent(context, GuardService.class)); } catch (RuntimeException e) { log("start " + e); error = "Android didn't let AdSwatter start in the background. Open the app and turn protection on."; push(); }
    }
    boolean isGuard(GuardService g) { return guard == g && enabled(); }
    void guardStarted(GuardService g) {
        guard = g;
        if (!enabled()) { g.end(); return; }
        // Android and the app may both start it, for example after an update.
        if (!g.isOpen() && !g.connect()) { error = "Android didn't open the connection. Turn protection off and on."; push(); return; }
        error = "";
        work.execute(() -> { if (!hasLists()) download(0); syncFilter(); });
        push();
    }
    void guardGone(GuardService g) { if (guard == g) guard = null; push(); }
    /** Another VPN app took the place. Android allows one at a time. */
    void revoked() { taken = true; turn(false); }
    void later(Runnable r, long ms) { timer.schedule(() -> { try { r.run(); } catch (RuntimeException e) { log("later " + e); } }, ms, TimeUnit.MILLISECONDS); }

    // ---- the filter for web pages ----
    /** Starts or stops it, whatever the settings now ask for. Runs on the work thread. */
    private void syncFilter() {
        trusted = certs.isTrusted();
        boolean want = enabled() && is("filterHttps") && trusted;
        if (!want) { stopFilter(); web = "off"; push(); return; }
        if (link != null) return;
        web = "starting"; webError = ""; push();
        FilterLink l = link = new FilterLink(context, this);
        try {
            JSONObject r = l.ask("start", new JSONObject().put("dir", context.getFilesDir().getPath()).put("config", forFilter()).put("ca", certs.read()).put("port", PORT).put("extraCAs", certs.roots()));
            int port = r.getInt("port");
            if (r.optInt("rules") == 0) r = l.ask("update", null);
            if (r.optInt("rules") == 0) throw new IOException("The filter lists didn't download. Check your internet connection.");
            applyFilter(r);
            proxyPort = port;
            web = "on";
            GuardService g = guard;
            if (g != null) g.connect();
            FilterLink mine = l;
            later(() -> { if (link == mine) restarts = 0; }, 60000);
        } catch (Exception e) {
            log("filter " + e);
            webError = e.getMessage() == null ? e.toString() : e.getMessage();
            web = "failed";
            if (link == l) { stopFilter(); retry(); }
        }
        push();
    }
    private void stopFilter() {
        FilterLink l = link;
        link = null;
        if (l != null) l.close();
        if (proxyPort != 0) { proxyPort = 0; GuardService g = guard; if (g != null && enabled()) g.connect(); }
    }
    @Override public void onGone(FilterLink gone) {
        // First of all, browsers must stop using a filter that isn't there.
        if (link == gone && proxyPort != 0) { proxyPort = 0; GuardService g = guard; if (g != null) g.connect(); }
        work.execute(() -> { if (link != gone) return; log("filter stopped"); link = null; web = "starting"; retry(); push(); });
    }
    private void retry() {
        if (restarts++ < 5) work.schedule(this::syncFilter, 2L * restarts, TimeUnit.SECONDS);
        else { web = "failed"; if (webError.isEmpty()) webError = "Page cleaning keeps stopping."; }
    }
    private synchronized JSONObject forFilter() throws JSONException { return new JSONObject(config.toString()); }
    private void tellFilter() {
        FilterLink l = link;
        if (l == null || proxyPort == 0) return;
        try { applyFilter(l.ask("config", forFilter())); } catch (Exception e) { log("config " + e); }
    }
    private void applyFilter(JSONObject r) {
        if (r == null) return;
        rules = r.optLong("rules");
        JSONArray f = r.optJSONArray("failed");
        synchronized (failed) {
            failed.keySet().removeIf((k) -> k.startsWith("web:"));
            for (int i = 0; f != null && i < f.length(); i++) failed.put("web:" + f.optJSONObject(i).optString("id"), f.optJSONObject(i).optString("name"));
        }
        push();
    }
    @Override public void onMessage(String type, JSONObject m) {
        try {
            switch (type) {
                case "requests" -> { JSONArray a = m.getJSONArray("data"); for (int i = 0; i < a.length(); i++) add(a.getJSONObject(i)); }
                case "busy" -> { busy = m.getBoolean("data"); push(); }
                case "lists" -> applyFilter(m.getJSONObject("data"));
                case "log" -> log(m.optString("data"));
                case "hide" -> {
                    String line = m.getJSONObject("data").getString("rule");
                    LinkedHashSet<String> lines = new LinkedHashSet<>(Arrays.asList(config.getString("rules").split("\n")));
                    lines.remove("");
                    if (lines.add(line)) change(new JSONObject().put("rules", String.join("\n", lines)));
                }
                case "button" -> {
                    // From the button on a web page. With a password set, change() refuses and the page says so.
                    JSONObject d = m.getJSONObject("data");
                    String site = d.getString("site");
                    JSONObject patch = new JSONObject();
                    if (d.optBoolean("hide")) patch.put("buttonHidden", new JSONArray(list("buttonHidden")).put(site));
                    else {
                        List<String> rest = list("adSites");
                        rest.removeIf((s) -> s.equals(site) || s.endsWith("." + site));
                        if (d.optBoolean("show")) rest.add(site);
                        else if (d.optBoolean("search") && is("showSearchAds")) patch.put("showSearchAds", false);
                        patch.put("adSites", new JSONArray(rest));
                    }
                    change(patch);
                }
                default -> {}
            }
        } catch (Exception e) { log(type + " " + e.getMessage()); }
    }

    // ---- filter lists for all apps ----
    private synchronized List<JSONObject> lists() {
        List<JSONObject> all = new ArrayList<>();
        try {
            JSONObject picked = config.getJSONObject("lists");
            for (int i = 0; i < catalogue.length(); i++) {
                JSONObject l = new JSONObject(catalogue.getJSONObject(i).toString());
                boolean on = l.optString("group").equals("adult") ? config.getBoolean("parental") : picked.optBoolean(l.getString("id"), l.optBoolean("on", true));
                all.add(l.put("enabled", on));
            }
            JSONArray own = config.getJSONArray("customLists");
            for (int i = 0; i < own.length(); i++) {
                JSONObject l = new JSONObject(own.getJSONObject(i).toString());
                StringBuilder id = new StringBuilder("user-");
                byte[] h = MessageDigest.getInstance("SHA-1").digest(l.getString("url").getBytes(StandardCharsets.UTF_8));
                for (int j = 0; j < 6; j++) id.append(String.format("%02x", h[j]));
                all.add(l.put("id", id.toString()).put("group", "custom").put("enabled", true));
            }
            for (JSONObject l : all) { long at = listFile(l.getString("id")).lastModified(); l.put("updated", at == 0 ? JSONObject.NULL : at); }
        } catch (Exception e) { log("lists " + e); }
        return all;
    }
    private File listFile(String id) { return file("lists/" + id + ".txt"); }
    private boolean hasLists() { return listFile("dns").exists(); }
    private void refresh() { if (enabled()) try { download(24 * HOUR); if (web.equals("failed")) { restarts = 0; syncFilter(); } } catch (RuntimeException e) { log("refresh " + e); } }

    /** Gets what is missing or older than maxAge. A failed download keeps the old copy. */
    private void download(long maxAge) {
        busy = true; push();
        boolean changed = false;
        for (JSONObject l : lists()) {
            String id = l.optString("id");
            // The rest is only for web pages, and the filter gets it by itself.
            if (!l.optBoolean("enabled") || !(l.optBoolean("dns") || l.optString("group").equals("custom"))) continue;
            File f = listFile(id);
            if (System.currentTimeMillis() - f.lastModified() < maxAge) continue;
            Exception problem = null;
            List<String> from = addresses(l);
            for (int n = 0; n < 4; n++) {
                try { fetch(from.get(n % from.size()), f); problem = null; changed = true; break; } catch (Exception e) { problem = e; }
                try { Thread.sleep(1500L * (n + 1)); } catch (InterruptedException e) { return; }
            }
            synchronized (failed) { if (problem == null) failed.remove(id); else { failed.put(id, l.optString("name")); log("list failed " + id + " " + problem); } }
        }
        busy = false;
        if (changed || !ready) readLists();
        // Without the main list nothing much is blocked, so don't wait for the next round.
        if (!ready) work.schedule(this::refresh, 45, TimeUnit.SECONDS);
        push();
    }
    /** Where a list can be downloaded. The first server is sometimes busy, and some networks block it. */
    private static List<String> addresses(JSONObject l) {
        String url = l.optString("url");
        List<String> all = new ArrayList<>(Arrays.asList(url));
        if (l.has("mirror")) all.add(l.optString("mirror"));
        String copy = url.replaceFirst("^https://raw\\.githubusercontent\\.com/([^/]+)/([^/]+)/([^/]+)/", "https://cdn.jsdelivr.net/gh/$1/$2@$3/");
        if (!copy.equals(url)) all.add(copy);
        return all;
    }
    private static void fetch(String url, File to) throws IOException {
        if (!url.startsWith("https://")) throw new IOException("only https:// addresses are allowed");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000); c.setReadTimeout(60000);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            byte[] b;
            try (InputStream in = c.getInputStream()) { b = read(in); }
            if (b.length < 20 || new String(b, 0, 60 > b.length ? b.length : 60, StandardCharsets.UTF_8).trim().startsWith("<")) throw new IOException("not a filter list");
            File part = new File(to.getPath() + ".part");
            Files.write(part.toPath(), b);
            if (!part.renameTo(to)) throw new IOException("could not save");
        } finally { c.disconnect(); }
    }
    private void readLists() {
        Decision d = new Decision();
        d.ads = new Hosts(); d.allow = new Hosts(); d.trackers = new Hosts(); d.threats = new Hosts(); d.adult = new Hosts();
        for (JSONObject l : lists()) {
            File f = listFile(l.optString("id"));
            if (!l.optBoolean("enabled") || !f.exists()) continue;
            String group = l.optString("group");
            try (BufferedReader in = Hosts.open(f)) {
                switch (group) {
                    case "apps", "custom" -> Hosts.rules(in, d.ads, d.allow);
                    case "trackers" -> { if (l.optBoolean("dns")) Hosts.rules(in, d.trackers, null); }
                    case "threats" -> Hosts.hosts(in, d.threats);
                    case "adult" -> Hosts.hosts(in, d.adult);
                    default -> {}
                }
            } catch (IOException e) { log("read " + e); }
        }
        d.ads.done(); d.allow.done(); d.trackers.done(); d.threats.done(); d.adult.done();
        setRule(d);
        ready = d.ads.size() > 0 || lists().stream().noneMatch((l) -> l.optString("id").equals("dns") && l.optBoolean("enabled"));
        GuardService g = guard; // the connection waits for the lists
        if (ready && g != null && !g.isOpen() && enabled() && !g.connect()) error = "Android didn't open the connection. Turn protection off and on.";
        push();
    }
    /** Takes the lists from `d` and the switches from the settings. */
    private synchronized void setRule(Decision d) {
        d.adBlocking = is("adBlocking"); d.tracking = is("tracking"); d.security = is("browsingSecurity"); d.parental = is("parental"); d.apps = is("otherPrograms");
        d.sites = new Hosts().add(list("allowedSites")).done();
        d.familyBlock = new Hosts().add(list("parentalBlock")).done();
        d.familyAllow = new Hosts().add(list("parentalAllow")).done();
        d.own = new Hosts(); d.ownAllow = new Hosts();
        for (String line : config.optString("rules").split("\n")) Hosts.rule(line.trim(), d.own, d.ownAllow);
        d.own.done(); d.ownAllow.done();
        rule = d;
    }
    private void switches() {
        Decision o = rule, d = new Decision();
        d.ads = o.ads; d.allow = o.allow; d.trackers = o.trackers; d.threats = o.threats; d.adult = o.adult;
        setRule(d);
    }

    /** Android remembers answers for a while. A new connection starts without them, so that a change works at once. */
    private void forget() { GuardService g = guard; if (g != null && enabled()) g.connect(); }

    /** Null when the name is fine, otherwise the reason to block it. */
    String decide(String host) {
        Decision d = rule;
        if (d.parental && !d.familyAllow.has(host) && (d.adult.has(host) || d.familyBlock.has(host))) return "parental";
        if (d.sites.has(host)) return null;
        if (d.security && d.threats.has(host)) return "threats";
        if (!d.apps || d.ownAllow.has(host)) return null;
        if (d.adBlocking && d.own.has(host)) return "ads";
        if (!d.ads.has(host) || d.allow.has(host)) return null;
        boolean tracker = d.trackers.has(host);
        return tracker ? d.tracking ? "trackers" : null : d.adBlocking ? "ads" : null;
    }

    // ---- counts: numbers only, the addresses people visit are never written down ----
    private JSONObject stats;
    private final ArrayDeque<JSONObject> recent = new ArrayDeque<>();
    private long nextEntry = 1;
    private boolean statsSoon, showSoon;

    void record(String host, String app, String by) {
        try { add(new JSONObject().put("time", System.currentTimeMillis()).put("host", host).put("site", host).put("app", app).put("type", "name").put("action", by == null ? "allowed" : "blocked").put("by", by)); } catch (JSONException ignored) {}
    }
    private void add(JSONObject e) throws JSONException {
        boolean blocked = "blocked".equals(e.optString("action"));
        String by = e.optString("by"), host = e.optString("host");
        synchronized (recent) {
            // Android asks for the same name several times in a row.
            JSONObject last = recent.peekLast();
            if (last != null && last.optString("host").equals(host) && last.optString("type").equals("name") && e.optString("type").equals("name") && e.optLong("time") - last.optLong("time") < 2000) return;
            e.remove("url");
            recent.add(e.put("id", nextEntry++));
            if (recent.size() > 1000) recent.remove();
            if (blocked) {
                JSONObject days = stats.getJSONObject("days"), hosts = stats.getJSONObject("hosts");
                String today = LocalDate.now().toString();
                if (!days.has(today)) days.put(today, new JSONObject());
                JSONObject day = days.getJSONObject(today);
                day.put(by, day.optLong(by) + 1);
                if (by.equals("ads") || by.equals("trackers")) hosts.put(host, hosts.optLong(host) + 1);
                if (hosts.length() > 600) { List<String> k = keys(hosts); k.sort((a, b) -> Long.compare(hosts.optLong(b), hosts.optLong(a))); for (String x : k.subList(400, k.size())) hosts.remove(x); }
            }
            if (!statsSoon) { statsSoon = true; later(this::saveStats, 15000); }
            if (!showSoon) { showSoon = true; later(() -> { synchronized (recent) { showSoon = false; } MainActivity a = MainActivity.shown; if (a != null) a.send("stats", summary()); }, 500); }
        }
        GuardService g = guard;
        if (blocked && g != null) { g.redraw(); if (by.equals("threats") && (e.optString("type").equals("main_frame") || e.optString("type").equals("name"))) g.warn(host); }
    }
    private void saveStats() { synchronized (recent) { statsSoon = false; save("stats.json", stats); } }
    private void resetStats() {
        synchronized (recent) {
            try { stats = new JSONObject().put("since", LocalDate.now().toString()).put("days", new JSONObject()).put("hosts", new JSONObject()); } catch (JSONException ignored) {}
            recent.clear();
            save("stats.json", stats);
        }
    }
    long blockedToday() { synchronized (recent) { JSONObject d = stats.optJSONObject("days"); d = d == null ? null : d.optJSONObject(LocalDate.now().toString()); return d == null ? 0 : d.optLong("ads") + d.optLong("trackers"); } }
    private JSONObject summary() {
        synchronized (recent) {
            try {
                JSONObject days = stats.getJSONObject("days"), hosts = stats.getJSONObject("hosts"), total = new JSONObject();
                String[] kinds = {"ads", "trackers", "threats", "parental"};
                for (String k : kinds) { long n = 0; for (String d : keys(days)) n += days.getJSONObject(d).optLong(k); total.put(k, n); }
                JSONArray week = new JSONArray(), top = new JSONArray();
                for (int i = 6; i >= 0; i--) {
                    String d = LocalDate.now().minusDays(i).toString();
                    JSONObject from = days.optJSONObject(d), day = new JSONObject().put("day", d);
                    for (String k : kinds) day.put(k, from == null ? 0 : from.optLong(k));
                    week.put(day);
                }
                List<String> k = keys(hosts);
                k.sort((a, b) -> Long.compare(hosts.optLong(b), hosts.optLong(a)));
                for (String h : k.subList(0, Math.min(10, k.size()))) top.put(new JSONObject().put("host", h).put("count", hosts.optLong(h)));
                return new JSONObject().put("since", stats.getString("since")).put("total", total).put("today", week.getJSONObject(6)).put("week", week).put("top", top);
            } catch (JSONException e) { throw new IllegalStateException(e); }
        }
    }

    // ---- settings ----
    boolean locked() { return store.contains("password") && System.currentTimeMillis() > unlockedUntil; }
    private boolean needsUnlock(JSONObject p) {
        if (!locked()) return false;
        for (String k : keys(p)) {
            if (FAMILY.contains(k) || Arrays.asList("allowedSites", "adSites", "adBrowsers", "adApps", "excludedHosts").contains(k)) return true;
            if (Arrays.asList("enabled", "filterHttps", "adBlocking", "tracking", "browsingSecurity", "otherPrograms").contains(k) && !p.optBoolean(k)) return true;
        }
        return false;
    }
    private static String cleanSite(String s) {
        try {
            s = s.trim();
            String h = new URI(s.matches("^\\w+://.*") ? s : "http://" + s).getRawAuthority();
            if (h == null) return "";
            h = IDN.toASCII(h.replaceAll("^.*@|:\\d+$", "")).toLowerCase(java.util.Locale.ROOT).replaceAll("^((\\*|www)\\.)+", "");
            return h.matches("[a-z0-9._-]+") ? h : "";
        } catch (Exception e) { return ""; }
    }
    private JSONObject checked(JSONObject patch) throws JSONException {
        JSONObject out = new JSONObject();
        for (String k : keys(patch)) {
            Object v = patch.get(k), d = defaults.opt(k);
            if (d == null || k.equals("upstreamProxy") || k.equals("enabled")) continue;
            if (d instanceof Number ? !(v instanceof Number) : d.getClass() != v.getClass()) continue;
            if (SITES.contains(k)) { LinkedHashSet<String> all = new LinkedHashSet<>(); for (String s : strings((JSONArray) v)) all.add(cleanSite(s)); all.remove(""); v = new JSONArray(all); }
            else if (k.equals("customLists") || k.equals("userscripts")) {
                JSONArray in = (JSONArray) v, keep = new JSONArray();
                for (int i = 0; i < in.length(); i++) {
                    JSONObject o = in.optJSONObject(i);
                    if (o == null) continue;
                    if (k.equals("userscripts")) { if (o.opt("code") instanceof String) keep.put(new JSONObject().put("enabled", o.optBoolean("enabled")).put("name", o.optString("name", "Untitled script")).put("code", o.getString("code"))); }
                    else if (o.optString("url").matches("^https://\\S+$")) keep.put(new JSONObject().put("url", o.getString("url")).put("name", o.optString("name", o.getString("url"))).put("about", "Added by you."));
                }
                v = keep;
            } else if (k.equals("cookieMinutes")) v = Math.max(0, Math.min(525600, ((Number) v).intValue()));
            out.put(k, v);
        }
        return out;
    }
    void change(JSONObject given) throws Exception {
        JSONObject patch = checked(given);
        JSONObject test = new JSONObject(patch.toString());
        if (given.opt("enabled") instanceof Boolean b) test.put("enabled", b);
        if (needsUnlock(test)) throw new IOException("LOCKED");
        synchronized (this) { for (String k : keys(patch)) config.put(k, patch.get(k)); save("settings.json", config); }
        switches();
        if (test.has("enabled")) turn(test.getBoolean("enabled"));
        GuardService g = guard;
        if (g != null && enabled() && !Collections.disjoint(keys(patch), ANSWERS)) g.connect();
        boolean lists = !Collections.disjoint(keys(patch), NEW_LISTS);
        push();
        work.execute(() -> {
            if (lists && enabled()) { download(24 * HOUR); readLists(); forget(); }
            if (patch.has("filterHttps")) { restarts = 0; syncFilter(); }
            tellFilter();
        });
    }
    private static byte[] hash(String password, byte[] salt) throws Exception { return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(new PBEKeySpec(password.toCharArray(), salt, 120000, 256)).getEncoded(); }

    /** What the screens ask for. Runs on a background thread. */
    Object call(String name, JSONObject a) throws Exception {
        switch (name) {
            case "get": return snapshot();
            case "change": change(a.getJSONObject("patch")); return null;
            case "update": work.submit(() -> { download(0); FilterLink l = link; if (l != null && proxyPort != 0) try { applyFilter(l.ask("update", null)); } catch (Exception e) { log("update " + e); } }).get(); return null;
            case "recent": {
                long after = a.optLong("after");
                JSONArray out = new JSONArray();
                synchronized (recent) { int skip = recent.size() - 300; for (JSONObject e : recent) if (skip-- <= 0 && e.getLong("id") > after) out.put(e); }
                return out;
            }
            case "resetStats": resetStats(); push(); return null;
            case "certificate": return work.submit(this::makeCertificate).get();
            case "checkCertificate": work.submit(() -> { restarts = 0; if (certs.isTrusted() != trusted || web.equals("failed")) syncFilter(); }).get(); return trusted;
            case "password": {
                if (locked()) throw new IOException("LOCKED");
                String next = a.optString("next");
                if (next.isEmpty()) store.edit().remove("password").apply();
                else { byte[] salt = new byte[16]; new SecureRandom().nextBytes(salt); store.edit().putString("password", b64(salt) + ":" + b64(hash(next, salt))).apply(); }
                unlockedUntil = System.currentTimeMillis() + 300000;
                push();
                return null;
            }
            case "unlock": {
                Thread.sleep(400);
                String[] p = store.getString("password", ":").split(":");
                boolean ok = p.length == 2 && MessageDigest.isEqual(hash(a.getString("password"), Base64.decode(p[0], Base64.NO_WRAP)), Base64.decode(p[1], Base64.NO_WRAP));
                if (ok) { unlockedUntil = System.currentTimeMillis() + 300000; push(); }
                return ok;
            }
            case "licences": return asset("licences.txt");
            default: throw new IOException("Unknown: " + name);
        }
    }
    private static String b64(byte[] b) { return Base64.encodeToString(b, Base64.NO_WRAP); }

    /** The filter makes the certificate, because Android can't make one with a key that the filter may use. */
    private Object makeCertificate() throws Exception {
        if (certs.read() == null) {
            FilterLink l = new FilterLink(context, new FilterLink.Listener() {
                @Override public void onMessage(String type, JSONObject m) { if (type.equals("log")) log(m.optString("data")); }
                @Override public void onGone(FilterLink gone) {}
            });
            try { certs.write(l.ask("certificate", null)); } finally { l.close(); }
            Thread.sleep(1200); // that process has to end before the next one can start
        }
        certs.export();
        return null;
    }
    String exported() throws JSONException { JSONObject o; synchronized (this) { o = new JSONObject(config.toString()); } o.remove("enabled"); o.remove("upstreamProxy"); return o.toString(2); }
    void imported(String text) throws Exception {
        JSONObject o;
        try { o = new JSONObject(text); } catch (JSONException e) { throw new IOException("That file is not an AdSwatter settings file."); }
        o.remove("enabled");
        change(o);
    }
    /** For asking for help. It holds no address of any kind: the person is told so. */
    String report() throws JSONException {
        StringBuilder b = new StringBuilder("AdSwatter " + version() + ", Android " + Build.VERSION.RELEASE + " (" + Build.VERSION.SDK_INT + "), " + Build.MANUFACTURER + " " + Build.MODEL + ", " + String.join(" ", Build.SUPPORTED_ABIS) + "\n");
        JSONObject s = status();
        for (String k : keys(s)) if (!k.equals("lists")) b.append(k).append(": ").append(s.get(k)).append('\n');
        synchronized (this) { for (String k : keys(config)) if (config.get(k) instanceof Boolean) b.append(k).append(": ").append(config.get(k)).append('\n'); }
        b.append('\n');
        synchronized (logged) { for (String l : logged) b.append(l).append('\n'); }
        return b.toString().replaceAll("\\w+://\\S+", "[address]").replaceAll("(?i)\\b(?:[a-z0-9-]+\\.)+(?!js\\b|json\\b|txt\\b|java\\b|sock\\b|crt\\b)[a-z]{2,}\\b", "[address]").replaceAll("\\b\\d{1,3}(\\.\\d{1,3}){3}\\b", "[address]");
    }
    private String version() { try { return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName; } catch (Exception e) { return ""; } }

    /** The server that the person picked under "Private DNS", or nothing. This app itself is outside its own VPN, so it sees the real network. */
    String privateDns() {
        ConnectivityManager c = context.getSystemService(ConnectivityManager.class);
        LinkProperties p = c.getLinkProperties(c.getActiveNetwork());
        return p == null || p.getPrivateDnsServerName() == null ? "" : p.getPrivateDnsServerName();
    }

    private JSONObject status() throws JSONException {
        GuardService g = guard;
        JSONArray lists = new JSONArray(lists());
        String dns = privateDns();
        JSONArray bad = new JSONArray();
        synchronized (failed) { for (String n : new LinkedHashSet<>(failed.values())) bad.put(n); }
        return new JSONObject().put("ready", ready).put("busy", busy).put("on", g != null && enabled() && dns.isEmpty()).put("rules", Math.max(rule.ads.size(), 0) + rules)
            .put("lists", lists).put("failed", bad).put("error", error).put("taken", taken).put("web", web).put("webError", webError).put("certificate", certs.exists()).put("trusted", trusted)
            .put("privateDns", dns).put("lockdown", g != null && g.isLockdownEnabled()).put("alwaysOn", g != null && g.isAlwaysOn())
            .put("unlimited", context.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(context.getPackageName()))
            .put("restricted", context.getSystemService(ActivityManager.class).isBackgroundRestricted());
    }
    private JSONObject snapshot() throws JSONException {
        JSONObject c;
        synchronized (this) { c = new JSONObject(config.toString()); }
        return new JSONObject().put("config", c).put("status", status()).put("stats", summary()).put("version", version()).put("hasPassword", store.contains("password")).put("locked", locked());
    }

    void watch(Runnable r) { watchers.add(r); }
    void unwatch(Runnable r) { watchers.remove(r); }
    void push() {
        for (Runnable r : watchers) r.run();
        MainActivity a = MainActivity.shown;
        if (a != null) try { a.send("state", snapshot()); } catch (JSONException e) { log("push " + e); }
    }
}
