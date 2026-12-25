package app.adswatter;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.net.ConnectivityManager;
import android.net.DnsResolver;
import android.net.LinkProperties;
import android.net.Network;
import android.net.ProxyInfo;
import android.net.VpnService;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructPollfd;
import java.io.FileDescriptor;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Keeps protection running in the background. Only questions about names (DNS) come through here, never what
 * apps send or receive. When pages are cleaned too, it also tells browsers to go through the filter on this phone.
 */
public class GuardService extends VpnService {
    static final String PAUSE = "pause";
    private static final String OWN = "10.215.173.1", DNS = "10.215.173.2", OTHER_DNS = "10.215.173.3";
    // Home networks and the phone itself never go through the filter.
    private static final List<String> LOCAL = Arrays.asList(("localhost,127.*,10.*,192.168.*,169.254.*,*.local,*.localhost,[::1]," + String.join(",", java.util.stream.IntStream.range(16, 32).mapToObj(i -> "172." + i + ".*").toArray(String[]::new))).split(","));

    private ExecutorService answers;
    private Tunnel tunnel;
    private boolean paused, other;
    private final ConnectivityManager.NetworkCallback network = new ConnectivityManager.NetworkCallback() {
        @Override public void onLinkPropertiesChanged(Network n, LinkProperties p) {
            synchronized (GuardService.this) { if (paused == (p.getPrivateDnsServerName() != null) || !App.state.enabled()) return; connect(); }
            getSystemService(NotificationManager.class).notify(1, notification());
            App.state.push();
        }
    };
    private long drawn;
    private boolean drawSoon;

    private class Tunnel extends Thread {
        final ParcelFileDescriptor fd;
        final FileDescriptor[] stop;
        final FileOutputStream out;

        Tunnel(ParcelFileDescriptor fd) throws Exception { super("dns"); this.fd = fd; stop = Os.pipe(); out = new FileOutputStream(fd.getFileDescriptor()); }

        void end() { try { Os.write(stop[1], new byte[1], 0, 1); } catch (Exception ignored) {} }
        synchronized void write(byte[] packet) { if (packet != null) try { out.write(packet); } catch (IOException ignored) {} }

        @Override public void run() {
            FileInputStream in = new FileInputStream(fd.getFileDescriptor());
            byte[] p = new byte[32768];
            StructPollfd data = new StructPollfd(), end = new StructPollfd();
            data.fd = fd.getFileDescriptor(); data.events = (short) OsConstants.POLLIN;
            end.fd = stop[0]; end.events = (short) OsConstants.POLLIN;
            try {
                while (true) {
                    Os.poll(new StructPollfd[] {data, end}, -1);
                    if (end.revents != 0 || (data.revents & ~OsConstants.POLLIN) != 0) break;
                    int n = in.read(p);
                    if (n <= 0) continue;
                    Dns.Query q = Dns.read(p, n);
                    if (q == null) { write(Dns.refuse(p, n)); continue; }
                    answer(this, q);
                }
            } catch (Exception e) { App.state.log("dns " + e); }
            synchronized (this) { try { fd.close(); } catch (IOException ignored) {} }
            try { Os.close(stop[0]); Os.close(stop[1]); } catch (Exception ignored) {}
            // Android can also close it from its side, for example around an update of the app. Then open it again.
            boolean lost;
            synchronized (GuardService.this) { lost = tunnel == this; if (lost) tunnel = null; }
            if (lost) { App.state.log("connection lost"); App.state.later(() -> { if (App.state.isGuard(GuardService.this)) connect(); }, 1500); }
        }
    }

    private void answer(Tunnel t, Dns.Query q) {
        // Firefox asks for this name to find out if it may use a DNS service of its own.
        if (q.host.equals("use-application-dns.net")) { t.write(Dns.packet(q, Dns.error(q, 3))); return; }
        State s = App.state;
        String by = s.decide(q.host);
        if (q.type == Dns.A || by != null && q.type == Dns.AAAA) s.record(q.host, appOf(q), by);
        if (by != null) { t.write(Dns.packet(q, Dns.blocked(q))); return; }
        // Android asks the network's own DNS, encrypted if the phone is set up that way.
        DnsResolver.getInstance().rawQuery(null, q.message, DnsResolver.FLAG_EMPTY, answers, null, new DnsResolver.Callback<>() {
            @Override public void onAnswer(byte[] a, int code) { t.write(Dns.packet(q, a.length < 12 ? Dns.error(q, 2) : a)); }
            @Override public void onError(DnsResolver.DnsException e) { t.write(Dns.packet(q, Dns.error(q, 2))); }
        });
    }

    private final ConcurrentHashMap<Integer, String> names = new ConcurrentHashMap<>();
    private String appOf(Dns.Query q) {
        try {
            int uid = getSystemService(ConnectivityManager.class).getConnectionOwnerUid(OsConstants.IPPROTO_UDP,
                new InetSocketAddress(InetAddress.getByAddress(q.from), q.fromPort), new InetSocketAddress(InetAddress.getByAddress(q.to), q.toPort));
            if (uid < 10000) return "Android";
            return names.computeIfAbsent(uid, u -> {
                PackageManager pm = getPackageManager();
                String[] all = pm.getPackagesForUid(u);
                try { return all == null ? "" : pm.getApplicationLabel(pm.getApplicationInfo(all[0], 0)).toString(); } catch (PackageManager.NameNotFoundException e) { return ""; }
            });
        } catch (Exception e) { return ""; }
    }

