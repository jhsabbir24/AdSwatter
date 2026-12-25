package app.adswatter;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.net.LocalSocket;
import android.net.LocalSocketAddress;
import android.os.IBinder;
import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONObject;

/** Starts the filter process and talks to it, one line of JSON per message. */
class FilterLink {
    interface Listener { void onMessage(String type, JSONObject message); void onGone(FilterLink link); }

    private final Context context;
    private final Listener listener;
    private final Map<Integer, CompletableFuture<JSONObject>> waiting = new ConcurrentHashMap<>();
    private final AtomicInteger next = new AtomicInteger(1);
    private final CompletableFuture<LocalSocket> ready = new CompletableFuture<>();
    private volatile boolean closed;
    private final ServiceConnection connection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder service) {}
        @Override public void onServiceDisconnected(ComponentName name) { gone(); }
        @Override public void onNullBinding(ComponentName name) { gone(); }
    };

    FilterLink(Context context, Listener listener) {
        this.context = context;
        this.listener = listener;
        File at = new File(context.getFilesDir(), FilterService.SOCKET);
        at.delete();
        context.bindService(new Intent(context, FilterService.class), connection, Context.BIND_AUTO_CREATE | Context.BIND_IMPORTANT);
        new Thread(() -> read(at), "filter link").start();
    }

    private void read(File at) {
        try {
            LocalSocket socket = null;
            for (int i = 0; i < 300 && !closed && socket == null; i++) {
                Thread.sleep(100);
                if (!at.exists()) continue;
                LocalSocket s = new LocalSocket();
                try { s.connect(new LocalSocketAddress(at.getPath(), LocalSocketAddress.Namespace.FILESYSTEM)); socket = s; }
                catch (IOException e) { s.close(); }
            }
            if (socket == null) throw new IOException("The filter did not start");
            BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
            ready.complete(socket);
            for (String line; (line = in.readLine()) != null; ) {
                JSONObject m = new JSONObject(line);
                int id = m.optInt("id");
                if (id == 0) { listener.onMessage(m.optString("type"), m); continue; }
                CompletableFuture<JSONObject> f = waiting.remove(id);
                if (f == null) continue;
                if (m.has("error")) f.completeExceptionally(new IOException(m.getString("error")));
                else f.complete(m.optJSONObject("result"));
            }
        } catch (Exception e) { if (!closed) App.state.log("filter link " + e); }
        gone();
    }

    /** Waits for the answer. Never call this on the main thread. */
    JSONObject ask(String action, JSONObject data) throws Exception {
        LocalSocket socket = ready.get(40, TimeUnit.SECONDS);
        int id = next.getAndIncrement();
        CompletableFuture<JSONObject> f = new CompletableFuture<>();
        waiting.put(id, f);
        if (closed) throw new IOException("The filter stopped");
        byte[] line = (new JSONObject().put("id", id).put("action", action).put("data", data == null ? new JSONObject() : data) + "\n").getBytes(StandardCharsets.UTF_8);
        synchronized (this) { OutputStream out = socket.getOutputStream(); out.write(line); out.flush(); }
        try { return f.get(180, TimeUnit.SECONDS); }
        catch (java.util.concurrent.ExecutionException e) { throw e.getCause() instanceof Exception c ? c : e; }
        finally { waiting.remove(id); }
    }

    private void gone() {
        boolean was = closed;
        close();
        if (was) return;
        File said = new File(context.getCacheDir(), "filter.txt");
        try { if (said.length() > 0) App.state.log("filter said: " + new String(Files.readAllBytes(said.toPath()), StandardCharsets.UTF_8)); } catch (IOException ignored) {}
        listener.onGone(this);
    }

    void close() {
        synchronized (this) { if (closed) return; closed = true; }
        IOException e = new IOException("The filter stopped");
        ready.completeExceptionally(e);
        for (CompletableFuture<JSONObject> f : waiting.values()) f.completeExceptionally(e);
        // The filter ends by itself when this socket closes.
        try { LocalSocket s = ready.getNow(null); if (s != null) { s.shutdownInput(); s.shutdownOutput(); s.close(); } } catch (Exception ignored) {}
        try { context.unbindService(connection); } catch (IllegalArgumentException ignored) {}
    }
}
