package pl.necek.taski;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import java.util.Calendar;

public final class ReminderScheduler {
    public static final int FIRST_HOUR = 12;
    public static final int LAST_HOUR = 20;

    private ReminderScheduler() {}

    public static long nextTrigger(Calendar now) {
        Calendar c = (Calendar) now.clone();
        c.set(Calendar.MINUTE, 0);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        c.add(Calendar.HOUR_OF_DAY, 1);
        int h = c.get(Calendar.HOUR_OF_DAY);
        if (h < FIRST_HOUR) {
            c.set(Calendar.HOUR_OF_DAY, FIRST_HOUR);
        } else if (h > LAST_HOUR) {
            c.add(Calendar.DAY_OF_YEAR, 1);
            c.set(Calendar.HOUR_OF_DAY, FIRST_HOUR);
        }
        return c.getTimeInMillis();
    }

    public static void scheduleNext(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        Intent i = new Intent(ctx, ReminderReceiver.class).setAction("pl.necek.taski.REMIND");
        PendingIntent pi = PendingIntent.getBroadcast(ctx, 0, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextTrigger(Calendar.getInstance()), pi);
    }
}
