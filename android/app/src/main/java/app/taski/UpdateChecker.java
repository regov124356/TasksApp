package app.taski;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

public final class UpdateChecker {
    static final String LATEST_URL = "https://api.github.com/repos/regov124356/TasksApp/releases/latest";

    private UpdateChecker() {}

    static int versionCode(String name) {
        Matcher m = Pattern.compile("^v?(\\d+)\\.(\\d+)\\.(\\d+)$").matcher(name == null ? "" : name.trim());
        if (!m.matches()) return 0;
        return Integer.parseInt(m.group(1)) * 10000 + Integer.parseInt(m.group(2)) * 100 + Integer.parseInt(m.group(3));
    }

    public static void checkAndNotify(Context ctx) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(LATEST_URL).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(10000);
        c.setRequestProperty("Accept", "application/vnd.github+json");
        try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) >= 0) out.write(buf, 0, n);
            String tag = new JSONObject(out.toString("UTF-8")).getString("tag_name");
            String name = tag.startsWith("v") ? tag.substring(1) : tag;
            if (versionCode(name) > BuildConfig.VERSION_CODE) Notifier.showUpdate(ctx, name);
        } finally {
            c.disconnect();
        }
    }
}
