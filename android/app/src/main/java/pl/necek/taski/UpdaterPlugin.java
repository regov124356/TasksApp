package pl.necek.taski;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {
    public static final String EXTRA_OPEN = "pl.necek.taski.OPEN_UPDATE";

    private File apk;
    private boolean waitingForPermission;

    @Override
    public void load() {
        checkOpen(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        checkOpen(intent);
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (waitingForPermission && canInstall()) startInstall();
    }

    private void checkOpen(Intent intent) {
        if (intent != null && intent.getBooleanExtra(EXTRA_OPEN, false)) {
            intent.removeExtra(EXTRA_OPEN);
            notifyListeners("open", new JSObject(), true);
        }
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("Brak adresu pliku");
            return;
        }
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                File dir = new File(getContext().getCacheDir(), "updates");
                dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                File tmp = new File(dir, "download.part");
                File target = new File(dir, "taski.apk");
                c = (HttpURLConnection) new URL(url).openConnection();
                c.setInstanceFollowRedirects(true);
                c.setConnectTimeout(20000);
                c.setReadTimeout(60000);
                int code = c.getResponseCode();
                if (code != HttpURLConnection.HTTP_OK) throw new IOException("HTTP " + code);
                long total = c.getContentLengthLong();
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[64 * 1024];
                    long read = 0;
                    int last = -1;
                    int n;
                    while ((n = in.read(buf)) >= 0) {
                        out.write(buf, 0, n);
                        read += n;
                        if (total > 0) {
                            int p = (int) Math.min(100, read * 100 / total);
                            if (p != last) {
                                last = p;
                                JSObject o = new JSObject();
                                o.put("percent", p);
                                notifyListeners("progress", o);
                            }
                        }
                    }
                }
                if (!tmp.renameTo(target)) throw new IOException("Nie udało się zapisać pliku");
                apk = target;
                getActivity().runOnUiThread(this::startInstall);
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Błąd pobierania");
            } finally {
                if (c != null) c.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void install(PluginCall call) {
        if (apk == null || !apk.exists()) {
            call.reject("Brak pobranego pliku");
            return;
        }
        getActivity().runOnUiThread(this::startInstall);
        call.resolve();
    }

    private boolean canInstall() {
        return getContext().getPackageManager().canRequestPackageInstalls();
    }

    private void startInstall() {
        if (apk == null || !apk.exists()) return;
        Context ctx = getContext();
        if (!canInstall()) {
            waitingForPermission = true;
            getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName())));
            return;
        }
        waitingForPermission = false;
        Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apk);
        Intent i = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getActivity().startActivity(i);
    }
}