    synchronized boolean isOpen() { return tunnel != null; }
    /** Opens the connection, or replaces it when something changed. */
    synchronized boolean connect() {
        State s = App.state;
        // With a Private DNS server of the person's choice, Android sends every question there and never here, and
        // apps would lose the internet. So this steps aside until that changes.
        paused = !s.privateDns().isEmpty();
        if (paused) { if (tunnel != null) tunnel.end(); tunnel = null; return true; }
        // Android remembers answers. One from before the lists are read would let an ad server through for minutes.
        if (!s.ready()) return true;
        other = !other; // another address makes Android forget its old answers
        String dns = other ? OTHER_DNS : DNS;
        try {
            Builder b = new Builder().setSession("AdSwatter").addAddress(OWN, 32).addRoute(dns, 32).addDnsServer(dns)
                .allowFamily(OsConstants.AF_INET).allowFamily(OsConstants.AF_INET6).setMtu(16000).setBlocking(false).setMetered(false).setConfigureIntent(open());
            b.addDisallowedApplication(getPackageName());
            for (String app : s.excludedApps()) try { b.addDisallowedApplication(app); } catch (PackageManager.NameNotFoundException ignored) {}
            int port = s.proxyPort();
            if (port > 0) b.setHttpProxy(ProxyInfo.buildDirectProxy("127.0.0.1", port, LOCAL));
            ParcelFileDescriptor fd = b.establish();
            if (fd == null) return false; // the person has not allowed it, or took it back
            Tunnel old = tunnel;
            tunnel = new Tunnel(fd);
            tunnel.start();
            s.log("connected" + (port > 0 ? " with page filter" : ""));
            if (old != null) old.end();
            return true;
        } catch (Exception e) { s.log("connect " + e); return false; }
    }

    @Override public void onCreate() {
        super.onCreate();
        answers = Executors.newFixedThreadPool(2);
        getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(network);
        NotificationChannel c = new NotificationChannel("on", "Protection", NotificationManager.IMPORTANCE_LOW);
        c.setShowBadge(false);
        c.setDescription("Shows that AdSwatter is running.");
        getSystemService(NotificationManager.class).createNotificationChannel(c);
        c = new NotificationChannel("warnings", "Scam sites", NotificationManager.IMPORTANCE_DEFAULT);
        getSystemService(NotificationManager.class).createNotificationChannel(c);
    }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        Notification n = notification();
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED); else startForeground(1, n);
        if (intent != null && PAUSE.equals(intent.getAction())) { App.state.turn(false); return START_NOT_STICKY; }
        // Android starts this by itself when "Always-on VPN" is set.
        if (intent != null && SERVICE_INTERFACE.equals(intent.getAction())) App.state.markOn();
        App.state.guardStarted(this);
        return START_STICKY;
    }

    void end() {
        synchronized (this) { if (tunnel != null) tunnel.end(); tunnel = null; }
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }
    @Override public void onRevoke() { App.state.revoked(); }
    @Override public void onDestroy() {
        synchronized (this) { if (tunnel != null) tunnel.end(); tunnel = null; }
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(network);
        answers.shutdown();
        App.state.guardGone(this);
        super.onDestroy();
    }

    private PendingIntent open() { return PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE); }
    private Notification notification() {
        State s = App.state;
        long n = s.blockedToday();
        Notification.Builder b = new Notification.Builder(this, "on").setSmallIcon(R.drawable.small).setColor(0xff3c9447).setContentTitle(paused ? "Protection is paused" : "Protection is on")
            .setContentText(paused ? "Private DNS is in the way. Tap to see what to do." : n == 0 ? "Watching for ads and trackers." : String.format(java.util.Locale.getDefault(), "%,d blocked today", n)).setContentIntent(open()).setOngoing(true).setShowWhen(false)
            .setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_SERVICE).setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        if (!s.locked()) b.addAction(new Notification.Action.Builder(Icon.createWithResource(this, R.drawable.small), "Turn off",
            PendingIntent.getService(this, 1, new Intent(this, GuardService.class).setAction(PAUSE), PendingIntent.FLAG_IMMUTABLE)).build());
        return b.build();
    }
    /** At most every 20 seconds: a number that changes all the time would cost battery. */
    void redraw() {
        synchronized (this) { if (drawSoon || tunnel == null) return; drawSoon = true; }
        long wait = Math.max(500, drawn + 20000 - System.currentTimeMillis());
        App.state.later(() -> {
            synchronized (this) { drawSoon = false; drawn = System.currentTimeMillis(); if (tunnel == null) return; }
            getSystemService(NotificationManager.class).notify(1, notification());
        }, wait);
    }
    void warn(String host) {
        getSystemService(NotificationManager.class).notify(2, new Notification.Builder(this, "warnings").setSmallIcon(R.drawable.small).setColor(0xffffb454)
            .setContentTitle("Scam site stopped").setContentText(host).setContentIntent(open()).setAutoCancel(true).build());
    }
}
