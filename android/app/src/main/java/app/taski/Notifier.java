package app.taski;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.List;

public final class Notifier {
    static final String CH_TASKS = "tasks";
    static final String CH_UPDATE = "update";
    static final String CH_NEWS = "news";
    static final int ID_REMINDER = 1;
    static final int ID_UPDATE = 2;

    private Notifier() {}

    public static void createChannels(Context ctx) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CH_TASKS, "Przypomnienia o taskach", NotificationManager.IMPORTANCE_HIGH));
        nm.createNotificationChannel(new NotificationChannel(CH_NEWS, "Nowe taski i zmiany", NotificationManager.IMPORTANCE_HIGH));
        nm.createNotificationChannel(new NotificationChannel(CH_UPDATE, "Aktualizacje", NotificationManager.IMPORTANCE_DEFAULT));
    }

    public static void showReminder(Context ctx, List<String> titles) {
        createChannels(ctx);
        Intent open = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 1, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.InboxStyle style = new NotificationCompat.InboxStyle();
        for (String t : titles) style.addLine("• " + t);
        String title = titles.size() == 1 ? "Masz task na dziś" : "Masz " + titles.size() + " taski na dziś";
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CH_TASKS)
                .setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle(title)
                .setContentText(String.join(", ", titles))
                .setStyle(style)
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH);
        notify(ctx, ID_REMINDER, b);
    }

    public static void cancelReminder(Context ctx) {
        NotificationManagerCompat.from(ctx).cancel(ID_REMINDER);
    }

    public static void showUpdate(Context ctx, String version) {
        createChannels(ctx);
        Intent open = new Intent(ctx, MainActivity.class)
                .putExtra(UpdaterPlugin.EXTRA_OPEN, true)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 2, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CH_UPDATE)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Taski " + version)
                .setContentText("Dotknij, aby zaktualizować")
                .setContentIntent(pi)
                .setAutoCancel(true);
        notify(ctx, ID_UPDATE, b);
    }

    private static void notify(Context ctx, int id, NotificationCompat.Builder b) {
        try {
            NotificationManagerCompat.from(ctx).notify(id, b.build());
        } catch (SecurityException ignored) {}
    }
}
