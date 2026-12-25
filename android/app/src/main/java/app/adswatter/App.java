package app.adswatter;

import android.app.Application;

public class App extends Application {
    /** Null in the filter process, which has nothing to do with settings. */
    static State state;

    @Override public void onCreate() {
        super.onCreate();
        if (getPackageName().equals(getProcessName())) state = new State(this);
    }
}
