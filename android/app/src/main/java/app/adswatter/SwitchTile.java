package app.adswatter;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.Intent;
import android.net.VpnService;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** The switch in Android's quick settings. */
public class SwitchTile extends TileService {
    private final Runnable draw = () -> getMainExecutor().execute(this::draw);

    @Override public void onStartListening() { App.state.watch(draw); draw(); }
    @Override public void onStopListening() { App.state.unwatch(draw); }

    @Override public void onClick() {
        State s = App.state;
        boolean on = s.enabled();
        // Turning on for the first time, or off with a family password, needs the app itself.
        if ((!on && VpnService.prepare(this) != null) || (on && s.locked())) { open(); return; }
        s.turn(!on);
    }

    @SuppressLint("StartActivityAndCollapseDeprecated")
    private void open() {
        Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 2, i, PendingIntent.FLAG_IMMUTABLE));
        else startActivityAndCollapse(i);
    }

    private void draw() {
        Tile t = getQsTile();
        if (t == null) return;
        boolean on = App.state.enabled();
        t.setState(on ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        t.setSubtitle(on ? "On" : "Off");
        t.updateTile();
    }
}
