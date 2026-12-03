package pl.necek.taski;

import android.content.Context;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

public final class UpdateChecker {
    static final String VERSION_URL = "https://raw.githubusercontent.com/regov124356/TasksApp/main/version.txt";
    static final String APK_URL = "https://github.com/regov124356/TasksApp/releases/download/apk/taski.apk";

    private UpdateChecker() {}

    public static void checkAndNotify(Context ctx) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(VERSION_URL + "?t=" + System.currentTimeMillis()).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(10000);
        try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream()))) {
            int latest = Integer.parseInt(r.readLine().trim());
            if (latest > BuildConfig.VERSION_CODE) Notifier.showUpdate(ctx, latest);
        } finally {
            c.disconnect();
        }
    }
}
