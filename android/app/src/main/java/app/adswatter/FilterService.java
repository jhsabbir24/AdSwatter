package app.adswatter;

import android.app.Service;
import android.content.Intent;
import android.os.Binder;
import android.os.IBinder;
import android.util.Log;
import java.io.File;

/** The process that cleans web pages. It runs the same filter as on Windows and Mac, in Node.js. */
public class FilterService extends Service {
    static final String SOCKET = "filter.sock";
    private static boolean started;

    private static native int run(String[] args, String home);

    @Override public IBinder onBind(Intent intent) {
        if (!started) {
            started = true;
            File dir = getFilesDir();
            Thread t = new Thread(null, () -> {
                int code = -1;
                try {
                    System.loadLibrary("node");
                    System.loadLibrary("starter");
                    Log.i("AdSwatter", "filter starts");
                    code = run(new String[] {"node", new File(dir, "filter/main.js").getPath(), new File(dir, SOCKET).getPath()}, getCacheDir().getPath());
                } catch (Throwable e) { Log.e("AdSwatter", "filter", e); }
                Log.w("AdSwatter", "filter ended " + code);
                // Node.js can't start twice in one process, so the process goes with it.
                System.exit(0);
            }, "node", 4 << 20);
            t.start();
        }
        return new Binder();
    }
}
